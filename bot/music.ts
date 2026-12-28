import crypto from 'node:crypto';
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { PassThrough } from 'node:stream';
import ffmpegStatic from 'ffmpeg-static';
import {
  AudioPlayerStatus,
  NoSubscriberBehavior,
  StreamType,
  VoiceConnectionDisconnectReason,
  VoiceConnectionStatus,
  createAudioPlayer,
  createAudioResource,
  entersState,
  joinVoiceChannel,
} from '@discordjs/voice';
import type {
  AudioPlayer,
  AudioResource,
  DiscordGatewayAdapterCreator,
  VoiceConnection,
} from '@discordjs/voice';
import { Ytdl, Quality, parseVideoId } from '@distube/ytdl-core';
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
  PermissionFlagsBits,
} from 'discord.js';
import type { Guild, TextBasedChannel, VoiceBasedChannel } from 'discord.js';
import sodium from 'libsodium-wrappers';
import { YouTube } from 'youtube-sr';
import { getMusicSourceLogo } from './musicIcons.ts';
import { isSafeHttpsUrl } from './utils.ts';
import type {
  MusicGuildSnapshot,
  MusicLoopMode,
  MusicSourceKind,
  MusicTrackSummary,
} from '../src/types.ts';

export type MusicLogFn = (summary: string, detail: string) => void;

export interface InternalTrack extends MusicTrackSummary {
  /** Search query used when falling back to SoundCloud / Audius / YouTube. */
  audioLookupQuery?: string;
}

interface GuildMusicSession {
  guildId: string;
  voiceChannelId: string;
  voiceChannelName: string;
  textChannelId: string | null;
  textChannel: TextBasedChannel | null;
  connection: VoiceConnection;
  player: AudioPlayer;
  currentResource: AudioResource | null;
  currentProcess: ChildProcessWithoutNullStreams | null;
  currentSourceStream: NodeJS.ReadableStream | null;
  nowPlaying: InternalTrack | null;
  lastPlayedTrack: InternalTrack | null;
  history: string[];
  queue: InternalTrack[];
  volume: number;
  loopMode: MusicLoopMode;
  autoplay: boolean;
  mode247: boolean;
  invitedByUserId: string | null;
  manualLeave: boolean;
  suppressAutoplayOnce: boolean;
  autoplayInFlight: boolean;
  state: 'idle' | 'playing' | 'paused' | 'buffering';
  lastError: string | null;
  consecutiveErrors: number;
  playbackGeneration: number;
  isAdvancing: boolean;
  isConnecting: boolean;
  recovering: boolean;
  trackStartedAt: number;
  idleTimer: NodeJS.Timeout | null;
  retry247Timer: NodeJS.Timeout | null;
  destroyed: boolean;
  onLog?: MusicLogFn;
  onMode247Change?: (enabled: boolean, voiceChannelId: string, textChannelId: string | null) => void;
  guild?: Guild;
}

const MAX_QUEUE_LENGTH = 100;
const MAX_PLAYLIST_IMPORT = 25;
const MAX_HISTORY_LENGTH = 60;
const IDLE_DISCONNECT_MS = 5 * 60 * 1000;
const RETRY_247_AUTOPLAY_MS = 4 * 1000;
const AUTO_START_EMPTY_QUEUE_MS = 1_500;
const REJOIN_247_DELAY_MS = 6 * 1000;
const REJOIN_247_MAX_DELAY_MS = 45 * 1000;
const SOCKET_ERROR_RECOVER_COOLDOWN_MS = 12 * 1000;
const MAX_AUTOPLAY_SKIP_ATTEMPTS = 6;
const ABNORMAL_SHORT_PLAY_MS = 18 * 1000;

const pendingRejoinAttempts = new Map<string, number>();
const lastSocketRecoverAt = new Map<string, number>();
// Module-level memory so disconnecting/rejoining NEVER forgets recently played songs or queued user tracks.
const guildRecentHistory = new Map<string, string[]>();
const guildLastPlayed = new Map<string, InternalTrack>();
const guildSavedQueue = new Map<string, InternalTrack[]>();
const guildLastFallbackQuery = new Map<string, string>();

export function isRecoverableVoiceSocketError(message: string): boolean {
  const lower = String(message || '').toLowerCase();
  if (!lower) return false;
  return (
    lower.includes('ip discovery') ||
    lower.includes('socket closed') ||
    lower.includes('econnreset') ||
    lower.includes('etimedout') ||
    lower.includes('udp') ||
    lower.includes('websocket') ||
    lower.includes('aborted') ||
    lower.includes('network')
  );
}
const UNPLAYABLE_CACHE_TTL_MS = 30 * 60 * 1000;
const MAX_UNPLAYABLE_CACHE_SIZE = 200;
const SOUNDCLOUD_CLIENT_TTL_MS = 6 * 60 * 60 * 1000;
const FFMPEG_PROTOCOL_WHITELIST = 'https,tls,tcp,crypto,http,httpproxy';
const AUTOPLAY_FALLBACK_QUERIES = [
  'lagu pop indonesia terbaru',
  'lagu indonesia hits santai',
  'lagu galau indonesia populer',
  'band indonesia terbaik 2000an',
  'indie indonesia populer',
  'acoustic indonesia santai',
  'dangdut koplo viral terbaru',
  'lagu fyp tiktok viral indonesia',
  'english pop hits chill',
  'rnb chill vibes playlist',
  'lofi chill beats music',
  'kpop hits popular',
  'jpop anime hits popular',
  'soft rock classic hits',
  'jazz cafe relaxing music',
  'electronic chill tropical house',
];

const SPOTIFY_AUTOPLAY_PLAYLIST_IDS = [
  '37i9dQZEVXbObFQZ3JLcXt', // Top 50 Indonesia
  '37i9dQZF1DXcBWIGoYBM5M', // Today's Top Hits
];
const SPOTIFY_AUTOPLAY_CACHE_TTL_MS = 30 * 60 * 1000;

const sessions = new Map<string, GuildMusicSession>();
const pendingRejoinTimers = new Map<string, NodeJS.Timeout>();
const unplayableTrackCache = new Map<string, number>();
let spotifyAutoplayCache: { tracks: InternalTrack[]; fetchedAt: number } | null = null;
let sharedYtdl: Ytdl | null = null;
let sodiumReadyStarted = false;
let cachedScClientId: { id: string; fetchedAt: number } | null = null;
let youtubeAudioBlockedUntil = 0;
const YOUTUBE_AUDIO_COOLDOWN_MS = 15 * 60 * 1000;
const YOUTUBE_INFO_TIMEOUT_MS = 10_000;
// Hold ~12 minutes of 128 kbps Ogg/Opus in memory so FFmpeg downloads the full track without stalling on 60s proxy keep-alive timeouts.
const AUDIO_PASSTHROUGH_HIGH_WATER_MARK = 12 * 1024 * 1024;

function ensureSodiumReady(): void {
  if (sodiumReadyStarted) return;
  sodiumReadyStarted = true;
  void sodium.ready.catch(() => {
    // @discordjs/voice falls back to Node built-in crypto AES-256-GCM
  });
}

function getYtdl(): Ytdl {
  if (!sharedYtdl) {
    sharedYtdl = new Ytdl();
  }
  return sharedYtdl;
}

export function formatSeconds(sec: number | null | undefined): string {
  if (typeof sec !== 'number' || !Number.isFinite(sec) || sec <= 0) {
    return 'LIVE / —';
  }
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
]);

const SPOTIFY_HOSTS = new Set([
  'open.spotify.com',
  'play.spotify.com',
  'spotify.link',
]);

const SOUNDCLOUD_HOSTS = new Set([
  'soundcloud.com',
  'www.soundcloud.com',
  'm.soundcloud.com',
  'on.soundcloud.com',
]);

const OTHER_MUSIC_HOSTS = new Set([
  'music.apple.com',
  'deezer.com',
  'www.deezer.com',
  'link.deezer.com',
  'tidal.com',
  'listen.tidal.com',
]);

const DIRECT_AUDIO_EXT_RX = /\.(mp3|wav|ogg|opus|m4a|aac|flac|webm)(\?.*)?$/i;

export type DetectedQueryKind =
  | { kind: 'youtube_video'; url: string }
  | { kind: 'youtube_playlist'; url: string; seedVideoId?: string; isRadio?: boolean }
  | { kind: 'spotify'; url: string; spotifyType: 'track' | 'playlist' | 'album' | 'short'; id: string | null }
  | { kind: 'soundcloud'; url: string }
  | { kind: 'direct_audio'; url: string }
  | { kind: 'other_music_url'; url: string }
  | { kind: 'search'; query: string }
  | { kind: 'invalid_url'; error: string };

export function detectMusicQueryKind(rawInput: string): DetectedQueryKind {
  const trimmed = rawInput.trim().slice(0, 500);
  if (!trimmed) {
    return { kind: 'invalid_url', error: 'Masukkan link lagu (YouTube/Spotify/dll) atau judul lagu.' };
  }

  const looksLikeUrl = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed);
  if (!looksLikeUrl) {
    return { kind: 'search', query: trimmed };
  }

  const parsed = isSafeHttpsUrl(trimmed);
  if (!parsed) {
    return {
      kind: 'invalid_url',
      error: 'URL harus menggunakan HTTPS publik yang valid (bukan localhost/jaringan lokal).',
    };
  }

  const host = parsed.hostname.toLowerCase();

  if (YOUTUBE_HOSTS.has(host)) {
    const listId = parsed.searchParams.get('list');
    const vidId = parseVideoId(parsed.toString()) || undefined;
    const isRadio = Boolean(listId && /^RD/i.test(listId)) || parsed.searchParams.get('start_radio') === '1';
    if (listId || isRadio) {
      return {
        kind: 'youtube_playlist',
        url: parsed.toString(),
        ...(vidId ? { seedVideoId: vidId } : {}),
        ...(isRadio ? { isRadio: true } : {}),
      };
    }
    return { kind: 'youtube_video', url: parsed.toString() };
  }

  if (SPOTIFY_HOSTS.has(host)) {
    if (host === 'spotify.link') {
      return { kind: 'spotify', url: parsed.toString(), spotifyType: 'short', id: null };
    }
    const match = parsed.pathname.match(/\/(?:intl-[a-z-]+\/)?(track|playlist|album)\/([a-zA-Z0-9]+)/i);
    if (!match) {
      return {
        kind: 'invalid_url',
        error: 'Link Spotify harus berupa link track, album, atau playlist yang valid.',
      };
    }
    return {
      kind: 'spotify',
      url: parsed.toString(),
      spotifyType: match[1].toLowerCase() as 'track' | 'playlist' | 'album',
      id: match[2],
    };
  }

  if (SOUNDCLOUD_HOSTS.has(host)) {
    return { kind: 'soundcloud', url: parsed.toString() };
  }

  if (DIRECT_AUDIO_EXT_RX.test(parsed.pathname)) {
    return { kind: 'direct_audio', url: parsed.toString() };
  }

  if (OTHER_MUSIC_HOSTS.has(host)) {
    return { kind: 'other_music_url', url: parsed.toString() };
  }

  return {
    kind: 'invalid_url',
    error:
      'Link belum didukung. Gunakan link YouTube, Spotify, SoundCloud, Apple Music/Deezer, file audio langsung (.mp3/.ogg/.wav/.m4a/.flac), atau ketik judul lagu.',
  };
}

export interface ParsedSpotifyTrackItem {
  title: string;
  artist: string;
  durationSec: number | null;
  thumbnailUrl: string | null;
}

export function parseSpotifyEmbedHtml(
  html: string,
  spotifyType: 'track' | 'playlist' | 'album'
): ParsedSpotifyTrackItem[] {
  const match = html.match(/<script id="__NEXT_DATA__" type="application\/json">([^<]+)<\/script>/);
  if (!match?.[1]) return [];

  try {
    const parsed = JSON.parse(match[1]) as {
      props?: {
        pageProps?: {
          state?: {
            data?: {
              entity?: {
                name?: string;
                title?: string;
                duration?: number;
                artists?: Array<{ name?: string }>;
                coverArt?: { sources?: Array<{ url?: string }> };
                visualIdentity?: { image?: Array<{ url?: string }> };
                trackList?: Array<{ title?: string; subtitle?: string; duration?: number }>;
              };
            };
          };
        };
      };
    };

    const entity = parsed?.props?.pageProps?.state?.data?.entity;
    if (!entity) return [];

    const cover =
      entity.visualIdentity?.image?.[0]?.url ??
      entity.coverArt?.sources?.[0]?.url ??
      null;
    const safeCover = cover && isSafeHttpsUrl(cover) ? cover : null;

    if (spotifyType === 'track') {
      const title = (entity.title || entity.name || '').trim();
      if (!title) return [];
      const artist = (entity.artists ?? [])
        .map((a) => (a.name ?? '').trim())
        .filter(Boolean)
        .join(', ');
      return [
        {
          title,
          artist: artist || 'Spotify',
          durationSec: typeof entity.duration === 'number' ? Math.round(entity.duration / 1000) : null,
          thumbnailUrl: safeCover,
        },
      ];
    }

    const list = entity.trackList ?? [];
    return list
      .slice(0, MAX_PLAYLIST_IMPORT)
      .map((item) => {
        const title = (item.title ?? '').trim();
        const artist = (item.subtitle ?? '').replace(/\u00a0/g, ' ').trim();
        if (!title) return null;
        return {
          title,
          artist: artist || 'Spotify',
          durationSec: typeof item.duration === 'number' ? Math.round(item.duration / 1000) : null,
          thumbnailUrl: safeCover,
        };
      })
      .filter((x): x is ParsedSpotifyTrackItem => x !== null);
  } catch {
    return [];
  }
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .trim();
}

function cleanSearchQuery(raw: string): string {
  return raw
    .replace(/\([^)]*(?:official|lyric|lirik|video|music|audio|4k|hd|mv|remaster|visualizer)[^)]*\)/gi, ' ')
    .replace(/\[[^\]]*(?:official|lyric|lirik|video|music|audio|4k|hd|mv|remaster|visualizer)[^\]]*\]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

interface SoundCloudTranscoding {
  url?: string;
  snipped?: boolean;
  preset?: string;
  format?: {
    protocol?: string;
    mime_type?: string;
  };
}

interface SoundCloudTrackObject {
  title?: string;
  permalink_url?: string;
  duration?: number;
  full_duration?: number;
  artwork_url?: string | null;
  policy?: string;
  user?: { username?: string };
  media?: { transcodings?: SoundCloudTranscoding[] };
}

