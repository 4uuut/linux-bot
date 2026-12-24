import { useState } from 'react';
import type { FormEvent } from 'react';
import { Check, ChevronDown, ChevronRight, Copy, Download, ExternalLink, Folder, Hash, Play, RefreshCw, ShieldAlert, Terminal, Trash2, Volume2 } from 'lucide-react';
import type { ActivityLogEntry, BotSettings, BotStatusSnapshot, GuildStructureSnapshot } from '../types';

interface OverviewTabProps {
  status: BotStatusSnapshot;
  settings: BotSettings;
  logs: ActivityLogEntry[];
  structureSnapshots: Record<string, GuildStructureSnapshot>;
  onRefresh: () => Promise<void>;
  onReconnect: () => void;
  reconnecting: boolean;
}

function formatUptime(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (days > 0) return `${days}h ${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
}

function formatClock(ts: number): string {
  return new Date(ts).toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function getStateLabel(state: BotStatusSnapshot['state']): {
  label: string;
  colorClass: string;
} {
  switch (state) {
    case 'online':
      return { label: 'Online 24/7', colorClass: 'text-emerald-400' };
    case 'connecting':
      return { label: 'Menghubungkan', colorClass: 'text-amber-400' };
    case 'missing_token':
      return { label: 'Token Belum Diatur', colorClass: 'text-amber-400' };
    case 'auth_error':
      return { label: 'Token Ditolak', colorClass: 'text-rose-400' };
    case 'disconnected':
    default:
      return { label: 'Terputus', colorClass: 'text-rose-400' };
  }
}

export function OverviewTab({
  status,
  settings,
  logs,
  structureSnapshots,
  onRefresh,
  onReconnect,
  reconnecting,
}: OverviewTabProps) {
  const [simInput, setSimInput] = useState(`${settings.prefix}halo`);
  const [simLoading, setSimLoading] = useState(false);
  const [simResult, setSimResult] = useState<{
    matched: boolean;
    source: string | null;
    reply: string;
    isEmbed: boolean;
  } | null>(null);
  const [expandedGuildId, setExpandedGuildId] = useState<string | null>(null);
  const [scanningGuildId, setScanningGuildId] = useState<string | null>(null);
  const [deletingGuildId, setDeletingGuildId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [scanMessage, setScanMessage] = useState<string | null>(null);

  const liveGuildIds = new Set(status.guilds.map((g) => g.id));
  const combinedSnapshots: GuildStructureSnapshot[] = (() => {
    const map = new Map<string, GuildStructureSnapshot>();
    for (const snap of Object.values(structureSnapshots)) {
      map.set(snap.guildId, snap);
    }
    for (const g of status.guilds) {
      if (!map.has(g.id)) {
        map.set(g.id, {
          guildId: g.id,
          guildName: g.name,
          ownerId: g.ownerId ?? null,
          memberCount: g.memberCount,
          iconUrl: g.iconUrl,
          scannedAt: g.lastScannedAt ?? Date.now(),
          trigger: 'ready',
          channels: g.channels,
          roles: g.roles,
        });
      }
    }
    return [...map.values()].sort((a, b) => b.scannedAt - a.scannedAt);
  })();

  async function handleCopyText(key: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(key);
      setTimeout(() => setCopiedId((prev) => (prev === key ? null : prev)), 1800);
    } catch {
      // Clipboard API unavailable
    }
  }

  async function handleRescanGuild(guildId: string) {
    setScanningGuildId(guildId);
    setScanMessage(null);
    try {
      const res = await fetch(`/api/bot/guilds/${guildId}/scan`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        setScanMessage(data.error ?? 'Gagal memindai server.');
      } else {
        setScanMessage(
          `Struktur ${data.snapshot.guildName} diperbarui (${data.snapshot.channels.length} channel, ${data.snapshot.roles.length} role).`
        );
        await onRefresh();
      }
    } catch {
      setScanMessage('Gagal menghubungi server untuk memindai.');
    } finally {
      setScanningGuildId(null);
    }
  }

  async function handleDeleteArchivedGuild(guildId: string, guildName: string) {
    setDeletingGuildId(guildId);
    setScanMessage(null);
    try {
      const res = await fetch(`/api/bot/guilds/${guildId}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) {
        setScanMessage(data.error ?? 'Gagal menghapus arsip server.');
      } else {
        setScanMessage(`Arsip server ${guildName} berhasil dihapus.`);
        if (expandedGuildId === guildId) setExpandedGuildId(null);
        await onRefresh();
      }
    } catch {
      setScanMessage('Gagal menghubungi server untuk menghapus arsip.');
    } finally {
      setDeletingGuildId(null);
    }
  }

  const stateMeta = getStateLabel(status.state);

  async function handleSimulate(e: FormEvent) {
    e.preventDefault();
    if (!simInput.trim()) return;
    setSimLoading(true);
    try {
      const res = await fetch('/api/bot/test-command', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ input: simInput }),
      });
      const data = await res.json();
      setSimResult(data);
    } finally {
      setSimLoading(false);
    }
  }

  return (
    <div className="space-y-8">
      {(status.state === 'missing_token' ||
        status.state === 'auth_error' ||
        status.privilegedIntentsFallback) && (
        <section className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-5">
          <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
            <div className="flex items-start gap-3">
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
              <div className="space-y-2 text-sm">
                <h2 className="font-semibold text-slate-100">
                  {status.state === 'auth_error'
                    ? 'Token Bot Ditolak Discord Gateway'
                    : status.state === 'missing_token'
                      ? 'Aktifkan Koneksi Bot Discord via Secrets'
                      : 'Mode Slash Command Aktif (Privileged Intents Nonaktif)'}
                </h2>
                {status.errorMessage && (
                  <p className="text-slate-300 leading-relaxed">{status.errorMessage}</p>
                )}
                <ol className="list-decimal space-y-1 pl-4 text-slate-300">
                  <li>
                    Buka{' '}
                    <a
                      href="https://discord.com/developers/applications"
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-indigo-400 underline underline-offset-4 hover:text-indigo-300"
                    >
                      Discord Developer Portal
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>{' '}
                    lalu pilih menu <strong>Bot</strong> → <strong>Reset Token</strong> (penting jika token pernah terlihat di chat).
                  </li>
                  <li>
                    Aktifkan <strong>Server Members Intent</strong> dan <strong>Message Content Intent</strong> di halaman <strong>Bot → Privileged Gateway Intents</strong> agar welcome, inviter, AutoMod, dan prefix command berjalan penuh.
                  </li>
                  <li>
                    Simpan token baru ke variabel lingkungan <code className="rounded bg-slate-900 px-1.5 py-0.5 text-xs text-indigo-300">DISCORD_BOT_TOKEN</code> pada panel <strong>Settings → Secrets</strong>, lalu klik <strong>Reconnect Bot</strong>.
                  </li>
                </ol>
              </div>
            </div>
            <button
              type="button"
              onClick={onReconnect}
              disabled={reconnecting}
              className="shrink-0 whitespace-nowrap rounded-lg bg-amber-500/20 px-4 py-2 text-xs font-semibold text-amber-200 transition-colors hover:bg-amber-500/30 disabled:opacity-50"
            >
              {reconnecting ? 'Menyambungkan...' : 'Coba Sambungkan'}
            </button>
          </div>
        </section>
      )}

      <section className="grid grid-cols-1 divide-y divide-slate-800 rounded-xl border border-slate-800 bg-slate-900/60 sm:grid-cols-2 sm:divide-y-0 sm:divide-x lg:grid-cols-4">
        <div className="p-5">
          <p className="text-xs font-medium text-slate-400">Status Gateway</p>
          <p className={`mt-2 text-lg font-semibold ${stateMeta.colorClass}`}>
            {stateMeta.label}
          </p>
          <p className="mt-1 truncate text-xs text-slate-400">
            {status.botTag ? status.botTag : 'Menunggu autentikasi bot'}
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-slate-400">Uptime Server</p>
          <p className="mt-2 font-mono text-lg font-semibold tabular-nums text-slate-100">
            {formatUptime(status.uptimeMs)}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Auto-reconnect aktif · Keep-alive {settings.autoKeepAlivePing ? 'on' : 'off'}
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-slate-400">Latensi WebSocket</p>
          <p className="mt-2 font-mono text-lg font-semibold tabular-nums text-slate-100">
            {status.pingMs !== null ? `${status.pingMs} ms` : '—'}
          </p>
          <p className="mt-1 text-xs text-slate-400 tabular-nums">
            {status.slashCommandsRegistered} slash command tersinkron
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-slate-400">Jangkauan Server</p>
          <p className="mt-2 font-mono text-lg font-semibold tabular-nums text-slate-100">
            {status.guildCount} Server
          </p>
          <p className="mt-1 text-xs text-slate-400 tabular-nums">
            {status.memberCount.toLocaleString('id-ID')} total member
          </p>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6 lg:col-span-7">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Slash Commands Guard Sistem Linux Store
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              Otomatis didaftarkan ke Discord begitu bot berhasil terhubung.
            </p>
            <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {[
                { cmd: '/set ticket & /qrist', desc: 'Panel tiket Buy/Report/Ask & invoice QRIS' },
                { cmd: '/acc payment & /edit-pesan', desc: 'Approval transaksi & template Purchase Log' },
                { cmd: '/set verify & /reset verif', desc: 'Verifikasi nama server & cooldown 30 hari' },
                { cmd: '/set welcome & /inviter', desc: 'Banner Canvas avatar & pelacak undangan' },
                { cmd: '/pricelist & /announcement', desc: 'Pratinjau kartu dengan Pinterest oEmbed' },
                { cmd: '/warn /timeout /hapus', desc: 'Moderasi, AutoMod, & purge pesan (!hapus)' },
              ].map((item) => (
                <div
                  key={item.cmd}
                  className="flex items-baseline justify-between gap-3 rounded-lg border border-slate-800/80 bg-slate-950/60 px-3.5 py-2.5"
                >
                  <code className="shrink-0 text-xs font-medium text-indigo-300">{item.cmd}</code>
                  <span className="truncate text-xs text-slate-400">{item.desc}</span>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6 lg:col-span-5">
          <div className="flex items-center gap-2">
            <Terminal className="h-4 w-4 text-indigo-400" />
            <h2 className="text-base font-semibold text-slate-100">
              Simulator Perintah
            </h2>
          </div>
          <p className="mt-1 text-sm text-slate-400">
            Uji custom command atau aturan auto-reply langsung sebelum dicoba di server Discord.
          </p>

          <form onSubmit={handleSimulate} className="mt-4 flex gap-2">
            <input
              type="text"
              value={simInput}
              onChange={(e) => setSimInput(e.target.value)}
              placeholder={`Contoh: ${settings.prefix}halo atau bot aktif`}
              className="min-w-0 flex-1 rounded-lg border border-slate-800 bg-slate-950 px-3.5 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={simLoading}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-500 disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" />
              Uji
            </button>
          </form>

          <div className="mt-4 rounded-lg border border-slate-800 bg-slate-950 p-4">
            {simResult ? (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>
                    {simResult.matched
                      ? simResult.source === 'auto_responder'
                        ? 'Cocok dengan Auto-Reply'
                        : simResult.source === 'builtin'
                          ? 'Cocok dengan Command Bawaan'
                          : 'Cocok dengan Custom Command'
                      : 'Tidak ada kecocokan'}
                  </span>
                  <span>{simResult.isEmbed ? 'Format Embed' : 'Teks Biasa'}</span>
                </div>
                <p className="whitespace-pre-wrap text-sm text-slate-200 leading-relaxed">
                  {simResult.reply}
                </p>
              </div>
            ) : (
              <p className="text-xs text-slate-500">
                Masukkan pesan seperti <code className="text-slate-300">{settings.prefix}halo</code> lalu tekan Uji untuk melihat respons bot.
              </p>
            )}
          </div>

          {status.guilds.length > 0 && (
            <div className="mt-5 border-t border-slate-800 pt-4">
              <h3 className="text-xs font-semibold text-slate-300">Server Terhubung</h3>
              <ul className="mt-2.5 divide-y divide-slate-800/70">
                {status.guilds.map((g) => (
                  <li key={g.id} className="flex items-center justify-between py-2 text-xs">
                    <span className="truncate font-medium text-slate-200">{g.name}</span>
                    <span className="shrink-0 font-mono tabular-nums text-slate-400">
                      {g.memberCount} member · {g.channels.length} channel
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </div>

      {combinedSnapshots.length > 0 && (
        <section className="rounded-xl border border-slate-800 bg-slate-900/60">
          <div className="flex flex-col gap-2 border-b border-slate-800 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-100">
                Struktur Server Tersimpan (Auto-Scan)
              </h2>
              <p className="mt-0.5 text-xs text-slate-400">
                Otomatis membaca kategori, channel, dan role setiap kali bot diundang atau saat struktur server berubah. Gunakan Salin/Unduh JSON saat update kode.
              </p>
            </div>
            <span className="shrink-0 font-mono text-xs tabular-nums text-slate-400">
              {combinedSnapshots.length} server
            </span>
          </div>

          {scanMessage && (
            <div className="border-b border-slate-800 bg-emerald-500/5 px-6 py-2.5 text-xs font-medium text-emerald-300">
              {scanMessage}
            </div>
          )}

          <div className="divide-y divide-slate-800">
            {combinedSnapshots.map((snap) => {
              const isOpen = expandedGuildId === snap.guildId;
              const isLive = liveGuildIds.has(snap.guildId);
              const categories = snap.channels.filter((c) => c.type === 'category');
              const uncategorized = snap.channels.filter((c) => c.type !== 'category' && !c.parentId);
              const exportJson = JSON.stringify(snap, null, 2);

              return (
                <div key={snap.guildId} className="px-6 py-4">
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                    <button
                      type="button"
                      onClick={() => setExpandedGuildId(isOpen ? null : snap.guildId)}
                      className="flex min-w-0 items-center gap-3 text-left"
                    >
                      {isOpen ? (
                        <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
                      ) : (
                        <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                      )}
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate text-sm font-semibold text-slate-100">
                            {snap.guildName}
                          </span>
                          <code className="rounded bg-slate-950 px-1.5 py-0.5 font-mono text-[11px] text-indigo-300">
                            {snap.guildId}
                          </code>
                          {!isLive && (
                            <span className="text-[11px] font-medium text-amber-400">
                              (arsip)
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-xs text-slate-400 tabular-nums">
                          {snap.memberCount} member · {categories.length} kategori · {snap.channels.length} channel · {snap.roles.length} role · pindai {formatClock(snap.scannedAt)}
                        </p>
                      </div>
                    </button>

                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      {isLive && (
                        <button
                          type="button"
                          disabled={scanningGuildId === snap.guildId}
                          onClick={() => void handleRescanGuild(snap.guildId)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800 disabled:opacity-50"
                        >
                          <RefreshCw className={`h-3.5 w-3.5 ${scanningGuildId === snap.guildId ? 'animate-spin' : ''}`} />
                          Scan Ulang
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleCopyText(`json-${snap.guildId}`, exportJson)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800"
                      >
                        {copiedId === `json-${snap.guildId}` ? (
                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        {copiedId === `json-${snap.guildId}` ? 'Disalin' : 'Salin JSON'}
                      </button>
                      <a
                        href={`/api/bot/guilds/${snap.guildId}/structure/export`}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Unduh JSON
                      </a>
                      {!isLive && (
                        <button
                          type="button"
                          disabled={deletingGuildId === snap.guildId}
                          onClick={() => void handleDeleteArchivedGuild(snap.guildId, snap.guildName)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-300 transition-colors hover:bg-rose-500/20 disabled:opacity-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          {deletingGuildId === snap.guildId ? 'Menghapus...' : 'Hapus'}
                        </button>
                      )}
                    </div>
                  </div>

                  {isOpen && (
                    <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-12">
                      <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-4 lg:col-span-7">
                        <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                          Kategori &amp; Channel ({snap.channels.length})
                        </h3>
                        <div className="mt-3 max-h-80 space-y-3 overflow-y-auto pr-1 text-xs">
                          {uncategorized.length > 0 && (
                            <div>
                              <p className="mb-1 font-medium text-slate-400">Tanpa Kategori</p>
                              <ul className="space-y-1">
                                {uncategorized.map((ch) => (
                                  <li key={ch.id} className="flex items-center justify-between gap-2 rounded px-2 py-1 hover:bg-slate-900">
                                    <span className="flex min-w-0 items-center gap-1.5 text-slate-200">
                                      {ch.type === 'voice' ? <Volume2 className="h-3.5 w-3.5 shrink-0 text-slate-400" /> : <Hash className="h-3.5 w-3.5 shrink-0 text-slate-400" />}
                                      <span className="truncate">{ch.name}</span>
                                      {ch.nsfw && <span className="text-[10px] font-semibold text-rose-400">NSFW</span>}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => void handleCopyText(ch.id, ch.id)}
                                      className="shrink-0 font-mono text-[11px] text-indigo-300 hover:text-indigo-200"
                                      title="Klik untuk salin ID"
                                    >
                                      {copiedId === ch.id ? 'Disalin' : ch.id}
                                    </button>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}

                          {categories.map((cat) => {
                            const children = snap.channels.filter((c) => c.parentId === cat.id);
                            return (
                              <div key={cat.id}>
                                <div className="mb-1 flex items-center justify-between gap-2">
                                  <span className="flex items-center gap-1.5 font-semibold text-slate-300">
                                    <Folder className="h-3.5 w-3.5 text-indigo-400" />
                                    {cat.name}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => void handleCopyText(cat.id, cat.id)}
                                    className="font-mono text-[11px] text-slate-400 hover:text-indigo-300"
                                  >
                                    {copiedId === cat.id ? 'Disalin' : cat.id}
                                  </button>
                                </div>
                                {children.length === 0 ? (
                                  <p className="pl-5 text-[11px] text-slate-500">Kosong</p>
                                ) : (
                                  <ul className="space-y-1 pl-4">
                                    {children.map((ch) => (
                                      <li key={ch.id} className="flex items-center justify-between gap-2 rounded px-2 py-1 hover:bg-slate-900">
                                        <span className="flex min-w-0 items-center gap-1.5 text-slate-200">
                                          {ch.type === 'voice' ? <Volume2 className="h-3.5 w-3.5 shrink-0 text-slate-400" /> : <Hash className="h-3.5 w-3.5 shrink-0 text-slate-400" />}
                                          <span className="truncate">{ch.name}</span>
                                          {ch.nsfw && <span className="text-[10px] font-semibold text-rose-400">NSFW</span>}
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() => void handleCopyText(ch.id, ch.id)}
                                          className="shrink-0 font-mono text-[11px] text-indigo-300 hover:text-indigo-200"
                                          title="Klik untuk salin ID"
                                        >
                                          {copiedId === ch.id ? 'Disalin' : ch.id}
                                        </button>
                                      </li>
                                    ))}
                                  </ul>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-4 lg:col-span-5">
                        <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                          Daftar Role ({snap.roles.length})
                        </h3>
                        <ul className="mt-3 max-h-80 space-y-1 overflow-y-auto pr-1 text-xs">
                          {snap.roles.map((role) => (
                            <li key={role.id} className="flex items-center justify-between gap-2 rounded px-2 py-1 hover:bg-slate-900">
                              <span className="flex min-w-0 items-center gap-2 text-slate-200">
                                <span
                                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                                  style={{ backgroundColor: role.color ?? '#64748b' }}
                                />
                                <span className="truncate">{role.name}</span>
                                {role.managed && <span className="text-[10px] text-slate-500">bot</span>}
                              </span>
                              <button
                                type="button"
                                onClick={() => void handleCopyText(role.id, role.id)}
                                className="shrink-0 font-mono text-[11px] text-indigo-300 hover:text-indigo-200"
                                title="Klik untuk salin ID"
                              >
                                {copiedId === role.id ? 'Disalin' : role.id}
                              </button>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      <section className="rounded-xl border border-slate-800 bg-slate-900/60">
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
          <h2 className="text-base font-semibold text-slate-100">
            Catatan Aktivitas Bot
          </h2>
          <span className="font-mono text-xs tabular-nums text-slate-400">
            {logs.length} entri terbaru
          </span>
        </div>

        {logs.length === 0 ? (
          <div className="px-6 py-10 text-center text-sm text-slate-400">
            Belum ada aktivitas yang tercatat pada sesi ini.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-800 text-xs text-slate-400">
                  <th className="px-6 py-3 font-medium">Waktu</th>
                  <th className="px-6 py-3 font-medium">Kategori</th>
                  <th className="px-6 py-3 font-medium">Aktivitas</th>
                  <th className="px-6 py-3 font-medium">Keterangan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {logs.slice(0, 15).map((entry) => (
                  <tr key={entry.id} className="transition-colors hover:bg-slate-800/30">
                    <td className="whitespace-nowrap px-6 py-3 font-mono text-xs tabular-nums text-slate-400">
                      {formatClock(entry.timestamp)}
                    </td>
                    <td className="whitespace-nowrap px-6 py-3 text-xs font-medium text-slate-300">
                      {entry.type === 'error' ? (
                        <span className="text-rose-400">Error</span>
                      ) : entry.type === 'slash' ? (
                        <span className="text-indigo-300">Slash</span>
                      ) : entry.type === 'command' ? (
                        <span className="text-sky-300">Prefix</span>
                      ) : entry.type === 'auto_reply' ? (
                        <span className="text-emerald-300">Auto-Reply</span>
                      ) : entry.type === 'welcome' ? (
                        <span className="text-amber-300">Welcome</span>
                      ) : entry.type === 'ticket' ? (
                        <span className="text-indigo-300">Tiket</span>
                      ) : entry.type === 'payment' ? (
                        <span className="text-emerald-400">QRIS</span>
                      ) : entry.type === 'verify' ? (
                        <span className="text-sky-300">Verifikasi</span>
                      ) : entry.type === 'mod' ? (
                        <span className="text-amber-400">Moderasi</span>
                      ) : entry.type === 'music' ? (
                        <span className="text-fuchsia-300">Musik</span>
                      ) : (
                        <span className="text-slate-300">Sistem</span>
                      )}
                    </td>
                    <td className="px-6 py-3 font-medium text-slate-200">{entry.summary}</td>
                    <td className="px-6 py-3 text-slate-400">{entry.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
