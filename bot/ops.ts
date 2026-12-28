import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
  PermissionFlagsBits,
  type Client,
  type Guild,
} from 'discord.js';
import type {
  AnalyticsSummary,
  BackupConfig,
  BackupFileInfo,
  FlashSaleItem,
  GuildViennaData,
  ReminderConfig,
  SecurityConfig,
  WarrantyConfig,
} from '../src/types.ts';
import type { PersistedStore } from './store.ts';
import {
  DEFAULT_INVITER_TEMPLATE,
  createDefaultBackupConfig,
  createDefaultReminderConfig,
  createDefaultSecurityConfig,
  createDefaultWarrantyConfig,
  ensureGuildData,
  getDataFilePath,
  saveStore,
} from './store.ts';
import { formatRupiah } from './utils.ts';

export {
  DEFAULT_INVITER_TEMPLATE,
  createDefaultBackupConfig,
  createDefaultReminderConfig,
  createDefaultSecurityConfig,
  createDefaultWarrantyConfig,
};

const DISCORD_EPOCH_MS = 1420070400000n;
const SAFE_BACKUP_NAME_RE = /^[a-zA-Z0-9._-]+\.json$/;
const MAX_FLASH_SALES_PER_GUILD = 40;
const MAX_BLACKLIST_PER_GUILD = 300;

export function ensureSecurityConfig(gData: GuildViennaData): SecurityConfig {
  const base = createDefaultSecurityConfig();
  const cur = gData.securityConfig;
  if (!cur) {
    gData.securityConfig = base;
    return base;
  }
  gData.securityConfig = {
    blacklistEnabled: cur.blacklistEnabled !== false,
    blacklistedUsers: Array.isArray(cur.blacklistedUsers)
      ? cur.blacklistedUsers.slice(0, MAX_BLACKLIST_PER_GUILD)
      : [],
    minAccountAgeDays: Math.max(0, Math.min(3650, Math.floor(Number(cur.minAccountAgeDays) || 0))),
    blockTicketCreate: cur.blockTicketCreate !== false,
    blockPromoClaim: cur.blockPromoClaim !== false,
    blockGiveawayJoin: cur.blockGiveawayJoin !== false,
  };
  return gData.securityConfig;
}

export function getDiscordAccountAgeDays(userId: string, now = Date.now()): number | null {
  if (!/^\d{15,25}$/.test(userId)) return null;
  try {
    const idBig = BigInt(userId);
    const createdMs = Number((idBig >> 22n) + DISCORD_EPOCH_MS);
    if (!Number.isFinite(createdMs) || createdMs <= 0 || createdMs > now + 86_400_000) {
      return null;
    }
    return Math.max(0, Math.floor((now - createdMs) / 86_400_000));
  } catch {
    return null;
  }
}

export function checkUserSecurityGate(params: {
  gData: GuildViennaData;
  userId: string;
  action: 'ticket' | 'promo' | 'giveaway';
  isAdmin?: boolean;
  now?: number;
}): { ok: true } | { ok: false; kind: 'blacklist' | 'alt'; reason: string } {
  const { gData, userId, action, isAdmin = false, now = Date.now() } = params;
  if (isAdmin) return { ok: true };
  const sec = ensureSecurityConfig(gData);
  const enforce =
    (action === 'ticket' && sec.blockTicketCreate) ||
    (action === 'promo' && sec.blockPromoClaim) ||
    (action === 'giveaway' && sec.blockGiveawayJoin);
  if (!enforce) return { ok: true };

  if (sec.blacklistEnabled) {
    const entry = sec.blacklistedUsers.find((b) => b.userId === userId);
    if (entry) {
      return {
        ok: false,
        kind: 'blacklist',
        reason: `Akun kamu berada dalam daftar blacklist server.${entry.reason ? ` Alasan: **${entry.reason}**` : ''}`,
      };
    }
  }

  if (sec.minAccountAgeDays > 0) {
    const ageDays = getDiscordAccountAgeDays(userId, now);
    if (ageDays !== null && ageDays < sec.minAccountAgeDays) {
      return {
        ok: false,
        kind: 'alt',
        reason: `Proteksi Anti-Alt aktif: umur akun Discord minimal **${sec.minAccountAgeDays} hari** (umur akun kamu saat ini: **${ageDays} hari**).`,
      };
    }
  }

  return { ok: true };
}

