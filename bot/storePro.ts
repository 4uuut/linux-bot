import crypto from 'node:crypto';
import { createCanvas, GlobalFonts, loadImage } from '@napi-rs/canvas';
import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
  PermissionFlagsBits,
} from 'discord.js';
import type { Guild } from 'discord.js';
import jsQR from 'jsqr';
import QRCode from 'qrcode';
import { formatRupiah } from './utils.ts';
import type {
  GuildViennaData,
  MemberWallet,
  OrderQueueSnapshot,
  StoreProConfig,
  WalletLedgerEntry,
} from '../src/types.ts';

const MAX_LEDGER_ENTRIES = 120;

export function createDefaultStoreProConfig(): StoreProConfig {
  return {
    qrisStaticPayload: '',
    pricePer100Robux: 20000,
    avgMinutesPerOrder: 5,
    queueChannelId: '',
    queueMessageId: '',
    restockRoleId: '',
    promoRoleId: '',
    notifyChannelId: '',
    resellerDiscountPercent: 5,
    lastRestockAt: null,
    balances: {},
    ledger: [],
  };
}

export function ensureStoreProConfig(gData: GuildViennaData): StoreProConfig {
  const base = createDefaultStoreProConfig();
  const existing = gData.storePro;
  const merged: StoreProConfig = {
    ...base,
    ...(existing ?? {}),
    pricePer100Robux:
      typeof existing?.pricePer100Robux === 'number' && existing.pricePer100Robux > 0
        ? Math.floor(existing.pricePer100Robux)
        : base.pricePer100Robux,
    avgMinutesPerOrder:
      typeof existing?.avgMinutesPerOrder === 'number' && existing.avgMinutesPerOrder > 0
        ? Math.min(60, Math.floor(existing.avgMinutesPerOrder))
        : base.avgMinutesPerOrder,
    resellerDiscountPercent:
      typeof existing?.resellerDiscountPercent === 'number'
        ? Math.min(50, Math.max(0, Math.floor(existing.resellerDiscountPercent)))
        : base.resellerDiscountPercent,
    balances:
      existing?.balances && typeof existing.balances === 'object' ? existing.balances : {},
    ledger: Array.isArray(existing?.ledger) ? existing.ledger : [],
  };
  gData.storePro = merged;
  return merged;
}

/* ===========================
 * 1) KALKULATOR PAJAK ROBUX
 * =========================== */
export interface RobuxTaxResult {
  mode: 'net' | 'gross';
  inputAmount: number;
  gamepassPrice: number;
  netReceived: number;
  taxAmount: number;
  estimatedRupiah: number;
}

export function calculateRobuxTax(
  amount: number,
  mode: 'net' | 'gross' = 'net',
  pricePer100Robux = 20000
): RobuxTaxResult {
  const safeInput = Math.max(1, Math.min(10_000_000, Math.floor(amount)));
  const unitPrice = Math.max(0, Math.floor(pricePer100Robux));

  let gamepassPrice: number;
  let netReceived: number;

  if (mode === 'net') {
    gamepassPrice = Math.ceil(safeInput / 0.7);
    while (gamepassPrice > 1 && Math.floor((gamepassPrice - 1) * 0.7) >= safeInput) {
      gamepassPrice -= 1;
    }
    while (Math.floor(gamepassPrice * 0.7) < safeInput) {
      gamepassPrice += 1;
    }
    netReceived = Math.floor(gamepassPrice * 0.7);
  } else {
    gamepassPrice = safeInput;
    netReceived = Math.floor(gamepassPrice * 0.7);
  }

  const taxAmount = Math.max(0, gamepassPrice - netReceived);
  const estimatedRupiah = Math.round(((mode === 'net' ? safeInput : netReceived) / 100) * unitPrice);

  return {
    mode,
    inputAmount: safeInput,
    gamepassPrice,
    netReceived,
    taxAmount,
    estimatedRupiah,
  };
}

