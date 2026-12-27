import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Award,
  Gift,
  Plus,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  Trophy,
  Users,
} from 'lucide-react';
import type {
  BotStatusSnapshot,
  LevelLogEntry,
  LevelProfile,
  LevelShopReward,
  LevelingConfig,
} from '../types';

interface LevelingTabProps {
  status: BotStatusSnapshot;
  onRefresh: () => Promise<void> | void;
}

interface LevelingApiPayload {
  guildId: string;
  config: LevelingConfig;
  leaderboard: LevelProfile[];
  logs: LevelLogEntry[];
  stats: {
    totalMembers: number;
    totalXp: number;
    totalPoints: number;
    highestLevel: number;
    rolesLinked: number;
    totalRoles: number;
  };
}

function formatTime(ts: number): string {
  try {
    return new Date(ts).toLocaleString('id-ID', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '-';
  }
}

export function LevelingTab({ status, onRefresh }: LevelingTabProps) {
  const defaultGuildId = useMemo(() => {
    const linux = status.guilds.find((g) => g.name.toLowerCase().includes('linux'));
    return linux?.id ?? status.guilds[0]?.id ?? status.primaryGuildId;
  }, [status.guilds, status.primaryGuildId]);

  const [guildId, setGuildId] = useState(defaultGuildId);
  const [data, setData] = useState<LevelingApiPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [panelChannelId, setPanelChannelId] = useState('');
  const [confirmResetAll, setConfirmResetAll] = useState(false);

  // Settings form
  const [enabled, setEnabled] = useState(true);
  const [announceInChannel, setAnnounceInChannel] = useState(true);
  const [logChannelId, setLogChannelId] = useState('');
  const [chatXp, setChatXp] = useState('15');
  const [imageXp, setImageXp] = useState('25');
  const [reactionXp, setReactionXp] = useState('8');
  const [voiceXpPerMin, setVoiceXpPerMin] = useState('10');
  const [chatCooldownSec, setChatCooldownSec] = useState('45');
  const [imageCooldownSec, setImageCooldownSec] = useState('45');
  const [reactionCooldownSec, setReactionCooldownSec] = useState('30');
  const [minMessageLength, setMinMessageLength] = useState('4');
  const [maxBurstMessagesPer10s, setMaxBurstMessagesPer10s] = useState('5');
  const [voiceRequireUnmuted, setVoiceRequireUnmuted] = useState(false);
  const [voiceRequireMultiple, setVoiceRequireMultiple] = useState(false);

  // New shop reward form
  const [newName, setNewName] = useState('');
  const [newType, setNewType] = useState<'robux_discount' | 'role'>('robux_discount');
  const [newCost, setNewCost] = useState('200');
  const [newDiscount, setNewDiscount] = useState('3000');
  const [newMinOrder, setNewMinOrder] = useState('15000');
  const [newRoleLevel, setNewRoleLevel] = useState('5');
  const [newDesc, setNewDesc] = useState('');

  const selectedGuild = status.guilds.find((g) => g.id === guildId);
  const textChannels = (selectedGuild?.channels ?? []).filter((c) => c.type === 'text');

  const fetchLeveling = useCallback(async () => {
    if (!guildId) return;
    try {
      const res = await fetch(`/api/bot/leveling?guildId=${encodeURIComponent(guildId)}`);
      if (!res.ok) throw new Error('Gagal memuat data Level & XP.');
      const payload = (await res.json()) as LevelingApiPayload;
      setData(payload);
      const c = payload.config;
      setEnabled(c.enabled);
      setAnnounceInChannel(c.announceInChannel);
      setLogChannelId(c.logChannelId || '');
      setChatXp(String(c.chatXp));
      setImageXp(String(c.imageXp));
      setReactionXp(String(c.reactionXp));
      setVoiceXpPerMin(String(c.voiceXpPerMin));
      setChatCooldownSec(String(c.chatCooldownSec));
      setImageCooldownSec(String(c.imageCooldownSec));
      setReactionCooldownSec(String(c.reactionCooldownSec));
      setMinMessageLength(String(c.minMessageLength));
      setMaxBurstMessagesPer10s(String(c.maxBurstMessagesPer10s));
      setVoiceRequireUnmuted(c.voiceRequireUnmuted);
      setVoiceRequireMultiple(c.voiceRequireMultiple);
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Gagal memuat data Level & XP.',
      });
    } finally {
      setLoading(false);
    }
  }, [guildId]);

  useEffect(() => {
    void fetchLeveling();
  }, [fetchLeveling]);

  useEffect(() => {
    if (!panelChannelId && textChannels[0]?.id) {
      setPanelChannelId(textChannels[0].id);
    }
  }, [panelChannelId, textChannels]);

  async function saveSettings() {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/bot/leveling/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          guildId,
          enabled,
          announceInChannel,
          logChannelId,
          chatXp: Number(chatXp),
          imageXp: Number(imageXp),
          reactionXp: Number(reactionXp),
          voiceXpPerMin: Number(voiceXpPerMin),
          chatCooldownSec: Number(chatCooldownSec),
          imageCooldownSec: Number(imageCooldownSec),
          reactionCooldownSec: Number(reactionCooldownSec),
          minMessageLength: Number(minMessageLength),
          maxBurstMessagesPer10s: Number(maxBurstMessagesPer10s),
          voiceRequireUnmuted,
          voiceRequireMultiple,
        }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok) throw new Error(json.error ?? 'Gagal menyimpan pengaturan.');
      setFeedback({ kind: 'ok', text: 'Pengaturan Level & XP berhasil disimpan.' });
      await fetchLeveling();
      await onRefresh();
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Gagal menyimpan.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleSetupRoles() {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/bot/leveling/setup-roles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ guildId }),
      });
      const json = (await res.json()) as {
        created?: Array<{ roleName: string }>;
        reused?: Array<{ roleName: string }>;
        failed?: Array<{ roleName: string; error: string }>;
        error?: string;
      };
      if (!res.ok) throw new Error(json.error ?? 'Gagal membuat role otomatis.');
      const parts = [
        json.created?.length ? `${json.created.length} role dibuat` : '',
        json.reused?.length ? `${json.reused.length} role sudah ada & ditautkan` : '',
        json.failed?.length ? `${json.failed.length} gagal` : '',
      ].filter(Boolean);
      setFeedback({
        kind: json.failed?.length ? 'err' : 'ok',
        text: `Sinkronisasi role selesai: ${parts.join(', ')}.`,
      });
      await fetchLeveling();
      await onRefresh();
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Gagal membuat role.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleSendPanel() {
    if (!panelChannelId) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/bot/leveling/panel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ guildId, channelId: panelChannelId }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok) throw new Error(json.error ?? 'Gagal mengirim panel.');
      setFeedback({ kind: 'ok', text: 'Panel Cara Dapat XP & Reward Level berhasil dikirim ke Discord!' });
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Gagal mengirim panel.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleAddShopReward(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/bot/leveling/shop', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          guildId,
          name: newName.trim(),
          type: newType,
          costPoints: Number(newCost),
          discountAmount: newType === 'robux_discount' ? Number(newDiscount) : undefined,
          minOrder: newType === 'robux_discount' ? Number(newMinOrder) : undefined,
          roleLevel: newType === 'role' ? Number(newRoleLevel) : undefined,
          description: newDesc.trim(),
        }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok) throw new Error(json.error ?? 'Gagal menambah hadiah.');
      setNewName('');
      setNewDesc('');
      setFeedback({ kind: 'ok', text: 'Hadiah tukar poin berhasil ditambahkan.' });
      await fetchLeveling();
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Gagal menambah hadiah.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteShop(id: string) {
    setBusy(true);
    try {
      const res = await fetch(`/api/bot/leveling/shop/${encodeURIComponent(id)}?guildId=${encodeURIComponent(guildId)}`, {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error('Gagal menghapus hadiah.');
      await fetchLeveling();
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Gagal menghapus hadiah.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteMember(userId: string) {
    setBusy(true);
    try {
      const res = await fetch(`/api/bot/leveling/member/${encodeURIComponent(userId)}?guildId=${encodeURIComponent(guildId)}`, {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error('Gagal reset member.');
      setFeedback({ kind: 'ok', text: 'Data XP member berhasil di-reset.' });
      await fetchLeveling();
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Gagal reset member.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleResetAll() {
    setBusy(true);
    setConfirmResetAll(false);
    try {
      const res = await fetch('/api/bot/leveling/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ guildId }),
      });
      if (!res.ok) throw new Error('Gagal reset data level.');
      setFeedback({ kind: 'ok', text: 'Semua data Level, XP & Level Log server telah di-reset.' });
      await fetchLeveling();
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Gagal reset data.' });
    } finally {
      setBusy(false);
    }
  }

  const rewards = data?.config.rewards ?? [];
  const shopRewards: LevelShopReward[] = data?.config.shopRewards ?? [];

  return (
    <div className="space-y-6">
      {/* Header & Guild selector */}
      <div className="flex flex-col gap-4 rounded-xl border border-slate-800 bg-slate-900/60 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-100">
            <Sparkles className="h-5 w-5 text-indigo-400" />
            Sistem Level Log, XP & Reward
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            Member mendapat XP & poin dari chat, foto/media, reaction, dan voice channel. Poin bisa ditukar jadi voucher diskon Robux atau role otomatis.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={guildId}
            onChange={(e) => setGuildId(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100"
          >
            {status.guilds.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={handleSetupRoles}
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            Buat / Sinkron 5 Role
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`rounded-lg border px-4 py-3 text-xs ${
            feedback.kind === 'ok'
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
              : 'border-rose-500/40 bg-rose-500/10 text-rose-200'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Summary metrics */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Users className="h-4 w-4 text-sky-400" /> Member Terdata
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-100">
            {data?.stats.totalMembers ?? 0}
          </p>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Sparkles className="h-4 w-4 text-indigo-400" /> Total XP Server
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-100">
            {(data?.stats.totalXp ?? 0).toLocaleString('id-ID')}
          </p>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Trophy className="h-4 w-4 text-amber-400" /> Level Tertinggi
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-100">
            Lv {data?.stats.highestLevel ?? 0}
          </p>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Award className="h-4 w-4 text-emerald-400" /> Role Terhubung
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-100">
            {data?.stats.rolesLinked ?? 0}/{data?.stats.totalRoles ?? 5}
          </p>
        </div>
      </div>

      {/* Role Reward Ladder + Send Panel */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Trophy className="h-4 w-4 text-amber-400" /> Daftar Role & Reward Level
          </h3>
          <div className="mt-4 space-y-2.5">
            {rewards.map((r) => (
              <div
                key={r.level}
                className="flex items-center justify-between gap-3 rounded-lg border border-slate-800 bg-slate-950/60 px-3.5 py-2.5"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: r.color }}
                    />
                    <span className="font-mono text-xs font-semibold text-indigo-300">
                      Lv {r.level}
                    </span>
                    <span className="truncate text-sm font-medium text-slate-100">
                      {r.roleName}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-400">{r.description}</p>
                </div>
                <span className="shrink-0 font-mono text-[11px] text-slate-400">
                  {r.roleId ? `✅ ${r.roleId.slice(-6)}` : 'Belum dibuat'}
                </span>
              </div>
            ))}
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-800 pt-4">
            <select
              value={panelChannelId}
              onChange={(e) => setPanelChannelId(e.target.value)}
              className="min-w-[180px] flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100"
            >
              <option value="">Pilih channel panel...</option>
              {textChannels.map((c) => (
                <option key={c.id} value={c.id}>
                  #{c.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleSendPanel}
              disabled={busy || !panelChannelId}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              Kirim Panel ke Discord
            </button>
          </div>
        </div>

        {/* XP Settings */}
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
          <h3 className="text-sm font-semibold text-slate-100">Pengaturan XP, Cooldown & Anti-Spam</h3>
          <div className="mt-4 grid grid-cols-2 gap-3 text-xs">
            <label className="col-span-2 flex items-center gap-2 text-slate-300">
              <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
              Aktifkan Sistem Level & XP
            </label>
            <label className="col-span-2 flex items-center gap-2 text-slate-300">
              <input
                type="checkbox"
                checked={announceInChannel}
                onChange={(e) => setAnnounceInChannel(e.target.checked)}
              />
              Umumkan Level Up di channel tempat member naik level
            </label>
            <label className="col-span-2 space-y-1 text-slate-400">
              <span>Channel Level Log</span>
              <select
                value={logChannelId}
                onChange={(e) => setLogChannelId(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100"
              >
                <option value="">(Tidak pakai channel log terpisah)</option>
                {textChannels.map((c) => (
                  <option key={c.id} value={c.id}>
                    #{c.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-slate-400">
              <span>XP Chat</span>
              <input type="number" value={chatXp} onChange={(e) => setChatXp(e.target.value)} className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-slate-100" />
            </label>
            <label className="space-y-1 text-slate-400">
              <span>XP Foto/Gambar</span>
              <input type="number" value={imageXp} onChange={(e) => setImageXp(e.target.value)} className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-slate-100" />
            </label>
            <label className="space-y-1 text-slate-400">
              <span>XP Reaction</span>
              <input type="number" value={reactionXp} onChange={(e) => setReactionXp(e.target.value)} className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-slate-100" />
            </label>
            <label className="space-y-1 text-slate-400">
              <span>XP Voice / menit</span>
              <input type="number" value={voiceXpPerMin} onChange={(e) => setVoiceXpPerMin(e.target.value)} className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-slate-100" />
            </label>
            <label className="space-y-1 text-slate-400">
              <span>Cooldown Chat (dtk)</span>
              <input type="number" value={chatCooldownSec} onChange={(e) => setChatCooldownSec(e.target.value)} className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-slate-100" />
            </label>
            <label className="space-y-1 text-slate-400">
              <span>Cooldown Foto (dtk)</span>
              <input type="number" value={imageCooldownSec} onChange={(e) => setImageCooldownSec(e.target.value)} className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-slate-100" />
            </label>
            <label className="space-y-1 text-slate-400">
              <span>Cooldown Reaksi (dtk)</span>
              <input type="number" value={reactionCooldownSec} onChange={(e) => setReactionCooldownSec(e.target.value)} className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-slate-100" />
            </label>
            <label className="space-y-1 text-slate-400">
              <span>Min. Huruf Chat</span>
              <input type="number" value={minMessageLength} onChange={(e) => setMinMessageLength(e.target.value)} className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-slate-100" />
            </label>
            <label className="space-y-1 text-slate-400">
              <span>Batas Flood / 10 dtk</span>
              <input type="number" value={maxBurstMessagesPer10s} onChange={(e) => setMaxBurstMessagesPer10s(e.target.value)} className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-slate-100" />
            </label>
            <label className="flex items-center gap-2 text-slate-300">
              <input type="checkbox" checked={voiceRequireUnmuted} onChange={(e) => setVoiceRequireUnmuted(e.target.checked)} />
              Voice wajib tidak mute/deaf
            </label>
            <label className="flex items-center gap-2 text-slate-300">
              <input type="checkbox" checked={voiceRequireMultiple} onChange={(e) => setVoiceRequireMultiple(e.target.checked)} />
              Voice wajib ≥ 2 orang
            </label>
          </div>
          <button
            type="button"
            onClick={saveSettings}
            disabled={busy}
            className="mt-4 w-full rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
          >
            Simpan Pengaturan Level & XP
          </button>
        </div>
      </div>

      {/* Reward Shop (Tukar Poin -> Diskon Robux / Role) */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
          <Gift className="h-4 w-4 text-emerald-400" /> Katalog Tukar Poin (`/level tukar`)
        </h3>
        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
          {shopRewards.map((item) => (
            <div key={item.id} className="flex items-start justify-between gap-3 rounded-lg border border-slate-800 bg-slate-950/60 p-3.5">
              <div>
                <p className="text-sm font-medium text-slate-100">{item.name}</p>
                <p className="mt-0.5 text-xs text-slate-400">{item.description}</p>
                <p className="mt-1.5 font-mono text-xs text-amber-300">
                  {item.costPoints.toLocaleString('id-ID')} poin ·{' '}
                  {item.type === 'robux_discount' ? 'Voucher Diskon Robux' : `Role Lv ${item.roleLevel ?? '-'}`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleDeleteShop(item.id)}
                className="rounded-lg border border-rose-500/30 p-1.5 text-rose-300 hover:bg-rose-500/10"
                title="Hapus hadiah"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>

        <form onSubmit={handleAddShopReward} className="mt-4 grid grid-cols-1 gap-2 border-t border-slate-800 pt-4 sm:grid-cols-6">
          <input
            placeholder="Nama hadiah (mis: Diskon Robux Rp 3.000)"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 sm:col-span-2"
          />
          <select
            value={newType}
            onChange={(e) => setNewType(e.target.value as 'robux_discount' | 'role')}
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100"
          >
            <option value="robux_discount">Diskon Robux</option>
            <option value="role">Role Instan</option>
          </select>
          <input
            type="number"
            placeholder="Biaya Poin"
            value={newCost}
            onChange={(e) => setNewCost(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100"
          />
          {newType === 'robux_discount' ? (
            <input
              type="number"
              placeholder="Potongan (Rp)"
              value={newDiscount}
              onChange={(e) => setNewDiscount(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100"
            />
          ) : (
            <select
              value={newRoleLevel}
              onChange={(e) => setNewRoleLevel(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100"
            >
              {rewards.map((r) => (
                <option key={r.level} value={r.level}>
                  Lv {r.level} — {r.roleName}
                </option>
              ))}
            </select>
          )}
          <button
            type="submit"
            disabled={busy || !newName.trim()}
            className="inline-flex items-center justify-center gap-1 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" /> Tambah
          </button>
          {newType === 'robux_discount' && (
            <input
              type="number"
              placeholder="Min. belanja (Rp)"
              value={newMinOrder}
              onChange={(e) => setNewMinOrder(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 sm:col-span-2"
            />
          )}
          <input
            placeholder="Deskripsi singkat (opsional)"
            value={newDesc}
            onChange={(e) => setNewDesc(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 sm:col-span-4"
          />
        </form>
      </div>

      {/* Leaderboard & Logs */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-100">Leaderboard Member</h3>
            {!confirmResetAll ? (
              <button
                type="button"
                onClick={() => setConfirmResetAll(true)}
                className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 px-2.5 py-1 text-[11px] font-medium text-rose-300 hover:bg-rose-500/10"
              >
                <RotateCcw className="h-3 w-3" /> Reset Data Testing
              </button>
            ) : (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleResetAll()}
                  className="rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-500"
                >
                  Ya, Reset Semua
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmResetAll(false)}
                  className="rounded-lg border border-slate-700 px-2 py-1 text-[11px] text-slate-300"
                >
                  Batal
                </button>
              </div>
            )}
          </div>
          {loading ? (
            <p className="mt-4 text-xs text-slate-400">Memuat...</p>
          ) : !data?.leaderboard.length ? (
            <p className="mt-4 text-xs text-slate-400">Belum ada member yang memperoleh XP di server ini.</p>
          ) : (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-800 text-slate-400">
                  <tr>
                    <th className="py-2 pr-2">#</th>
                    <th className="py-2 pr-2">Member</th>
                    <th className="py-2 pr-2">Lv / XP</th>
                    <th className="py-2 pr-2">Poin</th>
                    <th className="py-2 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {data.leaderboard.slice(0, 20).map((p, idx) => (
                    <tr key={p.userId}>
                      <td className="py-2 pr-2 font-mono text-slate-400">{idx + 1}</td>
                      <td className="py-2 pr-2 text-slate-200">
                        <div>{p.tag}</div>
                        <div className="text-[10px] text-slate-500">
                          {p.messageCount} chat · {p.imageCount} foto · {p.reactionCount} reaksi · {p.voiceMinutes} mnt voice
                        </div>
                      </td>
                      <td className="py-2 pr-2 font-mono text-indigo-300">
                        Lv {p.level} ({p.xp})
                      </td>
                      <td className="py-2 pr-2 font-mono text-amber-300">{p.points}</td>
                      <td className="py-2 text-right">
                        <button
                          type="button"
                          onClick={() => void handleDeleteMember(p.userId)}
                          className="rounded p-1 text-rose-300 hover:bg-rose-500/10"
                          title="Reset XP member ini"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
          <h3 className="text-sm font-semibold text-slate-100">Riwayat Level Log Terbaru</h3>
          {!data?.logs.length ? (
            <p className="mt-4 text-xs text-slate-400">Belum ada aktivitas XP atau penukaran poin.</p>
          ) : (
            <div className="mt-3 max-h-80 space-y-2 overflow-y-auto pr-1">
              {data.logs.slice(0, 40).map((entry) => (
                <div
                  key={entry.id}
                  className="rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-slate-200">{entry.userTag}</span>
                    <span className="font-mono text-[10px] text-slate-500">{formatTime(entry.timestamp)}</span>
                  </div>
                  <p className="mt-0.5 text-slate-400">
                    <span className="font-mono text-indigo-300">[{entry.kind}]</span>{' '}
                    {entry.xpDelta !== 0 ? `${entry.xpDelta > 0 ? '+' : ''}${entry.xpDelta} XP ` : ''}
                    {entry.pointsDelta !== 0 ? `(${entry.pointsDelta > 0 ? '+' : ''}${entry.pointsDelta} poin) ` : ''}
                    — {entry.detail}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
