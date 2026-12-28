import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import {
  ActionRowBuilder,
  ActivityType,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  Client,
  EmbedBuilder,
  Events,
  GatewayIntentBits,
  Partials,
  PermissionFlagsBits,
  REST,
  Routes,
} from 'discord.js';
import type { Guild, GuildMember } from 'discord.js';
import { buildViennaSlashCommands } from './bot/commands.ts';
import { buildAnnouncementPayloads } from './bot/announce.ts';
import type { AnnouncementBannerPosition, AnnouncementMentionMode } from './bot/announce.ts';
import {
  DEFAULT_CLOSED_CHANNEL_NAME,
  DEFAULT_OPEN_CHANNEL_NAME,
  DEFAULT_PURCHASE_WELCOME_TEMPLATE,
  DEFAULT_STORE_CLOSED_MESSAGE,
  buildSalesCsv,
  computeSalesSummary,
  ensureStoreStatus,
} from './bot/storeSuite.ts';
import {
  DEFAULT_FOLLOWUP_TEMPLATE,
  MAX_PROMO_CODES_PER_GUILD,
  buildPromoCardEmbed,
  ensurePromoConfig,
  isValidPromoCodeFormat,
  normalizePromoCode,
  recordPromoAnnouncement,
  resolveCustomerTier,
  syncPromoAnnouncementMessages,
} from './bot/promo.ts';
import { normalizeDomainList } from './bot/automod.ts';
import {
  buildGuildStructureSnapshot,
  scanGuildStructure,
} from './bot/guildScanner.ts';
import {
  buildTicketPanelPayload,
  cleanupDuplicateOrphanTicketChannel,
  getExpectedTicketCategoryId,
  handleGuildMemberAdd,
  handleGuildMemberRemove,
  handleInteractionCreate,
  handleMessageCreate,
  handleMessageReactionAdd,
  handleMessageUpdate,
  parseTicketChannelName,
  publishManualProductCard,
  refreshSavedPanelsOnStartup,
  renderInviterText,
  resolveSellerMember,
  runDueGiveawaysTick,
  runVoiceXpTick,
  sanitizeSellerName,
  syncActiveTicketsWithDiscord,
  syncGuildInviteCache,
} from './bot/handlers.ts';
import {
  DEFAULT_INVITER_TEMPLATE,
  buildFlashSaleEmbed,
  buildWarrantyPanelPayload,
  computeGuildAnalytics,
  createFlashSaleRecord,
  createStoreBackup,
  deleteStoreBackup,
  ensureBackupConfig,
  ensureFlashSales,
  ensureReminderConfig,
  ensureSecurityConfig,
  ensureWarrantyConfig,
  listStoreBackups,
  readStoreBackup,
  runFlashSalesTick,
  runScheduledBackupTick,
  runTicketRemindersTick,
} from './bot/ops.ts';
import {
  MAX_GIVEAWAYS_PER_GUILD,
  buildGiveawayButtons,
  buildGiveawayEmbed,
  createGiveawayRecord,
  ensureGiveaways,
  finalizeGiveaway,
  getTotalTickets,
} from './bot/giveaway.ts';
import {
  adjustMemberXpOrPoints,
  assignEligibleLevelRoles,
  buildLevelInfoEmbed,
  ensureLevelRewardRoles,
  ensureLevelingData,
} from './bot/leveling.ts';
import {
  controlMusic,
  destroyAllMusicSessions,
  enqueueAndPlayTracks,
  getAllMusicSnapshots,
  getMusicSnapshot,
  handleVoiceStateUpdate,
  isVoiceChannelValid,
  joinGuildVoiceChannel,
  leaveGuildVoice,
  playVoiceTestTone,
  resolveMusicTracks,
} from './bot/music.ts';
import { ensureMusicSourceApplicationEmojis } from './bot/musicIcons.ts';
import {
  adjustMemberBalance,
  autoScaffoldStoreChannels,
  buildDynamicQrisPayload,
  buildNotifPanelPayload,
  buildOrderQueueEmbed,
  buildRestockMessagePayload,
  calculateRobuxTax,
  computeOrderQueueSnapshot,
  decodeQrisPayloadFromImageBuffer,
  ensureStoreProConfig,
  parseQrisMetadata,
  renderDynamicQrisCardBuffer,
  toggleMemberReseller,
} from './bot/storePro.ts';
import {
  DEFAULT_APPLICATION_ID,
  DEFAULT_GUILD_ID,
  applySharedProductToGuild,
  ensureGuildData,
  getImageCacheDir,
  getUploadedAssetsDir,
  loadStore,
  saveStore,
  upsertSharedProductFromManual,
} from './bot/store.ts';
import type { PersistedStore } from './bot/store.ts';
import { applyDeclarativeUpdate, buildExportBundle } from './bot/importer.ts';
import {
  buildBridgeSnapshot,
  ensureBridgeConfig,
  getEffectiveSyncSecret,
  pullFromVercel,
  pushToVercel,
  sanitizeBridgeStatus,
  testVercelConnection,
  triggerVercelDeployHook,
  verifyBridgeSecret,
} from './bot/bridge.ts';
import {
  clearCachedImagePrefix,
  fetchCachedImageAttachment,
  isLocalUploadedAssetPath,
  isSafeHttpsUrl,
  renderWelcomeBannerBuffer,
  resolveImageOrPinterestUrl,
} from './bot/utils.ts';
import type {
  ActivityKind,
  ActivityLogEntry,
  AnnouncementTemplate,
  AutoModConfig,
  AutoModRuleKey,
  AutoResponderRule,
  BotConnectionState,
  BotSettings,
  BotStatusSnapshot,
  CustomCommand,
  GuildStructureTrigger,
  GuildSummary,
  GuildViennaData,
  LogCategory,
  PromoCode,
  PromoDiscountType,
  ManualProduct,
  MatchType,
  PresenceStatus,
  PunishmentType,
} from './src/types.ts';

const PORT = Number(process.env.PORT) || 3000;
const SERVER_STARTED_AT = Date.now();

let store: PersistedStore = loadStore();
const activityLogs: ActivityLogEntry[] = [];

function pushLog(type: LogCategory, summary: string, detail: string): void {
  activityLogs.unshift({
    id: crypto.randomUUID(),
    timestamp: Date.now(),
    type,
    summary,
    detail,
  });
  if (activityLogs.length > 80) {
    activityLogs.length = 80;
  }
}

let client: Client | null = null;
let botState: BotConnectionState = 'disconnected';
let botError: string | null = null;
let botReadyAt: number | null = null;
let slashCommandsRegistered = 0;
let privilegedIntentsFallback = false;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let reconnectAttempt = 0;
let botStartChain: Promise<void> = Promise.resolve();

function getTokenFromEnv(): string {
  return (process.env.DISCORD_BOT_TOKEN || '').trim();
}

function mapActivityType(kind: ActivityKind): ActivityType {
  switch (kind) {
    case 'Playing':
      return ActivityType.Playing;
    case 'Listening':
      return ActivityType.Listening;
    case 'Competing':
      return ActivityType.Competing;
    case 'Watching':
    default:
      return ActivityType.Watching;
  }
}

function applyBotPresence(): void {
  if (!client?.user) return;
  try {
    client.user.setPresence({
      status: store.settings.presenceStatus,
      activities: store.settings.activityText.trim()
        ? [
            {
              name: store.settings.activityText.trim(),
              type: mapActivityType(store.settings.activityType),
            },
          ]
        : [],
    });
  } catch {
    // Ignore transient presence errors
  }
}

function formatDuration(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  if (days > 0) return `${days}h ${hours}j ${minutes}m`;
  if (hours > 0) return `${hours}j ${minutes}m ${seconds}d`;
  if (minutes > 0) return `${minutes}m ${seconds}d`;
  return `${seconds}d`;
}

const runtimeCtx = {
  getStore: () => store,
  setStore: (next: PersistedStore) => {
    store = next;
  },
  pushLog,
  getUptimeString: () => formatDuration(botReadyAt ? Date.now() - botReadyAt : Date.now() - SERVER_STARTED_AT),
};

const structureScanTimers = new Map<string, NodeJS.Timeout>();

function isValidSnowflakeId(value: string): boolean {
  return /^\d{15,25}$/.test(value);
}

async function performGuildStructureScan(
  guild: Guild,
  trigger: GuildStructureTrigger
): Promise<ReturnType<typeof buildGuildStructureSnapshot>> {
  const snapshot = await scanGuildStructure(guild, trigger);
  store.structureSnapshots = store.structureSnapshots ?? {};
  store.structureSnapshots[guild.id] = snapshot;
  ensureGuildData(store, guild.id);
  saveStore(store);
  if (trigger === 'guild_join' || trigger === 'manual') {
    pushLog(
      'system',
      trigger === 'guild_join'
        ? `Server baru dipindai: ${guild.name}`
        : `Struktur server dipindai: ${guild.name}`,
      `${snapshot.channels.length} channel · ${snapshot.roles.length} role`
    );
    triggerAutoPushIfEnabled();
  }
  return snapshot;
}

function scheduleGuildStructureScan(guild: Guild, trigger: GuildStructureTrigger): void {
  const existing = structureScanTimers.get(guild.id);
  if (existing) clearTimeout(existing);
  const timer = setTimeout(() => {
    structureScanTimers.delete(guild.id);
    void performGuildStructureScan(guild, trigger).catch(() => undefined);
  }, 3000);
  timer.unref?.();
  structureScanTimers.set(guild.id, timer);
}

async function registerSlashCommandsForGuild(token: string, appId: string, guildId: string): Promise<void> {
  const definitions = buildViennaSlashCommands().map((cmd) => cmd.toJSON());
  const rest = new REST({ version: '10' }).setToken(token);
  await rest.put(Routes.applicationGuildCommands(appId, guildId), { body: definitions });
  pushLog('system', 'Guild slash command tersinkron', `${definitions.length} perintah Guard Sistem Linux Store aktif di server ${guildId}`);
}

async function registerSlashCommands(token: string, clientId: string, guildIds: string[] = []): Promise<void> {
  const definitions = buildViennaSlashCommands().map((cmd) => cmd.toJSON());
  const rest = new REST({ version: '10' }).setToken(token);
  const appId =
    clientId ||
    (process.env.DISCORD_APPLICATION_ID ?? '').trim() ||
    DEFAULT_APPLICATION_ID;

  const uniqueGuildIds = [...new Set(guildIds.filter((id) => isValidSnowflakeId(id)))];
  if (uniqueGuildIds.length > 0) {
    for (const gid of uniqueGuildIds) {
      await rest.put(Routes.applicationGuildCommands(appId, gid), { body: definitions });
      pushLog('system', 'Guild slash command tersinkron', `${definitions.length} perintah Guard Sistem Linux Store aktif di server ${gid}`);
    }
  } else {
    const fallbackGuildId = (process.env.DISCORD_GUILD_ID ?? '').trim() || DEFAULT_GUILD_ID;
    if (fallbackGuildId) {
      await rest.put(Routes.applicationGuildCommands(appId, fallbackGuildId), { body: definitions });
      pushLog('system', 'Guild slash command tersinkron', `${definitions.length} perintah Guard Sistem Linux Store aktif di server ${fallbackGuildId}`);
    } else {
      await rest.put(Routes.applicationCommands(appId), { body: definitions });
      pushLog('system', 'Global slash command tersinkron', `${definitions.length} perintah Guard Sistem Linux Store siap dipakai`);
    }
  }
  slashCommandsRegistered = definitions.length;
}

function parseHexColor(hex: string): number {
  const cleaned = hex.replace('#', '');
  const parsed = Number.parseInt(cleaned, 16);
  return Number.isNaN(parsed) ? 0x4f46e5 : parsed;
}

function scheduleReconnect(): void {
  if (reconnectTimer) return;
  const token = getTokenFromEnv();
  if (!token) return;
  const delayMs = Math.min(30000, 3000 * Math.pow(2, Math.min(reconnectAttempt, 4)));
  reconnectAttempt += 1;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    void startDiscordBot(false);
  }, delayMs);
}

async function destroyDiscordClient(): Promise<void> {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  destroyAllMusicSessions();
  if (client) {
    try {
      client.removeAllListeners();
      await client.destroy();
    } catch {
      // Ignore cleanup errors
    }
    client = null;
  }
}

async function startDiscordBot(useBasicIntentsOnly: boolean): Promise<void> {
  const run = botStartChain.then(() => startDiscordBotInternal(useBasicIntentsOnly));
  botStartChain = run.catch(() => undefined);
  return run;
}

async function startDiscordBotInternal(useBasicIntentsOnly: boolean): Promise<void> {
  const token = getTokenFromEnv();
  if (!token) {
    await destroyDiscordClient();
    botState = 'missing_token';
    botError = 'Variabel lingkungan DISCORD_BOT_TOKEN belum dikonfigurasi di Secrets.';
    botReadyAt = null;
    return;
  }

  await destroyDiscordClient();
  botState = 'connecting';
  botError = null;
  privilegedIntentsFallback = useBasicIntentsOnly;

  const intents = useBasicIntentsOnly
    ? [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.GuildMessageReactions,
        GatewayIntentBits.GuildInvites,
        GatewayIntentBits.GuildVoiceStates,
      ]
    : [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.GuildMessageReactions,
        GatewayIntentBits.MessageContent,
        GatewayIntentBits.GuildMembers,
        GatewayIntentBits.GuildInvites,
        GatewayIntentBits.GuildVoiceStates,
      ];

  const nextClient = new Client({
    intents,
    partials: [Partials.Message, Partials.Reaction, Partials.User],
  });
  client = nextClient;

  nextClient.once(Events.ClientReady, async (readyClient) => {
    if (client !== nextClient) return;
    botState = 'online';
    botError = null;
    botReadyAt = Date.now();
    reconnectAttempt = 0;
    applyBotPresence();
    pushLog(
      'system',
      `Guard Sistem Linux Store terhubung sebagai ${readyClient.user.tag}`,
      `Aktif di ${readyClient.guilds.cache.size} server`
    );

    try {
      const connectedGuildIds = [...readyClient.guilds.cache.keys()];
      for (const gid of connectedGuildIds) {
        const gData = ensureGuildData(store, gid);
        gData.applicationId = readyClient.user.id;
      }
      saveStore(store);
      await registerSlashCommands(token, readyClient.user.id, connectedGuildIds);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal sinkronisasi slash command';
      pushLog('error', 'Sinkronisasi slash command tertunda', msg);
    }

    await syncGuildInviteCache(readyClient);
    await ensureMusicSourceApplicationEmojis(readyClient, (s, d) => pushLog('music', s, d));
    for (const guild of readyClient.guilds.cache.values()) {
      await performGuildStructureScan(guild, 'ready').catch(() => undefined);
    }
    await refreshSavedPanelsOnStartup(readyClient, runtimeCtx);

    // Bot stays out of voice channels on startup and waits to be called via g!play, /play, g!join, /join, or Dashboard Join.
  });

  nextClient.on(Events.ShardDisconnect, () => {
    if (client !== nextClient) return;
    botState = 'disconnected';
    pushLog('system', 'Koneksi gateway terputus', 'Menjadwalkan reconnect otomatis...');
    scheduleReconnect();
  });

  nextClient.on(Events.ShardReconnecting, () => {
    if (client !== nextClient) return;
    botState = 'connecting';
  });

  nextClient.on(Events.ShardResume, () => {
    if (client !== nextClient) return;
    botState = 'online';
    botError = null;
    applyBotPresence();
  });

  nextClient.on(Events.Error, (err) => {
    if (client !== nextClient) return;
    pushLog('error', 'Gateway error', err.message);
  });

  nextClient.on(Events.InviteCreate, () => {
    if (client !== nextClient) return;
    void syncGuildInviteCache(nextClient);
  });

  nextClient.on(Events.InviteDelete, () => {
    if (client !== nextClient) return;
    void syncGuildInviteCache(nextClient);
  });

  nextClient.on(Events.GuildMemberAdd, (member) => {
    if (client !== nextClient) return;
    void handleGuildMemberAdd(nextClient, member, runtimeCtx);
  });

  nextClient.on(Events.GuildMemberRemove, (member) => {
    if (client !== nextClient) return;
    if (!member.partial) {
      void handleGuildMemberRemove(member, runtimeCtx);
    }
  });

  nextClient.on(Events.InteractionCreate, (interaction) => {
    if (client !== nextClient) return;
    void handleInteractionCreate(nextClient, interaction, runtimeCtx);
  });

  nextClient.on(Events.MessageCreate, (message) => {
    if (client !== nextClient) return;
    void handleMessageCreate(nextClient, message, runtimeCtx);
  });

  nextClient.on(Events.MessageUpdate, (_oldMsg, newMsg) => {
    if (client !== nextClient) return;
    if (newMsg.partial) {
      void newMsg.fetch().then((full) => handleMessageUpdate(nextClient, full, runtimeCtx)).catch(() => undefined);
      return;
    }
    void handleMessageUpdate(nextClient, newMsg, runtimeCtx);
  });

  nextClient.on(Events.VoiceStateUpdate, (oldState, newState) => {
    if (client !== nextClient) return;
    handleVoiceStateUpdate(nextClient.user?.id, oldState, newState);
  });

  nextClient.on(Events.MessageReactionAdd, (reaction, user) => {
    if (client !== nextClient) return;
    void handleMessageReactionAdd(nextClient, reaction, user as { id: string; tag?: string; username?: string; bot?: boolean }, runtimeCtx);
  });

  nextClient.on(Events.GuildCreate, (guild) => {
    if (client !== nextClient) return;
    void (async () => {
      const gData = ensureGuildData(store, guild.id);
      if (nextClient.user?.id) gData.applicationId = nextClient.user.id;
      await performGuildStructureScan(guild, 'guild_join');
      const tokenVal = getTokenFromEnv();
      const appId =
        nextClient.user?.id ||
        (process.env.DISCORD_APPLICATION_ID ?? '').trim() ||
        DEFAULT_APPLICATION_ID;
      if (tokenVal && appId) {
        await registerSlashCommandsForGuild(tokenVal, appId, guild.id).catch((err) => {
          const msg = err instanceof Error ? err.message : 'Gagal sinkron perintah di server baru';
          pushLog('error', `Sinkron perintah gagal (${guild.name})`, msg);
        });
      }
      await syncGuildInviteCache(nextClient);
    })();
  });

  nextClient.on(Events.ChannelCreate, (channel) => {
    if (client !== nextClient) return;
    if ('guild' in channel && channel.guild) {
      scheduleGuildStructureScan(channel.guild, 'structure_change');
      const guildRef = channel.guild;
      const chRef = channel as unknown as {
        id: string;
        name: string;
        type?: number;
        parentId?: string | null;
        createdTimestamp?: number;
        delete?: (reason?: string) => Promise<unknown>;
      };
      if (chRef.type === ChannelType.GuildText && chRef.name && parseTicketChannelName(chRef.name)) {
        setTimeout(() => {
          if (client !== nextClient) return;
          const gData = ensureGuildData(store, guildRef.id);
          void cleanupDuplicateOrphanTicketChannel(guildRef, gData, chRef, runtimeCtx)
            .then(() => {
              if (syncActiveTicketsWithDiscord(guildRef, gData)) {
                saveStore(store);
              }
            })
            .catch(() => undefined);
        }, 350).unref?.();
      }
    }
  });
  nextClient.on(Events.ChannelDelete, (channel) => {
    if (client !== nextClient) return;
    if ('guild' in channel && channel.guild) {
      scheduleGuildStructureScan(channel.guild, 'structure_change');
      const gData = ensureGuildData(store, channel.guild.id);
      if (syncActiveTicketsWithDiscord(channel.guild, gData)) {
        saveStore(store);
      }
    }
  });
  nextClient.on(Events.ChannelUpdate, (_oldCh, newCh) => {
    if (client !== nextClient) return;
    if ('guild' in newCh && newCh.guild) {
      scheduleGuildStructureScan(newCh.guild, 'structure_change');
    }
  });
  nextClient.on(Events.GuildRoleCreate, (role) => {
    if (client !== nextClient) return;
    scheduleGuildStructureScan(role.guild, 'structure_change');
  });
  nextClient.on(Events.GuildRoleDelete, (role) => {
    if (client !== nextClient) return;
    scheduleGuildStructureScan(role.guild, 'structure_change');
  });
  nextClient.on(Events.GuildRoleUpdate, (_oldRole, newRole) => {
    if (client !== nextClient) return;
    scheduleGuildStructureScan(newRole.guild, 'structure_change');
  });

  try {
    await nextClient.login(token);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const lower = message.toLowerCase();

    if (lower.includes('disallowed intents') && !useBasicIntentsOnly) {
      pushLog(
        'system',
        'Privileged intents belum aktif di Portal Discord',
        'Beralih otomatis ke mode dasar agar bot tetap online.'
      );
      await startDiscordBotInternal(true);
      return;
    }

    if (lower.includes('invalid token') || lower.includes('an invalid token was provided')) {
      botState = 'auth_error';
      botError =
        'Token Discord ditolak oleh gateway. Reset token di Discord Developer Portal lalu perbarui DISCORD_BOT_TOKEN di Secrets.';
      pushLog('error', 'Autentikasi token gagal', 'Token ditolak oleh Discord Gateway');
      return;
    }

    botState = 'disconnected';
    botError = message;
    pushLog('error', 'Gagal terhubung ke Discord', message);
    scheduleReconnect();
  }
}

function getGuildSummaries(): GuildSummary[] {
  if (!client?.isReady()) return [];
  return client.guilds.cache.map((guild) => {
    const snap = buildGuildStructureSnapshot(guild, 'ready');
    const saved = store.structureSnapshots?.[guild.id];
    return {
      id: guild.id,
      name: guild.name,
      memberCount: guild.memberCount,
      iconUrl: guild.iconURL({ size: 128 }),
      ownerId: snap.ownerId,
      lastScannedAt: saved?.scannedAt ?? null,
      channels: snap.channels,
      roles: snap.roles,
    };
  });
}

function getPrimaryGuildId(): string {
  const connectedFirst = client?.guilds.cache.first()?.id;
  if (connectedFirst) return connectedFirst;
  const envGuild = (process.env.DISCORD_GUILD_ID ?? '').trim();
  if (envGuild) return envGuild;
  const existingKeys = Object.keys(store.guilds);
  return existingKeys[0] ?? DEFAULT_GUILD_ID;
}

function buildStatusSnapshot(): BotStatusSnapshot {
  const tokenConfigured = getTokenFromEnv().length > 0;
  const guilds = getGuildSummaries();
  const memberCount = guilds.reduce((sum, g) => sum + g.memberCount, 0);
  const appUrl = (process.env.APP_URL ?? '').trim();
  const keepAliveUrl = appUrl ? `${appUrl.replace(/\/$/, '')}/health` : '/health';

  return {
    connected: Boolean(client?.isReady() && botState === 'online'),
    state: botState,
    errorMessage: botError,
    botTag: client?.user?.tag ?? null,
    botId: client?.user?.id ?? null,
    avatarUrl: client?.user?.displayAvatarURL({ size: 256 }) ?? null,
    pingMs: client?.isReady() ? Math.max(0, Math.round(client.ws.ping)) : null,
    uptimeMs: botReadyAt ? Date.now() - botReadyAt : Date.now() - SERVER_STARTED_AT,
    startedAt: SERVER_STARTED_AT,
    guildCount: guilds.length,
    memberCount,
    guilds,
    keepAliveUrl,
    tokenConfigured,
    slashCommandsRegistered,
    privilegedIntentsFallback,
    primaryGuildId: getPrimaryGuildId(),
  };
}

const VALID_PRESENCE: PresenceStatus[] = ['online', 'idle', 'dnd'];
const VALID_ACTIVITY: ActivityKind[] = ['Watching', 'Playing', 'Listening', 'Competing'];
const VALID_MATCH_TYPES: MatchType[] = ['contains', 'exact', 'startsWith'];
const VALID_PUNISHMENTS: PunishmentType[] = ['warn', 'timeout', 'kick', 'ban'];

function isValidHex(color: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(color);
}

function isSnowflakeOrEmpty(val: unknown): string | null {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  if (trimmed === '') return '';
  return /^\d{17,22}$/.test(trimmed) ? trimmed : null;
}

function clearWelcomeBgCache(): void {
  try {
    const cacheDir = getImageCacheDir();
    if (!fs.existsSync(cacheDir)) return;
    for (const file of fs.readdirSync(cacheDir)) {
      if (file.startsWith('welcome-bg-')) {
        const target = path.resolve(cacheDir, file);
        if (target.startsWith(cacheDir + path.sep)) {
          fs.unlinkSync(target);
        }
      }
    }
  } catch {
    // Ignore cache cleanup errors
  }
}

function detectImageExtensionFromMagic(buf: Buffer): 'png' | 'jpg' | 'gif' | 'webp' | null {
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return 'png';
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'jpg';
  }
  if (buf.length >= 6 && buf.subarray(0, 6).toString('ascii').startsWith('GIF8')) {
    return 'gif';
  }
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

function resolveRequestOrigin(req: Request): string | undefined {
  const host = req.get('host');
  if (!host) return undefined;
  const proto = req.get('x-forwarded-proto')?.split(',')[0]?.trim() || req.protocol || 'https';
  return `${proto}://${host}`;
}

function triggerAutoPushIfEnabled(): void {
  const cfg = ensureBridgeConfig(store);
  if (!cfg.enabled || !cfg.autoSyncOnChange) return;
  const url = cfg.vercelAppUrl || (process.env.VERCEL_APP_URL ?? '').trim();
  if (!isSafeHttpsUrl(url) || !getEffectiveSyncSecret(store)) return;
  void pushToVercel(store, getPrimaryGuildId(), pushLog);
}

const app = express();

const DEFAULT_TRUSTED_VERCEL_ORIGIN = 'https://dashboard-linux-guard.vercel.app';

function resolveStoreGuildId(raw?: unknown): string | null {
  const requested = typeof raw === 'string' ? raw.trim() : '';
  if (
    requested &&
    isValidSnowflakeId(requested) &&
    (client?.guilds.cache.has(requested) || Object.prototype.hasOwnProperty.call(store.guilds, requested))
  ) {
    return requested;
  }
  return getPrimaryGuildId();
}

function resolveProductGuildId(rawGuildId?: unknown, rawChannelId?: unknown): string | null {
  const requested = typeof rawGuildId === 'string' ? rawGuildId.trim() : '';
  if (
    requested &&
    isValidSnowflakeId(requested) &&
    (client?.guilds.cache.has(requested) || Object.prototype.hasOwnProperty.call(store.guilds, requested))
  ) {
    return requested;
  }
  const chId = typeof rawChannelId === 'string' ? rawChannelId.trim() : '';
  if (chId && isValidSnowflakeId(chId) && client?.isReady()) {
    const ownerGuild = client.guilds.cache.find((g) => g.channels.cache.has(chId));
    if (ownerGuild) return ownerGuild.id;
  }
  return getPrimaryGuildId();
}

// Scoped CORS for Vercel <-> AI Studio two-way bridge
app.use(['/api/bridge', '/api/bot'], (req: Request, res: Response, next: NextFunction) => {
  const origin = req.headers.origin;
  const cfg = ensureBridgeConfig(store);
  const rawVercelUrl = cfg.vercelAppUrl || (process.env.VERCEL_APP_URL ?? '').trim();
  const parsedVercel = cfg.enabled && rawVercelUrl ? isSafeHttpsUrl(rawVercelUrl) : null;
  const allowedOrigin =
    origin && (origin === parsedVercel?.origin || origin === DEFAULT_TRUSTED_VERCEL_ORIGIN)
      ? origin
      : null;

  if (allowedOrigin) {
    res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-vienna-sync-secret');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
  }
  next();
});

