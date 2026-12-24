import { createCanvas } from '@napi-rs/canvas';
import type { Client } from 'discord.js';
import type { MusicSourceKind } from '../src/types.ts';

export type MusicLogoKey = 'spotify' | 'youtube' | 'soundcloud' | 'audius' | 'direct';

export const MUSIC_LOGO_EMOJI_NAMES: Record<MusicLogoKey, string> = {
  spotify: 'linux_src_spotify',
  youtube: 'linux_src_youtube',
  soundcloud: 'linux_src_soundcloud',
  audius: 'linux_src_audius',
  direct: 'linux_src_direct',
};

const FALLBACK_SOURCE_ICONS: Record<MusicLogoKey, string> = {
  spotify: '🟢',
  youtube: '🔴',
  soundcloud: '🟠',
  audius: '🟣',
  direct: '🎵',
};

const resolvedEmojiStrings = new Map<MusicLogoKey, string>();

export function setMusicSourceEmojiMap(entries: Partial<Record<MusicLogoKey, string>>): void {
  for (const key of Object.keys(MUSIC_LOGO_EMOJI_NAMES) as MusicLogoKey[]) {
    const val = entries[key];
    if (val && /^<a?:[a-zA-Z0-9_]+:\d+>$/.test(val)) {
      resolvedEmojiStrings.set(key, val);
    } else if (key in entries && !val) {
      resolvedEmojiStrings.delete(key);
    }
  }
}

export function clearMusicSourceEmojiMap(): void {
  resolvedEmojiStrings.clear();
}

export function resolveMusicLogoKey(source: MusicSourceKind, url?: string | null): MusicLogoKey {
  if (url && /audius\.co/i.test(url)) return 'audius';
  if (source === 'spotify') return 'spotify';
  if (source === 'youtube') return 'youtube';
  if (source === 'soundcloud') return 'soundcloud';
  return 'direct';
}

export function getMusicSourceLogo(source: MusicSourceKind, url?: string | null): string {
  const key = resolveMusicLogoKey(source, url);
  return resolvedEmojiStrings.get(key) ?? FALLBACK_SOURCE_ICONS[key];
}

