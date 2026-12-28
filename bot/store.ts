import fs from 'node:fs';
import path from 'node:path';
import type {
  AutoResponderRule,
  BotSettings,
  CustomCommand,
  GuildStructureSnapshot,
  GuildViennaData,
  ManualProduct,
  SharedProduct,
  VercelBridgeConfig,
} from '../src/types.ts';
import {
  DEFAULT_PURCHASE_WELCOME_TEMPLATE,
  createDefaultStoreStatus,
} from './storeSuite.ts';
import { createDefaultPromoConfig } from './promo.ts';
import { createDefaultLevelingConfig } from './leveling.ts';
import { createDefaultStoreProConfig } from './storePro.ts';
import type {
  BackupConfig,
  ReminderConfig,
  SecurityConfig,
  WarrantyConfig,
} from '../src/types.ts';

export const DEFAULT_INVITER_TEMPLATE = [
  '> 💎 **WELCOME TO {SERVER}** 💎',
  '> *Tempat Top-Up Robux Cepat, Legal & Terpercaya*',
  '',
  '▸ **Member :** {user}',
  '▸ **Diundang oleh :** {userinvite}',
  '▸ **Total Invite :** {total}',
].join('\n');

export function createDefaultSecurityConfig(): SecurityConfig {
  return {
    blacklistEnabled: true,
    blacklistedUsers: [],
    minAccountAgeDays: 0,
    blockTicketCreate: true,
    blockPromoClaim: true,
    blockGiveawayJoin: true,
  };
}

export function createDefaultReminderConfig(): ReminderConfig {
  return {
    enabled: false,
    remindAfterMinutes: 30,
    unpaidRemindAfterMinutes: 20,
    autoCloseAfterMinutes: 0,
    remindMessage:
      'Halo {user}, pengingat ramah: tiket/pembayaran kamu masih menunggu konfirmasi. Silakan upload bukti pembayaran atau balas pesan ini agar pesanan segera diproses!',
  };
}

export function createDefaultWarrantyConfig(): WarrantyConfig {
  return {
    enabled: true,
    channelId: '',
    categoryId: '',
    panelTitle: '🛡️ Pusat Klaim Hadiah & Garansi',
    panelDescription:
      'Menang giveaway atau mengalami kendala pada pesanan Robux? Klik tombol di bawah untuk membuka tiket klaim/garansi prioritas bersama admin kami.',
    panelMessageId: '',
    defaultClaimMinutes: 30,
  };
}

export function createDefaultBackupConfig(): BackupConfig {
  return {
    enabled: true,
    intervalHours: 6,
    maxKeep: 15,
    lastBackupAt: null,
  };
}

export const DEFAULT_GUILD_ID =
  (process.env.DISCORD_GUILD_ID ?? '').trim() || '1512484368466182174';

export const DEFAULT_APPLICATION_ID =
  (process.env.DISCORD_APPLICATION_ID ?? '').trim();

const DEFAULT_ASSETS = {
  welcomeBackgroundUrl: (process.env.WELCOME_BACKGROUND_URL ?? '').trim(),
  verifyBannerUrl:
    (process.env.VERIFY_BANNER_URL ?? '').trim() ||
    'https://cdn.discordapp.com/attachments/1512484369431003198/1561741773515264020/8C6F6662-6164-4E7E-9050-03A7C26F52B8.gif?ex=6ad774de&is=6ad6235e&hm=d6f0382ba879d6497ee5215c4b85904340739af12db5e3f2641b31dbc1cacbc2&',
  ticketBannerUrl:
    (process.env.TICKET_BANNER_URL ?? '').trim() ||
    'https://cdn.discordapp.com/attachments/1512484369431003198/1561741772923732029/352CE606-63C1-4C14-9BC3-0FD317B6D007.gif?ex=6ad774de&is=6ad6235e&hm=ee170aaa25e378438f8f317d55dc03a94a18bd0866786aa4387ed5dcc4a99493&',
  qrisImageUrl:
    (process.env.QRIS_IMAGE_URL ?? '').trim() ||
    'https://cdn.discordapp.com/attachments/1512484369431003198/1562739955459952650/5FB83036-F972-487A-B653-F3A552E6F6A8.jpg?ex=6adb167f&is=6ad9c4ff&hm=dd15505467ced94813d108ed4888124731ebbc295dc6cb861404095dce852389',
  paymentLogImageUrl:
    (process.env.PAYMENT_LOG_IMAGE_URL ?? '').trim() ||
    'https://cdn.discordapp.com/attachments/1512484369431003198/1563100863113732206/thanks_banner_585x75_uncut_v2.png?ex=6adc669e&is=6adb151e&hm=59a11e423fe8a72320c4c14c570c907883645f959d8ca9658367762d9ebf1ccf&',
};