export function ensureReminderConfig(gData: GuildViennaData): ReminderConfig {
  const base = createDefaultReminderConfig();
  const cur = gData.reminderConfig;
  if (!cur) {
    gData.reminderConfig = base;
    return base;
  }
  gData.reminderConfig = {
    enabled: Boolean(cur.enabled),
    remindAfterMinutes: Math.max(5, Math.min(10080, Math.floor(Number(cur.remindAfterMinutes) || 30))),
    unpaidRemindAfterMinutes: Math.max(5, Math.min(10080, Math.floor(Number(cur.unpaidRemindAfterMinutes) || 20))),
    autoCloseAfterMinutes: Math.max(0, Math.min(20160, Math.floor(Number(cur.autoCloseAfterMinutes) || 0))),
    remindMessage: (typeof cur.remindMessage === 'string' && cur.remindMessage.trim()
      ? cur.remindMessage.trim()
      : base.remindMessage
    ).slice(0, 600),
  };
  return gData.reminderConfig;
}

export function ensureWarrantyConfig(gData: GuildViennaData): WarrantyConfig {
  const base = createDefaultWarrantyConfig();
  const cur = gData.warrantyConfig;
  if (!cur) {
    gData.warrantyConfig = base;
    return base;
  }
  gData.warrantyConfig = {
    enabled: cur.enabled !== false,
    channelId: typeof cur.channelId === 'string' ? cur.channelId.trim() : '',
    categoryId: typeof cur.categoryId === 'string' ? cur.categoryId.trim() : '',
    panelTitle: (typeof cur.panelTitle === 'string' && cur.panelTitle.trim()
      ? cur.panelTitle.trim()
      : base.panelTitle
    ).slice(0, 120),
    panelDescription: (typeof cur.panelDescription === 'string' && cur.panelDescription.trim()
      ? cur.panelDescription.trim()
      : base.panelDescription
    ).slice(0, 1200),
    panelMessageId: typeof cur.panelMessageId === 'string' ? cur.panelMessageId.trim() : '',
    defaultClaimMinutes: Math.max(5, Math.min(2880, Math.floor(Number(cur.defaultClaimMinutes) || 30))),
  };
  return gData.warrantyConfig;
}

export function buildWarrantyPanelPayload(cfg: WarrantyConfig, guildName: string) {
  const embed = new EmbedBuilder()
    .setColor(0x0ea5e9)
    .setTitle(cfg.panelTitle)
    .setDescription(cfg.panelDescription)
    .addFields(
      { name: '🎁 Klaim Hadiah Giveaway', value: 'Sertakan ID giveaway atau klik langsung tombol di pengumuman pemenang.', inline: true },
      { name: '🛡️ Klaim Garansi Order', value: 'Siapkan kode tiket/invoice & screenshot kendala untuk dicek cepat.', inline: true }
    )
    .setFooter({ text: `${guildName} • Klaim & Garansi Otomatis 24/7` })
    .setTimestamp();

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId('warranty:claim')
      .setLabel('Klaim Garansi')
      .setEmoji('🛡️')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId('warranty:prize')
      .setLabel('Klaim Hadiah Giveaway')
      .setEmoji('🎁')
      .setStyle(ButtonStyle.Success)
  );

  return { embeds: [embed], components: [row], allowedMentions: { parse: [] as readonly [] } };
}