const PREVIEW_TITLE_RX = /\b(preview|snippet|teaser|sample|ringtone|cut|demo|trailer|1\s*menit|30\s*s|60\s*s|30\s*sec|60\s*sec|#?shorts?)\b/i;
const ALT_VERSION_RX = /\b(remix|bootleg|koplo|dangdut|cover|slowed|speed\s*up|sped\s*up|reverb|mashup|edit|karaoke|instrumental|8d|nightcore|dj)\b/i;

export function isShortPreviewTitle(title: string, query: string): boolean {
  if (!title) return false;
  if (PREVIEW_TITLE_RX.test(query)) return false;
  return PREVIEW_TITLE_RX.test(title);
}

export function isFullLengthSoundCloudTrack(track: SoundCloudTrackObject): boolean {
  if (!track.media?.transcodings?.length) return false;
  if (track.policy === 'BLOCK' || track.policy === 'SNIP') return false;
  if (
    typeof track.full_duration === 'number' &&
    track.full_duration > 0 &&
    typeof track.duration === 'number' &&
    track.duration < track.full_duration * 0.85
  ) {
    return false;
  }
  const playable = track.media.transcodings.filter((t) => {
    const mime = (t.format?.mime_type ?? '').toLowerCase();
    return Boolean(t.url) && !t.snipped && !mime.includes('mpegurl');
  });
  return playable.length > 0;
}

export function scoreTrackCandidate(params: {
  title: string;
  durationSec: number | null;
  query: string;
  expectedDurationSec?: number | null;
}): number {
  const { title, durationSec, query, expectedDurationSec } = params;
  const qLower = cleanSearchQuery(query).toLowerCase();
  const tLower = title.toLowerCase();
  let score = 0;

  // Strongly penalize short previews/snippets/teasers/Shorts
  if (isShortPreviewTitle(title, query)) {
    score -= 200;
  }

  // Prefer full-length songs over clips under 90s
  if (durationSec !== null) {
    if (durationSec < 65) score -= 180;
    else if (durationSec < 95) score -= 80;
    else if (durationSec >= 120 && durationSec <= 600) score += 25;
    else if (durationSec > 900) score -= 90; // Avoid 30–60 min DJ compilations / playlists
  }

  // When we already know the expected full song duration (e.g. from YouTube/Spotify), strongly prefer matching length.
  if (expectedDurationSec && expectedDurationSec >= 90 && durationSec !== null) {
    const diff = Math.abs(durationSec - expectedDurationSec);
    if (diff <= 15) score += 90;
    else if (diff <= 30) score += 55;
    else if (diff <= 60) score += 20;
    else if (durationSec < expectedDurationSec * 0.55) score -= 160;
    else if (durationSec > expectedDurationSec * 2.2) score -= 100;
  }

  // Token overlap with cleaned search query
  const qTokens = qLower.split(/[^a-z0-9]+/).filter((w) => w.length >= 2);
  if (qTokens.length > 0) {
    let matched = 0;
    for (const tok of qTokens) {
      if (tLower.includes(tok)) matched += 1;
    }
    score += Math.round((matched / qTokens.length) * 60);
  }

  // Prefer original track over cover/remix/slowed/speed-up unless user explicitly asked for it
  if (!ALT_VERSION_RX.test(query) && ALT_VERSION_RX.test(title)) {
    score -= 35;
  }

  return score;
}

async function getSoundCloudClientId(forceRefresh = false): Promise<string | null> {
  if (
    !forceRefresh &&
    cachedScClientId &&
    Date.now() - cachedScClientId.fetchedAt < SOUNDCLOUD_CLIENT_TTL_MS
  ) {
    return cachedScClientId.id;
  }

  try {
    const htmlRes = await fetch('https://soundcloud.com', {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(7000),
    });
    if (!htmlRes.ok) return null;
    const html = await htmlRes.text();
    const jsUrls = Array.from(
      html.matchAll(/https:\/\/a-v2\.sndcdn\.com\/assets\/[0-9]+-[a-zA-Z0-9]+\.js/g)
    ).map((m) => m[0]);

    for (const jsUrl of jsUrls.reverse().slice(0, 6)) {
      try {
        const jsRes = await fetch(jsUrl, { signal: AbortSignal.timeout(5000) });
        if (!jsRes.ok) continue;
        const js = await jsRes.text();
        const match = js.match(/client_id[:=]["']([a-zA-Z0-9]{32})["']/);
        if (match?.[1]) {
          cachedScClientId = { id: match[1], fetchedAt: Date.now() };
          return match[1];
        }
      } catch {
        // Try next bundle
      }
    }
  } catch {
    return null;
  }
  return null;
}

async function pickSoundCloudStreamUrl(
  track: SoundCloudTrackObject,
  clientId: string
): Promise<string | null> {
  const transcodings = track.media?.transcodings ?? [];
  if (transcodings.length === 0) return null;

  // Skip stub audio/mpegurl playlists ('mpegurl'.includes('mpeg') is true!) AND snipped Go+ previews.
  // Prefer progressive MP3 first, then HLS MP3, then highest-bitrate HLS AAC/MP4 (aac_160k before aac_96k).
  const validTranscodings = transcodings.filter((t) => {
    const mime = (t.format?.mime_type ?? '').toLowerCase();
    return Boolean(t.url) && !t.snipped && !mime.includes('mpegurl');
  });
  const ordered = [...validTranscodings].sort((a, b) => {
    const score = (t: SoundCloudTranscoding) => {
      const proto = t.format?.protocol ?? '';
      const mime = (t.format?.mime_type ?? '').toLowerCase();
      const preset = (t.preset ?? '').toLowerCase();
      if (proto === 'progressive' && mime === 'audio/mpeg') return 0;
      if (proto === 'progressive') return 1;
      if (proto === 'hls' && mime === 'audio/mpeg') return 2;
      if (proto === 'hls' && mime.includes('mp4') && preset.includes('160')) return 3;
      if (proto === 'hls' && mime.includes('mp4')) return 4;
      return 5;
    };
    return score(a) - score(b);
  });

  for (const tr of ordered) {
    if (!tr.url || !isSafeHttpsUrl(tr.url)) continue;
    try {
      const sep = tr.url.includes('?') ? '&' : '?';
      const infoRes = await fetch(`${tr.url}${sep}client_id=${encodeURIComponent(clientId)}`, {
        signal: AbortSignal.timeout(6000),
      });
      if (!infoRes.ok) continue;
      const data = (await infoRes.json()) as { url?: string };
      if (data.url && isSafeHttpsUrl(data.url)) {
        return data.url;
      }
    } catch {
      // Try next transcoding
    }
  }
  return null;
}

async function resolveSoundCloudStreamByUrl(
  rawUrl: string
): Promise<{ streamUrl: string; track?: SoundCloudTrackObject } | null> {
  let clientId = await getSoundCloudClientId();
  if (!clientId) return null;

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const apiUrl = `https://api-v2.soundcloud.com/resolve?url=${encodeURIComponent(rawUrl)}&client_id=${encodeURIComponent(clientId)}`;
      const res = await fetch(apiUrl, { signal: AbortSignal.timeout(7000) });
      if ((res.status === 401 || res.status === 403) && attempt === 0) {
        clientId = await getSoundCloudClientId(true);
        if (!clientId) return null;
        continue;
      }
      if (!res.ok) return null;
      const scTrack = (await res.json()) as SoundCloudTrackObject;
      const streamUrl = await pickSoundCloudStreamUrl(scTrack, clientId);
      if (streamUrl) return { streamUrl, track: scTrack };
      return null;
    } catch {
      return null;
    }
  }
  return null;
}

async function searchSoundCloudStream(
  query: string,
  expectedDurationSec?: number | null
): Promise<{ streamUrl: string; track: SoundCloudTrackObject } | null> {
  const cleaned = cleanSearchQuery(query) || query.trim();
  if (!cleaned) return null;

  let clientId = await getSoundCloudClientId();
  if (!clientId) return null;

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const apiUrl = `https://api-v2.soundcloud.com/search/tracks?q=${encodeURIComponent(cleaned)}&limit=12&client_id=${encodeURIComponent(clientId)}`;
      const res = await fetch(apiUrl, { signal: AbortSignal.timeout(7000) });
      if ((res.status === 401 || res.status === 403) && attempt === 0) {
        clientId = await getSoundCloudClientId(true);
        if (!clientId) return null;
        continue;
      }
      if (!res.ok) return null;
      const data = (await res.json()) as { collection?: SoundCloudTrackObject[] };
      const candidates = (data.collection ?? []).filter(isFullLengthSoundCloudTrack);
      // Strongly prefer full-length tracks (>= 90s) over short clips/previews
      const fullCandidates = candidates.filter((t) => (t.duration ?? 0) >= 90_000);
      const min60Candidates = candidates.filter((t) => (t.duration ?? 0) >= 60_000);
      const pool = fullCandidates.length > 0 ? fullCandidates : min60Candidates.length > 0 ? min60Candidates : candidates;

      const ranked = [...pool].sort((a, b) => {
        const sa = scoreTrackCandidate({
          title: a.title ?? '',
          durationSec: typeof a.duration === 'number' && a.duration > 0 ? Math.round(a.duration / 1000) : null,
          query: cleaned,
          expectedDurationSec,
        });
        const sb = scoreTrackCandidate({
          title: b.title ?? '',
          durationSec: typeof b.duration === 'number' && b.duration > 0 ? Math.round(b.duration / 1000) : null,
          query: cleaned,
          expectedDurationSec,
        });
        return sb - sa;
      });

      for (const candidate of ranked.slice(0, 5)) {
        const streamUrl = await pickSoundCloudStreamUrl(candidate, clientId);
        if (streamUrl) {
          return { streamUrl, track: candidate };
        }
      }
      return null;
    } catch {
      return null;
    }
  }
  return null;
}

async function searchAudiusStream(
  query: string,
  expectedDurationSec?: number | null
): Promise<{ streamUrl: string; title: string; artist: string; durationSec: number | null; thumb: string | null } | null> {
  const cleaned = cleanSearchQuery(query) || query.trim();
  if (!cleaned) return null;

  try {
    const apiUrl = `https://discoveryprovider.audius.co/v1/tracks/search?query=${encodeURIComponent(cleaned)}&limit=10&app_name=ViennaBot`;
    const res = await fetch(apiUrl, { signal: AbortSignal.timeout(6000) });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      data?: Array<{
        id?: string;
        title?: string;
        duration?: number;
        user?: { name?: string };
        artwork?: { '480x480'?: string };
      }>;
    };
    const items = (json.data ?? []).filter((t) => Boolean(t.id && t.title));
    if (items.length === 0) return null;
    const fullItems = items.filter((t) => typeof t.duration !== 'number' || t.duration >= 90);
    const pool = fullItems.length > 0 ? fullItems : items;
    const ranked = [...pool].sort((a, b) => {
      const sa = scoreTrackCandidate({
        title: a.title ?? '',
        durationSec: typeof a.duration === 'number' ? a.duration : null,
        query: cleaned,
        expectedDurationSec,
      });
      const sb = scoreTrackCandidate({
        title: b.title ?? '',
        durationSec: typeof b.duration === 'number' ? b.duration : null,
        query: cleaned,
        expectedDurationSec,
      });
      return sb - sa;
    });
    const best = ranked[0];
    if (!best?.id || !best.title) return null;
    const streamUrl = `https://discoveryprovider.audius.co/v1/tracks/${encodeURIComponent(best.id)}/stream?app_name=ViennaBot`;
    if (!isSafeHttpsUrl(streamUrl)) return null;
    const thumb = best.artwork?.['480x480'] && isSafeHttpsUrl(best.artwork['480x480']) ? best.artwork['480x480'] : null;
    return {
      streamUrl,
      title: best.title,
      artist: best.user?.name || 'Audius',
      durationSec: typeof best.duration === 'number' ? best.duration : null,
      thumb,
    };
  } catch {
    return null;
  }
}

async function resolveSpotifyShortLink(shortUrl: string): Promise<string | null> {
  try {
    const res = await fetch(shortUrl, {
      redirect: 'manual',
      signal: AbortSignal.timeout(5000),
    });
    const loc = res.headers.get('location');
    if (!loc) return null;
    const next = isSafeHttpsUrl(loc);
    if (!next || !SPOTIFY_HOSTS.has(next.hostname.toLowerCase())) return null;
    return next.toString();
  } catch {
    return null;
  }
}

async function resolveSpotifyTracks(
  kind: Extract<DetectedQueryKind, { kind: 'spotify' }>,
  requestedBy: string
): Promise<InternalTrack[]> {
  let effective = kind;
  if (kind.spotifyType === 'short') {
    const expanded = await resolveSpotifyShortLink(kind.url);
    if (!expanded) {
      throw new Error('Tidak dapat membuka tautan pendek Spotify tersebut.');
    }
    const redetected = detectMusicQueryKind(expanded);
    if (redetected.kind !== 'spotify' || redetected.spotifyType === 'short') {
      throw new Error('Tautan Spotify tidak mengarah ke track/album/playlist yang valid.');
    }
    effective = redetected;
  }

  if (!effective.id) {
    throw new Error('ID track/playlist Spotify tidak ditemukan.');
  }

  const embedUrl = `https://open.spotify.com/embed/${effective.spotifyType}/${encodeURIComponent(effective.id)}`;
  const res = await fetch(embedUrl, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; ViennaBot/1.0)',
      Accept: 'text/html',
    },
    signal: AbortSignal.timeout(7000),
  });

  let parsedItems: ParsedSpotifyTrackItem[] = [];
  if (res.ok) {
    const html = await res.text();
    parsedItems = parseSpotifyEmbedHtml(html, effective.spotifyType as 'track' | 'playlist' | 'album');
  }

  if (parsedItems.length === 0) {
    const oembedUrl = `https://open.spotify.com/oembed?url=${encodeURIComponent(effective.url)}`;
    const oRes = await fetch(oembedUrl, { signal: AbortSignal.timeout(6000) });
    if (oRes.ok) {
      const oData = (await oRes.json()) as { title?: string; thumbnail_url?: string };
      if (oData.title?.trim()) {
        parsedItems = [
          {
            title: oData.title.trim(),
            artist: 'Spotify',
            durationSec: null,
            thumbnailUrl: oData.thumbnail_url && isSafeHttpsUrl(oData.thumbnail_url) ? oData.thumbnail_url : null,
          },
        ];
      }
    }
  }

  if (parsedItems.length === 0) {
    throw new Error('Gagal membaca info lagu dari Spotify. Pastikan link bersifat publik.');
  }

  return parsedItems.map((item) => ({
    id: crypto.randomUUID().slice(0, 8),
    title: item.title.slice(0, 180),
    artist: item.artist.slice(0, 120),
    url: effective.url,
    source: 'spotify',
    durationSec: item.durationSec,
    durationFormatted: formatSeconds(item.durationSec),
    thumbnailUrl: item.thumbnailUrl,
    requestedBy,
    audioLookupQuery: `${item.artist !== 'Spotify' ? item.artist + ' - ' : ''}${item.title}`,
  }));
}