export function buildRobuxTaxEmbed(result: RobuxTaxResult, storeName = 'Linux Store'): EmbedBuilder {
  const title =
    result.mode === 'net'
      ? `🧮 Kalkulator Pajak Robux · Terima Bersih ${result.inputAmount.toLocaleString('id-ID')} R$`
      : `🧮 Kalkulator Pajak Robux · Harga Gamepass ${result.inputAmount.toLocaleString('id-ID')} R$`;

  return new EmbedBuilder()
    .setColor(0x1da1ff)
    .setTitle(title)
    .addFields(
      {
        name: '🏷️ Harga Gamepass (Pasang)',
        value: `**${result.gamepassPrice.toLocaleString('id-ID')} Robux**`,
        inline: true,
      },
      {
        name: '✅ Robux Diterima Bersih (70%)',
        value: `**${result.netReceived.toLocaleString('id-ID')} Robux**`,
        inline: true,
      },
      {
        name: '📉 Potongan Pajak Roblox (30%)',
        value: `${result.taxAmount.toLocaleString('id-ID')} Robux`,
        inline: true,
      },
      {
        name: '💵 Estimasi Harga Rupiah',
        value: result.estimatedRupiah > 0 ? formatRupiah(result.estimatedRupiah) : '-',
        inline: false,
      }
    )
    .setFooter({ text: `${storeName} • Roblox memotong 30% pajak transaksi Gamepass` });
}

/* ===================================
 * 2) QRIS NOMINAL DINAMIS (EMVCo/CRC)
 * =================================== */
