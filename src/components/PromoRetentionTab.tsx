import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Award,
  Check,
  Gift,
  Megaphone,
  Plus,
  Power,
  RotateCcw,
  Save,
  Tag,
  Trash2,
  Trophy,
  Users,
} from 'lucide-react';
import type {
  BotStatusSnapshot,
  CustomerProfile,
  PromoCode,
  PromoDiscountType,
  PromoRetentionConfig,
} from '../types';

interface RankedCustomer extends CustomerProfile {
  tier: 'Bronze' | 'Silver' | 'Gold' | 'Sultan';
}

interface PromoDashboardStats {
  activePromoCount: number;
  totalPromoCount: number;
  totalCustomers: number;
  repeatBuyers: number;
  totalPoints: number;
}

interface PromoDashboardResponse {
  guildId: string;
  promoConfig: PromoRetentionConfig;
  promoCodes: PromoCode[];
  customers: RankedCustomer[];
  stats: PromoDashboardStats;
}

interface PromoRetentionTabProps {
  status: BotStatusSnapshot;
  onRefresh: () => Promise<void>;
}

const FOLLOWUP_PLACEHOLDERS = [
  '{server}',
  '{produk}',
  '{kode}',
  '{poin}',
  '{total_poin}',
  '{tier}',
  '{bonus_promo}',
];

function formatRp(amount: number): string {
  return `Rp ${Math.round(amount || 0).toLocaleString('id-ID')}`;
}

function tierBadgeClass(tier: RankedCustomer['tier']): string {
  switch (tier) {
    case 'Sultan':
      return 'border-amber-400/40 bg-amber-500/15 text-amber-300';
    case 'Gold':
      return 'border-yellow-400/35 bg-yellow-500/10 text-yellow-200';
    case 'Silver':
      return 'border-slate-400/35 bg-slate-400/10 text-slate-200';
    default:
      return 'border-orange-500/30 bg-orange-500/10 text-orange-300';
  }
}

function tierLabel(tier: RankedCustomer['tier']): string {
  switch (tier) {
    case 'Sultan':
      return '👑 Sultan';
    case 'Gold':
      return '🥇 Gold';
    case 'Silver':
      return '🥈 Silver';
    default:
      return '🥉 Bronze';
  }
}