async function resolveExternalPageAsSearchTrack(
  rawUrl: string,
  source: MusicSourceKind,
  allowedHosts: Set<string>,
  requestedBy: string
): Promise<InternalTrack[]> {
  const safe = isSafeHttpsUrl(rawUrl);
  if (!safe || !allowedHosts.has(safe.hostname.toLowerCase())) {
    throw new Error('Host tautan musik tidak valid.');
  }

  let targetUrl = safe.toString();
  if (safe.hostname.toLowerCase() === 'on.soundcloud.com') {
    const res = await fetch(targetUrl, { redirect: 'manual', signal: AbortSignal.timeout(5000) });
    const loc = res.headers.get('location');
    const next = loc ? isSafeHttpsUrl(loc) : null;
    if (next && SOUNDCLOUD_HOSTS.has(next.hostname.toLowerCase())) {
      targetUrl = next.toString();
    }
  }

  if (source === 'soundcloud') {
    // First try direct SoundCloud API v2 resolution for full metadata & native playback
    const direct = await resolveSoundCloudStreamByUrl(targetUrl);
    if (direct?.track?.title) {
      const sc = direct.track;
      const scTitle = direct.track.title.trim();
      const durSec = typeof sc.duration === 'number' && sc.duration > 0 ? Math.round(sc.duration / 1000) : null;
      const thumb = sc.artwork_url && isSafeHttpsUrl(sc.artwork_url) ? sc.artwork_url : null;
      return [
        {
          id: crypto.randomUUID().slice(0, 8),
          title: scTitle.slice(0, 180),
          artist: (sc.user?.username ?? 'SoundCloud').trim().slice(0, 120),
          url: sc.permalink_url && isSafeHttpsUrl(sc.permalink_url) ? sc.permalink_url : targetUrl,
          source: 'soundcloud',
          durationSec: durSec,
          durationFormatted: formatSeconds(durSec),
          thumbnailUrl: thumb,
          requestedBy,
          audioLookupQuery: `${scTitle} ${sc.user?.username ?? ''}`.trim(),
        },
      ];
    }

    const oRes = await fetch(
      `https://soundcloud.com/oembed?format=json&url=${encodeURIComponent(targetUrl)}`,
      { signal: AbortSignal.timeout(6000) }
    );
    if (oRes.ok) {
      const oData = (await oRes.json()) as {
        title?: string;
        author_name?: string;
        thumbnail_url?: string;
      };
      if (oData.title?.trim()) {
        const title = oData.title.trim().slice(0, 180);
        const artist = (oData.author_name ?? 'SoundCloud').trim().slice(0, 120);
        return [
          {
            id: crypto.randomUUID().slice(0, 8),
            title,
            artist,
            url: targetUrl,
            source: 'soundcloud',
            durationSec: null,
            durationFormatted: 'LIVE / —',
            thumbnailUrl: oData.thumbnail_url && isSafeHttpsUrl(oData.thumbnail_url) ? oData.thumbnail_url : null,
            requestedBy,
            audioLookupQuery: `${title} ${artist !== 'SoundCloud' ? artist : ''}`.trim(),
          },
        ];
      }
    }
  }

  const pageRes = await fetch(targetUrl, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; ViennaBot/1.0)', Accept: 'text/html' },
    redirect: 'manual',
    signal: AbortSignal.timeout(6000),
  });
  if (pageRes.ok) {
    const html = (await pageRes.text()).slice(0, 120_000);
    const ogTitle = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i)?.[1];
    const ogImage = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i)?.[1];
    if (ogTitle) {
      const cleanTitle = decodeHtmlEntities(ogTitle)
        .replace(/\s*\|\s*Listen online.*$/i, '')
        .replace(/\s+on Apple Music$/i, '')
        .replace(/\s+-\s+Deezer$/i, '')
        .slice(0, 180);
      return [
        {
          id: crypto.randomUUID().slice(0, 8),
          title: cleanTitle,
          artist: source === 'soundcloud' ? 'SoundCloud' : 'Streaming',
          url: targetUrl,
          source,
          durationSec: null,
          durationFormatted: 'LIVE / —',
          thumbnailUrl: ogImage && isSafeHttpsUrl(ogImage) ? ogImage : null,
          requestedBy,
          audioLookupQuery: cleanTitle,
        },
      ];
    }
  }

  throw new Error('Tidak dapat membaca judul lagu dari tautan tersebut. Coba ketik judul lagunya secara langsung.');
}

function mapYouTubeVideoToTrack(
  video: {
    title?: string;
    url?: string;
    duration?: number;
    durationFormatted?: string;
    channel?: { name?: string };
    thumbnail?: { url?: string };
  },
  requestedBy: string
): InternalTrack | null {
  const url = video.url?.trim();
  const title = video.title?.trim();
  if (!url || !title) return null;
  const durationSec = typeof video.duration === 'number' && video.duration > 0 ? Math.round(video.duration / 1000) : null;
  const thumb = video.thumbnail?.url && isSafeHttpsUrl(video.thumbnail.url) ? video.thumbnail.url : null;
  return {
    id: crypto.randomUUID().slice(0, 8),
    title: title.slice(0, 180),
    artist: (video.channel?.name ?? 'YouTube').slice(0, 120),
    url,
    source: 'youtube',
    durationSec,
    durationFormatted: video.durationFormatted || formatSeconds(durationSec),
    thumbnailUrl: thumb,
    requestedBy,
    audioLookupQuery: cleanSearchQuery(title) || title,
  };
}

async function resolveSingleYouTubeVideo(videoUrl: string, requestedBy: string): Promise<InternalTrack> {
  try {
    const info = await getYtdl().getInfo(videoUrl);
    const d = info.videoDetails;
    const durationSec = Number(d.lengthSeconds) > 0 ? Number(d.lengthSeconds) : null;
    const thumb = d.thumbnails?.[d.thumbnails.length - 1]?.url ?? null;
    const cleanTitle = (d.title || 'YouTube Audio').slice(0, 180);
    return {
      id: crypto.randomUUID().slice(0, 8),
      title: cleanTitle,
      artist: (d.author?.name || 'YouTube').slice(0, 120),
      url: d.url || videoUrl,
      source: 'youtube',
      durationSec,
      durationFormatted: formatSeconds(durationSec),
      thumbnailUrl: thumb && isSafeHttpsUrl(thumb) ? thumb : null,
      requestedBy,
      audioLookupQuery: cleanSearchQuery(cleanTitle) || cleanTitle,
    };
  } catch {
    const vid = await YouTube.getVideo(videoUrl).catch(() => null);
    if (vid) {
      const mapped = mapYouTubeVideoToTrack(vid, requestedBy);
      if (mapped) return mapped;
    }
    const oRes = await fetch(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(videoUrl)}&format=json`,
      { signal: AbortSignal.timeout(5000) }
    ).catch(() => null);
    if (oRes?.ok) {
      const oData = (await oRes.json()) as { title?: string; author_name?: string; thumbnail_url?: string };
      if (oData.title?.trim()) {
        const title = oData.title.trim().slice(0, 180);
        return {
          id: crypto.randomUUID().slice(0, 8),
          title,
          artist: (oData.author_name ?? 'YouTube').slice(0, 120),
          url: videoUrl,
          source: 'youtube',
          durationSec: null,
          durationFormatted: 'LIVE / —',
          thumbnailUrl: oData.thumbnail_url && isSafeHttpsUrl(oData.thumbnail_url) ? oData.thumbnail_url : null,
          requestedBy,
          audioLookupQuery: cleanSearchQuery(title) || title,
        };
      }
    }
    throw new Error('Video YouTube tidak ditemukan atau dibatasi usia/wilayah.');
  }
}

const UNAVAILABLE_TITLE_RX = /\b(deleted video|private video|unavailable|removed by user|removed by copyright|video removed|track removed|audio removed|blocked)\b/i;

function normalizeTrackKey(track: Pick<InternalTrack, 'title' | 'url'>): string {
  return `${track.url.toLowerCase()}::${cleanSearchQuery(track.title).toLowerCase()}`;
}

function getActiveUnplayableKeys(now = Date.now()): Set<string> {
  const keys = new Set<string>();
  for (const [key, expiresAt] of unplayableTrackCache.entries()) {
    if (expiresAt <= now) {
      unplayableTrackCache.delete(key);
    } else {
      keys.add(key);
    }
  }
  return keys;
}

export function markTrackUnplayable(track: Pick<InternalTrack, 'title' | 'url'>, now = Date.now()): void {
  const expiresAt = now + UNPLAYABLE_CACHE_TTL_MS;
  const key = normalizeTrackKey(track);
  const titleKey = cleanSearchQuery(track.title).toLowerCase();
  unplayableTrackCache.set(key, expiresAt);
  if (titleKey) {
    unplayableTrackCache.set(`title::${titleKey}`, expiresAt);
  }
  if (unplayableTrackCache.size > MAX_UNPLAYABLE_CACHE_SIZE) {
    const oldestKey = unplayableTrackCache.keys().next().value;
    if (oldestKey) unplayableTrackCache.delete(oldestKey);
  }
}

export function isAutoplayCandidatePlayable(
  track: Pick<InternalTrack, 'title' | 'url' | 'durationSec'>,
  excludeKeys: Set<string>,
  unplayableKeys: Set<string> = getActiveUnplayableKeys()
): boolean {
  if (!track.title?.trim() || !track.url?.trim()) return false;
  if (!isSafeHttpsUrl(track.url)) return false;
  const letterCount = (track.title.match(/[a-zA-Z\p{L}]/gu) ?? []).length;
  if (letterCount < 3) return false;
  if (UNAVAILABLE_TITLE_RX.test(track.title)) return false;
  if (isShortPreviewTitle(track.title, '')) return false;
  if (track.durationSec !== null && (track.durationSec < 65 || track.durationSec > 15 * 60)) {
    return false;
  }
  const key = normalizeTrackKey(track);
  const titleKey = cleanSearchQuery(track.title).toLowerCase();
  if (excludeKeys.has(key) || (titleKey && excludeKeys.has(`title::${titleKey}`))) {
    return false;
  }
  if (unplayableKeys.has(key) || (titleKey && unplayableKeys.has(`title::${titleKey}`))) {
    return false;
  }
  return true;
}

function shuffleInPlace<T>(items: T[]): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

async function searchAudiusCandidates(query: string, limit = 10): Promise<InternalTrack[]> {
  const cleaned = cleanSearchQuery(query) || query.trim();
  if (!cleaned) return [];
  try {
    const apiUrl = `https://discoveryprovider.audius.co/v1/tracks/search?query=${encodeURIComponent(cleaned)}&limit=${limit}&app_name=GuardSistemLinuxStore`;
    const res = await fetch(apiUrl, { signal: AbortSignal.timeout(6000) });
    if (!res.ok) return [];
    const json = (await res.json()) as {
      data?: Array<{
        id?: string;
        title?: string;
        duration?: number;
        user?: { name?: string };
        artwork?: { '480x480'?: string };
        is_streamable?: boolean;
      }>;
    };
    const out: InternalTrack[] = [];
    for (const item of json.data ?? []) {
      if (!item.id || !item.title || item.is_streamable === false) continue;
      const durSec = typeof item.duration === 'number' && item.duration > 0 ? Math.round(item.duration) : null;
      if (durSec !== null && (durSec < 65 || durSec > 15 * 60)) continue;
      if (isShortPreviewTitle(item.title, cleaned)) continue;
      const streamUrl = `https://discoveryprovider.audius.co/v1/tracks/${encodeURIComponent(item.id)}/stream?app_name=GuardSistemLinuxStore`;
      if (!isSafeHttpsUrl(streamUrl)) continue;
      const thumb = item.artwork?.['480x480'] && isSafeHttpsUrl(item.artwork['480x480']) ? item.artwork['480x480'] : null;
      out.push({
        id: crypto.randomUUID().slice(0, 8),
        title: item.title.trim().slice(0, 180),
        artist: (item.user?.name || 'Audius').slice(0, 120),
        url: streamUrl,
        source: 'direct',
        durationSec: durSec,
        durationFormatted: formatSeconds(durSec),
        thumbnailUrl: thumb,
        requestedBy: 'Autoplay (Otomatis)',
        audioLookupQuery: `${item.title} ${item.user?.name ?? ''}`.trim(),
      });
    }
    return shuffleInPlace(out);
  } catch {
    return [];
  }
}

async function searchSoundCloudCandidates(query: string, limit = 12): Promise<InternalTrack[]> {
  const cleaned = cleanSearchQuery(query) || query.trim();
  if (!cleaned) return [];
  const clientId = await getSoundCloudClientId();
  if (!clientId) return [];
  try {
    const apiUrl = `https://api-v2.soundcloud.com/search/tracks?q=${encodeURIComponent(cleaned)}&limit=${limit}&client_id=${encodeURIComponent(clientId)}`;
    const res = await fetch(apiUrl, { signal: AbortSignal.timeout(7000) });
    if (!res.ok) return [];
    const data = (await res.json()) as { collection?: SoundCloudTrackObject[] };
    const out: InternalTrack[] = [];
    for (const sc of data.collection ?? []) {
      if (!sc.title || !isFullLengthSoundCloudTrack(sc)) {
        continue;
      }
      if ((sc.duration ?? 0) < 90_000) continue;
      if (isShortPreviewTitle(sc.title, cleaned)) continue;
      const durSec = typeof sc.duration === 'number' && sc.duration > 0 ? Math.round(sc.duration / 1000) : null;
      const thumb = sc.artwork_url && isSafeHttpsUrl(sc.artwork_url) ? sc.artwork_url : null;
      const title = sc.title.trim().slice(0, 180);
      const trackUrl =
        sc.permalink_url && isSafeHttpsUrl(sc.permalink_url)
          ? sc.permalink_url
          : '';
      if (!trackUrl) continue;
      out.push({
        id: crypto.randomUUID().slice(0, 8),
        title,
        artist: (sc.user?.username || 'SoundCloud').slice(0, 120),
        url: trackUrl,
        source: 'soundcloud',
        durationSec: durSec,
        durationFormatted: formatSeconds(durSec),
        thumbnailUrl: thumb,
        requestedBy: 'Autoplay (Otomatis)',
        audioLookupQuery: `${title} ${sc.user?.username ?? ''}`.trim(),
      });
    }
    return shuffleInPlace(out);
  } catch {
    return [];
  }
}