export function computeCrc16Ccitt(input: string): string {
  let crc = 0xffff;
  for (let i = 0; i < input.length; i += 1) {
    crc ^= input.charCodeAt(i) << 8;
    for (let bit = 0; bit < 8; bit += 1) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

function parseEmvTlv(raw: string): Array<{ tag: string; value: string }> | null {
  const items: Array<{ tag: string; value: string }> = [];
  let cursor = 0;
  while (cursor < raw.length) {
    if (cursor + 4 > raw.length) return null;
    const tag = raw.slice(cursor, cursor + 2);
    const lenStr = raw.slice(cursor + 2, cursor + 4);
    if (!/^\d{2}$/.test(lenStr)) return null;
    const len = Number(lenStr);
    const valueStart = cursor + 4;
    const valueEnd = valueStart + len;
    if (valueEnd > raw.length) return null;
    items.push({ tag, value: raw.slice(valueStart, valueEnd) });
    cursor = valueEnd;
  }
  return items;
}

export function buildDynamicQrisPayload(
  staticPayload: string,
  amountRupiah: number,
  options?: { mode?: 'dynamic' | 'static_amount' }
): { ok: true; payload: string; amount: number; mode: 'dynamic' | 'static_amount' } | { ok: false; error: string } {
  const mode = options?.mode === 'static_amount' ? 'static_amount' : 'dynamic';
  const cleaned = staticPayload.trim().replace(/[\r\n]+/g, '');
  if (!cleaned || cleaned.length < 32 || !cleaned.startsWith('000201')) {
    return { ok: false, error: 'Payload QRIS statis tidak valid (harus diawali 000201).' };
  }
  const safeAmount = Math.floor(amountRupiah);
  if (!Number.isFinite(safeAmount) || safeAmount < 1 || safeAmount > 100_000_000) {
    return { ok: false, error: 'Nominal QRIS harus antara Rp 1 sampai Rp 100.000.000.' };
  }
  const tlv = parseEmvTlv(cleaned);
  if (!tlv || tlv.length < 3) {
    return { ok: false, error: 'Struktur TLV QRIS tidak dapat dibaca.' };
  }

  const amountStr = String(safeAmount);
  const amountEntry = { tag: '54', value: amountStr };
  const out: Array<{ tag: string; value: string }> = [];
  let insertedAmount = false;

  for (const item of tlv) {
    if (item.tag === '63' || item.tag === '54') continue;
    if (item.tag === '01') {
      out.push({ tag: '01', value: mode === 'static_amount' ? '11' : '12' });
      continue;
    }
    if (item.tag === '58' && !insertedAmount) {
      out.push(amountEntry);
      insertedAmount = true;
    }
    out.push(item);
  }
  if (!insertedAmount) {
    out.push(amountEntry);
  }

  const body =
    out.map((entry) => `${entry.tag}${String(entry.value.length).padStart(2, '0')}${entry.value}`).join('') +
    '6304';
  const crc = computeCrc16Ccitt(body);
  return { ok: true, payload: `${body}${crc}`, amount: safeAmount, mode };
}

export interface QrisMetadata {
  merchantName: string;
  merchantCity: string;
  nmid: string;
  acquirer: string;
  isDynamic: boolean;
  crcValid: boolean;
}

export function parseQrisMetadata(rawPayload: string): QrisMetadata | null {
  const cleaned = (rawPayload ?? '').trim().replace(/[\r\n]+/g, '');
  if (!cleaned || cleaned.length < 32 || !cleaned.startsWith('000201')) return null;
  const tlv = parseEmvTlv(cleaned);
  if (!tlv || tlv.length < 3) return null;

  let merchantName = '';
  let merchantCity = '';
  let nmid = '';
  let acquirer = '';
  let isDynamic = false;

  for (const item of tlv) {
    if (item.tag === '01') isDynamic = item.value === '12';
    if (item.tag === '59') merchantName = item.value;
    if (item.tag === '60') merchantCity = item.value;
    if (item.tag === '26' && !acquirer) {
      const sub = parseEmvTlv(item.value);
      const gui = sub?.find((s) => s.tag === '00')?.value;
      if (gui) acquirer = gui;
    }
    if (item.tag === '51') {
      const sub = parseEmvTlv(item.value);
      const nmidVal = sub?.find((s) => s.tag === '02')?.value;
      if (nmidVal) nmid = nmidVal;
    }
  }

  const crcEntry = tlv.find((item) => item.tag === '63');
  const crcValid =
    Boolean(crcEntry) &&
    cleaned.slice(-4).toUpperCase() === computeCrc16Ccitt(cleaned.slice(0, -4));

  return { merchantName, merchantCity, nmid, acquirer, isDynamic, crcValid };
}

export async function decodeQrisPayloadFromImageBuffer(
  imageBuffer: Buffer
): Promise<
  { ok: true; payload: string; metadata: QrisMetadata } | { ok: false; error: string }
> {
  if (!imageBuffer || imageBuffer.length === 0) {
    return { ok: false, error: 'File gambar QRIS kosong.' };
  }
  let img;
  try {
    img = await loadImage(imageBuffer);
  } catch {
    return { ok: false, error: 'Format gambar tidak dapat dibaca (gunakan PNG, JPG, atau WEBP).' };
  }

  // Try full resolution first, then slightly scaled copy if the QR is huge/noisy
  const attempts = [1, 0.75, 0.5];
  for (const scale of attempts) {
    const w = Math.max(120, Math.round(img.width * scale));
    const h = Math.max(120, Math.round(img.height * scale));
    const canvas = createCanvas(w, h);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, w, h);
    const pixels = ctx.getImageData(0, 0, w, h);
    const decoded = jsQR(pixels.data, pixels.width, pixels.height, {
      inversionAttempts: 'attemptBoth',
    });
    if (decoded?.data) {
      const raw = decoded.data.trim().replace(/[\r\n]+/g, '');
      const metadata = parseQrisMetadata(raw);
      if (!metadata) {
        return {
          ok: false,
          error: 'QR terdeteksi, tetapi bukan format QRIS EMVCo yang valid (tidak diawali 000201).',
        };
      }
      if (!metadata.crcValid) {
        return {
          ok: false,
          error: 'Checksum CRC16 QRIS tidak valid. Pastikan gambar QRIS jelas dan tidak terpotong.',
        };
      }
      return { ok: true, payload: raw, metadata };
    }
  }

  return {
    ok: false,
    error: 'Tidak menemukan kode QR yang jelas di dalam gambar. Pastikan foto QRIS fokus dan tidak buram.',
  };
}

function resolveCanvasFont(): string {
  const registered = GlobalFonts.families.map((f) => f.family);
  for (const preferred of ['Noto Sans', 'Liberation Sans', 'DejaVu Sans', 'Arial']) {
    if (registered.includes(preferred)) return `"${preferred}"`;
  }
  return 'sans-serif';
}

export async function renderDynamicQrisCardBuffer(params: {
  payload: string;
  amount: number;
  ticketCode?: string;
  storeName?: string;
}): Promise<Buffer> {
  const { payload, amount, ticketCode, storeName = 'Linux Store' } = params;
  const width = 720;
  const height = 860;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');
  const font = resolveCanvasFont();

  const grad = ctx.createLinearGradient(0, 0, width, height);
  grad.addColorStop(0, '#040B18');
  grad.addColorStop(0.55, '#081D3F');
  grad.addColorStop(1, '#0B356E');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(18, 18, width - 36, height - 36, 28);
  ctx.stroke();

  ctx.fillStyle = '#38BDF8';
  ctx.font = `bold 22px ${font}`;
  ctx.textAlign = 'center';
  ctx.fillText('QRIS PEMBAYARAN DINAMIS', width / 2, 70);

  ctx.fillStyle = '#F0F9FF';
  ctx.font = `bold 36px ${font}`;
  ctx.fillText(storeName.slice(0, 28), width / 2, 116);

  const qrSize = 512;
  const qrPad = 24;
  const qrCanvas = createCanvas(qrSize, qrSize);
  await QRCode.toCanvas(qrCanvas as never, payload, {
    width: qrSize,
    margin: 4,
    errorCorrectionLevel: 'M',
    color: { dark: '#000000', light: '#FFFFFF' },
  });

  const qrX = (width - qrSize - qrPad * 2) / 2;
  const qrY = 148;
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.roundRect(qrX, qrY, qrSize + qrPad * 2, qrSize + qrPad * 2, 24);
  ctx.fill();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(qrCanvas, qrX + qrPad, qrY + qrPad, qrSize, qrSize);
  ctx.imageSmoothingEnabled = true;

  ctx.fillStyle = '#94A3B8';
  ctx.font = `bold 20px ${font}`;
  ctx.fillText('TOTAL TAGIHAN OTOMATIS', width / 2, 756);

  ctx.fillStyle = '#7DD3FC';
  ctx.font = `bold 48px ${font}`;
  ctx.fillText(formatRupiah(amount), width / 2, 808);

  ctx.fillStyle = '#CBD5E1';
  ctx.font = `17px ${font}`;
  const note = ticketCode
    ? `Tiket #${ticketCode} · Scan dengan semua e-wallet & mobile banking`
    : 'Scan dengan semua e-wallet & mobile banking';
  ctx.fillText(note, width / 2, 838);

  return canvas.toBuffer('image/png');
}

/* ===================================
 * 3) STATUS ANTREAN ORDER REAL-TIME
 * =================================== */
export function computeOrderQueueSnapshot(gData: GuildViennaData, now = Date.now()): OrderQueueSnapshot {
  const cfg = ensureStoreProConfig(gData);
  const purchaseTickets = (gData.activeTickets ?? []).filter((t) => t.type === 'purchase');
  const pendingReviewCount = (gData.invoices ?? []).filter((i) => i.status === 'pending').length;
  const unpaidOrderCount = Math.max(
    0,
    purchaseTickets.length - pendingReviewCount
  );
  const totalInQueue = Math.max(purchaseTickets.length, pendingReviewCount);
  const estimatedWaitMinutes =
    totalInQueue === 0 ? 5 : Math.max(5, totalInQueue * cfg.avgMinutesPerOrder);

  return {
    activeOrderCount: purchaseTickets.length,
    pendingReviewCount,
    unpaidOrderCount,
    totalInQueue,
    avgMinutesPerOrder: cfg.avgMinutesPerOrder,
    estimatedWaitMinutes,
    updatedAt: now,
  };
}

export function buildOrderQueueEmbed(
  guildName: string,
  snapshot: OrderQueueSnapshot,
  isOpen = true
): EmbedBuilder {
  const statusLabel = !isOpen
    ? '🔴 Toko Sedang Tutup'
    : snapshot.totalInQueue === 0
      ? '🟢 Antrean Kosong (Langsung Diproses)'
      : snapshot.totalInQueue <= 3
        ? '🟡 Antrean Normal'
        : '🟠 Antrean Padat';

  return new EmbedBuilder()
    .setColor(isOpen ? 0x1da1ff : 0xf43f5e)
    .setTitle(`⏱️ Status Antrean Order • ${guildName}`)
    .setDescription(`Status saat ini: **${statusLabel}**`)
    .addFields(
      { name: '🛒 Tiket Order Aktif', value: `**${snapshot.activeOrderCount}** order`, inline: true },
      { name: '🔎 Menunggu ACC', value: `**${snapshot.pendingReviewCount}** bukti`, inline: true },
      { name: '⏳ Estimasi Tunggu', value: `**~${snapshot.estimatedWaitMinutes} menit**`, inline: true }
    )
    .setFooter({ text: `Rata-rata ${snapshot.avgMinutesPerOrder} menit/order • Update real-time` })
    .setTimestamp(snapshot.updatedAt);
}

/* ===================================
 * 4) SALDO DEPOSIT & HARGA RESELLER
 * =================================== */
export function ensureMemberWallet(
  gData: GuildViennaData,
  userId: string,
  tag?: string
): MemberWallet {
  const cfg = ensureStoreProConfig(gData);
  const existing = cfg.balances[userId];
  if (existing) {
    if (tag && tag !== existing.tag) existing.tag = tag;
    return existing;
  }
  const created: MemberWallet = {
    userId,
    tag: tag || userId,
    balance: 0,
    totalDeposited: 0,
    totalSpent: 0,
    isReseller: false,
    updatedAt: Date.now(),
  };
  cfg.balances[userId] = created;
  return created;
}

export function applyResellerDiscount(
  baseAmount: number,
  cfg: StoreProConfig,
  isReseller: boolean
): { originalAmount: number; discountAmount: number; finalAmount: number } {
  const safeBase = Math.max(0, Math.floor(baseAmount));
  if (!isReseller || cfg.resellerDiscountPercent <= 0 || safeBase <= 1) {
    return { originalAmount: safeBase, discountAmount: 0, finalAmount: safeBase };
  }
  const pct = Math.min(50, Math.max(0, cfg.resellerDiscountPercent));
  const discount = Math.min(safeBase - 1, Math.floor((safeBase * pct) / 100));
  return {
    originalAmount: safeBase,
    discountAmount: discount,
    finalAmount: safeBase - discount,
  };
}

function pushWalletLedger(cfg: StoreProConfig, entry: Omit<WalletLedgerEntry, 'id' | 'createdAt'>): WalletLedgerEntry {
  const full: WalletLedgerEntry = {
    ...entry,
    id: crypto.randomUUID().slice(0, 8),
    createdAt: Date.now(),
  };
  cfg.ledger = [full, ...(cfg.ledger ?? [])].slice(0, MAX_LEDGER_ENTRIES);
  return full;
}

export function adjustMemberBalance(params: {
  gData: GuildViennaData;
  userId: string;
  tag: string;
  delta: number;
  type: 'deposit' | 'spend' | 'refund' | 'adjust';
  note: string;
  actor: string;
}): { ok: true; wallet: MemberWallet; entry: WalletLedgerEntry } | { ok: false; reason: string } {
  const { gData, userId, tag, delta, type, note, actor } = params;
  const safeDelta = Math.trunc(delta);
  if (!Number.isFinite(safeDelta) || safeDelta === 0) {
    return { ok: false, reason: 'Nominal saldo harus lebih besar dari Rp 0.' };
  }
  const cfg = ensureStoreProConfig(gData);
  const wallet = ensureMemberWallet(gData, userId, tag);
  const nextBalance = wallet.balance + safeDelta;
  if (nextBalance < 0) {
    return {
      ok: false,
      reason: `Saldo tidak mencukupi. Saldo saat ini: ${formatRupiah(wallet.balance)}.`,
    };
  }
  wallet.balance = nextBalance;
  if (type === 'deposit' && safeDelta > 0) {
    wallet.totalDeposited += safeDelta;
  }
  if (type === 'spend' && safeDelta < 0) {
    wallet.totalSpent += Math.abs(safeDelta);
  }
  wallet.updatedAt = Date.now();
  const entry = pushWalletLedger(cfg, {
    userId,
    tag: wallet.tag,
    type,
    amount: safeDelta,
    balanceAfter: nextBalance,
    note: note.trim().slice(0, 120) || '-',
    actor: actor.trim().slice(0, 64) || 'system',
  });
  return { ok: true, wallet, entry };
}

export function toggleMemberReseller(
  gData: GuildViennaData,
  userId: string,
  tag: string,
  isReseller: boolean
): MemberWallet {
  const wallet = ensureMemberWallet(gData, userId, tag);
  wallet.isReseller = isReseller;
  wallet.updatedAt = Date.now();
  return wallet;
}

/* ===================================
 * 5) NOTIF RESTOCK & FLASH SALE ROLE
 * =================================== */
export function buildNotifPanelPayload(guildName: string) {
  const embed = new EmbedBuilder()
    .setColor(0x1da1ff)
    .setTitle(`🔔 Notifikasi Restock & Promo • ${guildName}`)
    .setDescription(
      'Pilih notifikasi yang ingin kamu terima agar tidak ketinggalan stok Robux baru atau promo kilat:\n\n' +
        '• **Notif Restock** — pemberitahuan saat stok produk kembali tersedia\n' +
        '• **Notif Promo** — pemberitahuan saat Flash Sale / voucher baru aktif'
    )
    .setFooter({ text: 'Klik kembali tombol yang sama untuk berhenti berlangganan notifikasi.' });

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId('storepro:role:restock')
      .setEmoji('🔔')
      .setLabel('Notif Restock')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId('storepro:role:promo')
      .setEmoji('🔥')
      .setLabel('Notif Promo')
      .setStyle(ButtonStyle.Success)
  );

  return {
    embeds: [embed],
    components: [row],
    allowedMentions: { parse: [] as never[] },
  };
}

