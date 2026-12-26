import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
} from 'discord.js';
import type {
  GuildViennaData,
  QrisInvoice,
  StoreStatusConfig,
  VouchEntry,
} from '../src/types.ts';
import { formatRupiah } from './utils.ts';

export const DEFAULT_PURCHASE_WELCOME_TEMPLATE =
  'Halo {user}! 👋\nTerima kasih sudah membuka tiket pembelian **#{kode}**.\nSilakan isi format pesanan atau tunggu tim {penjual} membalas. Pesanan kamu akan segera diproses!\n\nStatus toko saat ini: **{status_toko}**';

export const DEFAULT_STORE_CLOSED_MESSAGE =
  '🔴 Saat ini **toko sedang TUTUP**. Pesananmu tetap tercatat di tiket ini dan akan segera diproses saat toko buka kembali. Terima kasih sudah menunggu!';

export const DEFAULT_OPEN_CHANNEL_NAME = '🟢・toko-buka';
export const DEFAULT_CLOSED_CHANNEL_NAME = '🔴・toko-tutup';

export const MAX_VOUCHES_PER_GUILD = 200;
export const MAX_TRANSCRIPTS_PER_GUILD = 50;

export function createDefaultStoreStatus(): StoreStatusConfig {
  return {
    isOpen: true,
    closedMessage: DEFAULT_STORE_CLOSED_MESSAGE,
    statusChannelId: '',
    openChannelName: DEFAULT_OPEN_CHANNEL_NAME,
    closedChannelName: DEFAULT_CLOSED_CHANNEL_NAME,
    announceChannelId: '',
    updatedAt: Date.now(),
  };
}

export function ensureStoreStatus(gData: GuildViennaData): StoreStatusConfig {
  if (!gData.storeStatus) {
    gData.storeStatus = createDefaultStoreStatus();
  }
  return gData.storeStatus;
}

export function renderPurchaseWelcomeMessage(
  template: string | undefined,
  vars: {
    userId: string;
    ticketCode: string;
    productName?: string;
    sellerLabel?: string;
    isOpen?: boolean;
  }
): string {
  const base = (template ?? '').trim() || DEFAULT_PURCHASE_WELCOME_TEMPLATE;
  const statusLabel = vars.isOpen === false ? '🔴 TUTUP' : '🟢 BUKA';
  return base
    .replace(/\{user\}/gi, `<@${vars.userId}>`)
    .replace(/\{kode\}/gi, vars.ticketCode)
    .replace(/\{produk\}/gi, vars.productName || 'Pesanan')
    .replace(/\{penjual\}/gi, vars.sellerLabel || 'Admin / Penjual')
    .replace(/\{status_toko\}/gi, statusLabel);
}

export function buildVouchPromptRow(invoiceId: string): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    [1, 2, 3, 4, 5].map((rating) =>
      new ButtonBuilder()
        .setCustomId(`vouch_rate:${invoiceId}:${rating}`)
        .setLabel(`${rating}`)
        .setEmoji('⭐')
        .setStyle(rating >= 4 ? ButtonStyle.Success : rating === 3 ? ButtonStyle.Primary : ButtonStyle.Secondary)
    )
  );
}

export function renderStars(rating: number): string {
  const clamped = Math.max(1, Math.min(5, Math.round(rating)));
  return '⭐'.repeat(clamped) + '☆'.repeat(5 - clamped);
}

export function buildVouchEmbed(vouch: VouchEntry, guildName: string): EmbedBuilder {
  const embed = new EmbedBuilder()
    .setColor(vouch.rating >= 4 ? 0x16a34a : vouch.rating === 3 ? 0xf59e0b : 0xef4444)
    .setTitle(`Testimoni Baru • ${renderStars(vouch.rating)} (${vouch.rating}/5)`)
    .addFields(
      { name: 'Pembeli', value: `<@${vouch.buyerId}>`, inline: true },
      { name: 'Kode Tiket', value: `#${vouch.ticketCode}`, inline: true },
      { name: 'Harga', value: vouch.amount > 0 ? formatRupiah(vouch.amount) : 'Sesuai Order', inline: true },
      { name: 'Produk', value: vouch.product || 'Produk Toko', inline: false }
    )
    .setFooter({ text: `${guildName} • Verified Vouch` })
    .setTimestamp(vouch.createdAt);

  if (vouch.sellerName || vouch.sellerUserId) {
    embed.addFields({
      name: 'Penjual / PJ',
      value: vouch.sellerUserId ? `<@${vouch.sellerUserId}>` : (vouch.sellerName ?? 'Admin'),
      inline: true,
    });
  }

  if (vouch.review.trim()) {
    embed.setDescription(`> ${vouch.review.trim().slice(0, 600)}`);
  }

  return embed;
}