// Route-level 10MB JSON limit specifically for direct asset uploads
app.post('/api/bot/upload-asset', express.json({ limit: '10mb' }), (req: Request, res: Response) => {
  const body = req.body as { guildId?: unknown; field?: unknown; fileName?: unknown; dataUrl?: unknown };
  const guildId = resolveStoreGuildId(body.guildId);
  if (!guildId) {
    res.status(400).json({ error: 'Belum ada Guild ID yang terdeteksi.' });
    return;
  }
  const field = typeof body.field === 'string' ? body.field.trim() : '';
  const allowedFields = new Set([
    'welcomeBackgroundUrl',
    'verifyBannerUrl',
    'ticketBannerUrl',
    'qrisImageUrl',
    'paymentLogImageUrl',
    'productImageUrl',
    'sellerQrisUrl',
    'announcementBannerUrl',
  ]);
  if (!allowedFields.has(field)) {
    res.status(400).json({ error: 'Jenis aset upload tidak valid.' });
    return;
  }

  const dataUrl = typeof body.dataUrl === 'string' ? body.dataUrl.trim() : '';
  const match = dataUrl.match(/^data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) {
    res.status(400).json({ error: 'Format file tidak didukung. Gunakan gambar PNG, JPG, WEBP, atau GIF.' });
    return;
  }

  const base64Clean = match[2].replace(/\s+/g, '');
  const buf = Buffer.from(base64Clean, 'base64');
  if (buf.byteLength === 0 || buf.byteLength > 6 * 1024 * 1024) {
    res.status(400).json({ error: 'Ukuran gambar maksimal 6 MB.' });
    return;
  }

  const detectedExt = detectImageExtensionFromMagic(buf);
  if (!detectedExt) {
    res.status(400).json({ error: 'Isi file bukan gambar PNG/JPG/WEBP/GIF yang valid.' });
    return;
  }

  const uploadsDir = getUploadedAssetsDir();
  if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
  }
  const safeField = field.replace(/[^a-z0-9_-]/gi, '').toLowerCase();
  const hash = crypto.createHash('sha1').update(buf).digest('hex').slice(0, 12);
  const savedName = `${safeField}-${hash}.${detectedExt}`;
  const targetPath = path.resolve(uploadsDir, savedName);
  if (!targetPath.startsWith(uploadsDir + path.sep)) {
    res.status(400).json({ error: 'Path penyimpanan tidak valid.' });
    return;
  }

  fs.writeFileSync(targetPath, buf);
  const publicPath = `/api/bot/assets/${savedName}`;
  const gData = ensureGuildData(store, guildId);

  if (field === 'welcomeBackgroundUrl') {
    gData.welcomeBackgroundUrl = publicPath;
    clearWelcomeBgCache();
  } else if (field === 'verifyBannerUrl') {
    gData.verifyBannerUrl = publicPath;
    clearCachedImagePrefix(`verify-${guildId}`);
  } else if (field === 'ticketBannerUrl') {
    gData.ticketBannerUrl = publicPath;
    clearCachedImagePrefix(`ticket-${guildId}`);
  } else if (field === 'qrisImageUrl') {
    gData.qrisImageUrl = publicPath;
    clearCachedImagePrefix(`qris-${guildId}`);
  } else if (field === 'paymentLogImageUrl') {
    gData.paymentLogImageUrl = publicPath;
    clearCachedImagePrefix(`paylog-${guildId}`);
  }

  saveStore(store);
  pushLog('system', `Gambar ${field} diunggah ke dashboard`, savedName);
  triggerAutoPushIfEnabled();
  res.json({ url: publicPath, guildData: gData });
});

app.use(express.json({ limit: '256kb' }));

app.get('/api/bot/assets/:fileName', (req: Request, res: Response) => {
  const fileName = String(req.params.fileName ?? '').trim();
  if (!/^[a-zA-Z0-9._-]{3,120}$/.test(fileName)) {
    res.status(400).json({ error: 'Nama file aset tidak valid.' });
    return;
  }
  const uploadsDir = getUploadedAssetsDir();
  const resolved = path.resolve(uploadsDir, fileName);
  if (!resolved.startsWith(uploadsDir + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'File aset tidak ditemukan.' });
    return;
  }
  const ext = path.extname(fileName).toLowerCase();
  const contentType =
    ext === '.jpg' || ext === '.jpeg'
      ? 'image/jpeg'
      : ext === '.gif'
        ? 'image/gif'
        : ext === '.webp'
          ? 'image/webp'
          : 'image/png';
  res.setHeader('Content-Type', contentType);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.send(fs.readFileSync(resolved));
});

app.get('/api/bot/welcome-preview', async (req: Request, res: Response) => {
  const guildId = resolveStoreGuildId(req.query.guildId);
  const gData = guildId ? ensureGuildData(store, guildId) : null;
  const requestedUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
  const safeRequestedUrl =
    requestedUrl && (isLocalUploadedAssetPath(requestedUrl) || Boolean(isSafeHttpsUrl(requestedUrl)))
      ? requestedUrl
      : '';
  const bgUrl =
    safeRequestedUrl ||
    gData?.welcomeBackgroundUrl ||
    (process.env.WELCOME_BACKGROUND_URL ?? '').trim() ||
    '';
  const mockMember = {
    displayName: 'MemberBaru',
    user: {
      username: 'MemberBaru',
      displayAvatarURL: () =>
        client?.user?.displayAvatarURL({ extension: 'png', size: 256 }) ??
        'https://cdn.discordapp.com/embed/avatars/0.png',
    },
  } as unknown as GuildMember;

  try {
    const png = await renderWelcomeBannerBuffer(mockMember, bgUrl);
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'no-store');
    res.send(png);
  } catch {
    res.status(500).json({ error: 'Gagal merender pratinjau welcome banner.' });
  }
});

app.get('/health', (_req: Request, res: Response) => {
  res.status(200).json({
    ok: true,
    botState,
    connected: Boolean(client?.isReady() && botState === 'online'),
    uptimeSeconds: Math.floor((Date.now() - SERVER_STARTED_AT) / 1000),
    wsPingMs: client?.isReady() ? Math.max(0, Math.round(client.ws.ping)) : null,
    timestamp: new Date().toISOString(),
  });
});

app.get('/api/bot/status', (req: Request, res: Response) => {
  const requestedGuildId = typeof req.query.guildId === 'string' ? req.query.guildId.trim() : '';
  const targetGuildId =
    requestedGuildId && isValidSnowflakeId(requestedGuildId) && (client?.guilds.cache.has(requestedGuildId) || Object.prototype.hasOwnProperty.call(store.guilds, requestedGuildId))
      ? requestedGuildId
      : getPrimaryGuildId();
  const guildData: GuildViennaData | null = targetGuildId
    ? ensureGuildData(store, targetGuildId)
    : null;
  if (guildData && client?.isReady()) {
    const liveGuild = client.guilds.cache.get(guildData.guildId);
    if (liveGuild && syncActiveTicketsWithDiscord(liveGuild, guildData)) {
      saveStore(store);
    }
  }

  res.json({
    status: buildStatusSnapshot(),
    settings: store.settings,
    commands: store.commands,
    autoResponders: store.autoResponders,
    logs: activityLogs,
    guildData,
    structureSnapshots: store.structureSnapshots ?? {},
    bridgeStatus: sanitizeBridgeStatus(store, resolveRequestOrigin(req)),
    sharedProducts: store.sharedProducts ?? [],
  });
});

app.get('/api/bot/guilds/structures', (_req: Request, res: Response) => {
  const snapshots = Object.values(store.structureSnapshots ?? {}).sort(
    (a, b) => b.scannedAt - a.scannedAt
  );
  const liveGuildIds = client?.isReady() ? [...client.guilds.cache.keys()] : [];
  res.json({ snapshots, liveGuildIds });
});

app.post('/api/bot/guilds/:guildId/scan', async (req: Request, res: Response) => {
  const guildId = String(req.params.guildId ?? '').trim();
  if (!isValidSnowflakeId(guildId)) {
    res.status(400).json({ error: 'Guild ID tidak valid.' });
    return;
  }
  const guild = client?.isReady() ? client.guilds.cache.get(guildId) : undefined;
  if (!guild) {
    res.status(404).json({ error: 'Server tidak ditemukan atau bot sedang offline.' });
    return;
  }
  try {
    const snapshot = await performGuildStructureScan(guild, 'manual');
    res.json({ snapshot });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gagal memindai struktur server.';
    res.status(500).json({ error: msg });
  }
});

app.delete('/api/bot/guilds/:guildId', (req: Request, res: Response) => {
  const guildId = String(req.params.guildId ?? '').trim();
  if (!isValidSnowflakeId(guildId)) {
    res.status(400).json({ error: 'Guild ID tidak valid.' });
    return;
  }
  const isLive = Boolean(client?.isReady() && client.guilds.cache.has(guildId));
  if (isLive) {
    res.status(400).json({ error: 'Server ini masih terhubung aktif. Keluarkan bot dari server Discord terlebih dahulu sebelum menghapus arsipnya.' });
    return;
  }
  const hadGuild = Object.prototype.hasOwnProperty.call(store.guilds, guildId);
  const hadSnapshot = Boolean(
    store.structureSnapshots && Object.prototype.hasOwnProperty.call(store.structureSnapshots, guildId)
  );
  if (!hadGuild && !hadSnapshot) {
    res.status(404).json({ error: 'Data server tidak ditemukan.' });
    return;
  }
  const removedName = store.structureSnapshots?.[guildId]?.guildName ?? guildId;
  if (hadGuild) delete store.guilds[guildId];
  if (hadSnapshot && store.structureSnapshots) delete store.structureSnapshots[guildId];
  saveStore(store);
  pushLog('system', `Arsip server dihapus: ${removedName}`, `ID ${guildId}`);
  triggerAutoPushIfEnabled();
  res.json({ ok: true, removedGuildId: guildId });
});

app.get('/api/bot/guilds/:guildId/structure/export', (req: Request, res: Response) => {
  const guildId = String(req.params.guildId ?? '').trim();
  if (!isValidSnowflakeId(guildId)) {
    res.status(400).json({ error: 'Guild ID tidak valid.' });
    return;
  }
  const savedMap = store.structureSnapshots ?? {};
  const snapshot = Object.prototype.hasOwnProperty.call(savedMap, guildId)
    ? savedMap[guildId]
    : null;
  if (!snapshot) {
    res.status(404).json({ error: 'Snapshot struktur server belum tersedia. Silakan scan server dulu.' });
    return;
  }
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="server-${guildId}-structure.json"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send(JSON.stringify(snapshot, null, 2));
});

app.put('/api/bot/settings', (req: Request, res: Response) => {
  const body = req.body as Partial<BotSettings>;
  const prefix = typeof body.prefix === 'string' ? body.prefix.trim() : store.settings.prefix;
  if (!prefix || prefix.length > 5 || /\s/.test(prefix)) {
    res.status(400).json({ error: 'Prefix harus 1–5 karakter tanpa spasi.' });
    return;
  }

  const presenceStatus =
    body.presenceStatus && VALID_PRESENCE.includes(body.presenceStatus)
      ? body.presenceStatus
      : store.settings.presenceStatus;

  const activityType =
    body.activityType && VALID_ACTIVITY.includes(body.activityType)
      ? body.activityType
      : store.settings.activityType;

  const activityText =
    typeof body.activityText === 'string'
      ? body.activityText.trim().slice(0, 80)
      : store.settings.activityText;

  const welcomeEnabled =
    typeof body.welcomeEnabled === 'boolean'
      ? body.welcomeEnabled
      : store.settings.welcomeEnabled;

  const welcomeChannelId =
    body.welcomeChannelId !== undefined
      ? isSnowflakeOrEmpty(body.welcomeChannelId)
      : store.settings.welcomeChannelId;

  if (welcomeChannelId === null) {
    res.status(400).json({ error: 'Format Channel ID welcome tidak valid.' });
    return;
  }

  const welcomeTitle =
    typeof body.welcomeTitle === 'string'
      ? body.welcomeTitle.trim().slice(0, 120)
      : store.settings.welcomeTitle;

  const welcomeMessage =
    typeof body.welcomeMessage === 'string'
      ? body.welcomeMessage.trim().slice(0, 1000)
      : store.settings.welcomeMessage;

  const autoKeepAlivePing =
    typeof body.autoKeepAlivePing === 'boolean'
      ? body.autoKeepAlivePing
      : store.settings.autoKeepAlivePing;

  const storeName =
    typeof body.storeName === 'string' && body.storeName.trim()
      ? body.storeName.trim().slice(0, 80)
      : store.settings.storeName;

  const paymentLogTitleTemplate =
    typeof body.paymentLogTitleTemplate === 'string' && body.paymentLogTitleTemplate.trim()
      ? body.paymentLogTitleTemplate.trim().slice(0, 150)
      : store.settings.paymentLogTitleTemplate;

  const paymentLogBodyTemplate =
    typeof body.paymentLogBodyTemplate === 'string' && body.paymentLogBodyTemplate.trim()
      ? body.paymentLogBodyTemplate.trim().slice(0, 1200)
      : store.settings.paymentLogBodyTemplate;

  const paymentLogFooterTemplate =
    typeof body.paymentLogFooterTemplate === 'string'
      ? body.paymentLogFooterTemplate.trim().slice(0, 150)
      : store.settings.paymentLogFooterTemplate;

  store = {
    ...store,
    settings: {
      prefix,
      presenceStatus,
      activityType,
      activityText,
      welcomeEnabled,
      welcomeChannelId,
      welcomeTitle,
      welcomeMessage,
      autoKeepAlivePing,
      storeName,
      paymentLogTitleTemplate,
      paymentLogBodyTemplate,
      paymentLogFooterTemplate,
    },
  };
  saveStore(store);
  applyBotPresence();
  pushLog('system', 'Konfigurasi bot diperbarui', `Prefix "${prefix}" · Status ${presenceStatus}`);
  triggerAutoPushIfEnabled();
  res.json({ settings: store.settings, status: buildStatusSnapshot() });
});

app.get('/api/bot/guild-config', (req: Request, res: Response) => {
  const guildId = resolveStoreGuildId(req.query.guildId);
  if (!guildId) {
    res.status(400).json({ error: 'Belum ada Guild ID yang terdeteksi.' });
    return;
  }
  const gData = ensureGuildData(store, guildId);
  if (client?.isReady()) {
    const liveGuild = client.guilds.cache.get(guildId);
    if (liveGuild && syncActiveTicketsWithDiscord(liveGuild, gData)) {
      saveStore(store);
    }
  }
  res.json({ guildId, guildData: gData });
});

app.put('/api/bot/vienna-config', async (req: Request, res: Response) => {
  const body = req.body as Partial<{
    guildId: string;
    adminRoleId: string;
    modRoleId: string;
    modLogChannelId: string;
    orderChannelId: string;
    welcomeChannelId: string;
    inviterChannelId: string;
    verifyChannelId: string;
    verifyRoleId: string;
    resetRoleId: string;
    ticketPanelChannelId: string;
    purchaseLogChannelId: string;
    purchaseCategoryId: string;
    reportCategoryId: string;
    questionCategoryId: string;
    welcomeBackgroundUrl: string;
    verifyBannerUrl: string;
    ticketBannerUrl: string;
    qrisImageUrl: string;
    paymentLogImageUrl: string;
  }>;
  const guildId = resolveStoreGuildId(body.guildId);
  if (!guildId) {
    res.status(400).json({ error: 'Belum ada Guild ID yang terdeteksi.' });
    return;
  }

  const gData = ensureGuildData(store, guildId);

  const fields: Array<[string, string | undefined, (v: string) => void]> = [
    ['adminRoleId', body.adminRoleId, (v) => { gData.adminRoleId = v; }],
    ['modRoleId', body.modRoleId, (v) => { gData.modRoleId = v; }],
    ['modLogChannelId', body.modLogChannelId, (v) => { gData.modLogChannelId = v; }],
    ['orderChannelId', body.orderChannelId, (v) => { gData.orderChannelId = v; }],
    ['welcomeChannelId', body.welcomeChannelId, (v) => { gData.welcomeChannelId = v; }],
    ['inviterChannelId', body.inviterChannelId, (v) => { gData.inviterChannelId = v; }],
    ['verifyChannelId', body.verifyChannelId, (v) => { gData.verify.channelId = v; }],
    ['verifyRoleId', body.verifyRoleId, (v) => { gData.verify.verifyRoleId = v; }],
    ['resetRoleId', body.resetRoleId, (v) => { gData.verify.resetRoleId = v; }],
    ['ticketPanelChannelId', body.ticketPanelChannelId, (v) => { gData.ticket.panelChannelId = v; }],
    ['purchaseLogChannelId', body.purchaseLogChannelId, (v) => { gData.ticket.purchaseLogChannelId = v; }],
    ['purchaseCategoryId', body.purchaseCategoryId, (v) => { gData.ticket.purchaseCategoryId = v; }],
    ['reportCategoryId', body.reportCategoryId, (v) => { gData.ticket.reportCategoryId = v; }],
    ['questionCategoryId', body.questionCategoryId, (v) => { gData.ticket.questionCategoryId = v; }],
  ];

  for (const [name, rawVal, apply] of fields) {
    if (rawVal === undefined) continue;
    const valid = isSnowflakeOrEmpty(rawVal);
    if (valid === null) {
      res.status(400).json({ error: `Format ID untuk ${name} harus berupa angka Discord ID (17–22 digit) atau kosong.` });
      return;
    }
    apply(valid);
  }

  const prevWelcomeBg = gData.welcomeBackgroundUrl;
  const prevVerifyBanner = gData.verifyBannerUrl;
  const prevTicketBanner = gData.ticketBannerUrl;
  const prevQrisImage = gData.qrisImageUrl;
  const prevPaymentLogImage = gData.paymentLogImageUrl;
  const urlFields: Array<[string, string | undefined, (v: string) => void]> = [
    ['welcomeBackgroundUrl', body.welcomeBackgroundUrl, (v) => { gData.welcomeBackgroundUrl = v; }],
    ['verifyBannerUrl', body.verifyBannerUrl, (v) => { gData.verifyBannerUrl = v; }],
    ['ticketBannerUrl', body.ticketBannerUrl, (v) => { gData.ticketBannerUrl = v; }],
    ['qrisImageUrl', body.qrisImageUrl, (v) => { gData.qrisImageUrl = v; }],
    ['paymentLogImageUrl', body.paymentLogImageUrl, (v) => { gData.paymentLogImageUrl = v; }],
  ];

  for (const [name, rawUrl, apply] of urlFields) {
    if (rawUrl === undefined) continue;
    const trimmed = typeof rawUrl === 'string' ? rawUrl.trim() : '';
    if (!trimmed) {
      apply('');
      continue;
    }
    if (isLocalUploadedAssetPath(trimmed)) {
      apply(trimmed);
      continue;
    }
    if (!isSafeHttpsUrl(trimmed)) {
      res.status(400).json({ error: `URL ${name} harus berupa tautan HTTPS publik yang valid atau gambar hasil upload.` });
      return;
    }
    const resolved = await resolveImageOrPinterestUrl(trimmed);
    if (!resolved.ok) {
      res.status(400).json({ error: `${name}: ${resolved.error ?? 'URL gambar tidak dapat dimuat.'}` });
      return;
    }
    apply(trimmed);
  }

  if (body.welcomeBackgroundUrl !== undefined && gData.welcomeBackgroundUrl !== prevWelcomeBg) {
    clearWelcomeBgCache();
    if (gData.welcomeBackgroundUrl) {
      const warmed = await fetchCachedImageAttachment(
        gData.welcomeBackgroundUrl,
        'welcome-bg',
        'welcome-bg'
      );
      if (!warmed) {
        gData.welcomeBackgroundUrl = prevWelcomeBg;
        res.status(400).json({
          error:
            'welcomeBackgroundUrl: Gambar background tidak dapat dimuat (link Discord CDN mungkin sudah kedaluwarsa atau terhapus). Gunakan link gambar baru atau unggah langsung lewat tombol Upload Gambar.',
        });
        return;
      }
    }
  }

  if (body.verifyBannerUrl !== undefined && gData.verifyBannerUrl !== prevVerifyBanner) {
    clearCachedImagePrefix(`verify-${guildId}`);
  }
  if (body.ticketBannerUrl !== undefined && gData.ticketBannerUrl !== prevTicketBanner) {
    clearCachedImagePrefix(`ticket-${guildId}`);
  }
  if (body.paymentLogImageUrl !== undefined && gData.paymentLogImageUrl !== prevPaymentLogImage) {
    clearCachedImagePrefix(`paylog-${guildId}`);
  }
  if (body.qrisImageUrl !== undefined && gData.qrisImageUrl !== prevQrisImage) {
    clearCachedImagePrefix(`qris-${guildId}`);
    if (gData.qrisImageUrl) {
      const warmedQris = await fetchCachedImageAttachment(
        gData.qrisImageUrl,
        `qris-${guildId}`,
        'qris-code'
      );
      if (!warmedQris) {
        gData.qrisImageUrl = prevQrisImage;
        res.status(400).json({
          error:
            'qrisImageUrl: Gambar QRIS tidak dapat dimuat (link Discord CDN mungkin sudah kedaluwarsa atau terhapus). Gunakan link baru yang aktif atau unggah langsung lewat tombol Upload Gambar.',
        });
        return;
      }
    }
  }

  saveStore(store);
  pushLog('system', 'Konfigurasi Guard Sistem Linux Store diperbarui', `Server ${guildId}`);
  triggerAutoPushIfEnabled();
  res.json({ guildId, guildData: gData });
});

app.post('/api/bot/role-panel/send', async (req: Request, res: Response) => {
  if (!client?.isReady()) {
    res.status(503).json({ error: 'Bot sedang offline. Sambungkan bot terlebih dahulu.' });
    return;
  }
  const body = req.body as {
    guildId?: unknown;
    channelId?: unknown;
    title?: unknown;
    description?: unknown;
    roles?: Array<{ roleId?: unknown; label?: unknown; emoji?: unknown; removeRoleId?: unknown }>;
  };
  const guildId = resolveStoreGuildId(body.guildId);
  const channelId = isSnowflakeOrEmpty(typeof body.channelId === 'string' ? body.channelId : '');
  if (!guildId || !channelId) {
    res.status(400).json({ error: 'Pilih server dan channel tujuan terlebih dahulu.' });
    return;
  }
  const guild = client.guilds.cache.get(guildId) ?? (await client.guilds.fetch(guildId).catch(() => null));
  if (!guild) {
    res.status(404).json({ error: 'Server Discord tidak ditemukan.' });
    return;
  }
  const channel = guild.channels.cache.get(channelId) ?? (await guild.channels.fetch(channelId).catch(() => null));
  if (!channel || !channel.isTextBased()) {
    res.status(400).json({ error: 'Channel tujuan harus berupa text channel yang valid.' });
    return;
  }
  const botMember = guild.members.me;
  if (botMember && !botMember.permissions.has(PermissionFlagsBits.ManageRoles)) {
    res.status(400).json({ error: 'Bot membutuhkan izin **Manage Roles** di server ini untuk memberikan role otomatis.' });
    return;
  }

  const rawRoles = Array.isArray(body.roles) ? body.roles.slice(0, 10) : [];
  const validItems: Array<{ roleId: string; label: string; emoji: string; removeRoleId: string }> = [];
  const seenRoleIds = new Set<string>();
  const gData = ensureGuildData(store, guildId);
  const nextRemoveMap: Record<string, string> = { ...(gData.rolePanelRemoveMap ?? {}) };
  for (const item of rawRoles) {
    const rid = isSnowflakeOrEmpty(typeof item?.roleId === 'string' ? item.roleId : '');
    if (!rid || rid === guild.id || seenRoleIds.has(rid)) continue;
    const roleObj = guild.roles.cache.get(rid) ?? (await guild.roles.fetch(rid).catch(() => null));
    if (!roleObj || roleObj.managed) continue;
    seenRoleIds.add(rid);
    const label = (typeof item?.label === 'string' && item.label.trim() ? item.label.trim() : roleObj.name).slice(0, 80);
    const emoji = typeof item?.emoji === 'string' ? item.emoji.trim().slice(0, 24) : '';
    const removeRid = isSnowflakeOrEmpty(typeof item?.removeRoleId === 'string' ? item.removeRoleId : '');
    const validRemoveId = removeRid && removeRid !== guild.id && removeRid !== rid ? removeRid : '';
    if (item?.removeRoleId !== undefined) {
      if (validRemoveId) {
        nextRemoveMap[rid] = validRemoveId;
      } else {
        delete nextRemoveMap[rid];
      }
    }
    validItems.push({ roleId: rid, label, emoji, removeRoleId: validRemoveId });
  }
  if (validItems.length === 0) {
    res.status(400).json({ error: 'Pilih minimal 1 role valid yang dapat diberikan bot.' });
    return;
  }
  gData.rolePanelRemoveMap = nextRemoveMap;
  saveStore(store);

  const title = (typeof body.title === 'string' && body.title.trim() ? body.title.trim() : 'Ambil Role Otomatis').slice(0, 120);
  const description = (
    typeof body.description === 'string' && body.description.trim()
      ? body.description.trim()
      : 'Klik tombol di bawah untuk mengambil atau melepas role pilihanmu.'
  ).slice(0, 1500);

  const roleListText = validItems
    .map((r) => `${r.emoji ? `${r.emoji} ` : '• '}<@&${r.roleId}> — **${r.label}**${r.removeRoleId ? ` *(otomatis melepas <@&${r.removeRoleId}>)*` : ''}`)
    .join('\n');

  const embed = new EmbedBuilder()
    .setColor(0x6366f1)
    .setTitle(title)
    .setDescription(`${description}\n\n${roleListText}`)
    .setFooter({ text: 'Guard Sistem Linux Store • Klik tombol untuk ambil/lepas role' });

  const rows: ActionRowBuilder<ButtonBuilder>[] = [];
  for (let i = 0; i < validItems.length; i += 5) {
    const chunk = validItems.slice(i, i + 5);
    const row = new ActionRowBuilder<ButtonBuilder>();
    for (const item of chunk) {
      const btn = new ButtonBuilder()
        .setCustomId(`role:toggle:${item.roleId}`)
        .setLabel(item.label)
        .setStyle(ButtonStyle.Secondary);
      if (item.emoji) {
        try {
          btn.setEmoji(item.emoji);
        } catch {
          // Ignore invalid emoji input
        }
      }
      row.addComponents(btn);
    }
    rows.push(row);
  }

  try {
    const sent = await channel.send({ embeds: [embed], components: rows });
    pushLog('system', `Panel ambil role dikirim ke #${channel.name}`, `${validItems.length} role di ${guild.name}`);
    res.json({ ok: true, messageId: sent.id, count: validItems.length });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gagal mengirim panel role ke channel Discord.';
    res.status(500).json({ error: msg });
  }
});