export async function openClaimTicketChannel(params: {
  guild: Guild;
  gData: GuildViennaData;
  userId: string;
  userTag: string;
  kind: 'warranty' | 'giveaway_claim';
  title: string;
  details: string;
  deadlineMinutes?: number;
}): Promise<{ ok: true; channelId: string; code: string } | { ok: false; error: string }> {
  const { guild, gData, userId, userTag, kind, title, details, deadlineMinutes = 0 } = params;
  const wCfg = ensureWarrantyConfig(gData);
  const existing = gData.activeTickets.find(
    (t) =>
      t.userId === userId &&
      t.type === 'report' &&
      (t.productCode === (kind === 'giveaway_claim' ? 'CLAIM-GW' : 'WARRANTY'))
  );
  if (existing) {
    const ch = guild.channels.cache.get(existing.channelId);
    if (ch) {
      return { ok: false, error: `Kamu sudah memiliki tiket klaim aktif di <#${existing.channelId}>.` };
    }
  }

  const code = crypto.randomBytes(3).toString('hex').slice(0, 5).toLowerCase();
  const safeName = userTag.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12) || 'member';
  const channelName = `${kind === 'giveaway_claim' ? 'klaim' : 'garansi'}-${safeName}-${code}`;
  const parentId = wCfg.categoryId || gData.ticket.reportCategoryId || undefined;

  const overwrites: Array<{ id: string; deny?: bigint[]; allow?: bigint[] }> = [
    { id: guild.id, deny: [PermissionFlagsBits.ViewChannel] },
    {
      id: userId,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.AttachFiles,
        PermissionFlagsBits.ReadMessageHistory,
      ],
    },
  ];
  if (gData.adminRoleId) {
    overwrites.push({
      id: gData.adminRoleId,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.ManageMessages,
      ],
    });
  }
  if (gData.modRoleId && gData.modRoleId !== gData.adminRoleId) {
    overwrites.push({
      id: gData.modRoleId,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
      ],
    });
  }

  try {
    const created = await guild.channels.create({
      name: channelName,
      type: ChannelType.GuildText,
      parent: parentId || undefined,
      permissionOverwrites: overwrites,
      reason: `Tiket ${title} oleh ${userTag}`,
    });

    const now = Date.now();
    gData.activeTickets.push({
      code,
      channelId: created.id,
      userId,
      username: userTag,
      type: 'report',
      productCode: kind === 'giveaway_claim' ? 'CLAIM-GW' : 'WARRANTY',
      parentId: created.parentId ?? null,
      inExpectedCategory: Boolean(parentId && created.parentId === parentId),
      createdAt: now,
      lastActivityAt: now,
    });

    const deadlineText =
      deadlineMinutes > 0
        ? `\n⏱️ **Batas Respon Admin / Klaim:** <t:${Math.floor((now + deadlineMinutes * 60_000) / 1000)}:R>`
        : '';

    const embed = new EmbedBuilder()
      .setColor(kind === 'giveaway_claim' ? 0x10b981 : 0x0ea5e9)
      .setTitle(title)
      .setDescription(`${details}${deadlineText}`)
      .addFields(
        { name: 'Pemohon', value: `<@${userId}>`, inline: true },
        { name: 'Kode Tiket', value: `\`#${code}\``, inline: true }
      )
      .setTimestamp(now);

    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(`vienna_ticket_close:${code}`)
        .setLabel('Tutup Tiket')
        .setEmoji('🔒')
        .setStyle(ButtonStyle.Secondary)
    );

    const mentionUsers = [userId];
    const mentionRoles = gData.adminRoleId ? [gData.adminRoleId] : [];
    await created.send({
      content: `${gData.adminRoleId ? `<@&${gData.adminRoleId}> ` : ''}<@${userId}>`,
      embeds: [embed],
      components: [row],
      allowedMentions: { users: mentionUsers, roles: mentionRoles, parse: [] },
    });

    return { ok: true, channelId: created.id, code };
  } catch (err) {
    return {
      ok: false,
      error: `Gagal membuat channel tiket klaim: ${err instanceof Error ? err.message : 'izin kurang'}`,
    };
  }
}