export interface TranscriptMessageLike {
  createdTimestamp?: number;
  author?: { tag?: string; username?: string; bot?: boolean };
  content?: string;
  attachments?: Map<string, { url?: string; name?: string }> | { values: () => Iterable<{ url?: string; name?: string }> };
}

export function formatTicketTranscript(params: {
  guildName: string;
  channelName: string;
  ticketCode: string;
  ticketType: string;
  buyerId?: string;
  closedByTag: string;
  messages: TranscriptMessageLike[];
  closedAt?: number;
}): { content: string; messageCount: number; fileName: string } {
  const closedAt = params.closedAt ?? Date.now();
  const ordered = [...params.messages].sort(
    (a, b) => (a.createdTimestamp ?? 0) - (b.createdTimestamp ?? 0)
  );
  const lines: string[] = [
    '========================================',
    `TRANSKRIP TIKET #${params.ticketCode}`,
    `Server      : ${params.guildName}`,
    `Channel     : #${params.channelName}`,
    `Jenis       : ${params.ticketType.toUpperCase()}`,
    `Pembeli ID  : ${params.buyerId ?? '-'}`,
    `Ditutup oleh: ${params.closedByTag}`,
    `Waktu Tutup : ${new Date(closedAt).toISOString()}`,
    `Jumlah Pesan: ${ordered.length}`,
    '========================================',
    '',
  ];

  for (const msg of ordered) {
    const ts = msg.createdTimestamp
      ? new Date(msg.createdTimestamp).toISOString().replace('T', ' ').slice(0, 19)
      : '----';
    const author = msg.author?.tag ?? msg.author?.username ?? 'Unknown';
    const botBadge = msg.author?.bot ? ' [BOT]' : '';
    const text = (msg.content ?? '').trim();
    lines.push(`[${ts}] ${author}${botBadge}: ${text || '(tanpa teks)'}`);
    if (msg.attachments) {
      for (const att of msg.attachments.values()) {
        if (att?.url) {
          lines.push(`  📎 ${att.name ?? 'lampiran'}: ${att.url}`);
        }
      }
    }
  }

  const safeCode = params.ticketCode.replace(/[^a-zA-Z0-9_-]/g, '').toLowerCase() || 'ticket';
  return {
    content: lines.join('\n'),
    messageCount: ordered.length,
    fileName: `transkrip-${safeCode}.txt`,
  };
}

export interface SalesBucket {
  count: number;
  revenue: number;
}

