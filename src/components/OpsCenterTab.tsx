import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Bell,
  Database,
  Download,
  Flame,
  HardDriveDownload,
  Plus,
  RotateCcw,
  Save,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserPlus,
  Zap,
} from 'lucide-react';
import type {
  AnalyticsSummary,
  BackupConfig,
  BackupFileInfo,
  BotStatusSnapshot,
  FlashSaleItem,
  ReminderConfig,
  SecurityConfig,
  WarrantyConfig,
} from '../types';

interface OpsCenterTabProps {
  status: BotStatusSnapshot;
  onRefresh: () => Promise<void> | void;
}

type SubTab = 'inviter' | 'security' | 'reminder' | 'flashsale' | 'analytics' | 'backup';

const SUB_TABS: Array<{ key: SubTab; label: string; icon: typeof UserPlus }> = [
  { key: 'inviter', label: 'Inviter Tracker', icon: UserPlus },
  { key: 'security', label: 'Anti-Alt & Blacklist', icon: ShieldAlert },
  { key: 'reminder', label: 'Reminder & Garansi', icon: Bell },
  { key: 'flashsale', label: 'Flash Sale', icon: Flame },
  { key: 'analytics', label: 'Analitik', icon: BarChart3 },
  { key: 'backup', label: 'Backup & Restore', icon: Database },
];

const PLACEHOLDERS = ['{SERVER}', '{server}', '{user}', '{userinvite}', '{total}'] as const;

function fmtRp(n: number): string {
  return `Rp ${Math.max(0, Math.round(n)).toLocaleString('id-ID')}`;
}

function fmtTime(ts: number | null | undefined): string {
  if (!ts) return '-';
  try {
    return new Date(ts).toLocaleString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '-';
  }
}