export function ensureBackupConfig(store: PersistedStore): BackupConfig {
  const base = createDefaultBackupConfig();
  const cur = store.backupConfig;
  if (!cur) {
    store.backupConfig = base;
    return base;
  }
  store.backupConfig = {
    enabled: cur.enabled !== false,
    intervalHours: Math.max(1, Math.min(168, Math.floor(Number(cur.intervalHours) || 6))),
    maxKeep: Math.max(3, Math.min(100, Math.floor(Number(cur.maxKeep) || 15))),
    lastBackupAt: typeof cur.lastBackupAt === 'number' ? cur.lastBackupAt : null,
  };
  return store.backupConfig;
}

export function getBackupDir(): string {
  return path.resolve(path.dirname(getDataFilePath()), 'backups');
}

function resolveSafeBackupPath(name: string): string | null {
  const trimmed = name.trim();
  if (!SAFE_BACKUP_NAME_RE.test(trimmed)) return null;
  const dir = getBackupDir();
  const resolved = path.resolve(dir, trimmed);
  if (!resolved.startsWith(dir + path.sep)) return null;
  return resolved;
}

export function listStoreBackups(): BackupFileInfo[] {
  const dir = getBackupDir();
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir);
  const list: BackupFileInfo[] = [];
  for (const name of entries) {
    if (!SAFE_BACKUP_NAME_RE.test(name)) continue;
    const full = path.resolve(dir, name);
    try {
      const stat = fs.statSync(full);
      if (stat.isFile()) {
        list.push({ name, sizeBytes: stat.size, createdAt: stat.mtimeMs });
      }
    } catch {
      // Ignore vanished file
    }
  }
  return list.sort((a, b) => b.createdAt - a.createdAt);
}

export function createStoreBackup(store: PersistedStore, label = 'manual', now = Date.now()): BackupFileInfo {
  const cfg = ensureBackupConfig(store);
  const dir = getBackupDir();
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const safeLabel = label.toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 16) || 'auto';
  const stamp = new Date(now).toISOString().replace(/[:.]/g, '-');
  const name = `backup-${safeLabel}-${stamp}.json`;
  const target = path.resolve(dir, name);
  fs.writeFileSync(target, JSON.stringify(store, null, 2), 'utf8');
  cfg.lastBackupAt = now;
  const stat = fs.statSync(target);

  // Prune old backups beyond maxKeep
  const all = listStoreBackups();
  for (const old of all.slice(cfg.maxKeep)) {
    const oldPath = resolveSafeBackupPath(old.name);
    if (oldPath && fs.existsSync(oldPath)) {
      try {
        fs.unlinkSync(oldPath);
      } catch {
        // Ignore prune error
      }
    }
  }

  return { name, sizeBytes: stat.size, createdAt: stat.mtimeMs };
}

export function readStoreBackup(name: string): { ok: true; data: Partial<PersistedStore>; path: string } | { ok: false; error: string } {
  const full = resolveSafeBackupPath(name);
  if (!full || !fs.existsSync(full)) {
    return { ok: false, error: 'File backup tidak ditemukan.' };
  }
  try {
    const raw = fs.readFileSync(full, 'utf8');
    const parsed = JSON.parse(raw) as Partial<PersistedStore>;
    if (!parsed || typeof parsed !== 'object' || !parsed.guilds) {
      return { ok: false, error: 'Format file backup tidak valid.' };
    }
    return { ok: true, data: parsed, path: full };
  } catch {
    return { ok: false, error: 'Gagal membaca atau mem-parsing file backup.' };
  }
}

export function deleteStoreBackup(name: string): boolean {
  const full = resolveSafeBackupPath(name);
  if (!full || !fs.existsSync(full)) return false;
  fs.unlinkSync(full);
  return true;
}

export function runScheduledBackupTick(store: PersistedStore, now = Date.now()): BackupFileInfo | null {
  const cfg = ensureBackupConfig(store);
  if (!cfg.enabled) return null;
  const intervalMs = cfg.intervalHours * 3_600_000;
  if (cfg.lastBackupAt && now - cfg.lastBackupAt < intervalMs) return null;
  const created = createStoreBackup(store, 'auto', now);
  saveStore(store);
  return created;
}