export interface PersistedStore {
  settings: BotSettings;
  commands: CustomCommand[];
  autoResponders: AutoResponderRule[];
  guilds: Record<string, GuildViennaData>;
  sharedProducts?: SharedProduct[];
  structureSnapshots?: Record<string, GuildStructureSnapshot>;
  bridgeConfig?: VercelBridgeConfig;
  backupConfig?: import('../src/types.ts').BackupConfig;
}

export function getDataFilePath(): string {
  return process.env.VIENNA_DATA_PATH?.trim()
    ? path.resolve(process.env.VIENNA_DATA_PATH.trim())
    : path.resolve(process.cwd(), 'data', 'guilds.json');
}

export function getImageCacheDir(): string {
  return path.resolve(path.dirname(getDataFilePath()), 'image-cache', 'configured');
}

export function getUploadedAssetsDir(): string {
  return path.resolve(path.dirname(getDataFilePath()), 'image-cache', 'uploads');
}

export function createDefaultGuildData(guildId: string): GuildViennaData {
  const verifyRoleId = (process.env.VERIFY_ROLE_ID ?? '').trim() || '1555831898562101268';
  const adminRoleId = (process.env.DISCORD_ADMIN_ROLE_ID ?? '').trim() || '1512598450674598119';
  return {
    guildId,
    applicationId: DEFAULT_APPLICATION_ID,
    adminRoleId,
    modRoleId: '',
    modLogChannelId: '1562058729048903791',
    orderChannelId: (process.env.ORDER_CHANNEL_ID ?? '').trim() || '1561228218961236019',
    welcomeChannelId: '1555821969687977984',
    welcomeTitle: '𝑾𝒆𝒍𝒄𝒐𝒎𝒆, {user}!\nTo the Royal House Vallencourt.',
    welcomeDescription: '',
    welcomeBackgroundUrl: DEFAULT_ASSETS.welcomeBackgroundUrl,
    inviterChannelId: '',
    inviterTemplate: DEFAULT_INVITER_TEMPLATE,
    inviteCounts: {},
    verify: {
      channelId: (process.env.VERIFY_CHANNEL_ID ?? '').trim() || '1555822429580959844',
      panelMessageId: '1563152968004411442',
      verifyRoleId,
      resetRoleId: (process.env.RESET_VERIFY_ROLE_ID ?? '').trim() || '1512598450674598119',
    },
    verifyBannerUrl: DEFAULT_ASSETS.verifyBannerUrl,
    verifyRecords: {},
    ticket: {
      panelChannelId:
        (process.env.TICKET_PANEL_CHANNEL_ID ?? '').trim() || '1561228218961236019',
      panelMessageId: '1563903273293844601',
      panelTitle: '୨୧ 𝐓𝐢𝐜𝐤𝐞𝐭 𝐂𝐞𝐧𝐭𝐞𝐫',
      panelDescription:
        '**Choose a button below:**\n * <:purn:>  Buy — Purchase products or services.\n * <:warn:>  Report — Submit a report or complaint.\n * <:asking:>  Ask — Ask questions or get help.',
      panelFooter: '© Guard Sistem Linux Store — We Appreciate Your Support!',
      purchaseCategoryId: '1563152614785417366',
      reportCategoryId: '1563152810776858664',
      questionCategoryId: '1563152707575873632',
      memberRoleId: verifyRoleId,
      purchaseLogChannelId:
        (process.env.PURCHASE_LOG_CHANNEL_ID ?? '').trim() || '1562754967499182131',
      vouchChannelId: '',
      transcriptChannelId: '',
      dmTranscript: false,
      purchaseWelcomeEnabled: true,
      purchaseWelcomeMessage: DEFAULT_PURCHASE_WELCOME_TEMPLATE,
    },
    ticketBannerUrl: DEFAULT_ASSETS.ticketBannerUrl,
    qrisImageUrl: DEFAULT_ASSETS.qrisImageUrl,
    paymentLogImageUrl: DEFAULT_ASSETS.paymentLogImageUrl,
    activeTickets: [],
    usedTicketCodes: ['NNHDP', 'UUJ3X', 'WXRIV'],
    invoices: [],
    products: [],
    storeStatus: createDefaultStoreStatus(),
    vouches: [],
    transcripts: [],
    promoConfig: createDefaultPromoConfig(),
    promoCodes: [],
    customerProfiles: {},
    levelingConfig: createDefaultLevelingConfig(),
    levelProfiles: {},
    levelLogs: [],
    giveaways: [],
    securityConfig: createDefaultSecurityConfig(),
    reminderConfig: createDefaultReminderConfig(),
    warrantyConfig: createDefaultWarrantyConfig(),
    flashSales: [],
    warnings: {},
    modCases: [],
    autoMod: {
      antiSpam: true,
      antiLink: true,
      mentionSpam: true,
      inviteFilter: true,
      antiPhishing: true,
      antiPorn: true,
      antiImageSpam: true,
      autoEscalate: true,
      allowedDomains: [],
      blockedDomains: [],
      punishments: {
        antiSpam: 'timeout',
        antiLink: 'warn',
        mentionSpam: 'timeout',
        inviteFilter: 'warn',
        antiPhishing: 'ban',
        antiPorn: 'ban',
        antiImageSpam: 'timeout',
      },
    },
  };
}