app.post('/api/bot/ticket-panel/send', async (req: Request, res: Response) => {
  if (!client?.isReady()) {
    res.status(503).json({ error: 'Bot sedang offline. Sambungkan bot terlebih dahulu.' });
    return;
  }
  const body = req.body as {
    guildId?: unknown;
    channelId?: unknown;
    purchaseLogChannelId?: unknown;
    purchaseCategoryId?: unknown;
    reportCategoryId?: unknown;
    questionCategoryId?: unknown;
    title?: unknown;
    description?: unknown;
    footer?: unknown;
    bannerUrl?: unknown;
  };
  const guildId = resolveStoreGuildId(body.guildId);
  const channelId = isSnowflakeOrEmpty(typeof body.channelId === 'string' ? body.channelId : '');
  if (!guildId || !channelId) {
    res.status(400).json({ error: 'Pilih server dan channel tujuan Ticket Panel terlebih dahulu.' });
    return;
  }
  const guild = client.guilds.cache.get(guildId) ?? (await client.guilds.fetch(guildId).catch(() => null));
  if (!guild) {
    res.status(404).json({ error: 'Server Discord tidak ditemukan.' });
    return;
  }
  const channel = guild.channels.cache.get(channelId) ?? (await guild.channels.fetch(channelId).catch(() => null));
  if (!channel || !channel.isTextBased()) {
    res.status(400).json({ error: 'Channel tujuan harus berupa text channel yang valid.' });
    return;
  }

  const gData = ensureGuildData(store, guildId);
  if (typeof body.purchaseLogChannelId === 'string') {
    const logId = isSnowflakeOrEmpty(body.purchaseLogChannelId);
    if (logId !== null) gData.ticket.purchaseLogChannelId = logId;
  }
  if (typeof body.purchaseCategoryId === 'string') {
    const catId = isSnowflakeOrEmpty(body.purchaseCategoryId);
    if (catId !== null) gData.ticket.purchaseCategoryId = catId;
  }
  if (typeof body.reportCategoryId === 'string') {
    const catId = isSnowflakeOrEmpty(body.reportCategoryId);
    if (catId !== null) gData.ticket.reportCategoryId = catId;
  }
  if (typeof body.questionCategoryId === 'string') {
    const catId = isSnowflakeOrEmpty(body.questionCategoryId);
    if (catId !== null) gData.ticket.questionCategoryId = catId;
  }
  if (typeof body.bannerUrl === 'string') {
    const trimmedBanner = body.bannerUrl.trim();
    if (!trimmedBanner) {
      gData.ticketBannerUrl = '';
    } else if (isLocalUploadedAssetPath(trimmedBanner)) {
      gData.ticketBannerUrl = trimmedBanner;
    } else if (isSafeHttpsUrl(trimmedBanner)) {
      const resolved = await resolveImageOrPinterestUrl(trimmedBanner);
      if (!resolved.ok) {
        res.status(400).json({ error: `Banner Ticket: ${resolved.error ?? 'URL gambar tidak dapat dimuat.'}` });
        return;
      }
      gData.ticketBannerUrl = trimmedBanner;
    } else {
      res.status(400).json({ error: 'URL Banner Ticket harus berupa tautan HTTPS publik atau hasil upload.' });
      return;
    }
  }

  gData.ticket.panelChannelId = channel.id;
  if (typeof body.title === 'string' && body.title.trim()) {
    gData.ticket.panelTitle = body.title.trim().slice(0, 120);
  } else if (!gData.ticket.panelTitle) {
    gData.ticket.panelTitle = '୨୧ 𝐓𝐢𝐜𝐤𝐞𝐭 𝐂𝐞𝐧𝐭𝐞𝐫';
  }
  if (typeof body.description === 'string' && body.description.trim()) {
    gData.ticket.panelDescription = body.description.trim().slice(0, 2000);
  } else if (!gData.ticket.panelDescription) {
    gData.ticket.panelDescription =
      '**Silahkan pilih TOMBOL di bawah ini :**\n• 🛒 Buy : Untuk Mengajukan Pembelian\n• ❗ Report : Untuk mengajukan Laporan\n• ❓ Ask : Untuk mengajukan Pertanyaan';
  }
  if (typeof body.footer === 'string') {
    gData.ticket.panelFooter = body.footer.trim().slice(0, 200);
  }

  try {
    const payload = await buildTicketPanelPayload(client, guild, gData, {
      dashboardUrl: store.bridgeConfig?.vercelAppUrl,
    });
    const sent = await channel.send(payload);
    gData.ticket.panelMessageId = sent.id;
    saveStore(store);
    pushLog('ticket', `Panel Ticket Center dikirim ke #${channel.name}`, guild.name);
    triggerAutoPushIfEnabled();
    res.json({ ok: true, messageId: sent.id, channelId: channel.id, guildData: gData });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gagal mengirim panel Ticket Center ke Discord.';
    res.status(500).json({ error: msg });
  }
});

app.post('/api/bot/tickets/close', async (req: Request, res: Response) => {
  if (!client?.isReady()) {
    res.status(503).json({ error: 'Bot sedang offline. Sambungkan bot terlebih dahulu.' });
    return;
  }
  const body = req.body as { guildId?: unknown; channelId?: unknown };
  const guildId = resolveStoreGuildId(body.guildId);
  const channelId = isSnowflakeOrEmpty(typeof body.channelId === 'string' ? body.channelId : '');
  if (!guildId || !channelId) {
    res.status(400).json({ error: 'Server atau channel tiket tidak valid.' });
    return;
  }
  const guild = client.guilds.cache.get(guildId) ?? (await client.guilds.fetch(guildId).catch(() => null));
  if (!guild) {
    res.status(404).json({ error: 'Server Discord tidak ditemukan.' });
    return;
  }
  const gData = ensureGuildData(store, guildId);
  const ch = guild.channels.cache.get(channelId) ?? (await guild.channels.fetch(channelId).catch(() => null));
  const chName = ch && 'name' in ch && typeof ch.name === 'string' ? ch.name : channelId;
  if (ch && 'delete' in ch && typeof ch.delete === 'function') {
    await ch.delete('Ditutup/dihapus dari Dashboard').catch(() => undefined);
  }
  gData.activeTickets = gData.activeTickets.filter((t) => t.channelId !== channelId);
  syncActiveTicketsWithDiscord(guild, gData);
  saveStore(store);
  pushLog('ticket', `Tiket #${chName} dihapus dari dashboard`, guild.name);
  res.json({ ok: true, guildId, guildData: gData });
});

app.post('/api/bot/tickets/cleanup-orphans', async (req: Request, res: Response) => {
  if (!client?.isReady()) {
    res.status(503).json({ error: 'Bot sedang offline. Sambungkan bot terlebih dahulu.' });
    return;
  }
  const body = req.body as { guildId?: unknown };
  const guildId = resolveStoreGuildId(body.guildId);
  if (!guildId) {
    res.status(400).json({ error: 'Server tidak valid.' });
    return;
  }
  const guild = client.guilds.cache.get(guildId) ?? (await client.guilds.fetch(guildId).catch(() => null));
  if (!guild) {
    res.status(404).json({ error: 'Server Discord tidak ditemukan.' });
    return;
  }
  const gData = ensureGuildData(store, guildId);
  let removed = 0;
  for (const ch of Array.from(guild.channels.cache.values())) {
    if (ch.type !== ChannelType.GuildText) continue;
    const parsed = parseTicketChannelName(ch.name);
    if (!parsed) continue;
    const expectedParentId = getExpectedTicketCategoryId(gData, parsed.type);
    if (!expectedParentId || !guild.channels.cache.has(expectedParentId)) continue;
    if ((ch.parentId ?? null) === expectedParentId) continue;
    await ch.delete('Hapus tiket duplikat di luar kategori dari Dashboard').catch(() => undefined);
    gData.activeTickets = gData.activeTickets.filter((t) => t.channelId !== ch.id);
    removed += 1;
    pushLog('ticket', `Tiket luar kategori #${ch.name} dihapus`, guild.name);
  }
  syncActiveTicketsWithDiscord(guild, gData);
  saveStore(store);
  res.json({ ok: true, removed, guildId, guildData: gData });
});

app.post('/api/bot/products', async (req: Request, res: Response) => {
  const body = req.body as Partial<ManualProduct> & { publishNow?: boolean; guildId?: string };
  const guildId = resolveProductGuildId(body.guildId, body.channelId);
  if (!guildId) {
    res.status(400).json({ error: 'Belum ada Guild ID yang terdeteksi.' });
    return;
  }

  const gData = ensureGuildData(store, guildId);
  const name = typeof body.name === 'string' ? body.name.trim().slice(0, 100) : '';
  if (!name) {
    res.status(400).json({ error: 'Nama produk wajib diisi.' });
    return;
  }

  const priceNum = typeof body.price === 'number' ? body.price : Number(String(body.price ?? '').replace(/[^\d]/g, ''));
  if (!Number.isFinite(priceNum) || priceNum < 0) {
    res.status(400).json({ error: 'Harga produk harus berupa angka >= 0.' });
    return;
  }
  const price = Math.round(priceNum);

  const description = typeof body.description === 'string' ? body.description.trim().slice(0, 1800) : '';
  if (!description) {
    res.status(400).json({ error: 'Deskripsi / daftar fitur produk wajib diisi.' });
    return;
  }

  const rawCode = typeof body.code === 'string' ? body.code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 20) : '';
  const code = rawCode || `PRD-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  if (gData.products.some((p) => p.code.toUpperCase() === code)) {
    res.status(400).json({ error: `Kode produk "${code}" sudah digunakan.` });
    return;
  }

  const channelId = isSnowflakeOrEmpty(body.channelId ?? '');
  if (channelId === null) {
    res.status(400).json({ error: 'Channel tujuan produk tidak valid.' });
    return;
  }

  const rawImageUrl = typeof body.imageUrl === 'string' ? body.imageUrl.trim() : '';
  let imageUrl = '';
  if (rawImageUrl) {
    const resolved = await resolveImageOrPinterestUrl(rawImageUrl);
    if (!resolved.ok) {
      res.status(400).json({ error: resolved.error ?? 'URL gambar produk tidak valid (harus HTTPS).' });
      return;
    }
    imageUrl = resolved.imageUrl ?? rawImageUrl;
  }

  const rawSellerQrisUrl = typeof body.sellerQrisUrl === 'string' ? body.sellerQrisUrl.trim() : '';
  let sellerQrisUrl = '';
  if (rawSellerQrisUrl) {
    if (isLocalUploadedAssetPath(rawSellerQrisUrl)) {
      sellerQrisUrl = rawSellerQrisUrl;
    } else {
      const resolved = await resolveImageOrPinterestUrl(rawSellerQrisUrl);
      if (!resolved.ok) {
        res.status(400).json({ error: resolved.error ?? 'URL QRIS penanggung jawab tidak valid (harus HTTPS atau upload langsung).' });
        return;
      }
      sellerQrisUrl = resolved.imageUrl ?? rawSellerQrisUrl;
    }
  }

  const footer =
    typeof body.footer === 'string' && body.footer.trim()
      ? body.footer.trim().slice(0, 120)
      : 'Powered by Guard Sistem Linux Store • Support Server';

  const rawSellerUserId =
    typeof body.sellerUserId === 'string' && body.sellerUserId.trim()
      ? isSnowflakeOrEmpty(body.sellerUserId)
      : '';
  if (rawSellerUserId === null) {
    res.status(400).json({ error: 'Seller User ID tidak valid (harus Discord User ID 17–22 digit).' });
    return;
  }

  let sellerName = sanitizeSellerName(typeof body.sellerName === 'string' ? body.sellerName : '');
  let sellerUserId = rawSellerUserId || undefined;
  if ((sellerName || sellerUserId) && client?.isReady()) {
    const guild = client.guilds.cache.get(guildId) ?? (await client.guilds.fetch(guildId).catch(() => null));
    if (guild) {
      const resolved = await resolveSellerMember(guild, sellerName, sellerUserId);
      sellerName = resolved.displayName || sellerName;
      sellerUserId = resolved.userId ?? sellerUserId;
    }
  }

  const now = Date.now();
  const product: ManualProduct = {
    id: `prod-${crypto.randomUUID().slice(0, 8)}`,
    code,
    name,
    price,
    description,
    imageUrl,
    channelId,
    footer,
    ...(sellerName ? { sellerName } : {}),
    ...(sellerUserId ? { sellerUserId } : {}),
    ...(sellerQrisUrl ? { sellerQrisUrl } : {}),
    messageId: null,
    createdAt: now,
    updatedAt: now,
  };

  gData.products.unshift(product);
  const originGuildName = client?.guilds.cache.get(guildId)?.name ?? store.structureSnapshots?.[guildId]?.guildName;
  upsertSharedProductFromManual(store, product, guildId, originGuildName);
  saveStore(store);
  pushLog(
    'system',
    `Produk manual ditambahkan: ${name} [${code}]${sellerName ? ` (PJ: ${sellerName})` : ''}`,
    `Rp ${price.toLocaleString('id-ID')}`
  );

  let published = false;
  let publishError: string | null = null;
  if (body.publishNow) {
    if (!channelId) {
      publishError = 'Pilih channel tujuan terlebih dahulu untuk mengirim kartu produk.';
    } else if (!client?.isReady()) {
      publishError = 'Produk tersimpan, tetapi bot belum online untuk mengirim ke Discord.';
    } else {
      const guild = client.guilds.cache.get(guildId) ?? (await client.guilds.fetch(guildId).catch(() => null));
      if (!guild) {
        publishError = 'Server Discord tidak ditemukan.';
      } else {
        try {
          await publishManualProductCard({
            client,
            guild,
            store,
            gData,
            product,
            channelId,
            ctx: runtimeCtx,
          });
          published = true;
        } catch (err) {
          publishError = err instanceof Error ? err.message : 'Gagal mengirim kartu produk ke channel.';
        }
      }
    }
  }

  triggerAutoPushIfEnabled();
  res.status(201).json({
    guildId,
    guildData: gData,
    product,
    products: gData.products,
    published,
    publishError,
  });
});

app.put('/api/bot/products/:id', async (req: Request, res: Response) => {
  const body = req.body as Partial<ManualProduct> & { guildId?: string };
  const guildId = resolveProductGuildId(body.guildId ?? req.query.guildId, body.channelId);
  if (!guildId) {
    res.status(400).json({ error: 'Belum ada Guild ID yang terdeteksi.' });
    return;
  }

  const gData = ensureGuildData(store, guildId);
  const existing = gData.products.find((p) => p.id === req.params.id);
  if (!existing) {
    res.status(404).json({ error: 'Produk tidak ditemukan di server terpilih.' });
    return;
  }
  const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 100) : existing.name;
  const priceNum =
    body.price !== undefined
      ? typeof body.price === 'number'
        ? body.price
        : Number(String(body.price).replace(/[^\d]/g, ''))
      : existing.price;
  if (!Number.isFinite(priceNum) || priceNum < 0) {
    res.status(400).json({ error: 'Harga produk harus berupa angka >= 0.' });
    return;
  }
  const description =
    typeof body.description === 'string' && body.description.trim()
      ? body.description.trim().slice(0, 1800)
      : existing.description;

  const rawCode =
    typeof body.code === 'string'
      ? body.code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 20)
      : existing.code;
  const code = rawCode || existing.code;
  if (gData.products.some((p) => p.id !== existing.id && p.code.toUpperCase() === code)) {
    res.status(400).json({ error: `Kode produk "${code}" sudah digunakan produk lain.` });
    return;
  }

  const channelId =
    body.channelId !== undefined ? isSnowflakeOrEmpty(body.channelId) : existing.channelId;
  if (channelId === null) {
    res.status(400).json({ error: 'Channel tujuan produk tidak valid.' });
    return;
  }

  let imageUrl = existing.imageUrl;
  if (typeof body.imageUrl === 'string') {
    const raw = body.imageUrl.trim();
    if (!raw) {
      imageUrl = '';
    } else {
      const resolved = await resolveImageOrPinterestUrl(raw);
      if (!resolved.ok) {
        res.status(400).json({ error: resolved.error ?? 'URL gambar tidak valid.' });
        return;
      }
      imageUrl = resolved.imageUrl ?? raw;
    }
  }

  if (typeof body.sellerQrisUrl === 'string') {
    const rawQris = body.sellerQrisUrl.trim();
    if (!rawQris) {
      delete existing.sellerQrisUrl;
    } else if (isLocalUploadedAssetPath(rawQris)) {
      existing.sellerQrisUrl = rawQris;
    } else {
      const resolved = await resolveImageOrPinterestUrl(rawQris);
      if (!resolved.ok) {
        res.status(400).json({ error: resolved.error ?? 'URL QRIS penanggung jawab tidak valid.' });
        return;
      }
      existing.sellerQrisUrl = resolved.imageUrl ?? rawQris;
    }
  }

  if (body.sellerName !== undefined || body.sellerUserId !== undefined) {
    const rawSellerUserId =
      body.sellerUserId !== undefined ? isSnowflakeOrEmpty(body.sellerUserId) : '';
    if (rawSellerUserId === null) {
      res.status(400).json({ error: 'Seller User ID tidak valid (harus Discord User ID 17–22 digit).' });
      return;
    }

    let nextSellerName =
      body.sellerName !== undefined
        ? sanitizeSellerName(typeof body.sellerName === 'string' ? body.sellerName : '')
        : existing.sellerName ?? '';
    let nextSellerUserId: string | undefined = rawSellerUserId || undefined;

    if (!nextSellerName && !nextSellerUserId) {
      delete existing.sellerName;
      delete existing.sellerUserId;
    } else {
      if (client?.isReady()) {
        const guild = client.guilds.cache.get(guildId) ?? (await client.guilds.fetch(guildId).catch(() => null));
        if (guild) {
          const resolved = await resolveSellerMember(guild, nextSellerName, nextSellerUserId);
          nextSellerName = resolved.displayName || nextSellerName;
          nextSellerUserId = resolved.userId ?? nextSellerUserId;
        }
      }
      if (nextSellerName) {
        existing.sellerName = nextSellerName;
      } else {
        delete existing.sellerName;
      }
      if (nextSellerUserId) {
        existing.sellerUserId = nextSellerUserId;
      } else {
        delete existing.sellerUserId;
      }
    }
  }

  existing.name = name;
  existing.code = code;
  existing.price = Math.round(priceNum);
  existing.description = description;
  existing.channelId = channelId;
  existing.imageUrl = imageUrl;
  existing.footer =
    typeof body.footer === 'string' && body.footer.trim()
      ? body.footer.trim().slice(0, 120)
      : existing.footer;
  existing.updatedAt = Date.now();
  const originGuildName = client?.guilds.cache.get(guildId)?.name ?? store.structureSnapshots?.[guildId]?.guildName;
  upsertSharedProductFromManual(store, existing, guildId, originGuildName);
  saveStore(store);
  triggerAutoPushIfEnabled();

  res.json({ guildId, guildData: gData, product: existing, products: gData.products });
});

app.post('/api/bot/products/:id/publish', async (req: Request, res: Response) => {
  const guildId = resolveProductGuildId(req.body?.guildId ?? req.query.guildId, req.body?.channelId);
  if (!guildId) {
    res.status(400).json({ error: 'Belum ada Guild ID yang terdeteksi.' });
    return;
  }
  if (!client?.isReady()) {
    res.status(400).json({ error: 'Bot belum terhubung ke Discord Gateway.' });
    return;
  }

  const gData = ensureGuildData(store, guildId);
  const product = gData.products.find((p) => p.id === req.params.id);
  if (!product) {
    res.status(404).json({ error: 'Produk tidak ditemukan di server terpilih.' });
    return;
  }

  const bodyChannel = typeof req.body?.channelId === 'string' ? req.body.channelId.trim() : '';
  const targetChannelId = bodyChannel || product.channelId;
  if (!/^\d{17,22}$/.test(targetChannelId)) {
    res.status(400).json({ error: 'Pilih channel Discord tujuan yang valid sebelum mengirim produk.' });
    return;
  }

  const guild = client.guilds.cache.get(guildId) ?? (await client.guilds.fetch(guildId).catch(() => null));
  if (!guild) {
    res.status(404).json({ error: 'Server Discord tidak ditemukan.' });
    return;
  }

  try {
    const result = await publishManualProductCard({
      client,
      guild,
      store,
      gData,
      product,
      channelId: targetChannelId,
      ctx: runtimeCtx,
    });
    res.json({ ok: true, guildId, guildData: gData, ...result, product, products: gData.products });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gagal mengirim produk ke channel Discord.';
    res.status(400).json({ error: msg });
  }
});

app.delete('/api/bot/products/:id', (req: Request, res: Response) => {
  const guildId = resolveStoreGuildId(req.query.guildId ?? req.body?.guildId);
  if (!guildId) {
    res.status(400).json({ error: 'Belum ada Guild ID yang terdeteksi.' });
    return;
  }
  const gData = ensureGuildData(store, guildId);
  const idx = gData.products.findIndex((p) => p.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Produk tidak ditemukan di server terpilih.' });
    return;
  }
  const [removed] = gData.products.splice(idx, 1);
  saveStore(store);
  pushLog('system', `Produk "${removed.name}" [${removed.code}] dihapus`, `Server ${guildId}`);
  triggerAutoPushIfEnabled();
  res.json({ guildId, guildData: gData, products: gData.products });
});

// ======================== GLOBAL / SHARED PRODUCT CATALOG ========================

app.get('/api/bot/shared-products', (_req: Request, res: Response) => {
  res.json({ sharedProducts: store.sharedProducts ?? [] });
});

app.post('/api/bot/shared-products', (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const fromGuildId = typeof body.fromGuildId === 'string' ? body.fromGuildId.trim() : '';
  const productId = typeof body.productId === 'string' ? body.productId.trim() : '';

  if (fromGuildId && productId) {
    if (!isValidSnowflakeId(fromGuildId)) {
      res.status(400).json({ error: 'Guild ID asal tidak valid.' });
      return;
    }
    const gData = ensureGuildData(store, fromGuildId);
    const prod = gData.products.find((p) => p.id === productId);
    if (!prod) {
      res.status(404).json({ error: 'Produk asal tidak ditemukan di server tersebut.' });
      return;
    }
    const guildName = client?.guilds.cache.get(fromGuildId)?.name ?? store.structureSnapshots?.[fromGuildId]?.guildName;
    const saved = upsertSharedProductFromManual(store, prod, fromGuildId, guildName);
    saveStore(store);
    triggerAutoPushIfEnabled();
    pushLog('system', `Produk "${saved.name}" [${saved.code}] disimpan ke Katalog Global`, guildName ?? fromGuildId);
    res.json({ ok: true, sharedProduct: saved, sharedProducts: store.sharedProducts ?? [] });
    return;
  }

  res.status(400).json({ error: 'Kirim fromGuildId dan productId untuk menyimpan ke Katalog Global.' });
});

app.post('/api/bot/shared-products/sync-from-guild', (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const requestedGuildId = typeof body.guildId === 'string' ? body.guildId.trim() : 'all';
  const guildIds =
    requestedGuildId === 'all'
      ? Object.keys(store.guilds)
      : isValidSnowflakeId(requestedGuildId)
        ? [requestedGuildId]
        : [];
  if (guildIds.length === 0) {
    res.status(400).json({ error: 'Guild ID tidak valid.' });
    return;
  }
  let syncedCount = 0;
  for (const gid of guildIds) {
    const gData = store.guilds[gid];
    if (!gData || !Array.isArray(gData.products)) continue;
    const gName = client?.guilds.cache.get(gid)?.name ?? store.structureSnapshots?.[gid]?.guildName;
    for (const prod of gData.products) {
      upsertSharedProductFromManual(store, prod, gid, gName);
      syncedCount += 1;
    }
  }
  saveStore(store);
  triggerAutoPushIfEnabled();
  pushLog('system', `Sinkron Katalog Global: ${syncedCount} produk`, requestedGuildId === 'all' ? 'Semua server' : requestedGuildId);
  res.json({ ok: true, syncedCount, sharedProducts: store.sharedProducts ?? [] });
});

app.post('/api/bot/shared-products/:id/publish', async (req: Request, res: Response) => {
  const shared = (store.sharedProducts ?? []).find((s) => s.id === req.params.id);
  if (!shared) {
    res.status(404).json({ error: 'Produk tidak ditemukan di Katalog Global.' });
    return;
  }
  if (!client?.isReady()) {
    res.status(400).json({ error: 'Bot belum online untuk mengirim produk ke Discord.' });
    return;
  }
  const body = (req.body ?? {}) as Record<string, unknown>;
  const targetGuildId = typeof body.targetGuildId === 'string' ? body.targetGuildId.trim() : '';
  const targetChannelId = typeof body.targetChannelId === 'string' ? body.targetChannelId.trim() : '';
  if (!isValidSnowflakeId(targetGuildId) || !isValidSnowflakeId(targetChannelId)) {
    res.status(400).json({ error: 'Pilih server dan channel tujuan yang valid.' });
    return;
  }
  const guild = client.guilds.cache.get(targetGuildId) ?? (await client.guilds.fetch(targetGuildId).catch(() => null));
  if (!guild) {
    res.status(404).json({ error: 'Server Discord tujuan tidak ditemukan.' });
    return;
  }
  try {
    const targetGuildData = ensureGuildData(store, targetGuildId);
    const syncedLocal = applySharedProductToGuild(store, targetGuildData, shared, targetChannelId);
    const result = await publishManualProductCard({
      client,
      guild,
      store,
      gData: targetGuildData,
      product: syncedLocal,
      channelId: targetChannelId,
      ctx: runtimeCtx,
    });
    triggerAutoPushIfEnabled();
    pushLog(
      'system',
      `Produk Global "${shared.name}" [${shared.code}] dikirim ke ${guild.name}`,
      `Channel ${targetChannelId}`
    );
    res.json({
      ok: true,
      targetGuildId,
      targetGuildName: guild.name,
      product: syncedLocal,
      ...result,
    });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Gagal mengirim produk global ke server tujuan.',
    });
  }
});

app.delete('/api/bot/shared-products/:id', (req: Request, res: Response) => {
  if (!Array.isArray(store.sharedProducts)) {
    store.sharedProducts = [];
  }
  const idx = store.sharedProducts.findIndex((s) => s.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Produk tidak ditemukan di Katalog Global.' });
    return;
  }
  const [removed] = store.sharedProducts.splice(idx, 1);
  saveStore(store);
  triggerAutoPushIfEnabled();
  pushLog('system', `Produk "${removed.name}" [${removed.code}] dihapus dari Katalog Global`, 'Global');
  res.json({ ok: true, sharedProducts: store.sharedProducts });
});

app.put('/api/bot/automod', (req: Request, res: Response) => {
  const body = req.body as Partial<AutoModConfig> & { guildId?: string };
  const requestedGuildId = typeof body.guildId === 'string' ? body.guildId.trim() : '';
  const guildId =
    requestedGuildId && isValidSnowflakeId(requestedGuildId) && (client?.guilds.cache.has(requestedGuildId) || Object.prototype.hasOwnProperty.call(store.guilds, requestedGuildId))
      ? requestedGuildId
      : getPrimaryGuildId();
  if (!guildId) {
    res.status(400).json({ error: 'Belum ada Guild ID yang terdeteksi.' });
    return;
  }

  const gData = ensureGuildData(store, guildId);

  if (typeof body.antiSpam === 'boolean') gData.autoMod.antiSpam = body.antiSpam;
  if (typeof body.antiLink === 'boolean') gData.autoMod.antiLink = body.antiLink;
  if (typeof body.mentionSpam === 'boolean') gData.autoMod.mentionSpam = body.mentionSpam;
  if (typeof body.inviteFilter === 'boolean') gData.autoMod.inviteFilter = body.inviteFilter;
  if (typeof body.antiPhishing === 'boolean') gData.autoMod.antiPhishing = body.antiPhishing;
  if (typeof body.antiPorn === 'boolean') gData.autoMod.antiPorn = body.antiPorn;
  if (typeof body.antiImageSpam === 'boolean') gData.autoMod.antiImageSpam = body.antiImageSpam;
  if (typeof body.autoEscalate === 'boolean') gData.autoMod.autoEscalate = body.autoEscalate;
  if (body.allowedDomains !== undefined) {
    gData.autoMod.allowedDomains = normalizeDomainList(body.allowedDomains);
  }
  if (body.blockedDomains !== undefined) {
    gData.autoMod.blockedDomains = normalizeDomainList(body.blockedDomains);
  }

  if (body.punishments && typeof body.punishments === 'object') {
    const keys: AutoModRuleKey[] = [
      'antiSpam',
      'antiLink',
      'mentionSpam',
      'inviteFilter',
      'antiPhishing',
      'antiPorn',
      'antiImageSpam',
    ];
    for (const key of keys) {
      const val = body.punishments[key];
      if (val && VALID_PUNISHMENTS.includes(val)) {
        gData.autoMod.punishments[key] = val;
      }
    }
  }

  saveStore(store);
  pushLog('mod', 'Pengaturan AutoMod diperbarui', `Server ${guildId}`);
  triggerAutoPushIfEnabled();
  res.json({ autoMod: gData.autoMod });
});

app.post('/api/bot/commands', (req: Request, res: Response) => {
  const body = req.body as Partial<CustomCommand>;
  const trigger = typeof body.trigger === 'string' ? body.trigger.trim().toLowerCase() : '';
  if (!/^[a-z0-9_-]{1,32}$/.test(trigger)) {
    res.status(400).json({ error: 'Nama command hanya boleh huruf kecil, angka, "-" atau "_" (1–32 karakter).' });
    return;
  }
  if (trigger === 'ping' || trigger === 'help' || trigger === 'hapus') {
    res.status(400).json({ error: 'Nama command tersebut sudah dipakai oleh perintah bawaan.' });
    return;
  }
  if (store.commands.some((c) => c.trigger === trigger)) {
    res.status(400).json({ error: `Command "${trigger}" sudah ada.` });
    return;
  }

  const responseText = typeof body.response === 'string' ? body.response.trim() : '';
  if (!responseText || responseText.length > 1800) {
    res.status(400).json({ error: 'Balasan command wajib diisi (maks 1800 karakter).' });
    return;
  }

  const description =
    typeof body.description === 'string' && body.description.trim()
      ? body.description.trim().slice(0, 120)
      : 'Custom command server';

  const embedColor =
    typeof body.embedColor === 'string' && isValidHex(body.embedColor)
      ? body.embedColor
      : '#4F46E5';

  const newCmd: CustomCommand = {
    id: `cmd-${crypto.randomUUID().slice(0, 8)}`,
    trigger,
    description,
    response: responseText,
    isEmbed: Boolean(body.isEmbed),
    embedColor,
    enabled: body.enabled !== false,
    usageCount: 0,
  };

  store = { ...store, commands: [newCmd, ...store.commands] };
  saveStore(store);
  pushLog('system', `Command ${store.settings.prefix}${trigger} ditambahkan`, description);
  triggerAutoPushIfEnabled();
  res.status(201).json({ command: newCmd, commands: store.commands });
});

app.patch('/api/bot/commands/:id', (req: Request, res: Response) => {
  const id = req.params.id;
  const idx = store.commands.findIndex((c) => c.id === id);
  if (idx === -1) {
    res.status(404).json({ error: 'Command tidak ditemukan.' });
    return;
  }

  const existing = store.commands[idx];
  const body = req.body as Partial<CustomCommand>;
  const updated: CustomCommand = {
    ...existing,
    description:
      typeof body.description === 'string' && body.description.trim()
        ? body.description.trim().slice(0, 120)
        : existing.description,
    response:
      typeof body.response === 'string' && body.response.trim()
        ? body.response.trim().slice(0, 1800)
        : existing.response,
    isEmbed: typeof body.isEmbed === 'boolean' ? body.isEmbed : existing.isEmbed,
    embedColor:
      typeof body.embedColor === 'string' && isValidHex(body.embedColor)
        ? body.embedColor
        : existing.embedColor,
    enabled: typeof body.enabled === 'boolean' ? body.enabled : existing.enabled,
  };

  const nextCommands = [...store.commands];
  nextCommands[idx] = updated;
  store = { ...store, commands: nextCommands };
  saveStore(store);
  res.json({ command: updated, commands: store.commands });
});

app.delete('/api/bot/commands/:id', (req: Request, res: Response) => {
  const id = req.params.id;
  const target = store.commands.find((c) => c.id === id);
  if (!target) {
    res.status(404).json({ error: 'Command tidak ditemukan.' });
    return;
  }
  store = { ...store, commands: store.commands.filter((c) => c.id !== id) };
  saveStore(store);
  pushLog('system', `Command ${store.settings.prefix}${target.trigger} dihapus`, 'Dihapus dari daftar aktif');
  triggerAutoPushIfEnabled();
  res.json({ commands: store.commands });
});

app.post('/api/bot/responders', (req: Request, res: Response) => {
  const body = req.body as Partial<AutoResponderRule>;
  const keyword = typeof body.keyword === 'string' ? body.keyword.trim() : '';
  if (!keyword || keyword.length > 80) {
    res.status(400).json({ error: 'Kata kunci wajib diisi (maks 80 karakter).' });
    return;
  }
  if (store.autoResponders.some((r) => r.keyword.trim().toLowerCase() === keyword.toLowerCase())) {
    res.status(400).json({ error: `Kata kunci auto-reply "${keyword}" sudah ada.` });
    return;
  }

  const reply = typeof body.reply === 'string' ? body.reply.trim() : '';
  if (!reply || reply.length > 1500) {
    res.status(400).json({ error: 'Balasan otomatis wajib diisi (maks 1500 karakter).' });
    return;
  }

  const matchType =
    body.matchType && VALID_MATCH_TYPES.includes(body.matchType)
      ? body.matchType
      : 'contains';

  const rule: AutoResponderRule = {
    id: `ar-${crypto.randomUUID().slice(0, 8)}`,
    keyword,
    matchType,
    reply,
    enabled: body.enabled !== false,
    hitCount: 0,
  };

  store = { ...store, autoResponders: [rule, ...store.autoResponders] };
  saveStore(store);
  pushLog('system', `Auto-reply "${keyword}" ditambahkan`, `Mode ${matchType}`);
  triggerAutoPushIfEnabled();
  res.status(201).json({ rule, autoResponders: store.autoResponders });
});

app.patch('/api/bot/responders/:id', (req: Request, res: Response) => {
  const id = req.params.id;
  const idx = store.autoResponders.findIndex((r) => r.id === id);
  if (idx === -1) {
    res.status(404).json({ error: 'Aturan auto-reply tidak ditemukan.' });
    return;
  }
  const existing = store.autoResponders[idx];
  const body = req.body as Partial<AutoResponderRule>;
  const updated: AutoResponderRule = {
    ...existing,
    enabled: typeof body.enabled === 'boolean' ? body.enabled : existing.enabled,
    reply:
      typeof body.reply === 'string' && body.reply.trim()
        ? body.reply.trim().slice(0, 1500)
        : existing.reply,
    matchType:
      body.matchType && VALID_MATCH_TYPES.includes(body.matchType)
        ? body.matchType
        : existing.matchType,
  };

  const next = [...store.autoResponders];
  next[idx] = updated;
  store = { ...store, autoResponders: next };
  saveStore(store);
  res.json({ rule: updated, autoResponders: store.autoResponders });
});

app.delete('/api/bot/responders/:id', (req: Request, res: Response) => {
  const id = req.params.id;
  const target = store.autoResponders.find((r) => r.id === id);
  if (!target) {
    res.status(404).json({ error: 'Aturan auto-reply tidak ditemukan.' });
    return;
  }
  store = {
    ...store,
    autoResponders: store.autoResponders.filter((r) => r.id !== id),
  };
  saveStore(store);
  pushLog('system', `Auto-reply "${target.keyword}" dihapus`, 'Dihapus dari aturan');
  res.json({ autoResponders: store.autoResponders });
});

app.post('/api/bot/announce', async (req: Request, res: Response) => {
  if (!client?.isReady()) {
    res.status(400).json({ error: 'Bot belum terhubung ke Discord Gateway.' });
    return;
  }

  const body = req.body as {
    guildId?: unknown;
    channelId?: unknown;
    categoryId?: unknown;
    sendToCategory?: unknown;
    title?: unknown;
    message?: unknown;
    footerText?: unknown;
    asEmbed?: unknown;
    embedColor?: unknown;
    bannerUrl?: unknown;
    bannerPosition?: unknown;
    mentionMode?: unknown;
    mentionRoleId?: unknown;
  };

  const title = typeof body.title === 'string' ? body.title.trim().slice(0, 120) : '';
  const messageText = typeof body.message === 'string' ? body.message.trim().slice(0, 1800) : '';
  const footerText = typeof body.footerText === 'string' ? body.footerText.trim().slice(0, 120) : '';
  const rawBannerUrl = typeof body.bannerUrl === 'string' ? body.bannerUrl.trim() : '';
  const bannerPosition: AnnouncementBannerPosition = body.bannerPosition === 'top' ? 'top' : 'bottom';
  const asEmbed = body.asEmbed !== false;
  const color =
    typeof body.embedColor === 'string' && isValidHex(body.embedColor)
      ? parseHexColor(body.embedColor)
      : 0x4f46e5;

  const rawMentionMode = typeof body.mentionMode === 'string' ? body.mentionMode.trim() : 'none';
  const mentionMode: AnnouncementMentionMode =
    rawMentionMode === 'everyone' || rawMentionMode === 'here' || rawMentionMode === 'role'
      ? rawMentionMode
      : 'none';
  const mentionRoleId = typeof body.mentionRoleId === 'string' ? body.mentionRoleId.trim() : '';

  if (!title && !messageText && !rawBannerUrl) {
    res.status(400).json({ error: 'Isi minimal pesan pengumuman atau unggah gambar banner.' });
    return;
  }

  const requestedGuildId = typeof body.guildId === 'string' ? body.guildId.trim() : '';
  const sendToCategory = body.sendToCategory === true;
  const categoryId = typeof body.categoryId === 'string' ? body.categoryId.trim() : '';
  const channelId = typeof body.channelId === 'string' ? body.channelId.trim() : '';

  type SendableTextChannel = {
    id: string;
    name?: string;
    guild: Guild;
    send: (payload: Record<string, unknown>) => Promise<unknown>;
  };

  const targetChannels: SendableTextChannel[] = [];
  let targetGuild: Guild | undefined;

  if (sendToCategory) {
    if (!/^\d{17,22}$/.test(categoryId)) {
      res.status(400).json({ error: 'Pilih folder / kategori tujuan yang valid.' });
      return;
    }
    const category = client.channels.cache.get(categoryId);
    if (!category || category.isDMBased() || category.type !== ChannelType.GuildCategory) {
      res.status(404).json({ error: 'Folder / kategori tidak ditemukan di server yang terhubung.' });
      return;
    }
    targetGuild = category.guild;
    if (requestedGuildId && targetGuild.id !== requestedGuildId) {
      res.status(400).json({ error: 'Kategori tidak sesuai dengan server yang dipilih.' });
      return;
    }
    const children = Array.from(targetGuild.channels.cache.values())
      .filter(
        (ch) =>
          'parentId' in ch &&
          ch.parentId === categoryId &&
          (ch.type === ChannelType.GuildText || ch.type === ChannelType.GuildAnnouncement) &&
          ch.isTextBased()
      )
      .sort((a, b) => ('rawPosition' in a ? a.rawPosition : 0) - ('rawPosition' in b ? b.rawPosition : 0))
      .slice(0, 10);

    if (children.length === 0) {
      res.status(400).json({ error: 'Tidak ada channel teks/pengumuman di dalam folder tersebut.' });
      return;
    }
    for (const ch of children) {
      targetChannels.push(ch as unknown as SendableTextChannel);
    }
  } else {
    if (!/^\d{17,22}$/.test(channelId)) {
      res.status(400).json({ error: 'Pilih channel tujuan yang valid.' });
      return;
    }
    const channel = client.channels.cache.get(channelId);
    if (!channel || !channel.isTextBased() || channel.isDMBased()) {
      res.status(404).json({ error: 'Channel tidak ditemukan di server yang terhubung.' });
      return;
    }
    if ('guild' in channel && channel.guild) {
      targetGuild = channel.guild;
      if (requestedGuildId && targetGuild.id !== requestedGuildId) {
        res.status(400).json({ error: 'Channel tidak sesuai dengan server yang dipilih.' });
        return;
      }
      targetChannels.push(channel as unknown as SendableTextChannel);
    }
  }

  if (targetChannels.length === 0 || !targetGuild) {
    res.status(404).json({ error: 'Tidak ada channel tujuan yang valid ditemukan.' });
    return;
  }

  // Validate role mention belongs to the target guild
  let validatedRoleId = '';
  if (mentionMode === 'role') {
    if (!/^\d{17,22}$/.test(mentionRoleId) || !targetGuild.roles.cache.has(mentionRoleId)) {
      res.status(400).json({ error: 'Role yang dipilih untuk mention tidak ditemukan di server ini.' });
      return;
    }
    validatedRoleId = mentionRoleId;
  }

  // Resolve banner image (local uploaded asset OR safe HTTPS URL) into Discord attachment buffer
  let bannerBuffer: Buffer | null = null;
  let bannerFileName = '';
  let fallbackBannerUrl: string | null = null;
  if (rawBannerUrl) {
    if (isLocalUploadedAssetPath(rawBannerUrl)) {
      const localName = rawBannerUrl.split('/').pop() ?? '';
      const uploadsDir = getUploadedAssetsDir();
      const resolvedPath = path.resolve(uploadsDir, localName);
      if (!resolvedPath.startsWith(uploadsDir + path.sep) || !fs.existsSync(resolvedPath)) {
        res.status(400).json({ error: 'File banner yang diunggah tidak ditemukan. Silakan unggah ulang.' });
        return;
      }
      bannerBuffer = fs.readFileSync(resolvedPath);
      const ext = path.extname(localName).toLowerCase() || '.png';
      bannerFileName = `announcement-banner${ext}`;
    } else if (isSafeHttpsUrl(rawBannerUrl)) {
      const resolved = await resolveImageOrPinterestUrl(rawBannerUrl);
      if (!resolved.ok) {
        res.status(400).json({ error: `Banner pengumuman: ${resolved.error ?? 'URL gambar tidak dapat dimuat.'}` });
        return;
      }
      const targetBannerUrl = resolved.imageUrl ?? rawBannerUrl;
      const fetched = await fetchCachedImageAttachment(
        targetBannerUrl,
        `announce-${targetGuild.id}`,
        'announcement-banner'
      );
      if (fetched) {
        bannerBuffer = Buffer.isBuffer(fetched.attachment) ? fetched.attachment : null;
        bannerFileName = fetched.name ?? 'announcement-banner.png';
      } else {
        fallbackBannerUrl = targetBannerUrl;
      }
    } else {
      res.status(400).json({ error: 'URL banner harus berupa file upload atau tautan HTTPS publik.' });
      return;
    }
  }

  const sentNames: string[] = [];
  const failedChannels: string[] = [];

  for (const ch of targetChannels) {
    try {
      const files =
        bannerBuffer && bannerFileName
          ? [new AttachmentBuilder(bannerBuffer, { name: bannerFileName })]
          : undefined;
      const imageRef = bannerBuffer && bannerFileName
        ? `attachment://${bannerFileName}`
        : fallbackBannerUrl;

      const built = buildAnnouncementPayloads({
        title,
        message: messageText,
        footerText,
        asEmbed,
        embedColor: color,
        imageRef,
        bannerPosition,
        mentionMode,
        mentionRoleId: validatedRoleId,
        files,
      });

      if (!built.ok) {
        res.status(400).json({ error: built.error });
        return;
      }

      for (const payload of built.payloads) {
        await ch.send(payload as unknown as Record<string, unknown>);
      }
      sentNames.push(`#${ch.name ?? ch.id}`);
    } catch {
      failedChannels.push(`#${ch.name ?? ch.id}`);
    }
  }

  if (sentNames.length === 0) {
    const errMsg = `Gagal mengirim pengumuman ke ${failedChannels.join(', ')}. Pastikan bot punya izin Send Messages, Embed Links, dan Attach Files.`;
    pushLog('error', 'Pengumuman gagal dikirim', errMsg);
    res.status(500).json({ error: errMsg });
    return;
  }

  const summary =
    sentNames.length > 1
      ? `Pengumuman dikirim ke ${sentNames.length} channel (${targetGuild.name})`
      : `Pengumuman dikirim ke ${sentNames[0]} (${targetGuild.name})`;
  pushLog('system', summary, (title || messageText || 'Banner pengumuman').slice(0, 80));
  res.json({
    ok: true,
    sentCount: sentNames.length,
    targetNames: sentNames,
    failedChannels,
    guildName: targetGuild.name,
  });
});

