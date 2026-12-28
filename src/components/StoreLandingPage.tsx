import { useState, type ComponentType, type MouseEvent } from 'react';
import {
  ArrowRight,
  ArrowUp,
  BadgePercent,
  BarChart3,
  ChevronDown,
  Gift,
  Globe,
  Hash,
  Headphones,
  Layers,
  Lock,
  MessageSquareText,
  Plus,
  QrCode,
  ShieldCheck,
  ShoppingBag,
  Star,
  Ticket,
  Trophy,
  Users,
  Volume2,
  X,
  Zap,
} from 'lucide-react';
import type { DashboardPayload } from '../types';

const LOGO_URL = '/assets/aistudio/logo_store_fc783a12.png';

export type DashboardTabKey =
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

export const DASHBOARD_TAB_SLUGS: Record<DashboardTabKey, string> = {
  overview: '',
  music: 'music',
  store: 'store',
  reports: 'reports',
  promo: 'promo',
  leveling: 'leveling',
  giveaway: 'giveaway',
  ops: 'ops',
  toolkit: 'toolkit',
  moderation: 'moderation',
  commands: 'commands',
  announce: 'announce',
  vercel: 'vercel',
  settings: 'settings',
};

const DASHBOARD_SLUG_ALIASES: Record<string, DashboardTabKey> = {
  overview: 'overview',
  ringkasan: 'overview',
  music: 'music',
  musik: 'music',
  store: 'store',
  toko: 'store',
  tiket: 'store',
  ticket: 'store',
  reports: 'reports',
  laporan: 'reports',
  promo: 'promo',
  voucher: 'promo',
  leveling: 'leveling',
  level: 'leveling',
  xp: 'leveling',
  giveaway: 'giveaway',
  ops: 'ops',
  inviter: 'ops',
  growth: 'ops',
  toolkit: 'toolkit',
  storepro: 'toolkit',
  qris: 'toolkit',
  saldo: 'toolkit',
  antrean: 'toolkit',
  moderation: 'moderation',
  moderasi: 'moderation',
  automod: 'moderation',
  commands: 'commands',
  perintah: 'commands',
  announce: 'announce',
  pengumuman: 'announce',
  vercel: 'vercel',
  settings: 'settings',
  pengaturan: 'settings',
};

export function getDashboardPath(tab: DashboardTabKey = 'overview'): string {
  const slug = DASHBOARD_TAB_SLUGS[tab];
  return slug ? `/dashboard/${slug}` : '/dashboard';
}

