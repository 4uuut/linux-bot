import { useCallback, useEffect, useState, type ComponentType } from 'react';
import {
  ArrowLeft,
  BarChart3,
  Calculator,
  ChevronRight,
  Gavel,
  Gift,
  Globe,
  LayoutDashboard,
  Megaphone,
  Menu,
  Music,
  RefreshCw,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Terminal,
  TicketPercent,
  Trophy,
  X,
} from 'lucide-react';
import { OverviewTab } from './components/OverviewTab';
import { ViennaStoreTab } from './components/ViennaStoreTab';
import { ModerationTab } from './components/ModerationTab';
import { CommandsTab } from './components/CommandsTab';
import { RespondersTab } from './components/RespondersTab';
import { AnnounceTab } from './components/AnnounceTab';
import { StoreSuiteTab } from './components/StoreSuiteTab';
import { PromoRetentionTab } from './components/PromoRetentionTab';
import { LevelingTab } from './components/LevelingTab';
import { GiveawayTab } from './components/GiveawayTab';
import { OpsCenterTab } from './components/OpsCenterTab';
import { StoreProTab } from './components/StoreProTab';
import { SettingsTab } from './components/SettingsTab';
import { VercelBridgeTab } from './components/VercelBridgeTab';
import { MusicTab } from './components/MusicTab';
import {
  StoreLandingPage,
  getDashboardPath,
  parseAppRoute,
  type DashboardTabKey,
} from './components/StoreLandingPage';
import type { DashboardPayload } from './types';

const LOGO_URL = '/assets/aistudio/logo_store_fc783a12.png';

type TabKey =
  | 'overview'
  | 'music'
  | 'store'
  | 'reports'
  | 'promo'
  | 'leveling'
  | 'giveaway'
  | 'ops'
  | 'toolkit'
  | 'moderation'
  | 'commands'
  | 'announce'
  | 'vercel'
  | 'settings';

interface NavItem {
  key: TabKey;
  label: string;
  description: string;
  icon: ComponentType<{ className?: string }>;
}

interface NavGroup {
  title: string;
  items: NavItem[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    title: 'Utama',
    items: [
      {
        key: 'overview',
        label: 'Ringkasan',
        description: 'Status gateway bot, struktur server, dan aktivitas real-time.',
        icon: LayoutDashboard,
      },
      {
        key: 'music',
        label: 'Musik & Voice',
        description: 'Putar audio YouTube, antrean lagu, dan kontrol voice channel 24/7.',
        icon: Music,
      },
    ],
  },
  {
    title: 'Toko & Transaksi',
    items: [
      {
        key: 'store',
        label: 'Toko & Tiket',
        description: 'Panel tiket, katalog produk lintas server, QRIS manual, dan welcome.',
        icon: ShoppingBag,
      },
      {
        key: 'reports',
        label: 'Toko & Laporan',
        description: 'Riwayat transaksi, verifikasi ACC/Deny pembayaran, dan rekap penjualan.',
        icon: BarChart3,
      },
      {
        key: 'promo',
        label: 'Promo & Retensi',
        description: 'Voucher diskon berkuota otomatis, klaim member, dan kampanye retensi.',
        icon: TicketPercent,
      },
      {
        key: 'ops',
        label: 'Pusat Toko & Inviter',
        description: 'Editor template welcome inviter, keamanan, garansi, flash sale, dan backup.',
        icon: ShieldCheck,
      },
      {
        key: 'toolkit',
        label: 'Toolkit Toko',
        description: 'Auto buat channel, pajak Robux, QRIS dinamis, antrean, saldo deposit, dan restock.',
        icon: Calculator,
      },
    ],
  },
  {
    title: 'Komunitas',
    items: [
      {
        key: 'leveling',
        label: 'Level & XP',
        description: 'Poin chat, gambar, reaction, voice, dan reward role otomatis.',
        icon: Trophy,
      },
      {
        key: 'giveaway',
        label: 'Giveaway',
        description: 'Undian adil berbobot otomatis dengan syarat role, level, dan klaim hadiah.',
        icon: Gift,
      },
      {
        key: 'announce',
        label: 'Pengumuman',
        description: 'Kirim embed pengumuman resmi ke channel pilihan di server.',
        icon: Megaphone,
      },
    ],
  },
  {
    title: 'Sistem',
    items: [
      {
        key: 'moderation',
        label: 'Moderasi',
        description: 'AutoMod anti-spam, perlindungan link, dan riwayat tindakan moderasi.',
        icon: Gavel,
      },
      {
        key: 'commands',
        label: 'Perintah',
        description: 'Atur akses role perintah slash/prefix serta auto-responder otomatis.',
        icon: Terminal,
      },
      {
        key: 'vercel',
        label: 'Koneksi Vercel',
        description: 'Jembatan sinkronisasi webhook dan status integrasi eksternal.',
        icon: Globe,
      },
      {
        key: 'settings',
        label: 'Pengaturan',
        description: 'Konfigurasi identitas toko, prefix perintah, dan preferensi runtime.',
        icon: Settings,
      },
    ],
  },
];