export function ensureFlashSales(gData: GuildViennaData): FlashSaleItem[] {
  if (!Array.isArray(gData.flashSales)) {
    gData.flashSales = [];
  }
  return gData.flashSales;
}

export function createFlashSaleRecord(params: {
  gData: GuildViennaData;
  productCode: string;
  salePrice: number;
  channelId: string;
  announce?: boolean;
  startsAt?: number;
  endsAt: number;
  now?: number;
}): { ok: true; item: FlashSaleItem } | { ok: false; error: string } {
  const { gData, productCode, salePrice, channelId, announce = true, now = Date.now() } = params;
  const cleanCode = productCode.trim().toUpperCase();
  const product = gData.products.find((p) => p.code.toUpperCase() === cleanCode);
  if (!product) {
    return { ok: false, error: `Produk dengan kode "${cleanCode}" tidak ditemukan di server ini.` };
  }
  const safeSalePrice = Math.floor(Number(salePrice));
  if (!Number.isFinite(safeSalePrice) || safeSalePrice < 100 || safeSalePrice >= product.price) {
    return {
      ok: false,
      error: `Harga flash sale harus lebih kecil dari harga normal (${formatRupiah(product.price)}) dan minimal Rp 100.`,
    };
  }
  const startsAt = Math.max(now - 60_000, params.startsAt ?? now);
  if (!Number.isFinite(params.endsAt) || params.endsAt <= startsAt + 30_000) {
    return { ok: false, error: 'Waktu selesai harus minimal 1 menit setelah waktu mulai.' };
  }

  const list = ensureFlashSales(gData);
  const overlapping = list.find(
    (f) =>
      f.productCode.toUpperCase() === cleanCode &&
      (f.status === 'scheduled' || f.status === 'active')
  );
  if (overlapping) {
    return { ok: false, error: `Produk ${cleanCode} sudah memiliki flash sale aktif/terjadwal (#${overlapping.id}).` };
  }

  const item: FlashSaleItem = {
    id: crypto.randomUUID().slice(0, 8),
    productCode: product.code,
    productName: product.name,
    originalPrice: product.price,
    salePrice: safeSalePrice,
    channelId: channelId.trim(),
    announce,
    startsAt,
    endsAt: params.endsAt,
    status: 'scheduled',
    startedAnnouncedAt: null,
    endedAt: null,
    createdAt: now,
  };
  list.unshift(item);
  if (list.length > MAX_FLASH_SALES_PER_GUILD) {
    gData.flashSales = list.slice(0, MAX_FLASH_SALES_PER_GUILD);
  }
  return { ok: true, item };
}

export function buildFlashSaleEmbed(item: FlashSaleItem, state: 'active' | 'ended', guildName: string): EmbedBuilder {
  const discountPct =
    item.originalPrice > 0
      ? Math.max(1, Math.round(((item.originalPrice - item.salePrice) / item.originalPrice) * 100))
      : 0;
  if (state === 'active') {
    return new EmbedBuilder()
      .setColor(0xf43f5e)
      .setTitle(`⚡ FLASH SALE -${discountPct}% • ${item.productName}`)
      .setDescription(
        [
          `Kode Produk: \`${item.productCode}\``,
          `Harga Normal: ~~${formatRupiah(item.originalPrice)}~~`,
          `Harga Promo: **${formatRupiah(item.salePrice)}**`,
          '',
          `⏳ Berakhir: <t:${Math.floor(item.endsAt / 1000)}:R> (<t:${Math.floor(item.endsAt / 1000)}:f>)`,
          'Segera klik tombol **Buy** di katalog sebelum harga kembali normal!',
        ].join('\n')
      )
      .setFooter({ text: `${guildName} • Flash Sale Otomatis #${item.id}` })
      .setTimestamp(item.startsAt);
  }
  return new EmbedBuilder()
    .setColor(0x64748b)
    .setTitle(`🏁 Flash Sale Berakhir • ${item.productName}`)
    .setDescription(
      `Flash sale untuk **${item.productName}** (\`${item.productCode}\`) telah selesai. Harga otomatis kembali ke **${formatRupiah(item.originalPrice)}**.`
    )
    .setFooter({ text: `${guildName} • Flash Sale #${item.id}` })
    .setTimestamp();
}