export function parseAppRoute(
  pathname: string,
  hash = ''
): { viewMode: 'landing' | 'dashboard'; tab: DashboardTabKey } {
  const cleanPath = (pathname || '/').replace(/\/+$/, '').toLowerCase() || '/';
  if (cleanPath === '/dashboard') {
    return { viewMode: 'dashboard', tab: 'overview' };
  }
  if (cleanPath.startsWith('/dashboard/')) {
    const seg = cleanPath.slice('/dashboard/'.length).split('/')[0] ?? '';
    return { viewMode: 'dashboard', tab: DASHBOARD_SLUG_ALIASES[seg] ?? 'overview' };
  }
  const cleanHash = (hash || '').replace(/^#\/?/, '').toLowerCase();
  if (cleanHash === 'dashboard') {
    return { viewMode: 'dashboard', tab: 'overview' };
  }
  if (cleanHash.startsWith('dashboard/')) {
    const seg = cleanHash.slice('dashboard/'.length).split('/')[0] ?? '';
    return { viewMode: 'dashboard', tab: DASHBOARD_SLUG_ALIASES[seg] ?? 'overview' };
  }
  return { viewMode: 'landing', tab: 'overview' };
}

interface StoreLandingPageProps {
  data: DashboardPayload | null;
  onOpenDashboard: (tab?: DashboardTabKey) => void;
}

interface PreviewProduct {
  id: string;
  label: string;
  price: string;
  eta: string;
  note: string;
}

const PREVIEW_PRODUCTS: PreviewProduct[] = [
  {
    id: 'rbx-100',
    label: '100 Robux · RBXI-001',
    price: 'Rp 20.000',
    eta: '5–15 menit setelah ACC',
    note: 'Cocok untuk top-up harian & aksesoris avatar.',
  },
  {
    id: 'rbx-500',
    label: '500 Robux · RBXI-005',
    price: 'Rp 95.000',
    eta: '5–15 menit setelah ACC',
    note: 'Paling sering dipilih · bisa digabung voucher promo.',
  },
  {
    id: 'rbx-1000',
    label: '1.000 Robux · RBXI-010',
    price: 'Rp 185.000',
    eta: 'Prioritas antrean seller',
    note: 'Hemat lebih besar + bonus poin loyalitas & XP.',
  },
];

const PREVIEW_ACTIONS = [
  { id: 'none', label: 'Tanpa voucher promo', discount: 0 },
  { id: 'grand', label: 'Kode: GRANDOPENING (-Rp 2.000)', discount: 2000 },
  { id: 'loyal', label: 'Tukar Poin Level (-Rp 5.000)', discount: 5000 },
];

interface FeatureCardItem {
  title: string;
  description: string;
  icon: ComponentType<{ className?: string }>;
  variant: 'frost' | 'cobalt';
  tab: DashboardTabKey;
}

const FEATURE_CARDS: FeatureCardItem[] = [
  {
    title: 'Katalog Global',
    description:
      'Simpan daftar produk sekali di server pusat, lalu kirim langsung ke server atau channel mana saja.',
    icon: Globe,
    variant: 'frost',
    tab: 'store',
  },
  {
    title: 'Tiket & QRIS',
    description:
      'Alur order rapi dari buka tiket, tampil QRIS otomatis, upload bukti bayar, sampai verifikasi admin.',
    icon: QrCode,
    variant: 'frost',
    tab: 'store',
  },
  {
    title: 'Promo Berkuota',
    description:
      'Kode voucher dengan batas kuota yang otomatis mengedit jumlah sisa pemakaian di pesan Discord.',
    icon: BadgePercent,
    variant: 'frost',
    tab: 'promo',
  },
  {
    title: 'DM Order Seller',
    description:
      'Notifikasi DM langsung ke penjual saat ada pembelian baru lengkap dengan produk, nominal, dan link tiket.',
    icon: MessageSquareText,
    variant: 'frost',
    tab: 'reports',
  },
  {
    title: 'Giveaway Adil',
    description:
      'Undian berbobot otomatis dengan bonus tiket dari Level, Riwayat Order, Invite, plus bukti hash SHA-256.',
    icon: Gift,
    variant: 'cobalt',
    tab: 'giveaway',
  },
  {
    title: 'Level & XP Role',
    description:
      'Aktif chat, kirim gambar, reaction, atau voice untuk mengumpulkan XP dan klaim 5 tier role otomatis.',
    icon: Trophy,
    variant: 'cobalt',
    tab: 'leveling',
  },
  {
    title: 'Inviter Tracker',
    description:
      'Catat otomatis siapa pengundang member baru dengan template elegan yang bisa diedit kapan saja.',
    icon: Users,
    variant: 'cobalt',
    tab: 'ops',
  },
  {
    title: 'Flash Sale & Garansi',
    description:
      'Jadwalkan promo kilat otomatis, pengingat tiket anti-spam, klaim garansi, dan backup konfigurasi.',
    icon: Zap,
    variant: 'cobalt',
    tab: 'ops',
  },
  {
    title: 'Rating Otomatis',
    description:
      'Setelah produk di-ACC, pembeli otomatis mendapat tombol rating bintang yang diteruskan ke channel feedback.',
    icon: Star,
    variant: 'frost',
    tab: 'reports',
  },
  {
    title: 'Analitik Toko',
    description:
      'Pantau produk terlaris, jam ramai transaksi, performa promo, dan rekap penjualan dalam format CSV.',
    icon: BarChart3,
    variant: 'frost',
    tab: 'ops',
  },
  {
    title: 'AutoMod & Musik',
    description:
      'Lindungi server dari phishing/spam link serta putar musik voice 24/7 dalam satu bot yang sama.',
    icon: Headphones,
    variant: 'cobalt',
    tab: 'music',
  },
  {
    title: 'Akses Per Role',
    description:
      'Batasi perintah admin, seller, dan anggota biasa di tiap server agar keamanan operasional tetap terjaga.',
    icon: Lock,
    variant: 'cobalt',
    tab: 'commands',
  },
];

interface FaqItem {
  question: string;
  answer: string;
}

const FAQ_ITEMS: FaqItem[] = [
  {
    question: 'Bagaimana cara order Robux di Linux Store?',
    answer:
      'Masuk ke server Discord Linux Store, pilih produk dari panel katalog, lalu klik tombol Beli. Bot otomatis membuka tiket privat, menampilkan rincian nominal & QRIS resmi, dan memproses pesanan setelah bukti pembayaran diverifikasi seller.',
  },
  {
    question: 'Metode pembayaran apa saja yang didukung?',
    answer:
      'Pembayaran utama menggunakan QRIS resmi (bisa discan dari seluruh e-wallet dan mobile banking) dengan sistem verifikasi manual di dalam tiket agar transaksi aman dan tercatat rapi.',
  },
  {
    question: 'Apakah katalog produk bisa dipakai di banyak server sekaligus?',
    answer:
      'Bisa. Produk yang disimpan di Katalog Global dapat langsung dipublikasikan ke server atau channel mana pun yang diikuti bot tanpa perlu mengetik ulang dari awal.',
  },
  {
    question: 'Bagaimana cara kerja Promo Berkuota, Level XP, dan Giveaway Adil?',
    answer:
      'Setiap voucher yang dipakai di tiket otomatis memperbarui angka kuota tersisa di pesan promo. Aktivitas chat, foto, reaction, dan voice memberi XP menuju 5 tier role otomatis. Giveaway memakai sistem tiket berbobot yang transparan dan bisa diverifikasi ulang.',
  },
  {
    question: 'Bagaimana jika ada kendala pada pesanan atau keamanan server?',
    answer:
      'Tersedia tiket klaim garansi dengan bukti transaksi, AutoMod anti-phishing & anti-spam, serta notifikasi langsung ke seller/admin. Seluruh transaksi resmi hanya berlangsung melalui sistem tiket dan QRIS bot.',
  },
];

function parseRupiahNumber(label: string): number {
  const digits = label.replace(/[^\d]/g, '');
  return Number(digits) || 0;
}

function formatRupiahSimple(value: number): string {
  return `Rp ${Math.max(0, value).toLocaleString('id-ID')}`;
}

export function StoreLandingPage({
  data,
  onOpenDashboard,
}: StoreLandingPageProps) {
  const [logoFailed, setLogoFailed] = useState(false);
  const [selectedProductId, setSelectedProductId] = useState<string>(PREVIEW_PRODUCTS[0].id);
  const [selectedActionId, setSelectedActionId] = useState<string>('none');
  const [previewResponse, setPreviewResponse] = useState<string | null>(null);
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);

  const selectedProduct =
    PREVIEW_PRODUCTS.find((p) => p.id === selectedProductId) ?? PREVIEW_PRODUCTS[0];
  const selectedAction =
    PREVIEW_ACTIONS.find((a) => a.id === selectedActionId) ?? PREVIEW_ACTIONS[0];
  const finalPrice = Math.max(
    0,
    parseRupiahNumber(selectedProduct.price) - selectedAction.discount
  );

  const isOnline = data?.status.state === 'online';
  const guildCount = data?.status.guildCount ?? 0;
  const slashCount = data?.status.slashCommandsRegistered ?? 55;
  const storeName = data?.settings.storeName ?? 'Linux Store';

  const scrollToSection = (id: string) => {
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleDashboardLinkClick = (
    event: MouseEvent<HTMLAnchorElement>,
    tab: DashboardTabKey = 'overview'
  ) => {
    if (
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }
    event.preventDefault();
    onOpenDashboard(tab);
  };

  const renderLogo = (sizeClass: string) =>
    logoFailed ? (
      <div
        className={`${sizeClass} flex shrink-0 items-center justify-center rounded-2xl border border-sky-400/40 bg-sky-500/15 font-display text-2xl font-extrabold text-sky-100`}
      >
        LS
      </div>
    ) : (
      <img
        src={LOGO_URL}
        alt={`Logo ${storeName}`}
        referrerPolicy="no-referrer"
        onError={() => setLogoFailed(true)}
        className={`${sizeClass} shrink-0 object-contain logo-frost-glow`}
      />
    );

  return (
    <div className="min-h-screen bg-[#040B18] text-slate-100">
      {/* Top Navigation Bar — Exact 3-Zone Contract in Linux Store Midnight Navy */}
      <header className="sticky top-0 z-40 border-b border-sky-400/15 bg-[#040B18]/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-8 px-5 sm:px-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <a
            href="#beranda"
            onClick={(e) => {
              e.preventDefault();
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="font-display shrink-0 whitespace-nowrap text-lg font-extrabold tracking-wide text-sky-50"
          >
            {storeName.toUpperCase()}
          </a>

          {/* Zone 2: 4 single-line text links */}
          <nav
            aria-label="Navigasi halaman utama"
            className="hidden items-center gap-7 text-sm font-medium text-slate-300 md:flex"
          >
            <button
              type="button"
              onClick={() => scrollToSection('interface')}
              className="shrink-0 whitespace-nowrap transition-colors hover:text-sky-300"
            >
              Interface
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('alur')}
              className="shrink-0 whitespace-nowrap transition-colors hover:text-sky-300"
            >
              Alur Order
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('fitur')}
              className="shrink-0 whitespace-nowrap transition-colors hover:text-sky-300"
            >
              Fitur
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('faq')}
              className="shrink-0 whitespace-nowrap transition-colors hover:text-sky-300"
            >
              FAQ
            </button>
          </nav>

          {/* Zone 3: Single primary action */}
          <a
            href={getDashboardPath('overview')}
            onClick={(e) => handleDashboardLinkClick(e, 'overview')}
            className="shrink-0 whitespace-nowrap rounded-lg bg-gradient-to-r from-[#0d82e0] to-[#1da1ff] px-4 py-2 text-xs font-bold text-white shadow-[0_6px_18px_-6px_rgba(29,161,255,0.7)] transition-all hover:from-[#1da1ff] hover:to-[#38bdf8]"
          >
            Dashboard
          </a>
        </div>
      </header>

      {/* Hero Section — Shield Logo Midnight Navy & Electric Frost Cyan */}
      <section
        id="beranda"
        className="relative overflow-hidden border-b border-sky-400/15 bg-gradient-to-br from-[#040B18] via-[#081A38] to-[#0A2B5E]"
      >
        <div
          aria-hidden="true"
          className="linux-grid-bg pointer-events-none absolute inset-0 opacity-80"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-20 top-0 h-[420px] w-[420px] rounded-full bg-sky-400/20 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-24 left-10 h-72 w-72 rounded-full bg-[#0d82e0]/20 blur-3xl"
        />

        <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-5 py-16 sm:px-8 md:grid-cols-12 md:py-24">
          <div className="md:col-span-7">
            <h1 className="font-display text-balance text-5xl font-extrabold tracking-tight text-white sm:text-6xl">
              {storeName.split(' ')[0]}{' '}
              <span className="bg-gradient-to-r from-sky-200 via-sky-400 to-[#1da1ff] bg-clip-text text-transparent">
                {storeName.split(' ').slice(1).join(' ') || 'Store'}
              </span>
            </h1>
            <p className="mt-4 max-w-xl text-balance text-xl font-semibold leading-snug text-sky-50 sm:text-2xl">
              Top-Up Robux Cepat, Legal &amp; Sistem Toko Discord Otomatis 24/7
            </p>
            <p className="mt-5 max-w-xl text-[15px] leading-relaxed text-slate-300">
              Kelola katalog lintas server, tiket order dengan QRIS manual, voucher promo berkuota otomatis, giveaway adil, level XP, inviter tracker, hingga garansi dalam satu bot Discord.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <a
                href={getDashboardPath('overview')}
                onClick={(e) => handleDashboardLinkClick(e, 'overview')}
                className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-xl bg-gradient-to-r from-[#0d82e0] to-[#38bdf8] px-5 py-2.5 text-sm font-bold text-white shadow-[0_10px_28px_-10px_rgba(56,189,248,0.75)] transition-transform duration-150 hover:-translate-y-0.5 hover:from-[#1da1ff] hover:to-[#7dd3fc]"
              >
                <ShoppingBag className="h-4 w-4" />
                Buka Dashboard
              </a>
              <button
                type="button"
                onClick={() => scrollToSection('alur')}
                className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-xl border border-sky-300/35 bg-sky-500/10 px-5 py-2.5 text-sm font-semibold text-sky-100 transition-colors hover:border-sky-300/60 hover:bg-sky-500/20"
              >
                Lihat Alur Order
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-8 flex flex-wrap items-center gap-x-3 gap-y-2 text-xs font-medium text-slate-300">
              <span>Tiket &amp; QRIS Resmi</span>
              <span aria-hidden="true" className="text-sky-400/60">
                ·
              </span>
              <span>Katalog Lintas Server</span>
              <span aria-hidden="true" className="text-sky-400/60">
                ·
              </span>
              <span>Auto-Guard 24 Jam</span>
            </div>
          </div>

          {/* Right Column: Shield-Framed Logo Showcase + Honest Live Stats */}
          <div className="flex flex-col items-center justify-center md:col-span-5">
            <div className="relative flex flex-col items-center rounded-3xl border border-sky-400/25 bg-[#06152c]/70 px-10 py-8 shadow-[0_24px_60px_-20px_rgba(2,12,28,0.95)] backdrop-blur-sm">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 rounded-3xl bg-gradient-to-b from-sky-400/10 via-transparent to-indigo-600/10"
              />
              <div className="relative">
                {renderLogo('h-44 w-44 sm:h-52 sm:w-52 transition-transform duration-300 hover:scale-105')}
              </div>
              <div className="relative mt-4 text-center">
                <div className="font-display text-4xl font-extrabold tabular-nums tracking-tight text-sky-50 sm:text-5xl">
                  {isOnline && guildCount > 0 ? `${guildCount} Server` : '24/7'}
                </div>
                <div className="mt-1 text-sm font-semibold text-sky-300">
                  {isOnline && guildCount > 0
                    ? `${slashCount} perintah aktif · Online`
                    : 'Sistem toko Discord otomatis'}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* INTERFACE Showcase Section */}
      <section
        id="interface"
        className="border-b border-sky-400/10 bg-[#061124] py-20 sm:py-24"
      >
        <div className="mx-auto max-w-6xl px-5 sm:px-8">
          <h2 className="font-display text-center text-4xl font-extrabold uppercase tracking-wide text-sky-300 sm:text-5xl">
            Interface
          </h2>

          <div className="mt-14 grid items-center gap-12 lg:grid-cols-12">
            <div className="lg:col-span-5">
              <p className="text-sm font-semibold text-sky-400">
                Di dalam setiap server
              </p>
              <h3 className="font-display mt-2 text-balance text-3xl font-extrabold leading-tight text-sky-50">
                Pembeli &amp; seller atur transaksi lewat satu panel
              </h3>
              <p className="mt-4 text-[15px] leading-relaxed text-slate-300">
                Pilih nominal Robux, pasang kode voucher berkuota, buka tiket privat, hingga cek garansi langsung dari menu dropdown Discord tanpa menghafal perintah rumit.
              </p>
              <p className="mt-3 text-xs text-slate-400">
                Coba simulasikan pilihan produk dan promo di panel Discord sebelah kanan.
              </p>
            </div>

            {/* Interactive Discord Embed Simulator */}
            <div className="lg:col-span-7">
              <div className="overflow-hidden rounded-2xl border border-sky-400/20 bg-[#0B1B36] p-5 shadow-2xl sm:p-6">
                <div className="flex items-start gap-3">
                  {renderLogo('h-10 w-10')}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-sky-300">
                        {storeName} Bot
                      </span>
                      <span className="rounded bg-[#0d82e0] px-1.5 py-0.5 text-[10px] font-bold uppercase text-white">
                        APP
                      </span>
                    </div>

                    <div className="mt-2 rounded-xl border border-sky-400/30 bg-[#071326] p-4">
                      <div className="flex items-center gap-2 text-sm font-bold text-white">
                        <ShoppingBag className="h-4 w-4 text-sky-300" />
                        <span>Panel Order · {storeName}</span>
                      </div>
                      <ul className="mt-2.5 space-y-1 text-xs text-slate-300">
                        <li>• Pilih paket &amp; promo melalui dropdown di bawah</li>
                        <li>
                          • Total estimasi:{' '}
                          <span className="font-mono font-semibold text-sky-300 tabular-nums">
                            {formatRupiahSimple(finalPrice)}
                          </span>{' '}
                          <span className="text-slate-400">
                            ({selectedProduct.eta})
                          </span>
                        </li>
                        <li className="text-slate-400">• {selectedProduct.note}</li>
                      </ul>

                      <div className="mt-4 space-y-3 border-t border-slate-800/90 pt-4">
                        <div>
                          <label
                            htmlFor="preview-product"
                            className="mb-1.5 block text-[11px] font-semibold text-slate-300"
                          >
                            Pilih Paket Robux
                          </label>
                          <div className="relative">
                            <select
                              id="preview-product"
                              value={selectedProductId}
                              onChange={(e) => {
                                setSelectedProductId(e.target.value);
                                setPreviewResponse(null);
                              }}
                              className="w-full appearance-none rounded-lg border border-slate-700 bg-[#040b18] px-3 py-2 pr-8 text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
                            >
                              {PREVIEW_PRODUCTS.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.label} — {p.price}
                                </option>
                              ))}
                            </select>
                            <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                          </div>
                        </div>

                        <div>
                          <label
                            htmlFor="preview-action"
                            className="mb-1.5 block text-[11px] font-semibold text-slate-300"
                          >
                            Promo &amp; Voucher
                          </label>
                          <div className="relative">
                            <select
                              id="preview-action"
                              value={selectedActionId}
                              onChange={(e) => {
                                setSelectedActionId(e.target.value);
                                setPreviewResponse(null);
                              }}
                              className="w-full appearance-none rounded-lg border border-slate-700 bg-[#040b18] px-3 py-2 pr-8 text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
                            >
                              {PREVIEW_ACTIONS.map((a) => (
                                <option key={a.id} value={a.id}>
                                  {a.label}
                                </option>
                              ))}
                            </select>
                            <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewResponse(
                            `Tiket simulasi siap dibuka untuk ${selectedProduct.label} (${formatRupiahSimple(finalPrice)}). Seller langsung menerima DM notifikasi pesanan baru.`
                          )
                        }
                        className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#0d82e0] px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#1da1ff]"
                      >
                        <Ticket className="h-3.5 w-3.5" />
                        Buka Tiket Order
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewResponse(
                            'Contoh promo aktif: GRANDOPENING · potongan Rp 2.000 · kuota otomatis diperbarui setiap ada pemakaian.'
                          )
                        }
                        className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-500"
                      >
                        <BadgePercent className="h-3.5 w-3.5" />
                        Cek Promo
                      </button>
                      <a
                        href={getDashboardPath('store')}
                        onClick={(e) => handleDashboardLinkClick(e, 'store')}
                        className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-700 bg-[#081529] px-3.5 py-1.5 text-xs font-semibold text-slate-100 transition-colors hover:border-sky-400/50 hover:text-sky-100"
                      >
                        Atur di Dashboard
                        <ArrowRight className="h-3.5 w-3.5" />
                      </a>
                    </div>

                    {previewResponse && (
                      <div className="mt-3 rounded-lg border border-sky-400/30 bg-[#040b18] px-3 py-2 text-xs text-sky-100">
                        {previewResponse}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* SETUPS / 3 Alur Utama Toko */}
      <section id="alur" className="border-b border-sky-400/10 bg-[#040B18] py-20 sm:py-24">
        <div className="mx-auto max-w-6xl px-5 sm:px-8">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-sm font-semibold text-sky-400">Alur Toko</p>
            <h2 className="font-display mt-2 text-balance text-3xl font-extrabold text-sky-50 sm:text-4xl">
              Tiga langkah rapi dari order sampai garansi
            </h2>
            <p className="mt-3 text-sm text-slate-300 sm:text-[15px]">
              Dirancang agar pembeli tidak bingung, seller tidak ketinggalan pesanan, dan semua riwayat tersimpan rapi di server Discord kamu.
            </p>
          </div>

          <div className="mt-16 space-y-20">
            {/* Step 01 */}
            <div className="grid items-center gap-10 md:grid-cols-12">
              <div className="md:col-span-6">
                <div className="overflow-hidden rounded-2xl border border-sky-400/20 bg-[#081529] p-5 shadow-xl">
                  <div className="flex items-center justify-between border-b border-slate-800/90 pb-3">
                    <span className="font-display text-sm font-bold text-sky-50">
                      {storeName}
                    </span>
                    <span className="text-[11px] text-sky-300">
                      Katalog Global
                    </span>
                  </div>
                  <div className="mt-3 space-y-1.5 text-xs text-slate-300">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                      Toko &amp; Pricelist
                    </div>
                    <div className="flex items-center justify-between rounded-lg bg-sky-500/10 px-3 py-2 text-sky-50">
                      <span className="flex items-center gap-2">
                        <Hash className="h-3.5 w-3.5 text-sky-400" />
                        katalog-robux
                      </span>
                      <span className="font-mono text-[10px] text-sky-300">
                        Lintas Server
                      </span>
                    </div>
                    <div className="flex items-center gap-2 rounded-lg px-3 py-1.5 text-slate-400">
                      <Hash className="h-3.5 w-3.5" />
                      promo-voucher
                    </div>
                    <div className="flex items-center justify-between rounded-lg border border-sky-400/25 bg-[#0d82e0]/20 px-3 py-2 text-sky-100">
                      <span className="flex items-center gap-2">
                        <Lock className="h-3.5 w-3.5 text-sky-300" />
                        order-linuxstore-01
                      </span>
                      <span className="text-[10px] font-semibold text-sky-300">
                        Privat
                      </span>
                    </div>
                  </div>
                </div>
              </div>
              <div className="md:col-span-6">
                <div className="font-mono text-sm font-bold text-sky-400">01.</div>
                <h3 className="font-display mt-1.5 text-2xl font-extrabold text-sky-50 sm:text-3xl">
                  Buka Tiket &amp; Katalog Global
                </h3>
                <p className="mt-3 text-[15px] leading-relaxed text-slate-300">
                  Simpan produk satu kali di Katalog Global lalu kirim ke server mana pun yang bot ikuti. Saat pembeli menekan tombol Beli, channel tiket privat otomatis terbuat lengkap dengan penanggung jawab seller.
                </p>
              </div>
            </div>

            {/* Step 02 */}
            <div className="grid items-center gap-10 md:grid-cols-12">
              <div className="order-2 md:order-1 md:col-span-6">
                <div className="font-mono text-sm font-bold text-sky-400">02.</div>
                <h3 className="font-display mt-1.5 text-2xl font-extrabold text-sky-200 sm:text-3xl">
                  QRIS Manual &amp; Promo Berkuota
                </h3>
                <p className="mt-3 text-[15px] leading-relaxed text-slate-300">
                  Pembeli scan QRIS resmi, pakai kode promo jika memenuhi syarat, lalu kirim bukti bayar. Sisa kuota voucher langsung diperbarui otomatis di channel promo, dan penjual menerima notifikasi DM pesanan baru.
                </p>
              </div>
              <div className="order-1 md:order-2 md:col-span-6">
                <div className="overflow-hidden rounded-2xl border border-sky-400/20 bg-[#081529] p-5 shadow-xl">
                  <div className="flex items-center justify-between border-b border-slate-800/90 pb-3">
                    <span className="font-display text-sm font-bold text-sky-50">
                      Verifikasi Pembayaran
                    </span>
                    <span className="font-mono text-[11px] text-sky-300 tabular-nums">
                      0/10 kuota
                    </span>
                  </div>
                  <div className="mt-3 space-y-2 text-xs text-slate-300">
                    <div className="flex items-center justify-between rounded-lg bg-[#040b18]/80 px-3 py-2">
                      <span>Subtotal Produk</span>
                      <span className="font-mono tabular-nums text-white">
                        Rp 20.000
                      </span>
                    </div>
                    <div className="flex items-center justify-between rounded-lg bg-emerald-500/10 px-3 py-2 text-emerald-200">
                      <span>Voucher GRANDOPENING</span>
                      <span className="font-mono tabular-nums">-Rp 2.000</span>
                    </div>
                    <div className="flex items-center justify-between rounded-lg border border-sky-400/35 bg-sky-500/15 px-3 py-2.5 font-semibold text-white">
                      <span>Total Transfer QRIS</span>
                      <span className="font-mono tabular-nums text-sky-200">
                        Rp 18.000
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Step 03 */}
            <div className="grid items-center gap-10 md:grid-cols-12">
              <div className="md:col-span-6">
                <div className="overflow-hidden rounded-2xl border border-sky-400/20 bg-[#081529] p-5 shadow-xl">
                  <div className="flex items-center justify-between border-b border-slate-800/90 pb-3">
                    <span className="font-display text-sm font-bold text-sky-50">
                      Komunitas &amp; Garansi
                    </span>
                    <span className="text-[11px] text-emerald-300">
                      Otomatis
                    </span>
                  </div>
                  <div className="mt-3 space-y-1.5 text-xs text-slate-300">
                    <div className="flex items-center gap-2 rounded-lg bg-sky-500/10 px-3 py-2 text-sky-50">
                      <Star className="h-3.5 w-3.5 text-sky-300" />
                      rating-pembeli
                    </div>
                    <div className="flex items-center gap-2 rounded-lg px-3 py-1.5 text-slate-300">
                      <ShieldCheck className="h-3.5 w-3.5 text-sky-400" />
                      klaim-garansi
                    </div>
                    <div className="flex items-center gap-2 rounded-lg px-3 py-1.5 text-slate-300">
                      <Gift className="h-3.5 w-3.5 text-sky-300" />
                      giveaway-event
                    </div>
                    <div className="flex items-center gap-2 rounded-lg px-3 py-1.5 text-slate-400">
                      <Volume2 className="h-3.5 w-3.5" />
                      voice-musik-24-7
                    </div>
                  </div>
                </div>
              </div>
              <div className="md:col-span-6">
                <div className="font-mono text-sm font-bold text-sky-400">03.</div>
                <h3 className="font-display mt-1.5 text-2xl font-extrabold text-sky-200 sm:text-3xl">
                  ACC, Rating &amp; Retensi Member
                </h3>
                <p className="mt-3 text-[15px] leading-relaxed text-slate-300">
                  Begitu produk di-ACC, bot langsung mengirim tombol rating ke channel testimoni resmi, menambahkan poin loyalitas &amp; XP member, serta menyediakan tiket klaim garansi bila sewaktu-waktu dibutuhkan.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Feature Controls Grid — Alternating Ice-Frost & Shield Cobalt Cards */}
      <section id="fitur" className="border-b border-sky-400/10 bg-[#061124] py-20 sm:py-24">
        <div className="mx-auto max-w-6xl px-5 sm:px-8">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-sm font-semibold text-sky-400">Fitur Lengkap</p>
            <h2 className="font-display mt-2 text-3xl font-extrabold text-sky-50 sm:text-4xl">
              Semua alat operasional toko &amp; komunitas
            </h2>
            <p className="mt-3 text-sm text-slate-300 sm:text-[15px]">
              Klik kartu mana saja untuk langsung membuka pengaturannya di Command Console.
            </p>
          </div>

          <div className="mt-10 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {FEATURE_CARDS.map((card) => {
              const Icon = card.icon;
              const isCobalt = card.variant === 'cobalt';
              return (
                <a
                  key={card.title}
                  href={getDashboardPath(card.tab)}
                  onClick={(e) => handleDashboardLinkClick(e, card.tab)}
                  className={`group flex h-full flex-col rounded-2xl border p-5 text-left transition-all duration-150 hover:-translate-y-0.5 ${
                    isCobalt
                      ? 'border-sky-400/35 bg-gradient-to-br from-[#0d4a96] via-[#0b356e] to-[#081d3f] text-sky-50 hover:border-sky-300/65'
                      : 'border-sky-100 bg-[#EEF7FF] text-[#07162E] hover:bg-white'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <span
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                        isCobalt
                          ? 'bg-sky-400/20 text-sky-200 ring-1 ring-sky-300/35'
                          : 'bg-[#0d82e0] text-white'
                      }`}
                    >
                      <Icon className="h-4.5 w-4.5" />
                    </span>
                    <span className="font-display text-base font-extrabold leading-tight">
                      {card.title}
                    </span>
                  </div>
                  <p
                    className={`mt-3 text-[13px] leading-relaxed ${
                      isCobalt ? 'text-sky-100/85' : 'text-slate-600'
                    }`}
                  >
                    {card.description}
                  </p>
                </a>
              );
            })}
          </div>
        </div>
      </section>

      {/* FAQ Section */}
      <section id="faq" className="border-b border-sky-400/10 bg-[#040B18] py-20 sm:py-24">
        <div className="mx-auto max-w-3xl px-5 sm:px-8">
          <div className="text-center">
            <p className="text-sm font-semibold text-sky-400">FAQ</p>
            <h2 className="font-display mt-2 text-3xl font-extrabold text-sky-50 sm:text-4xl">
              Pertanyaan Umum
            </h2>
            <p className="mt-3 text-sm text-slate-300">
              Hal yang paling sering ditanyakan seputar pemesanan dan fitur bot {storeName}.
            </p>
          </div>

          <div className="mt-10 space-y-3">
            {FAQ_ITEMS.map((item, idx) => {
              const isOpen = openFaqIndex === idx;
              return (
                <div
                  key={item.question}
                  className="overflow-hidden rounded-xl border border-slate-800/90 bg-[#081529]"
                >
                  <button
                    type="button"
                    onClick={() => setOpenFaqIndex(isOpen ? null : idx)}
                    aria-expanded={isOpen}
                    className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left transition-colors hover:bg-sky-500/[0.05]"
                  >
                    <span className="font-display text-sm font-bold text-sky-100 sm:text-base">
                      {item.question}
                    </span>
                    <span className="shrink-0 text-sky-300">
                      {isOpen ? (
                        <X className="h-4 w-4" />
                      ) : (
                        <Plus className="h-4 w-4" />
                      )}
                    </span>
                  </button>
                  {isOpen && (
                    <div className="border-t border-slate-800/80 px-5 py-4 text-sm leading-relaxed text-slate-300">
                      {item.answer}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="linux-hero-surface mt-12 rounded-2xl border border-sky-400/25 p-6 text-center sm:p-8">
            <h3 className="font-display text-xl font-extrabold text-white sm:text-2xl">
              Siap kelola toko langsung dari panel?
            </h3>
            <p className="mt-2 text-sm text-slate-300">
              Buka Command Console untuk mengatur katalog, tiket, QRIS, promo, giveaway, level XP, dan koneksi server.
            </p>
            <a
              href={getDashboardPath('overview')}
              onClick={(e) => handleDashboardLinkClick(e, 'overview')}
              className="mt-5 inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#0d82e0] to-[#38bdf8] px-6 py-2.5 text-sm font-bold text-white shadow-[0_8px_24px_-8px_rgba(56,189,248,0.7)] transition-all hover:from-[#1da1ff] hover:to-[#7dd3fc]"
            >
              <Layers className="h-4 w-4" />
              Buka Dashboard {storeName}
            </a>
          </div>
        </div>
      </section>

      {/* Multi-Column Footer */}
      <footer className="bg-[#030812] py-14">
        <div className="mx-auto max-w-6xl px-5 sm:px-8">
          <div className="grid grid-cols-2 gap-10 md:grid-cols-5">
            <div className="col-span-2 md:col-span-1">
              <div className="flex items-center gap-2.5">
                {renderLogo('h-10 w-10')}
                <span className="font-display text-base font-extrabold tracking-wide text-sky-50">
                  {storeName.toUpperCase()}
                </span>
              </div>
              <p className="mt-3 text-xs leading-relaxed text-slate-400">
                Bot &amp; panel toko Discord 24/7 untuk top-up Robux, tiket QRIS, promo berkuota, giveaway adil, dan manajemen komunitas.
              </p>
            </div>

            <div>
              <h4 className="font-display text-xs font-bold uppercase tracking-wider text-sky-100">
                {storeName}
              </h4>
              <ul className="mt-3 space-y-2 text-xs text-slate-400">
                <li>
                  <a
                    href="/"
                    onClick={(e) => {
                      e.preventDefault();
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className="hover:text-sky-300"
                  >
                    Beranda
                  </a>
                </li>
                <li>
                  <a
                    href={getDashboardPath('overview')}
                    onClick={(e) => handleDashboardLinkClick(e, 'overview')}
                    className="hover:text-sky-300"
                  >
                    Dashboard
                  </a>
                </li>
                <li>
                  <a
                    href={getDashboardPath('store')}
                    onClick={(e) => handleDashboardLinkClick(e, 'store')}
                    className="hover:text-sky-300"
                  >
                    Katalog &amp; Tiket
                  </a>
                </li>
                <li>
                  <a
                    href={getDashboardPath('giveaway')}
                    onClick={(e) => handleDashboardLinkClick(e, 'giveaway')}
                    className="hover:text-sky-300"
                  >
                    Giveaway
                  </a>
                </li>
              </ul>
            </div>

            <div>
              <h4 className="font-display text-xs font-bold uppercase tracking-wider text-sky-100">
                Fitur
              </h4>
              <ul className="mt-3 space-y-2 text-xs text-slate-400">
                <li>
                  <a
                    href={getDashboardPath('promo')}
                    onClick={(e) => handleDashboardLinkClick(e, 'promo')}
                    className="hover:text-sky-300"
                  >
                    Promo &amp; Voucher
                  </a>
                </li>
                <li>
                  <a
                    href={getDashboardPath('leveling')}
                    onClick={(e) => handleDashboardLinkClick(e, 'leveling')}
                    className="hover:text-sky-300"
                  >
                    Level &amp; XP
                  </a>
                </li>
                <li>
                  <a
                    href={getDashboardPath('ops')}
                    onClick={(e) => handleDashboardLinkClick(e, 'ops')}
                    className="hover:text-sky-300"
                  >
                    Inviter Tracker
                  </a>
                </li>
                <li>
                  <a
                    href={getDashboardPath('moderation')}
                    onClick={(e) => handleDashboardLinkClick(e, 'moderation')}
                    className="hover:text-sky-300"
                  >
                    AutoMod &amp; Moderasi
                  </a>
                </li>
              </ul>
            </div>

            <div>
              <h4 className="font-display text-xs font-bold uppercase tracking-wider text-sky-100">
                Bantuan
              </h4>
              <ul className="mt-3 space-y-2 text-xs text-slate-400">
                <li>
                  <button
                    type="button"
                    onClick={() => scrollToSection('alur')}
                    className="hover:text-sky-300"
                  >
                    Cara Order
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => scrollToSection('faq')}
                    className="hover:text-sky-300"
                  >
                    FAQ
                  </button>
                </li>
                <li>
                  <a
                    href={getDashboardPath('vercel')}
                    onClick={(e) => handleDashboardLinkClick(e, 'vercel')}
                    className="hover:text-sky-300"
                  >
                    Koneksi Vercel
                  </a>
                </li>
              </ul>
            </div>

            <div>
              <h4 className="font-display text-xs font-bold uppercase tracking-wider text-sky-100">
                Keamanan
              </h4>
              <ul className="mt-3 space-y-2 text-xs text-slate-400">
                <li>Transaksi Resmi Tiket</li>
                <li>Verifikasi QRIS Manual</li>
                <li>Garansi &amp; Backup Data</li>
              </ul>
            </div>
          </div>

          <div className="mt-12 flex flex-wrap items-center justify-between gap-4 border-t border-slate-800/80 pt-6 text-xs text-slate-400">
            <span>© {new Date().getFullYear()} {storeName}. Semua hak dilindungi.</span>
            <button
              type="button"
              onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
              aria-label="Kembali ke atas"
              className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-sky-400/50 text-sky-300 transition-colors hover:bg-sky-500 hover:text-white"
            >
              <ArrowUp className="h-4 w-4" />
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