export const DEFAULT_STORE: PersistedStore = {
  backupConfig: createDefaultBackupConfig(),
  settings: {
    prefix: '!',
    presenceStatus: 'online',
    activityType: 'Watching',
    activityText: 'Linux Store 24/7',
    welcomeEnabled: true,
    welcomeChannelId: '1555821969687977984',
    welcomeTitle: '𝑾𝒆𝒍𝒄𝒐𝒎𝒆, {user}!\nTo the Royal House Vallencourt.',
    welcomeMessage: '',
    autoKeepAlivePing: true,
    storeName: (process.env.PAYMENT_LOG_STORE_NAME ?? 'Linux Store').trim() || 'Linux Store',
    paymentLogTitleTemplate: '{store} — {ticket}',
    paymentLogBodyTemplate: '**User**\n└ » {user}\n\n**Item**\n└ » {product}\n\n**Total**\n└ » {amount}',
    paymentLogFooterTemplate: 'Pierre Store • Purchase Log • ✅ VERIFIED',
  },
  commands: [
    {
      id: 'cmd-halo',
      trigger: 'halo',
      description: 'Menyapa member yang memanggil bot',
      response: 'Halo! Guard Sistem Linux Store online 24 jam dan siap melayani di server ini.',
      isEmbed: true,
      embedColor: '#4F46E5',
      enabled: true,
      usageCount: 0,
    },
    {
      id: 'cmd-aturan',
      trigger: 'aturan',
      description: 'Ringkasan aturan komunitas & transaksi',
      response:
        '1. Hormati sesama member.\n2. Dilarang spam atau promosi tanpa izin.\n3. Transaksi resmi hanya melalui sistem tiket & QRIS bot.',
      isEmbed: true,
      embedColor: '#0EA5E9',
      enabled: true,
      usageCount: 0,
    },
  ],
  autoResponders: [
    {
      id: 'ar-order',
      keyword: 'cara order',
      matchType: 'contains',
      reply: 'Untuk melakukan pemesanan, silakan buka tiket **Buy** di panel tiket server ya!',
      enabled: true,
      hitCount: 0,
    },
  ],
  guilds: {},
  sharedProducts: [],
  structureSnapshots: {},
  bridgeConfig: {
    enabled: false,
    vercelAppUrl: (process.env.VERCEL_APP_URL ?? '').trim(),
    deployHookUrl: (process.env.VERCEL_DEPLOY_HOOK_URL ?? '').trim(),
    autoSyncOnChange: true,
    syncSecret: '',
    lastSyncAt: null,
    lastSyncDirection: null,
    lastSyncStatus: null,
    lastSyncMessage: null,
  },
};