app.get('/api/bot/announcements/templates', (req: Request, res: Response) => {
  const guildId = resolveStoreGuildId(req.query.guildId);
  if (!guildId) {
    res.json({ guildId: '', templates: [] });
    return;
  }
  const gData = ensureGuildData(store, guildId);
  const templates = [...(gData.announcementTemplates ?? [])].sort(
    (a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0)
  );
  res.json({ guildId, templates });
});

app.post('/api/bot/announcements/templates', (req: Request, res: Response) => {
  const body = req.body as {
    guildId?: unknown;
    id?: unknown;
    name?: unknown;
    categoryId?: unknown;
    channelId?: unknown;
    sendToCategory?: unknown;
    message?: unknown;
    footerText?: unknown;
    asEmbed?: unknown;
    embedColor?: unknown;
    bannerUrl?: unknown;
    bannerPosition?: unknown;
    mentionMode?: unknown;
    mentionRoleId?: unknown;
  };
  const guildId = resolveStoreGuildId(body.guildId);
  if (!guildId) {
    res.status(400).json({ error: 'Pilih server Discord terlebih dahulu.' });
    return;
  }
  const message = typeof body.message === 'string' ? body.message.trim().slice(0, 1800) : '';
  const bannerUrl = typeof body.bannerUrl === 'string' ? body.bannerUrl.trim() : '';
  if (!message && !bannerUrl) {
    res.status(400).json({ error: 'Isi pesan atau unggah banner terlebih dahulu sebelum menyimpan.' });
    return;
  }
  if (bannerUrl && !isLocalUploadedAssetPath(bannerUrl) && !isSafeHttpsUrl(bannerUrl)) {
    res.status(400).json({ error: 'URL banner harus berupa file upload atau tautan HTTPS publik.' });
    return;
  }
  const rawName = typeof body.name === 'string' ? body.name.trim() : '';
  const fallbackName = message
    ? message.split('\n')[0].replace(/[*_~`#]/g, '').trim().slice(0, 48)
    : 'Banner Pengumuman';
  const name = (rawName || fallbackName || 'Template Pengumuman').slice(0, 80);

  const gData = ensureGuildData(store, guildId);
  const existingList = [...(gData.announcementTemplates ?? [])];
  const requestedId = typeof body.id === 'string' ? body.id.trim() : '';
  const existingIndex = requestedId
    ? existingList.findIndex((item) => item.id === requestedId)
    : -1;

  if (existingIndex === -1 && existingList.length >= 30) {
    res.status(400).json({ error: 'Maksimal 30 pengumuman tersimpan per server. Hapus salah satu dulu.' });
    return;
  }

  const rawMentionMode = typeof body.mentionMode === 'string' ? body.mentionMode.trim() : 'none';
  const mentionMode: AnnouncementMentionMode =
    rawMentionMode === 'everyone' || rawMentionMode === 'here' || rawMentionMode === 'role'
      ? rawMentionMode
      : 'none';
  const categoryId = isSnowflakeOrEmpty(body.categoryId) ?? '';
  const channelId = isSnowflakeOrEmpty(body.channelId) ?? '';
  const mentionRoleId = isSnowflakeOrEmpty(body.mentionRoleId) ?? '';

  const template: AnnouncementTemplate = {
    id: existingIndex >= 0 ? existingList[existingIndex].id : crypto.randomUUID().slice(0, 12),
    name,
    categoryId: categoryId || undefined,
    channelId: channelId || undefined,
    sendToCategory: body.sendToCategory === true,
    message,
    footerText: typeof body.footerText === 'string' ? body.footerText.trim().slice(0, 120) : '',
    asEmbed: body.asEmbed !== false,
    embedColor:
      typeof body.embedColor === 'string' && isValidHex(body.embedColor)
        ? body.embedColor.toUpperCase()
        : '#4F46E5',
    bannerUrl: bannerUrl || undefined,
    bannerPosition: body.bannerPosition === 'bottom' ? 'bottom' : 'top',
    mentionMode,
    mentionRoleId: mentionMode === 'role' && mentionRoleId ? mentionRoleId : undefined,
    updatedAt: Date.now(),
  };

  if (existingIndex >= 0) {
    existingList[existingIndex] = template;
  } else {
    existingList.unshift(template);
  }
  gData.announcementTemplates = existingList;
  saveStore(store);
  triggerAutoPushIfEnabled();
  pushLog(
    'system',
    existingIndex >= 0 ? `Template pengumuman "${name}" diperbarui` : `Template pengumuman "${name}" disimpan`,
    guildId
  );

  const sorted = [...existingList].sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
  res.json({ ok: true, template, templates: sorted });
});

app.delete('/api/bot/announcements/templates/:id', (req: Request, res: Response) => {
  const guildId = resolveStoreGuildId(req.query.guildId);
  const id = String(req.params.id ?? '').trim();
  if (!guildId || !id) {
    res.status(400).json({ error: 'Guild ID dan ID template wajib diisi.' });
    return;
  }
  const gData = ensureGuildData(store, guildId);
  const before = gData.announcementTemplates ?? [];
  const target = before.find((item) => item.id === id);
  if (!target) {
    res.status(404).json({ error: 'Template pengumuman tidak ditemukan.' });
    return;
  }
  const after = before.filter((item) => item.id !== id);
  gData.announcementTemplates = after;
  saveStore(store);
  triggerAutoPushIfEnabled();
  pushLog('system', `Template pengumuman "${target.name}" dihapus`, guildId);
  res.json({ ok: true, templates: [...after].sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0)) });
});

app.get('/api/bot/store-suite', (req: Request, res: Response) => {
  const guildId = resolveStoreGuildId(req.query.guildId);
  if (!guildId) {
    res.status(400).json({ error: 'Guild ID tidak ditemukan.' });
    return;
  }
  const gData = ensureGuildData(store, guildId);
  const storeStatus = ensureStoreStatus(gData);
  const salesSummary = computeSalesSummary(gData.invoices);
  const vouches = (gData.vouches ?? []).slice(0, 100);
  const transcripts = (gData.transcripts ?? []).map(({ content: _raw, ...meta }) => ({
    ...meta,
    hasContent: Boolean(_raw),
  }));
  res.json({
    guildId,
    storeStatus,
    ticketSettings: {
      vouchChannelId: gData.ticket.vouchChannelId ?? '',
      transcriptChannelId: gData.ticket.transcriptChannelId ?? '',
      dmTranscript: false,
      purchaseWelcomeEnabled: gData.ticket.purchaseWelcomeEnabled !== false,
      purchaseWelcomeMessage: gData.ticket.purchaseWelcomeMessage ?? DEFAULT_PURCHASE_WELCOME_TEMPLATE,
    },
    salesSummary,
    vouches,
    transcripts,
  });
});

app.get('/api/bot/store-suite/transcript/:id', (req: Request, res: Response) => {
  const guildId = resolveStoreGuildId(req.query.guildId);
  const id = String(req.params.id ?? '').trim();
  if (!guildId || !id) {
    res.status(400).json({ error: 'Guild ID dan ID transkrip wajib diisi.' });
    return;
  }
  const gData = ensureGuildData(store, guildId);
  const item = (gData.transcripts ?? []).find((t) => t.id === id);
  if (!item) {
    res.status(404).json({ error: 'Transkrip tidak ditemukan.' });
    return;
  }
  const safeCode = item.ticketCode.replace(/[^a-zA-Z0-9_-]/g, '').toLowerCase() || 'ticket';
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="transkrip-${safeCode}.txt"`);
  res.send(item.content);
});

app.get('/api/bot/store-suite/export-csv', (req: Request, res: Response) => {
  const guildId = resolveStoreGuildId(req.query.guildId);
  if (!guildId) {
    res.status(400).json({ error: 'Guild ID tidak ditemukan.' });
    return;
  }
  const gData = ensureGuildData(store, guildId);
  const csv = buildSalesCsv(gData.invoices);
  const stamp = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="rekap-penjualan-${guildId}-${stamp}.csv"`);
  res.send(`\uFEFF${csv}`);
});

app.delete('/api/bot/store-suite/invoice/:id', (req: Request, res: Response) => {
  const guildId = resolveStoreGuildId(req.query.guildId);
  const id = String(req.params.id ?? '').trim();
  if (!guildId || !id) {
    res.status(400).json({ error: 'Guild ID dan ID transaksi wajib diisi.' });
    return;
  }
  const gData = ensureGuildData(store, guildId);
  const target = gData.invoices.find((i) => i.id === id);
  if (!target) {
    res.status(404).json({ error: 'Data transaksi tidak ditemukan.' });
    return;
  }
  gData.invoices = gData.invoices.filter((i) => i.id !== id);
  saveStore(store);
  triggerAutoPushIfEnabled();
  pushLog('system', `Transaksi #${target.ticketCode} dihapus dari dashboard`, `${target.product} · ${guildId}`);
  res.json({ ok: true, deletedId: id });
});

app.delete('/api/bot/store-suite/vouch/:id', (req: Request, res: Response) => {
  const guildId = resolveStoreGuildId(req.query.guildId);
  const id = String(req.params.id ?? '').trim();
  if (!guildId || !id) {
    res.status(400).json({ error: 'Guild ID dan ID testimoni wajib diisi.' });
    return;
  }
  const gData = ensureGuildData(store, guildId);
  const before = (gData.vouches ?? []).length;
  gData.vouches = (gData.vouches ?? []).filter((v) => v.id !== id);
  if (gData.vouches.length === before) {
    res.status(404).json({ error: 'Testimoni tidak ditemukan.' });
    return;
  }
  saveStore(store);
  triggerAutoPushIfEnabled();
  pushLog('system', `Testimoni ${id} dihapus dari dashboard`, guildId);
  res.json({ ok: true, deletedId: id });
});

app.delete('/api/bot/store-suite/transcript/:id', (req: Request, res: Response) => {
  const guildId = resolveStoreGuildId(req.query.guildId);
  const id = String(req.params.id ?? '').trim();
  if (!guildId || !id) {
    res.status(400).json({ error: 'Guild ID dan ID transkrip wajib diisi.' });
    return;
  }
  const gData = ensureGuildData(store, guildId);
  const before = (gData.transcripts ?? []).length;
  gData.transcripts = (gData.transcripts ?? []).filter((t) => t.id !== id);
  if (gData.transcripts.length === before) {
    res.status(404).json({ error: 'Arsip transkrip tidak ditemukan.' });
    return;
  }
  saveStore(store);
  triggerAutoPushIfEnabled();
  pushLog('system', `Transkrip ${id} dihapus dari dashboard`, guildId);
  res.json({ ok: true, deletedId: id });
});

app.post('/api/bot/store-suite/reset', (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const guildId = resolveStoreGuildId(body.guildId);
  if (!guildId) {
    res.status(400).json({ error: 'Guild ID tidak valid.' });
    return;
  }
  const scopes = (body.scopes ?? {}) as Record<string, unknown>;
  const resetInvoices = scopes.invoices === true;
  const resetVouches = scopes.vouches === true;
  const resetTranscripts = scopes.transcripts === true;
  const resetCustomers = scopes.customers === true;
  const resetActiveTickets = scopes.activeTickets === true;

  if (!resetInvoices && !resetVouches && !resetTranscripts && !resetCustomers && !resetActiveTickets) {
    res.status(400).json({ error: 'Pilih minimal satu jenis data yang ingin direset.' });
    return;
  }

  const gData = ensureGuildData(store, guildId);
  const cleared: Record<string, number> = {};

  if (resetInvoices) {
    cleared.invoices = gData.invoices.length;
    gData.invoices = [];
  }
  if (resetVouches) {
    cleared.vouches = (gData.vouches ?? []).length;
    gData.vouches = [];
  }
  if (resetTranscripts) {
    cleared.transcripts = (gData.transcripts ?? []).length;
    gData.transcripts = [];
  }
  if (resetCustomers) {
    cleared.customers = Object.keys(gData.customerProfiles ?? {}).length;
    gData.customerProfiles = {};
  }
  if (resetActiveTickets) {
    cleared.activeTickets = gData.activeTickets.length;
    gData.activeTickets = [];
  }

  saveStore(store);
  triggerAutoPushIfEnabled();
  const summaryParts = Object.entries(cleared).map(([k, v]) => `${k}: ${v}`);
  pushLog('system', 'Reset data testing dari dashboard', `${guildId} · ${summaryParts.join(', ')}`);
  res.json({ ok: true, cleared });
});

app.put('/api/bot/store-suite/settings', (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const guildId = resolveStoreGuildId(body.guildId);
  if (!guildId) {
    res.status(400).json({ error: 'Guild ID tidak valid.' });
    return;
  }
  const gData = ensureGuildData(store, guildId);
  const storeStatus = ensureStoreStatus(gData);

  if (body.vouchChannelId !== undefined) {
    const val = isSnowflakeOrEmpty(body.vouchChannelId);
    if (val === null) {
      res.status(400).json({ error: 'Channel testimoni tidak valid.' });
      return;
    }
    gData.ticket.vouchChannelId = val;
  }
  if (body.transcriptChannelId !== undefined) {
    const val = isSnowflakeOrEmpty(body.transcriptChannelId);
    if (val === null) {
      res.status(400).json({ error: 'Channel arsip transkrip tidak valid.' });
      return;
    }
    gData.ticket.transcriptChannelId = val;
  }
  gData.ticket.dmTranscript = false;
  if (typeof body.purchaseWelcomeEnabled === 'boolean') {
    gData.ticket.purchaseWelcomeEnabled = body.purchaseWelcomeEnabled;
  }
  if (typeof body.purchaseWelcomeMessage === 'string') {
    const trimmed = body.purchaseWelcomeMessage.trim();
    gData.ticket.purchaseWelcomeMessage = trimmed ? trimmed.slice(0, 1500) : DEFAULT_PURCHASE_WELCOME_TEMPLATE;
  }

  if (body.statusChannelId !== undefined) {
    const val = isSnowflakeOrEmpty(body.statusChannelId);
    if (val === null) {
      res.status(400).json({ error: 'Channel status toko tidak valid.' });
      return;
    }
    storeStatus.statusChannelId = val;
  }
  if (body.announceChannelId !== undefined) {
    const val = isSnowflakeOrEmpty(body.announceChannelId);
    if (val === null) {
      res.status(400).json({ error: 'Channel pengumuman status tidak valid.' });
      return;
    }
    storeStatus.announceChannelId = val;
  }
  if (typeof body.openChannelName === 'string') {
    storeStatus.openChannelName = body.openChannelName.trim().slice(0, 90) || DEFAULT_OPEN_CHANNEL_NAME;
  }
  if (typeof body.closedChannelName === 'string') {
    storeStatus.closedChannelName = body.closedChannelName.trim().slice(0, 90) || DEFAULT_CLOSED_CHANNEL_NAME;
  }
  if (typeof body.closedMessage === 'string') {
    storeStatus.closedMessage = body.closedMessage.trim().slice(0, 600) || DEFAULT_STORE_CLOSED_MESSAGE;
  }
  storeStatus.updatedAt = Date.now();

  saveStore(store);
  triggerAutoPushIfEnabled();
  pushLog('system', 'Pengaturan Toko, Vouch, Transkrip & Sambutan diperbarui', guildId);

  res.json({
    ok: true,
    storeStatus,
    ticketSettings: {
      vouchChannelId: gData.ticket.vouchChannelId ?? '',
      transcriptChannelId: gData.ticket.transcriptChannelId ?? '',
      dmTranscript: false,
      purchaseWelcomeEnabled: gData.ticket.purchaseWelcomeEnabled !== false,
      purchaseWelcomeMessage: gData.ticket.purchaseWelcomeMessage ?? DEFAULT_PURCHASE_WELCOME_TEMPLATE,
    },
  });
});

app.post('/api/bot/store-suite/status', async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const guildId = resolveStoreGuildId(body.guildId);
  if (!guildId) {
    res.status(400).json({ error: 'Guild ID tidak valid.' });
    return;
  }
  if (typeof body.isOpen !== 'boolean') {
    res.status(400).json({ error: 'Parameter isOpen harus boolean.' });
    return;
  }
  const gData = ensureGuildData(store, guildId);
  const storeStatus = ensureStoreStatus(gData);
  const nextOpen = body.isOpen;
  storeStatus.isOpen = nextOpen;
  if (typeof body.closedMessage === 'string' && body.closedMessage.trim()) {
    storeStatus.closedMessage = body.closedMessage.trim().slice(0, 600);
  }
  storeStatus.updatedAt = Date.now();
  storeStatus.updatedBy = 'Dashboard';
  saveStore(store);
  triggerAutoPushIfEnabled();

  let channelRenamed = false;
  let announced = false;
  const guild = client?.isReady() ? client.guilds.cache.get(guildId) : undefined;
  if (guild) {
    if (storeStatus.statusChannelId) {
      const targetName = nextOpen
        ? (storeStatus.openChannelName || DEFAULT_OPEN_CHANNEL_NAME)
        : (storeStatus.closedChannelName || DEFAULT_CLOSED_CHANNEL_NAME);
      try {
        const ch = await guild.channels.fetch(storeStatus.statusChannelId);
        if (ch && 'setName' in ch && typeof ch.setName === 'function') {
          await ch.setName(targetName, 'Status toko diubah dari Dashboard');
          channelRenamed = true;
        }
      } catch {
        channelRenamed = false;
      }
    }
    if (body.announce !== false && storeStatus.announceChannelId) {
      try {
        const annCh = await guild.channels.fetch(storeStatus.announceChannelId);
        if (annCh && annCh.isTextBased() && 'send' in annCh) {
          const emb = new EmbedBuilder()
            .setColor(nextOpen ? 0x16a34a : 0xef4444)
            .setTitle(nextOpen ? '🟢 TOKO RESMI BUKA' : '🔴 TOKO SEMENTARA TUTUP')
            .setDescription(
              nextOpen
                ? 'Halo semuanya! Toko sudah **BUKA** dan siap menerima pesanan. Silakan buat tiket pembelian ya!'
                : storeStatus.closedMessage || DEFAULT_STORE_CLOSED_MESSAGE
            )
            .setFooter({ text: `${guild.name} • Status Toko` })
            .setTimestamp();
          await annCh.send({ embeds: [emb], allowedMentions: { parse: [] } });
          announced = true;
        }
      } catch {
        announced = false;
      }
    }
  }

  pushLog(
    'system',
    `Status toko diubah menjadi ${nextOpen ? 'BUKA' : 'TUTUP'}`,
    `${guild?.name ?? guildId} · via Dashboard`
  );
  res.json({ ok: true, storeStatus, channelRenamed, announced });
});

