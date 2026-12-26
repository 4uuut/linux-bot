import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Archive,
  BarChart3,
  Check,
  Download,
  MessageSquareHeart,
  Power,
  RotateCcw,
  Save,
  Star,
  Store,
  Trash2,
  X,
} from 'lucide-react';
import type { BotStatusSnapshot, StoreStatusConfig, VouchEntry } from '../types';

interface SalesBucket {
  count: number;
  revenue: number;
}

interface SalesSummary {
  today: SalesBucket;
  last7d: SalesBucket;
  last30d: SalesBucket;
  total: SalesBucket;
  topProducts: Array<{ product: string; count: number; revenue: number }>;
  bySeller: Array<{ seller: string; count: number; revenue: number }>;
  recentPaid: Array<{
    id: string;
    ticketCode: string;
    buyerId: string | null;
    product: string;
    amount: number;
    seller: string;
    updatedAt: number;
  }>;
}

interface TranscriptMeta {
  id: string;
  ticketCode: string;
  ticketType: string;
  userId?: string;
  channelId: string;
  closedByTag: string;
  messageCount: number;
  fileName: string;
  createdAt: number;
  hasContent: boolean;
}

interface TicketSuiteSettings {
  vouchChannelId: string;
  transcriptChannelId: string;
  dmTranscript: boolean;
  purchaseWelcomeEnabled: boolean;
  purchaseWelcomeMessage: string;
}

interface StoreSuiteResponse {
  guildId: string;
  storeStatus: StoreStatusConfig;
  ticketSettings: TicketSuiteSettings;
  salesSummary: SalesSummary;
  vouches: VouchEntry[];
  transcripts: TranscriptMeta[];
}

interface StoreSuiteTabProps {
  status: BotStatusSnapshot;
  onRefresh: () => Promise<void>;
}

const WELCOME_PLACEHOLDERS = ['{user}', '{kode}', '{produk}', '{penjual}', '{status_toko}'];

function formatRp(amount: number): string {
  return `Rp ${Math.round(amount || 0).toLocaleString('id-ID')}`;
}