async function fetchSpotifyAutoplayPool(requestedBy: string): Promise<InternalTrack[]> {
  if (spotifyAutoplayCache && Date.now() - spotifyAutoplayCache.fetchedAt < SPOTIFY_AUTOPLAY_CACHE_TTL_MS) {
    return shuffleInPlace(spotifyAutoplayCache.tracks.map((t) => ({ ...t, requestedBy })));
  }

  const loaded: InternalTrack[] = [];
  for (const playlistId of SPOTIFY_AUTOPLAY_PLAYLIST_IDS) {
    try {
      const res = await fetch(`https://open.spotify.com/embed/playlist/${playlistId}`, {
        signal: AbortSignal.timeout(6000),
      });
      if (!res.ok) continue;
      const html = await res.text();
      const match = html.match(/<script id="__NEXT_DATA__" type="application\/json">([^<]+)<\/script>/);
      if (!match?.[1]) continue;
      const parsed = JSON.parse(match[1]) as {
        props?: {
          pageProps?: {
            state?: {
              data?: {
                entity?: {
                  coverArt?: { sources?: Array<{ url?: string }> };
                  visualIdentity?: { image?: Array<{ url?: string }> };
                  trackList?: Array<{
                    uri?: string;
                    title?: string;
                    subtitle?: string;
                    duration?: number;
                    isPlayable?: boolean;
                  }>;
                };
              };
            };
          };
        };
      };
      const entity = parsed?.props?.pageProps?.state?.data?.entity;
      const cover =
        entity?.visualIdentity?.image?.[0]?.url ??
        entity?.coverArt?.sources?.[0]?.url ??
        null;
      const safeCover = cover && isSafeHttpsUrl(cover) ? cover : null;

      for (const item of entity?.trackList ?? []) {
        if (item.isPlayable === false) continue;
        const title = (item.title ?? '').trim();
        const artist = (item.subtitle ?? '').replace(/\u00a0/g, ' ').trim() || 'Spotify';
        const uriMatch = (item.uri ?? '').match(/^spotify:track:([a-zA-Z0-9]+)$/);
        if (!title || !uriMatch?.[1]) continue;
        const durationSec = typeof item.duration === 'number' && item.duration > 0 ? Math.round(item.duration / 1000) : null;
        loaded.push({
          id: uriMatch[1].slice(0, 8),
          title: title.slice(0, 180),
          artist: artist.slice(0, 120),
          url: `https://open.spotify.com/track/${uriMatch[1]}`,
          source: 'spotify',
          durationSec,
          durationFormatted: formatSeconds(durationSec),
          thumbnailUrl: safeCover,
          requestedBy,
          audioLookupQuery: `${artist} ${title}`.trim(),
        });
      }
    } catch {
      // Skip playlist if unreachable
    }
  }

  if (loaded.length > 0) {
    spotifyAutoplayCache = { tracks: loaded, fetchedAt: Date.now() };
  }
  return shuffleInPlace(loaded.map((t) => ({ ...t, requestedBy })));
}

export function interleaveTracksBySource(
  buckets: InternalTrack[][],
  avoidSource?: MusicSourceKind | null,
  maxCount = 6
): InternalTrack[] {
  const activeBuckets = buckets.filter((b) => b.length > 0).map((b) => [...b]);
  if (avoidSource && activeBuckets.length > 1) {
    activeBuckets.sort((a, b) => {
      const aAvoid = a[0]?.source === avoidSource ? 1 : 0;
      const bAvoid = b[0]?.source === avoidSource ? 1 : 0;
      return aAvoid - bAvoid;
    });
  }
  const out: InternalTrack[] = [];
  let added = true;
  while (out.length < maxCount && added) {
    added = false;
    for (const bucket of activeBuckets) {
      if (out.length >= maxCount) break;
      const item = bucket.shift();
      if (item) {
        out.push(item);
        added = true;
      }
    }
  }
  return out;
}

async function findRelatedTracks(
  seedTrack: InternalTrack | null,
  excludeKeys: Set<string>,
  requestedBy: string,
  maxCount = 1,
  guildId?: string
): Promise<InternalTrack[]> {
  const unplayableKeys = getActiveUnplayableKeys();
  const seedTitle = seedTrack ? cleanSearchQuery(seedTrack.title) : '';
  const seedArtist =
    seedTrack?.artist && !/^(youtube|spotify|soundcloud|streaming|audius)$/i.test(seedTrack.artist.trim())
      ? seedTrack.artist.replace(/\s*(channel|official|vevo|music)$/i, '').trim()
      : '';
  const historyKey = guildId ?? seedTrack?.id ?? '__global__';
  const prevFallback = guildLastFallbackQuery.get(historyKey);
  const pickFreshFallback = () => {
    const pool = AUTOPLAY_FALLBACK_QUERIES.filter((q) => q !== prevFallback);
    return pool[crypto.randomInt(0, pool.length)] ?? AUTOPLAY_FALLBACK_QUERIES[0];
  };
  const fallbackQuery = pickFreshFallback();
  guildLastFallbackQuery.set(historyKey, fallbackQuery);
  const primaryQuery = seedArtist
    ? `${seedArtist} lagu`
    : seedTitle
      ? seedTitle.split(/\s+/).slice(0, 4).join(' ')
      : fallbackQuery;

  const seenLocal = new Set(excludeKeys);
  const acceptInto = (bucket: InternalTrack[], t: InternalTrack): boolean => {
    if (!isAutoplayCandidatePlayable(t, seenLocal, unplayableKeys)) {
      return false;
    }
    const key = normalizeTrackKey(t);
    const titleKey = cleanSearchQuery(t.title).toLowerCase();
    seenLocal.add(key);
    if (titleKey) seenLocal.add(`title::${titleKey}`);
    bucket.push({ ...t, requestedBy });
    return true;
  };

  // Query all 4 music sources in parallel so skip/autoplay rotates across
  // Spotify, YouTube, SoundCloud, and Audius instead of locking onto SoundCloud only.
  // (Even if YouTube direct ytdl audio is on cooldown on cloud IPs, resolvePlayableResource
  // seamlessly plays the exact YouTube/Spotify track audio via SoundCloud/Audius fallback.)
  const [spotifyRaw, ytRaw, scRaw, audiusRaw] = await Promise.all([
    fetchSpotifyAutoplayPool(requestedBy).catch(() => []),
    YouTube.search(primaryQuery, { limit: 10, type: 'video' })
      .then((res) => (res.length > 0 ? res : YouTube.search(fallbackQuery, { limit: 10, type: 'video' })))
      .catch(() => []),
    searchSoundCloudCandidates(fallbackQuery, 10).catch(() => []),
    searchAudiusCandidates(fallbackQuery, 8).catch(() => []),
  ]);

  const spotifyBucket: InternalTrack[] = [];
  const ytBucket: InternalTrack[] = [];
  const scBucket: InternalTrack[] = [];
  const audiusBucket: InternalTrack[] = [];

  for (const sp of spotifyRaw) {
    if (spotifyBucket.length >= maxCount) break;
    acceptInto(spotifyBucket, sp);
  }
  for (const vid of shuffleInPlace([...ytRaw])) {
    if (ytBucket.length >= maxCount) break;
    const mapped = mapYouTubeVideoToTrack(vid, requestedBy);
    if (mapped) acceptInto(ytBucket, mapped);
  }
  for (const sc of scRaw) {
    if (scBucket.length >= maxCount) break;
    acceptInto(scBucket, sc);
  }
  for (const au of audiusRaw) {
    if (audiusBucket.length >= maxCount) break;
    acceptInto(audiusBucket, au);
  }

  // Rotate source priority starting after lastPlayedTrack.source so consecutive skips vary sources.
  const orderedBuckets = shuffleInPlace([spotifyBucket, ytBucket, scBucket, audiusBucket]);
  let collected = interleaveTracksBySource(orderedBuckets, seedTrack?.source ?? null, maxCount);

  // Last-resort fallback: if history excluded everything, relax history (still strictly block unplayable!)
  if (collected.length === 0) {
    const emptyHistory = new Set<string>();
    const spFallback = spotifyRaw.filter((t) => isAutoplayCandidatePlayable(t, emptyHistory, unplayableKeys));
    const ytFallback = ytRaw
      .map((v) => mapYouTubeVideoToTrack(v, requestedBy))
      .filter((t): t is InternalTrack => t !== null && isAutoplayCandidatePlayable(t, emptyHistory, unplayableKeys));
    const scFallback = scRaw.filter((t) => isAutoplayCandidatePlayable(t, emptyHistory, unplayableKeys));
    const auFallback = audiusRaw.filter((t) => isAutoplayCandidatePlayable(t, emptyHistory, unplayableKeys));
    collected = interleaveTracksBySource(
      [spFallback, ytFallback, scFallback, auFallback],
      seedTrack?.source ?? null,
      maxCount
    );
  }

  return collected.slice(0, maxCount);
}

export async function resolveMusicTracks(
  rawQuery: string,
  requestedBy: string
): Promise<InternalTrack[]> {
  const detected = detectMusicQueryKind(rawQuery);
  if (detected.kind === 'invalid_url') {
    throw new Error(detected.error);
  }

  if (detected.kind === 'spotify') {
    return resolveSpotifyTracks(detected, requestedBy);
  }

  if (detected.kind === 'soundcloud') {
    return resolveExternalPageAsSearchTrack(detected.url, 'soundcloud', SOUNDCLOUD_HOSTS, requestedBy);
  }

  if (detected.kind === 'other_music_url') {
    return resolveExternalPageAsSearchTrack(detected.url, 'other', OTHER_MUSIC_HOSTS, requestedBy);
  }

  if (detected.kind === 'direct_audio') {
    const parsed = new URL(detected.url);
    const fileName = decodeURIComponent(parsed.pathname.split('/').pop() || 'Audio Stream');
    return [
      {
        id: crypto.randomUUID().slice(0, 8),
        title: fileName.slice(0, 180),
        artist: parsed.hostname,
        url: detected.url,
        source: 'direct',
        durationSec: null,
        durationFormatted: 'LIVE / STREAM',
        thumbnailUrl: null,
        requestedBy,
      },
    ];
  }

  if (detected.kind === 'youtube_playlist') {
    // Normal YouTube playlist: fetch directly first
    if (!detected.isRadio) {
      const playlist = await YouTube.getPlaylist(detected.url, { fetchAll: false }).catch(() => null);
      const videos = playlist?.videos?.slice(0, MAX_PLAYLIST_IMPORT) ?? [];
      const tracks = videos
        .map((v) => mapYouTubeVideoToTrack(v, requestedBy))
        .filter((t): t is InternalTrack => t !== null);
      if (tracks.length > 0) {
        return tracks;
      }
    }

    // Radio/Mix URL (list=RD... / start_radio=1) or failed playlist with seed video ID:
    // resolve the seed song first and build a related Mix playlist automatically!
    if (detected.seedVideoId) {
      const seedUrl = `https://www.youtube.com/watch?v=${detected.seedVideoId}`;
      const seedTrack = await resolveSingleYouTubeVideo(seedUrl, requestedBy);
      const exclude = new Set<string>([
        normalizeTrackKey(seedTrack),
        `title::${cleanSearchQuery(seedTrack.title).toLowerCase()}`,
      ]);
      const related = await findRelatedTracks(seedTrack, exclude, requestedBy, 12).catch(() => []);
      return [seedTrack, ...related];
    }

    // Last try for playlist-only radio URL without seed video ID
    const playlist = await YouTube.getPlaylist(detected.url, { fetchAll: false }).catch(() => null);
    const videos = playlist?.videos?.slice(0, MAX_PLAYLIST_IMPORT) ?? [];
    const tracks = videos
      .map((v) => mapYouTubeVideoToTrack(v, requestedBy))
      .filter((t): t is InternalTrack => t !== null);
    if (tracks.length === 0) {
      throw new Error('Playlist YouTube kosong atau bersifat privat.');
    }
    return tracks;
  }

  if (detected.kind === 'youtube_video') {
    return [await resolveSingleYouTubeVideo(detected.url, requestedBy)];
  }

  // Plain text search: pick the best full-length YouTube match (skip Shorts/previews), with SoundCloud fallback
  const ytResults = await YouTube.search(detected.query, { limit: 8, type: 'video' }).catch(() => []);
  const mappedCandidates = ytResults
    .map((v) => mapYouTubeVideoToTrack(v, requestedBy))
    .filter((t): t is InternalTrack => t !== null);
  const fullYt = mappedCandidates.filter(
    (t) =>
      !isShortPreviewTitle(t.title, detected.query) &&
      (t.durationSec === null || (t.durationSec >= 90 && t.durationSec <= 900))
  );
  const ytPool = fullYt.length > 0 ? fullYt : mappedCandidates;
  ytPool.sort(
    (a, b) =>
      scoreTrackCandidate({ title: b.title, durationSec: b.durationSec, query: detected.query }) -
      scoreTrackCandidate({ title: a.title, durationSec: a.durationSec, query: detected.query })
  );
  if (ytPool[0]) {
    ytPool[0].audioLookupQuery = detected.query;
    return [ytPool[0]];
  }

  const scFound = await searchSoundCloudStream(detected.query);
  if (scFound) {
    const sc = scFound.track;
    const durSec = typeof sc.duration === 'number' && sc.duration > 0 ? Math.round(sc.duration / 1000) : null;
    const thumb = sc.artwork_url && isSafeHttpsUrl(sc.artwork_url) ? sc.artwork_url : null;
    return [
      {
        id: crypto.randomUUID().slice(0, 8),
        title: (sc.title || detected.query).slice(0, 180),
        artist: (sc.user?.username || 'SoundCloud').slice(0, 120),
        url: sc.permalink_url && isSafeHttpsUrl(sc.permalink_url) ? sc.permalink_url : `https://soundcloud.com/search?q=${encodeURIComponent(detected.query)}`,
        source: 'soundcloud',
        durationSec: durSec,
        durationFormatted: formatSeconds(durSec),
        thumbnailUrl: thumb,
        requestedBy,
        audioLookupQuery: detected.query,
      },
    ];
  }

  throw new Error(`Lagu dengan kata kunci "${detected.query}" tidak ditemukan.`);
}

function cleanupCurrentStream(session: GuildMusicSession): void {
  if (session.currentSourceStream) {
    try {
      const s = session.currentSourceStream as { destroy?: () => void };
      s.destroy?.();
    } catch {
      // Ignore cleanup errors
    }
    session.currentSourceStream = null;
  }
  if (session.currentProcess) {
    try {
      session.currentProcess.kill('SIGKILL');
    } catch {
      // Ignore already exited
    }
    session.currentProcess = null;
  }
  session.currentResource = null;
}

function clearIdleTimer(session: GuildMusicSession): void {
  if (session.idleTimer) {
    clearTimeout(session.idleTimer);
    session.idleTimer = null;
  }
}

function clearRetry247Timer(session: GuildMusicSession): void {
  if (session.retry247Timer) {
    clearTimeout(session.retry247Timer);
    session.retry247Timer = null;
  }
}

function clearPendingRejoinTimer(guildId: string): void {
  const existing = pendingRejoinTimers.get(guildId);
  if (existing) {
    clearTimeout(existing);
    pendingRejoinTimers.delete(guildId);
  }
  pendingRejoinAttempts.delete(guildId);
}

function schedule247AutoplayRetry(session: GuildMusicSession, delayMs = RETRY_247_AUTOPLAY_MS): void {
  clearRetry247Timer(session);
  if (session.destroyed || session.manualLeave || !session.mode247 || !session.autoplay || session.suppressAutoplayOnce) {
    return;
  }
  session.retry247Timer = setTimeout(() => {
    session.retry247Timer = null;
    if (session.destroyed || session.manualLeave || !session.mode247 || !session.autoplay || session.suppressAutoplayOnce) {
      return;
    }
    if (!session.nowPlaying && session.queue.length === 0 && session.state === 'idle') {
      session.consecutiveErrors = 0;
      void playNextTrack(session);
    }
  }, delayMs);
  session.retry247Timer.unref?.();
}