app.get('/api/bot/promo', (req: Request, res: Response) => {
  const guildId = resolveStoreGuildId(req.query.guildId);
  if (!guildId) {
    res.status(400).json({ error: 'Guild ID tidak ditemukan.' });
    return;
  }
  const gData = ensureGuildData(store, guildId);
  const promoConfig = ensurePromoConfig(gData);
  const promoCodes = [...(gData.promoCodes ?? [])].sort((a, b) => b.createdAt - a.createdAt);
  const now = Date.now();
  const activePromoCount = promoCodes.filter(
    (p) =>
      p.active &&
      (p.expiresAt === null || p.expiresAt > now) &&
      (p.maxUses === 0 || p.usedCount < p.maxUses)
  ).length;

  const customers = Object.values(gData.customerProfiles ?? {})
    .sort((a, b) => b.totalSpent - a.totalSpent || b.points - a.points)
    .map((p) => ({
      ...p,
      tier: resolveCustomerTier(p.totalSpent, promoConfig),
    }));
  const repeatBuyers = customers.filter((c) => c.paidCount >= 2).length;
  const totalPoints = customers.reduce((sum, c) => sum + (c.points || 0), 0);

  res.json({
    guildId,
    promoConfig,
    promoCodes,
    customers: customers.slice(0, 100),
    stats: {
      activePromoCount,
      totalPromoCount: promoCodes.length,
      totalCustomers: customers.length,
      repeatBuyers,
      totalPoints,
    },
  });
});

app.post('/api/bot/promo/codes', (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const guildId = resolveStoreGuildId(body.guildId);
  if (!guildId) {
    res.status(400).json({ error: 'Guild ID tidak valid.' });
    return;
  }
  const gData = ensureGuildData(store, guildId);
  if (!gData.promoCodes) gData.promoCodes = [];
  if (gData.promoCodes.length >= MAX_PROMO_CODES_PER_GUILD) {
    res.status(400).json({ error: `Batas maksimal ${MAX_PROMO_CODES_PER_GUILD} kode promo per server tercapai.` });
    return;
  }

  const code = normalizePromoCode(String(body.code ?? ''));
  if (!isValidPromoCodeFormat(code)) {
    res.status(400).json({ error: 'Format kode promo tidak valid (3–24 karakter huruf, angka, _, atau -).' });
    return;
  }
  if (gData.promoCodes.some((p) => p.code === code)) {
    res.status(409).json({ error: `Kode promo ${code} sudah ada.` });
    return;
  }

  const discountType: PromoDiscountType = body.discountType === 'percent' ? 'percent' : 'fixed';
  const rawValue = Math.floor(Number(body.discountValue));
  if (!Number.isFinite(rawValue) || rawValue < 1) {
    res.status(400).json({ error: 'Nilai potongan harus berupa angka positif.' });
    return;
  }
  if (discountType === 'percent' && rawValue > 95) {
    res.status(400).json({ error: 'Diskon persen maksimal 95%.' });
    return;
  }

  const minOrder = Math.max(0, Math.floor(Number(body.minOrder) || 0));
  const maxUses = Math.max(0, Math.floor(Number(body.maxUses) || 0));
  const daysValidRaw = Number(body.daysValid);
  const expiresAt =
    Number.isFinite(daysValidRaw) && daysValidRaw >= 1
      ? Date.now() + Math.min(365, Math.floor(daysValidRaw)) * 86_400_000
      : null;
  const description = typeof body.description === 'string' ? body.description.trim().slice(0, 300) : '';

  const promo: PromoCode = {
    code,
    discountType,
    discountValue: rawValue,
    minOrder,
    maxUses,
    usedCount: 0,
    expiresAt,
    active: true,
    description: description || undefined,
    createdAt: Date.now(),
    createdBy: 'Dashboard',
  };
  gData.promoCodes.unshift(promo);
  saveStore(store);
  triggerAutoPushIfEnabled();
  pushLog('system', `Kode promo dibuat: ${promo.code}`, guildId);
  res.status(201).json({ ok: true, promo });
});

app.patch('/api/bot/promo/codes/:code', (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const guildId = resolveStoreGuildId(body.guildId ?? req.query.guildId);
  const code = normalizePromoCode(String(req.params.code ?? ''));
  if (!guildId || !code) {
    res.status(400).json({ error: 'Guild ID dan kode promo wajib diisi.' });
    return;
  }
  const gData = ensureGuildData(store, guildId);
  const promo = (gData.promoCodes ?? []).find((p) => p.code === code);
  if (!promo) {
    res.status(404).json({ error: `Kode promo ${code} tidak ditemukan.` });
    return;
  }
  if (typeof body.active === 'boolean') {
    promo.active = body.active;
  }
  if (body.description !== undefined && typeof body.description === 'string') {
    promo.description = body.description.trim().slice(0, 300) || undefined;
  }
  if (body.maxUses !== undefined) {
    promo.maxUses = Math.max(0, Math.floor(Number(body.maxUses) || 0));
  }
  saveStore(store);
  triggerAutoPushIfEnabled();
  const patchGuild = client?.isReady() ? client.guilds.cache.get(guildId) : undefined;
  if (patchGuild) {
    void syncPromoAnnouncementMessages({
      guild: patchGuild,
      gData,
      promo,
      botUserId: client?.user?.id,
    })
      .then((r) => {
        if (r.discovered) saveStore(store);
      })
      .catch(() => undefined);
  }
  res.json({ ok: true, promo });
});

app.delete('/api/bot/promo/codes/:code', (req: Request, res: Response) => {
  const guildId = resolveStoreGuildId(req.query.guildId);
  const code = normalizePromoCode(String(req.params.code ?? ''));
  if (!guildId || !code) {
    res.status(400).json({ error: 'Guild ID dan kode promo wajib diisi.' });
    return;
  }
  const gData = ensureGuildData(store, guildId);
  const before = (gData.promoCodes ?? []).length;
  gData.promoCodes = (gData.promoCodes ?? []).filter((p) => p.code !== code);
  if (gData.promoCodes.length === before) {
    res.status(404).json({ error: `Kode promo ${code} tidak ditemukan.` });
    return;
  }
  saveStore(store);
  triggerAutoPushIfEnabled();
  pushLog('system', `Kode promo dihapus: ${code}`, guildId);
  res.json({ ok: true });
});

app.post('/api/bot/promo/codes/:code/announce', async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const guildId = resolveStoreGuildId(body.guildId);
  const code = normalizePromoCode(String(req.params.code ?? ''));
  if (!guildId || !code) {
    res.status(400).json({ error: 'Guild ID dan kode promo wajib diisi.' });
    return;
  }
  const gData = ensureGuildData(store, guildId);
  const promoCfg = ensurePromoConfig(gData);
  const promo = (gData.promoCodes ?? []).find((p) => p.code === code);
  if (!promo) {
    res.status(404).json({ error: `Kode promo ${code} tidak ditemukan.` });
    return;
  }
  const overrideChannel = body.channelId !== undefined ? isSnowflakeOrEmpty(body.channelId) : '';
  if (overrideChannel === null) {
    res.status(400).json({ error: 'Channel pengumuman promo tidak valid.' });
    return;
  }
  const targetChannelId = overrideChannel || promoCfg.promoChannelId;
  if (!targetChannelId) {
    res.status(400).json({ error: 'Pilih channel pengumuman promo terlebih dahulu di Pengaturan Retensi.' });
    return;
  }
  if (!client?.isReady()) {
    res.status(503).json({ error: 'Bot Discord sedang tidak terhubung.' });
    return;
  }
  const guild = client.guilds.cache.get(guildId);
  if (!guild) {
    res.status(404).json({ error: 'Server Discord tidak ditemukan.' });
    return;
  }
  try {
    const ch = await guild.channels.fetch(targetChannelId);
    if (!ch || !ch.isTextBased() || !('send' in ch)) {
      res.status(400).json({ error: 'Channel tujuan bukan text channel yang valid.' });
      return;
    }
    const embed = buildPromoCardEmbed(promo, guild.name);
    const sent = await ch.send({ embeds: [embed], allowedMentions: { parse: [] } });
    if (sent?.id) {
      recordPromoAnnouncement(promo, targetChannelId, sent.id);
      saveStore(store);
      triggerAutoPushIfEnabled();
    }
    pushLog('system', `Kartu promo ${promo.code} dikirim ke #${'name' in ch ? ch.name : targetChannelId}`, guild.name);
    res.json({ ok: true, messageId: sent?.id ?? null });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Gagal mengirim pengumuman promo ke Discord.',
    });
  }
});

app.delete('/api/bot/promo/customer/:userId', (req: Request, res: Response) => {
  const guildId = resolveStoreGuildId(req.query.guildId);
  const userId = String(req.params.userId ?? '').trim();
  if (!guildId || !/^\d{5,25}$/.test(userId)) {
    res.status(400).json({ error: 'Guild ID dan User ID tidak valid.' });
    return;
  }
  const gData = ensureGuildData(store, guildId);
  if (!gData.customerProfiles || !gData.customerProfiles[userId]) {
    res.status(404).json({ error: 'Profil pelanggan tidak ditemukan.' });
    return;
  }
  delete gData.customerProfiles[userId];
  saveStore(store);
  triggerAutoPushIfEnabled();
  pushLog('system', `Profil pelanggan ${userId} dihapus dari dashboard`, guildId);
  res.json({ ok: true, deletedUserId: userId });
});

// ======================== LEVEL & XP LOG API ========================

app.get('/api/bot/leveling', (req: Request, res: Response) => {
  const guildId = resolveStoreGuildId(req.query.guildId);
  if (!guildId) {
    res.status(400).json({ error: 'Guild ID tidak valid.' });
    return;
  }
  const gData = ensureGuildData(store, guildId);
  const { config, profiles, logs } = ensureLevelingData(gData);
  const leaderboard = Object.values(profiles).sort((a, b) => b.xp - a.xp || b.points - a.points);
  res.json({
    guildId,
    config,
    leaderboard,
    logs: logs.slice(0, 120),
    stats: {
      totalMembers: leaderboard.length,
      totalXp: leaderboard.reduce((sum, p) => sum + p.xp, 0),
      totalPoints: leaderboard.reduce((sum, p) => sum + p.points, 0),
      highestLevel: leaderboard[0]?.level ?? 0,
      rolesLinked: config.rewards.filter((r) => Boolean(r.roleId)).length,
      totalRoles: config.rewards.length,
    },
  });
});

app.put('/api/bot/leveling/settings', (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const guildId = resolveStoreGuildId(body.guildId);
  if (!guildId) {
    res.status(400).json({ error: 'Guild ID tidak valid.' });
    return;
  }
  const gData = ensureGuildData(store, guildId);
  const { config } = ensureLevelingData(gData);

  if (typeof body.enabled === 'boolean') config.enabled = body.enabled;
  if (typeof body.announceInChannel === 'boolean') config.announceInChannel = body.announceInChannel;
  if (typeof body.voiceRequireUnmuted === 'boolean') config.voiceRequireUnmuted = body.voiceRequireUnmuted;
  if (typeof body.voiceRequireMultiple === 'boolean') config.voiceRequireMultiple = body.voiceRequireMultiple;

  if (body.logChannelId !== undefined) {
    const val = isSnowflakeOrEmpty(body.logChannelId);
    if (val === null) {
      res.status(400).json({ error: 'Channel ID Level Log tidak valid.' });
      return;
    }
    config.logChannelId = val;
  }
  if (body.chatXp !== undefined) config.chatXp = Math.max(0, Math.min(500, Math.floor(Number(body.chatXp) || 0)));
  if (body.imageXp !== undefined) config.imageXp = Math.max(0, Math.min(500, Math.floor(Number(body.imageXp) || 0)));
  if (body.reactionXp !== undefined) config.reactionXp = Math.max(0, Math.min(500, Math.floor(Number(body.reactionXp) || 0)));
  if (body.voiceXpPerMin !== undefined) config.voiceXpPerMin = Math.max(0, Math.min(200, Math.floor(Number(body.voiceXpPerMin) || 0)));
  if (body.pointsPerXp !== undefined) {
    const raw = Number(body.pointsPerXp);
    config.pointsPerXp = Number.isFinite(raw) ? Math.max(0, Math.min(10, raw)) : 1;
  }
  if (body.chatCooldownSec !== undefined) config.chatCooldownSec = Math.max(5, Math.min(600, Math.floor(Number(body.chatCooldownSec) || 45)));
  if (body.imageCooldownSec !== undefined) config.imageCooldownSec = Math.max(5, Math.min(600, Math.floor(Number(body.imageCooldownSec) || 45)));
  if (body.reactionCooldownSec !== undefined) config.reactionCooldownSec = Math.max(5, Math.min(600, Math.floor(Number(body.reactionCooldownSec) || 30)));
  if (body.minMessageLength !== undefined) config.minMessageLength = Math.max(1, Math.min(50, Math.floor(Number(body.minMessageLength) || 4)));
  if (body.maxBurstMessagesPer10s !== undefined) config.maxBurstMessagesPer10s = Math.max(2, Math.min(20, Math.floor(Number(body.maxBurstMessagesPer10s) || 5)));

  if (Array.isArray(body.excludedChannelIds)) {
    config.excludedChannelIds = body.excludedChannelIds
      .map((id) => String(id).trim())
      .filter((id) => /^\d{5,25}$/.test(id))
      .slice(0, 50);
  }
  if (Array.isArray(body.rewards)) {
    const cleaned = body.rewards
      .map((r) => {
        const rec = r as Record<string, unknown>;
        const level = Math.max(1, Math.min(250, Math.floor(Number(rec.level) || 1)));
        const roleName = String(rec.roleName ?? '').trim().slice(0, 64);
        const description = String(rec.description ?? '').trim().slice(0, 200);
        const color = /^#[0-9a-fA-F]{6}$/.test(String(rec.color ?? '')) ? String(rec.color) : '#38BDF8';
        const roleId = /^\d{5,25}$/.test(String(rec.roleId ?? '').trim()) ? String(rec.roleId).trim() : '';
        return { level, roleName, description, color, roleId, hoist: Boolean(rec.hoist) };
      })
      .filter((r) => r.roleName.length > 0)
      .sort((a, b) => a.level - b.level)
      .slice(0, 15);
    if (cleaned.length > 0) config.rewards = cleaned;
  }
  config.updatedAt = Date.now();
  saveStore(store);
  triggerAutoPushIfEnabled();
  pushLog('level', 'Pengaturan Level & XP diperbarui', guildId);
  res.json({ ok: true, config });
});

app.post('/api/bot/leveling/setup-roles', async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const guildId = resolveStoreGuildId(body.guildId);
  if (!guildId) {
    res.status(400).json({ error: 'Guild ID tidak valid.' });
    return;
  }
  if (!client || botState !== 'online') {
    res.status(503).json({ error: 'Bot belum online untuk membuat role di Discord.' });
    return;
  }
  const guild = client.guilds.cache.get(guildId) ?? (await client.guilds.fetch(guildId).catch(() => null));
  if (!guild) {
    res.status(404).json({ error: 'Server Discord tidak ditemukan.' });
    return;
  }
  const gData = ensureGuildData(store, guildId);
  const result = await ensureLevelRewardRoles(guild, gData);
  saveStore(store);
  triggerAutoPushIfEnabled();
  pushLog('level', `Role reward Level disinkronkan (${guild.name})`, `${result.created.length} dibuat · ${result.reused.length} ditautkan`);
  res.json({ ok: true, ...result, rewards: ensureLevelingData(gData).config.rewards });
});

app.post('/api/bot/leveling/panel', async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const guildId = resolveStoreGuildId(body.guildId);
  const channelId = String(body.channelId ?? '').trim();
  if (!guildId || !/^\d{5,25}$/.test(channelId)) {
    res.status(400).json({ error: 'Guild ID dan Channel ID harus valid.' });
    return;
  }
  if (!client || botState !== 'online') {
    res.status(503).json({ error: 'Bot belum online.' });
    return;
  }
  try {
    const guild = client.guilds.cache.get(guildId) ?? (await client.guilds.fetch(guildId));
    const ch = await guild.channels.fetch(channelId);
    if (!ch || !ch.isTextBased() || !('send' in ch)) {
      res.status(400).json({ error: 'Channel tidak mendukung pengiriman pesan teks.' });
      return;
    }
    const gData = ensureGuildData(store, guildId);
    const sent = await ch.send({ embeds: [buildLevelInfoEmbed(gData, guild.name)] });
    pushLog('level', `Panel info Level dikirim ke #${'name' in ch ? ch.name : channelId}`, guild.name);
    res.json({ ok: true, messageId: sent && 'id' in sent ? String(sent.id) : null });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal mengirim panel Level.' });
  }
});

app.post('/api/bot/leveling/shop', (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const guildId = resolveStoreGuildId(body.guildId);
  if (!guildId) {
    res.status(400).json({ error: 'Guild ID tidak valid.' });
    return;
  }
  const name = String(body.name ?? '').trim().slice(0, 80);
  const description = String(body.description ?? '').trim().slice(0, 200);
  const costPoints = Math.max(1, Math.floor(Number(body.costPoints) || 100));
  const type = body.type === 'role' ? 'role' : 'robux_discount';
  if (!name) {
    res.status(400).json({ error: 'Nama hadiah wajib diisi.' });
    return;
  }
  const gData = ensureGuildData(store, guildId);
  const { config } = ensureLevelingData(gData);
  const id = String(body.id ?? '').trim() || `rew-${crypto.randomUUID().slice(0, 8)}`;
  const item = {
    id,
    name,
    description: description || (type === 'robux_discount' ? 'Voucher diskon pribadi untuk pembelian Robux.' : 'Role eksklusif server.'),
    costPoints,
    type: type as 'robux_discount' | 'role',
    discountAmount: type === 'robux_discount' ? Math.max(100, Math.floor(Number(body.discountAmount) || 2000)) : undefined,
    minOrder: type === 'robux_discount' ? Math.max(0, Math.floor(Number(body.minOrder) || 0)) : undefined,
    roleId: type === 'role' && /^\d{5,25}$/.test(String(body.roleId ?? '')) ? String(body.roleId) : undefined,
    roleLevel: type === 'role' && Number(body.roleLevel) > 0 ? Math.floor(Number(body.roleLevel)) : undefined,
    enabled: body.enabled !== false,
  };
  const existingIdx = config.shopRewards.findIndex((s) => s.id === id);
  if (existingIdx >= 0) {
    config.shopRewards[existingIdx] = item;
  } else {
    config.shopRewards.push(item);
  }
  config.updatedAt = Date.now();
  saveStore(store);
  triggerAutoPushIfEnabled();
  res.json({ ok: true, shopRewards: config.shopRewards });
});

app.delete('/api/bot/leveling/shop/:id', (req: Request, res: Response) => {
  const guildId = resolveStoreGuildId(req.query.guildId);
  const id = String(req.params.id ?? '').trim();
  if (!guildId || !id) {
    res.status(400).json({ error: 'Guild ID dan ID hadiah wajib valid.' });
    return;
  }
  const gData = ensureGuildData(store, guildId);
  const { config } = ensureLevelingData(gData);
  const next = config.shopRewards.filter((s) => s.id !== id);
  if (next.length === config.shopRewards.length) {
    res.status(404).json({ error: 'Hadiah tidak ditemukan.' });
    return;
  }
  config.shopRewards = next;
  config.updatedAt = Date.now();
  saveStore(store);
  triggerAutoPushIfEnabled();
  res.json({ ok: true, shopRewards: config.shopRewards });
});

app.post('/api/bot/leveling/adjust', async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const guildId = resolveStoreGuildId(body.guildId);
  const userId = String(body.userId ?? '').trim();
  if (!guildId || !/^\d{5,25}$/.test(userId)) {
    res.status(400).json({ error: 'Guild ID dan User ID tidak valid.' });
    return;
  }
  const xpDelta = Math.floor(Number(body.xpDelta) || 0);
  const pointsDelta = body.pointsDelta !== undefined ? Math.floor(Number(body.pointsDelta) || 0) : xpDelta;
  const userTag = String(body.userTag ?? userId).trim().slice(0, 64);
  const reason = String(body.reason ?? 'Penyesuaian dari Dashboard').trim().slice(0, 160);
  const gData = ensureGuildData(store, guildId);
  const result = adjustMemberXpOrPoints({ gData, userId, userTag, xpDelta, pointsDelta, reason });
  saveStore(store);
  if (result.leveledUp && client && botState === 'online') {
    const guild = client.guilds.cache.get(guildId);
    const member = guild ? await guild.members.fetch(userId).catch(() => null) : null;
    if (member) {
      await assignEligibleLevelRoles(member, gData, result.newLevel);
      saveStore(store);
    }
  }
  triggerAutoPushIfEnabled();
  pushLog('level', `XP/Poin disesuaikan: ${userTag}`, `${xpDelta >= 0 ? '+' : ''}${xpDelta} XP · ${pointsDelta >= 0 ? '+' : ''}${pointsDelta} poin`);
  res.json({ ok: true, profile: result.profile });
});

app.delete('/api/bot/leveling/member/:userId', (req: Request, res: Response) => {
  const guildId = resolveStoreGuildId(req.query.guildId);
  const userId = String(req.params.userId ?? '').trim();
  if (!guildId || !/^\d{5,25}$/.test(userId)) {
    res.status(400).json({ error: 'Guild ID dan User ID tidak valid.' });
    return;
  }
  const gData = ensureGuildData(store, guildId);
  if (!gData.levelProfiles || !gData.levelProfiles[userId]) {
    res.status(404).json({ error: 'Profil level member tidak ditemukan.' });
    return;
  }
  delete gData.levelProfiles[userId];
  saveStore(store);
  triggerAutoPushIfEnabled();
  pushLog('level', `Profil level member ${userId} di-reset`, guildId);
  res.json({ ok: true, deletedUserId: userId });
});

