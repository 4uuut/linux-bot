import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BellRing,
  Calculator,
  CheckCircle2,
  Clock,
  FolderPlus,
  Minus,
  Plus,
  QrCode,
  RefreshCw,
  Save,
  Send,
  ShieldCheck,
  Upload,
  Wallet,
} from 'lucide-react';
import type {
  BotStatusSnapshot,
  MemberWallet,
  OrderQueueSnapshot,
  WalletLedgerEntry,
} from '../types';

interface StoreProConfigView {
  qrisStaticPayload: string;
  pricePer100Robux: number;
  avgMinutesPerOrder: number;
  queueChannelId: string;
  queueMessageId: string;
  restockRoleId: string;
  promoRoleId: string;
  notifyChannelId: string;
  resellerDiscountPercent: number;
  lastRestockAt: number | null;
}

interface QrisMetadataView {
  merchantName: string;
  merchantCity: string;
  nmid: string;
  acquirer: string;
  isDynamic: boolean;
  crcValid: boolean;
}

interface StoreProResponse {
  guildId: string;
  isOpen: boolean;
  config: StoreProConfigView;
  qrisMetadata?: QrisMetadataView | null;
  wallets: MemberWallet[];
  ledger: WalletLedgerEntry[];
  queue: OrderQueueSnapshot;
}

interface TaxResult {
  mode: 'net' | 'gross';
  inputAmount: number;
  gamepassPrice: number;
  netReceived: number;
  taxAmount: number;
  estimatedRupiah: number;
}

interface ScaffoldFeedback {
  created: string[];
  reused: string[];
  rolesCreated: string[];
  panelSent?: boolean;
}

interface StoreProTabProps {
  status: BotStatusSnapshot;
  onRefresh: () => Promise<void>;
}

function formatRp(amount: number): string {
  return `Rp ${Math.round(amount || 0).toLocaleString('id-ID')}`;
}

