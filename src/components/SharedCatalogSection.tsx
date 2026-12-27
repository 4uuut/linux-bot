import { useCallback, useEffect, useState } from 'react';
import { Globe, RefreshCw, Send, Trash2 } from 'lucide-react';
import type { BotStatusSnapshot, SharedProduct } from '../types';

interface SharedCatalogSectionProps {
  status: BotStatusSnapshot;
  activeGuildId: string;
  onRefresh: () => Promise<void> | void;
  refreshSignal?: number;
}

function formatRupiah(num: number): string {
  return `Rp ${Math.max(0, Math.round(num)).toLocaleString('id-ID')}`;
}

export function SharedCatalogSection({
  status,
  activeGuildId,
  onRefresh,
  refreshSignal = 0,
}: SharedCatalogSectionProps) {
  const [items, setItems] = useState<SharedProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [targetGuilds, setTargetGuilds] = useState<Record<string, string>>({});
  const [targetChannels, setTargetChannels] = useState<Record<string, string>>({});

  const fetchShared = useCallback(async () => {
    try {
      const res = await fetch('/api/bot/shared-products');
      if (!res.ok) throw new Error('Gagal memuat katalog global.');
      const data = (await res.json()) as { sharedProducts?: SharedProduct[] };
      setItems(Array.isArray(data.sharedProducts) ? data.sharedProducts : []);
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Gagal memuat katalog global.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchShared();
  }, [fetchShared, refreshSignal]);

  async function handleSyncAllGuilds() {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/bot/shared-products/sync-from-guild', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ guildId: 'all' }),
      });
      const data = (await res.json()) as { syncedCount?: number; sharedProducts?: SharedProduct[]; error?: string };
      if (!res.ok) throw new Error(data.error ?? 'Gagal menyinkronkan produk.');
      if (Array.isArray(data.sharedProducts)) setItems(data.sharedProducts);
      setFeedback({
        kind: 'ok',
        text: `${data.syncedCount ?? 0} produk dari semua server berhasil disimpan ke Katalog Global.`,
      });
      await onRefresh();
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Gagal menyinkronkan.' });
    } finally {
      setBusy(false);
    }
  }

  async function handlePublishShared(prod: SharedProduct) {
    const tGuildId = targetGuilds[prod.id] || activeGuildId || status.guilds[0]?.id || '';
    const guildObj = status.guilds.find((g) => g.id === tGuildId);
    const textChs = (guildObj?.channels ?? []).filter((c) => c.type === 'text');
    const tChannelId = targetChannels[prod.id] || textChs[0]?.id || '';
    if (!tGuildId || !tChannelId) {
      setFeedback({ kind: 'err', text: 'Pilih server dan channel tujuan terlebih dahulu.' });
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/bot/shared-products/${encodeURIComponent(prod.id)}/publish`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetGuildId: tGuildId, targetChannelId: tChannelId }),
      });
      const data = (await res.json()) as { targetGuildName?: string; error?: string };
      if (!res.ok) throw new Error(data.error ?? 'Gagal mengirim produk.');
      setFeedback({
        kind: 'ok',
        text: `Produk "${prod.name}" [${prod.code}] berhasil dikirim ke ${data.targetGuildName ?? 'server tujuan'}! Tombol Buy langsung aktif.`,
      });
      await onRefresh();
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Gagal mengirim produk.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteShared(prod: SharedProduct) {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/bot/shared-products/${encodeURIComponent(prod.id)}`, {
        method: 'DELETE',
      });
      const data = (await res.json()) as { sharedProducts?: SharedProduct[]; error?: string };
      if (!res.ok) throw new Error(data.error ?? 'Gagal menghapus produk global.');
      if (Array.isArray(data.sharedProducts)) setItems(data.sharedProducts);
      setFeedback({ kind: 'ok', text: `Produk "${prod.name}" dihapus dari Katalog Global.` });
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Gagal menghapus.' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-xl border border-indigo-500/30 bg-slate-900/60 p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold text-slate-100">
            <Globe className="h-4 w-4 text-indigo-400" />
            Katalog Produk Global (Lintas Semua Server)
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            Semua produk yang tersimpan di sini bisa dilihat dari server mana saja dan langsung dikirim ke server &amp; channel mana pun tanpa perlu buat ulang.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void handleSyncAllGuilds()}
          disabled={busy}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-500/10 px-3 py-2 text-xs font-semibold text-indigo-200 hover:bg-indigo-500/20 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
          Tarik Semua Produk ke Global
        </button>
      </div>

      {feedback && (
        <div
          className={`mt-4 rounded-lg border px-3.5 py-2.5 text-xs ${
            feedback.kind === 'ok'
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
              : 'border-rose-500/40 bg-rose-500/10 text-rose-200'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {loading ? (
        <p className="mt-4 text-xs text-slate-400">Memuat katalog global...</p>
      ) : items.length === 0 ? (
        <div className="mt-4 rounded-lg border border-dashed border-slate-700 bg-slate-950/40 px-4 py-6 text-center text-xs text-slate-400">
          Belum ada produk di Katalog Global. Klik <strong className="text-slate-200">Tarik Semua Produk ke Global</strong> atau buat produk baru — otomatis tersimpan di sini!
        </div>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="py-2 pr-3 font-medium">Kode</th>
                <th className="py-2 pr-3 font-medium">Produk</th>
                <th className="py-2 pr-3 font-medium">Harga</th>
                <th className="py-2 pr-3 font-medium">Server Tujuan</th>
                <th className="py-2 pr-3 font-medium">Channel Tujuan</th>
                <th className="py-2 text-right font-medium">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {items.map((prod) => {
                const chosenGuildId = targetGuilds[prod.id] || activeGuildId || status.guilds[0]?.id || '';
                const chosenGuild = status.guilds.find((g) => g.id === chosenGuildId);
                const textChs = (chosenGuild?.channels ?? []).filter((c) => c.type === 'text');
                const chosenChannelId = targetChannels[prod.id] || textChs[0]?.id || '';
                return (
                  <tr key={prod.id} className="hover:bg-slate-800/25">
                    <td className="py-2.5 pr-3 font-mono font-semibold text-indigo-300">{prod.code}</td>
                    <td className="py-2.5 pr-3">
                      <div className="font-medium text-slate-100">{prod.name}</div>
                      <div className="text-[10px] text-slate-500">
                        {prod.originGuildName ? `Asal: ${prod.originGuildName}` : 'Global'}
                        {prod.sellerName ? ` · PJ: ${prod.sellerName}` : ''}
                      </div>
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-slate-200">{formatRupiah(prod.price)}</td>
                    <td className="py-2.5 pr-3">
                      <select
                        value={chosenGuildId}
                        onChange={(e) => {
                          const nextGid = e.target.value;
                          const nextG = status.guilds.find((g) => g.id === nextGid);
                          const firstCh = (nextG?.channels ?? []).find((c) => c.type === 'text')?.id ?? '';
                          setTargetGuilds((prev) => ({ ...prev, [prod.id]: nextGid }));
                          setTargetChannels((prev) => ({ ...prev, [prod.id]: firstCh }));
                        }}
                        className="rounded-md border border-slate-800 bg-slate-950 px-2 py-1.5 text-xs text-slate-200"
                      >
                        {status.guilds.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-2.5 pr-3">
                      <select
                        value={chosenChannelId}
                        onChange={(e) =>
                          setTargetChannels((prev) => ({ ...prev, [prod.id]: e.target.value }))
                        }
                        className="max-w-[190px] rounded-md border border-slate-800 bg-slate-950 px-2 py-1.5 text-xs text-slate-200"
                      >
                        <option value="">Pilih channel...</option>
                        {textChs.map((c) => (
                          <option key={c.id} value={c.id}>
                            #{c.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-2.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={busy || !chosenChannelId}
                          onClick={() => void handlePublishShared(prod)}
                          className="inline-flex items-center gap-1 rounded-md bg-indigo-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-40"
                        >
                          <Send className="h-3 w-3" /> Kirim
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleDeleteShared(prod)}
                          className="rounded-md border border-rose-900/60 bg-rose-950/40 p-1.5 text-rose-300 hover:bg-rose-900/50 disabled:opacity-40"
                          title="Hapus dari Katalog Global"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