function formatDateTime(ts: number): string {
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

export function StoreSuiteTab({ status, onRefresh }: StoreSuiteTabProps) {
  const [guildId, setGuildId] = useState('');
  const [suite, setSuite] = useState<StoreSuiteResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [toggling, setToggling] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Editable settings state
  const [vouchChannelId, setVouchChannelId] = useState('');
  const [transcriptChannelId, setTranscriptChannelId] = useState('');
  const [dmTranscript, setDmTranscript] = useState(true);
  const [purchaseWelcomeEnabled, setPurchaseWelcomeEnabled] = useState(true);
  const [purchaseWelcomeMessage, setPurchaseWelcomeMessage] = useState('');
  const [statusChannelId, setStatusChannelId] = useState('');
  const [announceChannelId, setAnnounceChannelId] = useState('');
  const [openChannelName, setOpenChannelName] = useState('🟢・toko-buka');
  const [closedChannelName, setClosedChannelName] = useState('🔴・toko-tutup');
  const [closedMessage, setClosedMessage] = useState('');
  const [announceOnToggle, setAnnounceOnToggle] = useState(true);

  // Delete & reset testing data state (in-app confirmation, no window.confirm)
  const [confirmDelete, setConfirmDelete] = useState<{ kind: 'invoice' | 'vouch' | 'transcript'; id: string } | null>(null);
  const [deletingKey, setDeletingKey] = useState<string | null>(null);
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [resetScopes, setResetScopes] = useState({
    invoices: true,
    vouches: true,
    transcripts: true,
    customers: false,
    activeTickets: false,
  });

  const selectedGuild = useMemo(() => {
    if (guildId) {
      const found = status.guilds.find((g) => g.id === guildId);
      if (found) return found;
    }
    return status.guilds.find((g) => g.id === status.primaryGuildId) ?? status.guilds[0] ?? null;
  }, [guildId, status.guilds, status.primaryGuildId]);

  const textChannels = useMemo(() => {
    if (!selectedGuild) return [];
    return selectedGuild.channels
      .filter((ch) => ch.type === 'text')
      .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
  }, [selectedGuild]);

  const allChannels = useMemo(() => {
    if (!selectedGuild) return [];
    return selectedGuild.channels
      .filter((ch) => ch.type === 'text' || ch.type === 'voice')
      .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
  }, [selectedGuild]);

  const loadSuite = useCallback(async (targetGuildId: string) => {
    if (!targetGuildId) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/bot/store-suite?guildId=${encodeURIComponent(targetGuildId)}`);
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || 'Gagal memuat data toko.');
      }
      const data = (await res.json()) as StoreSuiteResponse;
      setSuite(data);
      setVouchChannelId(data.ticketSettings.vouchChannelId);
      setTranscriptChannelId(data.ticketSettings.transcriptChannelId);
      setDmTranscript(data.ticketSettings.dmTranscript);
      setPurchaseWelcomeEnabled(data.ticketSettings.purchaseWelcomeEnabled);
      setPurchaseWelcomeMessage(data.ticketSettings.purchaseWelcomeMessage);
      setStatusChannelId(data.storeStatus.statusChannelId ?? '');
      setAnnounceChannelId(data.storeStatus.announceChannelId ?? '');
      setOpenChannelName(data.storeStatus.openChannelName || '🟢・toko-buka');
      setClosedChannelName(data.storeStatus.closedChannelName || '🔴・toko-tutup');
      setClosedMessage(data.storeStatus.closedMessage ?? '');
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal memuat data Toko & Laporan.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (selectedGuild?.id) {
      void loadSuite(selectedGuild.id);
    }
  }, [selectedGuild?.id, loadSuite]);

  async function handleToggleStore(nextOpen: boolean) {
    if (!selectedGuild) return;
    setToggling(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/bot/store-suite/status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          guildId: selectedGuild.id,
          isOpen: nextOpen,
          closedMessage,
          announce: announceOnToggle,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        channelRenamed?: boolean;
        announced?: boolean;
      };
      if (!res.ok) throw new Error(json.error || 'Gagal mengubah status toko.');
      const extras = [
        json.channelRenamed ? 'nama channel diperbarui' : '',
        json.announced ? 'info dikirim ke channel pengumuman' : '',
      ]
        .filter(Boolean)
        .join(', ');
      setFeedback({
        type: 'ok',
        text: `Status toko diubah menjadi ${nextOpen ? 'BUKA' : 'TUTUP'}${extras ? ` (${extras})` : ''}.`,
      });
      await loadSuite(selectedGuild.id);
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal mengubah status toko.',
      });
    } finally {
      setToggling(false);
    }
  }

  async function handleSaveSettings() {
    if (!selectedGuild) return;
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/bot/store-suite/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          guildId: selectedGuild.id,
          vouchChannelId,
          transcriptChannelId,
          dmTranscript,
          purchaseWelcomeEnabled,
          purchaseWelcomeMessage,
          statusChannelId,
          announceChannelId,
          openChannelName,
          closedChannelName,
          closedMessage,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(json.error || 'Gagal menyimpan pengaturan.');
      setFeedback({
        type: 'ok',
        text: 'Semua pengaturan Vouch, Transkrip, Status Toko & Pesan Sambutan Tiket berhasil disimpan.',
      });
      await loadSuite(selectedGuild.id);
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menyimpan pengaturan.',
      });
    } finally {
      setSaving(false);
    }
  }

  function insertPlaceholder(token: string) {
    setPurchaseWelcomeMessage((prev) => `${prev}${prev && !prev.endsWith(' ') ? ' ' : ''}${token}`);
  }

  async function handleDeleteItem(kind: 'invoice' | 'vouch' | 'transcript', id: string) {
    if (!selectedGuild) return;
    const key = `${kind}:${id}`;
    setDeletingKey(key);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/bot/store-suite/${kind}/${encodeURIComponent(id)}?guildId=${encodeURIComponent(selectedGuild.id)}`,
        { method: 'DELETE' }
      );
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(json.error || 'Gagal menghapus data.');
      setConfirmDelete(null);
      const label = kind === 'invoice' ? 'Transaksi' : kind === 'vouch' ? 'Testimoni' : 'Transkrip';
      setFeedback({ type: 'ok', text: `${label} berhasil dihapus.` });
      await loadSuite(selectedGuild.id);
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menghapus data.',
      });
    } finally {
      setDeletingKey(null);
    }
  }

  async function handleResetTestingData() {
    if (!selectedGuild) return;
    const hasAny = Object.values(resetScopes).some(Boolean);
    if (!hasAny) {
      setFeedback({ type: 'err', text: 'Pilih minimal satu jenis data yang ingin direset.' });
      return;
    }
    setResetting(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/bot/store-suite/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          guildId: selectedGuild.id,
          scopes: resetScopes,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        cleared?: Record<string, number>;
      };
      if (!res.ok) throw new Error(json.error || 'Gagal mereset data testing.');
      setResetModalOpen(false);
      const parts = Object.entries(json.cleared ?? {}).map(([k, v]) => {
        if (k === 'invoices') return `${v} transaksi`;
        if (k === 'vouches') return `${v} testimoni`;
        if (k === 'transcripts') return `${v} transkrip`;
        if (k === 'customers') return `${v} pelanggan`;
        if (k === 'activeTickets') return `${v} tiket aktif`;
        return `${k}: ${v}`;
      });
      setFeedback({
        type: 'ok',
        text: `Reset data selesai (${parts.join(', ') || 'bersih'}). Pengaturan toko, pricelist, & channel tetap aman.`,
      });
      await loadSuite(selectedGuild.id);
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal mereset data testing.',
      });
    } finally {
      setResetting(false);
    }
  }

  const isOpen = suite?.storeStatus.isOpen !== false;
  const summary = suite?.salesSummary;
  const averageRating = useMemo(() => {
    const list = suite?.vouches ?? [];
    if (list.length === 0) return 0;
    return list.reduce((sum, v) => sum + v.rating, 0) / list.length;
  }, [suite?.vouches]);

  if (!selectedGuild) {
    return (
      <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-8 text-center text-sm text-slate-400">
        Bot belum terhubung ke server Discord mana pun.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Server Bar */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-800 bg-slate-900/60 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-500/15 text-indigo-300">
            <Store className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-slate-100">Toko, Otomatisasi & Laporan</h2>
            <p className="text-xs text-slate-400">
              Kelola status buka/tutup, rekap omset, testimoni bintang, transkrip tiket, dan chat sambutan otomatis.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Pilih Server"
            value={selectedGuild.id}
            onChange={(e) => setGuildId(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
          >
            {status.guilds.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
          <a
            href={`/api/bot/store-suite/export-csv?guildId=${encodeURIComponent(selectedGuild.id)}`}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-100 transition-colors hover:bg-slate-700"
          >
            <Download className="h-3.5 w-3.5" />
            Ekspor CSV
          </a>
          <button
            type="button"
            onClick={() => setResetModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-300 transition-colors hover:bg-rose-500/20"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Data
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`rounded-lg border px-4 py-3 text-xs ${
            feedback.type === 'ok'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
              : 'border-rose-500/30 bg-rose-500/10 text-rose-300'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Status Toko + KPI Omset */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium uppercase tracking-wider text-slate-400">
              Status Toko
            </span>
            <span
              className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                isOpen
                  ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30'
                  : 'bg-rose-500/15 text-rose-300 ring-1 ring-rose-500/30'
              }`}
            >
              {isOpen ? '🟢 BUKA' : '🔴 TUTUP'}
            </span>
          </div>
          <p className="mt-2 text-xs text-slate-400">
            Juga bisa diatur lewat Discord dengan <code className="font-mono text-indigo-300">/toko buka</code> atau{' '}
            <code className="font-mono text-indigo-300">/toko tutup</code>.
          </p>
          <label className="mt-3 flex items-center gap-2 text-xs text-slate-300">
            <input
              type="checkbox"
              checked={announceOnToggle}
              onChange={(e) => setAnnounceOnToggle(e.target.checked)}
              className="rounded border-slate-700 bg-slate-950 text-indigo-500"
            />
            Kirim pengumuman otomatis saat berubah
          </label>
          <div className="mt-4 grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={toggling || isOpen}
              onClick={() => void handleToggleStore(true)}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-500 disabled:opacity-40"
            >
              <Power className="h-3.5 w-3.5" />
              Buka Toko
            </button>
            <button
              type="button"
              disabled={toggling || !isOpen}
              onClick={() => void handleToggleStore(false)}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-rose-600 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-rose-500 disabled:opacity-40"
            >
              <Power className="h-3.5 w-3.5" />
              Tutup Toko
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 lg:col-span-2">
          {[
            { label: 'Omset Hari Ini', bucket: summary?.today },
            { label: '7 Hari Terakhir', bucket: summary?.last7d },
            { label: '30 Hari Terakhir', bucket: summary?.last30d },
            { label: 'Total Keseluruhan', bucket: summary?.total },
          ].map((item) => (
            <div
              key={item.label}
              className="rounded-xl border border-slate-800 bg-slate-900/60 p-4"
            >
              <p className="text-xs font-medium text-slate-400">{item.label}</p>
              <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-slate-100">
                {loading && !summary ? '...' : formatRp(item.bucket?.revenue ?? 0)}
              </p>
              <p className="mt-1 text-xs text-slate-500 tabular-nums">
                {item.bucket?.count ?? 0} transaksi selesai
              </p>
            </div>
          ))}
        </div>
      </div>

      {/* Pengaturan Otomatisasi */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="mb-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <MessageSquareHeart className="h-4 w-4 text-indigo-400" />
            <h3 className="text-sm font-semibold text-slate-100">
              Pengaturan Vouch, Transkrip, Channel Status & Sambutan Tiket
            </h3>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSaveSettings()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-500 disabled:opacity-50"
          >
            {saving ? <Check className="h-3.5 w-3.5 animate-pulse" /> : <Save className="h-3.5 w-3.5" />}
            {saving ? 'Menyimpan...' : 'Simpan Pengaturan'}
          </button>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <label className="block text-xs font-medium text-slate-300">
              Channel Testimoni / Vouch Otomatis
            </label>
            <select
              value={vouchChannelId}
              onChange={(e) => setVouchChannelId(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
            >
              <option value="">— Kirim di dalam tiket (default) —</option>
              {textChannels.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  #{ch.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300">
              Channel Arsip Transkrip Tiket
            </label>
            <select
              value={transcriptChannelId}
              onChange={(e) => setTranscriptChannelId(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
            >
              <option value="">— Hanya simpan di dashboard —</option>
              {textChannels.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  #{ch.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300">
              Channel Status Toko (otomatis ganti nama)
            </label>
            <select
              value={statusChannelId}
              onChange={(e) => setStatusChannelId(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
            >
              <option value="">— Nonaktif —</option>
              {allChannels.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  {ch.type === 'voice' ? '🔊' : '#'} {ch.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300">
              Channel Info Buka / Tutup Toko
            </label>
            <select
              value={announceChannelId}
              onChange={(e) => setAnnounceChannelId(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
            >
              <option value="">— Jangan kirim info —</option>
              {textChannels.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  #{ch.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300">Nama Channel saat Buka</label>
            <input
              type="text"
              value={openChannelName}
              onChange={(e) => setOpenChannelName(e.target.value)}
              maxLength={90}
              className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300">Nama Channel saat Tutup</label>
            <input
              type="text"
              value={closedChannelName}
              onChange={(e) => setClosedChannelName(e.target.value)}
              maxLength={90}
              className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
            />
          </div>
        </div>

        <div className="mt-4">
          <label className="block text-xs font-medium text-slate-300">
            Pesan Otomatis saat Toko Sedang Tutup
          </label>
          <textarea
            value={closedMessage}
            onChange={(e) => setClosedMessage(e.target.value)}
            rows={2}
            maxLength={600}
            className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
          />
        </div>

        <div className="mt-4 border-t border-slate-800 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-xs font-medium text-slate-200">
              <input
                type="checkbox"
                checked={purchaseWelcomeEnabled}
                onChange={(e) => setPurchaseWelcomeEnabled(e.target.checked)}
                className="rounded border-slate-700 bg-slate-950 text-indigo-500"
              />
              Aktifkan Pesan Otomatis Sambutan saat Tiket Pembelian Dibuka
            </label>
            <label className="flex items-center gap-2 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={dmTranscript}
                onChange={(e) => setDmTranscript(e.target.checked)}
                className="rounded border-slate-700 bg-slate-950 text-indigo-500"
              />
              Kirim salinan transkrip ke DM pembeli saat tiket ditutup
            </label>
          </div>
          <textarea
            value={purchaseWelcomeMessage}
            onChange={(e) => setPurchaseWelcomeMessage(e.target.value)}
            rows={4}
            maxLength={1500}
            placeholder="Halo {user}! Terima kasih sudah membuka tiket #{kode}..."
            className="mt-2 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
          />
          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
            <span>Variabel otomatis:</span>
            {WELCOME_PLACEHOLDERS.map((token) => (
              <button
                key={token}
                type="button"
                onClick={() => insertPlaceholder(token)}
                className="rounded border border-slate-700 bg-slate-800 px-2 py-0.5 font-mono text-indigo-300 hover:bg-slate-700"
              >
                {token}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Rekap Produk & Penjual */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
          <div className="mb-3 flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-indigo-400" />
            <h3 className="text-sm font-semibold text-slate-100">Produk Terlaris</h3>
          </div>
          {(summary?.topProducts.length ?? 0) === 0 ? (
            <p className="text-xs text-slate-500">Belum ada transaksi selesai untuk dihitung.</p>
          ) : (
            <div className="space-y-2">
              {summary?.topProducts.map((p, idx) => (
                <div
                  key={`${p.product}-${idx}`}
                  className="flex items-center justify-between rounded-lg bg-slate-950/60 px-3 py-2 text-xs"
                >
                  <span className="truncate text-slate-200">
                    {idx + 1}. {p.product}
                  </span>
                  <span className="ml-3 shrink-0 font-mono tabular-nums text-slate-400">
                    {p.count}x · <span className="text-emerald-300">{formatRp(p.revenue)}</span>
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
          <div className="mb-3 flex items-center gap-2">
            <Store className="h-4 w-4 text-indigo-400" />
            <h3 className="text-sm font-semibold text-slate-100">Rekap per Penjual / PJ</h3>
          </div>
          {(summary?.bySeller.length ?? 0) === 0 ? (
            <p className="text-xs text-slate-500">Belum ada data penjualan per penjual.</p>
          ) : (
            <div className="space-y-2">
              {summary?.bySeller.map((s) => (
                <div
                  key={s.seller}
                  className="flex items-center justify-between rounded-lg bg-slate-950/60 px-3 py-2 text-xs"
                >
                  <span className="truncate text-slate-200">{s.seller}</span>
                  <span className="ml-3 shrink-0 font-mono tabular-nums text-slate-400">
                    {s.count}x · <span className="text-emerald-300">{formatRp(s.revenue)}</span>
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Testimoni & Arsip Transkrip */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Star className="h-4 w-4 text-amber-400" />
              <h3 className="text-sm font-semibold text-slate-100">Testimoni / Vouch Terbaru</h3>
            </div>
            {(suite?.vouches.length ?? 0) > 0 && (
              <span className="font-mono text-xs text-amber-300 tabular-nums">
                Rata-rata {averageRating.toFixed(1)}/5 ({suite?.vouches.length})
              </span>
            )}
          </div>
          {(suite?.vouches.length ?? 0) === 0 ? (
            <p className="text-xs text-slate-500">
              Belum ada testimoni. Setelah Admin klik ACC Produk, pembeli otomatis menerima tombol rating 1–5 bintang.
            </p>
          ) : (
            <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
              {suite?.vouches.slice(0, 20).map((v) => {
                const isConfirming = confirmDelete?.kind === 'vouch' && confirmDelete.id === v.id;
                const isBusy = deletingKey === `vouch:${v.id}`;
                return (
                  <div key={v.id} className="rounded-lg bg-slate-950/60 p-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-medium text-slate-200">
                        {v.buyerTag} · #{v.ticketCode}
                      </span>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className="text-amber-400">{'⭐'.repeat(v.rating)}</span>
                        {isConfirming ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleDeleteItem('vouch', v.id)}
                              className="rounded bg-rose-600 px-1.5 py-0.5 text-[10px] font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
                            >
                              {isBusy ? '...' : 'Ya'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDelete(null)}
                              className="rounded bg-slate-700 px-1.5 py-0.5 text-[10px] text-slate-200 hover:bg-slate-600"
                            >
                              Batal
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            title="Hapus testimoni"
                            onClick={() => setConfirmDelete({ kind: 'vouch', id: v.id })}
                            className="rounded p-1 text-slate-500 hover:bg-rose-500/15 hover:text-rose-300"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-400">
                      {v.product} · {formatRp(v.amount)}
                    </p>
                    {v.review && <p className="mt-1.5 text-slate-300">“{v.review}”</p>}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
          <div className="mb-3 flex items-center gap-2">
            <Archive className="h-4 w-4 text-slate-300" />
            <h3 className="text-sm font-semibold text-slate-100">Arsip Transkrip Tiket</h3>
          </div>
          {(suite?.transcripts.length ?? 0) === 0 ? (
            <p className="text-xs text-slate-500">
              Belum ada transkrip. Setiap tiket yang ditutup otomatis diarsipkan di sini.
            </p>
          ) : (
            <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
              {suite?.transcripts.map((t) => {
                const isConfirming = confirmDelete?.kind === 'transcript' && confirmDelete.id === t.id;
                const isBusy = deletingKey === `transcript:${t.id}`;
                return (
                  <div
                    key={t.id}
                    className="flex items-center justify-between gap-3 rounded-lg bg-slate-950/60 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-slate-200">
                        #{t.ticketCode} · {t.ticketType.toUpperCase()} ({t.messageCount} pesan)
                      </p>
                      <p className="truncate text-[11px] text-slate-500">
                        {formatDateTime(t.createdAt)} · Ditutup oleh {t.closedByTag}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <a
                        href={`/api/bot/store-suite/transcript/${encodeURIComponent(t.id)}?guildId=${encodeURIComponent(selectedGuild.id)}`}
                        className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] text-slate-200 hover:bg-slate-700"
                      >
                        <Download className="h-3 w-3" />
                        .txt
                      </a>
                      {isConfirming ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleDeleteItem('transcript', t.id)}
                            className="rounded bg-rose-600 px-2 py-1 text-[10px] font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
                          >
                            {isBusy ? '...' : 'Ya'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDelete(null)}
                            className="rounded bg-slate-700 px-2 py-1 text-[10px] text-slate-200 hover:bg-slate-600"
                          >
                            Batal
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          title="Hapus transkrip"
                          onClick={() => setConfirmDelete({ kind: 'transcript', id: t.id })}
                          className="rounded border border-rose-500/25 bg-rose-500/10 p-1 text-rose-300 hover:bg-rose-500/20"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Transaksi Selesai Terbaru */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h3 className="text-sm font-semibold text-slate-100">Transaksi Selesai Terbaru</h3>
          {(summary?.recentPaid.length ?? 0) > 0 && (
            <button
              type="button"
              onClick={() => {
                setResetScopes({
                  invoices: true,
                  vouches: false,
                  transcripts: false,
                  customers: false,
                  activeTickets: false,
                });
                setResetModalOpen(true);
              }}
              className="inline-flex items-center gap-1 rounded-md border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-[11px] font-medium text-rose-300 hover:bg-rose-500/20"
            >
              <Trash2 className="h-3 w-3" />
              Hapus Semua
            </button>
          )}
        </div>
        {(summary?.recentPaid.length ?? 0) === 0 ? (
          <p className="text-xs text-slate-500">Belum ada transaksi yang sudah di-ACC.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 text-slate-400">
                <tr>
                  <th className="py-2 pr-4 font-medium">Waktu</th>
                  <th className="py-2 pr-4 font-medium">Tiket</th>
                  <th className="py-2 pr-4 font-medium">Produk</th>
                  <th className="py-2 pr-4 font-medium">Penjual / PJ</th>
                  <th className="py-2 pr-4 text-right font-medium">Nominal</th>
                  <th className="py-2 text-right font-medium">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {summary?.recentPaid.map((row) => {
                  const isConfirming = confirmDelete?.kind === 'invoice' && confirmDelete.id === row.id;
                  const isBusy = deletingKey === `invoice:${row.id}`;
                  return (
                    <tr key={row.id}>
                      <td className="py-2 pr-4 text-slate-400">{formatDateTime(row.updatedAt)}</td>
                      <td className="py-2 pr-4 font-mono text-indigo-300">#{row.ticketCode}</td>
                      <td className="py-2 pr-4 text-slate-200">{row.product}</td>
                      <td className="py-2 pr-4 text-slate-400">{row.seller}</td>
                      <td className="py-2 pr-4 text-right font-mono tabular-nums text-emerald-300">
                        {formatRp(row.amount)}
                      </td>
                      <td className="py-2 text-right">
                        {isConfirming ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleDeleteItem('invoice', row.id)}
                              className="rounded bg-rose-600 px-2 py-1 text-[10px] font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
                            >
                              {isBusy ? '...' : 'Hapus'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDelete(null)}
                              className="rounded bg-slate-700 px-2 py-1 text-[10px] text-slate-200 hover:bg-slate-600"
                            >
                              Batal
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            title="Hapus transaksi ini"
                            onClick={() => setConfirmDelete({ kind: 'invoice', id: row.id })}
                            className="inline-flex items-center gap-1 rounded border border-rose-500/25 bg-rose-500/10 px-2 py-1 text-[11px] text-rose-300 hover:bg-rose-500/20"
                          >
                            <Trash2 className="h-3 w-3" />
                            Hapus
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal Reset Data Testing (in-app, tanpa window.confirm) */}
      {resetModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-data-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-700 bg-slate-900 p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 id="reset-data-title" className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                  <RotateCcw className="h-4 w-4 text-rose-400" />
                  Reset Data Testing ({selectedGuild.name})
                </h3>
                <p className="mt-1 text-xs text-slate-400">
                  Pilih data yang ingin dikosongkan. Pengaturan toko, pricelist, role, channel, dan kode promo tetap aman.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setResetModalOpen(false)}
                className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-2.5 text-xs text-slate-200">
              <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-slate-800 bg-slate-950/60 p-2.5">
                <input
                  type="checkbox"
                  checked={resetScopes.invoices}
                  onChange={(e) => setResetScopes((s) => ({ ...s, invoices: e.target.checked }))}
                  className="mt-0.5 rounded border-slate-600 bg-slate-950 text-rose-500"
                />
                <span>
                  <strong className="block text-slate-100">Riwayat Pembelian &amp; Rekap Omset</strong>
                  <span className="text-[11px] text-slate-400">
                    Menghapus semua invoice, Produk Terlaris, &amp; Rekap Penjual.
                  </span>
                </span>
              </label>

              <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-slate-800 bg-slate-950/60 p-2.5">
                <input
                  type="checkbox"
                  checked={resetScopes.vouches}
                  onChange={(e) => setResetScopes((s) => ({ ...s, vouches: e.target.checked }))}
                  className="mt-0.5 rounded border-slate-600 bg-slate-950 text-rose-500"
                />
                <span>
                  <strong className="block text-slate-100">Testimoni / Vouch</strong>
                  <span className="text-[11px] text-slate-400">
                    Mengosongkan daftar rating bintang ({suite?.vouches.length ?? 0} data).
                  </span>
                </span>
              </label>

              <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-slate-800 bg-slate-950/60 p-2.5">
                <input
                  type="checkbox"
                  checked={resetScopes.transcripts}
                  onChange={(e) => setResetScopes((s) => ({ ...s, transcripts: e.target.checked }))}
                  className="mt-0.5 rounded border-slate-600 bg-slate-950 text-rose-500"
                />
                <span>
                  <strong className="block text-slate-100">Arsip Transkrip Tiket</strong>
                  <span className="text-[11px] text-slate-400">
                    Menghapus arsip .txt tiket ({suite?.transcripts.length ?? 0} data).
                  </span>
                </span>
              </label>

              <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-slate-800 bg-slate-950/60 p-2.5">
                <input
                  type="checkbox"
                  checked={resetScopes.customers}
                  onChange={(e) => setResetScopes((s) => ({ ...s, customers: e.target.checked }))}
                  className="mt-0.5 rounded border-slate-600 bg-slate-950 text-rose-500"
                />
                <span>
                  <strong className="block text-slate-100">Profil Pelanggan &amp; Poin Loyalitas</strong>
                  <span className="text-[11px] text-slate-400">
                    Mengosongkan leaderboard poin &amp; status VIP di tab Promo &amp; Retensi.
                  </span>
                </span>
              </label>

              <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-amber-500/20 bg-amber-500/5 p-2.5">
                <input
                  type="checkbox"
                  checked={resetScopes.activeTickets}
                  onChange={(e) => setResetScopes((s) => ({ ...s, activeTickets: e.target.checked }))}
                  className="mt-0.5 rounded border-slate-600 bg-slate-950 text-amber-500"
                />
                <span>
                  <strong className="block text-amber-200">Catatan Tiket Aktif (Opsional)</strong>
                  <span className="text-[11px] text-slate-400">
                    Hanya bersihkan cache tiket di bot (tidak menghapus channel Discord).
                  </span>
                </span>
              </label>
            </div>

            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setResetModalOpen(false)}
                className="rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={resetting}
                onClick={() => void handleResetTestingData()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                {resetting ? 'Mereset...' : 'Ya, Reset Data Terpilih'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