function scheduleIdleDisconnect(session: GuildMusicSession): void {
  clearIdleTimer(session);
  // In 24/7 voice guard mode, never auto-leave voice channel even when empty or idle.
  if (session.mode247) {
    return;
  }
  session.idleTimer = setTimeout(() => {
    if (session.destroyed || session.mode247) return;
    if (!session.nowPlaying && session.queue.length === 0) {
      session.onLog?.('Auto-leave voice channel', `Idle 5 menit di #${session.voiceChannelName}`);
      // Use manual: false so an idle timeout never permanently disables persisted 24/7 mode.
      leaveGuildVoice(session.guildId, { manual: false });
    }
  }, IDLE_DISCONNECT_MS);
  session.idleTimer.unref?.();
}

function schedule247Rejoin(params: {
  guild: Guild;
  voiceChannelId: string;
  textChannelId: string | null;
  textChannel: TextBasedChannel | null;
  invitedByUserId: string | null;
  onLog?: MusicLogFn;
  onMode247Change?: (enabled: boolean, voiceChannelId: string, textChannelId: string | null) => void;
}): void {
  const { guild, voiceChannelId } = params;
  const prevAttempts = pendingRejoinAttempts.get(guild.id) ?? 0;
  const nextAttempt = prevAttempts + 1;
  const existingTimer = pendingRejoinTimers.get(guild.id);
  if (existingTimer) {
    clearTimeout(existingTimer);
    pendingRejoinTimers.delete(guild.id);
  }
  pendingRejoinAttempts.set(guild.id, nextAttempt);
  const delayMs = Math.min(REJOIN_247_MAX_DELAY_MS, REJOIN_247_DELAY_MS * Math.min(nextAttempt, 6));
  const timer = setTimeout(() => {
    pendingRejoinTimers.delete(guild.id);
    const channel = guild.channels.cache.get(voiceChannelId);
    if (!channel || !isVoiceChannelValid(channel)) {
      pendingRejoinAttempts.delete(guild.id);
      return;
    }
    params.onLog?.('Mode 24/7: menyambung ulang voice...', `#${channel.name} (percobaan ${nextAttempt})`);
    void joinGuildVoiceChannel(guild, channel, {
      textChannelId: params.textChannelId,
      textChannel: params.textChannel,
      invitedByUserId: params.invitedByUserId,
      mode247: true,
      autoStart247: true,
      onLog: params.onLog,
      onMode247Change: params.onMode247Change,
    }).catch((err) => {
      const msg = err instanceof Error ? err.message : String(err);
      params.onLog?.('Mode 24/7 gagal sambung ulang', msg);
      // Keep retrying with backoff so voice guard never abandons the channel permanently.
      schedule247Rejoin(params);
    });
  }, delayMs);
  timer.unref?.();
  pendingRejoinTimers.set(guild.id, timer);
}

export function buildFfmpegOpusArgs(
  input:
    | { kind: 'pipe' }
    | { kind: 'url'; url: string }
    | { kind: 'test_tone' },
  volumePercent: number
): string[] {
  const volFactor = Math.max(0.01, Math.min(1.5, volumePercent / 100)).toFixed(2);
  const opusTail = [
    '-vn',
    '-c:a',
    'libopus',
    '-b:a',
    '128k',
    '-vbr',
    'on',
    '-compression_level',
    '5',
    '-ar',
    '48000',
    '-ac',
    '2',
    '-f',
    'ogg',
    '-page_duration',
    '20000',
    'pipe:1',
  ];

  if (input.kind === 'pipe') {
    return ['-loglevel', 'error', '-i', 'pipe:0', '-af', `volume=${volFactor}`, ...opusTail];
  }

  if (input.kind === 'test_tone') {
    return [
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=523.25:duration=2.5',
      '-af',
      'volume=0.35,afade=t=in:ss=0:d=0.2,afade=t=out:st=2.0:d=0.5',
      ...opusTail,
    ];
  }

  const isHls =
    /\.m3u8(\?.*)?$/i.test(input.url) ||
    /\/playlist\.m3u8/i.test(input.url) ||
    /media-streaming\.soundcloud\.cloud/i.test(input.url);
  // FFmpeg 4.4's HLS demuxer drops segments if -reconnect_streamed is enabled; disable persistent keep-alive sockets so proxies cannot drop mid-song.
  const netArgs = isHls
    ? ['-http_persistent', '0', '-rw_timeout', '15000000', '-http_seekable', '0']
    : [
        '-reconnect',
        '1',
        '-reconnect_streamed',
        '1',
        '-reconnect_on_network_error',
        '1',
        '-reconnect_on_http_error',
        '4xx,5xx',
        '-reconnect_delay_max',
        '5',
        '-rw_timeout',
        '15000000',
      ];

  return [
    '-loglevel',
    'error',
    '-user_agent',
    'Mozilla/5.0 (compatible; ViennaBot/1.0)',
    ...netArgs,
    '-protocol_whitelist',
    FFMPEG_PROTOCOL_WHITELIST,
    '-i',
    input.url,
    '-af',
    `volume=${volFactor}`,
    ...opusTail,
  ];
}

export function resolveFfmpegBinary(): string {
  const candidates = [process.env.FFMPEG_PATH?.trim(), typeof ffmpegStatic === 'string' ? ffmpegStatic : null];
  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      if (fs.existsSync(candidate)) {
        fs.accessSync(candidate, fs.constants.X_OK);
        return candidate;
      }
    } catch {
      // Fall through to next candidate
    }
  }
  return 'ffmpeg';
}

async function spawnVerifiedOpusResource(
  session: GuildMusicSession,
  input:
    | { kind: 'pipe'; stream: NodeJS.ReadableStream }
    | { kind: 'url'; url: string }
    | { kind: 'test_tone' },
  generation?: number
): Promise<AudioResource> {
  const args = buildFfmpegOpusArgs(
    input.kind === 'pipe' ? { kind: 'pipe' } : input,
    session.volume
  );

  const ffmpegBin = resolveFfmpegBinary();
  const ffmpeg = spawn(ffmpegBin, args, {
    shell: false,
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  const passthrough = new PassThrough({ highWaterMark: AUDIO_PASSTHROUGH_HIGH_WATER_MARK });
  let stderrTail = '';
  let exited = false;
  let sourceFailed: string | null = null;

  session.currentProcess = ffmpeg;

  ffmpeg.on('error', (err) => {
    if (generation !== undefined && generation !== session.playbackGeneration) return;
    const isMissing = (err as NodeJS.ErrnoException).code === 'ENOENT';
    const message = isMissing
      ? `Binary FFmpeg tidak ditemukan di server (${ffmpegBin}). Pastikan ffmpeg-static terpasang dan backend sudah di-Publish ulang.`
      : `FFmpeg gagal dijalankan: ${err.message}`;
    session.lastError = message;
    session.onLog?.('FFmpeg error', message);
  });

  ffmpeg.stderr.on('data', (chunk: Buffer) => {
    stderrTail = (stderrTail + chunk.toString('utf8')).slice(-400);
  });

  ffmpeg.on('close', (code) => {
    exited = true;
    if (generation !== undefined && generation !== session.playbackGeneration) return;
    if (code && code !== 0 && !session.destroyed && session.currentProcess === ffmpeg) {
      const detail = stderrTail.trim() || sourceFailed || `FFmpeg exited with code ${code}`;
      session.lastError = detail;
      session.onLog?.('Audio stream berhenti error', detail);
    }
  });

  ffmpeg.stdin.on('error', () => {
    // Ignore EPIPE when track is skipped or stopped early
  });

  if (input.kind === 'pipe') {
    session.currentSourceStream = input.stream;
    input.stream.on('error', (err) => {
      sourceFailed = err.message;
      if (generation !== undefined && generation !== session.playbackGeneration) return;
      session.lastError = `Stream audio terputus: ${err.message}`;
      try {
        ffmpeg.kill('SIGKILL');
      } catch {
        // Ignore
      }
    });
    input.stream.pipe(ffmpeg.stdin);
  } else {
    ffmpeg.stdin.end();
  }

  // First-chunk watchdog: confirm FFmpeg actually delivers playable Ogg/Opus bytes before claiming "Playing".
  // This catches silent HTTP 403 / empty HLS / stalled YouTube downloads so fallback kicks in automatically!
  const firstChunk = await new Promise<Buffer>((resolve, reject) => {
    let settled = false;
    const finish = (err: Error | null, chunk?: Buffer) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      ffmpeg.stdout.off('data', onData);
      ffmpeg.off('close', onClose);
      ffmpeg.off('error', onError);
      if (err) reject(err);
      else resolve(chunk!);
    };

    const onData = (chunk: Buffer) => {
      if (chunk.length > 0) finish(null, chunk);
    };
    const onClose = (code: number | null) => {
      const detail = stderrTail.trim() || sourceFailed || `Stream kosong (code ${code ?? 'unknown'})`;
      finish(new Error(detail));
    };
    const onError = (err: Error) => finish(err);
    const timer = setTimeout(() => {
      finish(new Error('Timeout menunggu data audio (8 detik)'));
    }, 8000);
    timer.unref?.();

    ffmpeg.stdout.on('data', onData);
    ffmpeg.on('close', onClose);
    ffmpeg.on('error', onError);
  }).catch((err: unknown) => {
    try {
      ffmpeg.kill('SIGKILL');
    } catch {
      // Ignore
    }
    if (session.currentProcess === ffmpeg) {
      session.currentProcess = null;
    }
    if (input.kind === 'pipe' && session.currentSourceStream === input.stream) {
      try {
        (input.stream as { destroy?: () => void }).destroy?.();
      } catch {
        // Ignore
      }
      session.currentSourceStream = null;
    }
    passthrough.destroy();
    throw err instanceof Error ? err : new Error(String(err));
  });

  if (
    session.destroyed ||
    exited ||
    (generation !== undefined && generation !== session.playbackGeneration)
  ) {
    try {
      ffmpeg.kill('SIGKILL');
    } catch {
      // Ignore
    }
    passthrough.destroy();
    throw new Error('Pemutaran dibatalkan karena lagu berganti.');
  }

  passthrough.write(firstChunk);
  ffmpeg.stdout.pipe(passthrough);

  const resource = createAudioResource(passthrough, {
    inputType: StreamType.OggOpus,
    inlineVolume: false,
    silencePaddingFrames: 5,
  });
  session.currentResource = resource;
  return resource;
}

async function resolvePlayableResource(
  session: GuildMusicSession,
  track: InternalTrack,
  generation: number
): Promise<{ resource: AudioResource; engineLabel: string }> {
  const stillCurrent = () => !session.destroyed && generation === session.playbackGeneration;

  // 1. Direct HTTPS audio file / stream
  if (track.source === 'direct') {
    if (!isSafeHttpsUrl(track.url)) {
      throw new Error('URL audio langsung tidak aman.');
    }
    return {
      resource: await spawnVerifiedOpusResource(session, { kind: 'url', url: track.url }, generation),
      engineLabel: 'Direct Audio',
    };
  }

  // 2. Direct SoundCloud link -> native SoundCloud stream first!
  let fallbackFailureReason = '';
  if (track.source === 'soundcloud' && isSafeHttpsUrl(track.url) && SOUNDCLOUD_HOSTS.has(new URL(track.url).hostname.toLowerCase())) {
    const scDirect = await resolveSoundCloudStreamByUrl(track.url);
    if (!stillCurrent()) throw new Error('Pemutaran dibatalkan.');
    if (scDirect?.streamUrl) {
      try {
        return {
          resource: await spawnVerifiedOpusResource(session, { kind: 'url', url: scDirect.streamUrl }, generation),
          engineLabel: 'SoundCloud',
        };
      } catch (err) {
        fallbackFailureReason = err instanceof Error ? err.message : String(err);
      }
    }
  }

  // 3. Try YouTube stream when not currently in a 403/bot-check cooldown window
  const lookupQuery = track.audioLookupQuery || `${track.artist} ${track.title}`.trim();
  const attemptYouTube = async (ytUrl: string): Promise<AudioResource> => {
    if (Date.now() < youtubeAudioBlockedUntil) {
      throw new Error('YouTube audio sedang dibatasi sementara (mode cadangan aktif).');
    }
    const ytdl = getYtdl();
    let timer: NodeJS.Timeout | null = null;
    const info = await Promise.race([
      ytdl.getInfo(ytUrl),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('YouTube info timeout')), YOUTUBE_INFO_TIMEOUT_MS);
        timer.unref?.();
      }),
    ]).finally(() => {
      if (timer) clearTimeout(timer);
    });
    if (!stillCurrent()) throw new Error('Pemutaran dibatalkan.');
    const audioStream = ytdl.download(info, {
      quality: Quality.HighestAudio,
      filter: { hasAudio: true, hasVideo: false },
    });
    return spawnVerifiedOpusResource(session, { kind: 'pipe', stream: audioStream }, generation);
  };

  const maybeTripYouTubeCooldown = (reason: string) => {
    if (/ffmpeg|enoent/i.test(reason)) return;
    if (/403|not a bot|sign in|timeout|visionos|forbidden/i.test(reason)) {
      youtubeAudioBlockedUntil = Date.now() + YOUTUBE_AUDIO_COOLDOWN_MS;
    }
  };

  let ytFailureReason = '';
  if (track.source === 'youtube' && Date.now() >= youtubeAudioBlockedUntil) {
    try {
      const resource = await attemptYouTube(track.url);
      return { resource, engineLabel: 'YouTube' };
    } catch (err) {
      ytFailureReason = err instanceof Error ? err.message : String(err);
      maybeTripYouTubeCooldown(ytFailureReason);
    }
  } else if (lookupQuery && Date.now() >= youtubeAudioBlockedUntil) {
    try {
      const foundList = await YouTube.search(lookupQuery, { limit: 5, type: 'video' }).catch(() => []);
      if (!stillCurrent()) throw new Error('Pemutaran dibatalkan.');
      const mapped = foundList
        .map((v) => mapYouTubeVideoToTrack(v, track.requestedBy))
        .filter((t): t is InternalTrack => t !== null)
        .filter((t) => !isShortPreviewTitle(t.title, lookupQuery));
      mapped.sort(
        (a, b) =>
          scoreTrackCandidate({
            title: b.title,
            durationSec: b.durationSec,
            query: lookupQuery,
            expectedDurationSec: track.durationSec,
          }) -
          scoreTrackCandidate({
            title: a.title,
            durationSec: a.durationSec,
            query: lookupQuery,
            expectedDurationSec: track.durationSec,
          })
      );
      const found = mapped[0];
      if (found?.url) {
        if (!track.thumbnailUrl && found.thumbnailUrl && isSafeHttpsUrl(found.thumbnailUrl)) {
          track.thumbnailUrl = found.thumbnailUrl;
        }
        if (!track.durationSec && found.durationSec) {
          track.durationSec = found.durationSec;
          track.durationFormatted = found.durationFormatted || formatSeconds(found.durationSec);
        }
        const resource = await attemptYouTube(found.url);
        return { resource, engineLabel: 'YouTube' };
      }
    } catch (err) {
      ytFailureReason = err instanceof Error ? err.message : String(err);
      maybeTripYouTubeCooldown(ytFailureReason);
    }
  }

  if (!stillCurrent()) throw new Error('Pemutaran dibatalkan.');

  // 4. Fallback #1: SoundCloud full-track HLS/MP3 matched to expected full duration (never blocked by YouTube 403!)
  if (lookupQuery) {
    const scFallback = await searchSoundCloudStream(lookupQuery, track.durationSec);
    if (!stillCurrent()) throw new Error('Pemutaran dibatalkan.');
    if (scFallback?.streamUrl) {
      const scDurSec =
        typeof scFallback.track.duration === 'number' && scFallback.track.duration > 0
          ? Math.round(scFallback.track.duration / 1000)
          : null;
      if (!track.thumbnailUrl && scFallback.track.artwork_url && isSafeHttpsUrl(scFallback.track.artwork_url)) {
        track.thumbnailUrl = scFallback.track.artwork_url;
      }
      if (!track.durationSec && scDurSec) {
        track.durationSec = scDurSec;
        track.durationFormatted = formatSeconds(scDurSec);
      }
      try {
        return {
          resource: await spawnVerifiedOpusResource(session, { kind: 'url', url: scFallback.streamUrl }, generation),
          engineLabel: 'SoundCloud',
        };
      } catch (err) {
        fallbackFailureReason = err instanceof Error ? err.message : String(err);
      }
    }
  }

  if (!stillCurrent()) throw new Error('Pemutaran dibatalkan.');

  // 5. Fallback #2: Audius open streaming API (full-track ranked)
  if (lookupQuery) {
    const audiusFallback = await searchAudiusStream(lookupQuery, track.durationSec);
    if (!stillCurrent()) throw new Error('Pemutaran dibatalkan.');
    if (audiusFallback?.streamUrl) {
      if (!track.thumbnailUrl && audiusFallback.thumb) {
        track.thumbnailUrl = audiusFallback.thumb;
      }
      if (!track.durationSec && audiusFallback.durationSec) {
        track.durationSec = audiusFallback.durationSec;
        track.durationFormatted = formatSeconds(audiusFallback.durationSec);
      }
      return {
        resource: await spawnVerifiedOpusResource(session, { kind: 'url', url: audiusFallback.streamUrl }, generation),
        engineLabel: 'Audius',
      };
    }
  }

  const finalReason = ytFailureReason || fallbackFailureReason || 'sumber tidak tersedia';
  throw new Error(
    ytFailureReason.includes('not a bot')
      ? `YouTube memblokir IP server untuk lagu "${track.title}" dan alternatif tidak ditemukan di SoundCloud/Audius.`
      : `Tidak dapat memutar audio untuk "${track.title}" (${finalReason}).`
  );
}