export function loadStore(): PersistedStore {
  const dataFile = getDataFilePath();
  try {
    const dir = path.dirname(dataFile);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const cacheDir = getImageCacheDir();
    if (!fs.existsSync(cacheDir)) {
      fs.mkdirSync(cacheDir, { recursive: true });
    }
    const uploadsDir = getUploadedAssetsDir();
    if (!fs.existsSync(uploadsDir)) {
      fs.mkdirSync(uploadsDir, { recursive: true });
    }
    if (!fs.existsSync(dataFile)) {
      const initial = structuredClone(DEFAULT_STORE);
      initial.guilds[DEFAULT_GUILD_ID] = createDefaultGuildData(DEFAULT_GUILD_ID);
      fs.writeFileSync(dataFile, JSON.stringify(initial, null, 2), 'utf8');
      return initial;
    }
    const raw = fs.readFileSync(dataFile, 'utf8');
    const parsed = JSON.parse(raw) as Partial<PersistedStore>;
    if (parsed.guilds !== undefined && (!parsed.guilds || typeof parsed.guilds !== 'object' || Array.isArray(parsed.guilds))) {
      throw new Error('Bentuk data penyimpanan guild tidak valid.');
    }
    const loaded: PersistedStore = {
      settings: { ...DEFAULT_STORE.settings, ...(parsed.settings ?? {}) },
      commands: Array.isArray(parsed.commands) ? parsed.commands : structuredClone(DEFAULT_STORE.commands),
      autoResponders: Array.isArray(parsed.autoResponders)
        ? parsed.autoResponders
        : structuredClone(DEFAULT_STORE.autoResponders),
      guilds: parsed.guilds && typeof parsed.guilds === 'object' ? parsed.guilds : {},
      sharedProducts: Array.isArray(parsed.sharedProducts) ? parsed.sharedProducts : [],
      structureSnapshots:
        parsed.structureSnapshots &&
        typeof parsed.structureSnapshots === 'object' &&
        !Array.isArray(parsed.structureSnapshots)
          ? parsed.structureSnapshots
          : {},
      bridgeConfig: {
        ...DEFAULT_STORE.bridgeConfig!,
        ...(parsed.bridgeConfig ?? {}),
      },
      backupConfig: {
        ...createDefaultBackupConfig(),
        ...(parsed.backupConfig ?? {}),
      },
    };
    if (Object.keys(loaded.guilds).length === 0) {
      ensureGuildData(loaded, DEFAULT_GUILD_ID);
    }
    return loaded;
  } catch (err) {
    if (err instanceof Error && err.message.includes('tidak valid')) {
      throw err;
    }
    const fallback = structuredClone(DEFAULT_STORE);
    fallback.guilds[DEFAULT_GUILD_ID] = createDefaultGuildData(DEFAULT_GUILD_ID);
    return fallback;
  }
}