export async function runFlashSalesTick(params: {
  client?: Client | null;
  store: PersistedStore;
  onLog?: (cat: 'flashsale', title: string, detail: string) => void;
  now?: number;
}): Promise<{ started: number; ended: number }> {
  const { client = null, store, onLog, now = Date.now() } = params;
  let started = 0;
  let ended = 0;
  let dirty = false;

  for (const [guildId, gData] of Object.entries(store.guilds)) {
    const list = ensureFlashSales(gData);
    for (const item of list) {
      const prod = gData.products.find(
        (p) => p.code.toUpperCase() === item.productCode.toUpperCase()
      );
      if (item.status === 'scheduled' && now >= item.startsAt && now < item.endsAt) {
        if (prod) {
          item.originalPrice = prod.price;
          prod.price = item.salePrice;
          prod.updatedAt = now;
        }
        item.status = 'active';
        item.startedAnnouncedAt = now;
        dirty = true;
        started += 1;
        onLog?.('flashsale', `Flash sale dimulai: ${item.productName}`, `${formatRupiah(item.originalPrice)} → ${formatRupiah(item.salePrice)}`);
        if (client && item.announce && item.channelId) {
          const guild = client.guilds.cache.get(guildId);
          const ch = guild?.channels.cache.get(item.channelId);
          if (guild && ch && ch.isTextBased() && 'send' in ch) {
            await ch.send({
              embeds: [buildFlashSaleEmbed(item, 'active', guild.name)],
              allowedMentions: { parse: [] },
            }).catch(() => undefined);
          }
        }
      } else if (item.status === 'active' && now >= item.endsAt) {
        if (prod) {
          prod.price = item.originalPrice;
          prod.updatedAt = now;
        }
        item.status = 'ended';
        item.endedAt = now;
        dirty = true;
        ended += 1;
        onLog?.('flashsale', `Flash sale selesai: ${item.productName}`, `Harga kembali ${formatRupiah(item.originalPrice)}`);
        if (client && item.announce && item.channelId) {
          const guild = client.guilds.cache.get(guildId);
          const ch = guild?.channels.cache.get(item.channelId);
          if (guild && ch && ch.isTextBased() && 'send' in ch) {
            await ch.send({
              embeds: [buildFlashSaleEmbed(item, 'ended', guild.name)],
              allowedMentions: { parse: [] },
            }).catch(() => undefined);
          }
        }
      }
    }
  }

  if (dirty) saveStore(store);
  return { started, ended };
}