function formatDateTime(ts: number | null | undefined): string {
  if (!ts) return '-';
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

export function StoreProTab({ status, onRefresh }: StoreProTabProps) {
  const [guildId, setGuildId] = useState('');
  const [data, setData] = useState<StoreProResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Settings form
  const [qrisStaticPayload, setQrisStaticPayload] = useState('');
  const [pricePer100Robux, setPricePer100Robux] = useState('20000');
  const [avgMinutesPerOrder, setAvgMinutesPerOrder] = useState('5');
  const [resellerDiscountPercent, setResellerDiscountPercent] = useState('5');
  const [queueChannelId, setQueueChannelId] = useState('');
  const [notifyChannelId, setNotifyChannelId] = useState('');
  const [restockRoleId, setRestockRoleId] = useState('');
  const [promoRoleId, setPromoRoleId] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);

  // 1) Auto scaffold channels
  const [createRoles, setCreateRoles] = useState(true);
  const [sendPanelAfterSetup, setSendPanelAfterSetup] = useState(true);
  const [scaffolding, setScaffolding] = useState(false);
  const [scaffoldResult, setScaffoldResult] = useState<ScaffoldFeedback | null>(null);

  // 2) Tax calculator
  const [taxAmount, setTaxAmount] = useState('100');
  const [taxMode, setTaxMode] = useState<'net' | 'gross'>('net');
  const [taxResult, setTaxResult] = useState<TaxResult | null>(null);

  // 3) Dynamic QRIS preview
  const [qrisAmount, setQrisAmount] = useState('25000');
  const [qrisTicketCode, setQrisTicketCode] = useState('ORD-001');
  const [qrisMode, setQrisMode] = useState<'dynamic' | 'static_amount'>('dynamic');
  const [qrisPreviewUrl, setQrisPreviewUrl] = useState('');
  const [qrisDynamicPayload, setQrisDynamicPayload] = useState('');
  const [generatingQris, setGeneratingQris] = useState(false);
  const [decodingQris, setDecodingQris] = useState(false);

  // 4) Queue post
  const [postingQueue, setPostingQueue] = useState(false);

  // 5) Wallet & reseller
  const [walletUserId, setWalletUserId] = useState('');
  const [walletTag, setWalletTag] = useState('');
  const [walletAmount, setWalletAmount] = useState('50000');
  const [walletAction, setWalletAction] = useState<'deposit' | 'deduct' | 'refund'>('deposit');
  const [walletNote, setWalletNote] = useState('');
  const [savingWallet, setSavingWallet] = useState(false);

  // 6) Restock & notif panel
  const [postingNotifPanel, setPostingNotifPanel] = useState(false);
  const [restockProduct, setRestockProduct] = useState('1000 Robux Gamepass');
  const [restockNote, setRestockNote] = useState('');
  const [sendingRestock, setSendingRestock] = useState(false);

  const selectedGuild = useMemo(
    () => status.guilds.find((g) => g.id === guildId) ?? status.guilds[0] ?? null,
    [status.guilds, guildId]
  );

  const textChannels = useMemo(
    () => (selectedGuild?.channels ?? []).filter((c) => c.type === 'text'),
    [selectedGuild]
  );
  const guildRoles = useMemo(
    () => (selectedGuild?.roles ?? []).filter((r) => !r.managed && r.name !== '@everyone'),
    [selectedGuild]
  );

  useEffect(() => {
    if (!guildId && status.primaryGuildId) {
      setGuildId(status.primaryGuildId);
    } else if (!guildId && status.guilds[0]?.id) {
      setGuildId(status.guilds[0].id);
    }
  }, [guildId, status.primaryGuildId, status.guilds]);

  const applyPayload = useCallback((payload: StoreProResponse) => {
    setData(payload);
    setQrisStaticPayload(payload.config.qrisStaticPayload ?? '');
    setPricePer100Robux(String(payload.config.pricePer100Robux ?? 20000));
    setAvgMinutesPerOrder(String(payload.config.avgMinutesPerOrder ?? 5));
    setResellerDiscountPercent(String(payload.config.resellerDiscountPercent ?? 5));
    setQueueChannelId(payload.config.queueChannelId ?? '');
    setNotifyChannelId(payload.config.notifyChannelId ?? '');
    setRestockRoleId(payload.config.restockRoleId ?? '');
    setPromoRoleId(payload.config.promoRoleId ?? '');
  }, []);

  const loadStorePro = useCallback(async () => {
    const targetGuild = guildId || status.primaryGuildId;
    if (!targetGuild) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/bot/store-pro?guildId=${encodeURIComponent(targetGuild)}`);
      const body = (await res.json()) as StoreProResponse & { error?: string };
      if (!res.ok) throw new Error(body.error || 'Gagal memuat Toolkit Toko.');
      applyPayload(body);
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Gagal memuat Toolkit Toko.',
      });
    } finally {
      setLoading(false);
    }
  }, [guildId, status.primaryGuildId, applyPayload]);

  useEffect(() => {
    void loadStorePro();
  }, [loadStorePro]);

  // Live tax calculation via server formula preview (client mirror stays instant)
  useEffect(() => {
    const amount = Math.max(1, Math.floor(Number(taxAmount) || 0));
    const unitPrice = Math.max(0, Math.floor(Number(pricePer100Robux) || 20000));
    if (!amount) {
      setTaxResult(null);
      return;
    }
    let gamepassPrice: number;
    let netReceived: number;
    if (taxMode === 'net') {
      gamepassPrice = Math.ceil(amount / 0.7);
      while (gamepassPrice > 1 && Math.floor((gamepassPrice - 1) * 0.7) >= amount) {
        gamepassPrice -= 1;
      }
      while (Math.floor(gamepassPrice * 0.7) < amount) {
        gamepassPrice += 1;
      }
      netReceived = Math.floor(gamepassPrice * 0.7);
    } else {
      gamepassPrice = amount;
      netReceived = Math.floor(gamepassPrice * 0.7);
    }
    setTaxResult({
      mode: taxMode,
      inputAmount: amount,
      gamepassPrice,
      netReceived,
      taxAmount: Math.max(0, gamepassPrice - netReceived),
      estimatedRupiah: Math.round(((taxMode === 'net' ? amount : netReceived) / 100) * unitPrice),
    });
  }, [taxAmount, taxMode, pricePer100Robux]);

  const showToast = (kind: 'ok' | 'err', text: string) => setNotice({ kind, text });

  const handleSaveSettings = async () => {
    if (!guildId) return;
    setSavingSettings(true);
    try {
      const res = await fetch('/api/bot/store-pro/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          guildId,
          qrisStaticPayload,
          pricePer100Robux: Number(pricePer100Robux),
          avgMinutesPerOrder: Number(avgMinutesPerOrder),
          resellerDiscountPercent: Number(resellerDiscountPercent),
          queueChannelId,
          notifyChannelId,
          restockRoleId,
          promoRoleId,
        }),
      });
      const body = (await res.json()) as StoreProResponse & { ok?: boolean; error?: string };
      if (!res.ok) throw new Error(body.error || 'Gagal menyimpan pengaturan.');
      applyPayload(body);
      showToast('ok', 'Pengaturan Toolkit Toko berhasil disimpan.');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Gagal menyimpan pengaturan.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleScaffold = async () => {
    if (!guildId) return;
    setScaffolding(true);
    setScaffoldResult(null);
    try {
      const res = await fetch('/api/bot/store-pro/scaffold', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          guildId,
          createRoles,
          sendPanel: sendPanelAfterSetup,
        }),
      });
      const body = (await res.json()) as StoreProResponse & {
        result?: ScaffoldFeedback;
        panelSent?: boolean;
        error?: string;
      };
      if (!res.ok) throw new Error(body.error || 'Gagal membuat channel toko.');
      applyPayload(body);
      if (body.result) {
        setScaffoldResult({ ...body.result, panelSent: body.panelSent });
      }
      await onRefresh();
      showToast('ok', 'Struktur channel & role toko berhasil disiapkan.');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Gagal membuat channel toko.');
    } finally {
      setScaffolding(false);
    }
  };

  const handleGenerateQris = async () => {
    if (!guildId) return;
    setGeneratingQris(true);
    try {
      const res = await fetch('/api/bot/store-pro/qris', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          guildId,
          qrisStaticPayload,
          amount: Number(qrisAmount),
          ticketCode: qrisTicketCode,
          mode: qrisMode,
        }),
      });
      const body = (await res.json()) as {
        payload?: string;
        imageDataUrl?: string;
        error?: string;
      };
      if (!res.ok) throw new Error(body.error || 'Gagal membuat QRIS dinamis.');
      setQrisPreviewUrl(body.imageDataUrl ?? '');
      setQrisDynamicPayload(body.payload ?? '');
      showToast('ok', `QRIS dinamis ${formatRp(Number(qrisAmount))} siap dipindai.`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Gagal membuat QRIS dinamis.');
    } finally {
      setGeneratingQris(false);
    }
  };

  const handleDecodeQris = async (source: { fromGuildQris?: boolean; imageDataUrl?: string }) => {
    if (!guildId) return;
    setDecodingQris(true);
    try {
      const res = await fetch('/api/bot/store-pro/qris/decode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ guildId, autoSave: true, ...source }),
      });
      const body = (await res.json()) as StoreProResponse & {
        metadata?: QrisMetadataView;
        error?: string;
      };
      if (!res.ok) throw new Error(body.error || 'Gagal membaca gambar QRIS.');
      applyPayload(body);
      const info = body.metadata;
      showToast(
        'ok',
        `QRIS terbaca & tersimpan otomatis${info?.merchantName ? ` (${info.merchantName}` : ''}${info?.nmid ? ` · NMID ${info.nmid})` : info?.merchantName ? ')' : ''}.`
      );
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Gagal membaca gambar QRIS.');
    } finally {
      setDecodingQris(false);
    }
  };

  const handleQrisFileChange = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        void handleDecodeQris({ imageDataUrl: reader.result });
      }
    };
    reader.readAsDataURL(file);
  };

  const handlePostQueue = async () => {
    if (!guildId) return;
    setPostingQueue(true);
    try {
      const res = await fetch('/api/bot/store-pro/queue/post', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ guildId, channelId: queueChannelId }),
      });
      const body = (await res.json()) as StoreProResponse & {
        updatedExisting?: boolean;
        error?: string;
      };
      if (!res.ok) throw new Error(body.error || 'Gagal mengirim status antrean.');
      applyPayload(body);
      showToast(
        'ok',
        body.updatedExisting
          ? 'Pesan status antrean berhasil diperbarui.'
          : 'Pesan status antrean dikirim ke channel.'
      );
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Gagal mengirim status antrean.');
    } finally {
      setPostingQueue(false);
    }
  };

  const handleAdjustWallet = async () => {
    if (!guildId) return;
    setSavingWallet(true);
    try {
      const res = await fetch('/api/bot/store-pro/balance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          guildId,
          userId: walletUserId.trim(),
          tag: walletTag.trim() || walletUserId.trim(),
          action: walletAction,
          amount: Number(walletAmount),
          note: walletNote.trim(),
        }),
      });
      const body = (await res.json()) as StoreProResponse & { error?: string };
      if (!res.ok) throw new Error(body.error || 'Gagal memperbarui saldo member.');
      applyPayload(body);
      setWalletNote('');
      showToast('ok', 'Saldo deposit member berhasil diperbarui.');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Gagal memperbarui saldo.');
    } finally {
      setSavingWallet(false);
    }
  };

  const handleToggleReseller = async (wallet: MemberWallet) => {
    if (!guildId) return;
    try {
      const res = await fetch('/api/bot/store-pro/reseller', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          guildId,
          userId: wallet.userId,
          tag: wallet.tag,
          isReseller: !wallet.isReseller,
        }),
      });
      const body = (await res.json()) as StoreProResponse & { error?: string };
      if (!res.ok) throw new Error(body.error || 'Gagal mengubah status reseller.');
      applyPayload(body);
      showToast(
        'ok',
        `Status reseller ${wallet.tag} diubah menjadi ${!wallet.isReseller ? 'AKTIF' : 'NONAKTIF'}.`
      );
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Gagal mengubah status reseller.');
    }
  };

  const handlePostNotifPanel = async () => {
    if (!guildId) return;
    setPostingNotifPanel(true);
    try {
      const res = await fetch('/api/bot/store-pro/notif-panel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ guildId, channelId: notifyChannelId }),
      });
      const body = (await res.json()) as StoreProResponse & { error?: string };
      if (!res.ok) throw new Error(body.error || 'Gagal mengirim panel notifikasi.');
      applyPayload(body);
      showToast('ok', 'Panel pilih role Notif Restock & Promo berhasil dikirim.');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Gagal mengirim panel notifikasi.');
    } finally {
      setPostingNotifPanel(false);
    }
  };

  const handleSendRestock = async () => {
    if (!guildId) return;
    setSendingRestock(true);
    try {
      const res = await fetch('/api/bot/store-pro/restock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          guildId,
          channelId: notifyChannelId,
          product: restockProduct.trim(),
          note: restockNote.trim(),
        }),
      });
      const body = (await res.json()) as StoreProResponse & { error?: string };
      if (!res.ok) throw new Error(body.error || 'Gagal mengirim pengumuman restock.');
      applyPayload(body);
      setRestockNote('');
      showToast('ok', `Pengumuman restock "${restockProduct.trim()}" terkirim.`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Gagal mengirim pengumuman restock.');
    } finally {
      setSendingRestock(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-sky-500/20 bg-[#081529]/80 p-4">
        <div>
          <h2 className="text-lg font-bold text-slate-100">Toolkit Toko Linux Store</h2>
          <p className="text-xs text-slate-400">
            Auto-setup channel, kalkulator pajak Robux, QRIS nominal dinamis, antrean live, saldo deposit/reseller, dan notif restock.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={guildId}
            onChange={(e) => setGuildId(e.target.value)}
            className="rounded-xl border border-slate-700 bg-[#040B18] px-3 py-2 text-xs text-slate-200 focus:border-sky-500 focus:outline-none"
          >
            {status.guilds.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => void loadStorePro()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Segarkan
          </button>
          <button
            type="button"
            onClick={() => void handleSaveSettings()}
            disabled={savingSettings}
            className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            {savingSettings ? 'Menyimpan...' : 'Simpan Pengaturan'}
          </button>
        </div>
      </div>

      {notice && (
        <div
          className={`flex items-center justify-between rounded-xl border px-4 py-2.5 text-xs ${
            notice.kind === 'ok'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
              : 'border-rose-500/30 bg-rose-500/10 text-rose-200'
          }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-current opacity-70 hover:opacity-100"
          >
            Tutup
          </button>
        </div>
      )}

      {/* 1) Auto Scaffold Channel Toko */}
      <section className="rounded-2xl border border-sky-500/20 bg-[#081529]/80 p-5">
        <div className="mb-3 flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-500/15 text-sky-300">
            <FolderPlus className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-100">1. Auto Buat Channel Toko (1-Klik)</h3>
            <p className="text-xs text-slate-400">
              Membuat kategori & channel standar Linux Store (aman dijalankan ulang, channel yang sudah ada akan dipakai ulang). Slash: <code className="text-sky-300">/setup-toko</code>
            </p>
          </div>
        </div>

        <div className="mb-4 flex flex-wrap items-center gap-5 text-xs text-slate-300">
          <label className="inline-flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={createRoles}
              onChange={(e) => setCreateRoles(e.target.checked)}
              className="rounded border-slate-600 bg-slate-900 text-sky-500"
            />
            Buat role @Notif-Restock & @Notif-Promo
          </label>
          <label className="inline-flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={sendPanelAfterSetup}
              onChange={(e) => setSendPanelAfterSetup(e.target.checked)}
              className="rounded border-slate-600 bg-slate-900 text-sky-500"
            />
            Langsung kirim Panel Order ke #panel-order
          </label>
        </div>

        <button
          type="button"
          onClick={() => void handleScaffold()}
          disabled={scaffolding || !status.connected}
          className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#0d82e0] to-[#1da1ff] px-4 py-2.5 text-xs font-semibold text-white shadow-lg shadow-sky-900/40 hover:brightness-110 disabled:opacity-50"
        >
          <FolderPlus className="h-4 w-4" />
          {scaffolding ? 'Menyiapkan Channel...' : 'Buat & Sambungkan Channel Toko Sekarang'}
        </button>

        {scaffoldResult && (
          <div className="mt-4 grid gap-3 rounded-xl border border-slate-700/70 bg-[#040B18]/80 p-3 text-xs sm:grid-cols-3">
            <div>
              <div className="font-semibold text-emerald-300">Channel Baru ({scaffoldResult.created.length})</div>
              <div className="mt-1 text-slate-300">{scaffoldResult.created.join(', ') || '-'}</div>
            </div>
            <div>
              <div className="font-semibold text-sky-300">Dipakai Ulang ({scaffoldResult.reused.length})</div>
              <div className="mt-1 text-slate-300">{scaffoldResult.reused.join(', ') || '-'}</div>
            </div>
            <div>
              <div className="font-semibold text-amber-300">Role Baru ({scaffoldResult.rolesCreated.length})</div>
              <div className="mt-1 text-slate-300">
                {scaffoldResult.rolesCreated.join(', ') || '-'}
                {scaffoldResult.panelSent ? ' • Panel Order terkirim' : ''}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Grid: 2) Kalkulator Pajak & 4) Status Antrean */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-sky-500/20 bg-[#081529]/80 p-5">
          <div className="mb-4 flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-500/15 text-sky-300">
              <Calculator className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-100">2. Kalkulator Pajak Robux (30%)</h3>
              <p className="text-xs text-slate-400">
                Hitung harga Gamepass otomatis. Slash: <code className="text-sky-300">/hitung-robux</code>
              </p>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-400">Mode Hitung</label>
              <select
                value={taxMode}
                onChange={(e) => setTaxMode(e.target.value as 'net' | 'gross')}
                className="w-full rounded-xl border border-slate-700 bg-[#040B18] px-3 py-2 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
              >
                <option value="net">Terima Bersih</option>
                <option value="gross">Harga Gamepass</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-400">Jumlah Robux</label>
              <input
                type="number"
                min={1}
                value={taxAmount}
                onChange={(e) => setTaxAmount(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-[#040B18] px-3 py-2 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-400">Rate per 100 R$ (Rp)</label>
              <input
                type="number"
                min={100}
                value={pricePer100Robux}
                onChange={(e) => setPricePer100Robux(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-[#040B18] px-3 py-2 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
              />
            </div>
          </div>

          {taxResult && (
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-xl border border-sky-500/20 bg-[#040B18]/90 p-3">
                <div className="text-[11px] text-slate-400">Pasang Gamepass</div>
                <div className="mt-1 text-base font-bold text-sky-300">
                  {taxResult.gamepassPrice.toLocaleString('id-ID')} R$
                </div>
              </div>
              <div className="rounded-xl border border-emerald-500/20 bg-[#040B18]/90 p-3">
                <div className="text-[11px] text-slate-400">Diterima (70%)</div>
                <div className="mt-1 text-base font-bold text-emerald-300">
                  {taxResult.netReceived.toLocaleString('id-ID')} R$
                </div>
              </div>
              <div className="rounded-xl border border-rose-500/20 bg-[#040B18]/90 p-3">
                <div className="text-[11px] text-slate-400">Pajak Roblox</div>
                <div className="mt-1 text-base font-bold text-rose-300">
                  {taxResult.taxAmount.toLocaleString('id-ID')} R$
                </div>
              </div>
              <div className="rounded-xl border border-amber-500/20 bg-[#040B18]/90 p-3">
                <div className="text-[11px] text-slate-400">Estimasi Rupiah</div>
                <div className="mt-1 text-base font-bold text-amber-200">
                  {formatRp(taxResult.estimatedRupiah)}
                </div>
              </div>
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-sky-500/20 bg-[#081529]/80 p-5">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-500/15 text-sky-300">
                <Clock className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-100">4. Status Antrean Order Real-Time</h3>
                <p className="text-xs text-slate-400">
                  Pantau tiket aktif & estimasi waktu proses. Slash: <code className="text-sky-300">/antrean</code>
                </p>
              </div>
            </div>
            <span
              className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                data?.isOpen !== false
                  ? 'bg-emerald-500/15 text-emerald-300'
                  : 'bg-rose-500/15 text-rose-300'
              }`}
            >
              {data?.isOpen !== false ? 'Toko Buka' : 'Toko Tutup'}
            </span>
          </div>

          <div className="mb-4 grid grid-cols-3 gap-3">
            <div className="rounded-xl border border-slate-700/70 bg-[#040B18]/90 p-3 text-center">
              <div className="text-[11px] text-slate-400">Tiket Aktif</div>
              <div className="mt-1 text-xl font-bold text-sky-300">
                {data?.queue.activeOrderCount ?? 0}
              </div>
            </div>
            <div className="rounded-xl border border-slate-700/70 bg-[#040B18]/90 p-3 text-center">
              <div className="text-[11px] text-slate-400">Menunggu ACC</div>
              <div className="mt-1 text-xl font-bold text-amber-300">
                {data?.queue.pendingReviewCount ?? 0}
              </div>
            </div>
            <div className="rounded-xl border border-slate-700/70 bg-[#040B18]/90 p-3 text-center">
              <div className="text-[11px] text-slate-400">Estimasi Tunggu</div>
              <div className="mt-1 text-xl font-bold text-emerald-300">
                ~{data?.queue.estimatedWaitMinutes ?? 5}m
              </div>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-[1fr_140px_auto]">
            <select
              value={queueChannelId}
              onChange={(e) => setQueueChannelId(e.target.value)}
              className="rounded-xl border border-slate-700 bg-[#040B18] px-3 py-2 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
            >
              <option value="">-- Pilih #status-antrean --</option>
              {textChannels.map((c) => (
                <option key={c.id} value={c.id}>
                  #{c.name}
                </option>
              ))}
            </select>
            <input
              type="number"
              min={1}
              max={60}
              value={avgMinutesPerOrder}
              onChange={(e) => setAvgMinutesPerOrder(e.target.value)}
              placeholder="Menit/order"
              className="rounded-xl border border-slate-700 bg-[#040B18] px-3 py-2 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => void handlePostQueue()}
              disabled={postingQueue || !status.connected}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              {postingQueue ? 'Mengirim...' : 'Kirim Status'}
            </button>
          </div>
        </section>
      </div>

      {/* 3) QRIS Nominal Dinamis */}
      <section className="rounded-2xl border border-sky-500/20 bg-[#081529]/80 p-5">
        <div className="mb-4 flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-500/15 text-sky-300">
            <QrCode className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-100">3. QRIS Nominal Dinamis Otomatis</h3>
            <p className="text-xs text-slate-400">
              Tempel payload EMVCo QRIS statis (diawali <code className="text-sky-300">000201</code>) untuk membuat QRIS dengan nominal otomatis &amp; CRC16 valid. Slash: <code className="text-sky-300">/qris-nominal</code>
            </p>
          </div>
        </div>

        <div className="grid gap-5 lg:grid-cols-[1fr_280px]">
          <div className="space-y-3">
            <div>
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                <label className="text-[11px] font-medium text-slate-400">
                  Payload QRIS Statis (EMVCo String)
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleDecodeQris({ fromGuildQris: true })}
                    disabled={decodingQris}
                    className="inline-flex items-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/10 px-2.5 py-1 text-[11px] font-semibold text-sky-200 hover:bg-sky-500/20 disabled:opacity-50"
                  >
                    <QrCode className="h-3 w-3" />
                    {decodingQris ? 'Membaca...' : 'Baca dari Gambar QRIS Toko'}
                  </button>
                  <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-600 bg-slate-800/80 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:bg-slate-700">
                    <Upload className="h-3 w-3" />
                    Upload Gambar QRIS
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      disabled={decodingQris}
                      onChange={(e) => {
                        handleQrisFileChange(e.target.files?.[0]);
                        e.target.value = '';
                      }}
                    />
                  </label>
                </div>
              </div>
              <textarea
                rows={3}
                value={qrisStaticPayload}
                onChange={(e) => setQrisStaticPayload(e.target.value)}
                placeholder="00020101021126..."
                className="w-full rounded-xl border border-slate-700 bg-[#040B18] px-3 py-2 font-mono text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
              />
              {data?.qrisMetadata && (
                <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-200">
                  <span>
                    <strong>Merchant:</strong> {data.qrisMetadata.merchantName || '-'}
                  </span>
                  <span>
                    <strong>Kota:</strong> {data.qrisMetadata.merchantCity || '-'}
                  </span>
                  <span>
                    <strong>NMID:</strong> {data.qrisMetadata.nmid || '-'}
                  </span>
                  <span>
                    <strong>Acquirer:</strong> {data.qrisMetadata.acquirer || '-'}
                  </span>
                </div>
              )}
            </div>
            <div className="grid gap-3 sm:grid-cols-4">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-400">Nominal Uji (Rp)</label>
                <input
                  type="number"
                  min={1}
                  value={qrisAmount}
                  onChange={(e) => setQrisAmount(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-[#040B18] px-3 py-2 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-400">Kode Tiket</label>
                <input
                  type="text"
                  value={qrisTicketCode}
                  onChange={(e) => setQrisTicketCode(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-[#040B18] px-3 py-2 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-400">Mode QRIS</label>
                <select
                  value={qrisMode}
                  onChange={(e) => setQrisMode(e.target.value as 'dynamic' | 'static_amount')}
                  className="w-full rounded-xl border border-slate-700 bg-[#040B18] px-3 py-2 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
                >
                  <option value="dynamic">Dinamis (010212)</option>
                  <option value="static_amount">Statis + Nominal (010211)</option>
                </select>
              </div>
              <div className="flex items-end">
                <button
                  type="button"
                  onClick={() => void handleGenerateQris()}
                  disabled={generatingQris}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
                >
                  <QrCode className="h-3.5 w-3.5" />
                  {generatingQris ? 'Membuat...' : 'Generate Pratinjau'}
                </button>
              </div>
            </div>
            {qrisDynamicPayload && (
              <div>
                <label className="mb-1 block text-[11px] font-medium text-emerald-300">
                  Payload QRIS Dinamis Hasil Konversi
                </label>
                <input
                  readOnly
                  value={qrisDynamicPayload}
                  className="w-full rounded-xl border border-emerald-500/30 bg-[#040B18] px-3 py-2 font-mono text-[11px] text-emerald-200"
                />
              </div>
            )}
          </div>

          <div className="flex min-h-[260px] flex-col items-center justify-center rounded-xl border border-dashed border-sky-500/30 bg-[#040B18]/70 p-3">
            {qrisPreviewUrl ? (
              <img
                src={qrisPreviewUrl}
                alt="Pratinjau QRIS Dinamis"
                className="max-h-[300px] w-auto rounded-lg shadow-lg"
              />
            ) : (
              <div className="text-center text-xs text-slate-400">
                <QrCode className="mx-auto mb-2 h-8 w-8 opacity-40" />
                Pratinjau kartu QRIS dinamis akan muncul di sini.
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 5) Saldo Deposit & Reseller */}
      <section className="rounded-2xl border border-sky-500/20 bg-[#081529]/80 p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-500/15 text-sky-300">
              <Wallet className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-100">5. Saldo Deposit &amp; Harga Reseller</h3>
              <p className="text-xs text-slate-400">
                Kelola deposit member, status Reseller, dan mutasi saldo. Slash: <code className="text-sky-300">/saldo</code>
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 text-xs text-slate-300">
            <span>Diskon Reseller (%)</span>
            <input
              type="number"
              min={0}
              max={50}
              value={resellerDiscountPercent}
              onChange={(e) => setResellerDiscountPercent(e.target.value)}
              className="w-20 rounded-xl border border-slate-700 bg-[#040B18] px-3 py-1.5 text-center text-xs text-sky-300 focus:border-sky-500 focus:outline-none"
            />
          </div>
        </div>

        <div className="mb-5 grid gap-3 rounded-xl border border-slate-700/70 bg-[#040B18]/60 p-3 sm:grid-cols-5">
          <input
            type="text"
            value={walletUserId}
            onChange={(e) => setWalletUserId(e.target.value)}
            placeholder="User ID Discord"
            className="rounded-xl border border-slate-700 bg-[#040B18] px-3 py-2 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
          />
          <input
            type="text"
            value={walletTag}
            onChange={(e) => setWalletTag(e.target.value)}
            placeholder="Nama/Tag member"
            className="rounded-xl border border-slate-700 bg-[#040B18] px-3 py-2 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
          />
          <select
            value={walletAction}
            onChange={(e) => setWalletAction(e.target.value as 'deposit' | 'deduct' | 'refund')}
            className="rounded-xl border border-slate-700 bg-[#040B18] px-3 py-2 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
          >
            <option value="deposit">Tambah Deposit (+)</option>
            <option value="refund">Refund (+)</option>
            <option value="deduct">Potong Saldo (-)</option>
          </select>
          <input
            type="number"
            min={1}
            value={walletAmount}
            onChange={(e) => setWalletAmount(e.target.value)}
            placeholder="Nominal (Rp)"
            className="rounded-xl border border-slate-700 bg-[#040B18] px-3 py-2 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => void handleAdjustWallet()}
            disabled={savingWallet || !walletUserId.trim()}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-sky-600 px-3 py-2 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
          >
            {walletAction === 'deduct' ? <Minus className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
            {savingWallet ? 'Proses...' : 'Terapkan'}
          </button>
          <input
            type="text"
            value={walletNote}
            onChange={(e) => setWalletNote(e.target.value)}
            placeholder="Catatan transaksi (opsional)..."
            className="rounded-xl border border-slate-700 bg-[#040B18] px-3 py-2 text-xs text-slate-100 focus:border-sky-500 focus:outline-none sm:col-span-5"
          />
        </div>

        <div className="grid gap-5 lg:grid-cols-2">
          <div className="overflow-x-auto rounded-xl border border-slate-700/70">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#040B18] text-[11px] text-slate-400">
                <tr>
                  <th className="px-3 py-2">Member</th>
                  <th className="px-3 py-2">Saldo</th>
                  <th className="px-3 py-2 text-right">Reseller</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {(data?.wallets ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={3} className="px-3 py-5 text-center text-slate-500">
                      Belum ada data saldo deposit member.
                    </td>
                  </tr>
                ) : (
                  (data?.wallets ?? []).map((w) => (
                    <tr key={w.userId} className="bg-[#081529]/50">
                      <td className="px-3 py-2">
                        <div className="font-semibold text-slate-100">{w.tag}</div>
                        <div className="font-mono text-[10px] text-slate-500">{w.userId}</div>
                      </td>
                      <td className="px-3 py-2 font-semibold text-emerald-300">{formatRp(w.balance)}</td>
                      <td className="px-3 py-2 text-right">
                        <button
                          type="button"
                          onClick={() => void handleToggleReseller(w)}
                          className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                            w.isReseller
                              ? 'bg-sky-500/20 text-sky-300 hover:bg-sky-500/30'
                              : 'bg-slate-800 text-slate-400 hover:bg-slate-700'
                          }`}
                        >
                          {w.isReseller && <ShieldCheck className="h-3 w-3" />}
                          {w.isReseller ? 'Reseller' : 'Reguler'}
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="max-h-[260px] space-y-2 overflow-y-auto rounded-xl border border-slate-700/70 bg-[#040B18]/60 p-3">
            <div className="text-[11px] font-semibold text-slate-400">Riwayat Mutasi Terbaru</div>
            {(data?.ledger ?? []).length === 0 ? (
              <div className="py-5 text-center text-xs text-slate-500">Belum ada riwayat mutasi saldo.</div>
            ) : (
              (data?.ledger ?? []).map((entry) => (
                <div
                  key={entry.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#081529]/70 px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="truncate font-medium text-slate-200">
                      {entry.tag} · <span className="uppercase text-slate-400">{entry.type}</span>
                    </div>
                    <div className="truncate text-[10px] text-slate-500">
                      {entry.note} • {formatDateTime(entry.createdAt)}
                    </div>
                  </div>
                  <div className={`shrink-0 font-bold ${entry.amount >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>
                    {entry.amount >= 0 ? '+' : ''}
                    {formatRp(entry.amount)}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </section>

      {/* 6) Notif Restock & Flash Sale Role */}
      <section className="rounded-2xl border border-sky-500/20 bg-[#081529]/80 p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-500/15 text-sky-300">
              <BellRing className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-100">6. Notif Restock &amp; Flash Sale Otomatis</h3>
              <p className="text-xs text-slate-400">
                Panel ambil role notif mandiri &amp; pengumuman restock dengan ping aman khusus role. Slash: <code className="text-sky-300">/notif-panel</code> &amp; <code className="text-sky-300">/restock</code>
              </p>
            </div>
          </div>
          {data?.config.lastRestockAt && (
            <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
              Restock terakhir: {formatDateTime(data.config.lastRestockAt)}
            </span>
          )}
        </div>

        <div className="mb-4 grid gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-400">Channel Notifikasi</label>
            <select
              value={notifyChannelId}
              onChange={(e) => setNotifyChannelId(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-[#040B18] px-3 py-2 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
            >
              <option value="">-- Pilih #promo-voucher --</option>
              {textChannels.map((c) => (
                <option key={c.id} value={c.id}>
                  #{c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-400">Role @Notif-Restock</label>
            <select
              value={restockRoleId}
              onChange={(e) => setRestockRoleId(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-[#040B18] px-3 py-2 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
            >
              <option value="">-- Tanpa Ping Role --</option>
              {guildRoles.map((r) => (
                <option key={r.id} value={r.id}>
                  @{r.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-400">Role @Notif-Promo</label>
            <select
              value={promoRoleId}
              onChange={(e) => setPromoRoleId(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-[#040B18] px-3 py-2 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
            >
              <option value="">-- Tanpa Ping Role --</option>
              {guildRoles.map((r) => (
                <option key={r.id} value={r.id}>
                  @{r.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="mb-4">
          <button
            type="button"
            onClick={() => void handlePostNotifPanel()}
            disabled={postingNotifPanel || !status.connected}
            className="inline-flex items-center gap-1.5 rounded-xl border border-sky-500/40 bg-sky-500/10 px-4 py-2 text-xs font-semibold text-sky-200 hover:bg-sky-500/20 disabled:opacity-50"
          >
            <BellRing className="h-3.5 w-3.5" />
            {postingNotifPanel ? 'Mengirim Panel...' : 'Kirim Panel Ambil Role Notifikasi'}
          </button>
        </div>

        <div className="grid gap-3 rounded-xl border border-slate-700/70 bg-[#040B18]/60 p-3 sm:grid-cols-[1fr_1fr_auto]">
          <input
            type="text"
            value={restockProduct}
            onChange={(e) => setRestockProduct(e.target.value)}
            placeholder="Nama produk (mis: 1000 Robux Gamepass)"
            className="rounded-xl border border-slate-700 bg-[#040B18] px-3 py-2 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
          />
          <input
            type="text"
            value={restockNote}
            onChange={(e) => setRestockNote(e.target.value)}
            placeholder="Catatan singkat stok / harga promo..."
            className="rounded-xl border border-slate-700 bg-[#040B18] px-3 py-2 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => void handleSendRestock()}
            disabled={sendingRestock || !status.connected || !restockProduct.trim()}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
            {sendingRestock ? 'Mengirim...' : 'Kirim Restock'}
          </button>
        </div>
      </section>
    </div>
  );
}