function drawRoundedRect(
  ctx: ReturnType<ReturnType<typeof createCanvas>['getContext']>,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export function renderMusicSourceLogoBuffer(key: MusicLogoKey): Buffer {
  const size = 128;
  const canvas = createCanvas(size, size);
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  if (key === 'spotify') {
    // Spotify green circle with 3 crisp curved dark soundwave arcs
    ctx.fillStyle = '#1DB954';
    ctx.beginPath();
    ctx.arc(64, 64, 54, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#121212';
    ctx.lineCap = 'round';

    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(60, 96, 53, -Math.PI * 0.72, -Math.PI * 0.25);
    ctx.stroke();

    ctx.lineWidth = 8.5;
    ctx.beginPath();
    ctx.arc(60, 96, 37, -Math.PI * 0.73, -Math.PI * 0.24);
    ctx.stroke();

    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(60, 96, 22, -Math.PI * 0.74, -Math.PI * 0.23);
    ctx.stroke();
  } else if (key === 'youtube') {
    // Classic YouTube red rounded rectangle with centered white play triangle
    ctx.fillStyle = '#FF0000';
    drawRoundedRect(ctx, 8, 25, 112, 78, 22);
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.moveTo(51, 45);
    ctx.lineTo(51, 83);
    ctx.lineTo(85, 64);
    ctx.closePath();
    ctx.fill();
  } else if (key === 'soundcloud') {
    // SoundCloud vibrant orange-amber circular badge with white cloud + equalizer bars
    const grad = ctx.createLinearGradient(0, 10, 0, 118);
    grad.addColorStop(0, '#FF8800');
    grad.addColorStop(1, '#FF5500');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(64, 64, 54, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    // Left vertical soundwave bars
    const bars: Array<[number, number, number, number]> = [
      [25, 64, 5.5, 18],
      [34, 56, 5.5, 26],
      [43, 50, 5.5, 32],
      [52, 54, 5.5, 28],
    ];
    for (const [bx, by, bw, bh] of bars) {
      drawRoundedRect(ctx, bx, by, bw, bh, 2.7);
      ctx.fill();
    }

    // Right smooth cloud body
    ctx.beginPath();
    ctx.arc(76, 58, 17, Math.PI, Math.PI * 1.92);
    ctx.arc(92, 69, 13, Math.PI * 1.35, Math.PI * 0.5);
    ctx.lineTo(63, 82);
    ctx.quadraticCurveTo(60, 82, 60, 79);
    ctx.lineTo(60, 55);
    ctx.closePath();
    ctx.fill();
  } else if (key === 'audius') {
    // Audius purple-magenta gradient circle with stylized white A-wave mark
    const grad = ctx.createLinearGradient(14, 114, 114, 14);
    grad.addColorStop(0, '#CC0FE0');
    grad.addColorStop(1, '#7E1BCC');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(64, 64, 54, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 9;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(40, 86);
    ctx.lineTo(64, 38);
    ctx.lineTo(88, 86);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(50, 72);
    ctx.lineTo(78, 72);
    ctx.stroke();
  } else {
    // Direct / generic audio source badge: indigo circle with crisp white eighth note
    ctx.fillStyle = '#5865F2';
    ctx.beginPath();
    ctx.arc(64, 64, 54, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    // Note head
    ctx.beginPath();
    ctx.ellipse(54, 80, 14, 10, -0.32, 0, Math.PI * 2);
    ctx.fill();
    // Stem
    drawRoundedRect(ctx, 63, 35, 9, 44, 4);
    ctx.fill();
    // Flag
    ctx.beginPath();
    ctx.moveTo(67, 35);
    ctx.quadraticCurveTo(96, 40, 91, 61);
    ctx.quadraticCurveTo(85, 50, 70, 49);
    ctx.closePath();
    ctx.fill();
  }

  return canvas.toBuffer('image/png');
}

export async function ensureMusicSourceApplicationEmojis(
  client: Client,
  onLog?: (summary: string, detail: string) => void
): Promise<Partial<Record<MusicLogoKey, string>>> {
  const result: Partial<Record<MusicLogoKey, string>> = {};
  const emojiManager = client.application?.emojis;
  if (!emojiManager || typeof emojiManager.fetch !== 'function') {
    return result;
  }

  try {
    const existing = await emojiManager.fetch();
    const byName = new Map<string, string>();
    for (const emoji of existing.values()) {
      if (emoji.name) {
        byName.set(emoji.name.toLowerCase(), `<:${emoji.name}:${emoji.id}>`);
      }
    }

    let createdCount = 0;
    for (const key of Object.keys(MUSIC_LOGO_EMOJI_NAMES) as MusicLogoKey[]) {
      const emojiName = MUSIC_LOGO_EMOJI_NAMES[key];
      const found = byName.get(emojiName.toLowerCase());
      if (found) {
        result[key] = found;
        continue;
      }
      if (typeof emojiManager.create !== 'function') continue;
      try {
        const attachment = renderMusicSourceLogoBuffer(key);
        const created = await emojiManager.create({ attachment, name: emojiName });
        if (created?.id && created?.name) {
          result[key] = `<:${created.name}:${created.id}>`;
          createdCount += 1;
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        onLog?.(`Gagal unggah logo musik ${key}`, msg);
      }
    }

    setMusicSourceEmojiMap(result);
    if (createdCount > 0) {
      onLog?.(
        'Logo sumber musik tersinkron',
        `${createdCount} emoji aplikasi (YouTube, Spotify, SoundCloud, Audius, Audio) aktif di semua server.`
      );
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    onLog?.('Sinkronisasi logo musik tertunda', msg);
  }

  return result;
}