export function saveStore(store: PersistedStore): void {
  const dataFile = getDataFilePath();
  const dir = path.dirname(dataFile);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const tmpPath = `${dataFile}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tmpPath, dataFile);
}

export function ensureGuildData(store: PersistedStore, guildId: string): GuildViennaData {
  const existing = store.guilds[guildId];
  const base = createDefaultGuildData(guildId);
  if (!existing) {
    store.guilds[guildId] = base;
    saveStore(store);
    return store.guilds[guildId];
  }
  const merged: GuildViennaData = {
    ...base,
    ...existing,
    applicationId: existing.applicationId || base.applicationId,
    orderChannelId: existing.orderChannelId || base.orderChannelId,
    welcomeBackgroundUrl: existing.welcomeBackgroundUrl ?? base.welcomeBackgroundUrl,
    verifyBannerUrl: existing.verifyBannerUrl || base.verifyBannerUrl,
    ticketBannerUrl: existing.ticketBannerUrl || base.ticketBannerUrl,
    qrisImageUrl: existing.qrisImageUrl || base.qrisImageUrl,
    paymentLogImageUrl: existing.paymentLogImageUrl || base.paymentLogImageUrl,
    verify: {
      channelId: existing.verify?.channelId || base.verify.channelId,
      panelMessageId: existing.verify?.panelMessageId || '',
      verifyRoleId: existing.verify?.verifyRoleId || base.verify.verifyRoleId,
      resetRoleId: existing.verify?.resetRoleId || base.verify.resetRoleId,
    },
    ticket: {
      panelChannelId: existing.ticket?.panelChannelId || base.ticket.panelChannelId,
      panelMessageId: existing.ticket?.panelMessageId || '',
      panelTitle: existing.ticket?.panelTitle || base.ticket.panelTitle,
      panelDescription: existing.ticket?.panelDescription || base.ticket.panelDescription,
      panelFooter: existing.ticket?.panelFooter ?? base.ticket.panelFooter,
      purchaseCategoryId: existing.ticket?.purchaseCategoryId || '',
      reportCategoryId: existing.ticket?.reportCategoryId || '',
      questionCategoryId: existing.ticket?.questionCategoryId || '',
      memberRoleId: existing.ticket?.memberRoleId || base.ticket.memberRoleId,
      purchaseLogChannelId:
        existing.ticket?.purchaseLogChannelId || base.ticket.purchaseLogChannelId,
      vouchChannelId: existing.ticket?.vouchChannelId ?? '',
      transcriptChannelId: existing.ticket?.transcriptChannelId ?? '',
      dmTranscript: false,
      purchaseWelcomeEnabled: existing.ticket?.purchaseWelcomeEnabled ?? true,
      purchaseWelcomeMessage:
        existing.ticket?.purchaseWelcomeMessage ?? DEFAULT_PURCHASE_WELCOME_TEMPLATE,
    },
    autoMod: {
      ...base.autoMod,
      ...(existing.autoMod ?? {}),
      allowedDomains: Array.isArray(existing.autoMod?.allowedDomains)
        ? existing.autoMod.allowedDomains
        : [],
      blockedDomains: Array.isArray(existing.autoMod?.blockedDomains)
        ? existing.autoMod.blockedDomains
        : [],
      punishments: {
        ...base.autoMod.punishments,
        ...(existing.autoMod?.punishments ?? {}),
      },
    },
    verifyRecords: existing.verifyRecords ?? {},
    inviteCounts: existing.inviteCounts ?? {},
    activeTickets: Array.isArray(existing.activeTickets) ? existing.activeTickets : [],
    usedTicketCodes: Array.isArray(existing.usedTicketCodes) ? existing.usedTicketCodes : [],
    invoices: Array.isArray(existing.invoices) ? existing.invoices : [],
    products: Array.isArray(existing.products) ? existing.products : [],
    warnings: existing.warnings ?? {},
    modCases: Array.isArray(existing.modCases) ? existing.modCases : [],
    storeStatus: {
      ...createDefaultStoreStatus(),
      ...(existing.storeStatus ?? {}),
    },
    vouches: Array.isArray(existing.vouches) ? existing.vouches : [],
    transcripts: Array.isArray(existing.transcripts) ? existing.transcripts : [],
    promoConfig: {
      ...createDefaultPromoConfig(),
      ...(existing.promoConfig ?? {}),
    },
    promoCodes: Array.isArray(existing.promoCodes) ? existing.promoCodes : [],
    customerProfiles: existing.customerProfiles ?? {},
    securityConfig: {
      ...createDefaultSecurityConfig(),
      ...(existing.securityConfig ?? {}),
      blacklistedUsers: Array.isArray(existing.securityConfig?.blacklistedUsers)
        ? existing.securityConfig.blacklistedUsers
        : [],
    },
    reminderConfig: {
      ...createDefaultReminderConfig(),
      ...(existing.reminderConfig ?? {}),
    },
    warrantyConfig: {
      ...createDefaultWarrantyConfig(),
      ...(existing.warrantyConfig ?? {}),
    },
    flashSales: Array.isArray(existing.flashSales) ? existing.flashSales : [],
    levelingConfig: {
      ...createDefaultLevelingConfig(),
      ...(existing.levelingConfig ?? {}),
      rewards:
        Array.isArray(existing.levelingConfig?.rewards) && existing.levelingConfig.rewards.length > 0
          ? existing.levelingConfig.rewards
          : createDefaultLevelingConfig().rewards,
      shopRewards:
        Array.isArray(existing.levelingConfig?.shopRewards) && existing.levelingConfig.shopRewards.length > 0
          ? existing.levelingConfig.shopRewards
          : createDefaultLevelingConfig().shopRewards,
    },
    levelProfiles: existing.levelProfiles ?? {},
    levelLogs: Array.isArray(existing.levelLogs) ? existing.levelLogs : [],
    giveaways: Array.isArray(existing.giveaways) ? existing.giveaways : [],
    storePro: {
      ...createDefaultStoreProConfig(),
      ...(existing.storePro ?? {}),
      balances:
        existing.storePro?.balances && typeof existing.storePro.balances === 'object'
          ? existing.storePro.balances
          : {},
      ledger: Array.isArray(existing.storePro?.ledger) ? existing.storePro.ledger : [],
    },
  };
  store.guilds[guildId] = merged;
  return merged;
}

export function upsertSharedProductFromManual(
  store: PersistedStore,
  product: ManualProduct,
  originGuildId?: string,
  originGuildName?: string
): SharedProduct {
  if (!Array.isArray(store.sharedProducts)) {
    store.sharedProducts = [];
  }
  const now = Date.now();
  const normalizedCode = product.code.trim().toUpperCase();
  const existingIdx = store.sharedProducts.findIndex(
    (s) => s.code.trim().toUpperCase() === normalizedCode
  );
  const next: SharedProduct = {
    id: existingIdx >= 0 ? store.sharedProducts[existingIdx].id : `shp-${product.id}`,
    code: normalizedCode,
    name: product.name,
    price: product.price,
    description: product.description,
    imageUrl: product.imageUrl,
    footer: product.footer,
    sellerName: product.sellerName,
    sellerUserId: product.sellerUserId,
    sellerQrisUrl: product.sellerQrisUrl,
    originGuildId: originGuildId ?? (existingIdx >= 0 ? store.sharedProducts[existingIdx].originGuildId : undefined),
    originGuildName:
      originGuildName ?? (existingIdx >= 0 ? store.sharedProducts[existingIdx].originGuildName : undefined),
    createdAt: existingIdx >= 0 ? store.sharedProducts[existingIdx].createdAt : now,
    updatedAt: now,
  };
  if (existingIdx >= 0) {
    store.sharedProducts[existingIdx] = next;
  } else {
    store.sharedProducts.unshift(next);
  }
  return next;
}

export function applySharedProductToGuild(
  store: PersistedStore,
  gData: GuildViennaData,
  shared: SharedProduct,
  targetChannelId: string
): ManualProduct {
  const now = Date.now();
  const normalizedCode = shared.code.trim().toUpperCase();
  const existing = gData.products.find((p) => p.code.trim().toUpperCase() === normalizedCode);
  if (existing) {
    existing.name = shared.name;
    existing.price = shared.price;
    existing.description = shared.description;
    existing.imageUrl = shared.imageUrl;
    existing.footer = shared.footer;
    existing.sellerName = shared.sellerName;
    existing.sellerUserId = shared.sellerUserId;
    existing.sellerQrisUrl = shared.sellerQrisUrl;
    existing.channelId = targetChannelId || existing.channelId;
    existing.updatedAt = now;
    saveStore(store);
    return existing;
  }
  const created: ManualProduct = {
    id: `prd-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    code: normalizedCode,
    name: shared.name,
    price: shared.price,
    description: shared.description,
    imageUrl: shared.imageUrl,
    channelId: targetChannelId,
    footer: shared.footer,
    sellerName: shared.sellerName,
    sellerUserId: shared.sellerUserId,
    sellerQrisUrl: shared.sellerQrisUrl,
    messageId: null,
    createdAt: now,
    updatedAt: now,
  };
  gData.products.unshift(created);
  saveStore(store);
  return created;
}