app.post('/api/bot/leveling/reset', (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const guildId = resolveStoreGuildId(body.guildId);
  if (!guildId) {
    res.status(400).json({ error: 'Guild ID tidak valid.' });
    return;
  }
  const gData = ensureGuildData(store, guildId);
  gData.levelProfiles = {};
  gData.levelLogs = [];
  saveStore(store);
  triggerAutoPushIfEnabled();
  pushLog('level', 'Seluruh data Level & XP server di-reset', guildId);
  res.json({ ok: true });
});

function sanitizeHttpUrl(raw: unknown): string {
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (!s) return '';
  try {
    const u = new URL(s);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    return u.toString().slice(0, 600);
  } catch {
    return '';
  }
}

app.get('/api/bot/giveaways', (req: Request, res: Response) => {
  const guildId = resolveStoreGuildId(req.query.guildId);
  if (!guildId) {
    res.status(400).json({ error: 'Guild ID tidak valid.' });
    return;
  }
  const gData = ensureGuildData(store, guildId);
  const list = ensureGiveaways(gData)
    .slice()
    .sort((a, b) => b.createdAt - a.createdAt);
  const activeCount = list.filter((g) => g.status === 'active').length;
  const endedCount = list.filter((g) => g.status === 'ended').length;
  const totalParticipants = list.reduce((sum, g) => sum + g.entries.length, 0);
  const totalTickets = list.reduce((sum, g) => sum + getTotalTickets(g), 0);
  res.json({
    guildId,
    giveaways: list,
    stats: {
      activeCount,
      endedCount,
      totalCount: list.length,
      totalParticipants,
      totalTickets,
    },
  });
});

app.post('/api/bot/giveaways', async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const guildId = resolveStoreGuildId(body.guildId);
  if (!guildId) {
    res.status(400).json({ error: 'Guild ID tidak valid.' });
    return;
  }
  const channelId = typeof body.channelId === 'string' ? body.channelId.trim() : '';
  const title = typeof body.title === 'string' ? body.title.trim() : '';
  if (!channelId || !/^\d{15,25}$/.test(channelId)) {
    res.status(400).json({ error: 'Pilih channel tujuan Discord yang valid.' });
    return;
  }
  if (!title) {
    res.status(400).json({ error: 'Judul / hadiah giveaway wajib diisi.' });
    return;
  }
  const rawMode = typeof body.prizeMode === 'string' ? body.prizeMode : 'custom';
  const prizeMode =
    rawMode === 'robux_voucher' || rawMode === 'role' ? rawMode : 'custom';
  const prizeRoleId = typeof body.prizeRoleId === 'string' ? body.prizeRoleId.trim() : '';
  if (prizeMode === 'role' && !/^\d{15,25}$/.test(prizeRoleId)) {
    res.status(400).json({ error: 'Untuk mode Auto Role, pilih Role Hadiah yang valid.' });
    return;
  }
  const rawDuration = Number(body.durationMinutes);
  const durationMinutes = Number.isFinite(rawDuration) ? Math.max(1, Math.min(60 * 24 * 30, Math.round(rawDuration))) : 60;
  const rawWinners = Number(body.winnerCount);
  const winnerCount = Number.isFinite(rawWinners) ? Math.max(1, Math.min(20, Math.floor(rawWinners))) : 1;

  const bonusRolesInput = Array.isArray(body.bonusRoles) ? body.bonusRoles : [];
  const bonusRoles = bonusRolesInput
    .map((item) => {
      if (!item || typeof item !== 'object') return null;
      const obj = item as Record<string, unknown>;
      const roleId = typeof obj.roleId === 'string' ? obj.roleId.trim() : '';
      const roleName = typeof obj.roleName === 'string' ? obj.roleName.trim().slice(0, 60) : '';
      const bonusTickets = Math.max(1, Math.min(20, Math.floor(Number(obj.bonusTickets) || 1)));
      if (!/^\d{15,25}$/.test(roleId) || !roleName) return null;
      return { roleId, roleName, bonusTickets };
    })
    .filter((v): v is { roleId: string; roleName: string; bonusTickets: number } => Boolean(v))
    .slice(0, 10);

  const gData = ensureGuildData(store, guildId);
  const list = ensureGiveaways(gData);
  const hostId = client?.user?.id ?? 'dashboard';
  const hostTag = client?.user?.tag ?? 'Dashboard Admin';

  const gw = createGiveawayRecord({
    guildId,
    channelId,
    title,
    description: typeof body.description === 'string' ? body.description : '',
    bannerUrl: sanitizeHttpUrl(body.bannerUrl),
    durationMinutes,
    winnerCount,
    prizeMode,
    voucherDiscount: body.voucherDiscount !== undefined ? Number(body.voucherDiscount) : undefined,
    voucherMinOrder: body.voucherMinOrder !== undefined ? Number(body.voucherMinOrder) : undefined,
    prizeRoleId: prizeMode === 'role' ? prizeRoleId : undefined,
    requiredRoleId: typeof body.requiredRoleId === 'string' ? body.requiredRoleId.trim() : undefined,
    minLevel: Number(body.minLevel) || 0,
    minInvites: Number(body.minInvites) || 0,
    minPaidOrders: Number(body.minPaidOrders) || 0,
    buyerBonusTickets: body.buyerBonusTickets !== undefined ? Number(body.buyerBonusTickets) : 2,
    invitesPerBonusTicket: body.invitesPerBonusTicket !== undefined ? Number(body.invitesPerBonusTicket) : 3,
    levelRoleMultiplierEnabled: body.levelRoleMultiplierEnabled !== false,
    bonusRoles,
    claimMinutes: body.claimMinutes !== undefined ? Number(body.claimMinutes) : 30,
    hostId,
    hostTag,
  });

  if (!client || botState !== 'online') {
    res.status(503).json({ error: 'Bot Discord belum online, tidak bisa mengirim kartu giveaway.' });
    return;
  }
  const guild = client.guilds.cache.get(guildId) ?? (await client.guilds.fetch(guildId).catch(() => null));
  if (!guild) {
    res.status(404).json({ error: 'Server Discord tidak ditemukan.' });
    return;
  }
  const ch = guild.channels.cache.get(channelId) ?? (await guild.channels.fetch(channelId).catch(() => null));
  if (!ch || !ch.isTextBased() || !('send' in ch)) {
    res.status(400).json({ error: 'Channel tujuan tidak mendukung pesan teks.' });
    return;
  }

  try {
    const sent = await ch.send({
      embeds: [buildGiveawayEmbed(gw, guild.name)],
      components: [buildGiveawayButtons(gw)],
      allowedMentions: { parse: [] },
    });
    gw.messageId = sent.id;
  } catch (err) {
    res.status(500).json({
      error: `Gagal mengirim kartu giveaway ke Discord: ${err instanceof Error ? err.message : 'izin kurang'}`,
    });
    return;
  }

  list.unshift(gw);
  if (list.length > MAX_GIVEAWAYS_PER_GUILD) {
    gData.giveaways = list.slice(0, MAX_GIVEAWAYS_PER_GUILD);
  }
  saveStore(store);
  triggerAutoPushIfEnabled();
  pushLog('giveaway', `Giveaway dibuat: ${gw.title} (#${gw.id})`, `${winnerCount} pemenang · ${durationMinutes} menit`);
  res.json({ ok: true, giveaway: gw });
});

app.post('/api/bot/giveaways/:id/end', async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const guildId = resolveStoreGuildId(body.guildId ?? req.query.guildId);
  if (!guildId) {
    res.status(400).json({ error: 'Guild ID tidak valid.' });
    return;
  }
  const id = String(req.params.id ?? '').trim();
  const gData = ensureGuildData(store, guildId);
  const gw = ensureGiveaways(gData).find((item) => item.id === id);
  if (!gw) {
    res.status(404).json({ error: 'Giveaway tidak ditemukan.' });
    return;
  }
  if (gw.status !== 'active') {
    res.status(400).json({ error: 'Giveaway ini sudah berakhir atau dibatalkan.' });
    return;
  }
  const guild = client?.guilds.cache.get(guildId) ?? (await client?.guilds.fetch(guildId).catch(() => null)) ?? null;
  const result = await finalizeGiveaway({ gw, gData, guild, reroll: false });
  saveStore(store);
  triggerAutoPushIfEnabled();
  pushLog('giveaway', `Giveaway diundi manual: ${gw.title} (#${gw.id})`, `${result.winners.length} pemenang · ${result.fairSeedHash}`);
  res.json({ ok: true, giveaway: gw, ...result });
});

app.post('/api/bot/giveaways/:id/reroll', async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const guildId = resolveStoreGuildId(body.guildId ?? req.query.guildId);
  if (!guildId) {
    res.status(400).json({ error: 'Guild ID tidak valid.' });
    return;
  }
  const id = String(req.params.id ?? '').trim();
  const gData = ensureGuildData(store, guildId);
  const gw = ensureGiveaways(gData).find((item) => item.id === id);
  if (!gw) {
    res.status(404).json({ error: 'Giveaway tidak ditemukan.' });
    return;
  }
  if (gw.status !== 'ended') {
    res.status(400).json({ error: 'Hanya giveaway yang sudah selesai yang bisa di-reroll.' });
    return;
  }
  const guild = client?.guilds.cache.get(guildId) ?? (await client?.guilds.fetch(guildId).catch(() => null)) ?? null;
  const result = await finalizeGiveaway({ gw, gData, guild, reroll: true });
  saveStore(store);
  triggerAutoPushIfEnabled();
  pushLog('giveaway', `Giveaway di-reroll: ${gw.title} (#${gw.id})`, `${result.winners.length} pemenang baru · ${result.fairSeedHash}`);
  res.json({ ok: true, giveaway: gw, ...result });
});

app.post('/api/bot/giveaways/:id/cancel', async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const guildId = resolveStoreGuildId(body.guildId ?? req.query.guildId);
  if (!guildId) {
    res.status(400).json({ error: 'Guild ID tidak valid.' });
    return;
  }
  const id = String(req.params.id ?? '').trim();
  const gData = ensureGuildData(store, guildId);
  const gw = ensureGiveaways(gData).find((item) => item.id === id);
  if (!gw) {
    res.status(404).json({ error: 'Giveaway tidak ditemukan.' });
    return;
  }
  gw.status = 'cancelled';
  gw.endedAt = Date.now();
  const guild = client?.guilds.cache.get(guildId) ?? (await client?.guilds.fetch(guildId).catch(() => null)) ?? null;
  if (guild && gw.messageId) {
    try {
      const ch = guild.channels.cache.get(gw.channelId) ?? (await guild.channels.fetch(gw.channelId).catch(() => null));
      if (ch && ch.isTextBased() && 'messages' in ch) {
        const msg = await ch.messages.fetch(gw.messageId).catch(() => null);
        if (msg && 'edit' in msg) {
          await msg.edit({
            embeds: [buildGiveawayEmbed(gw, guild.name)],
            components: [buildGiveawayButtons(gw)],
          }).catch(() => undefined);
        }
      }
    } catch {
      // Ignore edit failures
    }
  }
  saveStore(store);
  triggerAutoPushIfEnabled();
  pushLog('giveaway', `Giveaway dibatalkan: ${gw.title} (#${gw.id})`, guildId);
  res.json({ ok: true, giveaway: gw });
});

app.delete('/api/bot/giveaways/:id', (req: Request, res: Response) => {
  const guildId = resolveStoreGuildId(req.query.guildId ?? (req.body as Record<string, unknown> | undefined)?.guildId);
  if (!guildId) {
    res.status(400).json({ error: 'Guild ID tidak valid.' });
    return;
  }
  const id = String(req.params.id ?? '').trim();
  const gData = ensureGuildData(store, guildId);
  const list = ensureGiveaways(gData);
  const idx = list.findIndex((item) => item.id === id);
  if (idx === -1) {
    res.status(404).json({ error: 'Giveaway tidak ditemukan.' });
    return;
  }
  const [removed] = list.splice(idx, 1);
  saveStore(store);
  triggerAutoPushIfEnabled();
  pushLog('giveaway', `Giveaway dihapus dari daftar: ${removed.title} (#${removed.id})`, guildId);
  res.json({ ok: true, deletedId: id });
});

// ========================
// Inviter Tracker Editor
// ========================
app.get('/api/bot/inviter', (req: Request, res: Response) => {
  const guildId = resolveStoreGuildId(req.query.guildId);
  if (!guildId) {
    res.status(400).json({ error: 'Guild ID tidak valid.' });
    return;
  }
  const gData = ensureGuildData(store, guildId);
  const topInviters = Object.entries(gData.inviteCounts ?? {})
    .map(([userId, invites]) => ({ userId, invites }))
    .filter((x) => x.invites > 0)
    .sort((a, b) => b.invites - a.invites)
    .slice(0, 15);
  res.json({
    guildId,
    inviterChannelId: gData.inviterChannelId ?? '',
    inviterTemplate: gData.inviterTemplate || DEFAULT_INVITER_TEMPLATE,
    defaultTemplate: DEFAULT_INVITER_TEMPLATE,
    topInviters,
  });
});

app.put('/api/bot/inviter', (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const guildId = resolveStoreGuildId(body.guildId);
  if (!guildId) {
    res.status(400).json({ error: 'Guild ID tidak valid.' });
    return;
  }
  const gData = ensureGuildData(store, guildId);
  if (typeof body.inviterChannelId === 'string') {
    const ch = body.inviterChannelId.trim();
    if (ch && !/^\d{15,25}$/.test(ch)) {
      res.status(400).json({ error: 'Channel ID Inviter tidak valid.' });
      return;
    }
    gData.inviterChannelId = ch;
  }
  if (typeof body.inviterTemplate === 'string') {
    const tpl = body.inviterTemplate.trim();
    gData.inviterTemplate = (tpl || DEFAULT_INVITER_TEMPLATE).slice(0, 1500);
  }
  saveStore(store);
  triggerAutoPushIfEnabled();
  pushLog('welcome', 'Template Inviter Tracker diperbarui', guildId);
  res.json({
    ok: true,
    inviterChannelId: gData.inviterChannelId,
    inviterTemplate: gData.inviterTemplate,
  });
});

app.post('/api/bot/inviter/test', async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const guildId = resolveStoreGuildId(body.guildId);
  if (!guildId) {
    res.status(400).json({ error: 'Guild ID tidak valid.' });
    return;
  }
  const gData = ensureGuildData(store, guildId);
  const targetChannelId =
    typeof body.channelId === 'string' && /^\d{15,25}$/.test(body.channelId.trim())
      ? body.channelId.trim()
      : gData.inviterChannelId;
  if (!targetChannelId) {
    res.status(400).json({ error: 'Pilih channel Inviter Log terlebih dahulu.' });
    return;
  }
  if (!client || botState !== 'online') {
    res.status(503).json({ error: 'Bot belum online.' });
    return;
  }
  const guild = client.guilds.cache.get(guildId) ?? (await client.guilds.fetch(guildId).catch(() => null));
  if (!guild) {
    res.status(404).json({ error: 'Server tidak ditemukan.' });
    return;
  }
  const ch = guild.channels.cache.get(targetChannelId) ?? (await guild.channels.fetch(targetChannelId).catch(() => null));
  if (!ch || !ch.isTextBased() || !('send' in ch)) {
    res.status(400).json({ error: 'Channel tidak mendukung pesan teks.' });
    return;
  }
  const tpl =
    typeof body.inviterTemplate === 'string' && body.inviterTemplate.trim()
      ? body.inviterTemplate.trim()
      : gData.inviterTemplate || DEFAULT_INVITER_TEMPLATE;
  const botId = client.user?.id ?? '0';
  const rendered = renderInviterText(tpl, { id: botId, guild: { name: guild.name } }, botId, 3);
  await ch.send({
    content: rendered,
    allowedMentions: { parse: [] },
  });
  res.json({ ok: true, preview: rendered });
});

// ========================
// Security: Blacklist & Anti-Alt
// ========================
app.get('/api/bot/security', (req: Request, res: Response) => {
  const guildId = resolveStoreGuildId(req.query.guildId);
  if (!guildId) {
    res.status(400).json({ error: 'Guild ID tidak valid.' });
    return;
  }
  const gData = ensureGuildData(store, guildId);
  res.json({ guildId, config: ensureSecurityConfig(gData) });
});

app.put('/api/bot/security', (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const guildId = resolveStoreGuildId(body.guildId);
  if (!guildId) {
    res.status(400).json({ error: 'Guild ID tidak valid.' });
    return;
  }
  const gData = ensureGuildData(store, guildId);
  const cfg = ensureSecurityConfig(gData);
  if (typeof body.blacklistEnabled === 'boolean') cfg.blacklistEnabled = body.blacklistEnabled;
  if (body.minAccountAgeDays !== undefined) {
    cfg.minAccountAgeDays = Math.max(0, Math.min(3650, Math.floor(Number(body.minAccountAgeDays) || 0)));
  }
  if (typeof body.blockTicketCreate === 'boolean') cfg.blockTicketCreate = body.blockTicketCreate;
  if (typeof body.blockPromoClaim === 'boolean') cfg.blockPromoClaim = body.blockPromoClaim;
  if (typeof body.blockGiveawayJoin === 'boolean') cfg.blockGiveawayJoin = body.blockGiveawayJoin;
  saveStore(store);
  triggerAutoPushIfEnabled();
  pushLog('security', 'Pengaturan Anti-Alt & Blacklist diperbarui', `Min umur akun: ${cfg.minAccountAgeDays} hari`);
  res.json({ ok: true, config: cfg });
});

app.post('/api/bot/security/blacklist', (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const guildId = resolveStoreGuildId(body.guildId);
  const userId = typeof body.userId === 'string' ? body.userId.trim() : '';
  const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 240) : '';
  if (!guildId) {
    res.status(400).json({ error: 'Guild ID tidak valid.' });
    return;
  }
  if (!/^\d{15,25}$/.test(userId)) {
    res.status(400).json({ error: 'Discord User ID harus 15–25 digit angka.' });
    return;
  }
  const gData = ensureGuildData(store, guildId);
  const cfg = ensureSecurityConfig(gData);
  const existing = cfg.blacklistedUsers.find((b) => b.userId === userId);
  if (existing) {
    existing.reason = reason;
    existing.addedAt = Date.now();
  } else {
    cfg.blacklistedUsers.unshift({
      userId,
      reason,
      addedBy: 'Dashboard Admin',
      addedAt: Date.now(),
    });
  }
  saveStore(store);
  triggerAutoPushIfEnabled();
  pushLog('security', `User masuk blacklist: ${userId}`, reason || 'Tanpa alasan');
  res.json({ ok: true, config: cfg });
});

app.delete('/api/bot/security/blacklist/:userId', (req: Request, res: Response) => {
  const guildId = resolveStoreGuildId(req.query.guildId);
  const userId = String(req.params.userId ?? '').trim();
  if (!guildId) {
    res.status(400).json({ error: 'Guild ID tidak valid.' });
    return;
  }
  const gData = ensureGuildData(store, guildId);
  const cfg = ensureSecurityConfig(gData);
  cfg.blacklistedUsers = cfg.blacklistedUsers.filter((b) => b.userId !== userId);
  saveStore(store);
  triggerAutoPushIfEnabled();
  pushLog('security', `User dihapus dari blacklist: ${userId}`, guildId);
  res.json({ ok: true, config: cfg });
});

// ========================
// Ticket Auto-Reminders
// ========================
app.get('/api/bot/reminders', (req: Request, res: Response) => {
  const guildId = resolveStoreGuildId(req.query.guildId);
  if (!guildId) {
    res.status(400).json({ error: 'Guild ID tidak valid.' });
    return;
  }
  const gData = ensureGuildData(store, guildId);
  res.json({ guildId, config: ensureReminderConfig(gData) });
});

app.put('/api/bot/reminders', (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const guildId = resolveStoreGuildId(body.guildId);
  if (!guildId) {
    res.status(400).json({ error: 'Guild ID tidak valid.' });
    return;
  }
  const gData = ensureGuildData(store, guildId);
  const cfg = ensureReminderConfig(gData);
  if (typeof body.enabled === 'boolean') cfg.enabled = body.enabled;
  if (body.remindAfterMinutes !== undefined) {
    cfg.remindAfterMinutes = Math.max(5, Math.min(10080, Math.floor(Number(body.remindAfterMinutes) || 30)));
  }
  if (body.unpaidRemindAfterMinutes !== undefined) {
    cfg.unpaidRemindAfterMinutes = Math.max(5, Math.min(10080, Math.floor(Number(body.unpaidRemindAfterMinutes) || 20)));
  }
  if (body.autoCloseAfterMinutes !== undefined) {
    cfg.autoCloseAfterMinutes = Math.max(0, Math.min(20160, Math.floor(Number(body.autoCloseAfterMinutes) || 0)));
  }
  if (typeof body.remindMessage === 'string' && body.remindMessage.trim()) {
    cfg.remindMessage = body.remindMessage.trim().slice(0, 600);
  }
  saveStore(store);
  triggerAutoPushIfEnabled();
  pushLog('reminder', 'Pengaturan Auto-Reminder tiket diperbarui', cfg.enabled ? `Aktif (${cfg.remindAfterMinutes} mnt)` : 'Nonaktif');
  res.json({ ok: true, config: cfg });
});

// ========================
// Warranty & Claim Panel
// ========================
app.get('/api/bot/warranty', (req: Request, res: Response) => {
  const guildId = resolveStoreGuildId(req.query.guildId);
  if (!guildId) {
    res.status(400).json({ error: 'Guild ID tidak valid.' });
    return;
  }
  const gData = ensureGuildData(store, guildId);
  res.json({ guildId, config: ensureWarrantyConfig(gData) });
});

app.put('/api/bot/warranty', (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const guildId = resolveStoreGuildId(body.guildId);
  if (!guildId) {
    res.status(400).json({ error: 'Guild ID tidak valid.' });
    return;
  }
  const gData = ensureGuildData(store, guildId);
  const cfg = ensureWarrantyConfig(gData);
  if (typeof body.enabled === 'boolean') cfg.enabled = body.enabled;
  if (typeof body.channelId === 'string') cfg.channelId = body.channelId.trim();
  if (typeof body.categoryId === 'string') cfg.categoryId = body.categoryId.trim();
  if (typeof body.panelTitle === 'string' && body.panelTitle.trim()) cfg.panelTitle = body.panelTitle.trim().slice(0, 120);
  if (typeof body.panelDescription === 'string' && body.panelDescription.trim()) cfg.panelDescription = body.panelDescription.trim().slice(0, 1200);
  if (body.defaultClaimMinutes !== undefined) {
    cfg.defaultClaimMinutes = Math.max(5, Math.min(2880, Math.floor(Number(body.defaultClaimMinutes) || 30)));
  }
  saveStore(store);
  triggerAutoPushIfEnabled();
  res.json({ ok: true, config: cfg });
});

app.post('/api/bot/warranty/panel', async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const guildId = resolveStoreGuildId(body.guildId);
  if (!guildId) {
    res.status(400).json({ error: 'Guild ID tidak valid.' });
    return;
  }
  const gData = ensureGuildData(store, guildId);
  const cfg = ensureWarrantyConfig(gData);
  const channelId =
    typeof body.channelId === 'string' && /^\d{15,25}$/.test(body.channelId.trim())
      ? body.channelId.trim()
      : cfg.channelId;
  if (!channelId) {
    res.status(400).json({ error: 'Pilih channel tujuan panel garansi & klaim.' });
    return;
  }
  if (!client || botState !== 'online') {
    res.status(503).json({ error: 'Bot belum online.' });
    return;
  }
  const guild = client.guilds.cache.get(guildId) ?? (await client.guilds.fetch(guildId).catch(() => null));
  if (!guild) {
    res.status(404).json({ error: 'Server tidak ditemukan.' });
    return;
  }
  const ch = guild.channels.cache.get(channelId) ?? (await guild.channels.fetch(channelId).catch(() => null));
  if (!ch || !ch.isTextBased() || !('send' in ch)) {
    res.status(400).json({ error: 'Channel tidak mendukung pesan teks.' });
    return;
  }
  cfg.channelId = channelId;
  const sent = await ch.send(buildWarrantyPanelPayload(cfg, guild.name));
  cfg.panelMessageId = sent.id;
  saveStore(store);
  triggerAutoPushIfEnabled();
  pushLog('warranty', 'Panel Klaim Hadiah & Garansi dikirim ke Discord', `#${channelId}`);
  res.json({ ok: true, messageId: sent.id, config: cfg });
});

// ========================
// Flash Sale Scheduler
// ========================
app.get('/api/bot/flash-sales', (req: Request, res: Response) => {
  const guildId = resolveStoreGuildId(req.query.guildId);
  if (!guildId) {
    res.status(400).json({ error: 'Guild ID tidak valid.' });
    return;
  }
  const gData = ensureGuildData(store, guildId);
  res.json({
    guildId,
    products: gData.products.map((p) => ({ code: p.code, name: p.name, price: p.price })),
    flashSales: ensureFlashSales(gData).slice().sort((a, b) => b.createdAt - a.createdAt),
  });
});

app.post('/api/bot/flash-sales', async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const guildId = resolveStoreGuildId(body.guildId);
  if (!guildId) {
    res.status(400).json({ error: 'Guild ID tidak valid.' });
    return;
  }
  const gData = ensureGuildData(store, guildId);
  const now = Date.now();
  const startsAt = body.startsAt ? Number(new Date(String(body.startsAt)).getTime()) : now;
  const durationMinutes = Math.max(1, Math.min(60 * 24 * 14, Math.round(Number(body.durationMinutes) || 60)));
  const endsAt = body.endsAt
    ? Number(new Date(String(body.endsAt)).getTime())
    : Math.max(startsAt, now) + durationMinutes * 60_000;

  const created = createFlashSaleRecord({
    gData,
    productCode: typeof body.productCode === 'string' ? body.productCode : '',
    salePrice: Number(body.salePrice),
    channelId: typeof body.channelId === 'string' ? body.channelId : '',
    announce: body.announce !== false,
    startsAt: Number.isFinite(startsAt) ? startsAt : now,
    endsAt,
    now,
  });
  if (!created.ok) {
    res.status(400).json({ error: created.error });
    return;
  }
  // If scheduled for right now, kick off immediately!
  await runFlashSalesTick({
    client,
    store,
    onLog: (cat, title, detail) => pushLog(cat, title, detail),
    now,
  });
  saveStore(store);
  triggerAutoPushIfEnabled();
  res.json({ ok: true, flashSale: created.item });
});

app.post('/api/bot/flash-sales/:id/end', async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const guildId = resolveStoreGuildId(body.guildId ?? req.query.guildId);
  if (!guildId) {
    res.status(400).json({ error: 'Guild ID tidak valid.' });
    return;
  }
  const id = String(req.params.id ?? '').trim();
  const gData = ensureGuildData(store, guildId);
  const item = ensureFlashSales(gData).find((f) => f.id === id);
  if (!item) {
    res.status(404).json({ error: 'Flash sale tidak ditemukan.' });
    return;
  }
  if (item.status === 'active') {
    const prod = gData.products.find((p) => p.code.toUpperCase() === item.productCode.toUpperCase());
    if (prod) {
      prod.price = item.originalPrice;
      prod.updatedAt = Date.now();
    }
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
  item.status = 'ended';
  item.endedAt = Date.now();
  saveStore(store);
  triggerAutoPushIfEnabled();
  pushLog('flashsale', `Flash sale dihentikan manual: ${item.productName}`, guildId);
  res.json({ ok: true, flashSale: item });
});

app.delete('/api/bot/flash-sales/:id', (req: Request, res: Response) => {
  const guildId = resolveStoreGuildId(req.query.guildId);
  if (!guildId) {
    res.status(400).json({ error: 'Guild ID tidak valid.' });
    return;
  }
  const id = String(req.params.id ?? '').trim();
  const gData = ensureGuildData(store, guildId);
  const list = ensureFlashSales(gData);
  const target = list.find((f) => f.id === id);
  if (!target) {
    res.status(404).json({ error: 'Flash sale tidak ditemukan.' });
    return;
  }
  if (target.status === 'active') {
    const prod = gData.products.find((p) => p.code.toUpperCase() === target.productCode.toUpperCase());
    if (prod) {
      prod.price = target.originalPrice;
      prod.updatedAt = Date.now();
    }
  }
  gData.flashSales = list.filter((f) => f.id !== id);
  saveStore(store);
  triggerAutoPushIfEnabled();
  res.json({ ok: true, deletedId: id });
});