export function computeGuildAnalytics(guildId: string, gData: GuildViennaData): AnalyticsSummary {
  const invoices = gData.invoices ?? [];
  const totalInvoices = invoices.length;
  const paidList = invoices.filter((i) => i.status === 'paid');
  const paidInvoices = paidList.length;
  const pendingInvoices = invoices.filter((i) => i.status === 'pending').length;
  const unpaidInvoices = invoices.filter((i) => i.status === 'unpaid').length;
  const deniedInvoices = invoices.filter((i) => i.status === 'denied').length;
  const conversionRatePct =
    totalInvoices > 0 ? Math.round((paidInvoices / totalInvoices) * 1000) / 10 : 0;
  const totalRevenue = paidList.reduce((sum, i) => sum + Math.max(0, i.amount || 0), 0);
  const avgOrderValue = paidInvoices > 0 ? Math.round(totalRevenue / paidInvoices) : 0;

  // Peak hours in WIB (UTC+7)
  const peakHoursWib = Array.from({ length: 24 }, (_, hour) => ({ hour, orders: 0, revenue: 0 }));
  for (const inv of invoices) {
    const wibMs = inv.createdAt + 7 * 3_600_000;
    const hour = new Date(wibMs).getUTCHours();
    const bucket = peakHoursWib[hour];
    if (bucket) {
      bucket.orders += 1;
      if (inv.status === 'paid') bucket.revenue += Math.max(0, inv.amount || 0);
    }
  }
  let peakHour = 0;
  for (const b of peakHoursWib) {
    if (b.orders > peakHoursWib[peakHour].orders) peakHour = b.hour;
  }

  // Top products
  const prodMap = new Map<string, { product: string; count: number; revenue: number }>();
  for (const inv of paidList) {
    const key = (inv.product || 'Lainnya').trim();
    const cur = prodMap.get(key) ?? { product: key, count: 0, revenue: 0 };
    cur.count += 1;
    cur.revenue += Math.max(0, inv.amount || 0);
    prodMap.set(key, cur);
  }
  const topProducts = [...prodMap.values()].sort((a, b) => b.revenue - a.revenue).slice(0, 8);

  // Promo performance
  const promoMap = new Map<string, { totalDiscountGiven: number; revenueFromPromo: number }>();
  for (const inv of invoices) {
    const code = inv.appliedPromoCode?.toUpperCase();
    if (!code) continue;
    const cur = promoMap.get(code) ?? { totalDiscountGiven: 0, revenueFromPromo: 0 };
    cur.totalDiscountGiven += Math.max(0, inv.discountAmount || 0);
    if (inv.status === 'paid') cur.revenueFromPromo += Math.max(0, inv.amount || 0);
    promoMap.set(code, cur);
  }
  const promoPerformance = (gData.promoCodes ?? [])
    .map((p) => {
      const m = promoMap.get(p.code.toUpperCase()) ?? { totalDiscountGiven: 0, revenueFromPromo: 0 };
      return {
        code: p.code,
        usedCount: p.usedCount,
        maxUses: p.maxUses,
        totalDiscountGiven: m.totalDiscountGiven,
        revenueFromPromo: m.revenueFromPromo,
        active: p.active,
      };
    })
    .sort((a, b) => b.usedCount - a.usedCount)
    .slice(0, 10);

  // Top inviters
  const topInviters = Object.entries(gData.inviteCounts ?? {})
    .map(([userId, invites]) => ({ userId, invites }))
    .filter((i) => i.invites > 0)
    .sort((a, b) => b.invites - a.invites)
    .slice(0, 8);

  return {
    guildId,
    totalInvoices,
    paidInvoices,
    pendingInvoices,
    unpaidInvoices,
    deniedInvoices,
    conversionRatePct,
    totalRevenue,
    avgOrderValue,
    peakHoursWib,
    peakHour,
    topProducts,
    promoPerformance,
    topInviters,
  };
}

let remindersInFlight = false;