export function buildRestockMessagePayload(params: {
  storeName: string;
  product: string;
  note?: string;
  roleId?: string;
}) {
  const { storeName, product, note, roleId } = params;
  const embed = new EmbedBuilder()
    .setColor(0x38bdf8)
    .setTitle(`📦 RESTOCK TERSEDIA • ${storeName}`)
    .setDescription(
      `**${product}** baru saja di-restock!\n` +
        (note?.trim() ? `\n${note.trim()}\n` : '') +
        '\nSegera buka tiket di Panel Order sebelum kehabisan!'
    )
    .setTimestamp();

  return {
    content: roleId ? `<@&${roleId}> Stok baru sudah tersedia!` : 'Stok baru sudah tersedia!',
    embeds: [embed],
    allowedMentions: { roles: roleId ? [roleId] : [], parse: [] as never[] },
  };
}

/* ===================================
 * 6) 1-KLIK AUTO BUAT CHANNEL TOKO
 * =================================== */
export interface ScaffoldResult {
  created: string[];
  reused: string[];
  rolesCreated: string[];
  bindings: {
    panelChannelId: string;
    purchaseCategoryId: string;
    reportCategoryId: string;
    questionCategoryId: string;
    purchaseLogChannelId: string;
    vouchChannelId: string;
    transcriptChannelId: string;
    notifyChannelId: string;
    queueChannelId: string;
    restockRoleId: string;
    promoRoleId: string;
  };
}