export function OpsCenterTab({ status, onRefresh }: OpsCenterTabProps) {
  const defaultGuildId = useMemo(() => {
    const linux = status.guilds.find((g) => g.name.toLowerCase().includes('linux'));
    return linux?.id ?? status.guilds[0]?.id ?? status.primaryGuildId;
  }, [status.guilds, status.primaryGuildId]);

  const [subTab, setSubTab] = useState<SubTab>('inviter');
  const [guildId, setGuildId] = useState(defaultGuildId);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const selectedGuild = status.guilds.find((g) => g.id === guildId);
  const textChannels = (selectedGuild?.channels ?? []).filter((c) => c.type === 'text');
  const categories = (selectedGuild?.channels ?? []).filter((c) => c.type === 'category');

  // 1) Inviter Tracker state
  const [inviterChannelId, setInviterChannelId] = useState('');
  const [inviterTemplate, setInviterTemplate] = useState('');
  const [inviterDefault, setInviterDefault] = useState('');
  const [topInviters, setTopInviters] = useState<Array<{ userId: string; invites: number }>>([]);

  // 2) Security state
  const [secCfg, setSecCfg] = useState<SecurityConfig | null>(null);
  const [blUserId, setBlUserId] = useState('');
  const [blReason, setBlReason] = useState('');

  // 3) Reminder & Warranty state
  const [remCfg, setRemCfg] = useState<ReminderConfig | null>(null);
  const [warCfg, setWarCfg] = useState<WarrantyConfig | null>(null);

  // 4) Flash Sale state
  const [products, setProducts] = useState<Array<{ code: string; name: string; price: number }>>([]);
  const [flashSales, setFlashSales] = useState<FlashSaleItem[]>([]);
  const [fsProductCode, setFsProductCode] = useState('');
  const [fsSalePrice, setFsSalePrice] = useState('');
  const [fsDurationMin, setFsDurationMin] = useState('60');
  const [fsChannelId, setFsChannelId] = useState('');
  const [fsAnnounce, setFsAnnounce] = useState(true);

  // 5) Analytics state
  const [analytics, setAnalytics] = useState<AnalyticsSummary | null>(null);

  // 6) Backup state
  const [backupCfg, setBackupCfg] = useState<BackupConfig | null>(null);
  const [backups, setBackups] = useState<BackupFileInfo[]>([]);
  const [confirmRestore, setConfirmRestore] = useState<string | null>(null);
  const [confirmDeleteBackup, setConfirmDeleteBackup] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    if (!guildId) return;
    try {
      const q = `guildId=${encodeURIComponent(guildId)}`;
      const [invRes, secRes, remRes, warRes, fsRes, anRes, bkRes] = await Promise.all([
        fetch(`/api/bot/inviter?${q}`),
        fetch(`/api/bot/security?${q}`),
        fetch(`/api/bot/reminders?${q}`),
        fetch(`/api/bot/warranty?${q}`),
        fetch(`/api/bot/flash-sales?${q}`),
        fetch(`/api/bot/analytics?${q}`),
        fetch('/api/bot/backups'),
      ]);
      if (invRes.ok) {
        const j = (await invRes.json()) as {
          inviterChannelId: string;
          inviterTemplate: string;
          defaultTemplate: string;
          topInviters: Array<{ userId: string; invites: number }>;
        };
        setInviterChannelId(j.inviterChannelId || '');
        setInviterTemplate(j.inviterTemplate || j.defaultTemplate);
        setInviterDefault(j.defaultTemplate);
        setTopInviters(j.topInviters ?? []);
      }
      if (secRes.ok) {
        const j = (await secRes.json()) as { config: SecurityConfig };
        setSecCfg(j.config);
      }
      if (remRes.ok) {
        const j = (await remRes.json()) as { config: ReminderConfig };
        setRemCfg(j.config);
      }
      if (warRes.ok) {
        const j = (await warRes.json()) as { config: WarrantyConfig };
        setWarCfg(j.config);
      }
      if (fsRes.ok) {
        const j = (await fsRes.json()) as {
          products: Array<{ code: string; name: string; price: number }>;
          flashSales: FlashSaleItem[];
        };
        setProducts(j.products ?? []);
        setFlashSales(j.flashSales ?? []);
        if (!fsProductCode && j.products?.[0]?.code) setFsProductCode(j.products[0].code);
      }
      if (anRes.ok) {
        setAnalytics((await anRes.json()) as AnalyticsSummary);
      }
      if (bkRes.ok) {
        const j = (await bkRes.json()) as { config: BackupConfig; backups: BackupFileInfo[] };
        setBackupCfg(j.config);
        setBackups(j.backups ?? []);
      }
    } catch {
      setFeedback({ kind: 'err', text: 'Gagal memuat data Pusat Toko & Keamanan.' });
    }
  }, [guildId, fsProductCode]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!fsChannelId && textChannels[0]?.id) setFsChannelId(textChannels[0].id);
  }, [fsChannelId, textChannels]);

  async function apiCall(url: string, opts: RequestInit, okText: string) {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(url, opts);
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error ?? 'Operasi gagal.');
      setFeedback({ kind: 'ok', text: okText });
      await loadAll();
      await onRefresh();
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Operasi gagal.' });
    } finally {
      setBusy(false);
    }
  }

  const inviterPreview = useMemo(() => {
    const serverName = selectedGuild?.name ?? 'Linux Store';
    return (inviterTemplate || inviterDefault)
      .replace(/\{SERVER\}/g, serverName.toUpperCase())
      .replace(/\{server\}/g, serverName)
      .replace(/\{user\}/g, '@Arawbel')
      .replace(/\{userinvite\}|\{inviter\}/g, '@Akmal')
      .replace(/\{total\}|\{invites\}/g, '3');
  }, [inviterTemplate, inviterDefault, selectedGuild?.name]);

  const maxPeakOrders = useMemo(
    () => Math.max(1, ...(analytics?.peakHoursWib ?? []).map((h) => h.orders)),
    [analytics]
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 rounded-xl border border-slate-800 bg-slate-900/60 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-100">
            <ShieldCheck className="h-5 w-5 text-indigo-400" />
            Pusat Toko, Keamanan &amp; Inviter
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            Editor Inviter Tracker, Anti-Alt &amp; Blacklist, Auto-Reminder Tiket, Panel Klaim/Garansi, Flash Sale terjadwal, Analitik jam ramai, serta Backup &amp; Restore otomatis.
          </p>
        </div>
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
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-2">
        {SUB_TABS.map((t) => {
          const Icon = t.icon;
          const active = subTab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => {
                setSubTab(t.key);
                setFeedback(null);
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                active
                  ? 'border-indigo-500 bg-indigo-600/20 text-indigo-200'
                  : 'border-slate-800 bg-slate-900/50 text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          );
        })}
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

      {/* 1. INVITER TRACKER EDITOR */}
      {subTab === 'inviter' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/60 p-5">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
              <Sparkles className="h-4 w-4 text-sky-400" /> Panel Edit Inviter Tracker
            </h3>
            <label className="block space-y-1 text-xs text-slate-400">
              <span>Channel Inviter Log</span>
              <select
                value={inviterChannelId}
                onChange={(e) => setInviterChannelId(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
              >
                <option value="">(Tidak aktif / belum dipilih)</option>
                {textChannels.map((c) => (
                  <option key={c.id} value={c.id}>
                    #{c.name}
                  </option>
                ))}
              </select>
            </label>

            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-slate-400">Template Pesan Welcome / Invite</span>
                <div className="flex flex-wrap gap-1">
                  {PLACEHOLDERS.map((ph) => (
                    <button
                      key={ph}
                      type="button"
                      onClick={() => setInviterTemplate((prev) => `${prev}${prev.endsWith(' ') || prev === '' ? '' : ' '}${ph}`)}
                      className="rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 font-mono text-[10px] text-indigo-300 hover:border-indigo-500"
                    >
                      {ph}
                    </button>
                  ))}
                </div>
              </div>
              <textarea
                rows={7}
                value={inviterTemplate}
                onChange={(e) => setInviterTemplate(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100"
              />
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void apiCall(
                    '/api/bot/inviter',
                    {
                      method: 'PUT',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ guildId, inviterChannelId, inviterTemplate }),
                    },
                    'Template & channel Inviter Tracker berhasil disimpan!'
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" /> Simpan Template
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setInviterTemplate(inviterDefault)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-300 hover:bg-slate-800"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Gaya Bawaan Baru
              </button>
              <button
                type="button"
                disabled={busy || !inviterChannelId}
                onClick={() =>
                  void apiCall(
                    '/api/bot/inviter/test',
                    {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ guildId, channelId: inviterChannelId, inviterTemplate }),
                    },
                    'Contoh pesan Inviter Tracker terkirim ke Discord!'
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" /> Kirim Tes ke Discord
              </button>
            </div>
          </div>

          <div className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/60 p-5">
            <h3 className="text-sm font-semibold text-slate-100">Pratinjau Tampilan Discord</h3>
            <div className="rounded-xl border border-slate-700/80 bg-[#2b2d31] p-4 text-sm text-slate-100 shadow-inner">
              <div className="mb-2 flex items-center gap-2 text-xs">
                <span className="font-semibold text-sky-400">Linux Store Bot</span>
                <span className="rounded bg-indigo-500 px-1 py-0.5 text-[9px] font-bold text-white">APP</span>
              </div>
              <div className="space-y-0.5 whitespace-pre-wrap leading-relaxed text-slate-200">
                {inviterPreview.split('\n').map((line, i) => {
                  const isQuote = line.startsWith('> ');
                  const clean = isQuote ? line.slice(2) : line;
                  const html = clean
                    .replace(/\*\*(.+?)\*\*/g, '$1')
                    .replace(/\*(.+?)\*/g, '$1');
                  return (
                    <div
                      key={i}
                      className={
                        isQuote
                          ? 'border-l-2 border-slate-500 pl-3 font-medium text-slate-100'
                          : 'text-slate-200'
                      }
                    >
                      {html || '\u00A0'}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="border-t border-slate-800 pt-4">
              <h4 className="mb-2 text-xs font-semibold text-slate-300">Top Inviter Server</h4>
              {topInviters.length === 0 ? (
                <p className="text-xs text-slate-500">Belum ada data invite tercatat.</p>
              ) : (
                <div className="space-y-1.5 text-xs">
                  {topInviters.slice(0, 8).map((inv, idx) => (
                    <div key={inv.userId} className="flex items-center justify-between rounded-lg bg-slate-950/60 px-3 py-1.5">
                      <span className="font-mono text-slate-300">#{idx + 1} · {inv.userId}</span>
                      <span className="font-mono font-semibold text-sky-300">{inv.invites} invite</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 2. ANTI-ALT & BLACKLIST */}
      {subTab === 'security' && secCfg && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/60 p-5 text-xs">
            <h3 className="text-sm font-semibold text-slate-100">Proteksi Anti-Alt Account</h3>
            <label className="flex items-center gap-2 text-slate-200">
              <input
                type="checkbox"
                checked={secCfg.blacklistEnabled}
                onChange={(e) => setSecCfg({ ...secCfg, blacklistEnabled: e.target.checked })}
              />
              Aktifkan Blacklist User
            </label>
            <label className="block space-y-1 text-slate-400">
              <span>Umur Minimum Akun Discord (hari, 0 = nonaktif)</span>
              <input
                type="number"
                min={0}
                max={3650}
                value={secCfg.minAccountAgeDays}
                onChange={(e) => setSecCfg({ ...secCfg, minAccountAgeDays: Number(e.target.value) || 0 })}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
              />
            </label>
            <div className="space-y-2 border-t border-slate-800 pt-3">
              <label className="flex items-center gap-2 text-slate-300">
                <input
                  type="checkbox"
                  checked={secCfg.blockTicketCreate}
                  onChange={(e) => setSecCfg({ ...secCfg, blockTicketCreate: e.target.checked })}
                />
                Blokir pembuatan Tiket Order / Garansi
              </label>
              <label className="flex items-center gap-2 text-slate-300">
                <input
                  type="checkbox"
                  checked={secCfg.blockPromoClaim}
                  onChange={(e) => setSecCfg({ ...secCfg, blockPromoClaim: e.target.checked })}
                />
                Blokir penggunaan kode voucher `/promo pakai`
              </label>
              <label className="flex items-center gap-2 text-slate-300">
                <input
                  type="checkbox"
                  checked={secCfg.blockGiveawayJoin}
                  onChange={(e) => setSecCfg({ ...secCfg, blockGiveawayJoin: e.target.checked })}
                />
                Blokir pendaftaran Giveaway
              </label>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void apiCall(
                  '/api/bot/security',
                  {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ guildId, ...secCfg }),
                  },
                  'Pengaturan Anti-Alt & Blacklist berhasil disimpan!'
                )
              }
              className="w-full rounded-lg bg-indigo-600 px-4 py-2 font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              Simpan Pengaturan Keamanan
            </button>
          </div>

          <div className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/60 p-5 text-xs">
            <h3 className="text-sm font-semibold text-slate-100">
              Daftar Blacklist ({secCfg.blacklistedUsers.length})
            </h3>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!blUserId.trim()) return;
                void apiCall(
                  '/api/bot/security/blacklist',
                  {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ guildId, userId: blUserId.trim(), reason: blReason.trim() }),
                  },
                  'User berhasil dimasukkan ke daftar blacklist.'
                ).then(() => {
                  setBlUserId('');
                  setBlReason('');
                });
              }}
              className="grid grid-cols-1 gap-2 sm:grid-cols-3"
            >
              <input
                required
                placeholder="Discord User ID"
                value={blUserId}
                onChange={(e) => setBlUserId(e.target.value)}
                className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
              />
              <input
                placeholder="Alasan (opsional)"
                value={blReason}
                onChange={(e) => setBlReason(e.target.value)}
                className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
              />
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center justify-center gap-1 rounded-lg bg-rose-600 px-3 py-2 font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" /> Blokir
              </button>
            </form>
            <div className="max-h-72 space-y-2 overflow-y-auto">
              {secCfg.blacklistedUsers.length === 0 ? (
                <p className="text-slate-500">Daftar blacklist bersih.</p>
              ) : (
                secCfg.blacklistedUsers.map((entry) => (
                  <div key={entry.userId} className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2">
                    <div>
                      <p className="font-mono text-slate-200">{entry.userId}</p>
                      <p className="text-[11px] text-slate-400">
                        {entry.reason || 'Tanpa alasan'} · {fmtTime(entry.addedAt)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        void apiCall(
                          `/api/bot/security/blacklist/${encodeURIComponent(entry.userId)}?guildId=${encodeURIComponent(guildId)}`,
                          { method: 'DELETE' },
                          'User dihapus dari blacklist.'
                        )
                      }
                      className="rounded p-1.5 text-rose-300 hover:bg-rose-500/10"
                      title="Hapus dari blacklist"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* 3. REMINDER & GARANSI */}
      {subTab === 'reminder' && remCfg && warCfg && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/60 p-5 text-xs">
            <h3 className="text-sm font-semibold text-slate-100">Auto-Reminder Tiket &amp; Pembayaran</h3>
            <label className="flex items-center gap-2 text-slate-200">
              <input
                type="checkbox"
                checked={remCfg.enabled}
                onChange={(e) => setRemCfg({ ...remCfg, enabled: e.target.checked })}
              />
              Aktifkan Auto-Reminder Tiket Idle
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1 text-slate-400">
                <span>Reminder Tiket Biasa (mnt)</span>
                <input
                  type="number"
                  min={5}
                  value={remCfg.remindAfterMinutes}
                  onChange={(e) => setRemCfg({ ...remCfg, remindAfterMinutes: Number(e.target.value) || 30 })}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                />
              </label>
              <label className="space-y-1 text-slate-400">
                <span>Reminder Invoice Unpaid (mnt)</span>
                <input
                  type="number"
                  min={5}
                  value={remCfg.unpaidRemindAfterMinutes}
                  onChange={(e) => setRemCfg({ ...remCfg, unpaidRemindAfterMinutes: Number(e.target.value) || 20 })}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                />
              </label>
              <label className="col-span-2 space-y-1 text-slate-400">
                <span>Auto-Close Tiket Mati (menit, 0 = jangan auto-close)</span>
                <input
                  type="number"
                  min={0}
                  value={remCfg.autoCloseAfterMinutes}
                  onChange={(e) => setRemCfg({ ...remCfg, autoCloseAfterMinutes: Number(e.target.value) || 0 })}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                />
              </label>
              <label className="col-span-2 space-y-1 text-slate-400">
                <span>Pesan Pengingat (gunakan {'{user}'})</span>
                <textarea
                  rows={3}
                  value={remCfg.remindMessage}
                  onChange={(e) => setRemCfg({ ...remCfg, remindMessage: e.target.value })}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                />
              </label>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void apiCall(
                  '/api/bot/reminders',
                  {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ guildId, ...remCfg }),
                  },
                  'Pengaturan Auto-Reminder tiket disimpan!'
                )
              }
              className="w-full rounded-lg bg-indigo-600 px-4 py-2 font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              Simpan Auto-Reminder
            </button>
          </div>

          <div className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/60 p-5 text-xs">
            <h3 className="text-sm font-semibold text-slate-100">Panel Klaim Hadiah &amp; Garansi</h3>
            <label className="block space-y-1 text-slate-400">
              <span>Judul Panel</span>
              <input
                value={warCfg.panelTitle}
                onChange={(e) => setWarCfg({ ...warCfg, panelTitle: e.target.value })}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
              />
            </label>
            <label className="block space-y-1 text-slate-400">
              <span>Deskripsi Panel</span>
              <textarea
                rows={3}
                value={warCfg.panelDescription}
                onChange={(e) => setWarCfg({ ...warCfg, panelDescription: e.target.value })}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1 text-slate-400">
                <span>Channel Panel</span>
                <select
                  value={warCfg.channelId}
                  onChange={(e) => setWarCfg({ ...warCfg, channelId: e.target.value })}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                >
                  <option value="">Pilih channel...</option>
                  {textChannels.map((c) => (
                    <option key={c.id} value={c.id}>
                      #{c.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-slate-400">
                <span>Kategori Tiket Klaim</span>
                <select
                  value={warCfg.categoryId}
                  onChange={(e) => setWarCfg({ ...warCfg, categoryId: e.target.value })}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                >
                  <option value="">(Ikut kategori Report)</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void apiCall(
                    '/api/bot/warranty',
                    {
                      method: 'PUT',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ guildId, ...warCfg }),
                    },
                    'Pengaturan panel garansi & klaim disimpan!'
                  )
                }
                className="flex-1 rounded-lg border border-slate-700 px-3 py-2 font-semibold text-slate-200 hover:bg-slate-800"
              >
                Simpan
              </button>
              <button
                type="button"
                disabled={busy || !warCfg.channelId}
                onClick={() =>
                  void apiCall(
                    '/api/bot/warranty',
                    {
                      method: 'PUT',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ guildId, ...warCfg }),
                    },
                    'Menyiapkan panel...'
                  ).then(() =>
                    apiCall(
                      '/api/bot/warranty/panel',
                      {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ guildId, channelId: warCfg.channelId }),
                      },
                      'Panel Klaim Hadiah & Garansi terkirim ke Discord!'
                    )
                  )
                }
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" /> Kirim Panel ke Discord
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 4. FLASH SALE */}
      {subTab === 'flashsale' && (
        <div className="space-y-6">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void apiCall(
                '/api/bot/flash-sales',
                {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    guildId,
                    productCode: fsProductCode,
                    salePrice: Number(fsSalePrice),
                    durationMinutes: Number(fsDurationMin) || 60,
                    channelId: fsChannelId,
                    announce: fsAnnounce,
                  }),
                },
                'Flash Sale berhasil diluncurkan! Harga otomatis kembali normal saat waktu habis.'
              ).then(() => setFsSalePrice(''));
            }}
            className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/60 p-5 text-xs"
          >
            <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
              <Zap className="h-4 w-4 text-rose-400" /> Buat Flash Sale / Harga Coret Otomatis
            </h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <label className="space-y-1 text-slate-400">
                <span>Pilih Produk</span>
                <select
                  required
                  value={fsProductCode}
                  onChange={(e) => setFsProductCode(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                >
                  {products.length === 0 && <option value="">Belum ada produk</option>}
                  {products.map((p) => (
                    <option key={p.code} value={p.code}>
                      [{p.code}] {p.name} ({fmtRp(p.price)})
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-slate-400">
                <span>Harga Flash Sale (Rp)</span>
                <input
                  required
                  type="number"
                  min={100}
                  placeholder="Contoh: 15000"
                  value={fsSalePrice}
                  onChange={(e) => setFsSalePrice(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                />
              </label>
              <label className="space-y-1 text-slate-400">
                <span>Durasi (menit)</span>
                <input
                  type="number"
                  min={1}
                  max={20160}
                  value={fsDurationMin}
                  onChange={(e) => setFsDurationMin(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                />
              </label>
              <label className="space-y-1 text-slate-400">
                <span>Channel Pengumuman</span>
                <select
                  value={fsChannelId}
                  onChange={(e) => setFsChannelId(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                >
                  <option value="">(Tanpa kirim ke channel)</option>
                  {textChannels.map((c) => (
                    <option key={c.id} value={c.id}>
                      #{c.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="flex items-center gap-2 text-slate-300">
              <input type="checkbox" checked={fsAnnounce} onChange={(e) => setFsAnnounce(e.target.checked)} />
              Umumkan otomatis saat Flash Sale mulai &amp; selesai
            </label>
            <button
              type="submit"
              disabled={busy || !fsProductCode || !fsSalePrice}
              className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-2 font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
            >
              <Flame className="h-4 w-4" /> Mulai Flash Sale Sekarang
            </button>
          </form>

          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 text-xs">
            <h3 className="mb-3 text-sm font-semibold text-slate-100">Riwayat &amp; Flash Sale Aktif</h3>
            {flashSales.length === 0 ? (
              <p className="text-slate-500">Belum ada jadwal flash sale.</p>
            ) : (
              <div className="space-y-2">
                {flashSales.map((f) => (
                  <div key={f.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-800 bg-slate-950/60 px-4 py-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-slate-400">#{f.id}</span>
                        <span className="font-semibold text-slate-100">{f.productName}</span>
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] uppercase text-slate-300">
                          {f.status}
                        </span>
                      </div>
                      <p className="mt-0.5 text-slate-400">
                        <span className="line-through">{fmtRp(f.originalPrice)}</span> →{' '}
                        <span className="font-semibold text-rose-300">{fmtRp(f.salePrice)}</span> · Selesai {fmtTime(f.endsAt)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {(f.status === 'active' || f.status === 'scheduled') && (
                        <button
                          type="button"
                          onClick={() =>
                            void apiCall(
                              `/api/bot/flash-sales/${encodeURIComponent(f.id)}/end`,
                              {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ guildId }),
                              },
                              'Flash sale dihentikan & harga dikembalikan normal.'
                            )
                          }
                          className="rounded-lg bg-slate-800 px-3 py-1.5 font-medium text-slate-200 hover:bg-slate-700"
                        >
                          Akhiri
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          void apiCall(
                            `/api/bot/flash-sales/${encodeURIComponent(f.id)}?guildId=${encodeURIComponent(guildId)}`,
                            { method: 'DELETE' },
                            'Flash sale dihapus.'
                          )
                        }
                        className="rounded-lg border border-rose-500/30 p-1.5 text-rose-300 hover:bg-rose-500/10"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 5. ANALITIK */}
      {subTab === 'analytics' && analytics && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4">
              <p className="text-xs text-slate-400">Rasio Konversi Order</p>
              <p className="mt-1 font-mono text-2xl font-semibold text-emerald-300">
                {analytics.conversionRatePct}%
              </p>
              <p className="text-[11px] text-slate-500">
                {analytics.paidInvoices}/{analytics.totalInvoices} invoice ACC
              </p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4">
              <p className="text-xs text-slate-400">Total Omzet (ACC)</p>
              <p className="mt-1 font-mono text-xl font-semibold text-slate-100">
                {fmtRp(analytics.totalRevenue)}
              </p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4">
              <p className="text-xs text-slate-400">Rata-rata Nilai Order</p>
              <p className="mt-1 font-mono text-xl font-semibold text-sky-300">
                {fmtRp(analytics.avgOrderValue)}
              </p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4">
              <p className="text-xs text-slate-400">Jam Tersibuk (WIB)</p>
              <p className="mt-1 font-mono text-2xl font-semibold text-amber-300">
                {String(analytics.peakHour).padStart(2, '0')}:00
              </p>
            </div>
          </div>

          {/* 24-hour Peak Hours Chart */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
            <h3 className="mb-4 text-sm font-semibold text-slate-100">Distribusi Jam Ramai Order (00–23 WIB)</h3>
            <div className="flex h-36 items-end gap-1">
              {analytics.peakHoursWib.map((bucket) => {
                const heightPct = bucket.orders > 0 ? Math.max(8, (bucket.orders / maxPeakOrders) * 100) : 2;
                return (
                  <div key={bucket.hour} className="group flex flex-1 flex-col items-center gap-1" title={`${String(bucket.hour).padStart(2, '0')}:00 WIB — ${bucket.orders} order (${fmtRp(bucket.revenue)})`}>
                    <div
                      className={`w-full rounded-t transition-colors ${
                        bucket.orders > 0 ? 'bg-indigo-500 group-hover:bg-indigo-400' : 'bg-slate-800'
                      }`}
                      style={{ height: `${heightPct}%` }}
                    />
                    <span className="font-mono text-[9px] text-slate-500">
                      {bucket.hour % 3 === 0 ? String(bucket.hour).padStart(2, '0') : ''}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 text-xs">
              <h3 className="mb-3 text-sm font-semibold text-slate-100">Produk Terlaris</h3>
              {analytics.topProducts.length === 0 ? (
                <p className="text-slate-500">Belum ada transaksi ACC.</p>
              ) : (
                <div className="space-y-2">
                  {analytics.topProducts.map((p) => (
                    <div key={p.product} className="flex items-center justify-between rounded-lg bg-slate-950/60 px-3 py-2">
                      <span className="text-slate-200">{p.product}</span>
                      <span className="font-mono text-emerald-300">
                        {p.count}x · {fmtRp(p.revenue)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 text-xs">
              <h3 className="mb-3 text-sm font-semibold text-slate-100">Performa Voucher Promo</h3>
              {analytics.promoPerformance.length === 0 ? (
                <p className="text-slate-500">Belum ada voucher promo.</p>
              ) : (
                <div className="space-y-2">
                  {analytics.promoPerformance.map((p) => (
                    <div key={p.code} className="flex items-center justify-between rounded-lg bg-slate-950/60 px-3 py-2">
                      <span className="font-mono text-indigo-300">{p.code}</span>
                      <span className="font-mono text-slate-300">
                        {p.usedCount}/{p.maxUses || '∞'} · Omzet {fmtRp(p.revenueFromPromo)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 6. BACKUP & RESTORE */}
      {subTab === 'backup' && backupCfg && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/60 p-5 text-xs">
            <h3 className="text-sm font-semibold text-slate-100">Jadwal Auto-Backup</h3>
            <label className="flex items-center gap-2 text-slate-200">
              <input
                type="checkbox"
                checked={backupCfg.enabled}
                onChange={(e) => setBackupCfg({ ...backupCfg, enabled: e.target.checked })}
              />
              Aktifkan Auto-Backup Berkala
            </label>
            <label className="block space-y-1 text-slate-400">
              <span>Interval (jam)</span>
              <input
                type="number"
                min={1}
                max={168}
                value={backupCfg.intervalHours}
                onChange={(e) => setBackupCfg({ ...backupCfg, intervalHours: Number(e.target.value) || 6 })}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
              />
            </label>
            <label className="block space-y-1 text-slate-400">
              <span>Maksimum Simpan Snapshot</span>
              <input
                type="number"
                min={3}
                max={100}
                value={backupCfg.maxKeep}
                onChange={(e) => setBackupCfg({ ...backupCfg, maxKeep: Number(e.target.value) || 15 })}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
              />
            </label>
            <p className="text-[11px] text-slate-500">Backup terakhir: {fmtTime(backupCfg.lastBackupAt)}</p>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void apiCall(
                  '/api/bot/backups/settings',
                  {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(backupCfg),
                  },
                  'Jadwal auto-backup berhasil disimpan!'
                )
              }
              className="w-full rounded-lg border border-slate-700 px-3 py-2 font-semibold text-slate-200 hover:bg-slate-800"
            >
              Simpan Jadwal
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void apiCall(
                  '/api/bot/backups',
                  { method: 'POST' },
                  'Snapshot backup manual berhasil dibuat!'
                )
              }
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2.5 font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              <HardDriveDownload className="h-4 w-4" /> Backup Sekarang
            </button>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 text-xs lg:col-span-2">
            <h3 className="mb-3 text-sm font-semibold text-slate-100">Daftar Snapshot Backup ({backups.length})</h3>
            {backups.length === 0 ? (
              <p className="text-slate-500">Belum ada backup. Klik &quot;Backup Sekarang&quot; untuk membuat snapshot pertama.</p>
            ) : (
              <div className="space-y-2">
                {backups.map((bk) => (
                  <div key={bk.name} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2.5">
                    <div>
                      <p className="font-mono text-slate-200">{bk.name}</p>
                      <p className="text-[11px] text-slate-500">
                        {Math.max(1, Math.round(bk.sizeBytes / 1024))} KB · {fmtTime(bk.createdAt)}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <a
                        href={`/api/bot/backups/${encodeURIComponent(bk.name)}/download`}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1 text-slate-300 hover:bg-slate-800"
                      >
                        <Download className="h-3 w-3" /> Unduh
                      </a>
                      {confirmRestore === bk.name ? (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmRestore(null);
                              void apiCall(
                                `/api/bot/backups/${encodeURIComponent(bk.name)}/restore`,
                                { method: 'POST' },
                                `Database berhasil dipulihkan dari ${bk.name}!`
                              );
                            }}
                            className="rounded-lg bg-amber-600 px-2.5 py-1 font-semibold text-white"
                          >
                            Ya, Pulihkan
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmRestore(null)}
                            className="rounded-lg border border-slate-700 px-2 py-1 text-slate-300"
                          >
                            Batal
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmRestore(bk.name)}
                          className="rounded-lg border border-amber-500/40 px-2.5 py-1 text-amber-300 hover:bg-amber-500/10"
                        >
                          Restore
                        </button>
                      )}
                      {confirmDeleteBackup === bk.name ? (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmDeleteBackup(null);
                              void apiCall(
                                `/api/bot/backups/${encodeURIComponent(bk.name)}`,
                                { method: 'DELETE' },
                                'File backup dihapus.'
                              );
                            }}
                            className="rounded-lg bg-rose-600 px-2 py-1 font-semibold text-white"
                          >
                            Hapus
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteBackup(null)}
                            className="rounded-lg border border-slate-700 px-2 py-1 text-slate-300"
                          >
                            Batal
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteBackup(bk.name)}
                          className="rounded-lg border border-rose-500/30 p-1.5 text-rose-300 hover:bg-rose-500/10"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