export async function runTicketRemindersTick(params: {
  client: Client;
  store: PersistedStore;
  onLog?: (cat: 'reminder', title: string, detail: string) => void;
  now?: number;
}): Promise<{ reminded: number; autoClosed: number }> {
  if (remindersInFlight) return { reminded: 0, autoClosed: 0 };
  remindersInFlight = true;
  let reminded = 0;
  let autoClosed = 0;
  let dirty = false;

  try {
    const { client, store, onLog, now = Date.now() } = params;
    for (const [guildId, gData] of Object.entries(store.guilds)) {
      const cfg = ensureReminderConfig(gData);
      if (!cfg.enabled) continue;
      const guild = client.guilds.cache.get(guildId);
      if (!guild) continue;

      const remindMs = cfg.remindAfterMinutes * 60_000;
      const unpaidRemindMs = cfg.unpaidRemindAfterMinutes * 60_000;
      const autoCloseMs = cfg.autoCloseAfterMinutes > 0 ? cfg.autoCloseAfterMinutes * 60_000 : 0;

      for (const ticket of [...gData.activeTickets]) {
        const hasSettledOrPendingInvoice = gData.invoices.some(
          (i) =>
            i.channelId === ticket.channelId &&
            (i.status === 'paid' || i.status === 'pending')
        );
        if (hasSettledOrPendingInvoice) continue;
        const unpaidInv = gData.invoices.find(
          (i) => i.channelId === ticket.channelId && i.status === 'unpaid'
        );
        const lastTouch = ticket.lastActivityAt ?? ticket.createdAt;
        const idleMs = now - lastTouch;
        const lastRem = unpaidInv?.lastReminderAt ?? ticket.lastReminderAt ?? 0;

        if (autoCloseMs > 0 && idleMs >= autoCloseMs && lastRem > 0 && now - lastRem >= 10 * 60_000) {
          const ch = guild.channels.cache.get(ticket.channelId);
          if (ch && ch.isTextBased() && 'send' in ch) {
            await ch.send({
              content: `🔒 Tiket **#${ticket.code}** ditutup otomatis karena tidak ada aktivitas lebih dari **${cfg.autoCloseAfterMinutes} menit**. Silakan buka tiket baru jika masih memerlukan bantuan.`,
              allowedMentions: { parse: [] },
            }).catch(() => undefined);
          }
          if (ch && 'delete' in ch && typeof ch.delete === 'function') {
            await ch.delete('Auto-close tiket tidak aktif').catch(() => undefined);
          }
          gData.activeTickets = gData.activeTickets.filter((t) => t.channelId !== ticket.channelId);
          autoClosed += 1;
          dirty = true;
          onLog?.('reminder', `Tiket #${ticket.code} ditutup otomatis`, `Tidak aktif > ${cfg.autoCloseAfterMinutes} menit`);
          continue;
        }

        // Send at most ONE friendly reminder per ticket/unpaid invoice so we never spam every 20 minutes
        if (lastRem > 0) continue;

        const threshold = unpaidInv ? unpaidRemindMs : remindMs;
        if (idleMs >= threshold) {
          const ch = guild.channels.cache.get(ticket.channelId);
          if (ch && ch.isTextBased() && 'send' in ch) {
            const botUserId = client.user?.id ?? '';
            const msgApi = (ch as { messages?: { fetch?: (opts: { limit: number }) => Promise<{ values?: () => Iterable<{ author?: { id?: string }; content?: string }> }> } }).messages;
            if (botUserId && typeof msgApi?.fetch === 'function') {
              try {
                const recent = await msgApi.fetch({ limit: 10 });
                const list = [...(recent?.values?.() ?? [])];
                const alreadySent = list.some(
                  (m) =>
                    m.author?.id === botUserId &&
                    typeof m.content === 'string' &&
                    (m.content.startsWith('⏰') || m.content.toLowerCase().includes('pengingat ramah'))
                );
                if (alreadySent) {
                  ticket.lastReminderAt = now;
                  if (unpaidInv) unpaidInv.lastReminderAt = now;
                  dirty = true;
                  continue;
                }
              } catch {
                // Proceed if missing ReadMessageHistory permission
              }
            }

            const text = cfg.remindMessage.replace(/\{user\}/g, `<@${ticket.userId}>`);
            await ch.send({
              content: `⏰ ${text}`,
              allowedMentions: { users: [ticket.userId], parse: [] },
            }).catch(() => undefined);
            ticket.lastReminderAt = now;
            if (unpaidInv) unpaidInv.lastReminderAt = now;
            reminded += 1;
            dirty = true;
            onLog?.('reminder', `Reminder terkirim ke tiket #${ticket.code}`, `<@${ticket.userId}>`);
          }
        }
      }
    }
    if (dirty) saveStore(store);
  } finally {
    remindersInFlight = false;
  }
  return { reminded, autoClosed };
}

export function getOrEnsureGuild(store: PersistedStore, guildId: string): GuildViennaData {
  return ensureGuildData(store, guildId);
}
