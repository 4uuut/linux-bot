import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { OverviewTab } from './components/OverviewTab';
import { ViennaStoreTab } from './components/ViennaStoreTab';
import { ModerationTab } from './components/ModerationTab';
import { CommandsTab } from './components/CommandsTab';
import { RespondersTab } from './components/RespondersTab';
import { AnnounceTab } from './components/AnnounceTab';
import { StoreSuiteTab } from './components/StoreSuiteTab';
import { PromoRetentionTab } from './components/PromoRetentionTab';
import { LevelingTab } from './components/LevelingTab';
import { SettingsTab } from './components/SettingsTab';
import { VercelBridgeTab } from './components/VercelBridgeTab';
import { MusicTab } from './components/MusicTab';
import type { DashboardPayload } from './types';

type TabKey = 'overview' | 'music' | 'store' | 'reports' | 'promo' | 'leveling' | 'moderation' | 'commands' | 'announce' | 'vercel' | 'settings';

const NAV_ITEMS: Array<{ key: TabKey; label: string }> = [
  { key: 'overview', label: 'Ringkasan' },
  { key: 'music', label: 'Musik & Voice' },
  { key: 'store', label: 'Toko & Tiket' },
  { key: 'reports', label: 'Toko & Laporan' },
  { key: 'promo', label: 'Promo & Retensi' },
  { key: 'leveling', label: 'Level & XP' },
  { key: 'moderation', label: 'Moderasi' },
  { key: 'commands', label: 'Perintah' },
  { key: 'announce', label: 'Pengumuman' },
  { key: 'vercel', label: 'Koneksi Vercel' },
  { key: 'settings', label: 'Pengaturan' },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<TabKey>('overview');
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [reconnecting, setReconnecting] = useState(false);

  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/bot/status');
      if (!res.ok) {
        throw new Error('Server gagal merespons status bot.');
      }
      const payload = (await res.json()) as DashboardPayload;
      setData(payload);
      setFetchError(null);
    } catch (err) {
      setFetchError(
        err instanceof Error ? err.message : 'Gagal memuat data dashboard.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchStatus();
    const poll = setInterval(() => {
      void fetchStatus();
    }, 5000);
    return () => clearInterval(poll);
  }, [fetchStatus]);

  useEffect(() => {
    const ticker = setInterval(() => {
      setData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          status: {
            ...prev.status,
            uptimeMs: prev.status.uptimeMs + 1000,
          },
        };
      });
    }, 1000);
    return () => clearInterval(ticker);
  }, []);

  async function handleReconnect() {
    setReconnecting(true);
    try {
      await fetch('/api/bot/reconnect', { method: 'POST' });
      await fetchStatus();
    } finally {
      setReconnecting(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="sticky top-0 z-20 border-b border-slate-800 bg-slate-950/90 backdrop-blur-sm">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-8 px-6 py-4">
          <a
            href="#overview"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('overview');
            }}
            className="shrink-0 whitespace-nowrap text-lg font-bold tracking-tight text-slate-100"
          >
            Guard Sistem Linux Store
          </a>

          <nav
            aria-label="Navigasi utama"
            className="flex items-center gap-6 overflow-x-auto text-sm font-medium"
          >
            {NAV_ITEMS.map((item) => {
              const isActive = activeTab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setActiveTab(item.key)}
                  className={`shrink-0 whitespace-nowrap border-b-2 py-1 transition-colors ${
                    isActive
                      ? 'border-indigo-500 text-slate-100'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={handleReconnect}
              disabled={reconnecting}
              className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-500 disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${reconnecting ? 'animate-spin' : ''}`}
              />
              {reconnecting ? 'Menyambungkan' : 'Reconnect Bot'}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-6 py-8">
        <div className="mb-8 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-100 text-balance">
              {data?.settings.storeName ?? 'Linux Store'} · Panel Bot Discord 24 Jam
            </h1>
            <p className="mt-1 text-sm text-slate-400">
              Sistem tiket, verifikasi, pembayaran QRIS manual, welcome banner, pricelist, moderasi, dan AutoMod berjalan otomatis 24/7.
            </p>
          </div>
          {data && (
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <span>Prefix: <code className="font-mono text-indigo-300">{data.settings.prefix}</code></span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {data.guildData?.activeTickets.length ?? 0} tiket aktif
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {data.guildData?.invoices.filter((i) => i.status === 'pending').length ?? 0} QRIS pending
              </span>
            </div>
          )}
        </div>

        {loading && !data ? (
          <div className="space-y-6">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {[0, 1, 2, 3].map((slot) => (
                <div
                  key={slot}
                  className="h-28 animate-pulse rounded-xl border border-slate-800 bg-slate-900/60"
                />
              ))}
            </div>
            <div className="h-64 animate-pulse rounded-xl border border-slate-800 bg-slate-900/60" />
          </div>
        ) : fetchError && !data ? (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/5 p-6">
            <h2 className="text-base font-semibold text-rose-300">
              Gagal Memuat Panel Kontrol
            </h2>
            <p className="mt-1 text-sm text-slate-300">{fetchError}</p>
            <button
              type="button"
              onClick={() => void fetchStatus()}
              className="mt-4 rounded-lg bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-100 hover:bg-slate-700"
            >
              Muat Ulang
            </button>
          </div>
        ) : data ? (
          <>
            {activeTab === 'overview' && (
              <OverviewTab
                status={data.status}
                settings={data.settings}
                logs={data.logs}
                structureSnapshots={data.structureSnapshots ?? {}}
                onRefresh={fetchStatus}
                onReconnect={handleReconnect}
                reconnecting={reconnecting}
              />
            )}
            {activeTab === 'music' && (
              <MusicTab status={data.status} prefix={data.settings.prefix} />
            )}
            {activeTab === 'store' && (
              <ViennaStoreTab
                status={data.status}
                guildData={data.guildData}
                onRefresh={fetchStatus}
              />
            )}
            {activeTab === 'reports' && (
              <StoreSuiteTab status={data.status} onRefresh={fetchStatus} />
            )}
            {activeTab === 'promo' && (
              <PromoRetentionTab status={data.status} onRefresh={fetchStatus} />
            )}
            {activeTab === 'leveling' && (
              <LevelingTab status={data.status} onRefresh={fetchStatus} />
            )}
            {activeTab === 'moderation' && (
              <ModerationTab
                status={data.status}
                guildData={data.guildData}
                onRefresh={fetchStatus}
              />
            )}
            {activeTab === 'commands' && (
              <div className="space-y-8">
                <CommandsTab
                  prefix={data.settings.prefix}
                  commands={data.commands}
                  onRefresh={fetchStatus}
                />
                <RespondersTab
                  rules={data.autoResponders}
                  onRefresh={fetchStatus}
                />
              </div>
            )}
            {activeTab === 'announce' && (
              <AnnounceTab status={data.status} onRefresh={fetchStatus} />
            )}
            {activeTab === 'vercel' && (
              <VercelBridgeTab
                bridgeStatus={data.bridgeStatus}
                onRefresh={fetchStatus}
              />
            )}
            {activeTab === 'settings' && (
              <SettingsTab
                settings={data.settings}
                status={data.status}
                onRefresh={fetchStatus}
              />
            )}
          </>
        ) : null}
      </main>
    </div>
  );
}