function normalizeChName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

export async function autoScaffoldStoreChannels(params: {
  guild: Guild;
  gData: GuildViennaData;
  createRoles?: boolean;
}): Promise<ScaffoldResult> {
  const { guild, gData, createRoles = true } = params;
  const cfg = ensureStoreProConfig(gData);
  const created: string[] = [];
  const reused: string[] = [];
  const rolesCreated: string[] = [];

  const allChannels = Array.from(guild.channels.cache.values());
  const findCategory = (label: string) =>
    allChannels.find(
      (c) => c.type === ChannelType.GuildCategory && normalizeChName(c.name) === normalizeChName(label)
    );
  const findChannel = (label: string, type: ChannelType.GuildText | ChannelType.GuildVoice) =>
    allChannels.find((c) => c.type === type && normalizeChName(c.name) === normalizeChName(label));

  const botId = guild.client?.user?.id;
  const privateOverwrites = [
    { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
    ...(botId
      ? [
          {
            id: botId,
            allow: [
              PermissionFlagsBits.ViewChannel,
              PermissionFlagsBits.SendMessages,
              PermissionFlagsBits.ManageChannels,
              PermissionFlagsBits.AttachFiles,
              PermissionFlagsBits.EmbedLinks,
            ],
          },
        ]
      : []),
    ...(gData.adminRoleId
      ? [
          {
            id: gData.adminRoleId,
            allow: [
              PermissionFlagsBits.ViewChannel,
              PermissionFlagsBits.SendMessages,
              PermissionFlagsBits.ReadMessageHistory,
            ],
          },
        ]
      : []),
  ];

  const ensureCategory = async (name: string, isPrivate = false) => {
    const existing = findCategory(name);
    if (existing) {
      reused.push(existing.name);
      return existing;
    }
    const made = await guild.channels.create({
      name,
      type: ChannelType.GuildCategory,
      ...(isPrivate ? { permissionOverwrites: privateOverwrites } : {}),
    });
    allChannels.push(made);
    created.push(made.name);
    return made;
  };

  const ensureTextOrVoice = async (
    name: string,
    type: ChannelType.GuildText | ChannelType.GuildVoice,
    parentId: string,
    isPrivate = false
  ) => {
    const existing = findChannel(name, type);
    if (existing) {
      reused.push(existing.name);
      return existing;
    }
    const made = await guild.channels.create({
      name,
      type,
      parent: parentId,
      ...(isPrivate ? { permissionOverwrites: privateOverwrites } : {}),
    });
    allChannels.push(made);
    created.push(made.name);
    return made;
  };

  const catStore = await ensureCategory('🛒 LINUX STORE');
  const catTickets = await ensureCategory('🎫 TIKET & ORDER', true);
  const catVoice = await ensureCategory('🔊 VOICE & MUSIK');

  const chCatalog = await ensureTextOrVoice('katalog-robux', ChannelType.GuildText, catStore.id);
  const chPanel = await ensureTextOrVoice('panel-order', ChannelType.GuildText, catStore.id);
  const chPromo = await ensureTextOrVoice('promo-voucher', ChannelType.GuildText, catStore.id);
  const chQueue = await ensureTextOrVoice('status-antrean', ChannelType.GuildText, catStore.id);
  const chVouch = await ensureTextOrVoice('rating-pembeli', ChannelType.GuildText, catStore.id);
  const chGiveaway = await ensureTextOrVoice('giveaway-event', ChannelType.GuildText, catStore.id);
  const chLog = await ensureTextOrVoice('log-transaksi', ChannelType.GuildText, catTickets.id, true);
  const chTranscript = await ensureTextOrVoice('arsip-transkrip', ChannelType.GuildText, catTickets.id, true);
  await ensureTextOrVoice('voice-musik-24-7', ChannelType.GuildVoice, catVoice.id);

  // Bind channels into guild store configuration
  gData.orderChannelId = chCatalog.id;
  gData.ticket.panelChannelId = chPanel.id;
  gData.ticket.purchaseCategoryId = catTickets.id;
  gData.ticket.reportCategoryId = catTickets.id;
  gData.ticket.questionCategoryId = catTickets.id;
  gData.ticket.purchaseLogChannelId = chLog.id;
  gData.ticket.vouchChannelId = chVouch.id;
  gData.ticket.transcriptChannelId = chTranscript.id;
  cfg.notifyChannelId = chPromo.id;
  cfg.queueChannelId = chQueue.id;
  if (gData.warrantyConfig) {
    gData.warrantyConfig.categoryId = catTickets.id;
  }

  // Ensure @Notif-Restock & @Notif-Promo roles if requested
  let restockRoleId = cfg.restockRoleId;
  let promoRoleId = cfg.promoRoleId;
  if (createRoles && guild.roles?.cache && typeof guild.roles.create === 'function') {
    const ensureRole = async (roleName: string, color: number) => {
      const existing = Array.from(guild.roles.cache.values()).find(
        (r) => r.name.toLowerCase() === roleName.toLowerCase()
      );
      if (existing) {
        reused.push(`@${existing.name}`);
        return existing.id;
      }
      const made = await guild.roles.create({
        name: roleName,
        color,
        mentionable: false,
        reason: 'Linux Store auto setup notification role',
      });
      rolesCreated.push(`@${made.name}`);
      return made.id;
    };
    restockRoleId = await ensureRole('Notif-Restock', 0x38bdf8);
    promoRoleId = await ensureRole('Notif-Promo', 0x22c55e);
    cfg.restockRoleId = restockRoleId;
    cfg.promoRoleId = promoRoleId;
  }

  // Touch giveaway channel reference cleanly so lint knows it was intentionally provisioned
  void chGiveaway;

  return {
    created,
    reused,
    rolesCreated,
    bindings: {
      panelChannelId: chPanel.id,
      purchaseCategoryId: catTickets.id,
      reportCategoryId: catTickets.id,
      questionCategoryId: catTickets.id,
      purchaseLogChannelId: chLog.id,
      vouchChannelId: chVouch.id,
      transcriptChannelId: chTranscript.id,
      notifyChannelId: chPromo.id,
      queueChannelId: chQueue.id,
      restockRoleId,
      promoRoleId,
    },
  };
}

export function createDynamicQrisAttachment(buffer: Buffer, ticketCode?: string): AttachmentBuilder {
  const safe = (ticketCode || 'order').replace(/[^a-z0-9_-]/gi, '').slice(0, 16) || 'order';
  return new AttachmentBuilder(buffer, { name: `qris-${safe}.png` });
}