// ========================
// Analytics (Peak Hours & Conversion)
// ========================
app.get('/api/bot/analytics', (req: Request, res: Response) => {
  const guildId = resolveStoreGuildId(req.query.guildId);
  if (!guildId) {
    res.status(400).json({ error: 'Guild ID tidak valid.' });
    return;
  }
  const gData = ensureGuildData(store, guildId);
  res.json(computeGuildAnalytics(guildId, gData));
});

// ========================
// Auto-Backup & Restore
// ========================
app.get('/api/bot/backups', (_req: Request, res: Response) => {
  res.json({
    config: ensureBackupConfig(store),
    backups: listStoreBackups(),
  });
});

app.put('/api/bot/backups/settings', (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const cfg = ensureBackupConfig(store);
  if (typeof body.enabled === 'boolean') cfg.enabled = body.enabled;
  if (body.intervalHours !== undefined) {
    cfg.intervalHours = Math.max(1, Math.min(168, Math.floor(Number(body.intervalHours) || 6)));
  }
  if (body.maxKeep !== undefined) {
    cfg.maxKeep = Math.max(3, Math.min(100, Math.floor(Number(body.maxKeep) || 15)));
  }
  saveStore(store);
  pushLog('backup', 'Jadwal auto-backup diperbarui', cfg.enabled ? `Tiap ${cfg.intervalHours} jam (simpan maks ${cfg.maxKeep})` : 'Nonaktif');
  res.json({ ok: true, config: cfg });
});

app.post('/api/bot/backups', (_req: Request, res: Response) => {
  const info = createStoreBackup(store, 'manual');
  saveStore(store);
  pushLog('backup', `Backup manual dibuat: ${info.name}`, `${Math.round(info.sizeBytes / 1024)} KB`);
  res.json({ ok: true, backup: info, backups: listStoreBackups(), config: ensureBackupConfig(store) });
});

app.get('/api/bot/backups/:name/download', (req: Request, res: Response) => {
  const name = String(req.params.name ?? '').trim();
  const read = readStoreBackup(name);
  if (!read.ok) {
    res.status(404).json({ error: read.error });
    return;
  }
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Content-Disposition', `attachment; filename="${path.basename(read.path)}"`);
  res.sendFile(read.path);
});

app.post('/api/bot/backups/:name/restore', (req: Request, res: Response) => {
  const name = String(req.params.name ?? '').trim();
  const read = readStoreBackup(name);
  if (!read.ok) {
    res.status(404).json({ error: read.error });
    return;
  }
  // Safety snapshot before restoring
  createStoreBackup(store, 'pre-restore');
  const parsed = read.data;
  if (parsed.settings && typeof parsed.settings === 'object') {
    store.settings = { ...store.settings, ...parsed.settings };
  }
  if (Array.isArray(parsed.commands)) store.commands = parsed.commands;
  if (Array.isArray(parsed.autoResponders)) store.autoResponders = parsed.autoResponders;
  if (parsed.guilds && typeof parsed.guilds === 'object') store.guilds = parsed.guilds;
  if (Array.isArray(parsed.sharedProducts)) store.sharedProducts = parsed.sharedProducts;
  if (parsed.structureSnapshots && typeof parsed.structureSnapshots === 'object') {
    store.structureSnapshots = parsed.structureSnapshots;
  }
  saveStore(store);
  triggerAutoPushIfEnabled();
  pushLog('backup', `Database dipulihkan dari backup: ${name}`, 'Snapshot pre-restore tersimpan otomatis');
  res.json({ ok: true, restored: name, backups: listStoreBackups() });
});

app.delete('/api/bot/backups/:name', (req: Request, res: Response) => {
  const name = String(req.params.name ?? '').trim();
  const ok = deleteStoreBackup(name);
  if (!ok) {
    res.status(404).json({ error: 'File backup tidak ditemukan.' });
    return;
  }
  pushLog('backup', `Backup dihapus: ${name}`, 'manual');
  res.json({ ok: true, backups: listStoreBackups() });
});

app.put('/api/bot/promo/settings', (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const guildId = resolveStoreGuildId(body.guildId);
  if (!guildId) {
    res.status(400).json({ error: 'Guild ID tidak valid.' });
    return;
  }
  const gData = ensureGuildData(store, guildId);
  const cfg = ensurePromoConfig(gData);

  if (typeof body.loyaltyEnabled === 'boolean') {
    cfg.loyaltyEnabled = body.loyaltyEnabled;
  }
  if (body.pointsPerRupiah !== undefined) {
    const val = Math.floor(Number(body.pointsPerRupiah));
    if (!Number.isFinite(val) || val < 100 || val > 10_000_000) {
      res.status(400).json({ error: 'Rasio Rupiah per 1 poin harus antara Rp 100 – Rp 10.000.000.' });
      return;
    }
    cfg.pointsPerRupiah = val;
  }
  if (body.silverThreshold !== undefined) {
    cfg.silverThreshold = Math.max(0, Math.floor(Number(body.silverThreshold) || 0));
  }
  if (body.goldThreshold !== undefined) {
    cfg.goldThreshold = Math.max(cfg.silverThreshold, Math.floor(Number(body.goldThreshold) || 0));
  }
  if (body.sultanThreshold !== undefined) {
    cfg.sultanThreshold = Math.max(cfg.goldThreshold, Math.floor(Number(body.sultanThreshold) || 0));
  }
  if (body.rewardRoleId !== undefined) {
    const val = isSnowflakeOrEmpty(body.rewardRoleId);
    if (val === null) {
      res.status(400).json({ error: 'Role VIP tidak valid.' });
      return;
    }
    cfg.rewardRoleId = val;
  }
  if (body.rewardMinSpent !== undefined) {
    cfg.rewardMinSpent = Math.max(0, Math.floor(Number(body.rewardMinSpent) || 0));
  }
  if (body.promoChannelId !== undefined) {
    const val = isSnowflakeOrEmpty(body.promoChannelId);
    if (val === null) {
      res.status(400).json({ error: 'Channel pengumuman promo tidak valid.' });
      return;
    }
    cfg.promoChannelId = val;
  }
  if (typeof body.followUpEnabled === 'boolean') {
    cfg.followUpEnabled = body.followUpEnabled;
  }
  if (typeof body.followUpMessage === 'string') {
    const trimmed = body.followUpMessage.trim();
    cfg.followUpMessage = trimmed ? trimmed.slice(0, 1200) : DEFAULT_FOLLOWUP_TEMPLATE;
  }
  cfg.updatedAt = Date.now();

  saveStore(store);
  triggerAutoPushIfEnabled();
  pushLog('system', 'Pengaturan Promo & Retensi Pembeli diperbarui', guildId);
  res.json({ ok: true, promoConfig: cfg });
});

app.post('/api/bot/reconnect', async (_req: Request, res: Response) => {
  pushLog('system', 'Reconnect manual diminta dari dashboard', 'Memulai ulang sesi Discord Gateway');
  await startDiscordBot(false);
  res.json({ status: buildStatusSnapshot() });
});

app.post('/api/bot/test-command', (req: Request, res: Response) => {
  const body = req.body as { input?: unknown };
  const input = typeof body.input === 'string' ? body.input.trim() : '';
  if (!input || input.length > 300) {
    res.status(400).json({ error: 'Masukkan simulasi pesan (1–300 karakter).' });
    return;
  }

  const prefix = store.settings.prefix;
  if (input.startsWith(prefix)) {
    const withoutPrefix = input.slice(prefix.length).trim();
    const [rawTrigger] = withoutPrefix.split(/\s+/);
    const trigger = (rawTrigger ?? '').toLowerCase();

    if (trigger === 'ping') {
      res.json({
        matched: true,
        source: 'builtin',
        reply: `Pong! Bot dalam kondisi siap (${botState}).`,
        isEmbed: false,
      });
      return;
    }

    if (trigger === 'help') {
      const active = store.commands
        .filter((c) => c.enabled)
        .map((c) => `${prefix}${c.trigger}`)
        .join(', ');
      res.json({
        matched: true,
        source: 'builtin',
        reply: `Guard Sistem Linux Store Slash Commands aktif · Custom: ${active || 'tidak ada'}`,
        isEmbed: false,
      });
      return;
    }

    const found = store.commands.find(
      (c) => c.enabled && c.trigger.toLowerCase() === trigger
    );
    if (found) {
      res.json({
        matched: true,
        source: 'custom_command',
        reply: found.response,
        isEmbed: found.isEmbed,
        embedColor: found.embedColor,
      });
      return;
    }
  }

  const lowered = input.toLowerCase();
  const matchedRule = store.autoResponders.find((r) => {
    if (!r.enabled) return false;
    const kw = r.keyword.trim().toLowerCase();
    return (
      (r.matchType === 'exact' && lowered === kw) ||
      (r.matchType === 'startsWith' && lowered.startsWith(kw)) ||
      (r.matchType === 'contains' && lowered.includes(kw))
    );
  });

  if (matchedRule) {
    res.json({
      matched: true,
      source: 'auto_responder',
      reply: matchedRule.reply,
      isEmbed: false,
    });
    return;
  }

  res.json({
    matched: false,
    source: null,
    reply: 'Tidak ada command atau auto-reply yang cocok untuk pesan ini.',
    isEmbed: false,
  });
});

app.get('/api/bot/export-config', (_req: Request, res: Response) => {
  const bundle = buildExportBundle(store, getPrimaryGuildId());
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="vienna-update.json"');
  res.send(JSON.stringify(bundle, null, 2));
});

app.post('/api/bot/import-update', async (req: Request, res: Response) => {
  const body = req.body as { fileName?: unknown; content?: unknown };
  const fileName = typeof body.fileName === 'string' ? body.fileName.trim().slice(0, 120) : '';
  const content = typeof body.content === 'string' ? body.content : '';

  if (!fileName) {
    res.status(400).json({ error: 'Nama file wajib disertakan.' });
    return;
  }
  if (!content.trim() || content.length > 200_000) {
    res.status(400).json({ error: 'Isi file kosong atau melebihi batas 200 KB.' });
    return;
  }

  try {
    const summary = applyDeclarativeUpdate(fileName, content, store, getPrimaryGuildId());
    applyBotPresence();
    if (client?.isReady()) {
      await refreshSavedPanelsOnStartup(client, runtimeCtx);
    }
    pushLog(
      'system',
      `Update file ${fileName} diterapkan (${summary.format})`,
      `${summary.updatedSettingsCount} setting, ${summary.updatedGuildFieldsCount} field server, ${summary.upsertedCommandsCount} command, ${summary.upsertedRespondersCount} auto-reply`
    );
    triggerAutoPushIfEnabled();
    res.json({ summary });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gagal memproses file update.';
    res.status(400).json({ error: msg });
  }
});

// ========================================
// BRIDGE 2 ARAH (AI STUDIO <-> VERCEL)
// ========================================

app.get('/api/bridge/status', (req: Request, res: Response) => {
  res.json({ bridgeStatus: sanitizeBridgeStatus(store, resolveRequestOrigin(req)) });
});

app.put('/api/bridge/config', (req: Request, res: Response) => {
  const cfg = ensureBridgeConfig(store);
  const body = req.body as Partial<{
    enabled: boolean;
    vercelAppUrl: string;
    deployHookUrl: string;
    autoSyncOnChange: boolean;
    syncSecret: string;
  }>;

  if (typeof body.vercelAppUrl === 'string') {
    const trimmed = body.vercelAppUrl.trim();
    if (trimmed && !isSafeHttpsUrl(trimmed)) {
      res.status(400).json({ error: 'URL Vercel harus berupa tautan HTTPS publik yang valid.' });
      return;
    }
    cfg.vercelAppUrl = trimmed ? isSafeHttpsUrl(trimmed)!.origin : '';
  }

  if (typeof body.deployHookUrl === 'string') {
    const trimmed = body.deployHookUrl.trim();
    if (trimmed && !isSafeHttpsUrl(trimmed)) {
      res.status(400).json({ error: 'Deploy Hook URL harus berupa tautan HTTPS publik yang valid.' });
      return;
    }
    cfg.deployHookUrl = trimmed;
  }

  if (typeof body.enabled === 'boolean') {
    cfg.enabled = body.enabled;
  }
  if (typeof body.autoSyncOnChange === 'boolean') {
    cfg.autoSyncOnChange = body.autoSyncOnChange;
  }
  if (typeof body.syncSecret === 'string' && body.syncSecret.trim()) {
    const secretVal = body.syncSecret.trim();
    if (secretVal.length < 16 || secretVal.length > 128) {
      res.status(400).json({ error: 'Sync Secret harus antara 16 hingga 128 karakter.' });
      return;
    }
    cfg.syncSecret = secretVal;
  }

  saveStore(store);
  pushLog('system', 'Konfigurasi koneksi AI Studio ↔ Vercel disimpan', cfg.vercelAppUrl || 'Belum diisi');
  res.json({ bridgeStatus: sanitizeBridgeStatus(store, resolveRequestOrigin(req)) });
});

app.post('/api/bridge/rotate-secret', (req: Request, res: Response) => {
  const cfg = ensureBridgeConfig(store);
  const generated = crypto.randomBytes(24).toString('hex');
  cfg.syncSecret = generated;
  saveStore(store);
  pushLog('system', 'Sync Secret baru dibuat untuk bridge Vercel', 'Salin ke VERCEL_SYNC_SECRET');
  res.json({
    syncSecret: generated,
    bridgeStatus: sanitizeBridgeStatus(store, resolveRequestOrigin(req)),
  });
});

app.post('/api/bridge/test', async (req: Request, res: Response) => {
  const result = await testVercelConnection(store, pushLog);
  res.status(result.ok ? 200 : 400).json({
    ...result,
    bridgeStatus: sanitizeBridgeStatus(store, resolveRequestOrigin(req)),
  });
});

app.post('/api/bridge/push', async (req: Request, res: Response) => {
  const result = await pushToVercel(store, getPrimaryGuildId(), pushLog);
  res.status(result.ok ? 200 : 400).json({
    ...result,
    bridgeStatus: sanitizeBridgeStatus(store, resolveRequestOrigin(req)),
  });
});

app.post('/api/bridge/pull', async (req: Request, res: Response) => {
  const result = await pullFromVercel(store, getPrimaryGuildId(), pushLog);
  if (result.ok && result.summary) {
    applyBotPresence();
    if (client?.isReady()) {
      await refreshSavedPanelsOnStartup(client, runtimeCtx);
    }
  }
  res.status(result.ok ? 200 : 400).json({
    ...result,
    bridgeStatus: sanitizeBridgeStatus(store, resolveRequestOrigin(req)),
  });
});

app.post('/api/bridge/deploy', async (req: Request, res: Response) => {
  const result = await triggerVercelDeployHook(store, pushLog);
  res.status(result.ok ? 200 : 400).json({
    ...result,
    bridgeStatus: sanitizeBridgeStatus(store, resolveRequestOrigin(req)),
  });
});

app.get('/api/bridge/webhook', (req: Request, res: Response) => {
  const expected = getEffectiveSyncSecret(store);
  const provided = req.get('x-vienna-sync-secret');
  if (!verifyBridgeSecret(provided, expected)) {
    res.status(401).json({ error: 'Secret sinkronisasi AI Studio ↔ Vercel tidak valid.' });
    return;
  }
  const primaryGuildId = getPrimaryGuildId();
  res.json({
    ok: true,
    source: 'aistudio',
    botStatus: buildStatusSnapshot(),
    snapshot: buildBridgeSnapshot(store, primaryGuildId),
  });
});

