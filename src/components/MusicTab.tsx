import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import {
  Headphones,
  LogOut,
  Music2,
  Pause,
  Play,
  Radio,
  Repeat,
  Shuffle,
  SkipForward,
  Square,
  Trash2,
  Volume2,
} from 'lucide-react';
import type { BotStatusSnapshot, MusicGuildSnapshot } from '../types';

interface MusicTabProps {
  status: BotStatusSnapshot;
  prefix: string;
}

export function MusicTab({ status, prefix }: MusicTabProps) {
  const [music, setMusic] = useState<MusicGuildSnapshot | null>(null);
  const [manualGuildId, setManualGuildId] = useState<string>('');
  const [selectedVoiceId, setSelectedVoiceId] = useState('');
  const [query, setQuery] = useState('');
  const [volumeDraft, setVolumeDraft] = useState(80);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const effectiveGuildId = manualGuildId || music?.guildId || status.primaryGuildId || status.guilds[0]?.id || '';
  const selectedGuild =
    status.guilds.find((g) => g.id === effectiveGuildId) ??
    status.guilds.find((g) => g.id === status.primaryGuildId) ??
    status.guilds[0] ??
    null;
  const voiceChannels = selectedGuild?.channels.filter((c) => c.type === 'voice') ?? [];
  const activeGuilds = music?.activeGuilds ?? [];
  const otherActiveGuild = activeGuilds.find((g) => g.guildId !== effectiveGuildId) ?? null;

  const fetchMusicStatus = useCallback(async (overrideGuildId?: string) => {
    try {
      const targetId = overrideGuildId !== undefined ? overrideGuildId : manualGuildId;
      const url = targetId
        ? `/api/bot/music/status?guildId=${encodeURIComponent(targetId)}`
        : '/api/bot/music/status';
      const res = await fetch(url);
      if (!res.ok) return;
      const snap = (await res.json()) as MusicGuildSnapshot;
      setMusic(snap);
      setVolumeDraft(snap.volume);
      if (snap.connected && snap.voiceChannelId && (!manualGuildId || manualGuildId === snap.guildId)) {
        setSelectedVoiceId(snap.voiceChannelId);
      }
    } catch {
      // Ignore transient poll error
    }
  }, [manualGuildId]);

  useEffect(() => {
    void fetchMusicStatus();
    const timer = setInterval(() => {
      void fetchMusicStatus();
    }, 3000);
    return () => clearInterval(timer);
  }, [fetchMusicStatus]);

  useEffect(() => {
    const validIds = new Set(voiceChannels.map((c) => c.id));
    if (voiceChannels.length === 0) {
      if (selectedVoiceId) setSelectedVoiceId('');
      return;
    }
    if (!selectedVoiceId || !validIds.has(selectedVoiceId)) {
      if (music?.connected && music.guildId === selectedGuild?.id && music.voiceChannelId && validIds.has(music.voiceChannelId)) {
        setSelectedVoiceId(music.voiceChannelId);
      } else {
        setSelectedVoiceId(voiceChannels[0].id);
      }
    }
  }, [selectedVoiceId, voiceChannels, music?.connected, music?.guildId, music?.voiceChannelId, selectedGuild?.id]);

  function handleSelectGuild(nextGuildId: string) {
    setManualGuildId(nextGuildId);
    setSelectedVoiceId('');
    void fetchMusicStatus(nextGuildId);
  }

  async function handleJoin() {
    if (!selectedVoiceId) {
      setFeedback({ type: 'err', text: 'Pilih voice channel terlebih dahulu.' });
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/bot/music/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ guildId: selectedGuild?.id || effectiveGuildId || undefined, channelId: selectedVoiceId }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'err', text: data.error ?? 'Gagal masuk ke voice channel.' });
        return;
      }
      setMusic(data.snapshot);
      setFeedback({ type: 'ok', text: data.message });
    } catch {
      setFeedback({ type: 'err', text: 'Gagal menghubungi server.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleLeave() {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/bot/music/leave', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ guildId: music?.guildId || effectiveGuildId || undefined }),
      });
      const data = await res.json();
      if (res.ok) {
        setMusic(data.snapshot);
        setFeedback({ type: 'ok', text: data.message });
      }
    } catch {
      setFeedback({ type: 'err', text: 'Gagal menghubungi server.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleTestTone() {
    const targetId = selectedVoiceId || music?.voiceChannelId;
    if (!targetId) {
      setFeedback({ type: 'err', text: 'Pilih voice channel terlebih dahulu.' });
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/bot/music/test-tone', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ guildId: selectedGuild?.id || effectiveGuildId || undefined, channelId: targetId }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'err', text: data.error ?? 'Gagal memutar nada tes.' });
        return;
      }
      setMusic(data.snapshot);
      setFeedback({ type: 'ok', text: data.message });
    } catch {
      setFeedback({ type: 'err', text: 'Gagal menghubungi server.' });
    } finally {
      setBusy(false);
    }
  }

  async function handlePlay(e: FormEvent) {
    e.preventDefault();
    if (!query.trim()) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/bot/music/play', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          guildId: selectedGuild?.id || effectiveGuildId || undefined,
          query: query.trim(),
          channelId: selectedVoiceId || music?.voiceChannelId || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'err', text: data.error ?? 'Gagal memutar lagu.' });
        return;
      }
      setMusic(data.snapshot);
      setQuery('');
      setFeedback({ type: 'ok', text: data.message });
    } catch {
      setFeedback({ type: 'err', text: 'Gagal menghubungi server.' });
    } finally {
      setBusy(false);
    }
  }

  async function sendControl(
    action: 'toggle' | 'skip' | 'stop' | 'shuffle' | 'loop' | 'autoplay' | 'mode247' | 'volume' | 'remove',
    extra?: { value?: number | string; index?: number; channelId?: string }
  ) {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/bot/music/control', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          guildId: selectedGuild?.id || music?.guildId || effectiveGuildId || undefined,
          action,
          ...extra,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'err', text: data.error ?? data.message ?? 'Perintah gagal.' });
        return;
      }
      setMusic(data.snapshot);
      setFeedback({ type: 'ok', text: data.message.replace(/\*\*/g, '') });
    } catch {
      setFeedback({ type: 'err', text: 'Gagal menghubungi server.' });
    } finally {
      setBusy(false);
    }
  }

  const loopLabel =
    music?.loopMode === 'track'
      ? 'Loop: 1 Lagu'
      : music?.loopMode === 'queue'
        ? 'Loop: Antrean'
        : 'Loop: Off';

  const sourceBadge = (source: string) => {
    switch (source) {
      case 'spotify':
        return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30';
      case 'youtube':
        return 'bg-rose-500/15 text-rose-300 border-rose-500/30';
      case 'soundcloud':
        return 'bg-amber-500/15 text-amber-300 border-amber-500/30';
      default:
        return 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30';
    }
  };

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-slate-100">
              <Headphones className="h-5 w-5 text-indigo-400" />
              Koneksi Voice Channel
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              Ajak bot masuk ke voice channel Discord lalu putar lagu dari YouTube, Spotify, SoundCloud, atau link audio langsung.
            </p>
          </div>
          <div className="text-xs font-medium text-slate-300">
            Status:{' '}
            <span className={music?.connected ? 'text-emerald-400' : 'text-slate-400'}>
              {music?.connected
                ? `Terhubung di #${music.voiceChannelName}${music.guildName ? ` • ${music.guildName}` : selectedGuild ? ` • ${selectedGuild.name}` : ''}`
                : otherActiveGuild
                  ? `Aktif di ${otherActiveGuild.guildName} (#${otherActiveGuild.voiceChannelName})`
                  : 'Belum terhubung'}
            </span>
          </div>
        </div>

        {otherActiveGuild && !music?.connected && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2 text-xs text-emerald-200">
            <span>
              Bot terdeteksi aktif di voice <strong>#{otherActiveGuild.voiceChannelName}</strong> di server{' '}
              <strong>{otherActiveGuild.guildName}</strong>.
            </span>
            <button
              type="button"
              onClick={() => handleSelectGuild('')}
              className="rounded-md bg-emerald-600/30 px-2.5 py-1 font-semibold text-emerald-100 hover:bg-emerald-600/50"
            >
              Pindah ke Server Ini
            </button>
          </div>
        )}

        <div className="mt-5 flex flex-col gap-3 sm:flex-row">
          {status.guilds.length > 0 && (
            <select
              value={manualGuildId}
              onChange={(e) => handleSelectGuild(e.target.value)}
              aria-label="Pilih server Discord"
              className="rounded-lg border border-slate-800 bg-slate-950 px-3 py-2.5 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none sm:max-w-[230px]"
            >
              <option value="">
                Auto{music?.guildName ? `: ${music.guildName}` : ''}
              </option>
              {status.guilds.map((g) => {
                const active = activeGuilds.find((a) => a.guildId === g.id);
                return (
                  <option key={g.id} value={g.id}>
                    {active ? `🟢 ${g.name} (#${active.voiceChannelName})` : g.name}
                  </option>
                );
              })}
            </select>
          )}

          <select
            value={selectedVoiceId}
            onChange={(e) => setSelectedVoiceId(e.target.value)}
            className="flex-1 rounded-lg border border-slate-800 bg-slate-950 px-3 py-2.5 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
          >
            {voiceChannels.length === 0 ? (
              <option value="">Tidak ada voice channel terdeteksi</option>
            ) : (
              voiceChannels.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  🔊 {ch.name}
                </option>
              ))
            )}
          </select>

          <button
            type="button"
            disabled={busy || !status.connected || voiceChannels.length === 0}
            onClick={() => void handleJoin()}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
          >
            <Headphones className="h-4 w-4" />
            Join Voice
          </button>

          <button
            type="button"
            disabled={busy || !status.connected || voiceChannels.length === 0}
            onClick={() => void handleTestTone()}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-indigo-500/40 bg-indigo-500/10 px-4 py-2.5 text-sm font-semibold text-indigo-300 hover:bg-indigo-500/20 disabled:opacity-50"
          >
            <Volume2 className="h-4 w-4" />
            Tes Suara
          </button>

          <button
            type="button"
            disabled={busy || !music?.connected}
            onClick={() => void handleLeave()}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-700 bg-slate-800 px-4 py-2.5 text-sm font-semibold text-slate-100 hover:bg-slate-700 disabled:opacity-50"
          >
            <LogOut className="h-4 w-4" />
            Leave
          </button>

          <button
            type="button"
            disabled={busy || !music?.connected}
            onClick={() => void sendControl('autoplay')}
            className={`inline-flex items-center justify-center gap-2 rounded-lg border px-4 py-2.5 text-sm font-semibold disabled:opacity-50 ${
              music?.autoplay
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                : 'border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            <Radio className="h-4 w-4" />
            Autoplay: {music?.autoplay ? 'ON' : 'OFF'}
          </button>

          <button
            type="button"
            disabled={busy || !status.connected || (!music?.connected && !selectedVoiceId)}
            onClick={() =>
              void sendControl('mode247', {
                value: music?.connected ? (music.mode247 ? 'off' : 'on') : 'on',
                channelId: selectedVoiceId || music?.voiceChannelId || undefined,
              })
            }
            className={`inline-flex items-center justify-center gap-2 rounded-lg border px-4 py-2.5 text-sm font-semibold disabled:opacity-50 ${
              music?.mode247
                ? 'border-indigo-500/50 bg-indigo-500/20 text-indigo-200 hover:bg-indigo-500/30'
                : 'border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            <Repeat className="h-4 w-4" />
            24/7: {music?.mode247 ? 'ON' : 'OFF'}
          </button>
        </div>

        <form onSubmit={(e) => void handlePlay(e)} className="mt-4 flex flex-col gap-3 sm:flex-row">
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tempel link YouTube, Spotify, SoundCloud, MP3, atau ketik judul lagu..."
            className="flex-1 rounded-lg border border-slate-800 bg-slate-950 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={busy || !status.connected || !query.trim()}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
          >
            <Play className="h-4 w-4" />
            {busy ? 'Memuat...' : 'Putar Lagu'}
          </button>
        </form>

        {feedback && (
          <p
            className={`mt-3 text-sm ${
              feedback.type === 'ok' ? 'text-emerald-400' : 'text-rose-400'
            }`}
          >
            {feedback.text}
          </p>
        )}

        <p className="mt-4 text-xs text-slate-400">
          Perintah cepat di Discord: <code className="font-mono text-indigo-300">/join</code>,{' '}
          <code className="font-mono text-indigo-300">/play</code>,{' '}
          <code className="font-mono text-indigo-300">/skip</code>,{' '}
          <code className="font-mono text-indigo-300">/autoplay</code>,{' '}
          <code className="font-mono text-indigo-300">/247</code>,{' '}
          <code className="font-mono text-indigo-300">/queue</code>,{' '}
          <code className="font-mono text-indigo-300">/leave</code> — juga bisa pakai{' '}
          <code className="font-mono text-indigo-300">g!play &lt;link YT/Spotify&gt;</code>,{' '}
          <code className="font-mono text-indigo-300">g!skip</code>,{' '}
          <code className="font-mono text-indigo-300">m!p &lt;link YouTube/Mix&gt;</code>, atau{' '}
          <code className="font-mono text-indigo-300">{prefix}247 on</code>. Mode 24/7 memastikan bot tetap memutar musik nonstop &amp; tidak ikut keluar saat pengundang meninggalkan voice channel.
        </p>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Music2 className="h-4 w-4 text-indigo-400" />
            Sedang Diputar
          </h3>

          {music?.nowPlaying ? (
            <div className="mt-4 space-y-5">
              <div className="flex gap-4">
                {music.nowPlaying.thumbnailUrl ? (
                  <img
                    src={music.nowPlaying.thumbnailUrl}
                    alt={music.nowPlaying.title}
                    className="h-20 w-20 shrink-0 rounded-lg border border-slate-800 object-cover"
                  />
                ) : (
                  <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-lg border border-slate-800 bg-slate-950 text-indigo-400">
                    <Music2 className="h-8 w-8" />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-block rounded border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${sourceBadge(music.nowPlaying.source)}`}
                    >
                      {music.nowPlaying.source}
                    </span>
                    <span className="text-xs text-slate-400">{music.nowPlaying.durationFormatted}</span>
                  </div>
                  <p className="mt-1.5 truncate text-sm font-semibold text-slate-100">
                    {music.nowPlaying.title}
                  </p>
                  <p className="truncate text-xs text-slate-400">{music.nowPlaying.artist}</p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void sendControl('toggle')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
                >
                  {music.state === 'paused' ? (
                    <>
                      <Play className="h-3.5 w-3.5" /> Resume
                    </>
                  ) : (
                    <>
                      <Pause className="h-3.5 w-3.5" /> Pause
                    </>
                  )}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void sendControl('skip')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-50"
                >
                  <SkipForward className="h-3.5 w-3.5" /> Skip
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void sendControl('loop')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium disabled:opacity-50 ${
                    music.loopMode === 'off'
                      ? 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                      : 'bg-emerald-600/20 text-emerald-300 border border-emerald-500/30'
                  }`}
                >
                  <Repeat className="h-3.5 w-3.5" /> {loopLabel}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void sendControl('autoplay')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium disabled:opacity-50 ${
                    music.autoplay
                      ? 'border border-emerald-500/30 bg-emerald-600/20 text-emerald-300'
                      : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                  }`}
                >
                  <Radio className="h-3.5 w-3.5" /> Autoplay: {music.autoplay ? 'ON' : 'OFF'}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void sendControl('mode247')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium disabled:opacity-50 ${
                    music.mode247
                      ? 'border border-indigo-500/40 bg-indigo-500/20 text-indigo-200'
                      : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                  }`}
                >
                  <Repeat className="h-3.5 w-3.5" /> 24/7: {music.mode247 ? 'ON' : 'OFF'}
                </button>
                <button
                  type="button"
                  disabled={busy || music.queue.length < 2}
                  onClick={() => void sendControl('shuffle')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-50"
                >
                  <Shuffle className="h-3.5 w-3.5" /> Shuffle
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void sendControl('stop')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600/20 px-3 py-2 text-xs font-medium text-rose-300 hover:bg-rose-600/30 disabled:opacity-50"
                >
                  <Square className="h-3.5 w-3.5" /> Stop
                </button>
              </div>

              <div className="flex items-center gap-3 pt-1">
                <Volume2 className="h-4 w-4 shrink-0 text-slate-400" />
                <input
                  type="range"
                  min={1}
                  max={150}
                  value={volumeDraft}
                  onChange={(e) => setVolumeDraft(Number(e.target.value))}
                  onMouseUp={() => void sendControl('volume', { value: volumeDraft })}
                  onTouchEnd={() => void sendControl('volume', { value: volumeDraft })}
                  className="flex-1 accent-indigo-500"
                />
                <span className="w-11 text-right font-mono text-xs text-slate-300">
                  {volumeDraft}%
                </span>
              </div>
            </div>
          ) : (
            <div className="mt-6 rounded-lg border border-dashed border-slate-800 bg-slate-950/50 p-8 text-center text-sm text-slate-400">
              Belum ada lagu yang diputar. Pilih voice channel lalu masukkan link YouTube, Spotify, atau judul lagu di atas.
            </div>
          )}

          {music?.lastError && (
            <p className="mt-4 text-xs text-rose-400">Info terakhir: {music.lastError}</p>
          )}
        </section>

        <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-100">
              Antrean Berikutnya ({music?.queue.length ?? 0})
            </h3>
          </div>

          {!music || music.queue.length === 0 ? (
            <div className="mt-4 rounded-lg border border-dashed border-slate-800 bg-slate-950/50 p-8 text-center text-sm text-slate-400">
              Antrean masih kosong. Tambahkan lagu atau link playlist Spotify/YouTube.
            </div>
          ) : (
            <ul className="mt-4 max-h-72 space-y-2 overflow-y-auto pr-1">
              {music.queue.map((track, idx) => (
                <li
                  key={track.id}
                  className="flex items-center justify-between gap-3 rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-medium text-slate-100">
                      <span className="mr-1.5 font-mono text-slate-500">{idx + 1}.</span>
                      {track.title}
                    </p>
                    <p className="truncate text-[11px] text-slate-400">
                      {track.artist} · {track.durationFormatted} · {track.source.toUpperCase()}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label="Hapus dari antrean"
                    disabled={busy}
                    onClick={() => void sendControl('remove', { index: idx })}
                    className="shrink-0 rounded p-1.5 text-slate-500 hover:bg-slate-800 hover:text-rose-400 disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
