import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Ban,
  CheckCircle2,
  Clock,
  Gift,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Ticket,
  Trash2,
  Trophy,
  Users,
} from 'lucide-react';
import type {
  BotStatusSnapshot,
  GiveawayBonusRole,
  GiveawayPrizeMode,
  GiveawayRecord,
} from '../types';

interface GiveawayTabProps {
  status: BotStatusSnapshot;
  onRefresh: () => Promise<void> | void;
}

interface GiveawayApiPayload {
  guildId: string;
  giveaways: GiveawayRecord[];
  stats: {
    activeCount: number;
    endedCount: number;
    totalCount: number;
    totalParticipants: number;
    totalTickets: number;
  };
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

function formatRupiah(amount: number): string {
  return `Rp ${Math.max(0, Math.round(amount)).toLocaleString('id-ID')}`;
}

export function GiveawayTab({ status, onRefresh }: GiveawayTabProps) {
  const defaultGuildId = useMemo(() => {
    const linux = status.guilds.find((g) => g.name.toLowerCase().includes('linux'));
    return linux?.id ?? status.guilds[0]?.id ?? status.primaryGuildId;
  }, [status.guilds, status.primaryGuildId]);

  const [guildId, setGuildId] = useState(defaultGuildId);
  const [data, setData] = useState<GiveawayApiPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Create form
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [channelId, setChannelId] = useState('');
  const [prizeMode, setPrizeMode] = useState<GiveawayPrizeMode>('robux_voucher');
  const [voucherDiscount, setVoucherDiscount] = useState('5000');
  const [voucherMinOrder, setVoucherMinOrder] = useState('0');
  const [prizeRoleId, setPrizeRoleId] = useState('');
  const [durationMinutes, setDurationMinutes] = useState('60');
  const [winnerCount, setWinnerCount] = useState('1');
  const [claimMinutes, setClaimMinutes] = useState('30');
  const [bannerUrl, setBannerUrl] = useState('');
  const [requiredRoleId, setRequiredRoleId] = useState('');
  const [minLevel, setMinLevel] = useState('0');
  const [minInvites, setMinInvites] = useState('0');
  const [minPaidOrders, setMinPaidOrders] = useState('0');
  const [buyerBonusTickets, setBuyerBonusTickets] = useState('2');
  const [invitesPerBonusTicket, setInvitesPerBonusTicket] = useState('3');
  const [levelRoleMultiplierEnabled, setLevelRoleMultiplierEnabled] = useState(true);
  const [bonusRoles, setBonusRoles] = useState<GiveawayBonusRole[]>([]);
  const [newBonusRoleId, setNewBonusRoleId] = useState('');
  const [newBonusTickets, setNewBonusTickets] = useState('2');

  const selectedGuild = status.guilds.find((g) => g.id === guildId);
  const textChannels = (selectedGuild?.channels ?? []).filter((c) => c.type === 'text');
  const roles = (selectedGuild?.roles ?? [])
    .filter((r) => r.name !== '@everyone' && !r.managed)
    .slice()
    .sort((a, b) => (b.position ?? 0) - (a.position ?? 0));

  useEffect(() => {
    if (!textChannels.some((c) => c.id === channelId)) {
      setChannelId(textChannels[0]?.id ?? '');
    }
  }, [channelId, textChannels]);

  const fetchGiveaways = useCallback(async () => {
    if (!guildId) return;
    try {
      const res = await fetch(`/api/bot/giveaways?guildId=${encodeURIComponent(guildId)}`);
      if (!res.ok) throw new Error('Gagal memuat daftar giveaway.');
      const payload = (await res.json()) as GiveawayApiPayload;
      setData(payload);
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Gagal memuat daftar giveaway.',
      });
    } finally {
      setLoading(false);
    }
  }, [guildId]);

  useEffect(() => {
    setLoading(true);
    void fetchGiveaways();
  }, [fetchGiveaways]);

  function addBonusRole() {
    if (!newBonusRoleId) return;
    const role = roles.find((r) => r.id === newBonusRoleId);
    if (!role) return;
    if (bonusRoles.some((b) => b.roleId === role.id)) return;
    setBonusRoles((prev) => [
      ...prev,
      {
        roleId: role.id,
        roleName: role.name,
        bonusTickets: Math.max(1, Math.min(20, Math.floor(Number(newBonusTickets) || 1))),
      },
    ]);
    setNewBonusRoleId('');
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || !channelId) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/bot/giveaways', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          guildId,
          channelId,
          title: title.trim(),
          description: description.trim(),
          bannerUrl: bannerUrl.trim(),
          durationMinutes: Number(durationMinutes) || 60,
          winnerCount: Number(winnerCount) || 1,
          prizeMode,
          voucherDiscount: prizeMode === 'robux_voucher' ? Number(voucherDiscount) || 5000 : undefined,
          voucherMinOrder: prizeMode === 'robux_voucher' ? Number(voucherMinOrder) || 0 : undefined,
          prizeRoleId: prizeMode === 'role' ? prizeRoleId : undefined,
          requiredRoleId: requiredRoleId || undefined,
          minLevel: Number(minLevel) || 0,
          minInvites: Number(minInvites) || 0,
          minPaidOrders: Number(minPaidOrders) || 0,
          buyerBonusTickets: Number(buyerBonusTickets) || 0,
          invitesPerBonusTicket: Number(invitesPerBonusTicket) || 0,
          levelRoleMultiplierEnabled,
          bonusRoles,
          claimMinutes: Number(claimMinutes) || 0,
        }),
      });
      const json = (await res.json()) as { ok?: boolean; giveaway?: GiveawayRecord; error?: string };
      if (!res.ok) throw new Error(json.error ?? 'Gagal membuat giveaway.');
      setTitle('');
      setDescription('');
      setBannerUrl('');
      setBonusRoles([]);
      setFeedback({
        kind: 'ok',
        text: `Giveaway "${json.giveaway?.title ?? title}" (#${json.giveaway?.id ?? ''}) berhasil dikirim ke Discord!`,
      });
      await fetchGiveaways();
      await onRefresh();
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Gagal membuat giveaway.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleAction(id: string, action: 'end' | 'reroll' | 'cancel') {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/bot/giveaways/${encodeURIComponent(id)}/${action}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ guildId }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string; fairSeedHash?: string };
      if (!res.ok) throw new Error(json.error ?? 'Aksi gagal dijalankan.');
      const msg =
        action === 'end'
          ? `Giveaway diundi! Bukti SHA-256: ${json.fairSeedHash ?? '-'}`
          : action === 'reroll'
            ? `Pemenang baru di-reroll! Bukti SHA-256: ${json.fairSeedHash ?? '-'}`
            : 'Giveaway dibatalkan & kartu Discord diperbarui.';
      setFeedback({ kind: 'ok', text: msg });
      await fetchGiveaways();
      await onRefresh();
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Aksi gagal.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(id: string) {
    setBusy(true);
    setConfirmDeleteId(null);
    try {
      const res = await fetch(
        `/api/bot/giveaways/${encodeURIComponent(id)}?guildId=${encodeURIComponent(guildId)}`,
        { method: 'DELETE' }
      );
      if (!res.ok) throw new Error('Gagal menghapus giveaway.');
      setFeedback({ kind: 'ok', text: 'Giveaway dihapus dari riwayat dashboard.' });
      await fetchGiveaways();
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Gagal menghapus giveaway.' });
    } finally {
      setBusy(false);
    }
  }

  const giveaways = data?.giveaways ?? [];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 rounded-xl border border-slate-800 bg-slate-900/60 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-100">
            <Gift className="h-5 w-5 text-pink-400" />
            Giveaway Weighted &amp; Fair Draw
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            Peluang menang adil berbasis aktivitas: bonus tiket dari Role Level, Pembeli Setia &amp; Invite. Dilengkapi hash bukti SHA-256, cek peluang real-time, auto-DM voucher diskon Robux, dan auto-role pemenang.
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

      {/* Metrics */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Clock className="h-4 w-4 text-pink-400" /> Sedang Berjalan
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-100">
            {data?.stats.activeCount ?? 0}
          </p>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <CheckCircle2 className="h-4 w-4 text-emerald-400" /> Selesai Diundi
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-100">
            {data?.stats.endedCount ?? 0}
          </p>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Users className="h-4 w-4 text-sky-400" /> Total Peserta
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-100">
            {data?.stats.totalParticipants ?? 0}
          </p>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Ticket className="h-4 w-4 text-amber-400" /> Total Tiket Beredar
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-100">
            {data?.stats.totalTickets ?? 0}
          </p>
        </div>
      </div>

      {/* Create Form */}
      <form onSubmit={handleCreate} className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="flex items-center justify-between">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Sparkles className="h-4 w-4 text-pink-400" /> Buat Giveaway Baru &amp; Kirim ke Discord
          </h3>
          <span className="text-[11px] text-slate-400">Atau pakai perintah /giveaway buat</span>
        </div>

        <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
          <label className="space-y-1 text-slate-400 lg:col-span-2">
            <span>Judul / Hadiah Giveaway *</span>
            <input
              required
              placeholder="Contoh: 400 Robux Spesial Member Aktif"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
            />
          </label>
          <label className="space-y-1 text-slate-400">
            <span>Channel Tujuan *</span>
            <select
              required
              value={channelId}
              onChange={(e) => setChannelId(e.target.value)}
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
            <span>Mode Pengiriman Hadiah</span>
            <select
              value={prizeMode}
              onChange={(e) => setPrizeMode(e.target.value as GiveawayPrizeMode)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
            >
              <option value="robux_voucher">Auto-DM Voucher Diskon Robux</option>
              <option value="role">Auto-Grant Role Pemenang</option>
              <option value="custom">Custom (Klaim lewat Tiket)</option>
            </select>
          </label>

          {prizeMode === 'robux_voucher' && (
            <>
              <label className="space-y-1 text-slate-400">
                <span>Nominal Diskon Voucher (Rp)</span>
                <input
                  type="number"
                  min={100}
                  value={voucherDiscount}
                  onChange={(e) => setVoucherDiscount(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                />
              </label>
              <label className="space-y-1 text-slate-400">
                <span>Min. Belanja Voucher (Rp)</span>
                <input
                  type="number"
                  min={0}
                  value={voucherMinOrder}
                  onChange={(e) => setVoucherMinOrder(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                />
              </label>
            </>
          )}

          {prizeMode === 'role' && (
            <label className="space-y-1 text-slate-400 sm:col-span-2">
              <span>Role Hadiah (diberikan otomatis) *</span>
              <select
                required
                value={prizeRoleId}
                onChange={(e) => setPrizeRoleId(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
              >
                <option value="">Pilih role...</option>
                {roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    @{r.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          <label className="space-y-1 text-slate-400">
            <span>Durasi (menit)</span>
            <input
              type="number"
              min={1}
              max={43200}
              value={durationMinutes}
              onChange={(e) => setDurationMinutes(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
            />
          </label>
          <label className="space-y-1 text-slate-400">
            <span>Jumlah Pemenang</span>
            <input
              type="number"
              min={1}
              max={20}
              value={winnerCount}
              onChange={(e) => setWinnerCount(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
            />
          </label>
          <label className="space-y-1 text-slate-400">
            <span>Batas Klaim (menit)</span>
            <input
              type="number"
              min={0}
              max={2880}
              value={claimMinutes}
              onChange={(e) => setClaimMinutes(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
            />
          </label>
          <label className="space-y-1 text-slate-400">
            <span>URL Banner Gambar (opsional)</span>
            <input
              type="url"
              placeholder="https://..."
              value={bannerUrl}
              onChange={(e) => setBannerUrl(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
            />
          </label>

          <label className="space-y-1 text-slate-400 sm:col-span-2 lg:col-span-4">
            <span>Deskripsi Tambahan (opsional)</span>
            <input
              placeholder="Aturan singkat atau catatan promo giveaway..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
            />
          </label>
        </div>

        {/* Requirements & Weighted Bonus */}
        <div className="grid grid-cols-2 gap-3 border-t border-slate-800 pt-4 text-xs sm:grid-cols-3 lg:grid-cols-6">
          <label className="space-y-1 text-slate-400">
            <span>Wajib Role (opsional)</span>
            <select
              value={requiredRoleId}
              onChange={(e) => setRequiredRoleId(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-slate-100"
            >
              <option value="">Semua member</option>
              {roles.map((r) => (
                <option key={r.id} value={r.id}>
                  @{r.name}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-slate-400">
            <span>Min. Level</span>
            <input
              type="number"
              min={0}
              value={minLevel}
              onChange={(e) => setMinLevel(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
            />
          </label>
          <label className="space-y-1 text-slate-400">
            <span>Min. Invite</span>
            <input
              type="number"
              min={0}
              value={minInvites}
              onChange={(e) => setMinInvites(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
            />
          </label>
          <label className="space-y-1 text-slate-400">
            <span>Min. Order ACC</span>
            <input
              type="number"
              min={0}
              value={minPaidOrders}
              onChange={(e) => setMinPaidOrders(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
            />
          </label>
          <label className="space-y-1 text-slate-400">
            <span>Bonus Pembeli (+tiket)</span>
            <input
              type="number"
              min={0}
              max={20}
              value={buyerBonusTickets}
              onChange={(e) => setBuyerBonusTickets(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
            />
          </label>
          <label className="space-y-1 text-slate-400">
            <span>Invite / +1 Tiket (0=off)</span>
            <input
              type="number"
              min={0}
              max={25}
              value={invitesPerBonusTicket}
              onChange={(e) => setInvitesPerBonusTicket(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
            />
          </label>
        </div>

        <div className="flex flex-col gap-3 border-t border-slate-800 pt-4 text-xs sm:flex-row sm:items-center sm:justify-between">
          <label className="flex items-center gap-2 text-slate-300">
            <input
              type="checkbox"
              checked={levelRoleMultiplierEnabled}
              onChange={(e) => setLevelRoleMultiplierEnabled(e.target.checked)}
            />
            <span>Aktifkan bonus tiket otomatis dari Role Level (Lv 5–50: +1 s/d +5 tiket)</span>
          </label>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={newBonusRoleId}
              onChange={(e) => setNewBonusRoleId(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
            >
              <option value="">+ Bonus role khusus...</option>
              {roles.map((r) => (
                <option key={r.id} value={r.id}>
                  @{r.name}
                </option>
              ))}
            </select>
            <input
              type="number"
              min={1}
              max={20}
              value={newBonusTickets}
              onChange={(e) => setNewBonusTickets(e.target.value)}
              className="w-16 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-slate-100"
              title="Bonus tiket"
            />
            <button
              type="button"
              onClick={addBonusRole}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1.5 text-slate-200 hover:bg-slate-800"
            >
              <Plus className="h-3.5 w-3.5" /> Role
            </button>
          </div>
        </div>

        {bonusRoles.length > 0 && (
          <div className="flex flex-wrap gap-2 text-[11px]">
            {bonusRoles.map((br) => (
              <span
                key={br.roleId}
                className="inline-flex items-center gap-1.5 rounded border border-indigo-500/30 bg-indigo-500/10 px-2 py-1 text-indigo-200"
              >
                @{br.roleName} (+{br.bonusTickets} tiket)
                <button
                  type="button"
                  onClick={() => setBonusRoles((prev) => prev.filter((x) => x.roleId !== br.roleId))}
                  className="text-rose-300 hover:text-rose-200"
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        )}

        <button
          type="submit"
          disabled={busy || !title.trim() || !channelId}
          className="inline-flex items-center gap-2 rounded-lg bg-pink-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-pink-500 disabled:opacity-50"
        >
          <Gift className="h-4 w-4" />
          {busy ? 'Mengirim...' : 'Luncurkan Giveaway ke Discord'}
        </button>
      </form>

      {/* Active & Past List */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Trophy className="h-4 w-4 text-amber-400" /> Daftar Giveaway ({giveaways.length})
          </h3>
          <button
            type="button"
            onClick={() => void fetchGiveaways()}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
          >
            <RefreshCw className="h-3 w-3" /> Muat Ulang
          </button>
        </div>

        {loading ? (
          <p className="text-xs text-slate-400">Memuat daftar giveaway...</p>
        ) : giveaways.length === 0 ? (
          <p className="text-xs text-slate-400">Belum ada giveaway di server ini. Buat giveaway pertamamu di formulir atas!</p>
        ) : (
          <div className="space-y-3">
            {giveaways.map((gw) => {
              const totalTickets = gw.entries.reduce((s, e) => s + Math.max(1, e.tickets), 0);
              const chName = textChannels.find((c) => c.id === gw.channelId)?.name ?? gw.channelId;
              return (
                <div
                  key={gw.id}
                  className="rounded-xl border border-slate-800 bg-slate-950/60 p-4"
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[11px] text-slate-400">#{gw.id}</span>
                        <span className="text-sm font-semibold text-slate-100">{gw.title}</span>
                        <span
                          className={`rounded px-2 py-0.5 text-[10px] font-semibold uppercase ${
                            gw.status === 'active'
                              ? 'bg-pink-500/20 text-pink-300'
                              : gw.status === 'ended'
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : 'bg-slate-700/60 text-slate-300'
                          }`}
                        >
                          {gw.status === 'active' ? 'Aktif' : gw.status === 'ended' ? 'Selesai' : 'Dibatalkan'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-400">
                        #{chName} · {gw.winnerCount} pemenang · {gw.entries.length} peserta ·{' '}
                        <span className="font-mono text-amber-300">{totalTickets} tiket</span> ·{' '}
                        {gw.prizeMode === 'robux_voucher'
                          ? `Auto Voucher ${formatRupiah(gw.voucherDiscount ?? 5000)}`
                          : gw.prizeMode === 'role'
                            ? 'Auto Role'
                            : 'Klaim Tiket'}{' '}
                        · Berakhir {formatDateTime(gw.endsAt)}
                      </p>
                      {(gw.minLevel > 0 || gw.minInvites > 0 || gw.minPaidOrders > 0 || gw.requiredRoleId) && (
                        <p className="text-[11px] text-slate-500">
                          Syarat:{' '}
                          {[
                            gw.minLevel > 0 ? `Min Lv ${gw.minLevel}` : '',
                            gw.minInvites > 0 ? `Min ${gw.minInvites} invite` : '',
                            gw.minPaidOrders > 0 ? `Min ${gw.minPaidOrders}x ACC` : '',
                            gw.requiredRoleId ? `Role wajib` : '',
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                      )}
                      {gw.fairSeedHash && (
                        <p className="flex items-center gap-1 font-mono text-[11px] text-emerald-300">
                          <ShieldCheck className="h-3.5 w-3.5" /> Fair Hash SHA-256: {gw.fairSeedHash}
                        </p>
                      )}
                      {gw.winners.length > 0 && (
                        <p className="text-xs text-slate-200">
                          Pemenang:{' '}
                          {gw.winners
                            .map(
                              (w) =>
                                `${w.tag} (${w.tickets} tiket${w.promoCode ? ` · ${w.promoCode}` : ''}${w.roleGranted ? ' · Role+' : ''})`
                            )
                            .join(', ')}
                        </p>
                      )}
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      {gw.status === 'active' && (
                        <>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleAction(gw.id, 'end')}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                          >
                            <Trophy className="h-3.5 w-3.5" /> Undi Sekarang
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleAction(gw.id, 'cancel')}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800 disabled:opacity-50"
                          >
                            <Ban className="h-3.5 w-3.5" /> Batal
                          </button>
                        </>
                      )}
                      {gw.status === 'ended' && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleAction(gw.id, 'reroll')}
                          className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
                        >
                          <RefreshCw className="h-3.5 w-3.5" /> Reroll
                        </button>
                      )}
                      {confirmDeleteId === gw.id ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => void handleDelete(gw.id)}
                            className="rounded-lg bg-rose-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-rose-500"
                          >
                            Ya, Hapus
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="rounded-lg border border-slate-700 px-2 py-1.5 text-[11px] text-slate-300"
                          >
                            Batal
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setConfirmDeleteId(gw.id)}
                          className="rounded-lg border border-rose-500/30 p-1.5 text-rose-300 hover:bg-rose-500/10 disabled:opacity-50"
                          title="Hapus dari daftar"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