app.post('/api/bridge/webhook', async (req: Request, res: Response) => {
  const expected = getEffectiveSyncSecret(store);
  const provided = req.get('x-vienna-sync-secret');
  if (!verifyBridgeSecret(provided, expected)) {
    res.status(401).json({ error: 'Secret sinkronisasi AI Studio ↔ Vercel tidak valid.' });
    return;
  }

  const body = req.body as { action?: unknown; snapshot?: unknown; fileName?: unknown; content?: unknown };
  const action = typeof body.action === 'string' ? body.action : 'push_to_aistudio';
  const primaryGuildId = getPrimaryGuildId();

  if (action === 'ping') {
    res.json({ ok: true, source: 'aistudio', botState, connected: Boolean(client?.isReady()) });
    return;
  }

  if (action === 'reconnect') {
    await startDiscordBot(false);
    res.json({ ok: true, status: buildStatusSnapshot() });
    return;
  }

  try {
    const fileName = typeof body.fileName === 'string' && body.fileName.trim() ? body.fileName.trim() : 'vercel-webhook.json';
    const rawContent =
      typeof body.content === 'string' && body.content.trim()
        ? body.content
        : body.snapshot && typeof body.snapshot === 'object'
          ? JSON.stringify(body.snapshot)
          : '';

    if (!rawContent) {
      res.json({
        ok: true,
        snapshot: buildBridgeSnapshot(store, primaryGuildId),
      });
      return;
    }

    const summary = applyDeclarativeUpdate(fileName, rawContent, store, primaryGuildId);
    applyBotPresence();
    if (client?.isReady()) {
      await refreshSavedPanelsOnStartup(client, runtimeCtx);
    }

    const cfg = ensureBridgeConfig(store);
    cfg.lastSyncAt = Date.now();
    cfg.lastSyncDirection = 'pull';
    cfg.lastSyncStatus = 'ok';
    cfg.lastSyncMessage = `Webhook Vercel → AI Studio (${summary.updatedSettingsCount} setting, ${summary.updatedGuildFieldsCount} field)`;
    saveStore(store);

    pushLog('system', 'Sinkronisasi masuk Vercel → AI Studio berhasil', cfg.lastSyncMessage);
    res.json({
      ok: true,
      summary,
      snapshot: buildBridgeSnapshot(store, primaryGuildId),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gagal memproses webhook dari Vercel.';
    res.status(400).json({ error: msg });
  }
});

// Voice & Music Player REST routes
const persistMusic247 = (guildId: string) => (enabled: boolean, voiceChannelId: string, textChannelId: string | null) => {
  const target = ensureGuildData(store, guildId);
  target.music247 = { enabled, voiceChannelId, textChannelId };
  saveStore(store);
};

function getConnectedMusicGuildSummaries() {
  const sessionByGuild = new Map(getAllMusicSnapshots().map((s) => [s.guildId, s]));
  const availableGuilds: Array<{
    id: string;
    name: string;
    voiceConnected: boolean;
    voiceChannelId: string | null;
    voiceChannelName: string | null;
  }> = [];
  const activeGuilds: Array<{
    guildId: string;
    guildName: string;
    voiceChannelId: string;
    voiceChannelName: string;
    state: 'idle' | 'playing' | 'paused' | 'buffering';
    nowPlayingTitle: string | null;
  }> = [];

  if (client?.isReady()) {
    for (const g of client.guilds.cache.values()) {
      const snap = sessionByGuild.get(g.id);
      const liveVoiceChId = snap?.voiceChannelId ?? g.members.me?.voice?.channelId ?? null;
      const liveVoiceChName =
        snap?.voiceChannelName ??
        (liveVoiceChId ? g.channels.cache.get(liveVoiceChId)?.name ?? null : null);
      const voiceConnected = Boolean(snap?.connected || liveVoiceChId);
      availableGuilds.push({
        id: g.id,
        name: g.name,
        voiceConnected,
        voiceChannelId: liveVoiceChId,
        voiceChannelName: liveVoiceChName,
      });
      if (voiceConnected && liveVoiceChId) {
        activeGuilds.push({
          guildId: g.id,
          guildName: g.name,
          voiceChannelId: liveVoiceChId,
          voiceChannelName: liveVoiceChName ?? liveVoiceChId,
          state: snap?.state ?? 'idle',
          nowPlayingTitle: snap?.nowPlaying?.title ?? null,
        });
      }
    }
  } else {
    for (const snap of sessionByGuild.values()) {
      availableGuilds.push({
        id: snap.guildId,
        name: snap.guildId,
        voiceConnected: true,
        voiceChannelId: snap.voiceChannelId,
        voiceChannelName: snap.voiceChannelName,
      });
      if (snap.voiceChannelId) {
        activeGuilds.push({
          guildId: snap.guildId,
          guildName: snap.guildId,
          voiceChannelId: snap.voiceChannelId,
          voiceChannelName: snap.voiceChannelName ?? snap.voiceChannelId,
          state: snap.state,
          nowPlayingTitle: snap.nowPlaying?.title ?? null,
        });
      }
    }
  }

  return { availableGuilds, activeGuilds, sessionByGuild };
}

function resolveMusicGuildId(reqGuildId?: unknown, reqChannelId?: unknown): string {
  const explicitGuildId = isSnowflakeOrEmpty(reqGuildId);
  if (explicitGuildId && (!client?.isReady() || client.guilds.cache.has(explicitGuildId))) {
    return explicitGuildId;
  }

  const channelId = isSnowflakeOrEmpty(reqChannelId);
  if (channelId && client?.isReady()) {
    for (const g of client.guilds.cache.values()) {
      if (g.channels.cache.has(channelId)) {
        return g.id;
      }
    }
  }

  const { activeGuilds } = getConnectedMusicGuildSummaries();
  if (activeGuilds.length > 0) {
    return activeGuilds[0].guildId;
  }

  return getPrimaryGuildId();
}

function buildEnrichedMusicSnapshot(guildId: string) {
  const { availableGuilds, activeGuilds } = getConnectedMusicGuildSummaries();
  const baseSnap = getMusicSnapshot(guildId);
  const guildObj = client?.isReady() ? client.guilds.cache.get(guildId) : undefined;
  const guildName = guildObj?.name ?? availableGuilds.find((g) => g.id === guildId)?.name ?? null;
  const liveVoiceChId = baseSnap.voiceChannelId ?? guildObj?.members.me?.voice?.channelId ?? null;
  const liveVoiceChName =
    baseSnap.voiceChannelName ??
    (liveVoiceChId && guildObj ? guildObj.channels.cache.get(liveVoiceChId)?.name ?? null : null);
  const saved = ensureGuildData(store, guildId).music247;

  return {
    ...baseSnap,
    guildName,
    connected: Boolean(baseSnap.connected || liveVoiceChId),
    voiceChannelId: liveVoiceChId,
    voiceChannelName: liveVoiceChName,
    mode247: baseSnap.connected ? baseSnap.mode247 : Boolean(saved?.enabled),
    activeGuilds,
    availableGuilds,
  };
}

app.get('/api/bot/music/status', (req: Request, res: Response) => {
  const guildId = resolveMusicGuildId(req.query.guildId);
  res.json(buildEnrichedMusicSnapshot(guildId));
});

app.post('/api/bot/music/join', async (req: Request, res: Response) => {
  if (!client?.isReady()) {
    res.status(503).json({ error: 'Bot Discord belum online.' });
    return;
  }
  const body = req.body as { guildId?: unknown; channelId?: unknown };
  const guildId = resolveMusicGuildId(body?.guildId, body?.channelId);
  const guild = client.guilds.cache.get(guildId);
  if (!guild) {
    res.status(404).json({ error: 'Server Discord tidak ditemukan.' });
    return;
  }
  const channelId = isSnowflakeOrEmpty(body?.channelId);
  if (!channelId) {
    res.status(400).json({ error: 'Pilih voice channel Discord yang valid terlebih dahulu.' });
    return;
  }
  const channel = guild.channels.cache.get(channelId);
  if (!channel || !isVoiceChannelValid(channel)) {
    res.status(400).json({ error: 'Channel yang dipilih bukan voice/stage channel yang valid.' });
    return;
  }
  try {
    await joinGuildVoiceChannel(guild, channel, {
      mode247: false,
      autoStart247: false,
      skipAutoStartTimer: true,
      onLog: (s, d) => pushLog('music', s, d),
      onMode247Change: persistMusic247(guildId),
    });
    res.json({
      ok: true,
      message: `Bot bergabung ke #${channel.name} (${guild.name}) dan menunggu lagu (g!play / /play / Dashboard).`,
      snapshot: buildEnrichedMusicSnapshot(guildId),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gagal bergabung ke voice channel.';
    res.status(500).json({ error: msg });
  }
});

app.post('/api/bot/music/leave', (req: Request, res: Response) => {
  const body = req.body as { guildId?: unknown };
  const guildId = resolveMusicGuildId(body?.guildId);
  const left = leaveGuildVoice(guildId, { manual: true });
  const target = ensureGuildData(store, guildId);
  if (target.music247) {
    target.music247.enabled = false;
    saveStore(store);
  }
  if (left) {
    pushLog('music', 'Leave voice channel dari Dashboard', guildId);
  }
  res.json({
    ok: true,
    message: left ? 'Bot keluar dari voice channel.' : 'Bot sedang tidak berada di voice channel.',
    snapshot: buildEnrichedMusicSnapshot(guildId),
  });
});

app.post('/api/bot/music/play', async (req: Request, res: Response) => {
  if (!client?.isReady()) {
    res.status(503).json({ error: 'Bot Discord belum online.' });
    return;
  }
  const body = req.body as { query?: unknown; channelId?: unknown; guildId?: unknown };
  const guildId = resolveMusicGuildId(body.guildId, body.channelId);
  const guild = client.guilds.cache.get(guildId);
  if (!guild) {
    res.status(404).json({ error: 'Server Discord tidak ditemukan.' });
    return;
  }
  const query = typeof body.query === 'string' ? body.query.trim().slice(0, 500) : '';
  if (!query) {
    res.status(400).json({ error: 'Masukkan link YouTube, Spotify, SoundCloud, audio langsung, atau judul lagu.' });
    return;
  }

  const currentSnap = getMusicSnapshot(guildId);
  const requestedChannelId =
    body.channelId !== undefined ? isSnowflakeOrEmpty(body.channelId) : currentSnap.voiceChannelId;
  const targetChannelId =
    requestedChannelId || currentSnap.voiceChannelId || guild.members.me?.voice?.channelId || '';
  if (!targetChannelId) {
    res.status(400).json({ error: 'Pilih voice channel tujuan terlebih dahulu.' });
    return;
  }
  const voiceChannel = guild.channels.cache.get(targetChannelId);
  if (!voiceChannel || !isVoiceChannelValid(voiceChannel)) {
    res.status(400).json({ error: 'Channel yang dipilih bukan voice/stage channel yang valid.' });
    return;
  }

  try {
    const tracks = await resolveMusicTracks(query, 'Dashboard Admin');
    const { added, startedNow, playError } = await enqueueAndPlayTracks(guild, voiceChannel, tracks, {
      mode247: false,
      onLog: (s, d) => pushLog('music', s, d),
      onMode247Change: persistMusic247(guildId),
    });
    if (playError) {
      res.status(502).json({
        error: playError,
        snapshot: buildEnrichedMusicSnapshot(guildId),
      });
      return;
    }
    res.json({
      ok: true,
      added,
      startedNow,
      message:
        added > 1
          ? `Berhasil menambahkan ${added} lagu dari playlist ke antrean (${guild.name}).`
          : startedNow
            ? `Mulai memutar ${tracks[0].title} (${guild.name})`
            : `Ditambahkan ke antrean: ${tracks[0].title}`,
      snapshot: buildEnrichedMusicSnapshot(guildId),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gagal memuat lagu tersebut.';
    res.status(400).json({ error: msg });
  }
});

app.post('/api/bot/music/test-tone', async (req: Request, res: Response) => {
  if (!client?.isReady()) {
    res.status(503).json({ error: 'Bot Discord belum online.' });
    return;
  }
  const body = req.body as { channelId?: unknown; guildId?: unknown };
  const guildId = resolveMusicGuildId(body?.guildId, body?.channelId);
  const guild = client.guilds.cache.get(guildId);
  if (!guild) {
    res.status(404).json({ error: 'Server Discord tidak ditemukan.' });
    return;
  }
  const currentSnap = getMusicSnapshot(guildId);
  const targetChannelId =
    body?.channelId !== undefined ? isSnowflakeOrEmpty(body.channelId) : currentSnap.voiceChannelId;
  const effectiveId = targetChannelId || currentSnap.voiceChannelId || guild.members.me?.voice?.channelId || '';
  if (!effectiveId) {
    res.status(400).json({ error: 'Pilih voice channel terlebih dahulu.' });
    return;
  }
  const channel = guild.channels.cache.get(effectiveId);
  if (!channel || !isVoiceChannelValid(channel)) {
    res.status(400).json({ error: 'Channel yang dipilih bukan voice/stage channel yang valid.' });
    return;
  }
  try {
    await playVoiceTestTone(guild, channel, (s, d) => pushLog('music', s, d));
    res.json({
      ok: true,
      message: `Nada tes audio diputar di #${channel.name} (${guild.name}).`,
      snapshot: buildEnrichedMusicSnapshot(guildId),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gagal memutar nada tes.';
    res.status(500).json({ error: msg });
  }
});

app.post('/api/bot/music/control', async (req: Request, res: Response) => {
  const body = req.body as {
    action?: unknown;
    value?: unknown;
    index?: unknown;
    channelId?: unknown;
    guildId?: unknown;
  };
  const guildId = resolveMusicGuildId(body.guildId, body.channelId);
  const validActions = new Set([
    'pause',
    'resume',
    'toggle',
    'skip',
    'stop',
    'shuffle',
    'loop',
    'autoplay',
    'mode247',
    'volume',
    'remove',
  ]);
  const action = typeof body.action === 'string' ? body.action : '';
  if (!validActions.has(action)) {
    res.status(400).json({ error: 'Aksi kontrol musik tidak valid.' });
    return;
  }
  const value =
    typeof body.value === 'string' || typeof body.value === 'number' ? body.value : undefined;
  const index = typeof body.index === 'number' ? body.index : undefined;

  if (action === 'mode247') {
    const currentSnap = getMusicSnapshot(guildId);
    const requested = typeof value === 'string' ? value.toLowerCase() : '';
    const turnOn = requested === 'on' || (!requested && !ensureGuildData(store, guildId).music247?.enabled);
    if (!currentSnap.connected) {
      if (!turnOn) {
        const target = ensureGuildData(store, guildId);
        target.music247 = {
          enabled: false,
          voiceChannelId: target.music247?.voiceChannelId ?? '',
          textChannelId: target.music247?.textChannelId ?? null,
        };
        saveStore(store);
        res.json({
          ok: true,
          message: 'Mode 24/7: **MATI**.',
          snapshot: buildEnrichedMusicSnapshot(guildId),
        });
        return;
      }
      if (!client?.isReady()) {
        res.status(503).json({ error: 'Bot Discord belum online.' });
        return;
      }
      const guild = client.guilds.cache.get(guildId);
      if (!guild) {
        res.status(404).json({ error: 'Server Discord tidak ditemukan.' });
        return;
      }
      const targetChannelId =
        isSnowflakeOrEmpty(body.channelId) ||
        guild.members.me?.voice?.channelId ||
        ensureGuildData(store, guildId).music247?.voiceChannelId ||
        '';
      const voiceChannel = targetChannelId ? guild.channels.cache.get(targetChannelId) : null;
      if (!voiceChannel || !isVoiceChannelValid(voiceChannel)) {
        res.status(400).json({ error: 'Pilih voice channel terlebih dahulu untuk mengaktifkan Mode 24/7.' });
        return;
      }
      try {
        await joinGuildVoiceChannel(guild, voiceChannel, {
          mode247: true,
          autoStart247: true,
          onLog: (s, d) => pushLog('music', s, d),
          onMode247Change: persistMusic247(guildId),
        });
        res.json({
          ok: true,
          message: `Mode 24/7 aktif di #${voiceChannel.name} (${guild.name}) — bot otomatis putar lagu 24 jam nonstop & tidak ikut keluar.`,
          snapshot: buildEnrichedMusicSnapshot(guildId),
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Gagal mengaktifkan Mode 24/7.';
        res.status(500).json({ error: msg });
      }
      return;
    }
  }

  const result = controlMusic(
    guildId,
    action as 'pause' | 'resume' | 'toggle' | 'skip' | 'stop' | 'shuffle' | 'loop' | 'autoplay' | 'mode247' | 'volume' | 'remove',
    value,
    index
  );
  res.status(result.ok ? 200 : 400).json({
    ...result,
    snapshot: buildEnrichedMusicSnapshot(guildId),
  });
});

/* ===================================
 * STORE PRO TOOLKIT API (6 FITUR BARU)
 * =================================== */
function serializeStoreProPayload(guildId: string) {
  const gData = ensureGuildData(store, guildId);
  const cfg = ensureStoreProConfig(gData);
  const queue = computeOrderQueueSnapshot(gData);
  const isOpen = ensureStoreStatus(gData).isOpen;
  const wallets = Object.values(cfg.balances ?? {}).sort((a, b) => b.balance - a.balance);
  return {
    guildId,
    isOpen,
    config: {
      qrisStaticPayload: cfg.qrisStaticPayload,
      pricePer100Robux: cfg.pricePer100Robux,
      avgMinutesPerOrder: cfg.avgMinutesPerOrder,
      queueChannelId: cfg.queueChannelId,
      queueMessageId: cfg.queueMessageId,
      restockRoleId: cfg.restockRoleId,
      promoRoleId: cfg.promoRoleId,
      notifyChannelId: cfg.notifyChannelId,
      resellerDiscountPercent: cfg.resellerDiscountPercent,
      lastRestockAt: cfg.lastRestockAt,
    },
    qrisMetadata: cfg.qrisStaticPayload ? parseQrisMetadata(cfg.qrisStaticPayload) : null,
    wallets,
    ledger: (cfg.ledger ?? []).slice(0, 60),
    queue,
  };
}

app.get('/api/bot/store-pro', (req: Request, res: Response) => {
  const guildId = resolveStoreGuildId(req.query.guildId);
  if (!guildId) {
    res.status(400).json({ error: 'Guild ID tidak ditemukan.' });
    return;
  }
  res.json(serializeStoreProPayload(guildId));
});

app.post('/api/bot/store-pro/settings', (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const guildId = resolveStoreGuildId(body.guildId);
  if (!guildId) {
    res.status(400).json({ error: 'Guild ID tidak ditemukan.' });
    return;
  }
  const gData = ensureGuildData(store, guildId);
  const cfg = ensureStoreProConfig(gData);

  if (typeof body.qrisStaticPayload === 'string') {
    cfg.qrisStaticPayload = body.qrisStaticPayload.trim().replace(/[\r\n]+/g, '');
  }
  if (body.pricePer100Robux !== undefined) {
    const num = Math.floor(Number(body.pricePer100Robux));
    if (Number.isFinite(num) && num >= 100 && num <= 10_000_000) {
      cfg.pricePer100Robux = num;
    }
  }
  if (body.avgMinutesPerOrder !== undefined) {
    const num = Math.floor(Number(body.avgMinutesPerOrder));
    if (Number.isFinite(num) && num >= 1 && num <= 60) {
      cfg.avgMinutesPerOrder = num;
    }
  }
  if (body.resellerDiscountPercent !== undefined) {
    const num = Math.floor(Number(body.resellerDiscountPercent));
    if (Number.isFinite(num) && num >= 0 && num <= 50) {
      cfg.resellerDiscountPercent = num;
    }
  }

  for (const field of ['queueChannelId', 'notifyChannelId', 'restockRoleId', 'promoRoleId'] as const) {
    if (body[field] !== undefined) {
      const checked = isSnowflakeOrEmpty(body[field]);
      if (checked === null) {
        res.status(400).json({ error: `ID tidak valid pada field ${field}.` });
        return;
      }
      cfg[field] = checked;
    }
  }

  saveStore(store);
  triggerAutoPushIfEnabled();
  pushLog('system', 'Pengaturan Toolkit Toko diperbarui', guildId);
  res.json({ ok: true, ...serializeStoreProPayload(guildId) });
});

app.post('/api/bot/store-pro/scaffold', async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const guildId = resolveStoreGuildId(body.guildId);
  if (!guildId) {
    res.status(400).json({ error: 'Guild ID tidak ditemukan.' });
    return;
  }
  if (!client || botState !== 'online') {
    res.status(503).json({ error: 'Bot Discord belum online.' });
    return;
  }
  const guild = client.guilds.cache.get(guildId);
  if (!guild) {
    res.status(404).json({ error: 'Server Discord tidak ditemukan.' });
    return;
  }
  const gData = ensureGuildData(store, guildId);
  const createRoles = body.createRoles !== false;
  const sendPanel = Boolean(body.sendPanel);

  try {
    const result = await autoScaffoldStoreChannels({ guild, gData, createRoles });
    let panelSent = false;
    if (sendPanel && result.bindings.panelChannelId) {
      const panelChannel = guild.channels.cache.get(result.bindings.panelChannelId);
      if (panelChannel && panelChannel.type === ChannelType.GuildText) {
        const panelPayload = await buildTicketPanelPayload(client, guild, gData);
        const sent = await panelChannel.send(panelPayload);
        gData.ticket.panelMessageId = sent.id;
        panelSent = true;
      }
    }
    saveStore(store);
    triggerAutoPushIfEnabled();
    pushLog(
      'system',
      `Auto-setup channel toko selesai (${guild.name})`,
      `Dibuat: ${result.created.length} | Dipakai ulang: ${result.reused.length} | Role baru: ${result.rolesCreated.length}`
    );
    res.json({ ok: true, result, panelSent, ...serializeStoreProPayload(guildId) });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gagal membuat channel toko.';
    res.status(500).json({ error: msg });
  }
});

app.post('/api/bot/store-pro/tax', (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const guildId = resolveStoreGuildId(body.guildId);
  const gData = guildId ? ensureGuildData(store, guildId) : null;
  const cfg = gData ? ensureStoreProConfig(gData) : null;
  const amount = Math.floor(Number(body.amount));
  if (!Number.isFinite(amount) || amount < 1 || amount > 10_000_000) {
    res.status(400).json({ error: 'Jumlah Robux harus antara 1 sampai 10.000.000.' });
    return;
  }
  const mode = body.mode === 'gross' ? 'gross' : 'net';
  const unitPrice =
    body.pricePer100Robux !== undefined
      ? Math.max(0, Math.floor(Number(body.pricePer100Robux)))
      : cfg?.pricePer100Robux ?? 20000;
  res.json({ ok: true, result: calculateRobuxTax(amount, mode, unitPrice) });
});

app.post('/api/bot/store-pro/qris', async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const guildId = resolveStoreGuildId(body.guildId);
  if (!guildId) {
    res.status(400).json({ error: 'Guild ID tidak ditemukan.' });
    return;
  }
  const gData = ensureGuildData(store, guildId);
  const cfg = ensureStoreProConfig(gData);
  const rawStatic =
    typeof body.qrisStaticPayload === 'string' && body.qrisStaticPayload.trim()
      ? body.qrisStaticPayload.trim()
      : cfg.qrisStaticPayload;
  const amount = Math.floor(Number(body.amount));
  const ticketCode = typeof body.ticketCode === 'string' ? body.ticketCode.trim().slice(0, 20) : undefined;
  const mode = body.mode === 'static_amount' ? 'static_amount' : 'dynamic';

  const built = buildDynamicQrisPayload(rawStatic, amount, { mode });
  if (!built.ok) {
    res.status(400).json({ error: built.error });
    return;
  }

  try {
    const buffer = await renderDynamicQrisCardBuffer({
      payload: built.payload,
      amount: built.amount,
      ticketCode,
      storeName: store.settings.storeName || 'Linux Store',
    });
    res.json({
      ok: true,
      mode: built.mode,
      payload: built.payload,
      amount: built.amount,
      imageDataUrl: `data:image/png;base64,${buffer.toString('base64')}`,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gagal membuat gambar QRIS dinamis.';
    res.status(500).json({ error: msg });
  }
});

app.post('/api/bot/store-pro/qris/decode', async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const guildId = resolveStoreGuildId(body.guildId);
  if (!guildId) {
    res.status(400).json({ error: 'Guild ID tidak ditemukan.' });
    return;
  }
  const gData = ensureGuildData(store, guildId);
  const cfg = ensureStoreProConfig(gData);
  const autoSave = body.autoSave !== false;

  let imageBuffer: Buffer | null = null;
  if (typeof body.imageDataUrl === 'string' && body.imageDataUrl.trim()) {
    const match = body.imageDataUrl.trim().match(/^data:image\/(?:png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=]+)$/i);
    if (!match) {
      res.status(400).json({ error: 'Format data gambar tidak valid (gunakan PNG, JPG, atau WEBP).' });
      return;
    }
    const decodedBuf = Buffer.from(match[1], 'base64');
    if (decodedBuf.length > 6 * 1024 * 1024) {
      res.status(400).json({ error: 'Ukuran gambar QRIS maksimal 6 MB.' });
      return;
    }
    imageBuffer = decodedBuf;
  } else if (body.fromGuildQris) {
    const qrisUrl = (gData.qrisImageUrl ?? '').trim();
    if (isLocalUploadedAssetPath(qrisUrl)) {
      const fileName = path.basename(qrisUrl);
      const uploadsDir = getUploadedAssetsDir();
      const resolved = path.resolve(uploadsDir, fileName);
      if (resolved.startsWith(uploadsDir + path.sep) && fs.existsSync(resolved)) {
        imageBuffer = fs.readFileSync(resolved);
      }
    } else if (isSafeHttpsUrl(qrisUrl)) {
      try {
        const fetched = await fetch(qrisUrl, { signal: AbortSignal.timeout(8000) });
        if (fetched.ok) {
          const ab = await fetched.arrayBuffer();
          if (ab.byteLength <= 6 * 1024 * 1024) {
            imageBuffer = Buffer.from(ab);
          }
        }
      } catch {
        // Fallback to cached configured QRIS image below
      }
    }
    if (!imageBuffer) {
      const configuredDir = path.resolve(getImageCacheDir(), 'configured');
      if (fs.existsSync(configuredDir)) {
        const prefix = `qris-${guildId}-`;
        const hit = fs.readdirSync(configuredDir).find((f) => f.startsWith(prefix));
        if (hit) {
          const resolved = path.resolve(configuredDir, hit);
          if (resolved.startsWith(configuredDir + path.sep)) {
            imageBuffer = fs.readFileSync(resolved);
          }
        }
      }
    }
    if (!imageBuffer) {
      res.status(404).json({ error: 'Gambar QRIS toko belum tersedia atau gagal diunduh.' });
      return;
    }
  } else {
    res.status(400).json({ error: 'Unggah gambar QRIS atau pilih sumber gambar QRIS toko.' });
    return;
  }

  const decoded = await decodeQrisPayloadFromImageBuffer(imageBuffer);
  if (!decoded.ok) {
    res.status(400).json({ error: decoded.error });
    return;
  }

  if (autoSave) {
    cfg.qrisStaticPayload = decoded.payload;
    saveStore(store);
    triggerAutoPushIfEnabled();
    pushLog(
      'system',
      `Payload QRIS statis dibaca otomatis (${decoded.metadata.merchantName || 'Merchant'})`,
      decoded.metadata.nmid ? `NMID: ${decoded.metadata.nmid}` : guildId
    );
  }

  res.json({
    ok: true,
    payload: decoded.payload,
    metadata: decoded.metadata,
    saved: autoSave,
    ...serializeStoreProPayload(guildId),
  });
});

app.post('/api/bot/store-pro/queue/post', async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const guildId = resolveStoreGuildId(body.guildId);
  if (!guildId) {
    res.status(400).json({ error: 'Guild ID tidak ditemukan.' });
    return;
  }
  if (!client || botState !== 'online') {
    res.status(503).json({ error: 'Bot Discord belum online.' });
    return;
  }
  const guild = client.guilds.cache.get(guildId);
  if (!guild) {
    res.status(404).json({ error: 'Server Discord tidak ditemukan.' });
    return;
  }
  const gData = ensureGuildData(store, guildId);
  const cfg = ensureStoreProConfig(gData);
  const rawChannelId = typeof body.channelId === 'string' ? body.channelId : cfg.queueChannelId;
  const channelId = isSnowflakeOrEmpty(rawChannelId);
  if (!channelId) {
    res.status(400).json({ error: 'Pilih channel #status-antrean terlebih dahulu.' });
    return;
  }
  const channel = guild.channels.cache.get(channelId);
  if (!channel || channel.type !== ChannelType.GuildText) {
    res.status(400).json({ error: 'Channel antrean bukan text channel yang valid.' });
    return;
  }

  const snapshot = computeOrderQueueSnapshot(gData);
  const isOpen = ensureStoreStatus(gData).isOpen;
  const embed = buildOrderQueueEmbed(guild.name, snapshot, isOpen);

  try {
    let messageId = cfg.queueMessageId;
    let updatedExisting = false;
    if (messageId && channelId === cfg.queueChannelId) {
      const existingMsg = await channel.messages.fetch(messageId).catch(() => null);
      if (existingMsg) {
        await existingMsg.edit({ embeds: [embed] });
        updatedExisting = true;
      }
    }
    if (!updatedExisting) {
      const sent = await channel.send({ embeds: [embed] });
      messageId = sent.id;
    }
    cfg.queueChannelId = channelId;
    cfg.queueMessageId = messageId;
    saveStore(store);
    triggerAutoPushIfEnabled();
    pushLog('system', `Status antrean dikirim ke #${channel.name}`, `${snapshot.activeOrderCount} order aktif`);
    res.json({ ok: true, updatedExisting, messageId, ...serializeStoreProPayload(guildId) });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gagal mengirim status antrean.';
    res.status(500).json({ error: msg });
  }
});

app.post('/api/bot/store-pro/balance', (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const guildId = resolveStoreGuildId(body.guildId);
  if (!guildId) {
    res.status(400).json({ error: 'Guild ID tidak ditemukan.' });
    return;
  }
  const userId = isSnowflakeOrEmpty(body.userId);
  if (!userId) {
    res.status(400).json({ error: 'User ID Discord tidak valid (17–22 digit angka).' });
    return;
  }
  const amount = Math.floor(Number(body.amount));
  if (!Number.isFinite(amount) || amount < 1 || amount > 100_000_000) {
    res.status(400).json({ error: 'Nominal harus antara Rp 1 sampai Rp 100.000.000.' });
    return;
  }
  const action = String(body.action ?? 'deposit');
  const tag = typeof body.tag === 'string' && body.tag.trim() ? body.tag.trim().slice(0, 64) : userId;
  const note = typeof body.note === 'string' ? body.note.trim() : 'Dashboard admin';

  let type: 'deposit' | 'spend' | 'refund' | 'adjust' = 'deposit';
  let delta = amount;
  if (action === 'spend' || action === 'deduct') {
    type = 'spend';
    delta = -amount;
  } else if (action === 'refund') {
    type = 'refund';
    delta = amount;
  } else if (action === 'adjust_minus') {
    type = 'adjust';
    delta = -amount;
  } else if (action === 'adjust_plus') {
    type = 'adjust';
    delta = amount;
  }

  const gData = ensureGuildData(store, guildId);
  const resAdjust = adjustMemberBalance({
    gData,
    userId,
    tag,
    delta,
    type,
    note,
    actor: 'Dashboard',
  });
  if (!resAdjust.ok) {
    res.status(400).json({ error: resAdjust.reason });
    return;
  }
  saveStore(store);
  triggerAutoPushIfEnabled();
  pushLog('payment', `Saldo ${resAdjust.wallet.tag} (${type})`, `${delta > 0 ? '+' : ''}Rp ${delta.toLocaleString('id-ID')}`);
  res.json({ ok: true, wallet: resAdjust.wallet, entry: resAdjust.entry, ...serializeStoreProPayload(guildId) });
});

app.post('/api/bot/store-pro/reseller', (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const guildId = resolveStoreGuildId(body.guildId);
  if (!guildId) {
    res.status(400).json({ error: 'Guild ID tidak ditemukan.' });
    return;
  }
  const userId = isSnowflakeOrEmpty(body.userId);
  if (!userId) {
    res.status(400).json({ error: 'User ID Discord tidak valid.' });
    return;
  }
  const tag = typeof body.tag === 'string' && body.tag.trim() ? body.tag.trim().slice(0, 64) : userId;
  const isReseller = Boolean(body.isReseller);
  const gData = ensureGuildData(store, guildId);
  const wallet = toggleMemberReseller(gData, userId, tag, isReseller);
  saveStore(store);
  triggerAutoPushIfEnabled();
  pushLog('system', `Status Reseller ${wallet.tag}: ${isReseller ? 'AKTIF' : 'NONAKTIF'}`, guildId);
  res.json({ ok: true, wallet, ...serializeStoreProPayload(guildId) });
});

app.post('/api/bot/store-pro/notif-panel', async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const guildId = resolveStoreGuildId(body.guildId);
  if (!guildId) {
    res.status(400).json({ error: 'Guild ID tidak ditemukan.' });
    return;
  }
  if (!client || botState !== 'online') {
    res.status(503).json({ error: 'Bot Discord belum online.' });
    return;
  }
  const guild = client.guilds.cache.get(guildId);
  if (!guild) {
    res.status(404).json({ error: 'Server Discord tidak ditemukan.' });
    return;
  }
  const gData = ensureGuildData(store, guildId);
  const cfg = ensureStoreProConfig(gData);
  const rawChannelId = typeof body.channelId === 'string' ? body.channelId : cfg.notifyChannelId;
  const channelId = isSnowflakeOrEmpty(rawChannelId);
  if (!channelId) {
    res.status(400).json({ error: 'Pilih channel notifikasi terlebih dahulu.' });
    return;
  }
  const channel = guild.channels.cache.get(channelId);
  if (!channel || channel.type !== ChannelType.GuildText) {
    res.status(400).json({ error: 'Channel notifikasi bukan text channel yang valid.' });
    return;
  }
  try {
    const sent = await channel.send(buildNotifPanelPayload(guild.name));
    cfg.notifyChannelId = channelId;
    saveStore(store);
    triggerAutoPushIfEnabled();
    pushLog('system', `Panel Notif Restock/Promo dikirim ke #${channel.name}`, sent.id);
    res.json({ ok: true, messageId: sent.id, ...serializeStoreProPayload(guildId) });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gagal mengirim panel notifikasi.';
    res.status(500).json({ error: msg });
  }
});

app.post('/api/bot/store-pro/restock', async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const guildId = resolveStoreGuildId(body.guildId);
  if (!guildId) {
    res.status(400).json({ error: 'Guild ID tidak ditemukan.' });
    return;
  }
  if (!client || botState !== 'online') {
    res.status(503).json({ error: 'Bot Discord belum online.' });
    return;
  }
  const guild = client.guilds.cache.get(guildId);
  if (!guild) {
    res.status(404).json({ error: 'Server Discord tidak ditemukan.' });
    return;
  }
  const product = typeof body.product === 'string' ? body.product.trim().slice(0, 120) : '';
  if (!product) {
    res.status(400).json({ error: 'Nama produk restock wajib diisi.' });
    return;
  }
  const note = typeof body.note === 'string' ? body.note.trim().slice(0, 400) : '';
  const gData = ensureGuildData(store, guildId);
  const cfg = ensureStoreProConfig(gData);
  const rawChannelId = typeof body.channelId === 'string' ? body.channelId : cfg.notifyChannelId;
  const channelId = isSnowflakeOrEmpty(rawChannelId);
  if (!channelId) {
    res.status(400).json({ error: 'Pilih channel notifikasi restock terlebih dahulu.' });
    return;
  }
  const channel = guild.channels.cache.get(channelId);
  if (!channel || channel.type !== ChannelType.GuildText) {
    res.status(400).json({ error: 'Channel notifikasi bukan text channel yang valid.' });
    return;
  }
  try {
    const sent = await channel.send(
      buildRestockMessagePayload({
        storeName: store.settings.storeName || guild.name,
        product,
        note,
        roleId: cfg.restockRoleId || undefined,
      })
    );
    cfg.notifyChannelId = channelId;
    cfg.lastRestockAt = Date.now();
    saveStore(store);
    triggerAutoPushIfEnabled();
    pushLog('system', `Restock dikirim: ${product}`, `#${channel.name}`);
    res.json({ ok: true, messageId: sent.id, ...serializeStoreProPayload(guildId) });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gagal mengirim pengumuman restock.';
    res.status(500).json({ error: msg });
  }
});

let selfPingTimer: ReturnType<typeof setInterval> | null = null;
let voiceXpTimer: ReturnType<typeof setInterval> | null = null;
let giveawayTimer: ReturnType<typeof setInterval> | null = null;
let opsTimer: ReturnType<typeof setInterval> | null = null;

function startOpsLoop(): void {
  if (opsTimer) clearInterval(opsTimer);
  opsTimer = setInterval(() => {
    void runFlashSalesTick({
      client,
      store,
      onLog: (cat, title, detail) => pushLog(cat, title, detail),
    }).catch(() => undefined);
    try {
      const created = runScheduledBackupTick(store);
      if (created) {
        pushLog('backup', `Auto-backup tersimpan: ${created.name}`, `${Math.round(created.sizeBytes / 1024)} KB`);
      }
    } catch {
      // Ignore transient backup error
    }
    if (client && botState === 'online') {
      void runTicketRemindersTick({
        client,
        store,
        onLog: (cat, title, detail) => pushLog(cat, title, detail),
      }).catch(() => undefined);
    }
  }, 60 * 1000);
  if (typeof (opsTimer as { unref?: () => void }).unref === 'function') {
    (opsTimer as { unref: () => void }).unref();
  }
}

function startGiveawayLoop(): void {
  if (giveawayTimer) clearInterval(giveawayTimer);
  giveawayTimer = setInterval(() => {
    if (!client || botState !== 'online') return;
    void runDueGiveawaysTick(client, runtimeCtx).catch(() => undefined);
  }, 15 * 1000);
  if (typeof (giveawayTimer as { unref?: () => void }).unref === 'function') {
    (giveawayTimer as { unref: () => void }).unref();
  }
}

function startVoiceXpLoop(): void {
  if (voiceXpTimer) clearInterval(voiceXpTimer);
  voiceXpTimer = setInterval(() => {
    if (!client || botState !== 'online') return;
    void runVoiceXpTick(client, runtimeCtx).catch(() => undefined);
  }, 60 * 1000);
  if (typeof (voiceXpTimer as { unref?: () => void }).unref === 'function') {
    (voiceXpTimer as { unref: () => void }).unref();
  }
}

function startSelfKeepAliveLoop(): void {
  if (selfPingTimer) clearInterval(selfPingTimer);
  selfPingTimer = setInterval(async () => {
    if (!store.settings.autoKeepAlivePing) return;
    const rawUrl = (process.env.APP_URL ?? '').trim();
    if (!rawUrl) return;
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return;
      const healthUrl = `${parsed.origin}/health`;
      await fetch(healthUrl, { method: 'GET', signal: AbortSignal.timeout(5000) });
    } catch {
      // Ignore transient self-ping network errors
    }
  }, 4 * 60 * 1000);
}

async function bootstrap(): Promise<void> {
  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const httpServer = app.listen(PORT, '0.0.0.0', () => {
    pushLog('system', `Keep-alive server aktif di port ${PORT}`, 'Siap menerima health check 24/7');
    startSelfKeepAliveLoop();
    startVoiceXpLoop();
    startGiveawayLoop();
    startOpsLoop();
    void startDiscordBot(false);
  });

  const shutdown = async () => {
    if (selfPingTimer) clearInterval(selfPingTimer);
    if (voiceXpTimer) clearInterval(voiceXpTimer);
    if (giveawayTimer) clearInterval(giveawayTimer);
    if (opsTimer) clearInterval(opsTimer);
    await destroyDiscordClient();
    httpServer.close(() => process.exit(0));
  };

  process.on('SIGTERM', () => {
    void shutdown();
  });
  process.on('SIGINT', () => {
    void shutdown();
  });
}

void bootstrap();