export function PromoRetentionTab({ status, onRefresh }: PromoRetentionTabProps) {
  const [guildId, setGuildId] = useState('');
  const [payload, setPayload] = useState<PromoDashboardResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Create promo code form
  const [newCode, setNewCode] = useState('');
  const [newType, setNewType] = useState<PromoDiscountType>('percent');
  const [newValue, setNewValue] = useState('10');
  const [newMinOrder, setNewMinOrder] = useState('0');
  const [newMaxUses, setNewMaxUses] = useState('0');
  const [newDaysValid, setNewDaysValid] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [creating, setCreating] = useState(false);
  const [busyCode, setBusyCode] = useState<string | null>(null);

  // Retention settings state
  const [loyaltyEnabled, setLoyaltyEnabled] = useState(true);
  const [pointsPerRupiah, setPointsPerRupiah] = useState('10000');
  const [silverThreshold, setSilverThreshold] = useState('100000');
  const [goldThreshold, setGoldThreshold] = useState('500000');
  const [sultanThreshold, setSultanThreshold] = useState('1500000');
  const [rewardRoleId, setRewardRoleId] = useState('');
  const [rewardMinSpent, setRewardMinSpent] = useState('500000');
  const [promoChannelId, setPromoChannelId] = useState('');
  const [followUpEnabled, setFollowUpEnabled] = useState(true);
  const [followUpMessage, setFollowUpMessage] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);
  const [confirmResetCustomers, setConfirmResetCustomers] = useState(false);
  const [busyCustomer, setBusyCustomer] = useState<string | null>(null);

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

  const roles = useMemo(() => {
    if (!selectedGuild) return [];
    return [...(selectedGuild.roles ?? [])].sort((a, b) => (b.position ?? 0) - (a.position ?? 0));
  }, [selectedGuild]);

  const loadData = useCallback(async (targetGuildId: string) => {
    if (!targetGuildId) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/bot/promo?guildId=${encodeURIComponent(targetGuildId)}`);
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || 'Gagal memuat data Promo & Retensi.');
      }
      const data = (await res.json()) as PromoDashboardResponse;
      setPayload(data);
      const cfg = data.promoConfig;
      setLoyaltyEnabled(cfg.loyaltyEnabled !== false);
      setPointsPerRupiah(String(cfg.pointsPerRupiah || 10000));
      setSilverThreshold(String(cfg.silverThreshold ?? 100000));
      setGoldThreshold(String(cfg.goldThreshold ?? 500000));
      setSultanThreshold(String(cfg.sultanThreshold ?? 1500000));
      setRewardRoleId(cfg.rewardRoleId ?? '');
      setRewardMinSpent(String(cfg.rewardMinSpent ?? 500000));
      setPromoChannelId(cfg.promoChannelId ?? '');
      setFollowUpEnabled(cfg.followUpEnabled !== false);
      setFollowUpMessage(cfg.followUpMessage ?? '');
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal memuat data Promo & Retensi.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (selectedGuild?.id) {
      if (!guildId) setGuildId(selectedGuild.id);
      void loadData(selectedGuild.id);
    }
  }, [selectedGuild?.id, guildId, loadData]);

  async function handleCreatePromo(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedGuild) return;
    setCreating(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/bot/promo/codes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          guildId: selectedGuild.id,
          code: newCode,
          discountType: newType,
          discountValue: Number(newValue),
          minOrder: Number(newMinOrder) || 0,
          maxUses: Number(newMaxUses) || 0,
          daysValid: newDaysValid ? Number(newDaysValid) : undefined,
          description: newDescription,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string; promo?: PromoCode };
      if (!res.ok) throw new Error(json.error || 'Gagal membuat kode promo.');
      setNewCode('');
      setNewDescription('');
      setNewDaysValid('');
      setFeedback({
        type: 'ok',
        text: `Kode promo ${json.promo?.code ?? ''} berhasil dibuat.`,
      });
      await loadData(selectedGuild.id);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal membuat kode promo.',
      });
    } finally {
      setCreating(false);
    }
  }

  async function handleTogglePromo(promo: PromoCode) {
    if (!selectedGuild) return;
    setBusyCode(promo.code);
    setFeedback(null);
    try {
      const res = await fetch(`/api/bot/promo/codes/${encodeURIComponent(promo.code)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ guildId: selectedGuild.id, active: !promo.active }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(json.error || 'Gagal mengubah status kode promo.');
      setFeedback({
        type: 'ok',
        text: `Kode promo ${promo.code} ${!promo.active ? 'diaktifkan' : 'dinonaktifkan'}.`,
      });
      await loadData(selectedGuild.id);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal mengubah status kode promo.',
      });
    } finally {
      setBusyCode(null);
    }
  }

  async function handleDeletePromo(code: string) {
    if (!selectedGuild) return;
    setBusyCode(code);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/bot/promo/codes/${encodeURIComponent(code)}?guildId=${encodeURIComponent(selectedGuild.id)}`,
        { method: 'DELETE' }
      );
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(json.error || 'Gagal menghapus kode promo.');
      setFeedback({ type: 'ok', text: `Kode promo ${code} telah dihapus.` });
      await loadData(selectedGuild.id);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menghapus kode promo.',
      });
    } finally {
      setBusyCode(null);
    }
  }

  async function handleAnnouncePromo(code: string) {
    if (!selectedGuild) return;
    setBusyCode(code);
    setFeedback(null);
    try {
      const res = await fetch(`/api/bot/promo/codes/${encodeURIComponent(code)}/announce`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          guildId: selectedGuild.id,
          channelId: promoChannelId || undefined,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(json.error || 'Gagal mengirim pengumuman promo.');
      setFeedback({
        type: 'ok',
        text: `Kartu promo ${code} berhasil dikirim ke channel pengumuman!`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal mengirim pengumuman promo.',
      });
    } finally {
      setBusyCode(null);
    }
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedGuild) return;
    setSavingSettings(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/bot/promo/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          guildId: selectedGuild.id,
          loyaltyEnabled,
          pointsPerRupiah: Number(pointsPerRupiah) || 10000,
          silverThreshold: Number(silverThreshold) || 0,
          goldThreshold: Number(goldThreshold) || 0,
          sultanThreshold: Number(sultanThreshold) || 0,
          rewardRoleId,
          rewardMinSpent: Number(rewardMinSpent) || 0,
          promoChannelId,
          followUpEnabled,
          followUpMessage,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(json.error || 'Gagal menyimpan pengaturan retensi.');
      setFeedback({ type: 'ok', text: 'Pengaturan Promo & Retensi berhasil disimpan.' });
      await loadData(selectedGuild.id);
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menyimpan pengaturan retensi.',
      });
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleDeleteCustomer(userId: string) {
    if (!selectedGuild) return;
    setBusyCustomer(userId);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/bot/promo/customer/${encodeURIComponent(userId)}?guildId=${encodeURIComponent(selectedGuild.id)}`,
        { method: 'DELETE' }
      );
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(json.error || 'Gagal menghapus profil pelanggan.');
      setFeedback({ type: 'ok', text: 'Profil pelanggan berhasil dihapus.' });
      await loadData(selectedGuild.id);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menghapus profil pelanggan.',
      });
    } finally {
      setBusyCustomer(null);
    }
  }

  async function handleResetAllCustomers() {
    if (!selectedGuild) return;
    setBusyCustomer('ALL');
    setFeedback(null);
    try {
      const res = await fetch('/api/bot/store-suite/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          guildId: selectedGuild.id,
          scopes: { customers: true },
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(json.error || 'Gagal mereset data pelanggan.');
      setConfirmResetCustomers(false);
      setFeedback({ type: 'ok', text: 'Semua data poin & pelanggan setia berhasil direset.' });
      await loadData(selectedGuild.id);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal mereset data pelanggan.',
      });
    } finally {
      setBusyCustomer(null);
    }
  }

  if (!selectedGuild) {
    return (
      <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-6 text-sm text-slate-400">
        Bot belum terhubung ke server Discord mana pun.
      </div>
    );
  }

  const stats = payload?.stats ?? {
    activePromoCount: 0,
    totalPromoCount: 0,
    totalCustomers: 0,
    repeatBuyers: 0,
    totalPoints: 0,
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 rounded-xl border border-slate-800 bg-slate-900/60 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold text-slate-100">
            <Gift className="h-4 w-4 text-pink-400" />
            Promo &amp; Retensi Pembeli
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Terisolasi aman dari alur tiket &amp; ACC pembayaran: kode promo, poin loyalitas otomatis, role VIP, dan DM follow-up terima kasih.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <label htmlFor="promo-guild" className="text-xs text-slate-400">
            Server:
          </label>
          <select
            id="promo-guild"
            value={selectedGuild.id}
            onChange={(e) => setGuildId(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
          >
            {status.guilds.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {feedback && (
        <div
          className={`flex items-center gap-2 rounded-lg border px-4 py-2.5 text-xs font-medium ${
            feedback.type === 'ok'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
              : 'border-rose-500/30 bg-rose-500/10 text-rose-300'
          }`}
        >
          {feedback.type === 'ok' && <Check className="h-3.5 w-3.5 shrink-0" />}
          <span>{feedback.text}</span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Promo Aktif</span>
            <Tag className="h-4 w-4 text-pink-400" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-100">
            {stats.activePromoCount}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            Total {stats.totalPromoCount} kode tersimpan
          </p>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Total Pelanggan</span>
            <Users className="h-4 w-4 text-indigo-400" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-100">
            {stats.totalCustomers}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">Tercatat otomatis saat ACC</p>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Pembeli Berulang</span>
            <Award className="h-4 w-4 text-emerald-400" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-100">
            {stats.repeatBuyers}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">Minimal 2 transaksi selesai</p>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Total Poin Beredar</span>
            <Trophy className="h-4 w-4 text-amber-400" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-100">
            {stats.totalPoints.toLocaleString('id-ID')}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            {formatRp(Number(pointsPerRupiah) || 10000)} = 1 poin
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 lg:col-span-5">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Plus className="h-4 w-4 text-pink-400" />
            Buat Kode Promo Baru
          </h3>
          <p className="mt-1 text-xs text-slate-400">
            Pembeli pakai via <code className="font-mono text-indigo-300">/promo pakai KODE</code> di tiket (maks 1 kode per invoice).
          </p>
          <form onSubmit={handleCreatePromo} className="mt-4 space-y-3">
            <div>
              <label className="mb-1 block text-xs text-slate-300">Kode Promo</label>
              <input
                type="text"
                required
                value={newCode}
                onChange={(e) => setNewCode(e.target.value.toUpperCase())}
                placeholder="HEMAT10"
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs text-slate-300">Jenis Potongan</label>
                <select
                  value={newType}
                  onChange={(e) => setNewType(e.target.value as PromoDiscountType)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                >
                  <option value="percent">Persen (%)</option>
                  <option value="fixed">Nominal (Rp)</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-300">
                  Nilai {newType === 'percent' ? '(1–95%)' : '(Rp)'}
                </label>
                <input
                  type="number"
                  required
                  min={1}
                  max={newType === 'percent' ? 95 : undefined}
                  value={newValue}
                  onChange={(e) => setNewValue(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="mb-1 block text-xs text-slate-300">Min Belanja (Rp)</label>
                <input
                  type="number"
                  min={0}
                  value={newMinOrder}
                  onChange={(e) => setNewMinOrder(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-300">Kuota (0=∞)</label>
                <input
                  type="number"
                  min={0}
                  value={newMaxUses}
                  onChange={(e) => setNewMaxUses(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-300">Aktif (Hari)</label>
                <input
                  type="number"
                  min={1}
                  max={365}
                  placeholder="Bebas"
                  value={newDaysValid}
                  onChange={(e) => setNewDaysValid(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-300">Catatan / Deskripsi (Opsional)</label>
              <input
                type="text"
                maxLength={300}
                value={newDescription}
                onChange={(e) => setNewDescription(e.target.value)}
                placeholder="Promo spesial akhir pekan untuk semua produk"
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={creating}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-500 disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" />
              {creating ? 'Menyimpan...' : 'Buat Kode Promo'}
            </button>
          </form>
        </section>

        <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 lg:col-span-7">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
              <Tag className="h-4 w-4 text-pink-400" />
              Daftar Kode Promo
            </h3>
            <span className="text-[11px] text-slate-500">
              {loading ? 'Memuat...' : `${payload?.promoCodes.length ?? 0}/50 kode`}
            </span>
          </div>
          <div className="mt-4 space-y-2.5">
            {(!payload || payload.promoCodes.length === 0) ? (
              <p className="rounded-lg border border-dashed border-slate-700 p-6 text-center text-xs text-slate-500">
                Belum ada kode promo. Buat kode pertama Anda di sebelah kiri.
              </p>
            ) : (
              payload.promoCodes.map((p) => {
                const expired = p.expiresAt !== null && p.expiresAt <= Date.now();
                const soldOut = p.maxUses > 0 && p.usedCount >= p.maxUses;
                const isUsable = p.active && !expired && !soldOut;
                return (
                  <div
                    key={p.code}
                    className="flex flex-col gap-3 rounded-lg border border-slate-800 bg-slate-950/70 p-3.5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <code className="font-mono text-sm font-bold text-slate-100">{p.code}</code>
                        <span
                          className={`rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${
                            isUsable
                              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                              : 'border-slate-700 bg-slate-800 text-slate-400'
                          }`}
                        >
                          {expired ? 'Kedaluwarsa' : soldOut ? 'Kuota Habis' : p.active ? 'Aktif' : 'Nonaktif'}
                        </span>
                        <span className="font-mono text-xs font-semibold text-pink-300">
                          {p.discountType === 'percent' ? `-${p.discountValue}%` : `-${formatRp(p.discountValue)}`}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-slate-400">
                        Min: {p.minOrder > 0 ? formatRp(p.minOrder) : 'Tanpa min'} · Pakai:{' '}
                        <span className="font-mono">
                          {p.usedCount}/{p.maxUses > 0 ? p.maxUses : '∞'}
                        </span>
                        {p.expiresAt
                          ? ` · s/d ${new Date(p.expiresAt).toLocaleDateString('id-ID')}`
                          : ' · Tanpa batas waktu'}
                      </p>
                      {p.description && (
                        <p className="mt-0.5 truncate text-[11px] text-slate-500">{p.description}</p>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        disabled={busyCode === p.code}
                        onClick={() => void handleAnnouncePromo(p.code)}
                        title="Kirim kartu promo ke channel pengumuman"
                        className="inline-flex items-center gap-1 rounded-md border border-pink-500/30 bg-pink-500/10 px-2.5 py-1.5 text-[11px] font-medium text-pink-200 hover:bg-pink-500/20 disabled:opacity-50"
                      >
                        <Megaphone className="h-3 w-3" />
                        Kirim
                      </button>
                      <button
                        type="button"
                        disabled={busyCode === p.code}
                        onClick={() => void handleTogglePromo(p)}
                        title={p.active ? 'Nonaktifkan kode' : 'Aktifkan kode'}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2 py-1.5 text-[11px] text-slate-200 hover:bg-slate-700 disabled:opacity-50"
                      >
                        <Power className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        disabled={busyCode === p.code}
                        onClick={() => void handleDeletePromo(p.code)}
                        title="Hapus kode promo"
                        className="inline-flex items-center rounded-md border border-rose-500/30 bg-rose-500/10 px-2 py-1.5 text-[11px] text-rose-300 hover:bg-rose-500/20 disabled:opacity-50"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 lg:col-span-6">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Award className="h-4 w-4 text-amber-400" />
            Pengaturan Poin Loyalitas, VIP &amp; Follow-Up DM
          </h3>
          <form onSubmit={handleSaveSettings} className="mt-4 space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-slate-300">Channel Pengumuman Promo</label>
                <select
                  value={promoChannelId}
                  onChange={(e) => setPromoChannelId(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                >
                  <option value="">— Pilih Channel —</option>
                  {textChannels.map((ch) => (
                    <option key={ch.id} value={ch.id}>
                      #{ch.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-300">Rupiah per 1 Poin</label>
                <input
                  type="number"
                  min={100}
                  value={pointsPerRupiah}
                  onChange={(e) => setPointsPerRupiah(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="mb-1 block text-xs text-slate-300">🥈 Silver (Rp)</label>
                <input
                  type="number"
                  min={0}
                  value={silverThreshold}
                  onChange={(e) => setSilverThreshold(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-300">🥇 Gold (Rp)</label>
                <input
                  type="number"
                  min={0}
                  value={goldThreshold}
                  onChange={(e) => setGoldThreshold(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-300">👑 Sultan (Rp)</label>
                <input
                  type="number"
                  min={0}
                  value={sultanThreshold}
                  onChange={(e) => setSultanThreshold(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-slate-300">Auto-Role VIP Reward</label>
                <select
                  value={rewardRoleId}
                  onChange={(e) => setRewardRoleId(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                >
                  <option value="">— Nonaktif —</option>
                  {roles.map((r) => (
                    <option key={r.id} value={r.id}>
                      @{r.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-300">Min Total Belanja VIP (Rp)</label>
                <input
                  type="number"
                  min={0}
                  value={rewardMinSpent}
                  onChange={(e) => setRewardMinSpent(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-5 text-xs text-slate-300">
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={loyaltyEnabled}
                  onChange={(e) => setLoyaltyEnabled(e.target.checked)}
                  className="rounded border-slate-600 bg-slate-950 text-indigo-500"
                />
                Aktifkan poin loyalitas otomatis saat ACC
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={followUpEnabled}
                  onChange={(e) => setFollowUpEnabled(e.target.checked)}
                  className="rounded border-slate-600 bg-slate-950 text-indigo-500"
                />
                Kirim DM terima kasih &amp; promo berikutnya
              </label>
            </div>

            <div>
              <label className="mb-1 block text-xs text-slate-300">Template DM Follow-Up</label>
              <textarea
                rows={4}
                maxLength={1200}
                value={followUpMessage}
                onChange={(e) => setFollowUpMessage(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {FOLLOWUP_PLACEHOLDERS.map((token) => (
                  <button
                    key={token}
                    type="button"
                    onClick={() => setFollowUpMessage((prev) => `${prev}${prev.endsWith(' ') || !prev ? '' : ' '}${token}`)}
                    className="rounded border border-slate-700 bg-slate-800/80 px-1.5 py-0.5 font-mono text-[10px] text-indigo-300 hover:bg-slate-700"
                  >
                    {token}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="submit"
              disabled={savingSettings}
              className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-500 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              {savingSettings ? 'Menyimpan...' : 'Simpan Pengaturan Retensi'}
            </button>
          </form>
        </section>

        <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 lg:col-span-6">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                <Trophy className="h-4 w-4 text-amber-400" />
                Leaderboard Pelanggan Setia
              </h3>
              <p className="mt-1 text-xs text-slate-400">
                Dicek dari Discord dengan perintah <code className="font-mono text-indigo-300">/poin cek</code> atau{' '}
                <code className="font-mono text-indigo-300">/poin top</code>.
              </p>
            </div>
            {(payload?.customers.length ?? 0) > 0 && (
              confirmResetCustomers ? (
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    disabled={busyCustomer === 'ALL'}
                    onClick={() => void handleResetAllCustomers()}
                    className="rounded bg-rose-600 px-2 py-1 text-[10px] font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
                  >
                    {busyCustomer === 'ALL' ? '...' : 'Ya, Reset'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmResetCustomers(false)}
                    className="rounded bg-slate-700 px-2 py-1 text-[10px] text-slate-200 hover:bg-slate-600"
                  >
                    Batal
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmResetCustomers(true)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-md border border-rose-500/30 bg-rose-500/10 px-2 py-1 text-[11px] font-medium text-rose-300 hover:bg-rose-500/20"
                >
                  <RotateCcw className="h-3 w-3" />
                  Reset
                </button>
              )
            )}
          </div>
          <div className="mt-4 space-y-2">
            {(!payload || payload.customers.length === 0) ? (
              <p className="rounded-lg border border-dashed border-slate-700 p-6 text-center text-xs text-slate-500">
                Belum ada riwayat pelanggan selesai. Data terisi otomatis setiap kali pembayaran di-ACC.
              </p>
            ) : (
              payload.customers.slice(0, 15).map((c, idx) => (
                <div
                  key={c.userId}
                  className="flex items-center justify-between gap-3 rounded-lg border border-slate-800 bg-slate-950/70 px-3.5 py-2.5"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-slate-500">
                        #{idx + 1}
                      </span>
                      <span className="truncate text-xs font-semibold text-slate-100">
                        {c.tag}
                      </span>
                      <span
                        className={`rounded-md border px-1.5 py-0.5 text-[10px] font-medium ${tierBadgeClass(c.tier)}`}
                      >
                        {tierLabel(c.tier)}
                      </span>
                      {c.vipGranted && (
                        <span className="text-[10px] font-semibold text-emerald-400">VIP</span>
                      )}
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {c.paidCount}x transaksi · Terakhir: {c.lastProduct || '-'}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2.5">
                    <div className="text-right font-mono">
                      <p className="text-xs font-bold text-amber-300">
                        {c.points.toLocaleString('id-ID')} pts
                      </p>
                      <p className="text-[11px] text-slate-400">{formatRp(c.totalSpent)}</p>
                    </div>
                    <button
                      type="button"
                      disabled={busyCustomer === c.userId}
                      onClick={() => void handleDeleteCustomer(c.userId)}
                      title="Hapus profil pelanggan ini"
                      className="rounded border border-rose-500/25 bg-rose-500/10 p-1.5 text-rose-300 hover:bg-rose-500/20 disabled:opacity-50"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