const FLAT_NAV = NAV_GROUPS.flatMap((group) =>
  group.items.map((item) => ({ ...item, groupTitle: group.title }))
);

function formatCompactUptime(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  if (days > 0) return `${days}h ${hours}j ${minutes}m`;
  if (hours > 0) return `${hours}j ${minutes}m ${seconds}d`;
  return `${minutes}m ${seconds}d`;
}

export default function App() {
  const initialRoute =
    typeof window === 'undefined'
      ? { viewMode: 'landing' as const, tab: 'overview' as DashboardTabKey }
      : parseAppRoute(window.location.pathname, window.location.hash);
  const [viewMode, setViewMode] = useState<'landing' | 'dashboard'>(initialRoute.viewMode);
  const [activeTab, setActiveTab] = useState<TabKey>(initialRoute.tab);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [logoFailed, setLogoFailed] = useState(false);
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [reconnecting, setReconnecting] = useState(false);

  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/bot/status');
      const contentType = res.headers.get('content-type') ?? '';
      if (!res.ok) {
        let serverError = '';
        if (contentType.includes('application/json')) {
          const errBody = (await res.json().catch(() => null)) as { error?: string } | null;
          if (errBody?.error) serverError = errBody.error;
        }
        throw new Error(
          serverError || `Server gagal merespons status bot (HTTP ${res.status}).`
        );
      }
      if (!contentType.includes('application/json')) {
        throw new Error(
          'Endpoint /api/bot/status mengembalikan HTML bukan JSON. Periksa konfigurasi AISTUDIO_URL di Vercel atau pastikan backend dapat diakses publik tanpa login.'
        );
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

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (window.location.hash.toLowerCase().startsWith('#dashboard')) {
      const normalized = parseAppRoute(window.location.pathname, window.location.hash);
      window.history.replaceState(null, '', getDashboardPath(normalized.tab));
    }
    const syncRoute = () => {
      const route = parseAppRoute(window.location.pathname, window.location.hash);
      setViewMode(route.viewMode);
      setActiveTab(route.tab);
      setMobileMenuOpen(false);
    };
    window.addEventListener('popstate', syncRoute);
    return () => window.removeEventListener('popstate', syncRoute);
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

  function handleSelectTab(tab: TabKey) {
    setActiveTab(tab);
    setViewMode('dashboard');
    setMobileMenuOpen(false);
    const nextPath = getDashboardPath(tab);
    if (typeof window !== 'undefined' && window.location.pathname !== nextPath) {
      window.history.pushState(null, '', nextPath);
    }
  }

  function handleOpenDashboard(tab: DashboardTabKey = 'overview') {
    setActiveTab(tab);
    setViewMode('dashboard');
    setMobileMenuOpen(false);
    const nextPath = getDashboardPath(tab);
    if (typeof window !== 'undefined' && window.location.pathname !== nextPath) {
      window.history.pushState(null, '', nextPath);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function handleOpenLanding() {
    setViewMode('landing');
    setMobileMenuOpen(false);
    if (typeof window !== 'undefined' && (window.location.pathname !== '/' || window.location.hash)) {
      window.history.pushState(null, '', '/');
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  const currentNav = FLAT_NAV.find((item) => item.key === activeTab) ?? FLAT_NAV[0];
  const CurrentIcon = currentNav.icon;
  const botState = data?.status.state ?? 'offline';
  const isOnline = botState === 'online';
  const isConnecting = botState === 'connecting';
  const activeTicketsCount = data?.guildData?.activeTickets.length ?? 0;
  const pendingQrisCount =
    data?.guildData?.invoices.filter((i) => i.status === 'pending').length ?? 0;
  const guildCount = data?.status.guildCount ?? 0;
  const storeName = data?.settings.storeName ?? 'Linux Store';

  const renderBrandMark = (sizeClass: string) =>
    logoFailed ? (
      <div
        className={`${sizeClass} flex shrink-0 items-center justify-center rounded-xl border border-sky-400/40 bg-sky-500/15 font-display font-extrabold text-sky-200`}
      >
        LS
      </div>
    ) : (
      <img
        src={LOGO_URL}
        alt="Logo Linux Store"
        referrerPolicy="no-referrer"
        onError={() => setLogoFailed(true)}
        className={`${sizeClass} shrink-0 object-contain logo-frost-glow`}
      />
    );

  const sidebarContent = (
    <div className="flex h-full flex-col">
      {/* Brand Lockup */}
      <div className="flex items-center justify-between border-b border-slate-800/80 px-5 py-4">
        <a
          href="/dashboard"
          onClick={(e) => {
            if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
              e.preventDefault();
              handleSelectTab('overview');
            }
          }}
          className="group flex min-w-0 items-center gap-3"
        >
          {renderBrandMark('h-11 w-11 transition-transform duration-200 group-hover:scale-105')}
          <div className="min-w-0">
            <div className="font-display truncate text-base font-extrabold tracking-wide text-sky-50">
              LINUX <span className="text-sky-400">STORE</span>
            </div>
            <div className="truncate text-[11px] font-medium text-slate-400">
              Bot Control Console
            </div>
          </div>
        </a>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Tutup menu navigasi"
          className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-800/80 hover:text-slate-100 lg:hidden"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Grouped Navigation */}
      <nav aria-label="Navigasi utama" className="flex-1 overflow-y-auto px-3 py-4">
        <div className="space-y-5">
          {NAV_GROUPS.map((group) => (
            <div key={group.title}>
              <p className="mb-1.5 px-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
                {group.title}
              </p>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const isActive = activeTab === item.key;
                  return (
                    <a
                      key={item.key}
                      href={getDashboardPath(item.key)}
                      onClick={(e) => {
                        if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                          e.preventDefault();
                          handleSelectTab(item.key);
                        }
                      }}
                      aria-current={isActive ? 'page' : undefined}
                      className={`group flex w-full items-center gap-3 rounded-xl border px-3 py-2 text-left text-[13px] font-medium transition-all duration-150 ${
                        isActive
                          ? 'border-sky-400/35 bg-gradient-to-r from-sky-500/20 via-indigo-600/15 to-transparent text-sky-50 shadow-[inset_0_1px_0_rgba(186,230,253,0.14)]'
                          : 'border-transparent text-slate-400 hover:border-slate-800/80 hover:bg-slate-800/45 hover:text-slate-100'
                      }`}
                    >
                      <Icon
                        className={`h-4 w-4 shrink-0 transition-colors ${
                          isActive
                            ? 'text-sky-300'
                            : 'text-slate-500 group-hover:text-sky-300'
                        }`}
                      />
                      <span className="truncate whitespace-nowrap">{item.label}</span>
                    </a>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </nav>

      {/* Live Bot Status Footer */}
      <div className="space-y-2 border-t border-slate-800/80 p-3.5">
        <a
          href="/"
          onClick={(e) => {
            if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
              e.preventDefault();
              handleOpenLanding();
            }
          }}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-800/90 bg-slate-900/60 px-3 py-2 text-xs font-medium text-slate-300 transition-colors hover:border-sky-400/35 hover:text-sky-100"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Beranda Toko
        </a>
        <div className="rounded-xl border border-slate-800/90 bg-slate-950/65 p-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${
                  isOnline
                    ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.85)]'
                    : isConnecting
                      ? 'animate-pulse bg-amber-400'
                      : 'bg-rose-400'
                }`}
              />
              <span className="truncate text-xs font-semibold text-slate-100">
                {data?.status.botTag ?? 'Linux Store Bot'}
              </span>
            </div>
            <span
              className={`shrink-0 text-[10px] font-semibold uppercase tracking-wider ${
                isOnline
                  ? 'text-emerald-300'
                  : isConnecting
                    ? 'text-amber-300'
                    : 'text-rose-300'
              }`}
            >
              {isOnline ? 'Online' : isConnecting ? 'Sync' : 'Offline'}
            </span>
          </div>
          <div className="mt-2 flex items-center justify-between text-[11px] text-slate-400">
            <span className="font-mono tabular-nums">{guildCount} server</span>
            <span aria-hidden="true" className="text-slate-600">
              ·
            </span>
            <span className="font-mono tabular-nums">
              {data ? formatCompactUptime(data.status.uptimeMs) : '0m 0d'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );

  if (viewMode === 'landing') {
    return (
      <StoreLandingPage
        data={data}
        onOpenDashboard={handleOpenDashboard}
      />
    );
  }

  return (
    <div className="flex min-h-screen text-slate-100">
      {/* Desktop Sticky Sidebar */}
      <aside className="hidden lg:sticky lg:top-0 lg:block lg:h-screen lg:w-[264px] lg:shrink-0 lg:border-r lg:border-slate-800/90 lg:bg-[#061124]/95 lg:backdrop-blur-md">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer Backdrop & Panel */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Menu navigasi panel"
        >
          <div
            className="fixed inset-0 bg-[#020712]/75 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 h-full w-72 max-w-[82vw] border-r border-sky-400/20 bg-[#061124] shadow-2xl">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Sticky Top Command Bar */}
        <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center justify-between gap-4 border-b border-slate-800/85 bg-[#040b18]/85 px-4 backdrop-blur-md sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Buka menu navigasi"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-800 bg-slate-900/70 text-slate-200 transition-colors hover:border-sky-400/40 hover:text-sky-100 lg:hidden"
            >
              <Menu className="h-4.5 w-4.5" />
            </button>

            <div className="flex min-w-0 items-center gap-2 text-xs sm:text-sm">
              <span className="hidden truncate text-slate-400 sm:inline">
                {currentNav.groupTitle}
              </span>
              <ChevronRight className="hidden h-3.5 w-3.5 shrink-0 text-slate-600 sm:inline" />
              <span className="flex min-w-0 items-center gap-2 font-display font-semibold text-sky-50">
                <CurrentIcon className="h-4 w-4 shrink-0 text-sky-400" />
                <span className="truncate whitespace-nowrap">{currentNav.label}</span>
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-4">
            {data && (
              <div className="hidden items-center gap-2 text-xs text-slate-400 md:flex">
                <span>
                  Prefix{' '}
                  <code className="font-mono font-medium text-sky-300">
                    {data.settings.prefix}
                  </code>
                </span>
                <span aria-hidden="true" className="text-slate-600">
                  ·
                </span>
                <span className="font-mono tabular-nums text-slate-300">
                  {activeTicketsCount} tiket
                </span>
                <span aria-hidden="true" className="text-slate-600">
                  ·
                </span>
                <span className="font-mono tabular-nums text-slate-300">
                  {pendingQrisCount} QRIS
                </span>
              </div>
            )}

            <button
              type="button"
              onClick={handleReconnect}
              disabled={reconnecting}
              className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-xl bg-gradient-to-r from-[#0d82e0] to-[#1da1ff] px-4 py-2 text-xs font-semibold text-white shadow-[0_6px_20px_-6px_rgba(29,161,255,0.65)] transition-all duration-150 hover:from-[#1da1ff] hover:to-[#38bdf8] disabled:opacity-55"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${reconnecting ? 'animate-spin' : ''}`}
              />
              {reconnecting ? 'Menyambungkan' : 'Reconnect Bot'}
            </button>
          </div>
        </header>

        {/* Workspace Canvas */}
        <main className="mx-auto w-full max-w-[1380px] flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          {/* Branded Hero on Overview; Streamlined Section Header on Inner Tabs */}
          {activeTab === 'overview' ? (
            <section className="linux-hero-surface relative mb-7 overflow-hidden rounded-2xl border border-sky-400/20 p-5 sm:p-7">
              <div
                aria-hidden="true"
                className="linux-grid-bg pointer-events-none absolute inset-0"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-sky-400/15 blur-3xl"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -bottom-24 left-10 h-52 w-52 rounded-full bg-indigo-600/15 blur-3xl"
              />

              <div className="relative flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
                <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:gap-5">
                  <div className="relative shrink-0">
                    {renderBrandMark('h-20 w-20 sm:h-24 sm:w-24')}
                  </div>
                  <div className="min-w-0">
                    <p className="font-mono text-[11px] font-medium uppercase tracking-[0.16em] text-sky-300/90">
                      Guard Sistem · 24/7 Discord Runtime
                    </p>
                    <h1 className="font-display mt-1 text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
                      {storeName}{' '}
                      <span className="bg-gradient-to-r from-sky-200 via-sky-400 to-indigo-400 bg-clip-text text-transparent">
                        Command Console
                      </span>
                    </h1>
                    <p className="mt-1.5 max-w-2xl text-sm text-slate-300">
                      Pusat kendali tiket, verifikasi QRIS manual, promo voucher, giveaway, level &amp; XP, inviter tracker, moderasi, dan musik dalam satu layar.
                    </p>
                  </div>
                </div>

                {data && (
                  <div className="grid shrink-0 grid-cols-2 gap-x-6 gap-y-4 border-t border-slate-800/80 pt-4 sm:flex sm:items-center sm:divide-x sm:divide-slate-800/90 sm:gap-x-0 sm:border-t-0 sm:pt-0">
                    <div className="sm:pr-6">
                      <div className="text-[11px] font-medium text-slate-400">
                        Server
                      </div>
                      <div className="font-display mt-0.5 text-xl font-bold tabular-nums text-sky-50">
                        {guildCount}
                      </div>
                    </div>
                    <div className="sm:px-6">
                      <div className="text-[11px] font-medium text-slate-400">
                        Tiket Aktif
                      </div>
                      <div className="font-display mt-0.5 text-xl font-bold tabular-nums text-sky-300">
                        {activeTicketsCount}
                      </div>
                    </div>
                    <div className="sm:px-6">
                      <div className="text-[11px] font-medium text-slate-400">
                        QRIS Pending
                      </div>
                      <div className="font-display mt-0.5 text-xl font-bold tabular-nums text-amber-300">
                        {pendingQrisCount}
                      </div>
                    </div>
                    <div className="sm:pl-6">
                      <div className="text-[11px] font-medium text-slate-400">
                        Prefix
                      </div>
                      <div className="font-mono mt-0.5 text-xl font-semibold text-sky-200">
                        {data.settings.prefix}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </section>
          ) : (
            <div className="mb-6 flex flex-col gap-3 border-b border-slate-800/80 pb-5 sm:flex-row sm:items-end sm:justify-between">
              <div className="flex items-start gap-3.5">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-sky-400/25 bg-sky-500/10 text-sky-300">
                  <CurrentIcon className="h-5 w-5" />
                </div>
                <div>
                  <h1 className="font-display text-xl font-bold tracking-tight text-sky-50 sm:text-2xl">
                    {currentNav.label}
                  </h1>
                  <p className="mt-0.5 text-sm text-slate-400">
                    {currentNav.description}
                  </p>
                </div>
              </div>
              {data && (
                <div className="flex items-center gap-2 text-xs text-slate-400 md:hidden">
                  <span>
                    Prefix{' '}
                    <code className="font-mono text-sky-300">
                      {data.settings.prefix}
                    </code>
                  </span>
                  <span aria-hidden="true" className="text-slate-600">
                    ·
                  </span>
                  <span className="font-mono tabular-nums">
                    {activeTicketsCount} tiket aktif
                  </span>
                  <span aria-hidden="true" className="text-slate-600">
                    ·
                  </span>
                  <span className="font-mono tabular-nums">
                    {pendingQrisCount} QRIS pending
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Tab Panel Content */}
          {loading && !data ? (
            <div className="space-y-6">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {[0, 1, 2, 3].map((slot) => (
                  <div
                    key={slot}
                    className="h-28 animate-pulse rounded-2xl border border-slate-800 bg-slate-900/60"
                  />
                ))}
              </div>
              <div className="h-64 animate-pulse rounded-2xl border border-slate-800 bg-slate-900/60" />
            </div>
          ) : fetchError && !data ? (
            <div className="rounded-2xl border border-rose-500/30 bg-rose-500/5 p-6">
              <h2 className="font-display text-base font-semibold text-rose-300">
                Gagal Memuat Panel Kontrol
              </h2>
              <p className="mt-1 text-sm text-slate-300">{fetchError}</p>
              <button
                type="button"
                onClick={() => void fetchStatus()}
                className="mt-4 rounded-xl bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-100 transition-colors hover:bg-slate-700"
              >
                Muat Ulang
              </button>
            </div>
          ) : data ? (
            <div key={activeTab} className="panel-enter">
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
              {activeTab === 'giveaway' && (
                <GiveawayTab status={data.status} onRefresh={fetchStatus} />
              )}
              {activeTab === 'ops' && (
                <OpsCenterTab status={data.status} onRefresh={fetchStatus} />
              )}
              {activeTab === 'toolkit' && (
                <StoreProTab status={data.status} onRefresh={fetchStatus} />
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
            </div>
          ) : null}
        </main>
      </div>
    </div>
  );
}