export interface SalesSummary {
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

export function computeSalesSummary(invoices: QrisInvoice[], now = Date.now()): SalesSummary {
  const paid = invoices
    .filter((i) => i.status === 'paid')
    .sort((a, b) => (b.updatedAt ?? b.createdAt ?? 0) - (a.updatedAt ?? a.createdAt ?? 0));

  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const todayCutoff = startOfToday.getTime();
  const last7dCutoff = now - 7 * 24 * 60 * 60 * 1000;
  const last30dCutoff = now - 30 * 24 * 60 * 60 * 1000;

  const today: SalesBucket = { count: 0, revenue: 0 };
  const last7d: SalesBucket = { count: 0, revenue: 0 };
  const last30d: SalesBucket = { count: 0, revenue: 0 };
  const total: SalesBucket = { count: 0, revenue: 0 };

  const productMap = new Map<string, { product: string; count: number; revenue: number }>();
  const sellerMap = new Map<string, { seller: string; count: number; revenue: number }>();

  for (const inv of paid) {
    const amount = Number.isFinite(inv.amount) && inv.amount > 0 ? inv.amount : 0;
    const ts = inv.updatedAt || inv.createdAt || now;
    total.count += 1;
    total.revenue += amount;
    if (ts >= last30dCutoff) {
      last30d.count += 1;
      last30d.revenue += amount;
    }
    if (ts >= last7dCutoff) {
      last7d.count += 1;
      last7d.revenue += amount;
    }
    if (ts >= todayCutoff) {
      today.count += 1;
      today.revenue += amount;
    }

    const prodKey = (inv.product || 'Produk Umum').trim();
    const prevProd = productMap.get(prodKey) ?? { product: prodKey, count: 0, revenue: 0 };
    prevProd.count += 1;
    prevProd.revenue += amount;
    productMap.set(prodKey, prevProd);

    const sellerKey = (inv.sellerName || (inv.sellerUserId ? `ID ${inv.sellerUserId}` : 'Admin Toko')).trim();
    const prevSeller = sellerMap.get(sellerKey) ?? { seller: sellerKey, count: 0, revenue: 0 };
    prevSeller.count += 1;
    prevSeller.revenue += amount;
    sellerMap.set(sellerKey, prevSeller);
  }

  const topProducts = Array.from(productMap.values())
    .sort((a, b) => b.revenue - a.revenue || b.count - a.count)
    .slice(0, 8);
  const bySeller = Array.from(sellerMap.values())
    .sort((a, b) => b.revenue - a.revenue || b.count - a.count)
    .slice(0, 12);
  const recentPaid = paid.slice(0, 25).map((inv) => ({
    id: inv.id,
    ticketCode: inv.ticketCode,
    buyerId: inv.buyerId ?? inv.submittedById ?? null,
    product: inv.product || 'Produk Umum',
    amount: Number.isFinite(inv.amount) && inv.amount > 0 ? inv.amount : 0,
    seller: inv.sellerName || (inv.sellerUserId ? `ID ${inv.sellerUserId}` : 'Admin Toko'),
    updatedAt: inv.updatedAt || inv.createdAt || now,
  }));

  return { today, last7d, last30d, total, topProducts, bySeller, recentPaid };
}

export function buildSalesSummaryEmbed(
  summary: SalesSummary,
  guildName: string,
  isOpen: boolean
): EmbedBuilder {
  const topLines =
    summary.topProducts.length > 0
      ? summary.topProducts
          .slice(0, 5)
          .map((p, idx) => `${idx + 1}. **${p.product}** — ${p.count}x (${formatRupiah(p.revenue)})`)
          .join('\n')
      : 'Belum ada transaksi selesai.';

  const sellerLines =
    summary.bySeller.length > 0
      ? summary.bySeller
          .slice(0, 5)
          .map((s) => `• **${s.seller}** — ${s.count}x (${formatRupiah(s.revenue)})`)
          .join('\n')
      : 'Belum ada data penjual.';

  return new EmbedBuilder()
    .setColor(0x4f46e5)
    .setTitle(`📊 Rekap Omset • ${guildName}`)
    .setDescription(`Status Toko: **${isOpen ? '🟢 BUKA' : '🔴 TUTUP'}**`)
    .addFields(
      { name: 'Hari Ini', value: `${summary.today.count} transaksi\n**${formatRupiah(summary.today.revenue)}**`, inline: true },
      { name: '7 Hari Terakhir', value: `${summary.last7d.count} transaksi\n**${formatRupiah(summary.last7d.revenue)}**`, inline: true },
      { name: '30 Hari Terakhir', value: `${summary.last30d.count} transaksi\n**${formatRupiah(summary.last30d.revenue)}**`, inline: true },
      { name: 'Total Keseluruhan', value: `${summary.total.count} transaksi • **${formatRupiah(summary.total.revenue)}**`, inline: false },
      { name: 'Produk Terlaris', value: topLines, inline: false },
      { name: 'Rekap per Penjual / PJ', value: sellerLines, inline: false }
    )
    .setTimestamp();
}

function escapeCsvCell(raw: string | number | null | undefined): string {
  let str = String(raw ?? '');
  // Guard against spreadsheet formula injection (=, +, -, @, tab, CR)
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

export function buildSalesCsv(invoices: QrisInvoice[]): string {
  const header = ['Tanggal', 'Kode Tiket', 'Invoice ID', 'Pembeli ID', 'Produk', 'Penjual / PJ', 'Nominal (IDR)', 'Status'];
  const paid = invoices
    .filter((i) => i.status === 'paid')
    .sort((a, b) => (b.updatedAt ?? b.createdAt ?? 0) - (a.updatedAt ?? a.createdAt ?? 0));

  const rows = [header.map(escapeCsvCell).join(',')];
  for (const inv of paid) {
    const ts = new Date(inv.updatedAt || inv.createdAt || Date.now()).toISOString();
    const seller = inv.sellerName || (inv.sellerUserId ? `ID ${inv.sellerUserId}` : 'Admin Toko');
    rows.push(
      [
        ts,
        inv.ticketCode,
        inv.id,
        inv.buyerId ?? inv.submittedById ?? '',
        inv.product,
        seller,
        inv.amount > 0 ? inv.amount : 0,
        inv.status,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }
  return rows.join('\n');
}