function recordPlayedHistory(session: GuildMusicSession, track: InternalTrack): void {
  if (track.id === 'test-tone') return;
  session.lastPlayedTrack = track;
  guildLastPlayed.set(session.guildId, track);
  const key = normalizeTrackKey(track);
  const titleKey = `title::${cleanSearchQuery(track.title).toLowerCase()}`;
  const pushUnique = (list: string[], value: string) => {
    if (!value || value === 'title::') return;
    const idx = list.indexOf(value);
    if (idx !== -1) list.splice(idx, 1);
    list.push(value);
  };
  pushUnique(session.history, key);
  pushUnique(session.history, titleKey);
  if (session.history.length > MAX_HISTORY_LENGTH * 2) {
    session.history = session.history.slice(-MAX_HISTORY_LENGTH * 2);
  }
  const persisted = guildRecentHistory.get(session.guildId) ?? [];
  pushUnique(persisted, key);
  pushUnique(persisted, titleKey);
  guildRecentHistory.set(
    session.guildId,
    persisted.length > MAX_HISTORY_LENGTH * 2 ? persisted.slice(-MAX_HISTORY_LENGTH * 2) : persisted
  );
}

const GENERIC_ARTIST_LABELS = new Set([
  'youtube',
  'soundcloud',
  'spotify',
  'audius',
  'audio stream',
  'streaming',
  'guard sistem linux store diagnostic',
  'autoplay (otomatis)',
]);

export function formatStartedPlayingLabel(
  track: Pick<InternalTrack, 'title' | 'artist'>
): string {
  const safeTitle = (track.title || '').replace(/[[\]]/g, '').replace(/\s+/g, ' ').trim();
  const safeArtist = (track.artist || '').replace(/[[\]]/g, '').replace(/\s+/g, ' ').trim();
  if (
    !safeArtist ||
    GENERIC_ARTIST_LABELS.has(safeArtist.toLowerCase()) ||
    safeTitle.toLowerCase().includes(safeArtist.toLowerCase())
  ) {
    return safeTitle || safeArtist || 'Unknown Track';
  }
  return `${safeTitle} by ${safeArtist}`;
}

export function buildStartedPlayingEmbed(
  track: Pick<InternalTrack, 'title' | 'artist' | 'url' | 'source'>
): EmbedBuilder {
  const icon = getMusicSourceLogo(track.source, track.url);
  const label = formatStartedPlayingLabel(track);
  const linked = isSafeHttpsUrl(track.url) ? `**[${label}](${track.url})**` : `**${label}**`;
  return new EmbedBuilder().setColor(0x2b2d31).setDescription(`${icon} Started playing ${linked}`);
}

type SendableChannelLike = {
  id?: string;
  send?: (payload: Record<string, unknown>) => Promise<unknown>;
  permissionsFor?: (member: unknown) => { has: (perm: bigint) => boolean } | null;
};

function canBotSendToChannel(guild: Guild | null | undefined, ch: SendableChannelLike): boolean {
  if (typeof ch.send !== 'function') return false;
  const me = guild?.members?.me;
  if (me && typeof ch.permissionsFor === 'function') {
    const perms = ch.permissionsFor(me);
    if (perms && (!perms.has(PermissionFlagsBits.SendMessages) || !perms.has(PermissionFlagsBits.ViewChannel))) {
      return false;
    }
  }
  return true;
}

export function resolveStartedPlayingChannels(session: GuildMusicSession): SendableChannelLike[] {
  // Send to ONE channel only to avoid duplicate notifications:
  // prefer the voice channel's built-in text chat, falling back to session.textChannel.
  const voiceCh = session.guild?.channels?.cache?.get(session.voiceChannelId);
  if (voiceCh && typeof voiceCh === 'object' && canBotSendToChannel(session.guild, voiceCh as SendableChannelLike)) {
    return [voiceCh as SendableChannelLike];
  }
  if (session.textChannel && typeof session.textChannel === 'object' && canBotSendToChannel(session.guild, session.textChannel as SendableChannelLike)) {
    return [session.textChannel as SendableChannelLike];
  }
  return [];
}

async function notifyTrackStarted(session: GuildMusicSession): Promise<void> {
  const track = session.nowPlaying;
  if (!track || track.id === 'test-tone') return;
  const targets = resolveStartedPlayingChannels(session);
  if (targets.length === 0) return;
  const embed = buildStartedPlayingEmbed(track);
  await Promise.all(
    targets.map((ch) => ch.send?.({ embeds: [embed] }).catch(() => undefined))
  );
}

async function playNextTrack(
  session: GuildMusicSession,
  options?: { suppressNotify?: boolean }
): Promise<string | null> {
  if (session.destroyed) return 'Sesi voice sudah berakhir.';
  const generation = ++session.playbackGeneration;
  session.isAdvancing = true;
  cleanupCurrentStream(session);

  try {
    let next = session.queue.shift() ?? null;
    let startedViaAutoplay = false;

    if (!next) {
      const canAutoplay =
        session.autoplay &&
        !session.suppressAutoplayOnce &&
        !session.autoplayInFlight;

      if (canAutoplay) {
        session.autoplayInFlight = true;
        try {
          // If the previous song was a test tone or failed repeatedly, switch to a fresh random seed.
          const effectiveSeed =
            session.lastPlayedTrack?.id === 'test-tone' || session.consecutiveErrors >= 2
              ? null
              : session.lastPlayedTrack;
          const combinedExclude = new Set<string>([
            ...session.history,
            ...(guildRecentHistory.get(session.guildId) ?? []),
          ]);
          const picked = await findRelatedTracks(
            effectiveSeed,
            combinedExclude,
            'Autoplay (Otomatis)',
            6,
            session.guildId
          );
          if (picked.length > 0 && !session.destroyed && generation === session.playbackGeneration && session.queue.length === 0) {
            next = picked[0];
            // Queue the remaining verified playable backups briefly? No — keep queue visually clean for users,
            // only fall back through them internally on error via retry!
            startedViaAutoplay = true;
          }
        } catch {
          // Fall through to retry timer
        } finally {
          session.autoplayInFlight = false;
        }
      }
      if (generation === session.playbackGeneration) {
        session.suppressAutoplayOnce = false;
      }
    }

    if (generation !== session.playbackGeneration || session.destroyed) {
      return null;
    }

    if (!next) {
      session.nowPlaying = null;
      session.state = 'idle';
      if (session.mode247 && session.autoplay && !session.suppressAutoplayOnce) {
        schedule247AutoplayRetry(session);
      } else {
        scheduleIdleDisconnect(session);
      }
      return null;
    }

    clearIdleTimer(session);
    clearRetry247Timer(session);
    session.nowPlaying = next;
    session.state = 'buffering';
    session.lastError = null;
    recordPlayedHistory(session, next);

    try {
      const { resource, engineLabel } = await resolvePlayableResource(session, next, generation);
      if (session.destroyed || generation !== session.playbackGeneration) {
        cleanupCurrentStream(session);
        return null;
      }
      session.player.play(resource);
      session.state = 'playing';
      session.trackStartedAt = Date.now();
      session.consecutiveErrors = 0;
      session.onLog?.(
        `${startedViaAutoplay ? 'Autoplay: ' : 'Memutar: '}${next.title}`,
        `via ${engineLabel} • ${next.requestedBy} • #${session.voiceChannelName}`
      );
      if (!options?.suppressNotify) {
        void notifyTrackStarted(session);
      }
      return null;
    } catch (err) {
      if (session.destroyed || generation !== session.playbackGeneration) {
        return null;
      }
      const msg = err instanceof Error ? err.message : String(err);
      session.lastError = msg;
      session.consecutiveErrors += 1;
      // Remember unplayable tracks so autoplay skips them and never goes silent retrying dead URLs.
      markTrackUnplayable(next);
      session.onLog?.('Lewati lagu tidak bisa diputar', `${next.title}: ${msg}`);
      cleanupCurrentStream(session);
      if (
        session.consecutiveErrors < MAX_AUTOPLAY_SKIP_ATTEMPTS &&
        (session.queue.length > 0 || (session.autoplay && !session.suppressAutoplayOnce))
      ) {
        return await playNextTrack(session);
      }
      session.nowPlaying = null;
      session.state = 'idle';
      if (session.mode247 && session.autoplay && !session.suppressAutoplayOnce) {
        schedule247AutoplayRetry(session, RETRY_247_AUTOPLAY_MS);
      } else {
        scheduleIdleDisconnect(session);
      }
      return msg;
    }
  } finally {
    if (generation === session.playbackGeneration) {
      session.isAdvancing = false;
    }
  }
}

export async function playVoiceTestTone(
  guild: Guild,
  voiceChannel: VoiceBasedChannel,
  onLog?: MusicLogFn
): Promise<MusicGuildSnapshot> {
  const session = await joinGuildVoiceChannel(guild, voiceChannel, {
    skipAutoStartTimer: true,
    onLog,
  });
  const generation = ++session.playbackGeneration;
  cleanupCurrentStream(session);
  clearIdleTimer(session);
  session.nowPlaying = {
    id: 'test-tone',
    title: 'Tes Nada Audio (523 Hz)',
    artist: 'Guard Sistem Linux Store Diagnostic',
    url: 'https://discord.com',
    source: 'direct',
    durationSec: 3,
    durationFormatted: '0:03',
    thumbnailUrl: null,
    requestedBy: 'Diagnostik Audio',
  };
  const resource = await spawnVerifiedOpusResource(session, { kind: 'test_tone' }, generation);
  session.player.play(resource);
  session.state = 'playing';
  session.onLog?.('Tes nada audio diputar', `#${voiceChannel.name}`);
  return getMusicSnapshot(guild.id);
}

function attachConnectionListeners(session: GuildMusicSession, connection: VoiceConnection): void {
  const handleUnrecoverableDisconnect = () => {
    if (session.destroyed || session.recovering) return;
    session.recovering = true;
    const canRejoin = session.mode247 && !session.manualLeave && Boolean(session.guild);
    // Preserve pending user queue across transient reconnects so songs are not lost.
    if (canRejoin && session.queue.length > 0) {
      guildSavedQueue.set(session.guildId, [...session.queue]);
    }
    const rejoinPayload = canRejoin && session.guild
      ? {
          guild: session.guild,
          voiceChannelId: session.voiceChannelId,
          textChannelId: session.textChannelId,
          textChannel: session.textChannel,
          invitedByUserId: session.invitedByUserId,
          onLog: session.onLog,
          onMode247Change: session.onMode247Change,
        }
      : null;
    leaveGuildVoice(session.guildId, { manual: !canRejoin });
    if (rejoinPayload) {
      schedule247Rejoin(rejoinPayload);
    }
  };

  connection.on(VoiceConnectionStatus.Ready, () => {
    if (session.destroyed || session.connection !== connection) return;
    // Reset backoff counters once voice reaches a healthy Ready state.
    pendingRejoinAttempts.delete(session.guildId);
  });

  connection.on(VoiceConnectionStatus.Disconnected, async (_oldState, newState) => {
    if (session.destroyed || session.connection !== connection || session.isConnecting || session.recovering) return;

    const isForcedClose =
      newState.reason === VoiceConnectionDisconnectReason.WebSocketClose && newState.closeCode === 4014;

    if (isForcedClose) {
      // Wait briefly in case Discord is moving the bot to another voice channel.
      try {
        await entersState(connection, VoiceConnectionStatus.Connecting, 5000);
        return;
      } catch {
        handleUnrecoverableDisconnect();
        return;
      }
    }

    try {
      await Promise.race([
        entersState(connection, VoiceConnectionStatus.Signalling, 5000),
        entersState(connection, VoiceConnectionStatus.Connecting, 5000),
      ]);
    } catch {
      if (session.destroyed || session.connection !== connection || session.recovering) return;
      if (connection.rejoinAttempts < 5) {
        session.onLog?.('Menghubungkan ulang voice...', `Percobaan ${connection.rejoinAttempts + 1} di #${session.voiceChannelName}`);
        connection.rejoin();
        try {
          await entersState(connection, VoiceConnectionStatus.Ready, 12_000);
          return;
        } catch {
          // Fall through
        }
      }
      handleUnrecoverableDisconnect();
    }
  });

  connection.on('error', (err) => {
    if (session.destroyed || session.connection !== connection) return;
    session.lastError = `Voice connection error: ${err.message}`;
    session.onLog?.('Voice connection error', err.message);

    // Do NOT destroy the connection while initial joinGuildVoiceChannel handshake is still running —
    // let @discordjs/voice finish retrying internally or fail once cleanly.
    if (session.isConnecting || session.recovering) {
      return;
    }

    if (
      session.mode247 &&
      !session.manualLeave &&
      isRecoverableVoiceSocketError(err.message)
    ) {
      const now = Date.now();
      const last = lastSocketRecoverAt.get(session.guildId) ?? 0;
      if (now - last < SOCKET_ERROR_RECOVER_COOLDOWN_MS) {
        return;
      }
      lastSocketRecoverAt.set(session.guildId, now);
      session.onLog?.(
        'Memulihkan koneksi voice...',
        `Mencoba sambung ulang di tempat di #${session.voiceChannelName}`
      );
      // Try in-place rejoin FIRST so playback, queue, and history stay intact without leaving the channel.
      void (async () => {
        try {
          if (session.destroyed || session.connection !== connection) return;
          if (connection.state.status === VoiceConnectionStatus.Ready) return;
          connection.rejoin();
          await entersState(connection, VoiceConnectionStatus.Ready, 10_000);
        } catch {
          if (!session.destroyed && session.connection === connection && connection.state.status !== VoiceConnectionStatus.Ready) {
            handleUnrecoverableDisconnect();
          }
        }
      })();
    }
  });
}

export interface VoiceStateUpdateLike {
  id: string;
  channelId: string | null;
  guild: {
    id: string;
    channels?: { cache?: { get?: (id: string) => { name?: string } | undefined } };
  };
  channel?: { name?: string } | null;
}

export function handleVoiceStateUpdate(
  botUserId: string | null | undefined,
  oldState: VoiceStateUpdateLike,
  newState: VoiceStateUpdateLike
): 'no_session' | 'ignored_human_leave' | 'bot_moved' | 'scheduled_rejoin' | 'ignored' {
  const guildId = newState.guild?.id ?? oldState.guild?.id;
  if (!guildId) return 'no_session';
  const session = sessions.get(guildId);
  if (!session || session.destroyed) return 'no_session';

  // Never follow the inviter (or any other human user) out when they leave the voice channel.
  if (!botUserId || oldState.id !== botUserId) {
    if (oldState.channelId === session.voiceChannelId && newState.channelId !== session.voiceChannelId) {
      return 'ignored_human_leave';
    }
    return 'ignored';
  }

  // Bot itself was moved to a different voice channel -> follow seamlessly and persist if 24/7.
  if (newState.channelId && newState.channelId !== session.voiceChannelId) {
    session.voiceChannelId = newState.channelId;
    const newName =
      newState.channel?.name ??
      newState.guild.channels?.cache?.get?.(newState.channelId)?.name ??
      session.voiceChannelName;
    session.voiceChannelName = newName;
    if (session.mode247) {
      session.onMode247Change?.(true, session.voiceChannelId, session.textChannelId);
    }
    return 'bot_moved';
  }

  // Bot itself was disconnected unexpectedly while 24/7 mode is active -> schedule auto-rejoin.
  if (oldState.channelId && !newState.channelId && session.mode247 && !session.manualLeave && session.guild) {
    const rejoinPayload = {
      guild: session.guild,
      voiceChannelId: session.voiceChannelId,
      textChannelId: session.textChannelId,
      textChannel: session.textChannel,
      invitedByUserId: session.invitedByUserId,
      onLog: session.onLog,
      onMode247Change: session.onMode247Change,
    };
    leaveGuildVoice(guildId, { manual: false });
    schedule247Rejoin(rejoinPayload);
    return 'scheduled_rejoin';
  }

  return 'ignored';
}

export async function joinGuildVoiceChannel(
  guild: Guild,
  voiceChannel: VoiceBasedChannel,
  options?: {
    textChannelId?: string | null;
    textChannel?: TextBasedChannel | null;
    invitedByUserId?: string | null;
    mode247?: boolean;
    autoStart247?: boolean;
    skipAutoStartTimer?: boolean;
    onLog?: MusicLogFn;
    onMode247Change?: (enabled: boolean, voiceChannelId: string, textChannelId: string | null) => void;
  }
): Promise<GuildMusicSession> {
  ensureSodiumReady();
  clearPendingRejoinTimer(guild.id);

  // Check bot voice permissions explicitly so users get actionable errors instead of silence
  const me = guild.members?.me;
  if (me && typeof voiceChannel.permissionsFor === 'function') {
    const perms = voiceChannel.permissionsFor(me);
    if (perms) {
      if (!perms.has(PermissionFlagsBits.Connect)) {
        throw new Error(`Bot tidak punya izin **Connect** di voice channel #${voiceChannel.name}.`);
      }
      if (voiceChannel.type === ChannelType.GuildVoice && !perms.has(PermissionFlagsBits.Speak)) {
        throw new Error(`Bot tidak punya izin **Speak** di voice channel #${voiceChannel.name}.`);
      }
    }
  }

  const existing = sessions.get(guild.id);
  if (existing && !existing.destroyed) {
    existing.voiceChannelId = voiceChannel.id;
    existing.voiceChannelName = voiceChannel.name;
    existing.guild = guild;
    existing.manualLeave = false;
    if (options?.textChannelId !== undefined) {
      existing.textChannelId = options.textChannelId;
    }
    if (options?.textChannel) {
      existing.textChannel = options.textChannel;
    }
    if (options?.invitedByUserId !== undefined) {
      existing.invitedByUserId = options.invitedByUserId;
    }
    if (options?.mode247 !== undefined) {
      existing.mode247 = options.mode247;
      if (existing.mode247) {
        existing.autoplay = true;
        existing.suppressAutoplayOnce = false;
        clearIdleTimer(existing);
      }
    }
    if (options?.onLog) {
      existing.onLog = options.onLog;
    }
    if (options?.onMode247Change) {
      existing.onMode247Change = options.onMode247Change;
    }
    if (
      existing.connection.joinConfig.channelId !== voiceChannel.id ||
      existing.connection.state?.status === VoiceConnectionStatus.Destroyed
    ) {
      existing.isConnecting = true;
      try {
        const moved = joinVoiceChannel({
          channelId: voiceChannel.id,
          guildId: guild.id,
          adapterCreator: guild.voiceAdapterCreator as unknown as DiscordGatewayAdapterCreator,
          selfDeaf: false,
          selfMute: false,
        });
        existing.connection = moved;
        attachConnectionListeners(existing, moved);
        moved.subscribe(existing.player);
        await entersState(moved, VoiceConnectionStatus.Ready, 15_000).catch(() => undefined);
      } finally {
        existing.isConnecting = false;
      }
    }
    if (voiceChannel.type === ChannelType.GuildStageVoice) {
      await guild.members.me?.voice?.setSuppressed(false).catch(() => undefined);
    }
    if (existing.mode247) {
      existing.onMode247Change?.(true, existing.voiceChannelId, existing.textChannelId);
    }
    if (options?.autoStart247 && existing.mode247 && !existing.nowPlaying && existing.state === 'idle' && existing.queue.length === 0) {
      void playNextTrack(existing);
    } else if (!options?.skipAutoStartTimer && existing.mode247 && existing.autoplay && !existing.nowPlaying && existing.state === 'idle' && existing.queue.length === 0) {
      schedule247AutoplayRetry(existing, AUTO_START_EMPTY_QUEUE_MS);
    }
    return existing;
  }

  const connection = joinVoiceChannel({
    channelId: voiceChannel.id,
    guildId: guild.id,
    adapterCreator: guild.voiceAdapterCreator as unknown as DiscordGatewayAdapterCreator,
    selfDeaf: false,
    selfMute: false,
  });

  const player = createAudioPlayer({
    behaviors: {
      noSubscriber: NoSubscriberBehavior.Play,
      // Tolerate up to 5s (250 * 20ms) of transient container/network jitter before stalling audio.
      maxMissedFrames: 250,
    },
  });

  const mode247Enabled = options?.mode247 ?? false;
  const restoredHistory = [...(guildRecentHistory.get(guild.id) ?? [])];
  const restoredLastPlayed = guildLastPlayed.get(guild.id) ?? null;
  const restoredQueue = guildSavedQueue.get(guild.id) ?? [];
  guildSavedQueue.delete(guild.id);

  const session: GuildMusicSession = {
    guildId: guild.id,
    voiceChannelId: voiceChannel.id,
    voiceChannelName: voiceChannel.name,
    textChannelId: options?.textChannel?.id ?? options?.textChannelId ?? null,
    textChannel: options?.textChannel ?? null,
    connection,
    player,
    currentResource: null,
    currentProcess: null,
    currentSourceStream: null,
    nowPlaying: null,
    lastPlayedTrack: restoredLastPlayed,
    history: restoredHistory,
    queue: [...restoredQueue],
    volume: 85,
    loopMode: 'off',
    autoplay: true,
    mode247: mode247Enabled,
    invitedByUserId: options?.invitedByUserId ?? null,
    manualLeave: false,
    suppressAutoplayOnce: false,
    autoplayInFlight: false,
    state: 'idle',
    lastError: null,
    consecutiveErrors: 0,
    playbackGeneration: 0,
    isAdvancing: false,
    isConnecting: true,
    recovering: false,
    trackStartedAt: 0,
    idleTimer: null,
    retry247Timer: null,
    destroyed: false,
    onLog: options?.onLog,
    onMode247Change: options?.onMode247Change,
    guild,
  };

  sessions.set(guild.id, session);
  attachConnectionListeners(session, connection);
  connection.subscribe(player);

  player.on(AudioPlayerStatus.Playing, () => {
    if (!session.destroyed) {
      session.state = 'playing';
      if (!session.trackStartedAt) {
        session.trackStartedAt = Date.now();
      }
    }
  });

  player.on(AudioPlayerStatus.Paused, () => {
    if (!session.destroyed) {
      session.state = 'paused';
    }
  });

  player.on(AudioPlayerStatus.Idle, () => {
    if (session.destroyed || session.isAdvancing) return;
    const finished = session.nowPlaying;
    const playedMs = session.trackStartedAt > 0 ? Date.now() - session.trackStartedAt : 0;
    session.trackStartedAt = 0;

    if (finished && finished.id !== 'test-tone') {
      // If a full-length song stopped abruptly within 18s (e.g. broken HLS stream), black-list it so autoplay won't repeat it.
      if (
        playedMs > 0 &&
        playedMs < ABNORMAL_SHORT_PLAY_MS &&
        finished.durationSec !== null &&
        finished.durationSec >= 60 &&
        session.loopMode !== 'track'
      ) {
        markTrackUnplayable(finished);
        session.onLog?.(
          'Stream terputus lebih awal, lanjut lagu berikutnya',
          `${finished.title} (berhenti setelah ${Math.round(playedMs / 1000)} dtk)`
        );
      } else if (session.loopMode === 'track') {
        session.queue.unshift(finished);
      } else if (session.loopMode === 'queue') {
        session.queue.push(finished);
      }
    }
    void playNextTrack(session);
  });

  player.on('error', (err) => {
    if (session.destroyed || session.isAdvancing) return;
    session.lastError = `Pemutar audio error: ${err.message}`;
    session.onLog?.('Error pemutar audio', err.message);
    void playNextTrack(session);
  });

  try {
    await entersState(connection, VoiceConnectionStatus.Ready, 20_000);
    session.isConnecting = false;
    pendingRejoinAttempts.delete(guild.id);
    if (voiceChannel.type === ChannelType.GuildStageVoice) {
      await guild.members.me?.voice?.setSuppressed(false).catch(() => undefined);
    }
  } catch {
    session.isConnecting = false;
    leaveGuildVoice(guild.id, { manual: false });
    throw new Error(
      `Bot gagal masuk ke voice channel #${voiceChannel.name}. Pastikan bot punya izin Connect & Speak.`
    );
  }

  options?.onLog?.(
    `Join voice channel #${voiceChannel.name}${session.mode247 ? ' (Mode 24/7)' : ''}`,
    `Server: ${guild.name}`
  );
  if (session.mode247) {
    session.onMode247Change?.(true, session.voiceChannelId, session.textChannelId);
  }
  if (options?.autoStart247 && session.mode247 && !session.nowPlaying) {
    void playNextTrack(session);
  } else if (!options?.skipAutoStartTimer && session.mode247 && session.autoplay && !session.nowPlaying) {
    // Auto-start shortly after joining so voice guard never sits silent.
    schedule247AutoplayRetry(session, AUTO_START_EMPTY_QUEUE_MS);
  } else if (!options?.skipAutoStartTimer && !session.mode247) {
    scheduleIdleDisconnect(session);
  }
  return session;
}

export function leaveGuildVoice(guildId: string, options?: { manual?: boolean }): boolean {
  const isManual = options?.manual ?? true;
  if (isManual) {
    clearPendingRejoinTimer(guildId);
  }
  const session = sessions.get(guildId);
  if (!session) return false;
  session.manualLeave = isManual;
  session.destroyed = true;
  clearIdleTimer(session);
  clearRetry247Timer(session);
  if (isManual) {
    session.onMode247Change?.(false, session.voiceChannelId, session.textChannelId);
  }
  cleanupCurrentStream(session);
  session.queue = [];
  session.nowPlaying = null;
  session.state = 'idle';
  try {
    session.player.stop(true);
  } catch {
    // Ignore
  }
  try {
    session.connection.destroy();
  } catch {
    // Ignore
  }
  sessions.delete(guildId);
  return true;
}

export function destroyAllMusicSessions(): void {
  for (const guildId of Array.from(pendingRejoinTimers.keys())) {
    clearPendingRejoinTimer(guildId);
  }
  for (const guildId of Array.from(sessions.keys())) {
    leaveGuildVoice(guildId, { manual: false });
  }
}

export async function enqueueAndPlayTracks(
  guild: Guild,
  voiceChannel: VoiceBasedChannel,
  tracks: InternalTrack[],
  options?: {
    textChannel?: TextBasedChannel | null;
    invitedByUserId?: string | null;
    mode247?: boolean;
    suppressStartNotice?: boolean;
    onLog?: MusicLogFn;
    onMode247Change?: (enabled: boolean, voiceChannelId: string, textChannelId: string | null) => void;
  }
): Promise<{ session: GuildMusicSession; added: number; startedNow: boolean; playError: string | null }> {
  const session = await joinGuildVoiceChannel(guild, voiceChannel, {
    textChannelId: options?.textChannel?.id ?? undefined,
    textChannel: options?.textChannel ?? null,
    invitedByUserId: options?.invitedByUserId,
    mode247: options?.mode247,
    skipAutoStartTimer: true,
    onLog: options?.onLog,
    onMode247Change: options?.onMode247Change,
  });

  const remainingSlots = Math.max(0, MAX_QUEUE_LENGTH - session.queue.length);
  if (remainingSlots <= 0) {
    throw new Error(`Antrean penuh (maksimal ${MAX_QUEUE_LENGTH} lagu).`);
  }

  const toAdd = tracks.slice(0, remainingSlots);
  session.suppressAutoplayOnce = false;
  session.queue.push(...toAdd);
  clearIdleTimer(session);
  clearRetry247Timer(session);

  const shouldStart = !session.nowPlaying && session.state === 'idle';
  let playError: string | null = null;
  if (shouldStart) {
    playError = await playNextTrack(session, { suppressNotify: options?.suppressStartNotice });
  }

  return {
    session,
    added: toAdd.length,
    startedNow: shouldStart && !playError,
    playError,
  };
}

export function controlMusic(
  guildId: string,
  action: 'pause' | 'resume' | 'toggle' | 'skip' | 'stop' | 'shuffle' | 'loop' | 'autoplay' | 'mode247' | 'volume' | 'remove',
  value?: string | number,
  index?: number
): { ok: boolean; message: string; snapshot: MusicGuildSnapshot } {
  const session = sessions.get(guildId);
  if (!session || session.destroyed) {
    return {
      ok: false,
      message: 'Bot sedang tidak berada di voice channel.',
      snapshot: getMusicSnapshot(guildId),
    };
  }

  switch (action) {
    case 'pause':
      session.player.pause();
      session.state = 'paused';
      return { ok: true, message: 'Lagu dijeda.', snapshot: getMusicSnapshot(guildId) };

    case 'resume':
      session.player.unpause();
      session.state = 'playing';
      return { ok: true, message: 'Lagu dilanjutkan.', snapshot: getMusicSnapshot(guildId) };

    case 'toggle':
      if (session.state === 'paused') {
        session.player.unpause();
        session.state = 'playing';
        return { ok: true, message: 'Lagu dilanjutkan.', snapshot: getMusicSnapshot(guildId) };
      }
      session.player.pause();
      session.state = 'paused';
      return { ok: true, message: 'Lagu dijeda.', snapshot: getMusicSnapshot(guildId) };

    case 'skip': {
      const skipped = session.nowPlaying?.title ?? 'lagu';
      session.suppressAutoplayOnce = false;
      clearRetry247Timer(session);
      if (session.loopMode === 'track') {
        session.loopMode = 'off';
      }
      session.playbackGeneration += 1;
      session.trackStartedAt = 0;
      // Set isAdvancing before player.stop(true) so synchronous Idle emission does not double-skip.
      session.isAdvancing = true;
      cleanupCurrentStream(session);
      session.player.stop(true);
      void playNextTrack(session);
      return { ok: true, message: `Melewati **${skipped}**.`, snapshot: getMusicSnapshot(guildId) };
    }

    case 'stop':
      session.playbackGeneration += 1;
      session.trackStartedAt = 0;
      session.isAdvancing = false;
      session.queue = [];
      session.loopMode = 'off';
      session.suppressAutoplayOnce = true;
      session.nowPlaying = null;
      session.state = 'idle';
      clearRetry247Timer(session);
      cleanupCurrentStream(session);
      session.player.stop(true);
      scheduleIdleDisconnect(session);
      return {
        ok: true,
        message: session.mode247
          ? 'Pemutaran dihentikan & antrean dikosongkan (bot tetap stay di voice karena Mode 24/7 aktif).'
          : 'Pemutaran dihentikan & antrean dikosongkan.',
        snapshot: getMusicSnapshot(guildId),
      };

    case 'shuffle': {
      for (let i = session.queue.length - 1; i > 0; i--) {
        const j = crypto.randomInt(0, i + 1);
        [session.queue[i], session.queue[j]] = [session.queue[j], session.queue[i]];
      }
      return { ok: true, message: `Antrean diacak (${session.queue.length} lagu).`, snapshot: getMusicSnapshot(guildId) };
    }

    case 'loop': {
      const requested = typeof value === 'string' ? value : null;
      if (requested === 'off' || requested === 'track' || requested === 'queue') {
        session.loopMode = requested;
      } else {
        const order: MusicLoopMode[] = ['off', 'track', 'queue'];
        session.loopMode = order[(order.indexOf(session.loopMode) + 1) % order.length];
      }
      const label =
        session.loopMode === 'off'
          ? 'Mati'
          : session.loopMode === 'track'
            ? 'Ulangi 1 Lagu'
            : 'Ulangi Antrean';
      return { ok: true, message: `Mode loop: **${label}**.`, snapshot: getMusicSnapshot(guildId) };
    }

    case 'autoplay': {
      const requested = typeof value === 'string' ? value.toLowerCase() : null;
      if (requested === 'on' || requested === 'true' || requested === '1') {
        session.autoplay = true;
      } else if (requested === 'off' || requested === 'false' || requested === '0') {
        session.autoplay = false;
      } else {
        session.autoplay = !session.autoplay;
      }
      session.suppressAutoplayOnce = false;
      clearRetry247Timer(session);
      // If autoplay was just turned ON while idle, start a random/related song immediately!
      if (session.autoplay && !session.nowPlaying && session.state === 'idle' && session.queue.length === 0) {
        void playNextTrack(session);
      }
      return {
        ok: true,
        message: session.autoplay
          ? 'Autoplay: **AKTIF** (bot otomatis memutar lagu random/terkait saat antrean habis).'
          : 'Autoplay: **MATI**.',
        snapshot: getMusicSnapshot(guildId),
      };
    }

    case 'mode247': {
      const requested = typeof value === 'string' ? value.toLowerCase() : null;
      if (requested === 'on' || requested === 'true' || requested === '1') {
        session.mode247 = true;
      } else if (requested === 'off' || requested === 'false' || requested === '0') {
        session.mode247 = false;
      } else {
        session.mode247 = !session.mode247;
      }
      if (session.mode247) {
        session.autoplay = true;
        session.suppressAutoplayOnce = false;
        clearIdleTimer(session);
        session.onMode247Change?.(true, session.voiceChannelId, session.textChannelId);
        if (!session.nowPlaying && session.state === 'idle' && session.queue.length === 0) {
          void playNextTrack(session);
        }
      } else {
        clearRetry247Timer(session);
        session.onMode247Change?.(false, session.voiceChannelId, session.textChannelId);
        if (!session.nowPlaying && session.state === 'idle' && session.queue.length === 0) {
          scheduleIdleDisconnect(session);
        }
      }
      return {
        ok: true,
        message: session.mode247
          ? 'Mode 24/7: **AKTIF** (bot terus memutar lagu 24 jam nonstop & tidak ikut keluar walau pengundang keluar dari voice).'
          : 'Mode 24/7: **MATI** (bot akan otomatis keluar jika idle 5 menit).',
        snapshot: getMusicSnapshot(guildId),
      };
    }

    case 'volume': {
      const raw = Number(value);
      if (!Number.isFinite(raw)) {
        return { ok: false, message: 'Volume harus angka 1–150.', snapshot: getMusicSnapshot(guildId) };
      }
      const clamped = Math.max(1, Math.min(150, Math.round(raw)));
      session.volume = clamped;
      return {
        ok: true,
        message: `Volume diatur ke **${clamped}%** (berlaku mulai lagu berikutnya).`,
        snapshot: getMusicSnapshot(guildId),
      };
    }

    case 'remove': {
      if (typeof index !== 'number' || !Number.isInteger(index) || index < 0 || index >= session.queue.length) {
        return { ok: false, message: 'Indeks lagu di antrean tidak valid.', snapshot: getMusicSnapshot(guildId) };
      }
      const [removed] = session.queue.splice(index, 1);
      return { ok: true, message: `Menghapus **${removed.title}** dari antrean.`, snapshot: getMusicSnapshot(guildId) };
    }
  }
}

export function getMusicSnapshot(guildId: string): MusicGuildSnapshot {
  const session = sessions.get(guildId);
  if (!session || session.destroyed) {
    return {
      guildId,
      connected: false,
      voiceChannelId: null,
      voiceChannelName: null,
      state: 'idle',
      volume: 85,
      loopMode: 'off',
      autoplay: true,
      mode247: false,
      invitedByUserId: null,
      nowPlaying: null,
      queue: [],
      lastError: null,
    };
  }
  return {
    guildId: session.guildId,
    connected: true,
    voiceChannelId: session.voiceChannelId,
    voiceChannelName: session.voiceChannelName,
    state: session.state,
    volume: session.volume,
    loopMode: session.loopMode,
    autoplay: session.autoplay,
    mode247: session.mode247,
    invitedByUserId: session.invitedByUserId,
    nowPlaying: session.nowPlaying
      ? {
          id: session.nowPlaying.id,
          title: session.nowPlaying.title,
          artist: session.nowPlaying.artist,
          url: session.nowPlaying.url,
          source: session.nowPlaying.source,
          durationSec: session.nowPlaying.durationSec,
          durationFormatted: session.nowPlaying.durationFormatted,
          thumbnailUrl: session.nowPlaying.thumbnailUrl,
          requestedBy: session.nowPlaying.requestedBy,
        }
      : null,
    queue: session.queue.slice(0, 25).map((t) => ({
      id: t.id,
      title: t.title,
      artist: t.artist,
      url: t.url,
      source: t.source,
      durationSec: t.durationSec,
      durationFormatted: t.durationFormatted,
      thumbnailUrl: t.thumbnailUrl,
      requestedBy: t.requestedBy,
    })),
    lastError: session.lastError,
  };
}

export function getAllMusicSnapshots(): MusicGuildSnapshot[] {
  const out: MusicGuildSnapshot[] = [];
  for (const [guildId, session] of sessions.entries()) {
    if (!session.destroyed) {
      out.push(getMusicSnapshot(guildId));
    }
  }
  return out;
}

export function isVoiceChannelValid(channel: unknown): channel is VoiceBasedChannel {
  if (!channel || typeof channel !== 'object') return false;
  const type = (channel as { type?: number }).type;
  return type === ChannelType.GuildVoice || type === ChannelType.GuildStageVoice;
}

const SOURCE_LABELS: Record<MusicSourceKind, string> = {
  youtube: 'YouTube',
  spotify: 'Spotify',
  soundcloud: 'SoundCloud',
  direct: 'Direct Audio',
  other: 'Streaming',
};

export function buildNowPlayingEmbed(snapshot: MusicGuildSnapshot): EmbedBuilder {
  const track = snapshot.nowPlaying;
  if (!track) {
    return new EmbedBuilder()
      .setColor(0x6366f1)
      .setTitle('Pemutar Musik Guard Sistem Linux Store')
      .setDescription(
        snapshot.connected
          ? `Terhubung di <#${snapshot.voiceChannelId}>. Gunakan \`/play <link/judul>\` untuk mulai memutar lagu.`
          : 'Tidak ada lagu yang sedang diputar.'
      );
  }

  const loopText =
    snapshot.loopMode === 'track' ? '1 Lagu' : snapshot.loopMode === 'queue' ? 'Antrean' : 'Mati';
  const stateText =
    snapshot.state === 'paused' ? 'Dijeda' : snapshot.state === 'buffering' ? 'Memuat...' : 'Memutar';

  const embed = new EmbedBuilder()
    .setColor(track.source === 'spotify' ? 0x1db954 : track.source === 'youtube' ? 0xff0033 : 0x6366f1)
    .setTitle(`🎵 ${stateText}`)
    .setDescription(`**[${track.title}](${track.url})**\n${track.artist}`)
    .addFields(
      { name: 'Sumber', value: SOURCE_LABELS[track.source], inline: true },
      { name: 'Durasi', value: track.durationFormatted, inline: true },
      { name: 'Volume', value: `${snapshot.volume}%`, inline: true },
      { name: 'Loop', value: loopText, inline: true },
      { name: 'Autoplay', value: snapshot.autoplay ? 'ON' : 'OFF', inline: true },
      { name: 'Mode 24/7', value: snapshot.mode247 ? 'ON' : 'OFF', inline: true },
      { name: 'Antrean', value: `${snapshot.queue.length} lagu`, inline: true },
      { name: 'Diminta oleh', value: track.requestedBy, inline: true }
    );

  if (track.thumbnailUrl && isSafeHttpsUrl(track.thumbnailUrl)) {
    embed.setThumbnail(track.thumbnailUrl);
  }
  return embed;
}

export function buildMusicControlRows(snapshot: MusicGuildSnapshot): ActionRowBuilder<ButtonBuilder>[] {
  const isPaused = snapshot.state === 'paused';
  const loopLabel =
    snapshot.loopMode === 'track' ? 'Loop: Lagu' : snapshot.loopMode === 'queue' ? 'Loop: Queue' : 'Loop: Off';

  const row1 = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId('music:toggle')
      .setLabel(isPaused ? 'Resume' : 'Pause')
      .setStyle(isPaused ? ButtonStyle.Success : ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('music:skip')
      .setLabel('Skip')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId('music:loop')
      .setLabel(loopLabel)
      .setStyle(snapshot.loopMode === 'off' ? ButtonStyle.Secondary : ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId('music:stop')
      .setLabel('Stop')
      .setStyle(ButtonStyle.Danger),
    new ButtonBuilder()
      .setCustomId('music:leave')
      .setLabel('Leave')
      .setStyle(ButtonStyle.Danger)
  );
  const row2 = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId('music:autoplay')
      .setLabel(snapshot.autoplay ? 'Autoplay: ON' : 'Autoplay: OFF')
      .setStyle(snapshot.autoplay ? ButtonStyle.Success : ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('music:247')
      .setLabel(snapshot.mode247 ? '24/7: ON' : '24/7: OFF')
      .setStyle(snapshot.mode247 ? ButtonStyle.Success : ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('music:shuffle')
      .setLabel('Shuffle')
      .setStyle(ButtonStyle.Secondary)
  );
  return [row1, row2];
}

export function buildQueueEmbed(snapshot: MusicGuildSnapshot): EmbedBuilder {
  const embed = new EmbedBuilder().setColor(0x6366f1).setTitle('Daftar Antrean Musik');
  const lines: string[] = [];
  if (snapshot.nowPlaying) {
    lines.push(
      `**Sedang Diputar:**\n[${snapshot.nowPlaying.title}](${snapshot.nowPlaying.url}) (${snapshot.nowPlaying.durationFormatted}) • ${snapshot.nowPlaying.requestedBy}\n`
    );
  }
  if (snapshot.queue.length === 0) {
    lines.push('Antrean berikutnya kosong. Tambahkan lagu dengan `/play <link/judul>`.');
  } else {
    lines.push('**Berikutnya:**');
    snapshot.queue.slice(0, 15).forEach((t, i) => {
      lines.push(`**${i + 1}.** [${t.title}](${t.url}) (${t.durationFormatted}) — ${SOURCE_LABELS[t.source]}`);
    });
    if (snapshot.queue.length > 15) {
      lines.push(`...dan ${snapshot.queue.length - 15} lagu lainnya.`);
    }
  }
  embed.setDescription(lines.join('\n').slice(0, 4000));
  return embed;
}
