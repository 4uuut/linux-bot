import crypto from 'node:crypto';
import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelSelectMenuBuilder,
  ChannelType,
  ContainerBuilder,
  EmbedBuilder,
  MediaGalleryBuilder,
  MessageFlags,
  ModalBuilder,
  PermissionFlagsBits,
  RoleSelectMenuBuilder,
  SectionBuilder,
  SeparatorBuilder,
  SeparatorSpacingSize,
  StringSelectMenuBuilder,
  TextDisplayBuilder,
  TextInputBuilder,
  TextInputStyle,
  ThumbnailBuilder,
} from 'discord.js';
import type {
  ButtonInteraction,
  ChannelSelectMenuInteraction,
  ChatInputCommandInteraction,
  Client,
  Guild,
  GuildMember,
  Interaction,
  Message,
  ModalSubmitInteraction,
  RoleSelectMenuInteraction,
  StringSelectMenuInteraction,
  TextBasedChannel,
} from 'discord.js';
import { ensureGuildData, saveStore } from './store.ts';
import type { PersistedStore } from './store.ts';
import {
  checkUserSecurityGate,
  openClaimTicketChannel,
} from './ops.ts';
import {
  adjustMemberBalance,
  autoScaffoldStoreChannels,
  buildDynamicQrisPayload,
  buildNotifPanelPayload,
  buildOrderQueueEmbed,
  buildRestockMessagePayload,
  buildRobuxTaxEmbed,
  calculateRobuxTax,
  computeOrderQueueSnapshot,
  createDynamicQrisAttachment,
  ensureMemberWallet,
  ensureStoreProConfig,
  renderDynamicQrisCardBuffer,
  toggleMemberReseller,
} from './storePro.ts';
import {
  evaluateAutoModMessage,
  resolveEscalatedPunishment,
} from './automod.ts';
import {
  formatStructureSummary,
  scanGuildStructure,
} from './guildScanner.ts';
import {
  buildMusicControlRows,
  buildNowPlayingEmbed,
  buildQueueEmbed,
  buildStartedPlayingEmbed,
  controlMusic,
  enqueueAndPlayTracks,
  getMusicSnapshot,
  isVoiceChannelValid,
  joinGuildVoiceChannel,
  leaveGuildVoice,
  playVoiceTestTone,
  resolveMusicTracks,
} from './music.ts';
import {
  fetchCachedImageAttachment,
  formatRupiah,
  formatWibDate,
  generateTicketCode,
  isAllowedDiscordCdnUrl,
  isBotAdmin,
  isBotModerator,
  isSafeHttpsUrl,
  memberHasRole,
  renderWelcomeBannerBuffer,
  resolveCustomEmojiShortcodes,
  resolveImageOrPinterestUrl,
} from './utils.ts';
import type {
  ActiveTicket,
  AutoModRuleKey,
  GuildViennaData,
  LogCategory,
  ManualProduct,
  ModCase,
  PunishmentType,
  QrisInvoice,
  PromoCode,
  TicketType,
  TranscriptEntry,
  VouchEntry,
} from '../src/types.ts';
import {
  MAX_TRANSCRIPTS_PER_GUILD,
  MAX_VOUCHES_PER_GUILD,
  buildSalesSummaryEmbed,
  buildVouchEmbed,
  buildVouchPromptRow,
  computeSalesSummary,
  ensureStoreStatus,
  formatTicketTranscript,
  renderPurchaseWelcomeMessage,
} from './storeSuite.ts';
import type { TranscriptMessageLike } from './storeSuite.ts';
import {
  MAX_PROMO_CODES_PER_GUILD,
  applyPromoCodeToInvoice,
  awardLoyaltyForPaidInvoice,
  buildLoyaltyTopEmbed,
  buildPromoCardEmbed,
  ensurePromoConfig,
  evaluatePromoForInvoice,
  getTierEmoji,
  isValidPromoCodeFormat,
  normalizePromoCode,
  recordPromoAnnouncement,
  renderFollowUpMessage,
  resolveCustomerTier,
  syncPromoAnnouncementMessages,
} from './promo.ts';
import {
  adjustMemberXpOrPoints,
  assignEligibleLevelRoles,
  awardMessageXp,
  awardReactionXp,
  awardVoiceXp,
  buildLevelInfoEmbed,
  buildLevelLeaderboardEmbed,
  buildLevelProfileEmbed,
  buildLevelUpEmbed,
  ensureLevelProfile,
  ensureLevelRewardRoles,
  ensureLevelingData,
  isImageAttachmentMessage,
  postLevelLogEmbed,
  redeemShopReward,
} from './leveling.ts';
import {
  MAX_GIVEAWAYS_PER_GUILD,
  buildGiveawayButtons,
  buildGiveawayEmbed,
  computeWinOddsPct,
  createGiveawayRecord,
  ensureGiveaways,
  evaluateGiveawayEntry,
  finalizeGiveaway,
  getTotalTickets,
  registerGiveawayEntry,
} from './giveaway.ts';

interface RuntimeContext {
  getStore: () => PersistedStore;
  setStore: (next: PersistedStore) => void;
  pushLog: (type: LogCategory, summary: string, detail: string) => void;
  getUptimeString: () => string;
}

interface TicketWizardDraft {
  userId: string;
  guildId: string;
  panelChannelId: string;
  panelTitle: string;
  panelDescription: string;
  purchaseCategoryId: string;
  reportCategoryId: string;
  questionCategoryId: string;
  memberRoleId: string;
  purchaseLogChannelId: string;
  expiresAt: number;
}

interface PreviewDraft {
  kind: 'announcement' | 'pricelist';
  userId: string;
  guildId: string;
  channelId: string;
  title: string;
  description: string;
  imageInput: string;
  resolvedImageUrl: string | null;
  sourceUrl: string | null;
  accentColor: string;
  footer: string;
  expiresAt: number;
}

const ticketWizards = new Map<string, TicketWizardDraft>();
const previewDrafts = new Map<string, PreviewDraft>();
const pendingProofUploads = new Map<string, { invoiceId: string; guildId: string; channelId: string; userId: string }>();
const inviteCache = new Map<string, Map<string, number>>();
const spamWindow = new Map<string, number[]>();
const processedMessageIds = new Map<string, number>();
const processedMusicCommands = new Map<string, number>();
const processedInteractionIds = new Map<string, number>();
const processedMemberAddKeys = new Map<string, number>();
const memberAddInFlightKeys = new Set<string>();
const ticketCreateInFlight = new Set<string>();
const recentTicketCreatedAt = new Map<string, number>();
const qrisSendInFlight = new Map<string, Promise<QrisInvoice>>();
const recentQrisSentAt = new Map<string, { invoiceId: string; sentAt: number }>();
const proofSubmitInFlight = new Map<string, Promise<void>>();
const recentProofByTrigger = new Map<string, number>();
const invoiceApproveInFlight = new Set<string>();
const ticketCloseInFlight = new Set<string>();
const inviteProcessingLocks = new Map<string, Promise<void>>();

const DAY_MS = 24 * 60 * 60 * 1000;

function markProcessedOnce(cache: Map<string, number>, key: string, ttlMs: number): boolean {
  const now = Date.now();
  const existing = cache.get(key);
  if (existing && existing > now) {
    return false;
  }
  if (cache.size > 500) {
    for (const [entryKey, expiresAt] of cache.entries()) {
      if (expiresAt <= now) {
        cache.delete(entryKey);
      }
    }
  }
  cache.set(key, now + ttlMs);
  return true;
}

async function withInviteProcessingLock(guildId: string, fn: () => Promise<void>): Promise<void> {
  const prev = inviteProcessingLocks.get(guildId) ?? Promise.resolve();
  const next = prev.catch(() => undefined).then(fn);
  inviteProcessingLocks.set(guildId, next);
  try {
    await next;
  } finally {
    if (inviteProcessingLocks.get(guildId) === next) {
      inviteProcessingLocks.delete(guildId);
    }
  }
}

function formatBoldWelcomeLines(text: string): string {
  return text
    .split('\n')
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return '';
      return trimmed.includes('**') ? trimmed : `**${trimmed}**`;
    })
    .filter(Boolean)
    .join('\n');
}

function parseHexColor(hex: string, fallback = 0x4f46e5): number {
  const clean = hex.replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return fallback;
  return Number.parseInt(clean, 16);
}

type InteractionClaimResult = 'deferred' | 'not_deferred' | 'claimed_by_other';

function isInteractionClaimConflict(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = (err as { code?: unknown }).code;
  return code === 40060 || code === 10062;
}

async function deferEphemeralClaim(interaction: ButtonInteraction): Promise<InteractionClaimResult> {
  const candidate = interaction as unknown as {
    deferred?: boolean;
    replied?: boolean;
    deferReply?: (opts: { flags: number }) => Promise<unknown>;
  };
  if (candidate.deferred) return 'deferred';
  if (candidate.replied || typeof candidate.deferReply !== 'function') {
    return 'not_deferred';
  }
  try {
    await candidate.deferReply({ flags: MessageFlags.Ephemeral });
    return 'deferred';
  } catch (err) {
    if (isInteractionClaimConflict(err)) {
      return 'claimed_by_other';
    }
    return 'not_deferred';
  }
}

async function deferPublicClaim(interaction: ButtonInteraction): Promise<InteractionClaimResult> {
  const candidate = interaction as unknown as {
    deferred?: boolean;
    replied?: boolean;
    deferReply?: (opts?: Record<string, unknown>) => Promise<unknown>;
  };
  if (candidate.deferred) return 'deferred';
  if (candidate.replied || typeof candidate.deferReply !== 'function') {
    return 'not_deferred';
  }
  try {
    await candidate.deferReply();
    return 'deferred';
  } catch (err) {
    if (isInteractionClaimConflict(err)) {
      return 'claimed_by_other';
    }
    return 'not_deferred';
  }
}

async function replyOrEditSafe(
  interaction: ButtonInteraction,
  payload: Record<string, unknown>,
  wasDeferred = false
): Promise<void> {
  const candidate = interaction as unknown as {
    deferred?: boolean;
    replied?: boolean;
    reply: (opts: Record<string, unknown>) => Promise<unknown>;
    editReply?: (opts: Record<string, unknown>) => Promise<unknown>;
    followUp?: (opts: Record<string, unknown>) => Promise<unknown>;
  };
  const isDeferred = wasDeferred || Boolean(candidate.deferred);
  if (isDeferred && !candidate.replied && typeof candidate.editReply === 'function') {
    const editPayload = { ...payload };
    if (typeof editPayload.flags === 'number') {
      const cleanedFlags = editPayload.flags & ~MessageFlags.Ephemeral;
      if (cleanedFlags > 0) {
        editPayload.flags = cleanedFlags;
      } else {
        delete editPayload.flags;
      }
    }
    await candidate.editReply(editPayload);
    return;
  }
  if (candidate.replied && typeof candidate.followUp === 'function') {
    await candidate.followUp(payload);
    return;
  }
  await candidate.reply(payload);
}

function parseTicketButtonType(customId: string): TicketType | null {
  if (customId === 'vienna_ticket_buy' || customId === 'vienna_pricelist_buy' || customId.startsWith('vienna_pricelist_buy:')) {
    return 'purchase';
  }
  if (customId === 'vienna_ticket_report') return 'report';
  if (customId === 'vienna_ticket_ask') return 'question';
  if (customId.startsWith('ticket:create:')) {
    const parts = customId.split(':');
    const action = (parts[parts.length - 1] ?? '').toLowerCase();
    if (action === 'order' || action === 'buy' || action === 'purchase') return 'purchase';
    if (action === 'report') return 'report';
    if (action === 'ask' || action === 'question') return 'question';
  }
  return null;
}

const TICKET_CHANNEL_NAME_RE = /^(purchase|report|question)-([a-z0-9]{1,20})-([a-z0-9]{4,8})$/i;

export function parseTicketChannelName(
  name: string
): { type: TicketType; slug: string; code: string } | null {
  const match = name.trim().match(TICKET_CHANNEL_NAME_RE);
  if (!match) return null;
  const rawType = match[1].toLowerCase();
  const type: TicketType =
    rawType === 'purchase' ? 'purchase' : rawType === 'report' ? 'report' : 'question';
  return {
    type,
    slug: match[2].toLowerCase(),
    code: match[3],
  };
}

export function getExpectedTicketCategoryId(gData: GuildViennaData, type: TicketType): string {
  return (
    type === 'purchase'
      ? gData.ticket.purchaseCategoryId
      : type === 'report'
        ? gData.ticket.reportCategoryId
        : gData.ticket.questionCategoryId
  ).trim();
}

export function syncActiveTicketsWithDiscord(
  guild: Guild,
  gData: GuildViennaData
): boolean {
  const cache = guild.channels?.cache;
  if (!cache || typeof cache.values !== 'function') return false;

  const liveChannels = Array.from(cache.values());
  if (liveChannels.length === 0) return false;

  const liveById = new Map<string, { id: string; name: string; type: number; parentId: string | null; createdTimestamp: number }>();
  for (const ch of liveChannels) {
    const candidate = ch as unknown as {
      id?: string;
      name?: string;
      type?: number;
      parentId?: string | null;
      createdTimestamp?: number;
    };
    if (!candidate.id || !candidate.name) continue;
    liveById.set(candidate.id, {
      id: candidate.id,
      name: candidate.name,
      type: candidate.type ?? -1,
      parentId: candidate.parentId ?? null,
      createdTimestamp: candidate.createdTimestamp ?? 0,
    });
  }

  let changed = false;
  const existingByChannelId = new Map<string, ActiveTicket>();
  const kept: ActiveTicket[] = [];
  for (const entry of gData.activeTickets) {
    const live = liveById.get(entry.channelId);
    if (!live) {
      changed = true;
      continue;
    }
    const expectedParentId = getExpectedTicketCategoryId(gData, entry.type);
    const hasValidExpectedParent = Boolean(expectedParentId && liveById.has(expectedParentId));
    const inExpectedCategory = !hasValidExpectedParent || live.parentId === expectedParentId;
    if (entry.parentId !== live.parentId || entry.inExpectedCategory !== inExpectedCategory) {
      entry.parentId = live.parentId;
      entry.inExpectedCategory = inExpectedCategory;
      changed = true;
    }
    existingByChannelId.set(entry.channelId, entry);
    kept.push(entry);
  }

  for (const live of liveById.values()) {
    if (live.type !== ChannelType.GuildText) continue;
    if (existingByChannelId.has(live.id)) continue;
    const parsed = parseTicketChannelName(live.name);
    if (!parsed) continue;
    const expectedParentId = getExpectedTicketCategoryId(gData, parsed.type);
    const hasValidExpectedParent = Boolean(expectedParentId && liveById.has(expectedParentId));
    const inExpectedCategory = !hasValidExpectedParent || live.parentId === expectedParentId;
    kept.push({
      code: parsed.code,
      channelId: live.id,
      userId: '',
      username: parsed.slug,
      type: parsed.type,
      parentId: live.parentId,
      inExpectedCategory,
      createdAt: live.createdTimestamp || Date.now(),
    });
    changed = true;
  }

  if (changed) {
    kept.sort((a, b) => b.createdAt - a.createdAt);
    gData.activeTickets = kept;
  }
  return changed;
}

export async function cleanupDuplicateOrphanTicketChannel(
  guild: Guild,
  gData: GuildViennaData,
  candidate: {
    id: string;
    name: string;
    type?: number;
    parentId?: string | null;
    createdTimestamp?: number;
    delete?: (reason?: string) => Promise<unknown>;
  },
  ctx: Pick<RuntimeContext, 'pushLog' | 'getStore'>
): Promise<string[]> {
  if (candidate.type !== undefined && candidate.type !== ChannelType.GuildText) return [];
  const parsed = parseTicketChannelName(candidate.name);
  if (!parsed) return [];

  const expectedParentId = getExpectedTicketCategoryId(gData, parsed.type);
  const cache = guild.channels?.cache;
  if (!expectedParentId || !cache || typeof cache.values !== 'function') return [];
  if (!cache.has(expectedParentId)) return [];

  const candidateParentId = candidate.parentId ?? null;
  const candidateTs = candidate.createdTimestamp ?? Date.now();
  const samePrefix = `${parsed.type}-${parsed.slug}-`.toLowerCase();
  const deletedIds: string[] = [];

  const siblings = Array.from(cache.values()) as Array<{
    id: string;
    name: string;
    type?: number;
    parentId?: string | null;
    createdTimestamp?: number;
    delete?: (reason?: string) => Promise<unknown>;
  }>;

  if (candidateParentId === expectedParentId) {
    // Candidate is in the configured category: delete any recent stray duplicate outside it.
    for (const sib of siblings) {
      if (sib.id === candidate.id) continue;
      if (sib.type !== undefined && sib.type !== ChannelType.GuildText) continue;
      if (!sib.name.toLowerCase().startsWith(samePrefix)) continue;
      if ((sib.parentId ?? null) === expectedParentId) continue;
      const sibTs = sib.createdTimestamp ?? 0;
      if (sibTs > 0 && Math.abs(candidateTs - sibTs) > 30_000) continue;
      if (typeof sib.delete === 'function') {
        await sib.delete('Auto-cleanup: tiket duplikat di luar kategori').catch(() => undefined);
      }
      gData.activeTickets = gData.activeTickets.filter((t) => t.channelId !== sib.id);
      deletedIds.push(sib.id);
      ctx.pushLog('ticket', `Tiket duplikat #${sib.name} dihapus`, 'Berada di luar kategori tiket');
    }
    if (deletedIds.length > 0) {
      saveStore(ctx.getStore());
    }
    return deletedIds;
  }

  // Candidate is outside the configured category: delete it if a valid sibling exists inside.
  const hasValidSiblingInside = siblings.some((sib) => {
    if (sib.id === candidate.id) return false;
    if (sib.type !== undefined && sib.type !== ChannelType.GuildText) return false;
    if (!sib.name.toLowerCase().startsWith(samePrefix)) return false;
    if ((sib.parentId ?? null) !== expectedParentId) return false;
    const sibTs = sib.createdTimestamp ?? 0;
    return sibTs === 0 || Math.abs(candidateTs - sibTs) <= 30_000;
  });

  if (hasValidSiblingInside) {
    if (typeof candidate.delete === 'function') {
      await candidate.delete('Auto-cleanup: tiket duplikat di luar kategori').catch(() => undefined);
    }
    gData.activeTickets = gData.activeTickets.filter((t) => t.channelId !== candidate.id);
    deletedIds.push(candidate.id);
    saveStore(ctx.getStore());
    ctx.pushLog('ticket', `Tiket duplikat #${candidate.name} dihapus`, 'Berada di luar kategori tiket');
  }
  return deletedIds;
}

interface ExtractedPricelistInfo {
  name: string | null;
  price: number;
  matchedProduct: ManualProduct | null;
}

function extractPricelistInfo(interaction: ButtonInteraction, gData: GuildViennaData): ExtractedPricelistInfo {
  if (interaction.customId.startsWith('vienna_pricelist_buy:')) {
    const productId = interaction.customId.slice('vienna_pricelist_buy:'.length).trim();
    const byId = gData.products.find((p) => p.id === productId || p.code.toUpperCase() === productId.toUpperCase());
    if (byId) {
      return { name: byId.name, price: byId.price, matchedProduct: byId };
    }
  }

  const msg = interaction.message as unknown as { components?: unknown[] } | null | undefined;
  if (!msg || !Array.isArray(msg.components)) {
    return { name: null, price: 0, matchedProduct: null };
  }

  const collectTexts = (nodes: unknown[], out: string[] = []): string[] => {
    for (const node of nodes) {
      if (!node || typeof node !== 'object') continue;
      const obj = node as { content?: unknown; components?: unknown[] };
      if (typeof obj.content === 'string' && obj.content.trim()) {
        out.push(obj.content);
      }
      if (Array.isArray(obj.components)) {
        collectTexts(obj.components, out);
      }
    }
    return out;
  };

  const allText = collectTexts(msg.components).join('\n');
  if (!allText.trim()) {
    return { name: null, price: 0, matchedProduct: null };
  }

  const firstLine = allText
    .split(/\r?\n/)
    .map((line) => line.replace(/^#{1,6}\s*/, '').replace(/[*_`~]/g, '').trim())
    .find(Boolean);
  const name = firstLine ? firstLine.slice(0, 80) : null;

  const priceMatch = allText.match(/Rp\.?\s*([\d.,]+)/i);
  const parsedPrice = priceMatch ? Number.parseInt(priceMatch[1].replace(/[^\d]/g, ''), 10) : 0;
  const price = Number.isFinite(parsedPrice) && parsedPrice > 0 ? parsedPrice : 0;

  const normalizeTokens = (value: string): string =>
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .sort()
      .join(' ');

  const codeInText =
    allText.match(/kode\s*(?:produk)?\s*[:`]\s*`?([a-z0-9_-]{2,24})`?/i)?.[1] ??
    allText.match(/\[([a-z0-9_-]{2,24})\]/i)?.[1] ??
    '';

  const matchedProduct =
    (codeInText
      ? gData.products.find((p) => p.code.toUpperCase() === codeInText.toUpperCase())
      : undefined) ??
    (name
      ? gData.products.find((p) => p.name.trim().toLowerCase() === name.toLowerCase()) ??
        gData.products.find((p) => normalizeTokens(p.name) === normalizeTokens(name))
      : undefined) ??
    null;

  return {
    name: matchedProduct?.name ?? name,
    price: matchedProduct?.price ?? price,
    matchedProduct,
  };
}

export function buildTextContainer({
  title,
  description,
  accentColor,
  imageUrl,
  imageDescription,
  imageFirst = false,
  footer,
  actionRows = [],
}: {
  title?: string;
  description?: string;
  accentColor?: number | null;
  imageUrl?: string | null;
  imageDescription?: string;
  imageFirst?: boolean;
  footer?: string | null;
  actionRows?: ActionRowBuilder<ButtonBuilder | StringSelectMenuBuilder>[];
}): ContainerBuilder {
  const container = new ContainerBuilder();
  if (accentColor !== null && accentColor !== undefined) {
    container.setAccentColor(accentColor);
  }
  if (imageUrl && imageFirst) {
    container.addMediaGalleryComponents(
      new MediaGalleryBuilder().addItems({
        media: { url: imageUrl },
        ...(imageDescription ? { description: imageDescription } : {}),
      })
    );
  }
  if (title) {
    container.addTextDisplayComponents(new TextDisplayBuilder().setContent(`## ${title}`));
    container.addSeparatorComponents(
      new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small)
    );
  }
  if (description) {
    container.addTextDisplayComponents(new TextDisplayBuilder().setContent(description));
  }
  if (imageUrl && !imageFirst) {
    container.addMediaGalleryComponents(
      new MediaGalleryBuilder().addItems({
        media: { url: imageUrl },
        ...(imageDescription ? { description: imageDescription } : {}),
      })
    );
  }
  if (actionRows.length > 0) {
    container.addSeparatorComponents(
      new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small)
    );
    container.addActionRowComponents(...actionRows);
  }
  if (footer) {
    container.addSeparatorComponents(
      new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small)
    );
    container.addTextDisplayComponents(new TextDisplayBuilder().setContent(`-# ${footer}`));
  }
  return container;
}

export function renderWelcomeText(template: string, member: { id: string; user: { username: string }; guild: { name: string } }): string {
  return template
    .replace(/\{user\}/g, `<@${member.id}>`)
    .replace(/\{username\}/g, member.user.username)
    .replace(/\{server\}/g, member.guild.name);
}

export function renderInviterText(
  template: string,
  member: { id: string; guild?: { name: string } },
  inviterId: string | null,
  totalInvites: number
): string {
  const serverName = member.guild?.name ?? 'Server';
  const inviterText = inviterId ? `<@${inviterId}>` : 'tidak diketahui';
  return template
    .replace(/\{user\}/g, `<@${member.id}>`)
    .replace(/\{userinvite\}|\{inviter\}/g, inviterText)
    .replace(/\{total\}|\{invites\}/g, String(totalInvites))
    .replace(/\{SERVER\}/g, serverName.toUpperCase())
    .replace(/\{server\}/g, serverName);
}

export async function notifySellerNewOrderDm(params: {
  client: Client;
  recipientUserId: string;
  guildId: string;
  guildName: string;
  channelId: string;
  ticketCode: string;
  buyerId: string;
  buyerTag: string;
  productLabel: string;
  amount: number;
}): Promise<boolean> {
  const {
    client,
    recipientUserId,
    guildId,
    guildName,
    channelId,
    ticketCode,
    buyerId,
    buyerTag,
    productLabel,
    amount,
  } = params;
  if (!recipientUserId || typeof client.users?.fetch !== 'function') return false;
  try {
    const recipient = await client.users.fetch(recipientUserId);
    if (!recipient || typeof recipient.send !== 'function') return false;
    const ticketUrl = `https://discord.com/channels/${guildId}/${channelId}`;
    const embed = new EmbedBuilder()
      .setColor(0x10b981)
      .setTitle(`🛒 Pembelian Baru • #${ticketCode}`)
      .setDescription(
        `Ada pembelian baru di **${guildName}**!\nSilakan segera cek tiket pembelian untuk memproses pesanan ini.`
      )
      .addFields(
        { name: 'Produk', value: productLabel || `Order #${ticketCode}`, inline: true },
        {
          name: 'Nominal',
          value: amount > 0 ? formatRupiah(amount) : 'Cek di tiket',
          inline: true,
        },
        { name: 'Pembeli', value: `<@${buyerId}> (${buyerTag})`, inline: false },
        { name: 'Tiket', value: `<#${channelId}>\n${ticketUrl}`, inline: false }
      )
      .setFooter({ text: `${guildName} • Notifikasi Pembelian Baru` })
      .setTimestamp();
    await recipient.send({
      content: `🛒 Ada pembelian baru **${productLabel || `#${ticketCode}`}** — silakan cek tiket: ${ticketUrl}`,
      embeds: [embed],
      allowedMentions: { parse: [] },
    });
    return true;
  } catch {
    // Ignore closed DMs or missing permissions so ticket flow stays smooth
    return false;
  }
}

export function buildPurchaseLogCard(params: {
  title: string;
  body: string;
  imageUrl?: string | null;
  storeName: string;
  footer?: string | null;
}): ContainerBuilder {
  return buildTextContainer({
    title: params.title,
    description: params.body,
    imageUrl: params.imageUrl ?? null,
    imageDescription: `${params.storeName} Purchase Log`,
    footer: params.footer ?? null,
  });
}

async function sendPurchaseLogMessage(params: {
  client: Client;
  guild: Guild;
  store: PersistedStore;
  gData: GuildViennaData;
  channelId: string;
  ticketCode: string;
  buyerId?: string | null;
  product: string;
  amount: number;
  timestamp: number;
}): Promise<{ id: string; channelId: string } | null> {
  const { client, guild, store, gData, channelId, ticketCode, buyerId, product, amount, timestamp } = params;
  if (!channelId) return null;
  const logCh =
    guild.channels.cache.get(channelId) ??
    (await guild.channels.fetch(channelId).catch(() => null));
  if (!logCh || !logCh.isTextBased()) return null;

  const applyPlaceholders = (tpl: string) =>
    tpl
      .replace(/\{store\}/g, store.settings.storeName)
      .replace(/\{ticket\}/g, ticketCode)
      .replace(/\{user\}/g, buyerId ? `<@${buyerId}>` : 'Buyer')
      .replace(/\{product\}/g, product)
      .replace(/\{amount\}/g, formatRupiah(amount))
      .replace(/\{date\}/g, formatWibDate(timestamp));

  const title = resolveCustomEmojiShortcodes(
    applyPlaceholders(store.settings.paymentLogTitleTemplate),
    client,
    guild
  ).text;
  const body = resolveCustomEmojiShortcodes(
    applyPlaceholders(store.settings.paymentLogBodyTemplate),
    client,
    guild
  ).text;
  const footer = resolveCustomEmojiShortcodes(
    applyPlaceholders(store.settings.paymentLogFooterTemplate),
    client,
    guild
  ).text;

  const files: AttachmentBuilder[] = [];
  let imageUrl: string | null = null;
  const logImgUrl = gData.paymentLogImageUrl || (process.env.PAYMENT_LOG_IMAGE_URL ?? '').trim();
  if (logImgUrl) {
    const att = await fetchCachedImageAttachment(logImgUrl, `paylog-${guild.id}`, 'payment-log');
    if (att) {
      files.push(att);
      imageUrl = `attachment://${att.name}`;
    } else if (isAllowedDiscordCdnUrl(logImgUrl)) {
      imageUrl = logImgUrl;
    }
  }

  const logCard = buildPurchaseLogCard({
    title,
    body,
    imageUrl,
    storeName: store.settings.storeName,
    footer: footer || null,
  });

  const sent = await logCh.send({
    components: [logCard],
    files,
    flags: MessageFlags.IsComponentsV2,
    allowedMentions: { users: buyerId ? [buyerId] : [], parse: [] },
  });
  return { id: sent.id, channelId: logCh.id };
}

const MUSIC_PREFIX_TRIGGERS = new Set([
  'join',
  'leave',
  'dc',
  'disconnect',
  'play',
  'p',
  'skip',
  's',
  'pause',
  'resume',
  'stop',
  'queue',
  'q',
  'np',
  'nowplaying',
  'vol',
  'volume',
  'loop',
  'shuffle',
  'autoplay',
  'ap',
  '247',
  '24/7',
  'stay',
]);

export function parseMusicPrefixCommand(
  content: string,
  configuredPrefix: string
): { prefixUsed: string; trigger: string; arg: string } | null {
  const trimmed = content.trim();
  if (!trimmed) return null;

  const candidates = Array.from(new Set([configuredPrefix, 'g!', 'G!'].filter(Boolean)));
  for (const cand of candidates) {
    const lowerCand = cand.toLowerCase();
    const isShorthand = lowerCand === 'g!';
    const matches = isShorthand ? trimmed.toLowerCase().startsWith(lowerCand) : trimmed.startsWith(cand);
    if (!matches) continue;
    const withoutPrefix = trimmed.slice(cand.length).trim();
    const match = withoutPrefix.match(/^([^\s]+)([\s\S]*)$/);
    if (!match) continue;
    const trigger = match[1].toLowerCase();
    if (!MUSIC_PREFIX_TRIGGERS.has(trigger)) continue;
    return {
      prefixUsed: isShorthand ? lowerCand : cand,
      trigger,
      arg: match[2].trim(),
    };
  }
  return null;
}

export function sanitizeSellerName(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '';
  return raw
    .replace(/@(everyone|here)/gi, '$1')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}

function formatSellerMentionOrName(sellerName?: string | null, sellerUserId?: string | null): string {
  const cleanName = sanitizeSellerName(sellerName);
  if (sellerUserId && /^\d{17,22}$/.test(sellerUserId)) {
    const cleanNoMention = cleanName.replace(/^<@!?(\d+)>$/, '').replace(/^@/, '').trim();
    if (!cleanNoMention || cleanNoMention === sellerUserId) {
      return `<@${sellerUserId}>`;
    }
    return `<@${sellerUserId}> (${cleanNoMention})`;
  }
  return cleanName;
}

export async function resolveSellerMember(
  guild: Guild,
  rawSellerName?: string | null,
  rawSellerUserId?: string | null
): Promise<{ userId: string | null; displayName: string }> {
  const cleanDisplay = sanitizeSellerName(rawSellerName);

  if (rawSellerUserId && /^\d{17,22}$/.test(rawSellerUserId.trim())) {
    const uid = rawSellerUserId.trim();
    const cached = guild.members?.cache?.get?.(uid);
    return {
      userId: uid,
      displayName: cleanDisplay || cached?.displayName || cached?.user?.username || uid,
    };
  }

  if (!cleanDisplay) {
    return { userId: null, displayName: '' };
  }

  const mentionMatch = cleanDisplay.match(/^<@!?(\d{17,22})>$/) ?? cleanDisplay.match(/^(\d{17,22})$/);
  if (mentionMatch) {
    const uid = mentionMatch[1];
    const cached = guild.members?.cache?.get?.(uid);
    return {
      userId: uid,
      displayName: cached?.displayName || cached?.user?.username || cleanDisplay,
    };
  }

  const needle = cleanDisplay.replace(/^@/, '').trim().toLowerCase();
  if (!needle || needle === 'everyone' || needle === 'here') {
    return { userId: null, displayName: cleanDisplay };
  }

  const matchesMember = (m: GuildMember): boolean => {
    const candidates = [
      m.user?.username,
      m.user?.tag,
      m.user?.globalName,
      m.displayName,
      m.nickname,
    ]
      .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
      .map((v) => v.trim().toLowerCase());
    return candidates.includes(needle);
  };

  const cachedMembers = guild.members?.cache;
  if (cachedMembers && typeof cachedMembers.find === 'function') {
    const hit = cachedMembers.find(matchesMember);
    if (hit) {
      return { userId: hit.id, displayName: cleanDisplay };
    }
  }

  if (guild.members && typeof guild.members.fetch === 'function') {
    try {
      const fetched = await guild.members.fetch({ query: cleanDisplay.replace(/^@/, '').trim(), limit: 5 });
      if (fetched && typeof fetched.find === 'function') {
        const exact = fetched.find(matchesMember);
        if (exact) {
          return { userId: exact.id, displayName: cleanDisplay };
        }
        if (fetched.size === 1) {
          const single = fetched.first();
          if (single) {
            return { userId: single.id, displayName: cleanDisplay };
          }
        }
      }
    } catch {
      // Ignore fetch errors (e.g. missing intent or rate limit) and fall back to display name only
    }
  }

  return { userId: null, displayName: cleanDisplay };
}

export function getEffectiveSellerRef(
  gData: GuildViennaData,
  ticket?: ActiveTicket | null,
  invoice?: QrisInvoice | null
): { sellerUserId?: string; sellerName?: string } | undefined {
  const fromTicketId = ticket?.sellerUserId?.trim();
  const fromInvId = invoice?.sellerUserId?.trim();
  if (fromTicketId || fromInvId) {
    return {
      sellerUserId: fromTicketId || fromInvId,
      sellerName: ticket?.sellerName || invoice?.sellerName,
    };
  }
  const prodId = invoice?.productId || ticket?.productId || '';
  const codeFromName = invoice?.product?.match(/\[([A-Za-z0-9_-]{2,24})\]\s*$/)?.[1] ?? '';
  const prodCode = (invoice?.productCode || ticket?.productCode || codeFromName).toUpperCase();
  const prod =
    (prodId ? gData.products.find((p) => p.id === prodId) : undefined) ??
    (prodCode ? gData.products.find((p) => p.code.toUpperCase() === prodCode) : undefined);
  if (prod?.sellerUserId || prod?.sellerName) {
    return {
      sellerUserId: prod.sellerUserId,
      sellerName: prod.sellerName,
    };
  }
  return undefined;
}

export function isTicketSellerOrAdmin(
  member: GuildMember | null,
  ticket: Pick<ActiveTicket, 'sellerUserId'> | undefined,
  gData: GuildViennaData
): boolean {
  if (isBotAdmin(member, gData)) return true;
  if (ticket?.sellerUserId && member?.id && ticket.sellerUserId === member.id) {
    return true;
  }
  return false;
}

async function approveInvoicePayment(params: {
  client: Client;
  guild: Guild;
  store: PersistedStore;
  gData: GuildViennaData;
  channel: { id: string; isTextBased: () => boolean; messages?: { fetch: (id: string) => Promise<{ edit: (payload: Record<string, unknown>) => Promise<unknown> }> } } | null;
  inv: QrisInvoice;
  approverId: string;
  approverTag: string;
  isSellerOnly: boolean;
  ctx: RuntimeContext;
}): Promise<{ content: string; closeRow: ActionRowBuilder<ButtonBuilder> }> {
  const { client, guild, store, gData, channel, inv, approverId, approverTag, isSellerOnly, ctx } = params;
  inv.status = 'paid';
  inv.updatedAt = Date.now();
  saveStore(store);

  const closeRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`vienna_ticket_close:${inv.ticketCode}`)
      .setLabel('Close Ticket')
      .setEmoji('🔒')
      .setStyle(ButtonStyle.Danger)
  );

  if (channel && channel.isTextBased() && channel.messages && typeof channel.messages.fetch === 'function') {
    if (inv.invoiceMessageId) {
      try {
        const invMsg = await channel.messages.fetch(inv.invoiceMessageId);
        const sellerLabel = formatSellerMentionOrName(inv.sellerName, inv.sellerUserId);
        const paidCard = new ContainerBuilder()
          .setAccentColor(0x16a34a)
          .addTextDisplayComponents(new TextDisplayBuilder().setContent('## ୨୧ PAYMENT CONFIRMED'))
          .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(
              [
                `**Barang:** ${inv.product}`,
                ...(sellerLabel ? [`**Penanggung Jawab:** ${sellerLabel}`] : []),
                ...(inv.appliedPromoCode
                  ? [`**Kode Promo:** \`${inv.appliedPromoCode}\` (-${formatRupiah(inv.discountAmount ?? 0)})`]
                  : []),
                `**Harga:** ${inv.amount > 0 ? formatRupiah(inv.amount) : 'Sesuai Order'}`,
                '**Status:** Berhasil (ACC)',
                `**Disetujui oleh:** <@${approverId}>`,
                `**Referensi:** \`${inv.id}\``,
              ].join('\n')
            )
          )
          .addActionRowComponents(closeRow)
          .addTextDisplayComponents(
            new TextDisplayBuilder().setContent('-# Guard Sistem Linux Store • Transaction Verified')
          );
        await invMsg.edit({
          components: [paidCard],
          attachments: [],
          flags: MessageFlags.IsComponentsV2,
          allowedMentions: { parse: [] },
        });
      } catch {
        // Ignore if original invoice message deleted
      }
    }

    if (inv.reviewMessageId) {
      try {
        const revMsg = await channel.messages.fetch(inv.reviewMessageId);
        const revEmbed = new EmbedBuilder()
          .setColor(0x16a34a)
          .setTitle(`Bukti Disetujui • #${inv.ticketCode}`)
          .setDescription(`Disetujui oleh <@${approverId}>`)
          .setTimestamp(inv.updatedAt);
        if (inv.proofUrl) revEmbed.setThumbnail(inv.proofUrl);
        await revMsg.edit({ embeds: [revEmbed], components: [closeRow] });
      } catch {
        // Ignore
      }
    }
  }

  const buyerId = inv.buyerId ?? inv.submittedById;
  const logChannelId = gData.ticket.purchaseLogChannelId || (process.env.PURCHASE_LOG_CHANNEL_ID ?? '').trim();
  if (logChannelId) {
    await sendPurchaseLogMessage({
      client,
      guild,
      store,
      gData,
      channelId: logChannelId,
      ticketCode: inv.ticketCode,
      buyerId,
      product: inv.product,
      amount: inv.amount,
      timestamp: inv.updatedAt,
    }).catch(() => undefined);
  }

  // Isolated post-ACC retention side effects: loyalty points, VIP role reward, and follow-up DM.
  // Wrapped in try/catch so promo/loyalty errors can never block or roll back payment ACC.
  try {
    const promoCfg = ensurePromoConfig(gData);
    let buyerTag: string | undefined;
    let buyerMember: GuildMember | null = null;
    if (buyerId && typeof guild.members?.fetch === 'function') {
      try {
        buyerMember = await guild.members.fetch(buyerId);
        buyerTag = buyerMember.user?.tag;
      } catch {
        buyerMember = null;
      }
    }

    const loyalty = awardLoyaltyForPaidInvoice(gData, inv, buyerTag);
    if (loyalty.shouldGrantVipRole && promoCfg.rewardRoleId && buyerId && buyerMember) {
      try {
        await buyerMember.roles.add(promoCfg.rewardRoleId, 'Reward Pelanggan Setia VIP');
        if (loyalty.profile) {
          loyalty.profile.vipGranted = true;
        }
        ctx.pushLog(
          'system',
          `Role VIP diberikan otomatis ke pelanggan`,
          `${buyerTag ?? buyerId} · total ${formatRupiah(loyalty.profile?.totalSpent ?? inv.amount)}`
        );
      } catch {
        // Non-blocking: role hierarchy or missing Manage Roles permission must not fail ACC.
      }
    }

    if (loyalty.awarded) {
      saveStore(store);
    }

    if (
      loyalty.awarded &&
      promoCfg.followUpEnabled &&
      buyerId &&
      typeof client.users?.fetch === 'function'
    ) {
      const now = Date.now();
      const nextPromo = (gData.promoCodes ?? []).find(
        (p) =>
          p.active &&
          (p.expiresAt === null || p.expiresAt > now) &&
          (p.maxUses === 0 || p.usedCount < p.maxUses)
      );
      const dmText = renderFollowUpMessage(promoCfg.followUpMessage, {
        serverName: guild.name,
        product: inv.product,
        ticketCode: inv.ticketCode,
        pointsEarned: loyalty.pointsEarned,
        totalPoints: loyalty.profile?.points ?? loyalty.pointsEarned,
        tier: loyalty.tier,
        activePromoCode: nextPromo?.code,
      });
      client.users
        .fetch(buyerId)
        .then((u) => u.send({ content: dmText, allowedMentions: { parse: [] } }))
        .catch(() => undefined);
    }
  } catch {
    // Keep ACC flow strictly isolated from promo/retention failures.
  }

  const roleLabel = isSellerOnly ? 'Penanggung Jawab' : 'Admin';
  ctx.pushLog(
    'payment',
    `Pembayaran disetujui (#${inv.ticketCode}) oleh ${roleLabel}`,
    `${approverTag} · ${inv.product} · ${formatRupiah(inv.amount)}`
  );

  return {
    content: `✅ Produk / Pembayaran Berhasil di-ACC!\n\nTerima kasih telah berbelanja di Linux Store ♡\n\nPesanan **${inv.product}** (#${inv.ticketCode}) telah dikonfirmasi oleh <@${approverId}> (**${roleLabel}**). Silakan tekan **Close Ticket** jika pesanan sudah selesai.`,
    closeRow,
  };
}

const VOUCH_PROMPT_TITLE = '⭐ Kasih Rating & Testimoni Yuk!';

interface DedupMessageLike {
  id: string;
  createdTimestamp?: number;
  author?: { id?: string; bot?: boolean };
  content?: string;
  embeds?: Array<{ title?: string | null; description?: string | null }>;
  reference?: { messageId?: string | null } | null;
  delete?: () => Promise<unknown>;
}

interface DedupChannelLike {
  isTextBased?: () => boolean;
  send?: (payload: Record<string, unknown>) => Promise<unknown>;
  messages?: {
    fetch?: (opts: { limit: number }) => Promise<{
      values?: () => Iterable<DedupMessageLike>;
    }>;
  };
}

function compareSnowflakeAsc(a: string, b: string): number {
  try {
    const aId = BigInt(a);
    const bId = BigInt(b);
    return aId < bId ? -1 : aId > bId ? 1 : 0;
  } catch {
    return a.localeCompare(b);
  }
}

export async function cleanupDuplicateBotReplies(params: {
  channel: DedupChannelLike | null | undefined;
  botUserId: string;
  triggerMessageId: string;
}): Promise<{ keptId: string | null; deletedIds: string[] }> {
  const { channel, botUserId, triggerMessageId } = params;
  if (!channel?.messages?.fetch || !botUserId || !triggerMessageId) {
    return { keptId: null, deletedIds: [] };
  }
  let list: DedupMessageLike[] = [];
  try {
    const fetched = await channel.messages.fetch({ limit: 10 });
    list = [...(fetched?.values?.() ?? [])];
  } catch {
    return { keptId: null, deletedIds: [] };
  }
  const matches = list.filter(
    (m) => m && m.author?.id === botUserId && m.reference?.messageId === triggerMessageId
  );
  if (matches.length <= 1) {
    return { keptId: matches[0]?.id ?? null, deletedIds: [] };
  }
  matches.sort((a, b) => compareSnowflakeAsc(a.id, b.id));
  const kept = matches[0];
  const deletedIds: string[] = [];
  for (const dup of matches.slice(1)) {
    try {
      await dup.delete?.();
      deletedIds.push(dup.id);
    } catch {
      // Ignore missing ManageMessages or already-deleted message
    }
  }
  return { keptId: kept.id, deletedIds };
}

async function sendDedupedReplyAndSweep(
  message: Message,
  botUserId: string,
  payload: string | Record<string, unknown>
): Promise<boolean> {
  const ch = message.channel as unknown as DedupChannelLike | null | undefined;
  if (botUserId && message.id && ch?.messages?.fetch) {
    try {
      const recent = await ch.messages.fetch({ limit: 8 });
      const list = [...(recent?.values?.() ?? [])];
      if (list.some((m) => m && m.author?.id === botUserId && m.reference?.messageId === message.id)) {
        return false;
      }
    } catch {
      // Proceed if bot lacks ReadMessageHistory permission
    }
  }

  const sent = await message
    .reply(payload as Parameters<Message['reply']>[0])
    .catch(() => null);
  if (!sent) return false;

  if (botUserId && message.id && ch?.messages?.fetch) {
    const sweepTimer = setTimeout(() => {
      void cleanupDuplicateBotReplies({
        channel: ch,
        botUserId,
        triggerMessageId: message.id,
      });
    }, 1500);
    if (typeof (sweepTimer as { unref?: () => void }).unref === 'function') {
      (sweepTimer as { unref: () => void }).unref();
    }
  }
  return true;
}

function isVouchPromptForTicket(
  msg: DedupMessageLike,
  botUserId: string,
  ticketCode: string
): boolean {
  if (!msg) return false;
  if (botUserId) {
    if (msg.author?.id !== botUserId) return false;
  } else if (!msg.author?.bot) {
    return false;
  }
  const embed = msg.embeds?.[0];
  if (!embed || embed.title !== VOUCH_PROMPT_TITLE) return false;
  return (embed.description ?? '').includes(`#${ticketCode}`);
}

export async function cleanupDuplicateVouchPrompts(params: {
  channel: DedupChannelLike | null | undefined;
  botUserId: string;
  ticketCode: string;
}): Promise<{ keptId: string | null; deletedIds: string[] }> {
  const { channel, botUserId, ticketCode } = params;
  if (!channel?.messages?.fetch || !ticketCode) {
    return { keptId: null, deletedIds: [] };
  }
  let list: DedupMessageLike[] = [];
  try {
    const fetched = await channel.messages.fetch({ limit: 10 });
    list = [...(fetched?.values?.() ?? [])];
  } catch {
    return { keptId: null, deletedIds: [] };
  }
  const matches = list.filter((m) => isVouchPromptForTicket(m, botUserId, ticketCode));
  if (matches.length <= 1) {
    return { keptId: matches[0]?.id ?? null, deletedIds: [] };
  }
  matches.sort((a, b) => compareSnowflakeAsc(a.id, b.id));
  const kept = matches[0];
  const deletedIds: string[] = [];
  for (const dup of matches.slice(1)) {
    try {
      await dup.delete?.();
      deletedIds.push(dup.id);
    } catch {
      // Ignore missing ManageMessages or already-deleted message
    }
  }
  return { keptId: kept.id, deletedIds };
}

export async function sendVouchPromptIfNeeded(
  channel: unknown,
  gData: GuildViennaData,
  inv: QrisInvoice,
  options: { botUserId?: string } = {}
): Promise<boolean> {
  if (!channel || typeof channel !== 'object') return false;
  const ch = channel as DedupChannelLike;
  if (typeof ch.send !== 'function') return false;
  if (ch.isTextBased && !ch.isTextBased()) return false;
  const alreadyVouched = (gData.vouches ?? []).some((v) => v.invoiceId === inv.id);
  if (alreadyVouched) return false;

  const botUserId = options.botUserId ?? '';
  if (typeof ch.messages?.fetch === 'function') {
    try {
      const recent = await ch.messages.fetch({ limit: 10 });
      const list = [...(recent?.values?.() ?? [])];
      if (list.some((m) => isVouchPromptForTicket(m, botUserId, inv.ticketCode))) {
        return false;
      }
    } catch {
      // Proceed if bot lacks ReadMessageHistory permission
    }
  }

  const buyerId = inv.buyerId ?? inv.submittedById;
  const buyerMention = buyerId ? `<@${buyerId}>` : 'kakak';
  const targetChannelHint = gData.ticket.vouchChannelId
    ? `\nUlasan kamu akan otomatis dikirim ke <#${gData.ticket.vouchChannelId}>.`
    : '';
  const embed = new EmbedBuilder()
    .setColor(0x6366f1)
    .setTitle(VOUCH_PROMPT_TITLE)
    .setDescription(
      `Halo ${buyerMention}! Bagaimana pengalaman belanja **${inv.product}** (#${inv.ticketCode})?\nKlik tombol bintang **1–5** di bawah untuk memberikan penilaian & ulasan singkat.${targetChannelHint}`
    )
    .setFooter({ text: 'Testimoni otomatis masuk ke channel feedback toko.' });
  const sent = await ch
    .send({
      embeds: [embed],
      components: [buildVouchPromptRow(inv.id)],
      allowedMentions: { users: buyerId ? [buyerId] : [], parse: [] },
    })
    .catch(() => null);
  if (!sent) return false;

  if (typeof ch.messages?.fetch === 'function') {
    const sweepTimer = setTimeout(() => {
      void cleanupDuplicateVouchPrompts({
        channel: ch,
        botUserId,
        ticketCode: inv.ticketCode,
      });
    }, 1500);
    if (typeof (sweepTimer as { unref?: () => void }).unref === 'function') {
      (sweepTimer as { unref: () => void }).unref();
    }
  }
  return true;
}

export function buildManualProductCardPayload(params: {
  client: Client;
  guild: Guild;
  product: ManualProduct;
  mediaUrl: string | null;
}): ContainerBuilder {
  const { client, guild, product, mediaUrl } = params;
  const resolvedName = resolveCustomEmojiShortcodes(product.name, client, guild).text;
  const resolvedDesc = resolveCustomEmojiShortcodes(product.description, client, guild).text;
  const resolvedFooter = resolveCustomEmojiShortcodes(
    product.footer || 'Powered by Guard Sistem Linux Store • Support Server',
    client,
    guild
  ).text;

  const formattedBullets = resolvedDesc
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => (/^(\*|-|•|>|#)/.test(line) ? line : `* ${line}`))
    .join('\n');

  const priceBadge = `\`Rp${Math.max(0, Math.round(product.price)).toLocaleString('id-ID')}\` · Kode \`${product.code}\``;
  const cleanSeller = sanitizeSellerName(product.sellerName);
  const sellerLine =
    cleanSeller || product.sellerUserId
      ? `Penanggung Jawab: ${product.sellerUserId && /^\d{17,22}$/.test(product.sellerUserId) ? `<@${product.sellerUserId}>` : `**${cleanSeller}**`}`
      : '';
  const body = [`## ${resolvedName}`, priceBadge, sellerLine, formattedBullets].filter(Boolean).join('\n');

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`vienna_pricelist_buy:${product.id}`)
      .setLabel('Buy')
      .setEmoji('🛒')
      .setStyle(ButtonStyle.Secondary)
  );

  return buildTextContainer({
    description: body,
    imageUrl: mediaUrl,
    imageDescription: `Banner produk ${resolvedName}`,
    imageFirst: true,
    footer: resolvedFooter,
    actionRows: [row],
  });
}

export async function publishManualProductCard(params: {
  client: Client;
  guild: Guild;
  store: PersistedStore;
  gData: GuildViennaData;
  product: ManualProduct;
  channelId: string;
  ctx: RuntimeContext;
}): Promise<{ messageId: string; channelId: string }> {
  const { client, guild, store, product, channelId, ctx } = params;
  const targetCh =
    guild.channels.cache.get(channelId) ??
    (await guild.channels.fetch(channelId).catch(() => null));
  if (!targetCh || !targetCh.isTextBased() || !('send' in targetCh)) {
    throw new Error('Channel tujuan produk tidak ditemukan atau bukan channel teks.');
  }

  const files: AttachmentBuilder[] = [];
  let mediaUrl: string | null = null;
  if (product.imageUrl.trim()) {
    const resolved = await resolveImageOrPinterestUrl(product.imageUrl.trim());
    const urlToFetch = resolved.ok ? resolved.imageUrl : product.imageUrl.trim();
    if (urlToFetch) {
      const att = await fetchCachedImageAttachment(
        urlToFetch,
        `product-${guild.id}-${product.id}`,
        `product-${product.code.toLowerCase()}`
      );
      if (att) {
        files.push(att);
        mediaUrl = `attachment://${att.name}`;
      } else if (isAllowedDiscordCdnUrl(urlToFetch)) {
        mediaUrl = urlToFetch;
      }
    }
  }

  const card = buildManualProductCardPayload({ client, guild, product, mediaUrl });
  const sent = await targetCh.send({
    components: [card],
    files,
    flags: MessageFlags.IsComponentsV2,
    allowedMentions: { parse: [] },
  });

  product.channelId = targetCh.id;
  product.messageId = sent.id;
  product.updatedAt = Date.now();
  saveStore(store);
  ctx.pushLog('ticket', `Produk "${product.name}" [${product.code}] dikirim ke #${targetCh.name ?? channelId}`, formatRupiah(product.price));
  return { messageId: sent.id, channelId: targetCh.id };
}

function buildPurchaseWelcomeCard(params: {
  userId: string;
  ticketCode: string;
  productName: string;
  productCode: string;
  amount: number;
  invoiceId: string;
  products: ManualProduct[];
  sellerName?: string;
  sellerUserId?: string;
}): ContainerBuilder {
  const { userId, ticketCode, productName, productCode, amount, invoiceId, products, sellerName, sellerUserId } = params;
  const sellerLabel = formatSellerMentionOrName(sellerName, sellerUserId);
  const greeting = sellerUserId
    ? `Halo <@${userId}>! Terima kasih sudah membuka tiket pembelian **#${ticketCode}**. Tiket ini ditangani langsung oleh <@${sellerUserId}>.`
    : `Halo <@${userId}>! Terima kasih sudah membuka tiket pembelian **#${ticketCode}**.`;
  const formatBlock = [
    '**FORMAT PEMBELIAN**',
    `• Pembeli          : <@${userId}>`,
    `• Kode Produk      : \`${productCode || 'ISI-KODE-PRODUK'}\``,
    `• Nama Produk      : ${productName}`,
    `• Nominal          : ${amount > 0 ? formatRupiah(amount) : 'Sesuai Produk'}`,
    ...(sellerLabel ? [`• Penanggung Jawab : ${sellerLabel}`] : []),
    `• Kode Tiket       : \`#${ticketCode}\``,
    '• Catatan          : (isi detail/jumlah bila ada)',
  ].join('\n');
  const guide =
    'Ketik **qris** / **kris** / **kode pembayaran** di channel ini atau tekan tombol **Kirim QRIS** di bawah jika ingin langsung membayar dengan QRIS.';

  const rows: ActionRowBuilder<ButtonBuilder | StringSelectMenuBuilder>[] = [];
  if (!productCode && products.length > 0) {
    const select = new StringSelectMenuBuilder()
      .setCustomId(`vienna_ticket_product_select:${ticketCode}`)
      .setPlaceholder('Pilih produk dari katalog toko (opsional)')
      .addOptions(
        products.slice(0, 25).map((p) => {
          const sellerHint = sanitizeSellerName(p.sellerName);
          return {
            label: `${p.name} (${p.code})`.slice(0, 100),
            description: `${formatRupiah(p.price)} • ${sellerHint ? `PJ: ${sellerHint}` : `Kode: ${p.code}`}`.slice(0, 100),
            value: p.id,
          };
        })
      );
    rows.push(new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(select));
  }

  rows.push(
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(`vienna_ticket_qris:${invoiceId}`)
        .setLabel('Kirim QRIS')
        .setEmoji('💳')
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId(`vienna_qris_acc:${invoiceId}`)
        .setLabel('ACC Produk')
        .setEmoji('✅')
        .setStyle(ButtonStyle.Success),
      new ButtonBuilder()
        .setCustomId(`vienna_ticket_close:${ticketCode}`)
        .setLabel(sellerUserId ? 'Close Ticket' : 'Close Ticket (PJ/Admin)')
        .setEmoji('🔒')
        .setStyle(ButtonStyle.Danger)
    )
  );

  return buildTextContainer({
    title: `🛒 Ticket Purchase • #${ticketCode}`,
    description: `${greeting}\n\n${formatBlock}\n\n${guide}`,
    footer: sellerUserId
      ? 'Penanggung Jawab produk & Admin dapat menekan ACC Produk atau Close Ticket.'
      : 'Invoice otomatis masuk ke Riwayat QRIS • Penanggung Jawab produk & Admin dapat menekan ACC Produk atau Close Ticket.',
    actionRows: rows,
  });
}

export function resolveInvoiceQrisConfig(params: {
  guildId: string;
  gData: GuildViennaData;
  invoice: QrisInvoice;
  activeTicket?: ActiveTicket | null;
}): {
  url: string;
  source: 'seller' | 'seller_missing' | 'store';
  product: ManualProduct | null;
  cachePrefix: string;
  mediaDescription: string;
  missingMessage: string;
} {
  const { guildId, gData, invoice, activeTicket } = params;
  const codeFromProduct = invoice.product.match(/\[([A-Za-z0-9_-]{2,24})\]\s*$/)?.[1] ?? '';
  const targetProductId = invoice.productId || activeTicket?.productId || '';
  const targetProductCode = (invoice.productCode || activeTicket?.productCode || codeFromProduct).toUpperCase();

  const matchedProduct =
    (targetProductId ? gData.products.find((p) => p.id === targetProductId) : undefined) ??
    (targetProductCode
      ? gData.products.find((p) => p.code.toUpperCase() === targetProductCode)
      : undefined) ??
    null;

  if (matchedProduct) {
    const sellerUrl = (matchedProduct.sellerQrisUrl ?? '').trim();
    if (sellerUrl) {
      return {
        url: sellerUrl,
        source: 'seller',
        product: matchedProduct,
        cachePrefix: `qris-seller-${guildId}-${matchedProduct.id}`,
        mediaDescription: 'QRIS pembayaran penanggung jawab produk',
        missingMessage: '',
      };
    }
    return {
      url: '',
      source: 'seller_missing',
      product: matchedProduct,
      cachePrefix: `qris-seller-${guildId}-${matchedProduct.id}`,
      mediaDescription: 'QRIS pembayaran penanggung jawab produk',
      missingMessage:
        '⚠️ *QRIS penanggung jawab untuk produk ini belum diunggah. Minta penanggung jawab mengunggah QRIS sendiri di dashboard produk (bukan QRIS umum server Discord).*',
    };
  }

  const storeQrisUrl = gData.qrisImageUrl || (process.env.QRIS_IMAGE_URL ?? '').trim();
  return {
    url: storeQrisUrl,
    source: 'store',
    product: null,
    cachePrefix: `qris-${guildId}`,
    mediaDescription: 'QRIS pembayaran resmi toko',
    missingMessage:
      '⚠️ *Gambar QRIS belum diatur atau gagal dimuat. Admin dapat mengatur URL QRIS di dashboard.*',
  };
}

export async function buildQrisCardMessagePayload(params: {
  guild: Guild;
  gData: GuildViennaData;
  invoice: QrisInvoice;
  activeTicket?: ActiveTicket | null;
}): Promise<{
  card: ContainerBuilder;
  files: AttachmentBuilder[];
  hasImage: boolean;
  qrisSource: 'seller' | 'seller_missing' | 'store';
}> {
  const { guild, gData, invoice, activeTicket } = params;
  const qrisConfig = resolveInvoiceQrisConfig({
    guildId: guild.id,
    gData,
    invoice,
    activeTicket,
  });
  const files: AttachmentBuilder[] = [];
  let qrisAttachmentUrl: string | null = null;
  if (qrisConfig.url) {
    const att = await fetchCachedImageAttachment(qrisConfig.url, qrisConfig.cachePrefix, 'qris-code');
    if (att) {
      files.push(att);
      qrisAttachmentUrl = `attachment://${att.name}`;
    } else if (isAllowedDiscordCdnUrl(qrisConfig.url)) {
      qrisAttachmentUrl = qrisConfig.url;
    }
  }

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`vienna_qris_submit:${invoice.id}`)
      .setLabel('Submit Payment Proof')
      .setEmoji('📤')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(`vienna_qris_acc:${invoice.id}`)
      .setLabel('ACC Produk')
      .setEmoji('✅')
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(`vienna_ticket_close:${invoice.ticketCode}`)
      .setLabel('Close Ticket')
      .setEmoji('🔒')
      .setStyle(ButtonStyle.Danger)
  );

  const sellerLabel = formatSellerMentionOrName(
    invoice.sellerName || qrisConfig.product?.sellerName,
    invoice.sellerUserId || qrisConfig.product?.sellerUserId
  );

  const card = new ContainerBuilder()
    .setAccentColor(0x6f42c1)
    .addTextDisplayComponents(new TextDisplayBuilder().setContent('## ୨୧ QRIS PAYMENT'))
    .addSeparatorComponents(
      new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small)
    )
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        [
          `**Barang:** ${invoice.product}`,
          ...(sellerLabel ? [`**Penanggung Jawab:** ${sellerLabel}`] : []),
          `**Ticket:**\n\`\`\`ansi\n\u001b[33m${invoice.ticketCode}\u001b[0m\n\`\`\``,
          `**Harga:** ${invoice.amount > 0 ? formatRupiah(invoice.amount) : 'Sesuai Order'}`,
          '**Status:** Pending',
          `**Referensi:** \`${invoice.id}\``,
          ...(qrisConfig.source === 'seller' && qrisAttachmentUrl
            ? ['**Tujuan QRIS:** QRIS Penanggung Jawab Produk']
            : []),
          !qrisAttachmentUrl
            ? `\n${
                qrisConfig.source === 'seller'
                  ? '⚠️ *QRIS penanggung jawab gagal dimuat. Minta penanggung jawab unggah ulang di dashboard produk.*'
                  : qrisConfig.missingMessage
              }`
            : '',
        ]
          .filter(Boolean)
          .join('\n')
      )
    );
  if (qrisAttachmentUrl) {
    card.addMediaGalleryComponents(
      new MediaGalleryBuilder().addItems({
        media: { url: qrisAttachmentUrl },
        description: qrisConfig.mediaDescription,
      })
    );
  }
  card.addActionRowComponents(row);
  card.addTextDisplayComponents(
    new TextDisplayBuilder().setContent(
      qrisConfig.source === 'seller' || qrisConfig.source === 'seller_missing'
        ? '-# Guard Sistem Linux Store • QRIS Penanggung Jawab Produk'
        : '-# Guard Sistem Linux Store • Secure QRIS Payment'
    )
  );

  return { card, files, hasImage: Boolean(qrisAttachmentUrl), qrisSource: qrisConfig.source };
}

function findInvoiceForChannelInteraction(
  gData: GuildViennaData,
  invoiceId: string,
  channelId: string,
  preferredStatuses: Array<QrisInvoice['status']>
): QrisInvoice | undefined {
  const exact = invoiceId ? gData.invoices.find((i) => i.id === invoiceId) : undefined;
  if (exact) return exact;
  if (!channelId) return undefined;
  for (const st of preferredStatuses) {
    const byStatus = gData.invoices.find((i) => i.channelId === channelId && i.status === st);
    if (byStatus) return byStatus;
  }
  return gData.invoices.find((i) => i.channelId === channelId);
}

interface ProofMessageLike {
  id: string;
  author?: { id?: string };
  createdTimestamp?: number;
  reference?: { messageId?: string | null } | null;
  embeds?: Array<{ title?: string | null; fields?: Array<{ name?: string }> }>;
  delete?: () => Promise<unknown>;
}

interface ProofChannelLike {
  id?: string;
  messages?: {
    fetch?: (opts: { limit: number }) => Promise<{ values: () => IterableIterator<ProofMessageLike> } | Map<string, ProofMessageLike>>;
  };
}

export async function cleanupDuplicateProofMessages(params: {
  channel: ProofChannelLike;
  botUserId: string;
  ticketCode: string;
  triggerMessageId?: string;
  referenceTimestamp: number;
  onKeptId?: (keptId: string) => void;
  pushLog?: (type: LogCategory, summary: string, detail: string) => void;
}): Promise<{ keptId: string | null; deletedIds: string[] }> {
  const { channel, botUserId, ticketCode, triggerMessageId, referenceTimestamp, onKeptId, pushLog } = params;
  if (!channel.messages?.fetch || !botUserId) {
    return { keptId: null, deletedIds: [] };
  }
  const titleNeedle = `Bukti Pembayaran • #${ticketCode}`;
  let list: ProofMessageLike[] = [];
  try {
    const fetched = await channel.messages.fetch({ limit: 12 });
    list = Array.from(fetched.values());
  } catch {
    return { keptId: null, deletedIds: [] };
  }

  const matches = list.filter((m) => {
    if (!m || m.author?.id !== botUserId) return false;
    const title = m.embeds?.[0]?.title ?? '';
    if (title !== titleNeedle) return false;
    if (triggerMessageId && m.reference?.messageId === triggerMessageId) return true;
    const ts = typeof m.createdTimestamp === 'number' ? m.createdTimestamp : 0;
    return Math.abs(ts - referenceTimestamp) <= 12_000;
  });

  if (matches.length <= 1) {
    return { keptId: matches[0]?.id ?? null, deletedIds: [] };
  }

  // Prefer keeping the card that displays a discounted promo code; otherwise keep smallest snowflake ID.
  matches.sort((a, b) => {
    const aHasPromo = Boolean(a.embeds?.[0]?.fields?.some((f) => (f.name ?? '').includes('Kode Promo')));
    const bHasPromo = Boolean(b.embeds?.[0]?.fields?.some((f) => (f.name ?? '').includes('Kode Promo')));
    if (aHasPromo !== bHasPromo) return aHasPromo ? -1 : 1;
    try {
      const aId = BigInt(a.id);
      const bId = BigInt(b.id);
      return aId < bId ? -1 : aId > bId ? 1 : 0;
    } catch {
      return a.id.localeCompare(b.id);
    }
  });

  const kept = matches[0];
  const extras = matches.slice(1);
  const deletedIds: string[] = [];
  for (const extra of extras) {
    if (typeof extra.delete === 'function') {
      try {
        await extra.delete();
        deletedIds.push(extra.id);
      } catch {
        // Ignore if already deleted by another instance
      }
    }
  }
  onKeptId?.(kept.id);
  if (deletedIds.length > 0) {
    pushLog?.(
      'payment',
      `Duplikat Bukti Pembayaran #${ticketCode} dibersihkan`,
      `Disimpan ${kept.id}, dihapus ${deletedIds.length} pesan duplikat`
    );
  }
  return { keptId: kept.id, deletedIds };
}

async function submitProofImageForInvoice(params: {
  store: PersistedStore;
  inv: QrisInvoice;
  submitterId: string;
  submitterTag: string;
  proofUrl: string;
  channel?: ProofChannelLike | null;
  botUserId?: string;
  triggerMessageId?: string;
  replyFn: (payload: { embeds: EmbedBuilder[]; components: ActionRowBuilder<ButtonBuilder>[] }) => Promise<{ id: string; createdTimestamp?: number }>;
  ctx: RuntimeContext;
}): Promise<void> {
  const { store, inv, submitterId, submitterTag, proofUrl, channel, botUserId, triggerMessageId, replyFn, ctx } = params;

  const lockKey = `${inv.channelId}:${inv.ticketCode}`;
  if (proofSubmitInFlight.has(lockKey)) {
    await proofSubmitInFlight.get(lockKey);
    return;
  }
  if (triggerMessageId) {
    const trigKey = `${inv.channelId}:${triggerMessageId}`;
    if (!markProcessedOnce(recentProofByTrigger, trigKey, 20_000)) {
      return;
    }
  }

  const run = async (): Promise<void> => {
    // Pre-send Discord check prevents duplicate review cards across multi-instance races.
    if (botUserId && channel?.messages?.fetch) {
      try {
        const recent = await channel.messages.fetch({ limit: 8 });
        const titleNeedle = `Bukti Pembayaran • #${inv.ticketCode}`;
        const nowMs = Date.now();
        const existingCard = Array.from(recent.values()).find((m) => {
          if (m?.author?.id !== botUserId) return false;
          if ((m.embeds?.[0]?.title ?? '') !== titleNeedle) return false;
          if (triggerMessageId && m.reference?.messageId === triggerMessageId) return true;
          return typeof m.createdTimestamp === 'number' && nowMs - m.createdTimestamp < 12_000;
        });
        if (existingCard) {
          inv.proofUrl = proofUrl;
          inv.submittedById = submitterId;
          inv.status = 'pending';
          inv.reviewMessageId = existingCard.id;
          inv.updatedAt = nowMs;
          saveStore(store);
          return;
        }
      } catch {
        // Proceed with local lock guard
      }
    }

    // Lock status to pending BEFORE awaiting Discord send so concurrent events see it immediately.
    inv.proofUrl = proofUrl;
    inv.submittedById = submitterId;
    inv.status = 'pending';
    inv.updatedAt = Date.now();
    saveStore(store);

    const sellerFieldLabel = formatSellerMentionOrName(inv.sellerName, inv.sellerUserId);
    const hasPromoDiscount =
      Boolean(inv.appliedPromoCode) &&
      typeof inv.originalAmount === 'number' &&
      inv.originalAmount > inv.amount;
    const reviewEmbed = new EmbedBuilder()
      .setColor(0xf59e0b)
      .setTitle(`Bukti Pembayaran • #${inv.ticketCode}`)
      .addFields(
        { name: 'Pembeli', value: `<@${submitterId}>`, inline: true },
        { name: 'Produk', value: inv.product, inline: true },
        {
          name: 'Nominal',
          value: inv.amount > 0 ? formatRupiah(inv.amount) : 'Sesuai Order',
          inline: true,
        },
        ...(hasPromoDiscount
          ? [
              {
                name: 'Harga Awal',
                value: `~~${formatRupiah(inv.originalAmount!)}~~`,
                inline: true,
              },
              {
                name: 'Kode Promo',
                value: `\`${inv.appliedPromoCode}\` (-${formatRupiah(inv.discountAmount ?? 0)})`,
                inline: true,
              },
            ]
          : []),
        ...(sellerFieldLabel ? [{ name: 'Penanggung Jawab', value: sellerFieldLabel, inline: true }] : [])
      )
      .setImage(proofUrl)
      .setFooter({ text: 'Penanggung Jawab / Admin: tekan tombol ACC Produk atau Deny Payment di bawah' })
      .setTimestamp();

    const reviewActionRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(`vienna_qris_acc:${inv.id}`)
        .setLabel('ACC Produk')
        .setEmoji('✅')
        .setStyle(ButtonStyle.Success),
      new ButtonBuilder()
        .setCustomId(`vienna_qris_deny:${inv.id}`)
        .setLabel('Deny Payment')
        .setStyle(ButtonStyle.Danger),
      new ButtonBuilder()
        .setCustomId(`vienna_ticket_close:${inv.ticketCode}`)
        .setLabel('Close Ticket')
        .setEmoji('🔒')
        .setStyle(ButtonStyle.Secondary)
    );

    const reviewMsg = await replyFn({ embeds: [reviewEmbed], components: [reviewActionRow] });
    inv.reviewMessageId = reviewMsg.id;
    saveStore(store);
    ctx.pushLog('payment', `Bukti QRIS dikirim (#${inv.ticketCode})`, `${submitterTag} · ${formatRupiah(inv.amount)}`);

    // Deterministic post-send sweep in case two instances raced at the exact same millisecond.
    if (botUserId && channel?.messages?.fetch) {
      const refTs = reviewMsg.createdTimestamp ?? Date.now();
      setTimeout(() => {
        void cleanupDuplicateProofMessages({
          channel,
          botUserId,
          ticketCode: inv.ticketCode,
          triggerMessageId,
          referenceTimestamp: refTs,
          onKeptId: (keptId) => {
            if (inv.reviewMessageId !== keptId) {
              inv.reviewMessageId = keptId;
              saveStore(store);
            }
          },
          pushLog: ctx.pushLog,
        });
      }, 1_500).unref?.();
    }
  };

  const promise = run();
  proofSubmitInFlight.set(lockKey, promise);
  try {
    await promise;
  } finally {
    if (proofSubmitInFlight.get(lockKey) === promise) {
      proofSubmitInFlight.delete(lockKey);
    }
  }
}

interface QrisChannelLike {
  id: string;
  send: (payload: Record<string, unknown>) => Promise<{ id: string; createdTimestamp?: number }>;
  messages?: {
    fetch?: (opts: { limit: number }) => Promise<
      Map<
        string,
        {
          id: string;
          author?: { id?: string };
          createdTimestamp?: number;
          components?: unknown[];
          embeds?: unknown[];
          delete?: () => Promise<unknown>;
        }
      > | {
        values: () => IterableIterator<{
          id: string;
          author?: { id?: string };
          createdTimestamp?: number;
          components?: unknown[];
          embeds?: unknown[];
          delete?: () => Promise<unknown>;
        }>;
      }
    >;
  };
}

export function isQrisCardMessage(msg: { components?: unknown[]; embeds?: unknown[] }): boolean {
  try {
    const raw = JSON.stringify({ components: msg.components ?? [], embeds: msg.embeds ?? [] });
    return raw.includes('QRIS PAYMENT') && raw.includes('vienna_qris_acc:');
  } catch {
    return false;
  }
}

export async function cleanupDuplicateQrisMessages(params: {
  channel: QrisChannelLike;
  botUserId: string;
  referenceTimestamp: number;
  windowMs?: number;
  onKeptId?: (keptMessageId: string) => void;
  pushLog?: RuntimeContext['pushLog'];
}): Promise<string[]> {
  const { channel, botUserId, referenceTimestamp, windowMs = 15_000, onKeptId, pushLog } = params;
  if (!botUserId || typeof channel.messages?.fetch !== 'function') return [];
  try {
    const fetched = await channel.messages.fetch({ limit: 8 });
    const list = Array.from(fetched.values()).filter((m) => {
      if (!m || !m.id || m.author?.id !== botUserId) return false;
      if (!isQrisCardMessage(m)) return false;
      const ts = m.createdTimestamp ?? 0;
      return ts === 0 || Math.abs(ts - referenceTimestamp) <= windowMs;
    });
    if (list.length <= 1) return [];
    // Deterministic tie-breaker across instances: keep the smallest Discord snowflake ID.
    list.sort((a, b) => {
      try {
        const ba = BigInt(a.id);
        const bb = BigInt(b.id);
        return ba < bb ? -1 : ba > bb ? 1 : 0;
      } catch {
        return a.id.localeCompare(b.id);
      }
    });
    const kept = list[0];
    const deletedIds: string[] = [];
    for (const dup of list.slice(1)) {
      if (typeof dup.delete === 'function') {
        await dup.delete().catch(() => undefined);
      }
      deletedIds.push(dup.id);
    }
    if (kept && onKeptId) {
      onKeptId(kept.id);
    }
    if (deletedIds.length > 0 && pushLog) {
      pushLog('payment', `QRIS duplikat otomatis dihapus (${deletedIds.length})`, `Channel ${channel.id}`);
    }
    return deletedIds;
  } catch {
    return [];
  }
}

async function sendOrCreateQrisForChannel(params: {
  guild: Guild;
  store: PersistedStore;
  gData: GuildViennaData;
  channel: QrisChannelLike;
  userId: string;
  botUserId?: string;
  preferredInvoiceId?: string;
  ctx: RuntimeContext;
}): Promise<{ invoice: QrisInvoice; deduplicated: boolean }> {
  const { guild, store, gData, channel, userId, botUserId, preferredInvoiceId, ctx } = params;
  const activeTicket = gData.activeTickets.find((t) => t.channelId === channel.id);

  // Prevent duplicate QRIS cards from rapid double-clicks or simultaneous button + chat triggers.
  const existingInFlight = qrisSendInFlight.get(channel.id);
  if (existingInFlight) {
    const invoice = await existingInFlight;
    return { invoice, deduplicated: true };
  }

  let inv =
    (preferredInvoiceId ? gData.invoices.find((i) => i.id === preferredInvoiceId) : undefined) ??
    gData.invoices.find((i) => i.channelId === channel.id && i.status === 'unpaid') ??
    gData.invoices.find((i) => i.buyerId === userId && i.status === 'unpaid');

  if (inv) {
    const lastSent = recentQrisSentAt.get(channel.id);
    if (lastSent && lastSent.invoiceId === inv.id && Date.now() - lastSent.sentAt < 8000) {
      return { invoice: inv, deduplicated: true };
    }
  }

  // Cross-instance pre-send guard: skip sending if this bot already posted a QRIS card in Discord within 12s.
  if (botUserId && typeof channel.messages?.fetch === 'function') {
    try {
      const recent = await channel.messages.fetch({ limit: 6 });
      const nowMs = Date.now();
      const recentQrisMsg = Array.from(recent.values()).find(
        (m) =>
          m?.author?.id === botUserId &&
          isQrisCardMessage(m) &&
          typeof m.createdTimestamp === 'number' &&
          nowMs - m.createdTimestamp < 12_000
      );
      if (recentQrisMsg && inv) {
        recentQrisSentAt.set(channel.id, { invoiceId: inv.id, sentAt: nowMs });
        return { invoice: inv, deduplicated: true };
      }
    } catch {
      // Ignore fetch errors and proceed with local send guard
    }
  }

  const run = async (): Promise<QrisInvoice> => {
    if (!inv) {
      const ticketCode = activeTicket?.code ?? generateTicketCode(gData.usedTicketCodes);
      if (!gData.usedTicketCodes.includes(ticketCode)) {
        gData.usedTicketCodes.push(ticketCode);
      }
      inv = {
        id: crypto.randomUUID().slice(0, 8),
        ticketCode,
        channelId: channel.id,
        invoiceMessageId: '',
        reviewMessageId: null,
        buyerId: activeTicket?.userId ?? userId,
        submittedById: null,
        product: `Order Tiket #${ticketCode}`,
        amount: 0,
        proofUrl: null,
        ...(activeTicket?.productId ? { productId: activeTicket.productId } : {}),
        ...(activeTicket?.productCode ? { productCode: activeTicket.productCode } : {}),
        sellerName: activeTicket?.sellerName,
        sellerUserId: activeTicket?.sellerUserId,
        status: 'unpaid',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      gData.invoices.unshift(inv);
    }

    const { card, files, qrisSource } = await buildQrisCardMessagePayload({
      guild,
      gData,
      invoice: inv,
      activeTicket,
    });
    const sent = await channel.send({
      components: [card],
      files,
      flags: MessageFlags.IsComponentsV2,
      allowedMentions: { parse: [] },
    });
    const targetInv = inv;
    targetInv.invoiceMessageId = sent.id;
    targetInv.updatedAt = Date.now();
    const sentTs = sent.createdTimestamp ?? Date.now();
    recentQrisSentAt.set(channel.id, { invoiceId: targetInv.id, sentAt: Date.now() });
    if (recentQrisSentAt.size > 500) {
      const cutoff = Date.now() - 60_000;
      for (const [chKey, entry] of recentQrisSentAt.entries()) {
        if (entry.sentAt < cutoff) recentQrisSentAt.delete(chKey);
      }
    }
    saveStore(store);

    // Deterministic post-send sweep in case two instances raced at the exact same millisecond.
    if (botUserId && typeof channel.messages?.fetch === 'function') {
      setTimeout(() => {
        void cleanupDuplicateQrisMessages({
          channel,
          botUserId,
          referenceTimestamp: sentTs,
          onKeptId: (keptId) => {
            if (targetInv.invoiceMessageId !== keptId) {
              targetInv.invoiceMessageId = keptId;
              saveStore(store);
            }
          },
          pushLog: ctx.pushLog,
        });
      }, 1_500).unref?.();
    }

    const sourceLabel =
      qrisSource === 'seller'
        ? ' (QRIS PJ)'
        : qrisSource === 'seller_missing'
          ? ' (QRIS PJ belum diunggah)'
          : '';
    ctx.pushLog(
      'payment',
      `QRIS otomatis dikirim (#${targetInv.ticketCode})${sourceLabel}`,
      `${targetInv.product} · ${formatRupiah(targetInv.amount)}`
    );
    return targetInv;
  };

  const promise = run();
  qrisSendInFlight.set(channel.id, promise);
  try {
    const invoice = await promise;
    return { invoice, deduplicated: false };
  } finally {
    if (qrisSendInFlight.get(channel.id) === promise) {
      qrisSendInFlight.delete(channel.id);
    }
  }
}

export function buildVerifyContainer({
  bannerUrl,
  avatarUrl,
  roleId,
  memberId,
  memberUsername,
  serverNickname,
  isSuccess,
}: {
  bannerUrl?: string | null;
  avatarUrl: string;
  roleId: string;
  memberId?: string;
  memberUsername?: string;
  serverNickname?: string;
  isSuccess: boolean;
}): ContainerBuilder {
  const statusText = isSuccess
    ? `## Identitas Terverifikasi\n<@${memberId}> berhasil menyelesaikan verifikasi dan mendapatkan <@&${roleId}>.\n\n**Nama server**\n${serverNickname ?? ''}`
    : '## Verifikasi Identitas\nStatus: **Belum terverifikasi**\n\nLakukan verifikasi untuk mendapatkan akses ke server.';
  const statusLabel = isSuccess ? 'VERIFIKASI BERHASIL' : 'VERIFIKASI ANGGOTA';

  const card = new ContainerBuilder().addSectionComponents(
    new SectionBuilder()
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(`### ${statusLabel}\n${statusText}`))
      .setThumbnailAccessory(
        new ThumbnailBuilder()
          .setURL(avatarUrl)
          .setDescription(isSuccess ? `Foto profil ${memberUsername ?? 'member'}` : 'Ikon server Guard Sistem Linux Store')
      )
  );

  if (bannerUrl) {
    card.addMediaGalleryComponents(
      new MediaGalleryBuilder().addItems({
        media: { url: bannerUrl },
        description: 'Banner verifikasi Guard Sistem Linux Store',
      })
    );
  }

  if (isSuccess) {
    card.addSeparatorComponents(
      new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small)
    );
    card.addTextDisplayComponents(new TextDisplayBuilder().setContent('Status: **Terverifikasi**'));
  }

  card.addSeparatorComponents(
    new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small)
  );
  card.addActionRowComponents(
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId('vienna_verify_open')
        .setLabel('✦ Verifikasi Sekarang')
        .setStyle(ButtonStyle.Secondary)
    )
  );
  return card;
}

async function buildVerifyPanelPayload(
  client: Client,
  guild: Guild,
  guildData: GuildViennaData
) {
  const bannerUrl = guildData.verifyBannerUrl || (process.env.VERIFY_BANNER_URL ?? '').trim();
  const files: AttachmentBuilder[] = [];
  let imageAttachmentUrl: string | null = null;

  if (bannerUrl) {
    const att = await fetchCachedImageAttachment(bannerUrl, `verify-${guild.id}`, 'verify-banner');
    if (att) {
      files.push(att);
      imageAttachmentUrl = `attachment://${att.name}`;
    }
  }

  const iconUrl =
    guild.iconURL({ extension: 'png', size: 256 }) ??
    client.user?.displayAvatarURL({ extension: 'png', size: 256 }) ??
    'https://cdn.discordapp.com/embed/avatars/0.png';

  const card = buildVerifyContainer({
    bannerUrl: imageAttachmentUrl,
    avatarUrl: iconUrl,
    roleId: guildData.verify.verifyRoleId,
    isSuccess: false,
  });

  return {
    components: [card],
    flags: MessageFlags.IsComponentsV2 as const,
    files,
  };
}

export const DEFAULT_DASHBOARD_BASE_URL = 'https://linux-store.vercel.app';
const PANEL_ORDER_DRAFT_TTL_MS = 30 * 60_000;

interface PanelOrderDraft {
  productId?: string;
  promoCode?: string;
  updatedAt: number;
}

const panelOrderDrafts = new Map<string, PanelOrderDraft>();

function getPanelOrderDraft(guildId: string, userId: string): PanelOrderDraft | null {
  const key = `${guildId}:${userId}`;
  const draft = panelOrderDrafts.get(key);
  if (!draft) return null;
  if (Date.now() - draft.updatedAt > PANEL_ORDER_DRAFT_TTL_MS) {
    panelOrderDrafts.delete(key);
    return null;
  }
  return draft;
}

function setPanelOrderDraft(
  guildId: string,
  userId: string,
  patch: Partial<Pick<PanelOrderDraft, 'productId' | 'promoCode'>>
): PanelOrderDraft {
  const key = `${guildId}:${userId}`;
  const existing = getPanelOrderDraft(guildId, userId) ?? { updatedAt: Date.now() };
  const next: PanelOrderDraft = {
    ...existing,
    ...patch,
    updatedAt: Date.now(),
  };
  panelOrderDrafts.set(key, next);
  if (panelOrderDrafts.size > 500) {
    const cutoff = Date.now() - PANEL_ORDER_DRAFT_TTL_MS;
    for (const [k, v] of panelOrderDrafts.entries()) {
      if (v.updatedAt < cutoff) panelOrderDrafts.delete(k);
    }
  }
  return next;
}

export function resolveDashboardStoreUrl(overrideBase?: string | null): string {
  const candidates = [overrideBase?.trim(), process.env.VERCEL_APP_URL?.trim()];
  for (const candidate of candidates) {
    if (!candidate) continue;
    const safe = isSafeHttpsUrl(candidate);
    if (safe) {
      return `${safe.origin}/dashboard/store`;
    }
  }
  return `${DEFAULT_DASHBOARD_BASE_URL}/dashboard/store`;
}

function getActivePromoList(guildData: GuildViennaData, now = Date.now()): PromoCode[] {
  return (guildData.promoCodes ?? []).filter(
    (p) =>
      p.active &&
      (p.expiresAt === null || p.expiresAt > now) &&
      (p.maxUses === 0 || p.usedCount < p.maxUses)
  );
}

export async function buildTicketPanelPayload(
  client: Client,
  guild: Guild,
  guildData: GuildViennaData,
  options?: { dashboardUrl?: string | null }
) {
  const bannerUrl = guildData.ticketBannerUrl || (process.env.TICKET_BANNER_URL ?? '').trim();
  const files: AttachmentBuilder[] = [];
  let imageAttachmentUrl: string | null = null;

  if (bannerUrl) {
    const att = await fetchCachedImageAttachment(bannerUrl, `ticket-${guild.id}`, 'ticket-banner');
    if (att) {
      files.push(att);
      imageAttachmentUrl = `attachment://${att.name}`;
    }
  }

  const rawTitle = guildData.ticket.panelTitle?.trim() || '🛍️ Panel Order · Linux Store';
  const rawDesc =
    guildData.ticket.panelDescription?.trim() ||
    [
      '• Pilih paket & promo melalui dropdown di bawah',
      '• Estimasi proses: **5–15 menit setelah ACC** seller',
      '• Tekan **Buka Tiket Order** untuk membuka tiket privat & QRIS resmi',
    ].join('\n');
  const resTitle = resolveCustomEmojiShortcodes(rawTitle, client, guild);
  const resDesc = resolveCustomEmojiShortcodes(rawDesc, client, guild);
  const cleanTitle =
    resTitle.unresolved.length > 0
      ? resTitle.text.replace(/(?:<a?:[a-zA-Z0-9_]{2,32}:>|(?<!<a?:):[a-zA-Z0-9_]{2,32}:(?!\d+>))/g, '').trim()
      : resTitle.text;
  let cleanDesc =
    resDesc.unresolved.length > 0
      ? resDesc.text.replace(/(?:<a?:[a-zA-Z0-9_]{2,32}:>|(?<!<a?:):[a-zA-Z0-9_]{2,32}:(?!\d+>))/g, '').trim()
      : resDesc.text;

  const footerText =
    guildData.ticket.panelFooter || '© Guard Sistem Linux Store — Transaksi Resmi Melalui Tiket & QRIS';
  if (cleanDesc.includes(`-# ${footerText}`)) {
    cleanDesc = cleanDesc.replace(`-# ${footerText}`, '').trim();
  }

  const actionRows: ActionRowBuilder<ButtonBuilder | StringSelectMenuBuilder>[] = [];

  if (guildData.products.length > 0) {
    const productSelect = new StringSelectMenuBuilder()
      .setCustomId('vienna_panel_product_select')
      .setPlaceholder('Pilih Paket Robux / Produk...')
      .addOptions(
        guildData.products.slice(0, 25).map((p) => ({
          label: `${p.name} · ${p.code}`.slice(0, 100),
          value: p.id,
          description: `${formatRupiah(p.price)}${p.sellerName ? ` · Seller: ${p.sellerName}` : ''}`.slice(
            0,
            100
          ),
        }))
      );
    actionRows.push(new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(productSelect));
  }

  const activePromos = getActivePromoList(guildData);
  if (activePromos.length > 0) {
    const promoSelect = new StringSelectMenuBuilder()
      .setCustomId('vienna_panel_promo_select')
      .setPlaceholder('Promo & Voucher (opsional)...')
      .addOptions([
        {
          label: 'Tanpa voucher promo',
          value: 'none',
          description: 'Lanjutkan order tanpa kode potongan harga',
        },
        ...activePromos.slice(0, 24).map((p) => {
          const disc = p.discountType === 'percent' ? `${p.discountValue}%` : formatRupiah(p.discountValue);
          const quota = p.maxUses > 0 ? ` · sisa ${Math.max(0, p.maxUses - p.usedCount)}` : '';
          const min = p.minOrder > 0 ? ` · min ${formatRupiah(p.minOrder)}` : '';
          return {
            label: `Kode: ${p.code} (-${disc})`.slice(0, 100),
            value: p.code,
            description: `Diskon ${disc}${min}${quota}`.slice(0, 100),
          };
        }),
      ]);
    actionRows.push(new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(promoSelect));
  }

  const buttonRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId('vienna_ticket_buy')
      .setEmoji('🎫')
      .setLabel('Buka Tiket Order')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId('vienna_panel_check_promo')
      .setEmoji('🏷️')
      .setLabel('Cek Promo')
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId('vienna_ticket_report')
      .setEmoji('❗')
      .setLabel('Report')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('vienna_ticket_ask')
      .setEmoji('❓')
      .setLabel('Ask')
      .setStyle(ButtonStyle.Secondary)
  );
  actionRows.push(buttonRow);

  const card = buildTextContainer({
    title: cleanTitle,
    description: cleanDesc,
    accentColor: 0x1da1ff,
    imageUrl: imageAttachmentUrl,
    imageDescription: 'Banner panel order Linux Store',
    imageFirst: true,
    footer: footerText,
    actionRows,
  });

  return {
    components: [card],
    flags: MessageFlags.IsComponentsV2 as const,
    files,
    allowedMentions: { parse: [] as never[] },
  };
}

export async function syncGuildInviteCache(client: Client): Promise<void> {
  for (const guild of client.guilds.cache.values()) {
    try {
      const invites = await guild.invites.fetch();
      const map = new Map<string, number>();
      for (const inv of invites.values()) {
        map.set(inv.code, inv.uses ?? 0);
      }
      inviteCache.set(guild.id, map);
    } catch {
      // Bot lacks ManageGuild/ViewInvites on this guild
    }
  }
}

export async function refreshSavedPanelsOnStartup(
  client: Client,
  ctx: RuntimeContext
): Promise<void> {
  const store = ctx.getStore();
  for (const guild of client.guilds.cache.values()) {
    const gData = ensureGuildData(store, guild.id);
    if (gData.verify.channelId && gData.verify.panelMessageId) {
      try {
        const ch =
          guild.channels.cache.get(gData.verify.channelId) ??
          (await guild.channels.fetch(gData.verify.channelId).catch(() => null));
        if (ch && ch.isTextBased()) {
          const msg = await ch.messages.fetch(gData.verify.panelMessageId);
          const payload = await buildVerifyPanelPayload(client, guild, gData);
          if (!msg.embeds?.length && !msg.content) {
            try {
              await msg.edit({ ...payload, attachments: [] });
            } catch {
              const replacement = await ch.send(payload);
              await msg.delete().catch(() => undefined);
              gData.verify.panelMessageId = replacement.id;
              saveStore(store);
            }
          } else {
            const replacement = await ch.send(payload);
            await msg.delete().catch(() => undefined);
            gData.verify.panelMessageId = replacement.id;
            saveStore(store);
          }
          ctx.pushLog('verify', 'Panel verifikasi disinkronkan saat startup', guild.name);
        }
      } catch (err) {
        const detail = err instanceof Error ? err.message : 'Gagal sinkron panel verifikasi';
        ctx.pushLog('error', 'Panel verifikasi gagal disinkronkan saat startup', detail);
      }
    }

    if (gData.ticket.panelChannelId && gData.ticket.panelMessageId) {
      try {
        const ch =
          guild.channels.cache.get(gData.ticket.panelChannelId) ??
          (await guild.channels.fetch(gData.ticket.panelChannelId).catch(() => null));
        if (ch && ch.isTextBased()) {
          const msg = await ch.messages.fetch(gData.ticket.panelMessageId);
          const payload = await buildTicketPanelPayload(client, guild, gData, {
            dashboardUrl: store.bridgeConfig?.vercelAppUrl,
          });
          if (!msg.embeds?.length && !msg.content) {
            try {
              await msg.edit({ ...payload, attachments: [] });
            } catch {
              const replacement = await ch.send(payload);
              await msg.delete().catch(() => undefined);
              gData.ticket.panelMessageId = replacement.id;
              saveStore(store);
            }
          } else {
            const replacement = await ch.send(payload);
            await msg.delete().catch(() => undefined);
            gData.ticket.panelMessageId = replacement.id;
            saveStore(store);
          }
          ctx.pushLog('ticket', 'Panel tiket disinkronkan saat startup', guild.name);
        }
      } catch (err) {
        const detail = err instanceof Error ? err.message : 'Gagal sinkron panel tiket';
        ctx.pushLog('error', 'Panel tiket gagal disinkronkan saat startup', detail);
      }
    }
  }
}

async function recordModCase(
  guild: Guild,
  gData: GuildViennaData,
  store: PersistedStore,
  entry: Omit<ModCase, 'caseNumber' | 'timestamp'>
): Promise<ModCase> {
  const nextNum = (gData.modCases[0]?.caseNumber ?? 0) + 1;
  const modCase: ModCase = {
    ...entry,
    caseNumber: nextNum,
    timestamp: Date.now(),
  };
  gData.modCases.unshift(modCase);
  if (gData.modCases.length > 200) gData.modCases.length = 200;
  saveStore(store);

  if (gData.modLogChannelId) {
    const ch = guild.channels.cache.get(gData.modLogChannelId);
    if (ch && ch.isTextBased()) {
      const embed = new EmbedBuilder()
        .setColor(0xf59e0b)
        .setTitle(`Case #${modCase.caseNumber} • ${modCase.action.toUpperCase()}`)
        .addFields(
          { name: 'Member', value: `${modCase.targetTag} (${modCase.targetId})`, inline: true },
          { name: 'Moderator', value: `${modCase.moderatorTag}`, inline: true },
          { name: 'Alasan', value: modCase.reason || 'Tanpa alasan' }
        )
        .setTimestamp(modCase.timestamp);
      await ch.send({ embeds: [embed] }).catch(() => undefined);
    }
  }
  return modCase;
}

async function purgeChannelMessages(
  channel: TextBasedChannel,
  limit?: number
): Promise<{ deleted: number; failed: number }> {
  if (!('messages' in channel) || channel.isDMBased()) {
    return { deleted: 0, failed: 0 };
  }
  let deleted = 0;
  let failed = 0;
  let remaining = limit ?? Number.POSITIVE_INFINITY;
  let beforeId: string | undefined;
  const fourteenDaysAgo = Date.now() - 14 * DAY_MS + 60_000;

  while (remaining > 0) {
    const batchSize = Math.min(100, remaining);
    const fetched = await channel.messages.fetch({ limit: batchSize, before: beforeId });
    if (fetched.size === 0) break;

    beforeId = fetched.last()?.id;
    const recent = fetched.filter((m) => m.createdTimestamp > fourteenDaysAgo);
    const older = fetched.filter((m) => m.createdTimestamp <= fourteenDaysAgo);

    if (recent.size >= 2 && 'bulkDelete' in channel) {
      try {
        const bulkRes = await channel.bulkDelete(recent, true);
        deleted += bulkRes.size;
        const missed = recent.size - bulkRes.size;
        failed += missed;
      } catch {
        for (const msg of recent.values()) {
          try {
            await msg.delete();
            deleted += 1;
          } catch {
            failed += 1;
          }
        }
      }
    } else {
      for (const msg of recent.values()) {
        try {
          await msg.delete();
          deleted += 1;
        } catch {
          failed += 1;
        }
      }
    }

    for (const msg of older.values()) {
      try {
        await msg.delete();
        deleted += 1;
      } catch {
        failed += 1;
      }
    }

    remaining -= fetched.size;
    if (fetched.size < batchSize) break;
  }

  return { deleted, failed };
}

interface WelcomeDedupMessageLike {
  id: string;
  createdTimestamp?: number;
  author?: { id?: string };
  content?: string;
  attachments?: {
    first?: () => { size?: number } | undefined;
    values?: () => Iterable<{ size?: number }>;
  };
  delete?: () => Promise<unknown>;
}

interface WelcomeChannelLike {
  send: (payload: Record<string, unknown>) => Promise<unknown>;
  messages?: {
    fetch?: (opts: { limit: number }) => Promise<{
      values?: () => Iterable<WelcomeDedupMessageLike>;
    }>;
  };
}

function getAttachmentSize(msg: WelcomeDedupMessageLike): number {
  const first = msg.attachments?.first?.();
  if (typeof first?.size === 'number') return first.size;
  const values = msg.attachments?.values?.();
  if (values) {
    let maxSize = 0;
    for (const att of values) {
      if (typeof att?.size === 'number' && att.size > maxSize) {
        maxSize = att.size;
      }
    }
    return maxSize;
  }
  return 0;
}

function isRecentWelcomeMessageForMember(
  msg: WelcomeDedupMessageLike,
  botUserId: string,
  memberId: string,
  now: number
): boolean {
  if (msg.author?.id !== botUserId) return false;
  if (typeof msg.createdTimestamp === 'number' && now - msg.createdTimestamp > 120_000) return false;
  const content = msg.content ?? '';
  return (
    content.includes(`<@${memberId}>`) ||
    (content.toLowerCase().includes('welcome') && content.includes(memberId))
  );
}

export async function cleanupDuplicateWelcomeMessages(params: {
  channel: WelcomeChannelLike | null | undefined;
  botUserId: string;
  memberId: string;
  now?: number;
}): Promise<{ keptId: string | null; deletedIds: string[] }> {
  const { channel, botUserId, memberId, now = Date.now() } = params;
  if (!channel?.messages?.fetch || !botUserId || !memberId) {
    return { keptId: null, deletedIds: [] };
  }
  let list: WelcomeDedupMessageLike[] = [];
  try {
    const fetched = await channel.messages.fetch({ limit: 10 });
    list = [...(fetched?.values?.() ?? [])];
  } catch {
    return { keptId: null, deletedIds: [] };
  }
  const matches = list.filter((m) => isRecentWelcomeMessageForMember(m, botUserId, memberId, now));
  if (matches.length <= 1) {
    return { keptId: matches[0]?.id ?? null, deletedIds: [] };
  }
  // Deterministically keep the message with the largest rendered banner image (tie-break: oldest snowflake)
  matches.sort((a, b) => {
    const sizeDiff = getAttachmentSize(b) - getAttachmentSize(a);
    if (sizeDiff !== 0) return sizeDiff;
    return compareSnowflakeAsc(a.id, b.id);
  });
  const kept = matches[0];
  const deletedIds: string[] = [];
  for (const dup of matches.slice(1)) {
    try {
      await dup.delete?.();
      deletedIds.push(dup.id);
    } catch {
      // Ignore missing ManageMessages or already-deleted message
    }
  }
  return { keptId: kept.id, deletedIds };
}

async function sendWelcomeForMember(
  client: Client,
  member: GuildMember,
  gData: GuildViennaData,
  store: PersistedStore,
  channel: WelcomeChannelLike,
  ctx: RuntimeContext,
  options: { dedupeChannel?: boolean } = {}
): Promise<boolean> {
  const botUserId = client.user?.id ?? '';
  const dedupeChannel = Boolean(options.dedupeChannel && botUserId);

  if (dedupeChannel && typeof channel.messages?.fetch === 'function') {
    try {
      const recent = await channel.messages.fetch({ limit: 8 });
      const now = Date.now();
      const messages = [...(recent?.values?.() ?? [])];
      if (messages.some((m) => isRecentWelcomeMessageForMember(m, botUserId, member.id, now))) {
        ctx.pushLog(
          'welcome',
          `Welcome ganda dicegah untuk ${member.user.tag}`,
          'Pesan welcome serupa sudah terkirim baru saja di channel.'
        );
        return false;
      }
    } catch {
      // Proceed if bot lacks ReadMessageHistory permission
    }
  }

  const rawTitle = renderWelcomeText(gData.welcomeTitle || store.settings.welcomeTitle, member);
  const rawDesc = renderWelcomeText(gData.welcomeDescription || store.settings.welcomeMessage, member);

  const resolvedTitle = resolveCustomEmojiShortcodes(rawTitle, client, member.guild);
  const resolvedDesc = resolveCustomEmojiShortcodes(rawDesc, client, member.guild);
  const cleanTitle =
    resolvedTitle.unresolved.length > 0
      ? resolvedTitle.text.replace(/:([a-zA-Z0-9_]{2,32}):/g, '').trim()
      : resolvedTitle.text;
  const cleanDesc =
    resolvedDesc.unresolved.length > 0
      ? resolvedDesc.text.replace(/:([a-zA-Z0-9_]{2,32}):/g, '').trim()
      : resolvedDesc.text;

  if (resolvedTitle.unresolved.length > 0 || resolvedDesc.unresolved.length > 0) {
    ctx.pushLog(
      'welcome',
      'Shortcode emoji tidak ditemukan pada welcome',
      [...resolvedTitle.unresolved, ...resolvedDesc.unresolved].join(', ')
    );
  }

  try {
    const bgUrl = gData.welcomeBackgroundUrl || (process.env.WELCOME_BACKGROUND_URL ?? '').trim();
    const bannerBuf = await renderWelcomeBannerBuffer(member, bgUrl);
    const att = new AttachmentBuilder(bannerBuf, { name: 'welcome.png' });
    const formattedTitle = cleanTitle ? formatBoldWelcomeLines(cleanTitle) : '';
    const welcomeContent =
      [formattedTitle, cleanDesc].filter(Boolean).join('\n') ||
      `**𝑾𝒆𝒍𝒄𝒐𝒎𝒆, <@${member.id}>!**\n**To the Royal House ${member.guild.name}.**`;
    const sentMsg = (await channel.send({
      content: welcomeContent,
      files: [att],
      allowedMentions: { users: [member.id], parse: [] },
    })) as { id?: string } | null | undefined;
    ctx.pushLog('welcome', `Welcome card dikirim untuk ${member.user.tag}`, member.guild.name);

    if (dedupeChannel && sentMsg?.id && typeof channel.messages?.fetch === 'function') {
      for (const delayMs of [1500, 5500]) {
        const cleanupTimer = setTimeout(() => {
          void cleanupDuplicateWelcomeMessages({
            channel,
            botUserId,
            memberId: member.id,
          });
        }, delayMs);
        if (typeof (cleanupTimer as { unref?: () => void }).unref === 'function') {
          (cleanupTimer as { unref: () => void }).unref();
        }
      }
    }

    return true;
  } catch (err) {
    ctx.pushLog('error', 'Gagal mengirim welcome card', err instanceof Error ? err.message : String(err));
    return false;
  }
}

function isRecentInviterLogForMember(
  msg: DedupMessageLike,
  botUserId: string,
  memberId: string,
  now: number
): boolean {
  if (!msg || msg.author?.id !== botUserId) return false;
  if (typeof msg.createdTimestamp === 'number' && now - msg.createdTimestamp > 120_000) return false;
  const content = msg.content ?? '';
  if (!content.includes(`<@${memberId}>`) && !content.includes(memberId)) return false;
  return /invit|welcome|diundang|total invite/i.test(content);
}

export async function cleanupDuplicateInviterLogs(params: {
  channel: DedupChannelLike | null | undefined;
  botUserId: string;
  memberId: string;
  now?: number;
}): Promise<{ keptId: string | null; deletedIds: string[] }> {
  const { channel, botUserId, memberId, now = Date.now() } = params;
  if (!channel?.messages?.fetch || !botUserId || !memberId) {
    return { keptId: null, deletedIds: [] };
  }
  let list: DedupMessageLike[] = [];
  try {
    const fetched = await channel.messages.fetch({ limit: 10 });
    list = [...(fetched?.values?.() ?? [])];
  } catch {
    return { keptId: null, deletedIds: [] };
  }
  const matches = list.filter((m) => isRecentInviterLogForMember(m, botUserId, memberId, now));
  if (matches.length <= 1) {
    return { keptId: matches[0]?.id ?? null, deletedIds: [] };
  }
  matches.sort((a, b) => compareSnowflakeAsc(a.id, b.id));
  const kept = matches[0];
  const deletedIds: string[] = [];
  for (const dup of matches.slice(1)) {
    try {
      await dup.delete?.();
      deletedIds.push(dup.id);
    } catch {
      // Ignore missing ManageMessages or already-deleted message
    }
  }
  return { keptId: kept.id, deletedIds };
}

async function sendInviterLogForMember(
  client: Client,
  member: { id: string; user: { tag: string }; guild: Guild },
  gData: GuildViennaData,
  inviterId: string | null,
  totalInvites: number,
  channel: DedupChannelLike & { send: (payload: Record<string, unknown>) => Promise<unknown> },
  ctx: RuntimeContext
): Promise<boolean> {
  const botUserId = client.user?.id ?? '';
  if (botUserId && typeof channel.messages?.fetch === 'function') {
    try {
      const recent = await channel.messages.fetch({ limit: 8 });
      const now = Date.now();
      const list = [...(recent?.values?.() ?? [])];
      if (list.some((m) => isRecentInviterLogForMember(m, botUserId, member.id, now))) {
        ctx.pushLog(
          'welcome',
          `Inviter log ganda dicegah untuk ${member.user.tag}`,
          'Log invite serupa sudah terkirim baru saja di channel.'
        );
        return false;
      }
    } catch {
      // Proceed if bot lacks ReadMessageHistory permission
    }
  }

  const rawMsg = renderInviterText(gData.inviterTemplate, member, inviterId, totalInvites);
  const resolved = resolveCustomEmojiShortcodes(rawMsg, client, member.guild);
  const clean =
    resolved.unresolved.length > 0
      ? resolved.text.replace(/:([a-zA-Z0-9_]{2,32}):/g, '').trim()
      : resolved.text;
  await channel.send({
    content: clean,
    allowedMentions: {
      users: inviterId ? [member.id, inviterId] : [member.id],
      parse: [],
    },
  });
  ctx.pushLog(
    'welcome',
    `Inviter log: ${member.user.tag}`,
    inviterId ? `Diundang oleh ${inviterId} (${totalInvites})` : 'Pengundang tidak terdeteksi'
  );

  if (botUserId && typeof channel.messages?.fetch === 'function') {
    for (const delayMs of [1500, 5500]) {
      const cleanupTimer = setTimeout(() => {
        void cleanupDuplicateInviterLogs({
          channel,
          botUserId,
          memberId: member.id,
        });
      }, delayMs);
      if (typeof (cleanupTimer as { unref?: () => void }).unref === 'function') {
        (cleanupTimer as { unref: () => void }).unref();
      }
    }
  }
  return true;
}

export async function handleGuildMemberAdd(
  client: Client,
  member: GuildMember,
  ctx: RuntimeContext
): Promise<void> {
  const memberKey = member.guild?.id && member.id ? `${member.guild.id}:${member.id}` : '';
  if (memberKey) {
    if (memberAddInFlightKeys.has(memberKey)) {
      return;
    }
    if (!markProcessedOnce(processedMemberAddKeys, memberKey, 60_000)) {
      return;
    }
    memberAddInFlightKeys.add(memberKey);
  }

  try {
    const store = ctx.getStore();
    const gData = ensureGuildData(store, member.guild.id);

    // 1. Welcome Banner + Message
    const welcomeChannelId = gData.welcomeChannelId || store.settings.welcomeChannelId;
    if (store.settings.welcomeEnabled && welcomeChannelId) {
      const ch =
        member.guild.channels.cache.get(welcomeChannelId) ??
        (await member.guild.channels.fetch(welcomeChannelId).catch(() => null));
      if (ch && ch.isTextBased()) {
        await sendWelcomeForMember(client, member, gData, store, ch as WelcomeChannelLike, ctx, {
          dedupeChannel: true,
        });
      }
    }

    // 2. Inviter Attribution
    if (gData.inviterChannelId) {
      await withInviteProcessingLock(member.guild.id, async () => {
        let matchedInviterId: string | null = null;
        try {
          const prevInvites = inviteCache.get(member.guild.id) ?? new Map<string, number>();
          const newInvites = await member.guild.invites.fetch();
          const nextMap = new Map<string, number>();

          for (const inv of newInvites.values()) {
            const uses = inv.uses ?? 0;
            nextMap.set(inv.code, uses);
            const prevUses = prevInvites.get(inv.code) ?? 0;
            if (uses > prevUses && inv.inviter?.id && !matchedInviterId) {
              matchedInviterId = inv.inviter.id;
            }
          }
          inviteCache.set(member.guild.id, nextMap);
        } catch {
          // Ignore missing ManageGuild/Invite attribution failures; log will still report fallback
        }

        if (matchedInviterId) {
          gData.inviteCounts[matchedInviterId] = (gData.inviteCounts[matchedInviterId] ?? 0) + 1;
          saveStore(store);
        }

        try {
          const invCh =
            member.guild.channels.cache.get(gData.inviterChannelId) ??
            (await member.guild.channels.fetch(gData.inviterChannelId).catch(() => null));
          if (invCh && invCh.isTextBased()) {
            const total = matchedInviterId ? gData.inviteCounts[matchedInviterId] ?? 0 : 0;
            await sendInviterLogForMember(client, member, gData, matchedInviterId, total, invCh, ctx);
          }
        } catch (err) {
          ctx.pushLog('error', 'Gagal mengirim inviter log', err instanceof Error ? err.message : String(err));
        }
      });
    }
  } finally {
    if (memberKey) {
      memberAddInFlightKeys.delete(memberKey);
    }
  }
}

export async function handleGuildMemberRemove(
  member: GuildMember,
  ctx: RuntimeContext
): Promise<void> {
  const store = ctx.getStore();
  const gData = ensureGuildData(store, member.guild.id);
  const record = gData.verifyRecords[member.id];
  if (record) {
    record.leftAt = Date.now();
    saveStore(store);
  }
}

async function enforceAutoModOnMessage(
  client: Client,
  message: Message,
  store: PersistedStore,
  gData: GuildViennaData,
  ctx: RuntimeContext,
  options: { checkSpamRate: boolean }
): Promise<boolean> {
  if (!message.guild || message.author.bot) return false;
  const member = message.member;
  const exempt =
    !member ||
    member.permissions.has(PermissionFlagsBits.Administrator) ||
    member.permissions.has(PermissionFlagsBits.ManageMessages) ||
    (Boolean(gData.modRoleId) && member.roles.cache.has(gData.modRoleId));

  if (exempt) return false;

  const content = (message.content ?? '').trim();
  const isNsfwChannel =
    message.channel && 'nsfw' in message.channel ? Boolean(message.channel.nsfw) : false;

  const attachmentsList = message.attachments
    ? [...message.attachments.values()].map((att) => ({
        name: att.name,
        url: att.url,
        proxyURL: att.proxyURL,
        contentType: att.contentType,
        description: att.description,
        spoiler: att.spoiler,
      }))
    : [];

  const embedsList = Array.isArray(message.embeds)
    ? message.embeds.map((em) => ({
        title: em.title,
        description: em.description,
        url: em.url,
        footer: em.footer ? { text: em.footer.text } : null,
        image: em.image ? { url: em.image.url } : null,
        thumbnail: em.thumbnail ? { url: em.thumbnail.url } : null,
      }))
    : [];

  const detected = evaluateAutoModMessage({
    guildId: message.guild.id,
    authorId: message.author.id,
    content,
    mentionCount: message.mentions.users.size + message.mentions.roles.size,
    isNsfwChannel,
    attachments: attachmentsList,
    embeds: embedsList,
    autoMod: gData.autoMod,
  });

  let triggeredRule: AutoModRuleKey | null = detected?.rule ?? null;
  let ruleReason = detected?.reason ?? '';
  const ruleDetail = detected?.detail ?? '';

  if (!triggeredRule && options.checkSpamRate && gData.autoMod.antiSpam) {
    const key = `${message.guild.id}:${message.author.id}`;
    const now = Date.now();
    const timestamps = (spamWindow.get(key) ?? []).filter((t) => now - t < 5000);
    timestamps.push(now);
    spamWindow.set(key, timestamps);
    if (timestamps.length > 4) {
      triggeredRule = 'antiSpam';
      ruleReason = 'Spam pesan cepat (>4 pesan dalam 5 detik)';
    }
  }

  if (!triggeredRule) return false;

  await message.delete().catch(() => undefined);

  const basePunishment: PunishmentType =
    gData.autoMod.punishments[triggeredRule] ?? 'warn';
  const existingWarnings = (gData.warnings[member.id] ?? []).length;
  const escalatedAction = resolveEscalatedPunishment({
    guildId: message.guild.id,
    userId: message.author.id,
    basePunishment,
    autoEscalate: Boolean(gData.autoMod.autoEscalate),
    existingWarningCount: existingWarnings,
  });

  const noticeText =
    triggeredRule === 'antiSpam'
      ? `<@${message.author.id}> Jangan spam chat ya sayang🥰`
      : triggeredRule === 'antiPhishing'
        ? `🛡️ Pesan dari <@${message.author.id}> dihapus otomatis (terdeteksi **phishing / scam / file berbahaya**). Tindakan: **${escalatedAction.punishment.toUpperCase()}**.`
        : triggeredRule === 'antiPorn'
          ? `🔞 Pesan dari <@${message.author.id}> dihapus otomatis (terdeteksi **link / media pornografi & NSFW**). Tindakan: **${escalatedAction.punishment.toUpperCase()}**.`
          : triggeredRule === 'antiImageSpam'
            ? `🖼️ Pesan dari <@${message.author.id}> dihapus otomatis (terdeteksi **spam gambar/media**). Tindakan: **${escalatedAction.punishment.toUpperCase()}**.`
            : null;

  if (noticeText && message.channel && 'send' in message.channel && typeof message.channel.send === 'function') {
    const warnMsg = await message.channel
      .send({
        content: noticeText,
        allowedMentions: { users: [message.author.id], parse: [] },
      })
      .catch(() => null);
    if (warnMsg) setTimeout(() => void warnMsg.delete().catch(() => undefined), 5000);
  }

  const finalPunishment = escalatedAction.punishment;
  let punishmentApplied: PunishmentType = finalPunishment;
  try {
    if (finalPunishment === 'timeout' && member.moderatable) {
      await member.timeout(escalatedAction.timeoutMs || 10 * 60 * 1000, `AutoMod: ${ruleReason}`);
    } else if (finalPunishment === 'kick' && member.kickable) {
      await member.kick(`AutoMod: ${ruleReason}`);
    } else if (finalPunishment === 'ban' && member.bannable) {
      await member.ban({
        reason: `AutoMod: ${ruleReason}`,
        ...(escalatedAction.deleteMessageSeconds > 0
          ? { deleteMessageSeconds: escalatedAction.deleteMessageSeconds }
          : {}),
      });
    } else {
      punishmentApplied = 'warn';
      const list = gData.warnings[member.id] ?? [];
      list.push({
        id: crypto.randomUUID().slice(0, 8),
        moderatorId: client.user?.id ?? 'automod',
        reason: `AutoMod: ${ruleReason}`,
        timestamp: Date.now(),
      });
      gData.warnings[member.id] = list;
    }
  } catch {
    punishmentApplied = 'warn';
  }

  const reasonSummary = [
    ruleReason,
    ruleDetail ? `[${ruleDetail}]` : '',
    `→ ${punishmentApplied}${escalatedAction.escalated ? ` (eskalasi #${escalatedAction.strikeCount})` : ''}`,
  ]
    .filter(Boolean)
    .join(' ');

  await recordModCase(message.guild, gData, store, {
    action: 'automod',
    targetId: message.author.id,
    targetTag: message.author.tag,
    moderatorId: client.user?.id ?? 'automod',
    moderatorTag: client.user?.tag ?? 'Guard Sistem Linux Store AutoMod',
    reason: reasonSummary,
  });
  ctx.pushLog('mod', `AutoMod: ${ruleReason}`, `${message.author.tag} (${punishmentApplied})`);
  return true;
}

export async function handleMessageUpdate(
  client: Client,
  newMessage: Message,
  ctx: RuntimeContext
): Promise<void> {
  if (!newMessage.guild || newMessage.author?.bot) return;
  const store = ctx.getStore();
  const gData = ensureGuildData(store, newMessage.guild.id);
  await enforceAutoModOnMessage(client, newMessage, store, gData, ctx, {
    checkSpamRate: false,
  });
}

export async function handleMessageCreate(
  client: Client,
  message: Message,
  ctx: RuntimeContext
): Promise<void> {
  if (message.author.bot || !message.guild) return;
  if (message.id && !markProcessedOnce(processedMessageIds, message.id, 60_000)) {
    return;
  }
  const store = ctx.getStore();
  const gData = ensureGuildData(store, message.guild.id);
  const member = message.member;

  // 1. Check pending or direct QRIS proof image upload in this channel
  const proofKey = `${message.channelId}:${message.author.id}`;
  const pendingProof = pendingProofUploads.get(proofKey);
  if (message.attachments.size > 0) {
    const firstImageAtt = Array.from(message.attachments.values()).find(
      (att) => att && (att.contentType?.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(att.name))
    );
    if (firstImageAtt) {
      let inv: QrisInvoice | undefined;
      if (pendingProof) {
        inv =
          gData.invoices.find((i) => i.id === pendingProof.invoiceId && i.status === 'unpaid') ??
          gData.invoices.find((i) => i.channelId === message.channelId && i.status === 'unpaid');
      } else {
        const activeTicket = gData.activeTickets.find((t) => t.channelId === message.channelId);
        const chName =
          message.channel && 'name' in message.channel && typeof message.channel.name === 'string'
            ? message.channel.name
            : '';
        const isPurchaseTicket = activeTicket?.type === 'purchase' || chName.startsWith('purchase-');
        if (isPurchaseTicket) {
          const openInv = gData.invoices.find(
            (i) => i.channelId === message.channelId && i.status === 'unpaid'
          );
          if (openInv) {
            const sellerRef = getEffectiveSellerRef(gData, activeTicket, openInv);
            const isBuyer = !openInv.buyerId || openInv.buyerId === message.author.id;
            const isStaff = isTicketSellerOrAdmin(member, sellerRef, gData);
            if (isBuyer || !isStaff) {
              inv = openInv;
            }
          }
        }
      }

      if (inv && inv.status === 'unpaid') {
        pendingProofUploads.delete(proofKey);
        await submitProofImageForInvoice({
          store,
          inv,
          submitterId: message.author.id,
          submitterTag: message.author.tag,
          proofUrl: firstImageAtt.url,
          channel: message.channel as unknown as ProofChannelLike,
          botUserId: client.user?.id,
          triggerMessageId: message.id,
          replyFn: (payload) => message.reply(payload),
          ctx,
        });
        return;
      }
    }
  }

  // 2. Admin !hapus[:jumlah] shortcut
  const content = message.content.trim();
  if (content === '!hapus' || /^!hapus:\d+$/.test(content)) {
    if (!isBotAdmin(member, gData)) {
      await message.reply('Hanya Admin bot yang dapat menjalankan `!hapus`.').catch(() => undefined);
      return;
    }
    const countStr = content.includes(':') ? content.split(':')[1] : '';
    const amount = countStr ? Math.min(1000, Math.max(1, Number.parseInt(countStr, 10))) : undefined;
    const statusMsg = await message.reply('Menghapus pesan...').catch(() => null);
    const { deleted, failed } = await purgeChannelMessages(message.channel, amount);
    const summary =
      failed > 0
        ? `Selesai: ${deleted} pesan dihapus, ${failed} pesan gagal dihapus. Jalankan ulang perintah untuk mencoba lagi.`
        : `Selesai: ${deleted} pesan berhasil dihapus.`;
    ctx.pushLog('mod', `!hapus oleh ${message.author.tag}`, summary);
    if (statusMsg) {
      await statusMsg.edit(summary).catch(() => undefined);
      setTimeout(() => void statusMsg.delete().catch(() => undefined), 6000);
    }
    return;
  }

  // 2b. Purchase Ticket: auto-bind Kode Produk & auto-send QRIS when buyer requests QRIS/Kris
  const activeTicketInChannel = gData.activeTickets.find((t) => t.channelId === message.channelId);
  if (activeTicketInChannel) {
    activeTicketInChannel.lastActivityAt = Date.now();
  }
  const channelName =
    message.channel && 'name' in message.channel && typeof message.channel.name === 'string'
      ? message.channel.name
      : '';
  const hasChannelUnpaidInvoice = gData.invoices.some(
    (i) => i.channelId === message.channelId && i.status === 'unpaid'
  );
  const isPurchaseChannel =
    activeTicketInChannel?.type === 'purchase' ||
    channelName.startsWith('purchase-') ||
    hasChannelUnpaidInvoice;

  if (isPurchaseChannel && gData.products.length > 0 && content && !content.startsWith(store.settings.prefix)) {
    const codeMatch = content.match(/kode\s*produk\s*:\s*`?([a-z0-9_-]{2,24})`?/i);
    const candidateCode = (codeMatch?.[1] ?? content.replace(/[`*]/g, '').trim()).toUpperCase();
    const matchedProd = gData.products.find(
      (p) =>
        p.code.toUpperCase() === candidateCode ||
        content.toUpperCase().split(/\s+/).includes(p.code.toUpperCase())
    );
    if (matchedProd) {
      const openInv = gData.invoices.find(
        (i) => i.channelId === message.channelId && i.status === 'unpaid'
      );
      if (openInv && (openInv.amount === 0 || openInv.product.startsWith('Order Tiket #'))) {
        openInv.product = `${matchedProd.name} [${matchedProd.code}]`;
        openInv.productId = matchedProd.id;
        openInv.productCode = matchedProd.code;
        openInv.amount = matchedProd.price;
        if (matchedProd.sellerName) openInv.sellerName = matchedProd.sellerName;
        if (matchedProd.sellerUserId) openInv.sellerUserId = matchedProd.sellerUserId;
        openInv.updatedAt = Date.now();
        if (activeTicketInChannel) {
          activeTicketInChannel.productId = matchedProd.id;
          activeTicketInChannel.productCode = matchedProd.code;
          if (matchedProd.sellerName) activeTicketInChannel.sellerName = matchedProd.sellerName;
          if (matchedProd.sellerUserId) activeTicketInChannel.sellerUserId = matchedProd.sellerUserId;
        }
        saveStore(store);

        const qrisRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder()
            .setCustomId(`vienna_ticket_qris:${openInv.id}`)
            .setLabel('Kirim QRIS')
            .setEmoji('💳')
            .setStyle(ButtonStyle.Primary),
          new ButtonBuilder()
            .setCustomId(`vienna_qris_acc:${openInv.id}`)
            .setLabel('ACC Produk')
            .setEmoji('✅')
            .setStyle(ButtonStyle.Success),
          new ButtonBuilder()
            .setCustomId(`vienna_ticket_close:${openInv.ticketCode}`)
            .setLabel('Close Ticket')
            .setEmoji('🔒')
            .setStyle(ButtonStyle.Danger)
        );
        await message
          .reply({
            content: `✅ Kode produk **${matchedProd.code}** terdeteksi (**${matchedProd.name}** · ${formatRupiah(matchedProd.price)}) dan sudah dicatat ke **Riwayat Invoice QRIS Manual** (#${openInv.ticketCode}). Ketik **qris** / klik tombol di bawah untuk membayar.`,
            components: [qrisRow],
            allowedMentions: { parse: [] },
          })
          .catch(() => undefined);
      }
    }
  }

  const askedQrisInTicket =
    isPurchaseChannel &&
    (/\b(qris|kris|qrisnya|krisnya|qr)\b/i.test(content) ||
      /kode\s+pembayaran|minta\s+(?:kode\s+)?(?:qris|kris|bayar|pembayaran)|bayar\s+(?:pakai\s+)?(?:qris|kris)/i.test(
        content
      ));
  const askedQrisExplicit =
    /(?:minta|kirim|mau|kode\s+pembayaran|bayar\s+(?:pakai|via|lewat)?)\s+(?:kode\s+)?(?:qris|kris)\b|kode\s+pembayaran\s+(?:qris|kris)/i.test(
      content
    );

  if ((askedQrisInTicket || askedQrisExplicit) && 'send' in message.channel) {
    await sendOrCreateQrisForChannel({
      guild: message.guild,
      store,
      gData,
      channel: message.channel as unknown as QrisChannelLike,
      userId: message.author.id,
      botUserId: client.user?.id,
      ctx,
    });
    return;
  }

  // 3. AutoMod (exempts Administrator, ManageMessages, and configured Mod Role)
  const modHandled = await enforceAutoModOnMessage(client, message, store, gData, ctx, {
    checkSpamRate: true,
  });
  if (modHandled) {
    return;
  }

  // 3b. Level & XP System (isolated so it never conflicts with AutoMod, Tickets, or Music)
  try {
    const levelCfg = ensureLevelingData(gData).config;
    if (levelCfg.enabled) {
      const hasImage = isImageAttachmentMessage(message);
      const isPrefixCmd = content.startsWith(store.settings.prefix) || /^g![a-z]/i.test(content);
      if (!isPrefixCmd || hasImage) {
        const xpResult = awardMessageXp({
          gData,
          guildId: message.guild.id,
          channelId: message.channelId,
          userId: message.author.id,
          userTag: message.author.tag,
          content,
          hasImage,
        });
        if (xpResult.awarded || xpResult.reason === 'spam_burst') {
          saveStore(store);
        }
        if (xpResult.leveledUp) {
          const targetMember =
            member ?? (await message.guild.members.fetch(message.author.id).catch(() => null));
          const grantedRoles = targetMember
            ? await assignEligibleLevelRoles(targetMember, gData, xpResult.newLevel)
            : [];
          if (grantedRoles.length > 0) {
            saveStore(store);
          }
          const embed = buildLevelUpEmbed({
            userId: message.author.id,
            userTag: message.author.tag,
            oldLevel: xpResult.oldLevel,
            newLevel: xpResult.newLevel,
            totalXp: xpResult.profile.xp,
            points: xpResult.profile.points,
            grantedRoles,
          });
          void postLevelLogEmbed(message.guild, gData, embed, {
            botUserId: client.user?.id,
            dedupeKey: `${message.author.tag} → Level ${xpResult.newLevel}`,
            announceChannel: message.channel,
          });
          ctx.pushLog(
            'level',
            `Level Up: ${message.author.tag} → Lv ${xpResult.newLevel}`,
            `${xpResult.profile.xp} XP · ${xpResult.profile.points} poin`
          );
        }
      }
    }
  } catch {
    // Keep message handling completely resilient
  }

  // 4. Custom Prefix Commands & Auto-Responder (plus g! shorthand for music commands like g!play <link>)
  const prefix = store.settings.prefix;
  const musicPrefixCmd = parseMusicPrefixCommand(content, prefix);
  if (musicPrefixCmd) {
    const trigger = musicPrefixCmd.trigger;
    const musicArg = musicPrefixCmd.arg;
    const dedupKey = `${message.guild.id}:${message.channelId}:${message.author.id}:${trigger}:${musicArg.toLowerCase()}`;
    if (!markProcessedOnce(processedMusicCommands, dedupKey, 2_500)) {
      return;
    }
    const guildMemberForVoice =
      message.member ?? (await message.guild.members.fetch(message.author.id).catch(() => null));
    const userVoiceChannel = guildMemberForVoice?.voice?.channel ?? null;

    const makeOnMode247Change = (gId: string) => (enabled: boolean, voiceChannelId: string, textChannelId: string | null) => {
      const target = ensureGuildData(store, gId);
      target.music247 = { enabled, voiceChannelId, textChannelId };
      saveStore(store);
    };

    if (trigger === 'join') {
      if (!userVoiceChannel || !isVoiceChannelValid(userVoiceChannel)) {
        await message.reply('Masuk ke voice channel dulu ya sebelum memakai perintah join.').catch(() => undefined);
        return;
      }
      const existingSnap = getMusicSnapshot(message.guild.id);
      if (existingSnap.connected && existingSnap.voiceChannelId === userVoiceChannel.id) {
        await message.reply(`🎧 Bot sudah berada di <#${userVoiceChannel.id}>.`).catch(() => undefined);
        return;
      }
      try {
        await joinGuildVoiceChannel(message.guild, userVoiceChannel, {
          textChannelId: message.channelId,
          textChannel: message.channel,
          invitedByUserId: message.author.id,
          mode247: false,
          autoStart247: false,
          skipAutoStartTimer: true,
          onLog: (s, d) => ctx.pushLog('music', s, d),
          onMode247Change: makeOnMode247Change(message.guild.id),
        });
        await message
          .reply(
            `🎧 Berhasil bergabung ke <#${userVoiceChannel.id}>! Silakan putar lagu dengan \`${musicPrefixCmd.prefixUsed}play <judul/link>\` atau \`/play\`. (Ketik \`${musicPrefixCmd.prefixUsed}247 on\` jika ingin mode 24/7.)`
          )
          .catch(() => undefined);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Gagal masuk ke voice channel.';
        await message.reply(`❌ ${msg}`).catch(() => undefined);
      }
      return;
    }

    const isBotInVoiceViaGateway = Boolean(message.guild.members?.me?.voice?.channelId);

    if (trigger === 'leave' || trigger === 'dc' || trigger === 'disconnect') {
      const left = leaveGuildVoice(message.guild.id, { manual: true });
      const target = ensureGuildData(store, message.guild.id);
      if (target.music247) {
        target.music247.enabled = false;
        saveStore(store);
      }
      if (!left && isBotInVoiceViaGateway) return;
      await message
        .reply(left ? '👋 Bot keluar dari voice channel & pemutaran dihentikan.' : 'Bot sedang tidak di voice channel.')
        .catch(() => undefined);
      if (left) ctx.pushLog('music', `Leave voice channel oleh ${message.author.tag}`, message.guild.name);
      return;
    }

    if (trigger === 'play' || trigger === 'p') {
      if (!musicArg) {
        await message.reply(`Contoh penggunaan: \`${musicPrefixCmd.prefixUsed}p https://youtu.be/...\` atau link Spotify / judul lagu.`).catch(() => undefined);
        return;
      }
      if (!userVoiceChannel || !isVoiceChannelValid(userVoiceChannel)) {
        await message.reply('Masuk ke voice channel dulu ya supaya bot bisa ikut join & memutar lagu!').catch(() => undefined);
        return;
      }
      try {
        if (musicArg.toLowerCase() === 'test') {
          await playVoiceTestTone(message.guild, userVoiceChannel, (s, d) => ctx.pushLog('music', s, d));
          await message.reply(`🔔 Nada tes audio diputar di <#${userVoiceChannel.id}> (2.5 detik).`).catch(() => undefined);
          return;
        }
        const tracks = await resolveMusicTracks(musicArg, `<@${message.author.id}>`);
        const sameVoiceChat = message.channelId === userVoiceChannel.id;
        const { session, added, startedNow, playError } = await enqueueAndPlayTracks(
          message.guild,
          userVoiceChannel,
          tracks,
          {
            textChannel: message.channel,
            invitedByUserId: message.author.id,
            mode247: false,
            suppressStartNotice: sameVoiceChat,
            onLog: (s, d) => ctx.pushLog('music', s, d),
            onMode247Change: makeOnMode247Change(message.guild.id),
          }
        );
        if (playError) {
          await message.reply(`❌ Gagal memutar lagu: ${playError}`).catch(() => undefined);
          return;
        }
        const snap = getMusicSnapshot(message.guild.id);
        if (startedNow && snap.nowPlaying) {
          await message
            .reply({
              content:
                added > 1
                  ? `✅ **Added Playlist** — menambahkan **${added} lagu** ke antrean di <#${session.voiceChannelId}>.`
                  : undefined,
              embeds: [buildStartedPlayingEmbed(snap.nowPlaying)],
            })
            .catch(() => undefined);
        } else {
          await message
            .reply({
              content:
                added > 1
                  ? `✅ **Added Playlist** — menambahkan **${added} lagu** ke antrean di <#${session.voiceChannelId}>.`
                  : `➕ Ditambahkan ke antrean: **${tracks[0].title}**`,
            })
            .catch(() => undefined);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Gagal memutar lagu.';
        await message.reply(`❌ ${msg}`).catch(() => undefined);
      }
      return;
    }

    if (trigger === 'skip' || trigger === 's') {
      const r = controlMusic(message.guild.id, 'skip');
      if (!r.ok && isBotInVoiceViaGateway) return;
      await message.reply(r.message).catch(() => undefined);
      return;
    }
    if (trigger === 'pause') {
      const r = controlMusic(message.guild.id, 'pause');
      if (!r.ok && isBotInVoiceViaGateway) return;
      await message.reply(r.message).catch(() => undefined);
      return;
    }
    if (trigger === 'resume') {
      const r = controlMusic(message.guild.id, 'resume');
      if (!r.ok && isBotInVoiceViaGateway) return;
      await message.reply(r.message).catch(() => undefined);
      return;
    }
    if (trigger === 'stop') {
      const r = controlMusic(message.guild.id, 'stop');
      if (!r.ok && isBotInVoiceViaGateway) return;
      await message.reply(r.message).catch(() => undefined);
      return;
    }
    if (trigger === 'queue' || trigger === 'q') {
      const snap = getMusicSnapshot(message.guild.id);
      if (!snap.connected && isBotInVoiceViaGateway) return;
      await message.reply({ embeds: [buildQueueEmbed(snap)] }).catch(() => undefined);
      return;
    }
    if (trigger === 'np' || trigger === 'nowplaying') {
      const snap = getMusicSnapshot(message.guild.id);
      if (!snap.connected && isBotInVoiceViaGateway) return;
      await message
        .reply({ embeds: [buildNowPlayingEmbed(snap)], components: snap.connected ? buildMusicControlRows(snap) : [] })
        .catch(() => undefined);
      return;
    }
    if (trigger === 'vol' || trigger === 'volume') {
      const r = controlMusic(message.guild.id, 'volume', Number(musicArg));
      if (!r.ok && isBotInVoiceViaGateway) return;
      await message.reply(r.message).catch(() => undefined);
      return;
    }
    if (trigger === 'loop') {
      const mode = musicArg.toLowerCase();
      const r = controlMusic(
        message.guild.id,
        'loop',
        mode === 'off' || mode === 'track' || mode === 'queue' ? mode : undefined
      );
      if (!r.ok && isBotInVoiceViaGateway) return;
      await message.reply(r.message).catch(() => undefined);
      return;
    }
    if (trigger === 'shuffle') {
      const r = controlMusic(message.guild.id, 'shuffle');
      if (!r.ok && isBotInVoiceViaGateway) return;
      await message.reply(r.message).catch(() => undefined);
      return;
    }
    if (trigger === 'autoplay' || trigger === 'ap') {
      const mode = musicArg.toLowerCase();
      const r = controlMusic(
        message.guild.id,
        'autoplay',
        mode === 'on' || mode === 'off' ? mode : undefined
      );
      if (!r.ok && isBotInVoiceViaGateway) return;
      await message.reply(r.message).catch(() => undefined);
      return;
    }
    if (trigger === '247' || trigger === '24/7' || trigger === 'stay') {
      const mode = musicArg.toLowerCase();
      const normalized = mode === 'on' || mode === 'off' ? mode : undefined;
      const snap = getMusicSnapshot(message.guild.id);
      if (!snap.connected && normalized !== 'off') {
        if (!userVoiceChannel || !isVoiceChannelValid(userVoiceChannel)) {
          await message.reply('Masuk ke voice channel dulu ya sebelum mengaktifkan Mode 24/7.').catch(() => undefined);
          return;
        }
        try {
          await joinGuildVoiceChannel(message.guild, userVoiceChannel, {
            textChannelId: message.channelId,
            textChannel: message.channel,
            invitedByUserId: message.author.id,
            mode247: true,
            autoStart247: true,
            onLog: (s, d) => ctx.pushLog('music', s, d),
            onMode247Change: makeOnMode247Change(message.guild.id),
          });
          await message
            .reply(`🎧 Mode 24/7: **AKTIF** di <#${userVoiceChannel.id}> (memutar musik otomatis 24 jam nonstop & tidak ikut keluar saat pengundang keluar).`)
            .catch(() => undefined);
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Gagal mengaktifkan Mode 24/7.';
          await message.reply(`❌ ${msg}`).catch(() => undefined);
        }
        return;
      }
      const r = controlMusic(message.guild.id, 'mode247', normalized);
      await message.reply(r.message).catch(() => undefined);
      return;
    }
  }

  if (content.startsWith(prefix)) {
    const withoutPrefix = content.slice(prefix.length).trim();
    const [rawTrigger] = withoutPrefix.split(/\s+/);
    const trigger = (rawTrigger ?? '').toLowerCase();

    const botUserId = client.user?.id ?? '';

    if (trigger === 'ping') {
      const wsPing = Math.max(0, Math.round(client.ws.ping));
      const sent = await sendDedupedReplyAndSweep(
        message,
        botUserId,
        `Pong! Latensi ${wsPing}ms · Uptime ${ctx.getUptimeString()}`
      );
      if (sent) {
        ctx.pushLog('command', `${prefix}ping oleh ${message.author.tag}`, `${wsPing}ms`);
      }
      return;
    }

    if (trigger === 'help') {
      const active = store.commands.filter((c) => c.enabled);
      const list = active.map((c) => `\`${prefix}${c.trigger}\` — ${c.description}`).join('\n');
      await sendDedupedReplyAndSweep(
        message,
        botUserId,
        list ? `**Custom Commands:**\n${list}` : 'Gunakan `/help` untuk daftar perintah lengkap.'
      );
      return;
    }

    if (trigger === 'invites') {
      const targetUser = message.mentions.users.first() ?? message.author;
      const total = gData.inviteCounts[targetUser.id] ?? 0;
      await sendDedupedReplyAndSweep(message, botUserId, {
        content: `✿ **Total Invite <@${targetUser.id}>:** **${total}** undangan tercatat.`,
        allowedMentions: { parse: [] },
      });
      return;
    }

    // Custom prefix commands continue below

    const custom = store.commands.find((c) => c.enabled && c.trigger.toLowerCase() === trigger);
    if (custom) {
      const payload = custom.isEmbed
        ? {
            embeds: [
              new EmbedBuilder()
                .setColor(parseHexColor(custom.embedColor))
                .setDescription(custom.response),
            ],
            allowedMentions: { parse: [] },
          }
        : { content: custom.response, allowedMentions: { parse: [] } };
      const sent = await sendDedupedReplyAndSweep(message, botUserId, payload);
      if (sent) {
        custom.usageCount += 1;
        saveStore(store);
        ctx.pushLog('command', `${prefix}${custom.trigger} oleh ${message.author.tag}`, message.guild.name);
      }
      return;
    }
  }

  const botUserId = client.user?.id ?? '';
  const lowered = content.toLowerCase();
  for (const rule of store.autoResponders) {
    if (!rule.enabled || !rule.keyword.trim()) continue;
    const kw = rule.keyword.trim().toLowerCase();
    const matched =
      (rule.matchType === 'exact' && lowered === kw) ||
      (rule.matchType === 'startsWith' && lowered.startsWith(kw)) ||
      (rule.matchType === 'contains' && lowered.includes(kw));
    if (matched) {
      const sent = await sendDedupedReplyAndSweep(message, botUserId, {
        content: rule.reply,
        allowedMentions: { parse: [] },
      });
      if (sent) {
        rule.hitCount += 1;
        saveStore(store);
        ctx.pushLog('auto_reply', `Auto-reply "${rule.keyword}"`, `Untuk ${message.author.tag}`);
      }
      break;
    }
  }
}

export async function handleInteractionCreate(
  client: Client,
  interaction: Interaction,
  ctx: RuntimeContext
): Promise<void> {
  if (interaction.id && !markProcessedOnce(processedInteractionIds, interaction.id, 60_000)) {
    return;
  }
  try {
    if (interaction.isChatInputCommand()) {
      await handleSlashCommand(client, interaction, ctx);
      return;
    }
    if (interaction.isButton()) {
      await handleButton(client, interaction, ctx);
      return;
    }
    if (interaction.isModalSubmit()) {
      await handleModalSubmit(client, interaction, ctx);
      return;
    }
    if (interaction.isChannelSelectMenu()) {
      await handleChannelSelect(client, interaction, ctx);
      return;
    }
    if (interaction.isRoleSelectMenu()) {
      await handleRoleSelect(interaction, ctx);
      return;
    }
    if (interaction.isStringSelectMenu()) {
      await handleStringSelect(interaction, ctx);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Terjadi error interaksi';
    ctx.pushLog('error', 'Error interaksi Discord', msg);
    if (interaction.isRepliable()) {
      if (interaction.deferred && !interaction.replied) {
        await interaction
          .editReply({ content: `Terjadi kesalahan: ${msg}` })
          .catch(() => undefined);
      } else if (!interaction.replied && !interaction.deferred) {
        await interaction
          .reply({ content: `Terjadi kesalahan: ${msg}`, flags: MessageFlags.Ephemeral })
          .catch(() => undefined);
      }
    }
  }
}

export async function handleSlashCommand(
  client: Client,
  interaction: ChatInputCommandInteraction,
  ctx: RuntimeContext
): Promise<void> {
  const store = ctx.getStore();

  if (interaction.commandName === 'ping') {
    const wsPing = Math.max(0, Math.round(client.ws.ping));
    const embed = new EmbedBuilder()
      .setColor(0x4f46e5)
      .setTitle('Status Bot 24/7')
      .addFields(
        { name: 'Latensi Gateway', value: `${wsPing} ms`, inline: true },
        { name: 'Uptime Aktif', value: ctx.getUptimeString(), inline: true }
      )
      .setTimestamp();
    await interaction.reply({ embeds: [embed] });
    ctx.pushLog('slash', `/ping oleh ${interaction.user.tag}`, `${wsPing}ms`);
    return;
  }

  if (interaction.commandName === 'help') {
    const guildForHelp = interaction.guild;
    const gDataForHelp = guildForHelp ? ensureGuildData(store, guildForHelp.id) : null;
    const memberForHelp = interaction.member as GuildMember | null;
    const isAdminUser = Boolean(gDataForHelp && isBotAdmin(memberForHelp, gDataForHelp));
    const isModUser = Boolean(
      isAdminUser ||
        (gDataForHelp && isBotModerator(memberForHelp, gDataForHelp)) ||
        memberForHelp?.permissions.has(PermissionFlagsBits.ModerateMembers)
    );
    const fields: Array<{ name: string; value: string }> = [
      { name: 'Umum & Info', value: '`/ping`, `/help`, `/serverinfo`, `/userinfo`, `/invites`' },
      { name: 'Pembeli, Promo & Loyalitas', value: '`/promo list`, `/promo pakai <kode>`, `/poin cek`, `/poin top`, `/toko status`' },
      { name: 'Musik & Voice', value: '`/join`, `/leave`, `/play`, `/pause`, `/resume`, `/skip`, `/stop`, `/queue`, `/nowplaying`, `/volume`, `/loop`, `/shuffle`, `/autoplay` (bisa juga pakai `g!play <link>`, `g!skip`, dll)' },
    ];
    if (isModUser) {
      fields.push({
        name: 'Moderator & Keamanan',
        value: '`/poll`, `/say`, `/hapus chat`, `/warn`, `/warnings`, `/clear-warnings`, `/timeout`, `/untimeout`, `/kick`, `/ban`, `/unban`, `/modlogs`, `/case`',
      });
    }
    if (isAdminUser) {
      fields.push({
        name: 'Admin & Pengaturan Toko',
        value: '`/set`, `/panel`, `/reset verif`, `/inviter`, `/welcome`, `/announcement`, `/pricelist`, `/rekap`, `/toko buka/tutup`, `/promo buat/hapus`, `/qrist`, `/acc payment`, `/paymentlog`, `/247`, `/set-modrole`, `/set-modlog`, `/mod-config`, `/set-punishment`, `/server-scan`',
      });
    }
    const embed = new EmbedBuilder()
      .setColor(0x0ea5e9)
      .setTitle(
        isAdminUser
          ? 'Panduan Perintah (Admin) • Linux Store'
          : isModUser
            ? 'Panduan Perintah (Moderator) • Linux Store'
            : 'Panduan Perintah Anggota • Linux Store'
      )
      .addFields(fields);
    await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    return;
  }

  if (!interaction.guild) {
    await interaction.reply({
      content: 'Perintah ini hanya bisa dijalankan di dalam server Discord.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const guild = interaction.guild;
  const gData = ensureGuildData(store, guild.id);
  const member = interaction.member as GuildMember | null;

  if (interaction.commandName === 'serverinfo') {
    const embed = new EmbedBuilder()
      .setColor(0x4f46e5)
      .setTitle(guild.name)
      .addFields(
        { name: 'Total Member', value: `${guild.memberCount}`, inline: true },
        { name: 'Boost Level', value: `Tier ${guild.premiumTier}`, inline: true },
        { name: 'ID Server', value: guild.id, inline: true }
      )
      .setTimestamp(guild.createdAt);
    await interaction.reply({ embeds: [embed] });
    return;
  }

  if (interaction.commandName === 'userinfo') {
    const target = interaction.options.getUser('target') ?? interaction.user;
    const embed = new EmbedBuilder()
      .setColor(0x6366f1)
      .setTitle(target.tag)
      .setThumbnail(target.displayAvatarURL())
      .addFields(
        { name: 'User ID', value: target.id, inline: true },
        { name: 'Bot', value: target.bot ? 'Ya' : 'Tidak', inline: true }
      );
    await interaction.reply({ embeds: [embed] });
    return;
  }

  if (interaction.commandName === 'poll') {
    if (!isBotModerator(member, gData) && !member?.permissions.has(PermissionFlagsBits.ManageMessages)) {
      await interaction.reply({ content: 'Hanya Moderator / Admin yang dapat membuat voting (`/poll`).', flags: MessageFlags.Ephemeral });
      return;
    }
    const q = interaction.options.getString('pertanyaan', true).slice(0, 240);
    const o1 = interaction.options.getString('opsi1', true).slice(0, 200);
    const o2 = interaction.options.getString('opsi2', true).slice(0, 200);
    const embed = new EmbedBuilder()
      .setColor(0x4f46e5)
      .setTitle(q)
      .setDescription(`1️⃣ ${o1}\n\n2️⃣ ${o2}`)
      .setFooter({ text: `Dibuat oleh ${interaction.user.tag}` })
      .setTimestamp();
    const msg = await interaction.reply({ embeds: [embed], fetchReply: true });
    await msg.react('1️⃣');
    await msg.react('2️⃣');
    return;
  }

  if (interaction.commandName === 'say') {
    if (!isBotModerator(member, gData) && !member?.permissions.has(PermissionFlagsBits.ManageMessages)) {
      await interaction.reply({ content: 'Hanya Moderator / Admin yang dapat memakai perintah `/say`.', flags: MessageFlags.Ephemeral });
      return;
    }
    const pesan = interaction.options.getString('pesan', true).slice(0, 1800);
    await interaction.reply({ content: 'Pesan dikirim.', flags: MessageFlags.Ephemeral });
    if (interaction.channel && 'send' in interaction.channel) {
      await interaction.channel.send({ content: pesan, allowedMentions: { parse: [] } });
    }
    return;
  }

  // /set subcommands (Admin only)
  if (interaction.commandName === 'set') {
    if (!isBotAdmin(member, gData)) {
      await interaction.reply({ content: 'Hanya Admin bot yang dapat menjalankan perintah ini.', flags: MessageFlags.Ephemeral });
      return;
    }
    const sub = interaction.options.getSubcommand();

    if (sub === 'welcome') {
      const ch = interaction.options.getChannel('channel', true);
      const judul = interaction.options.getString('judul')?.trim();
      const deskripsi = interaction.options.getString('deskripsi')?.trim();

      if (judul) {
        const res = resolveCustomEmojiShortcodes(judul, client, guild);
        if (res.unresolved.length > 0) {
          await interaction.reply({
            content: `Shortcode emoji tidak dikenali/ambigu: ${res.unresolved.join(', ')}. Gunakan kode penuh \`<:nama:id>\`.`,
            flags: MessageFlags.Ephemeral,
          });
          return;
        }
        gData.welcomeTitle = res.text;
      }
      if (deskripsi) {
        const res = resolveCustomEmojiShortcodes(deskripsi, client, guild);
        if (res.unresolved.length > 0) {
          await interaction.reply({
            content: `Shortcode emoji tidak dikenali/ambigu: ${res.unresolved.join(', ')}.`,
            flags: MessageFlags.Ephemeral,
          });
          return;
        }
        gData.welcomeDescription = res.text;
      }
      gData.welcomeChannelId = ch.id;
      saveStore(store);
      ctx.pushLog('welcome', `Welcome channel diatur ke #${ch.name}`, interaction.user.tag);
      await interaction.reply({
        content: `Channel welcome diatur ke <#${ch.id}>.`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === 'order') {
      const ch = interaction.options.getChannel('channel', true);
      gData.orderChannelId = ch.id;
      saveStore(store);
      await interaction.reply({
        content: `Channel tombol ORDER pricelist diatur ke <#${ch.id}>.`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === 'verify') {
      const ch = interaction.options.getChannel('channel', true);
      const verifyRole = interaction.options.getRole('role', true);
      const resetRole = interaction.options.getRole('reset_role', true);
      gData.verify.channelId = ch.id;
      gData.verify.verifyRoleId = verifyRole.id;
      gData.verify.resetRoleId = resetRole.id;

      const targetCh = guild.channels.cache.get(ch.id);
      if (!targetCh || !targetCh.isTextBased()) {
        await interaction.reply({ content: 'Channel tidak valid.', flags: MessageFlags.Ephemeral });
        return;
      }
      const payload = await buildVerifyPanelPayload(client, guild, gData);
      const sent = await targetCh.send(payload);
      gData.verify.panelMessageId = sent.id;
      saveStore(store);
      ctx.pushLog('verify', `Panel verifikasi dipasang di #${ch.name}`, `Role: ${verifyRole.name}`);
      await interaction.reply({
        content: `Panel verifikasi dipasang di <#${ch.id}> dengan role <@&${verifyRole.id}> dan reset role <@&${resetRole.id}>.`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === 'ticket') {
      const ch = interaction.options.getChannel('channel', true);
      const wizardId = crypto.randomUUID().slice(0, 8);
      ticketWizards.set(wizardId, {
        userId: interaction.user.id,
        guildId: guild.id,
        panelChannelId: ch.id,
        panelTitle: gData.ticket.panelTitle,
        panelDescription: gData.ticket.panelDescription,
        purchaseCategoryId: gData.ticket.purchaseCategoryId,
        reportCategoryId: gData.ticket.reportCategoryId,
        questionCategoryId: gData.ticket.questionCategoryId,
        memberRoleId: gData.ticket.memberRoleId,
        purchaseLogChannelId: gData.ticket.purchaseLogChannelId,
        expiresAt: Date.now() + 10 * 60_000,
      });

      const modal = new ModalBuilder()
        .setCustomId(`vienna_ticket_modal:${wizardId}`)
        .setTitle('Setup Panel Tiket (Langkah 1/3)');
      modal.addComponents(
        new ActionRowBuilder<TextInputBuilder>().addComponents(
          new TextInputBuilder()
            .setCustomId('panel_title')
            .setLabel('Judul Panel Tiket')
            .setStyle(TextInputStyle.Short)
            .setValue(gData.ticket.panelTitle.slice(0, 100))
            .setRequired(true)
        ),
        new ActionRowBuilder<TextInputBuilder>().addComponents(
          new TextInputBuilder()
            .setCustomId('panel_desc')
            .setLabel('Deskripsi Panel Tiket')
            .setStyle(TextInputStyle.Paragraph)
            .setValue(gData.ticket.panelDescription.slice(0, 1500))
            .setRequired(true)
        )
      );
      await interaction.showModal(modal);
      return;
    }
  }

  if (interaction.commandName === 'panel' && interaction.options.getSubcommand() === 'verif') {
    if (!isBotAdmin(member, gData)) {
      await interaction.reply({ content: 'Hanya Admin bot yang dapat menjalankan perintah ini.', flags: MessageFlags.Ephemeral });
      return;
    }
    if (!gData.verify.channelId) {
      await interaction.reply({ content: 'Jalankan `/set verify` terlebih dahulu.', flags: MessageFlags.Ephemeral });
      return;
    }
    const ch =
      guild.channels.cache.get(gData.verify.channelId) ??
      (await guild.channels.fetch(gData.verify.channelId).catch(() => null));
    if (!ch || !ch.isTextBased()) {
      await interaction.reply({ content: 'Channel verifikasi tidak ditemukan.', flags: MessageFlags.Ephemeral });
      return;
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const payload = await buildVerifyPanelPayload(client, guild, gData);
    const msg = await ch.send(payload);
    gData.verify.panelMessageId = msg.id;
    saveStore(store);
    ctx.pushLog('verify', `Panel verifikasi dikirim ulang ke #${ch.name}`, interaction.user.tag);
    await interaction.editReply({ content: `Panel verifikasi dikirim ulang ke <#${ch.id}>.` });
    return;
  }

  if (interaction.commandName === 'panel' && interaction.options.getSubcommand() === 'ticket') {
    if (!isBotAdmin(member, gData)) {
      await interaction.reply({ content: 'Hanya Admin bot yang dapat menjalankan perintah ini.', flags: MessageFlags.Ephemeral });
      return;
    }
    if (!gData.ticket.panelChannelId) {
      await interaction.reply({ content: 'Jalankan `/set ticket` terlebih dahulu.', flags: MessageFlags.Ephemeral });
      return;
    }
    const ch =
      guild.channels.cache.get(gData.ticket.panelChannelId) ??
      (await guild.channels.fetch(gData.ticket.panelChannelId).catch(() => null));
    if (!ch || !ch.isTextBased()) {
      await interaction.reply({ content: 'Channel panel tiket tidak ditemukan.', flags: MessageFlags.Ephemeral });
      return;
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const payload = await buildTicketPanelPayload(client, guild, gData, {
      dashboardUrl: store.bridgeConfig?.vercelAppUrl,
    });
    const msg = await ch.send(payload);
    gData.ticket.panelMessageId = msg.id;
    saveStore(store);
    ctx.pushLog('ticket', `Panel tiket dikirim ulang ke #${ch.name}`, interaction.user.tag);
    await interaction.editReply({ content: `Panel Ticket Center dikirim ulang ke <#${ch.id}>.` });
    return;
  }

  if (interaction.commandName === 'reset' && interaction.options.getSubcommand() === 'verif') {
    const canReset =
      isBotAdmin(member, gData) ||
      (Boolean(gData.verify.resetRoleId) && Boolean(member?.roles.cache.has(gData.verify.resetRoleId)));
    if (!canReset) {
      await interaction.reply({ content: 'Anda tidak memiliki role untuk mereset verifikasi.', flags: MessageFlags.Ephemeral });
      return;
    }
    const targetUser = interaction.options.getUser('anggota', true);
    if (targetUser.bot) {
      await interaction.reply({ content: 'Akun bot tidak dapat dipilih.', flags: MessageFlags.Ephemeral });
      return;
    }
    const targetMember = await guild.members.fetch(targetUser.id).catch(() => null);
    if (targetMember && gData.verify.verifyRoleId && targetMember.roles.cache.has(gData.verify.verifyRoleId)) {
      try {
        await targetMember.roles.remove(gData.verify.verifyRoleId, `Reset verif oleh ${interaction.user.tag}`);
      } catch {
        await interaction.reply({
          content: 'Gagal mencabut role verifikasi. Pastikan role bot berada di atas role verifikasi.',
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
    }
    delete gData.verifyRecords[targetUser.id];
    saveStore(store);
    ctx.pushLog('verify', `Reset verif untuk ${targetUser.tag}`, `Oleh ${interaction.user.tag}`);
    await interaction.reply({
      content: `Data verifikasi & cooldown <@${targetUser.id}> telah direset (nickname tidak diubah).`,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (interaction.commandName === 'inviter') {
    if (!isBotAdmin(member, gData)) {
      await interaction.reply({ content: 'Hanya Admin bot yang dapat mengatur inviter.', flags: MessageFlags.Ephemeral });
      return;
    }
    const ch = interaction.options.getChannel('channel', true);
    const modal = new ModalBuilder()
      .setCustomId(`vienna_inviter_modal:${ch.id}`)
      .setTitle('Template Pesan Inviter');
    modal.addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder()
          .setCustomId('template')
          .setLabel('Template ({user}, {userinvite}, {total})')
          .setStyle(TextInputStyle.Paragraph)
          .setValue(gData.inviterTemplate.slice(0, 1500))
          .setRequired(true)
      )
    );
    await interaction.showModal(modal);
    return;
  }

  if (interaction.commandName === 'welcome') {
    if (!isBotAdmin(member, gData)) {
      await interaction.reply({ content: 'Hanya Admin bot yang dapat mengelola fitur Welcome.', flags: MessageFlags.Ephemeral });
      return;
    }
    const sub = interaction.options.getSubcommand();
    if (sub === 'toggle') {
      const aktif = interaction.options.getBoolean('aktif', true);
      store.settings.welcomeEnabled = aktif;
      saveStore(store);
      ctx.pushLog('welcome', `Welcome otomatis ${aktif ? 'diaktifkan' : 'dinonaktifkan'}`, interaction.user.tag);
      await interaction.reply({
        content: `Fitur Welcome otomatis sekarang **${aktif ? 'Aktif' : 'Nonaktif'}**.`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === 'test') {
      const targetUser = interaction.options.getUser('anggota') ?? interaction.user;
      const targetChannelId = gData.welcomeChannelId || store.settings.welcomeChannelId || interaction.channelId;
      const targetCh =
        guild.channels.cache.get(targetChannelId) ??
        (await guild.channels.fetch(targetChannelId).catch(() => null)) ??
        interaction.channel;
      if (!targetCh || !targetCh.isTextBased() || !('send' in targetCh)) {
        await interaction.reply({ content: 'Channel Welcome tidak ditemukan.', flags: MessageFlags.Ephemeral });
        return;
      }
      if (typeof (interaction as unknown as { deferReply?: unknown }).deferReply === 'function') {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      }
      const fetchedMember =
        (await guild.members.fetch(targetUser.id).catch(() => null)) ??
        ({
          id: targetUser.id,
          displayName: targetUser.username,
          user: targetUser,
          guild,
        } as unknown as GuildMember);

      const ok = await sendWelcomeForMember(client, fetchedMember, gData, store, targetCh, ctx, {
        dedupeChannel: false,
      });
      const replyText = ok
        ? `Pratinjau Welcome untuk <@${targetUser.id}> berhasil dikirim ke <#${targetCh.id}>.`
        : 'Gagal mengirim pratinjau Welcome. Periksa izin bot atau URL background.';
      if (interaction.deferred) {
        await interaction.editReply({ content: replyText });
      } else {
        await interaction.reply({ content: replyText, flags: MessageFlags.Ephemeral });
      }
      return;
    }
  }

  if (interaction.commandName === 'invites') {
    const targetUser = interaction.options.getUser('anggota');
    if (targetUser) {
      const total = gData.inviteCounts[targetUser.id] ?? 0;
      await interaction.reply({
        content: `✿ **Total Invite <@${targetUser.id}>:** **${total}** undangan tercatat.`,
        allowedMentions: { parse: [] },
      });
      return;
    }

    const ranking = Object.entries(gData.inviteCounts)
      .filter(([, count]) => count > 0)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10);

    const desc =
      ranking.length > 0
        ? ranking.map(([uid, count], idx) => `**${idx + 1}.** <@${uid}> — **${count}** invite`).join('\n')
        : 'Belum ada data invite yang tercatat di server ini.';

    const embed = new EmbedBuilder()
      .setColor(0xc9a45c)
      .setTitle(`୨୧ · Leaderboard Invite — ${guild.name}`)
      .setDescription(desc)
      .setTimestamp();

    await interaction.reply({
      embeds: [embed],
      allowedMentions: { parse: [] },
    });
    return;
  }

  if (interaction.commandName === 'inviter-test') {
    if (!isBotAdmin(member, gData)) {
      await interaction.reply({ content: 'Hanya Admin bot yang dapat menjalankan perintah ini.', flags: MessageFlags.Ephemeral });
      return;
    }
    const targetUser = interaction.options.getUser('anggota') ?? interaction.user;
    const inviterUser = interaction.options.getUser('pengundang') ?? interaction.user;
    const targetChannelId = gData.inviterChannelId || interaction.channelId;
    const targetCh =
      guild.channels.cache.get(targetChannelId) ??
      (await guild.channels.fetch(targetChannelId).catch(() => null)) ??
      interaction.channel;

    if (!targetCh || !targetCh.isTextBased() || !('send' in targetCh)) {
      await interaction.reply({ content: 'Channel Inviter Log tidak ditemukan.', flags: MessageFlags.Ephemeral });
      return;
    }

    if (typeof (interaction as unknown as { deferReply?: unknown }).deferReply === 'function') {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    }

    const previewTotal = gData.inviteCounts[inviterUser.id] ?? 1;
    await sendInviterLogForMember(
      client,
      { id: targetUser.id, user: { tag: targetUser.tag }, guild },
      gData,
      inviterUser.id,
      previewTotal,
      targetCh,
      ctx
    );

    const confirmText = `Contoh Inviter Log berhasil dikirim ke <#${targetCh.id}>.`;
    if (interaction.deferred) {
      await interaction.editReply({ content: confirmText });
    } else {
      await interaction.reply({ content: confirmText, flags: MessageFlags.Ephemeral });
    }
    return;
  }

  if (interaction.commandName === 'announcement') {
    if (!isBotAdmin(member, gData)) {
      await interaction.reply({ content: 'Hanya Admin bot yang dapat mengirim announcement.', flags: MessageFlags.Ephemeral });
      return;
    }
    const ch = interaction.options.getChannel('channel', true);
    const modal = new ModalBuilder()
      .setCustomId(`vienna_announce_modal:${ch.id}`)
      .setTitle('Form Announcement');
    modal.addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder()
          .setCustomId('title')
          .setLabel('Judul (opsional)')
          .setStyle(TextInputStyle.Short)
          .setRequired(false)
      ),
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder()
          .setCustomId('description')
          .setLabel('Deskripsi (Markdown Discord)')
          .setStyle(TextInputStyle.Paragraph)
          .setRequired(false)
      ),
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder()
          .setCustomId('image_url')
          .setLabel('URL Gambar HTTPS / Pinterest (opsional)')
          .setStyle(TextInputStyle.Short)
          .setRequired(false)
      ),
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder()
          .setCustomId('accent_color')
          .setLabel('Warna HEX (contoh: #C9A45C)')
          .setStyle(TextInputStyle.Short)
          .setValue('#C9A45C')
          .setRequired(false)
      ),
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder()
          .setCustomId('footer')
          .setLabel('Footer kustom (opsional)')
          .setStyle(TextInputStyle.Short)
          .setRequired(false)
      )
    );
    await interaction.showModal(modal);
    return;
  }

  if (interaction.commandName === 'edit-pesan') {
    if (!member?.permissions.has(PermissionFlagsBits.ManageGuild)) {
      await interaction.reply({ content: 'Perintah ini khusus member dengan izin Manage Server.', flags: MessageFlags.Ephemeral });
      return;
    }
    const select = new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
      new StringSelectMenuBuilder()
        .setCustomId('vienna_edit_pesan_select')
        .setPlaceholder('Pilih template pesan yang ingin diubah')
        .addOptions([
          {
            label: 'Payment Log',
            description: 'Edit judul, isi, dan footer log pembelian sukses',
            value: 'payment_log',
          },
        ])
    );
    await interaction.reply({
      content: 'Pilih fitur pesan yang ingin diedit:',
      components: [select],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (interaction.commandName === 'pricelist') {
    if (!member?.permissions.has(PermissionFlagsBits.ManageGuild)) {
      await interaction.reply({ content: 'Perintah ini khusus member dengan izin Manage Server.', flags: MessageFlags.Ephemeral });
      return;
    }
    const modal = new ModalBuilder()
      .setCustomId(`vienna_pricelist_modal:${interaction.channelId}`)
      .setTitle('Buat Kartu Pricelist');
    modal.addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder()
          .setCustomId('image_url')
          .setLabel('URL Gambar HTTPS / Pinterest (opsional)')
          .setStyle(TextInputStyle.Short)
          .setRequired(false)
      ),
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder()
          .setCustomId('description')
          .setLabel('Deskripsi Pricelist (Markdown Discord)')
          .setStyle(TextInputStyle.Paragraph)
          .setRequired(true)
      )
    );
    await interaction.showModal(modal);
    return;
  }

  if (interaction.commandName === 'qrist') {
    const activeTicketForQrist = gData.activeTickets.find((t) => t.channelId === interaction.channelId);
    const invForQrist = gData.invoices.find((i) => i.channelId === interaction.channelId && i.status === 'unpaid');
    const qristSellerRef = getEffectiveSellerRef(gData, activeTicketForQrist, invForQrist);
    if (!isTicketSellerOrAdmin(member, qristSellerRef, gData)) {
      await interaction.reply({ content: 'Hanya Penanggung Jawab produk atau Admin bot yang dapat membuat invoice QRIS.', flags: MessageFlags.Ephemeral });
      return;
    }
    const modal = new ModalBuilder()
      .setCustomId(`vienna_qris_modal:${interaction.channelId}`)
      .setTitle('Buat Invoice QRIS');
    modal.addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder()
          .setCustomId('product')
          .setLabel('Nama Produk')
          .setStyle(TextInputStyle.Short)
          .setRequired(true)
      ),
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder()
          .setCustomId('price')
          .setLabel('Nominal Harga (angka Rupiah, contoh: 50000)')
          .setStyle(TextInputStyle.Short)
          .setRequired(true)
      )
    );
    await interaction.showModal(modal);
    return;
  }

  if (interaction.commandName === 'acc' && interaction.options.getSubcommand() === 'payment') {
    const activeTicketForAcc = gData.activeTickets.find((t) => t.channelId === interaction.channelId);
    const pendingInChannel = gData.invoices.filter(
      (i) => i.channelId === interaction.channelId && i.status === 'pending'
    );
    const sellerTicketRef = getEffectiveSellerRef(gData, activeTicketForAcc, pendingInChannel[0]);
    if (!isTicketSellerOrAdmin(member, sellerTicketRef, gData)) {
      await interaction.reply({ content: 'Hanya Penanggung Jawab produk atau Admin bot yang dapat menyetujui pembayaran.', flags: MessageFlags.Ephemeral });
      return;
    }
    if (pendingInChannel.length !== 1) {
      await interaction.reply({
        content:
          pendingInChannel.length === 0
            ? 'Tidak ada transaksi QRIS berstatus pending di channel ini.'
            : `Ada ${pendingInChannel.length} transaksi pending di channel ini. Harus ada tepat 1 transaksi pending untuk disetujui.`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const inv = pendingInChannel[0];
    const result = await approveInvoicePayment({
      client,
      guild,
      store,
      gData,
      channel: interaction.channel as unknown as {
        id: string;
        isTextBased: () => boolean;
        messages?: { fetch: (id: string) => Promise<{ edit: (payload: Record<string, unknown>) => Promise<unknown> }> };
      } | null,
      inv,
      approverId: interaction.user.id,
      approverTag: interaction.user.tag,
      isSellerOnly: !isBotAdmin(member, gData),
      ctx,
    });
    await interaction.reply({
      content: result.content,
      components: [result.closeRow],
      allowedMentions: { parse: [] },
    });
    await sendVouchPromptIfNeeded(interaction.channel, gData, inv, { botUserId: client.user?.id });
    return;
  }

  if (interaction.commandName === 'paymentlog') {
    if (!isBotAdmin(member, gData)) {
      await interaction.reply({ content: 'Hanya Admin bot yang dapat mengirim Purchase Log.', flags: MessageFlags.Ephemeral });
      return;
    }
    const buyer = interaction.options.getUser('pembeli', true);
    const item = interaction.options.getString('item', true).trim();
    const total = interaction.options.getInteger('total', true);
    const customCode = (interaction.options.getString('kode') ?? '').trim().toUpperCase();
    const selectedChannel = interaction.options.getChannel('channel');

    const logChannelId =
      selectedChannel?.id ||
      gData.ticket.purchaseLogChannelId ||
      (process.env.PURCHASE_LOG_CHANNEL_ID ?? '').trim();
    if (!logChannelId) {
      await interaction.reply({
        content: 'Channel Purchase Log belum diatur. Pilih opsi `channel` atau jalankan `/set ticket`.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const activeTicket = gData.activeTickets.find((t) => t.channelId === interaction.channelId);
    const ticketCode =
      customCode ||
      activeTicket?.code.toUpperCase() ||
      generateTicketCode(gData.usedTicketCodes).toUpperCase();
    if (!gData.usedTicketCodes.includes(ticketCode)) {
      gData.usedTicketCodes.push(ticketCode);
      saveStore(store);
    }

    if (typeof (interaction as unknown as { deferReply?: unknown }).deferReply === 'function') {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    }

    const sent = await sendPurchaseLogMessage({
      client,
      guild,
      store,
      gData,
      channelId: logChannelId,
      ticketCode,
      buyerId: buyer.id,
      product: item,
      amount: total,
      timestamp: Date.now(),
    });

    if (!sent) {
      const msg = 'Gagal mengirim Purchase Log: channel tujuan tidak ditemukan atau bukan channel teks.';
      if (interaction.deferred) {
        await interaction.editReply({ content: msg });
      } else {
        await interaction.reply({ content: msg, flags: MessageFlags.Ephemeral });
      }
      return;
    }

    ctx.pushLog('payment', `Purchase Log #${ticketCode} dikirim`, `${item} · ${formatRupiah(total)}`);
    const confirmText = `Kartu Purchase Log **#${ticketCode}** berhasil dikirim ke <#${sent.channelId}>.`;
    if (interaction.deferred) {
      await interaction.editReply({ content: confirmText });
    } else {
      await interaction.reply({ content: confirmText, flags: MessageFlags.Ephemeral });
    }
    return;
  }

  if (interaction.commandName === 'hapus' && interaction.options.getSubcommand() === 'chat') {
    if (!isBotAdmin(member, gData)) {
      await interaction.reply({ content: 'Hanya Admin bot yang dapat menjalankan perintah ini.', flags: MessageFlags.Ephemeral });
      return;
    }
    const jumlah = interaction.options.getInteger('jumlah') ?? undefined;
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    if (!interaction.channel) {
      await interaction.editReply('Channel tidak ditemukan.');
      return;
    }
    const { deleted, failed } = await purgeChannelMessages(interaction.channel, jumlah);
    ctx.pushLog('mod', `/hapus chat oleh ${interaction.user.tag}`, `${deleted} dihapus, ${failed} gagal`);
    await interaction.editReply(
      failed > 0
        ? `Selesai: ${deleted} pesan dihapus, ${failed} gagal dihapus. Jalankan ulang untuk mencoba lagi.`
        : `Selesai: ${deleted} pesan berhasil dihapus.`
    );
    return;
  }

  // Moderation configuration & actions (strict Admin runtime guard)
  if (['set-modrole', 'set-modlog', 'mod-config', 'set-punishment', 'server-scan'].includes(interaction.commandName)) {
    if (!isBotAdmin(member, gData)) {
      await interaction.reply({ content: 'Hanya Admin bot yang dapat menjalankan perintah konfigurasi ini.', flags: MessageFlags.Ephemeral });
      return;
    }
  }

  if (interaction.commandName === 'set-modrole') {
    const role = interaction.options.getRole('role', true);
    gData.modRoleId = role.id;
    saveStore(store);
    await interaction.reply({ content: `Role moderator diatur ke <@&${role.id}>.`, flags: MessageFlags.Ephemeral });
    return;
  }

  if (interaction.commandName === 'set-modlog') {
    const ch = interaction.options.getChannel('channel', true);
    gData.modLogChannelId = ch.id;
    saveStore(store);
    await interaction.reply({ content: `Channel modlog diatur ke <#${ch.id}>.`, flags: MessageFlags.Ephemeral });
    return;
  }

  if (interaction.commandName === 'mod-config') {
    const filter = interaction.options.getString('filter', true) as AutoModRuleKey;
    const active = interaction.options.getBoolean('aktif', true);
    gData.autoMod[filter] = active;
    saveStore(store);
    await interaction.reply({
      content: `Filter AutoMod **${filter}** sekarang **${active ? 'Aktif' : 'Nonaktif'}**.`,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (interaction.commandName === 'set-punishment') {
    const filter = interaction.options.getString('filter', true) as AutoModRuleKey;
    const hukuman = interaction.options.getString('hukuman', true) as PunishmentType;
    gData.autoMod.punishments[filter] = hukuman;
    saveStore(store);
    await interaction.reply({
      content: `Hukuman AutoMod untuk **${filter}** diatur ke **${hukuman}**.`,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (interaction.commandName === 'server-scan') {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const snapshot = await scanGuildStructure(guild, 'manual');
    store.structureSnapshots = store.structureSnapshots ?? {};
    store.structureSnapshots[guild.id] = snapshot;
    saveStore(store);
    const summary = formatStructureSummary(snapshot);
    ctx.pushLog(
      'system',
      `Struktur server dipindai: ${guild.name}`,
      `${snapshot.channels.length} channel · ${snapshot.roles.length} role`
    );
    await interaction.editReply({
      content: `${summary.previewText}\n\n✅ Tersimpan di \`structureSnapshots.${guild.id}\` dan siap dilihat/diunduh di Dashboard.`,
    });
    return;
  }

  const modCommands = ['warn', 'warnings', 'clear-warnings', 'timeout', 'untimeout', 'kick', 'ban', 'unban', 'modlogs', 'case'];
  if (modCommands.includes(interaction.commandName)) {
    if (!isBotModerator(member, gData) && !member?.permissions.has(PermissionFlagsBits.ModerateMembers)) {
      await interaction.reply({ content: 'Anda tidak memiliki izin moderator.', flags: MessageFlags.Ephemeral });
      return;
    }

    if (interaction.commandName === 'warn') {
      const target = interaction.options.getUser('anggota', true);
      const rawReason = interaction.options.getString('alasan', true);
      const res = resolveCustomEmojiShortcodes(rawReason, client, guild);
      if (res.unresolved.length > 0) {
        await interaction.reply({
          content: `Shortcode emoji tidak dikenali: ${res.unresolved.join(', ')}`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const list = gData.warnings[target.id] ?? [];
      list.push({
        id: crypto.randomUUID().slice(0, 8),
        moderatorId: interaction.user.id,
        reason: res.text,
        timestamp: Date.now(),
      });
      gData.warnings[target.id] = list;
      const modCase = await recordModCase(guild, gData, store, {
        action: 'warn',
        targetId: target.id,
        targetTag: target.tag,
        moderatorId: interaction.user.id,
        moderatorTag: interaction.user.tag,
        reason: res.text,
      });
      await interaction.reply(`Case #${modCase.caseNumber}: <@${target.id}> diberi peringatan. (${res.text})`);
      return;
    }

    if (interaction.commandName === 'warnings') {
      const target = interaction.options.getUser('anggota', true);
      const list = gData.warnings[target.id] ?? [];
      if (list.length === 0) {
        await interaction.reply({ content: `${target.tag} tidak memiliki peringatan aktif.`, flags: MessageFlags.Ephemeral });
        return;
      }
      const desc = list.map((w, idx) => `${idx + 1}. ${w.reason} (${formatWibDate(w.timestamp)})`).join('\n');
      const embed = new EmbedBuilder().setColor(0xf59e0b).setTitle(`Warnings • ${target.tag}`).setDescription(desc.slice(0, 4000));
      await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
      return;
    }

    if (interaction.commandName === 'clear-warnings') {
      const target = interaction.options.getUser('anggota', true);
      delete gData.warnings[target.id];
      saveStore(store);
      await interaction.reply({ content: `Semua warning aktif milik ${target.tag} dibersihkan (riwayat case tetap tersimpan).`, flags: MessageFlags.Ephemeral });
      return;
    }

    if (interaction.commandName === 'timeout') {
      const target = interaction.options.getUser('anggota', true);
      const minutes = interaction.options.getInteger('menit', true);
      const reason = interaction.options.getString('alasan') ?? 'Tanpa alasan';
      const targetMember = await guild.members.fetch(target.id);
      const actorMember = member ?? (await guild.members.fetch(interaction.user.id).catch(() => null));
      if (
        actorMember &&
        guild.ownerId !== interaction.user.id &&
        targetMember.roles?.highest?.comparePositionTo &&
        actorMember.roles?.highest &&
        targetMember.roles.highest.comparePositionTo(actorMember.roles.highest) >= 0
      ) {
        await interaction.reply({
          content: 'Role target harus lebih rendah dari role Anda untuk menjalankan timeout.',
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      if ('moderatable' in targetMember && targetMember.moderatable === false) {
        await interaction.reply({
          content: 'Bot tidak dapat men-timeout member ini karena hierarki role.',
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await targetMember.timeout(minutes * 60_000, reason);
      const modCase = await recordModCase(guild, gData, store, {
        action: 'timeout',
        targetId: target.id,
        targetTag: target.tag,
        moderatorId: interaction.user.id,
        moderatorTag: interaction.user.tag,
        reason: `${minutes} menit — ${reason}`,
      });
      await interaction.reply(`Case #${modCase.caseNumber}: <@${target.id}> di-timeout selama ${minutes} menit.`);
      return;
    }

    if (interaction.commandName === 'untimeout') {
      const target = interaction.options.getUser('anggota', true);
      const reason = interaction.options.getString('alasan') ?? 'Timeout dicabut';
      const targetMember = await guild.members.fetch(target.id);
      await targetMember.timeout(null, reason);
      const modCase = await recordModCase(guild, gData, store, {
        action: 'untimeout',
        targetId: target.id,
        targetTag: target.tag,
        moderatorId: interaction.user.id,
        moderatorTag: interaction.user.tag,
        reason,
      });
      await interaction.reply(`Case #${modCase.caseNumber}: Timeout <@${target.id}> dicabut.`);
      return;
    }

    if (interaction.commandName === 'kick') {
      const target = interaction.options.getUser('anggota', true);
      const reason = interaction.options.getString('alasan') ?? 'Tanpa alasan';
      const targetMember = await guild.members.fetch(target.id);
      await targetMember.kick(reason);
      const modCase = await recordModCase(guild, gData, store, {
        action: 'kick',
        targetId: target.id,
        targetTag: target.tag,
        moderatorId: interaction.user.id,
        moderatorTag: interaction.user.tag,
        reason,
      });
      await interaction.reply(`Case #${modCase.caseNumber}: ${target.tag} dikeluarkan dari server.`);
      return;
    }

    if (interaction.commandName === 'ban') {
      const target = interaction.options.getUser('anggota', true);
      const reason = interaction.options.getString('alasan') ?? 'Tanpa alasan';
      await guild.members.ban(target.id, { reason });
      const modCase = await recordModCase(guild, gData, store, {
        action: 'ban',
        targetId: target.id,
        targetTag: target.tag,
        moderatorId: interaction.user.id,
        moderatorTag: interaction.user.tag,
        reason,
      });
      await interaction.reply(`Case #${modCase.caseNumber}: ${target.tag} diblokir dari server.`);
      return;
    }

    if (interaction.commandName === 'unban') {
      const userId = interaction.options.getString('user_id', true).trim();
      const reason = interaction.options.getString('alasan') ?? 'Unban';
      await guild.members.unban(userId, reason);
      const modCase = await recordModCase(guild, gData, store, {
        action: 'unban',
        targetId: userId,
        targetTag: userId,
        moderatorId: interaction.user.id,
        moderatorTag: interaction.user.tag,
        reason,
      });
      await interaction.reply(`Case #${modCase.caseNumber}: Ban untuk ${userId} dicabut.`);
      return;
    }

    if (interaction.commandName === 'modlogs') {
      const target = interaction.options.getUser('anggota');
      const items = target
        ? gData.modCases.filter((c) => c.targetId === target.id).slice(0, 10)
        : gData.modCases.slice(0, 10);
      if (items.length === 0) {
        await interaction.reply({ content: 'Belum ada riwayat kasus moderasi.', flags: MessageFlags.Ephemeral });
        return;
      }
      const desc = items
        .map((c) => `**#${c.caseNumber}** [${c.action.toUpperCase()}] ${c.targetTag} — ${c.reason}`)
        .join('\n');
      const embed = new EmbedBuilder().setColor(0x6366f1).setTitle('Moderation Logs').setDescription(desc);
      await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
      return;
    }

    if (interaction.commandName === 'case') {
      const num = interaction.options.getInteger('nomor', true);
      const found = gData.modCases.find((c) => c.caseNumber === num);
      if (!found) {
        await interaction.reply({ content: `Case #${num} tidak ditemukan.`, flags: MessageFlags.Ephemeral });
        return;
      }
      const embed = new EmbedBuilder()
        .setColor(0x6366f1)
        .setTitle(`Case #${found.caseNumber} • ${found.action.toUpperCase()}`)
        .addFields(
          { name: 'Member', value: `${found.targetTag} (${found.targetId})`, inline: true },
          { name: 'Moderator', value: found.moderatorTag, inline: true },
          { name: 'Alasan', value: found.reason }
        )
        .setTimestamp(found.timestamp);
      await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    }
  }

  // Voice & Music Player slash commands
  if (
    interaction.commandName === 'join' ||
    interaction.commandName === 'leave' ||
    interaction.commandName === 'play' ||
    interaction.commandName === 'pause' ||
    interaction.commandName === 'resume' ||
    interaction.commandName === 'skip' ||
    interaction.commandName === 'stop' ||
    interaction.commandName === 'queue' ||
    interaction.commandName === 'nowplaying' ||
    interaction.commandName === 'volume' ||
    interaction.commandName === 'loop' ||
    interaction.commandName === 'shuffle' ||
    interaction.commandName === 'autoplay' ||
    interaction.commandName === '247'
  ) {
    const resolveMemberVoiceChannel = async () => {
      const m = member && 'voice' in member
        ? member
        : await guild.members.fetch(interaction.user.id).catch(() => null);
      const vc = m?.voice?.channel ?? null;
      return vc && isVoiceChannelValid(vc) ? vc : null;
    };
    const onMode247Change = (enabled: boolean, voiceChannelId: string, textChannelId: string | null) => {
      const target = ensureGuildData(store, guild.id);
      target.music247 = { enabled, voiceChannelId, textChannelId };
      saveStore(store);
    };

    if (interaction.commandName === 'join') {
      const chosen = interaction.options.getChannel('channel');
      const targetVc =
        chosen && isVoiceChannelValid(chosen)
          ? chosen
          : await resolveMemberVoiceChannel();
      if (!targetVc) {
        await interaction.reply({
          content: 'Masuk ke voice channel dulu atau pilih parameter `channel` pada `/join`.',
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.deferReply();
      try {
        await joinGuildVoiceChannel(guild, targetVc, {
          textChannelId: interaction.channelId,
          textChannel: interaction.channel,
          invitedByUserId: interaction.user.id,
          mode247: false,
          autoStart247: false,
          skipAutoStartTimer: true,
          onLog: (s, d) => ctx.pushLog('music', s, d),
          onMode247Change,
        });
        await interaction.editReply(
          `🎧 Berhasil masuk ke voice channel <#${targetVc.id}>! Silakan putar lagu dengan \`g!play <judul/link>\` atau \`/play\`.`
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Gagal masuk ke voice channel.';
        await interaction.editReply(`❌ ${msg}`);
      }
      return;
    }

    if (interaction.commandName === 'leave') {
      const left = leaveGuildVoice(guild.id, { manual: true });
      const target = ensureGuildData(store, guild.id);
      if (target.music247) {
        target.music247.enabled = false;
        saveStore(store);
      }
      if (left) ctx.pushLog('music', `/leave oleh ${interaction.user.tag}`, guild.name);
      await interaction.reply(
        left
          ? '👋 Musik dihentikan dan bot keluar dari voice channel.'
          : 'Bot sedang tidak berada di voice channel.'
      );
      return;
    }

    if (interaction.commandName === 'play') {
      const query = interaction.options.getString('lagu', true).trim();
      const targetVc = await resolveMemberVoiceChannel();
      if (!targetVc) {
        await interaction.reply({
          content: 'Masuk ke voice channel dulu ya sebelum menggunakan `/play`.',
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.deferReply();
      try {
        if (query.toLowerCase() === 'test') {
          const snap = await playVoiceTestTone(guild, targetVc, (s, d) => ctx.pushLog('music', s, d));
          await interaction.editReply({
            content: `🔔 Nada tes audio diputar di <#${targetVc.id}> (2.5 detik).`,
            embeds: [buildNowPlayingEmbed(snap)],
            components: buildMusicControlRows(snap),
          });
          return;
        }
        const tracks = await resolveMusicTracks(query, `<@${interaction.user.id}>`);
        const { session, added, startedNow, playError } = await enqueueAndPlayTracks(guild, targetVc, tracks, {
          textChannel: interaction.channel,
          invitedByUserId: interaction.user.id,
          mode247: false,
          suppressStartNotice: interaction.channelId === targetVc.id,
          onLog: (s, d) => ctx.pushLog('music', s, d),
          onMode247Change,
        });
        if (playError) {
          await interaction.editReply(`❌ Gagal memutar lagu: ${playError}`);
          return;
        }
        const snap = getMusicSnapshot(guild.id);
        await interaction.editReply({
          content:
            added > 1
              ? `✅ Menambahkan **${added} lagu** dari playlist ke antrean di <#${session.voiceChannelId}>.`
              : startedNow
                ? `🎶 Mulai memutar **${tracks[0].title}**`
                : `➕ Ditambahkan ke antrean: **${tracks[0].title}**`,
          embeds: [buildNowPlayingEmbed(snap)],
          components: buildMusicControlRows(snap),
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Gagal memutar lagu.';
        await interaction.editReply(`❌ ${msg}`);
      }
      return;
    }

    if (interaction.commandName === 'queue') {
      await interaction.reply({ embeds: [buildQueueEmbed(getMusicSnapshot(guild.id))] });
      return;
    }

    if (interaction.commandName === 'nowplaying') {
      const snap = getMusicSnapshot(guild.id);
      await interaction.reply({
        embeds: [buildNowPlayingEmbed(snap)],
        components: snap.connected ? buildMusicControlRows(snap) : [],
      });
      return;
    }

    if (interaction.commandName === 'volume') {
      const persen = interaction.options.getInteger('persen', true);
      const r = controlMusic(guild.id, 'volume', persen);
      await interaction.reply({ content: r.message, flags: r.ok ? undefined : MessageFlags.Ephemeral });
      return;
    }

    if (interaction.commandName === 'loop') {
      const mode = interaction.options.getString('mode', true);
      const r = controlMusic(guild.id, 'loop', mode);
      await interaction.reply({ content: r.message, flags: r.ok ? undefined : MessageFlags.Ephemeral });
      return;
    }

    if (interaction.commandName === 'autoplay') {
      const mode = interaction.options.getString('mode') ?? undefined;
      const r = controlMusic(guild.id, 'autoplay', mode);
      await interaction.reply({ content: r.message, flags: r.ok ? undefined : MessageFlags.Ephemeral });
      return;
    }

    if (interaction.commandName === '247') {
      if (!isBotAdmin(member, gData)) {
        await interaction.reply({
          content: 'Hanya Admin bot yang dapat mengubah mode musik 24/7.',
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const mode = interaction.options.getString('mode') ?? undefined;
      const snap = getMusicSnapshot(guild.id);
      if (!snap.connected && mode !== 'off') {
        const targetVc = await resolveMemberVoiceChannel();
        if (!targetVc) {
          await interaction.reply({
            content: 'Masuk ke voice channel dulu ya sebelum mengaktifkan `/247`.',
            flags: MessageFlags.Ephemeral,
          });
          return;
        }
        await interaction.deferReply();
        try {
          await joinGuildVoiceChannel(guild, targetVc, {
            textChannelId: interaction.channelId,
            textChannel: interaction.channel,
            invitedByUserId: interaction.user.id,
            mode247: true,
            autoStart247: true,
            onLog: (s, d) => ctx.pushLog('music', s, d),
            onMode247Change,
          });
          await interaction.editReply(
            `🎧 Mode 24/7: **AKTIF** di <#${targetVc.id}>! Bot otomatis memutar musik 24 jam nonstop & tidak ikut keluar walau pengundang keluar.`
          );
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Gagal mengaktifkan Mode 24/7.';
          await interaction.editReply(`❌ ${msg}`);
        }
        return;
      }
      const r = controlMusic(guild.id, 'mode247', mode);
      await interaction.reply({ content: r.message, flags: r.ok ? undefined : MessageFlags.Ephemeral });
      return;
    }

    const actionMap: Record<string, 'pause' | 'resume' | 'skip' | 'stop' | 'shuffle'> = {
      pause: 'pause',
      resume: 'resume',
      skip: 'skip',
      stop: 'stop',
      shuffle: 'shuffle',
    };
    const mapped = actionMap[interaction.commandName];
    if (mapped) {
      const r = controlMusic(guild.id, mapped);
      await interaction.reply({ content: r.message, flags: r.ok ? undefined : MessageFlags.Ephemeral });
      return;
    }
  }

  if (interaction.commandName === 'rekap') {
    if (!isBotAdmin(member, gData)) {
      await interaction.reply({
        content: 'Hanya Admin bot yang dapat melihat rekap omset toko.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    const storeStatus = ensureStoreStatus(gData);
    const summary = computeSalesSummary(gData.invoices);
    const embed = buildSalesSummaryEmbed(summary, guild.name, storeStatus.isOpen);
    await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    return;
  }

  if (interaction.commandName === 'toko') {
    const sub = interaction.options.getSubcommand(true);
    const storeStatus = ensureStoreStatus(gData);
    if (sub === 'status') {
      const statusText = storeStatus.isOpen ? '🟢 **BUKA**' : '🔴 **TUTUP**';
      const detail = !storeStatus.isOpen && storeStatus.closedMessage ? `\n\n${storeStatus.closedMessage}` : '';
      await interaction.reply({
        content: `Status Toko **${guild.name}**: ${statusText}${detail}`,
        allowedMentions: { parse: [] },
      });
      return;
    }

    if (!isBotAdmin(member, gData)) {
      await interaction.reply({
        content: 'Hanya Admin bot yang dapat mengubah status buka/tutup toko.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const nextOpen = sub === 'buka';
    const customMsg = (interaction.options.getString('pesan') ?? '').trim();
    storeStatus.isOpen = nextOpen;
    if (!nextOpen && customMsg) {
      storeStatus.closedMessage = customMsg.slice(0, 600);
    }
    storeStatus.updatedAt = Date.now();
    storeStatus.updatedBy = interaction.user.tag;
    saveStore(store);

    if (storeStatus.statusChannelId) {
      const targetName = nextOpen
        ? (storeStatus.openChannelName || '🟢・toko-buka')
        : (storeStatus.closedChannelName || '🔴・toko-tutup');
      try {
        const statusCh = await guild.channels.fetch(storeStatus.statusChannelId);
        if (statusCh && 'setName' in statusCh && typeof statusCh.setName === 'function') {
          await statusCh.setName(targetName, `Status toko diubah oleh ${interaction.user.tag}`);
        }
      } catch {
        // Ignore rename failure (rate limit / permissions)
      }
    }

    if (storeStatus.announceChannelId) {
      try {
        const annCh = await guild.channels.fetch(storeStatus.announceChannelId);
        if (annCh && annCh.isTextBased() && 'send' in annCh) {
          const annEmbed = new EmbedBuilder()
            .setColor(nextOpen ? 0x16a34a : 0xef4444)
            .setTitle(nextOpen ? '🟢 TOKO RESMI BUKA' : '🔴 TOKO SEMENTARA TUTUP')
            .setDescription(
              nextOpen
                ? 'Halo semuanya! Toko sudah **BUKA** dan siap menerima pesanan. Silakan buat tiket pembelian ya!'
                : storeStatus.closedMessage || 'Toko sedang tutup sementara. Pesanan yang masuk akan diproses saat buka kembali.'
            )
            .setFooter({ text: `${guild.name} • Diperbarui oleh ${interaction.user.username}` })
            .setTimestamp();
          await annCh.send({ embeds: [annEmbed], allowedMentions: { parse: [] } });
        }
      } catch {
        // Ignore announcement post error
      }
    }

    ctx.pushLog(
      'system',
      `Status toko diubah menjadi ${nextOpen ? 'BUKA' : 'TUTUP'}`,
      `${guild.name} · oleh ${interaction.user.tag}`
    );
    await interaction.reply({
      content: nextOpen
        ? '🟢 Status toko berhasil diubah menjadi **BUKA**.'
        : `🔴 Status toko berhasil diubah menjadi **TUTUP**.\nPesan tutup: ${storeStatus.closedMessage}`,
      allowedMentions: { parse: [] },
    });
    return;
  }

  if (interaction.commandName === 'promo') {
    const sub = interaction.options.getSubcommand(true);
    if (!gData.promoCodes) gData.promoCodes = [];
    const now = Date.now();

    if (sub === 'list') {
      const activePromos = gData.promoCodes.filter(
        (p) =>
          p.active &&
          (p.expiresAt === null || p.expiresAt > now) &&
          (p.maxUses === 0 || p.usedCount < p.maxUses)
      );
      if (activePromos.length === 0) {
        await interaction.reply({
          content: 'Saat ini belum ada kode promo aktif.',
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const lines = activePromos.slice(0, 15).map((p) => {
        const disc =
          p.discountType === 'percent' ? `${p.discountValue}%` : formatRupiah(p.discountValue);
        const min = p.minOrder > 0 ? ` · min ${formatRupiah(p.minOrder)}` : '';
        const quota = p.maxUses > 0 ? ` · sisa ${Math.max(0, p.maxUses - p.usedCount)}` : '';
        const exp = p.expiresAt ? ` · s/d <t:${Math.floor(p.expiresAt / 1000)}:R>` : '';
        return `• **\`${p.code}\`** — Diskon **${disc}**${min}${quota}${exp}`;
      });
      const embed = new EmbedBuilder()
        .setColor(0xec4899)
        .setTitle(`🎁 Kode Promo Aktif • ${guild.name}`)
        .setDescription(lines.join('\n'))
        .setFooter({ text: 'Gunakan /promo pakai <kode> di dalam tiket pembelian.' });
      await interaction.reply({
        embeds: [embed],
        flags: MessageFlags.Ephemeral,
        allowedMentions: { parse: [] },
      });
      return;
    }

    if (sub === 'pakai') {
      const rawCode = interaction.options.getString('kode', true);
      const inv = [...gData.invoices]
        .sort((a, b) => b.createdAt - a.createdAt)
        .find(
          (i) =>
            i.channelId === interaction.channelId &&
            (i.status === 'unpaid' || i.status === 'pending')
        );
      if (!inv) {
        await interaction.reply({
          content: 'Tidak ditemukan invoice aktif (`unpaid`/`pending`) di channel ini. Jalankan perintah ini di dalam tiket pembelian setelah invoice dibuat.',
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const ticket = gData.activeTickets.find((t) => t.channelId === interaction.channelId);
      const isAuthorized =
        isBotModerator(member, gData) ||
        inv.buyerId === interaction.user.id ||
        inv.submittedById === interaction.user.id ||
        inv.sellerUserId === interaction.user.id ||
        ticket?.userId === interaction.user.id;
      if (!isAuthorized) {
        await interaction.reply({
          content: 'Hanya pembeli, penanggung jawab, atau Admin/Moderator yang dapat menerapkan promo pada invoice ini.',
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const promoSec = checkUserSecurityGate({
        gData,
        userId: interaction.user.id,
        action: 'promo',
        isAdmin: isBotModerator(member, gData),
        now,
      });
      if (!promoSec.ok) {
        await interaction.reply({
          content: `⛔ ${promoSec.reason}`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const applied = applyPromoCodeToInvoice(gData, rawCode, inv, now);
      if (!applied.ok) {
        await interaction.reply({
          content: `❌ ${applied.reason}`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      saveStore(store);
      ctx.pushLog(
        'payment',
        `Kode promo ${applied.promo.code} dipakai (#${inv.ticketCode})`,
        `${interaction.user.tag} · ${formatRupiah(applied.originalAmount)} → ${formatRupiah(applied.finalAmount)}`
      );
      // Live-edit posted promo announcement card(s) so used/remaining quota updates automatically.
      void syncPromoAnnouncementMessages({
        guild,
        gData,
        promo: applied.promo,
        botUserId: client.user?.id,
      })
        .then((res) => {
          if (res.discovered) saveStore(store);
        })
        .catch(() => undefined);

      const sisaKuota =
        applied.promo.maxUses > 0
          ? `${applied.promo.usedCount}/${applied.promo.maxUses} terpakai (sisa **${Math.max(0, applied.promo.maxUses - applied.promo.usedCount)}**)`
          : `${applied.promo.usedCount} terpakai (tanpa batas)`;
      await interaction.reply({
        content: [
          `🎉 Kode promo **\`${applied.promo.code}\`** berhasil diterapkan pada invoice **#${inv.ticketCode}**!`,
          `• Harga Awal: ~~${formatRupiah(applied.originalAmount)}~~`,
          `• Potongan: **-${formatRupiah(applied.discountAmount)}**`,
          `• Total Bayar Baru: **${formatRupiah(applied.finalAmount)}**`,
          `• Kuota Voucher: ${sisaKuota}`,
          '',
          '_Silakan transfer sesuai **Total Bayar Baru** di atas._',
        ].join('\n'),
        allowedMentions: { parse: [] },
      });
      return;
    }

    if (!isBotAdmin(member, gData)) {
      await interaction.reply({
        content: 'Hanya Admin bot yang dapat membuat atau menghapus kode promo.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === 'buat') {
      if (gData.promoCodes.length >= MAX_PROMO_CODES_PER_GUILD) {
        await interaction.reply({
          content: `Batas maksimal ${MAX_PROMO_CODES_PER_GUILD} kode promo per server sudah tercapai. Hapus kode lama terlebih dahulu.`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const code = normalizePromoCode(interaction.options.getString('kode', true));
      if (!isValidPromoCodeFormat(code)) {
        await interaction.reply({
          content: 'Format kode promo tidak valid. Gunakan 3–24 karakter huruf, angka, `_`, atau `-`.',
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      if (gData.promoCodes.some((p) => p.code === code)) {
        await interaction.reply({
          content: `Kode promo **\`${code}\`** sudah ada.`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const tipe = interaction.options.getString('tipe', true) === 'percent' ? 'percent' : 'fixed';
      const rawValue = interaction.options.getInteger('nilai', true);
      if (tipe === 'percent' && (rawValue < 1 || rawValue > 95)) {
        await interaction.reply({
          content: 'Diskon persen harus di antara 1% hingga 95%.',
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const minOrder = Math.max(0, interaction.options.getInteger('min_belanja') ?? 0);
      const maxUses = Math.max(0, interaction.options.getInteger('kuota') ?? 0);
      const daysValid = interaction.options.getInteger('hari_berlaku');
      const promo: PromoCode = {
        code,
        discountType: tipe,
        discountValue: rawValue,
        minOrder,
        maxUses,
        usedCount: 0,
        expiresAt: daysValid && daysValid > 0 ? now + daysValid * 86_400_000 : null,
        active: true,
        createdAt: now,
        createdBy: interaction.user.tag,
      };
      gData.promoCodes.unshift(promo);
      saveStore(store);
      ctx.pushLog('system', `Kode promo baru dibuat: ${promo.code}`, `${guild.name} · oleh ${interaction.user.tag}`);
      const sentPromo = await interaction.reply({
        content: `✅ Kode promo **\`${promo.code}\`** berhasil dibuat!`,
        embeds: [buildPromoCardEmbed(promo, guild.name)],
        allowedMentions: { parse: [] },
        fetchReply: true,
      });
      if (sentPromo?.id && interaction.channelId) {
        recordPromoAnnouncement(promo, interaction.channelId, sentPromo.id);
        saveStore(store);
      }
      return;
    }

    if (sub === 'hapus') {
      const code = normalizePromoCode(interaction.options.getString('kode', true));
      const before = gData.promoCodes.length;
      gData.promoCodes = gData.promoCodes.filter((p) => p.code !== code);
      if (gData.promoCodes.length === before) {
        await interaction.reply({
          content: `Kode promo **\`${code}\`** tidak ditemukan.`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      saveStore(store);
      ctx.pushLog('system', `Kode promo dihapus: ${code}`, `${guild.name} · oleh ${interaction.user.tag}`);
      await interaction.reply({
        content: `🗑️ Kode promo **\`${code}\`** telah dihapus.`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
  }

  if (interaction.commandName === 'poin') {
    const sub = interaction.options.getSubcommand(true);
    const promoCfg = ensurePromoConfig(gData);
    if (sub === 'top') {
      const embed = buildLoyaltyTopEmbed(gData.customerProfiles, promoCfg, guild.name);
      await interaction.reply({ embeds: [embed], allowedMentions: { parse: [] } });
      return;
    }
    const target = interaction.options.getUser('user') ?? interaction.user;
    const profile = gData.customerProfiles?.[target.id];
    const totalSpent = profile?.totalSpent ?? 0;
    const tier = resolveCustomerTier(totalSpent, promoCfg);
    const embed = new EmbedBuilder()
      .setColor(0xf59e0b)
      .setTitle(`${getTierEmoji(tier)} Poin Loyalitas • ${target.username}`)
      .addFields(
        { name: 'Tier', value: `${getTierEmoji(tier)} **${tier}**`, inline: true },
        { name: 'Poin', value: `**${profile?.points ?? 0} poin**`, inline: true },
        { name: 'Transaksi ACC', value: `${profile?.paidCount ?? 0}x`, inline: true },
        { name: 'Total Belanja', value: formatRupiah(totalSpent), inline: true },
        {
          name: 'Status VIP',
          value: profile?.vipGranted ? '✅ Role VIP Aktif' : 'Belum tercapai',
          inline: true,
        }
      )
      .setFooter({ text: `Rp ${promoCfg.pointsPerRupiah.toLocaleString('id-ID')} = 1 poin loyalitas` });
    await interaction.reply({
      embeds: [embed],
      flags: MessageFlags.Ephemeral,
      allowedMentions: { parse: [] },
    });
    return;
  }

  if (interaction.commandName === 'level') {
    const sub = interaction.options.getSubcommand(true);
    const { config, profiles } = ensureLevelingData(gData);

    if (sub === 'info') {
      await interaction.reply({
        embeds: [buildLevelInfoEmbed(gData, guild.name)],
        allowedMentions: { parse: [] },
      });
      return;
    }

    if (sub === 'top') {
      await interaction.reply({
        embeds: [buildLevelLeaderboardEmbed(gData, guild.name)],
        allowedMentions: { parse: [] },
      });
      return;
    }

    if (sub === 'cek') {
      const target = interaction.options.getUser('user') ?? interaction.user;
      const profile = ensureLevelProfile(gData, target.id, target.tag);
      const sorted = Object.values(profiles).sort((a, b) => b.xp - a.xp || b.points - a.points);
      const rankIdx = sorted.findIndex((p) => p.userId === target.id);
      await interaction.reply({
        embeds: [buildLevelProfileEmbed(profile, gData, guild.name, rankIdx >= 0 ? rankIdx + 1 : null)],
        allowedMentions: { parse: [] },
      });
      return;
    }

    if (sub === 'tukar') {
      const profile = ensureLevelProfile(gData, interaction.user.id, interaction.user.tag);
      const activeItems = config.shopRewards.filter((s) => s.enabled);
      if (activeItems.length === 0) {
        await interaction.reply({
          content: 'Katalog hadiah tukar poin belum tersedia saat ini.',
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const embed = new EmbedBuilder()
        .setColor(0x6366f1)
        .setTitle('🎁 Tukar Poin Level → Diskon Robux / Role')
        .setDescription(
          [
            `Saldo kamu saat ini: **${profile.points.toLocaleString('id-ID')} poin** (Level **${profile.level}**)`,
            'Menukar poin **tidak** mengurangi Level/XP kamu!',
            '',
            ...activeItems.map(
              (s) =>
                `• **${s.name}** — \`${s.costPoints.toLocaleString('id-ID')} poin\`\n└ ${s.description}`
            ),
          ].join('\n')
        );
      const selectRow = new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId('level_redeem_select')
          .setPlaceholder('Pilih hadiah yang ingin ditukar...')
          .addOptions(
            activeItems.slice(0, 25).map((item) => ({
              label: `${item.name} (${item.costPoints} poin)`.slice(0, 100),
              description: item.description.slice(0, 100),
              value: item.id,
              emoji: item.type === 'robux_discount' ? '🎟️' : '🏆',
            }))
          )
      );
      await interaction.reply({
        embeds: [embed],
        components: [selectRow],
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    // Admin subcommands below
    if (!isBotAdmin(member, gData)) {
      await interaction.reply({
        content: 'Hanya Admin bot yang dapat menjalankan pengaturan Level ini.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === 'setup-roles') {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const res = await ensureLevelRewardRoles(guild, gData);
      saveStore(store);
      const lines = [
        res.created.length > 0
          ? `✅ **Role Baru Dibuat (${res.created.length}):**\n${res.created.map((r) => `• Lv ${r.level}: <@&${r.roleId}> (${r.roleName})`).join('\n')}`
          : '',
        res.reused.length > 0
          ? `🔗 **Role Sudah Ada & Ditautkan (${res.reused.length}):**\n${res.reused.map((r) => `• Lv ${r.level}: <@&${r.roleId}> (${r.roleName})`).join('\n')}`
          : '',
        res.failed.length > 0
          ? `⚠️ **Gagal Dibuat (${res.failed.length}):**\n${res.failed.map((r) => `• Lv ${r.level} ${r.roleName}: ${r.error}`).join('\n')}`
          : '',
      ].filter(Boolean);
      ctx.pushLog('level', 'Sinkronisasi role reward Level', `${res.created.length} dibuat · ${res.reused.length} ditautkan`);
      await interaction.editReply({
        content: lines.join('\n\n') || 'Tidak ada role yang diproses.',
        allowedMentions: { parse: [] },
      });
      return;
    }

    if (sub === 'panel') {
      const targetCh = interaction.options.getChannel('channel', true);
      const ch = await guild.channels.fetch(targetCh.id).catch(() => null);
      if (!ch || !ch.isTextBased() || !('send' in ch)) {
        await interaction.reply({ content: 'Channel tidak valid untuk mengirim panel.', flags: MessageFlags.Ephemeral });
        return;
      }
      await ch.send({ embeds: [buildLevelInfoEmbed(gData, guild.name)] });
      ctx.pushLog('level', 'Panel info Level dikirim', `#${targetCh.name}`);
      await interaction.reply({
        content: `✅ Panel **Cara Dapat XP & Daftar Role Level** berhasil dikirim ke <#${targetCh.id}>!`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === 'log-channel') {
      const targetCh = interaction.options.getChannel('channel', true);
      config.logChannelId = targetCh.id;
      config.updatedAt = Date.now();
      saveStore(store);
      ctx.pushLog('level', 'Channel Level Log diatur', `<#${targetCh.id}>`);
      await interaction.reply({
        content: `✅ Channel **Level Log** berhasil diatur ke <#${targetCh.id}>.`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === 'add-xp') {
      const target = interaction.options.getUser('user', true);
      const xpDelta = interaction.options.getInteger('xp', true);
      const poinOpt = interaction.options.getInteger('poin');
      const pointsDelta = poinOpt === null ? xpDelta : poinOpt;
      const reason = (interaction.options.getString('alasan') ?? '').trim() || `Diatur oleh ${interaction.user.tag}`;
      const res = adjustMemberXpOrPoints({
        gData,
        userId: target.id,
        userTag: target.tag,
        xpDelta,
        pointsDelta,
        reason,
      });
      saveStore(store);
      let grantedText = '';
      if (res.leveledUp) {
        const targetMember = await guild.members.fetch(target.id).catch(() => null);
        const granted = targetMember
          ? await assignEligibleLevelRoles(targetMember, gData, res.newLevel)
          : [];
        if (granted.length > 0) {
          saveStore(store);
          grantedText = ` · Role baru: ${granted.map((r) => `**${r.roleName}**`).join(', ')}`;
        }
      }
      ctx.pushLog('level', `XP manual: ${target.tag} (${xpDelta >= 0 ? '+' : ''}${xpDelta} XP)`, reason);
      await interaction.reply({
        content: `✅ Berhasil mengubah data <@${target.id}>: XP \`${xpDelta >= 0 ? '+' : ''}${xpDelta}\`, Poin \`${pointsDelta >= 0 ? '+' : ''}${pointsDelta}\` → sekarang **Level ${res.newLevel}** (${res.profile.xp.toLocaleString('id-ID')} XP · ${res.profile.points.toLocaleString('id-ID')} poin)${grantedText}.`,
        flags: MessageFlags.Ephemeral,
        allowedMentions: { parse: [] },
      });
      return;
    }

    if (sub === 'reset') {
      const target = interaction.options.getUser('user');
      const resetAll = interaction.options.getBoolean('semua') ?? false;
      if (resetAll) {
        gData.levelProfiles = {};
        gData.levelLogs = [];
        saveStore(store);
        ctx.pushLog('level', `Reset semua data level server oleh ${interaction.user.tag}`, guild.name);
        await interaction.reply({
          content: '✅ Semua data XP, Level, Poin, dan Level Log di server ini sudah di-reset.',
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      if (!target) {
        await interaction.reply({
          content: 'Pilih `user` untuk reset 1 member, atau set `semua: true` untuk reset seluruh server.',
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      delete gData.levelProfiles?.[target.id];
      saveStore(store);
      ctx.pushLog('level', `Reset level member ${target.tag}`, `Oleh ${interaction.user.tag}`);
      await interaction.reply({
        content: `✅ Data Level & XP milik <@${target.id}> sudah di-reset.`,
        flags: MessageFlags.Ephemeral,
        allowedMentions: { parse: [] },
      });
      return;
    }
  }

  if (interaction.commandName === 'giveaway') {
    const sub = interaction.options.getSubcommand(true);
    const list = ensureGiveaways(gData);

    if (sub === 'list') {
      const shown = list.slice(0, 10);
      if (shown.length === 0) {
        await interaction.reply({
          content: 'Belum ada giveaway di server ini. Admin bisa membuat lewat `/giveaway buat` atau tab **Giveaway** di dashboard.',
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const lines = shown.map((gw) => {
        const statusIcon = gw.status === 'active' ? '🟢' : gw.status === 'ended' ? '🏁' : '✖️';
        const endsUnix = Math.floor(gw.endsAt / 1000);
        return `${statusIcon} **${gw.title}** · ID \`${gw.id}\`\n└ ${gw.entries.length} peserta (${getTotalTickets(gw)} tiket) · ${gw.status === 'active' ? `berakhir <t:${endsUnix}:R>` : `${gw.winners.length} pemenang`}`;
      });
      await interaction.reply({
        embeds: [
          new EmbedBuilder()
            .setColor(0xec4899)
            .setTitle(`🎁 Daftar Giveaway • ${guild.name}`)
            .setDescription(lines.join('\n\n')),
        ],
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (!isBotAdmin(member, gData)) {
      await interaction.reply({
        content: 'Hanya Admin bot yang dapat membuat atau mengelola giveaway.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === 'buat') {
      const hadiah = interaction.options.getString('hadiah', true).trim();
      const durasiMenit = interaction.options.getInteger('durasi_menit', true);
      const pemenang = interaction.options.getInteger('pemenang') ?? 1;
      const targetCh = interaction.options.getChannel('channel');
      const modeHadiah = (interaction.options.getString('mode_hadiah') ?? 'custom') as 'custom' | 'robux_voucher' | 'role';
      const nominalVoucher = interaction.options.getInteger('nominal_voucher') ?? 5000;
      const roleHadiah = interaction.options.getRole('role_hadiah');
      const roleWajib = interaction.options.getRole('role_wajib');
      const minLevel = interaction.options.getInteger('min_level') ?? 0;
      const minInvite = interaction.options.getInteger('min_invite') ?? 0;
      const minOrder = interaction.options.getInteger('min_order') ?? 0;
      const bonusPembeli = interaction.options.getInteger('bonus_pembeli') ?? 2;
      const klaimMenit = interaction.options.getInteger('klaim_menit') ?? 30;
      const banner = (interaction.options.getString('banner') ?? '').trim();

      const chId = targetCh?.id ?? interaction.channelId;
      const ch = await guild.channels.fetch(chId).catch(() => null);
      if (!ch || !ch.isTextBased() || !('send' in ch)) {
        await interaction.reply({ content: 'Channel tidak valid untuk mengirim giveaway.', flags: MessageFlags.Ephemeral });
        return;
      }

      if (modeHadiah === 'role' && !roleHadiah) {
        await interaction.reply({ content: 'Pilih `role_hadiah` jika menggunakan mode Auto Berikan Role.', flags: MessageFlags.Ephemeral });
        return;
      }

      const gw = createGiveawayRecord({
        guildId: guild.id,
        channelId: chId,
        title: hadiah,
        bannerUrl: /^https?:\/\//i.test(banner) ? banner : '',
        durationMinutes: durasiMenit,
        winnerCount: pemenang,
        prizeMode: modeHadiah,
        voucherDiscount: nominalVoucher,
        prizeRoleId: roleHadiah?.id,
        requiredRoleId: roleWajib?.id,
        minLevel,
        minInvites: minInvite,
        minPaidOrders: minOrder,
        buyerBonusTickets: bonusPembeli,
        claimMinutes: klaimMenit,
        hostId: interaction.user.id,
        hostTag: interaction.user.tag,
      });

      const sent = await ch.send({
        embeds: [buildGiveawayEmbed(gw, guild.name)],
        components: [buildGiveawayButtons(gw)],
      });
      gw.messageId = sent && 'id' in sent ? String(sent.id) : null;
      list.unshift(gw);
      if (list.length > MAX_GIVEAWAYS_PER_GUILD) list.length = MAX_GIVEAWAYS_PER_GUILD;
      saveStore(store);
      ctx.pushLog('giveaway', `Giveaway dibuat: ${gw.title} (#${gw.id})`, `${gw.winnerCount} pemenang · ${durasiMenit} mnt`);

      await interaction.reply({
        content: `✅ Giveaway **${gw.title}** (ID \`${gw.id}\`) berhasil dikirim ke <#${chId}>!`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const gwId = (interaction.options.getString('id', true) ?? '').trim();
    const gw = list.find((g) => g.id === gwId);
    if (!gw) {
      await interaction.reply({ content: `Giveaway dengan ID \`${gwId}\` tidak ditemukan.`, flags: MessageFlags.Ephemeral });
      return;
    }

    if (sub === 'batal') {
      if (gw.status !== 'active') {
        await interaction.reply({ content: 'Giveaway ini sudah berakhir atau dibatalkan.', flags: MessageFlags.Ephemeral });
        return;
      }
      gw.status = 'cancelled';
      gw.endedAt = Date.now();
      saveStore(store);
      const ch = await guild.channels.fetch(gw.channelId).catch(() => null);
      if (ch && ch.isTextBased() && 'messages' in ch && gw.messageId) {
        const msg = await ch.messages.fetch(gw.messageId).catch(() => null);
        if (msg && 'edit' in msg) {
          await msg.edit({ embeds: [buildGiveawayEmbed(gw, guild.name)], components: [buildGiveawayButtons(gw)] }).catch(() => undefined);
        }
      }
      ctx.pushLog('giveaway', `Giveaway dibatalkan: #${gw.id}`, gw.title);
      await interaction.reply({ content: `✅ Giveaway **${gw.title}** (\`${gw.id}\`) dibatalkan.`, flags: MessageFlags.Ephemeral });
      return;
    }

    if (sub === 'end' || sub === 'reroll') {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const res = await finalizeGiveaway({
        gw,
        gData,
        guild,
        reroll: sub === 'reroll',
      });
      saveStore(store);
      ctx.pushLog(
        'giveaway',
        `Giveaway ${sub === 'reroll' ? 'reroll' : 'selesai'}: ${gw.title} (#${gw.id})`,
        `${res.winners.length} pemenang · hash ${res.fairSeedHash}`
      );
      await interaction.editReply({
        content:
          res.winners.length > 0
            ? `✅ ${sub === 'reroll' ? 'Reroll' : 'Undian'} selesai! Pemenang: ${res.winners.map((w) => `<@${w.userId}>`).join(', ')} (Fair Hash: \`${res.fairSeedHash}\`).`
            : 'Undian selesai, namun tidak ada peserta tersisa yang memenuhi syarat.',
      });
      return;
    }
  }

  if (interaction.commandName === 'setup-toko') {
    if (!isBotAdmin(member, gData)) {
      await interaction.reply({ content: 'Hanya Admin yang dapat menjalankan /setup-toko.', flags: MessageFlags.Ephemeral });
      return;
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const createRoles = interaction.options.getBoolean('buat_role_notif') ?? true;
    const sendPanel = interaction.options.getBoolean('kirim_panel') ?? true;
    try {
      const result = await autoScaffoldStoreChannels({ guild, gData, createRoles });
      let panelNote = '';
      if (sendPanel && result.bindings.panelChannelId) {
        const panelCh =
          guild.channels.cache.get(result.bindings.panelChannelId) ??
          (await guild.channels.fetch(result.bindings.panelChannelId).catch(() => null));
        if (panelCh && panelCh.isTextBased() && 'send' in panelCh) {
          const payload = await buildTicketPanelPayload(client, guild, gData);
          const sent = await panelCh.send(payload);
          gData.ticket.panelMessageId = sent.id;
          panelNote = `\n• Panel Order dikirim ke <#${panelCh.id}>`;
        }
      }
      saveStore(store);
      ctx.pushLog('system', 'Auto setup channel toko selesai', `${result.created.length} dibuat, ${result.reused.length} dipakai ulang`);
      await interaction.editReply({
        content:
          `✅ Setup channel toko selesai!\n` +
          `• Dibuat: **${result.created.length}** channel/kategori\n` +
          `• Sudah ada (dipakai ulang): **${result.reused.length}**\n` +
          `• Role notif baru: **${result.rolesCreated.length}**${panelNote}`,
      });
    } catch (err) {
      await interaction.editReply({
        content: `❌ Gagal setup channel toko: ${err instanceof Error ? err.message : 'Pastikan bot memiliki izin Manage Channels & Manage Roles.'}`,
      });
    }
    return;
  }

  if (interaction.commandName === 'hitung-robux') {
    const jumlah = interaction.options.getInteger('jumlah', true);
    const mode = (interaction.options.getString('mode') ?? 'net') === 'gross' ? 'gross' : 'net';
    const proCfg = ensureStoreProConfig(gData);
    const result = calculateRobuxTax(jumlah, mode, proCfg.pricePer100Robux);
    await interaction.reply({
      embeds: [buildRobuxTaxEmbed(result, store.settings.storeName)],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (interaction.commandName === 'qris-nominal') {
    const nominal = interaction.options.getInteger('nominal', true);
    const ticketCode = interaction.options.getString('kode_tiket') ?? undefined;
    const proCfg = ensureStoreProConfig(gData);
    const built = buildDynamicQrisPayload(proCfg.qrisStaticPayload, nominal);
    if (!built.ok) {
      await interaction.reply({
        content: `⚠️ ${built.error}\nAtur payload QRIS statis terlebih dahulu di tab **Toolkit Toko** dashboard.`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    await interaction.deferReply();
    const buf = await renderDynamicQrisCardBuffer({
      payload: built.payload,
      amount: built.amount,
      ticketCode,
      storeName: store.settings.storeName,
    });
    const att = createDynamicQrisAttachment(buf, ticketCode);
    await interaction.editReply({
      content: `💳 QRIS Dinamis siap discan untuk nominal **${formatRupiah(built.amount)}**${ticketCode ? ` (Tiket #${ticketCode})` : ''}.`,
      files: [att],
      allowedMentions: { parse: [] },
    });
    return;
  }

  if (interaction.commandName === 'antrean') {
    const storeStatus = ensureStoreStatus(gData);
    const snap = computeOrderQueueSnapshot(gData);
    await interaction.reply({
      embeds: [buildOrderQueueEmbed(guild.name, snap, storeStatus.isOpen)],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (interaction.commandName === 'saldo') {
    const sub = interaction.options.getSubcommand(true);
    const proCfg = ensureStoreProConfig(gData);
    if (sub === 'cek') {
      const target = interaction.options.getUser('member') ?? interaction.user;
      if (target.id !== interaction.user.id && !isBotAdmin(member, gData)) {
        await interaction.reply({ content: 'Hanya Admin yang dapat melihat saldo member lain.', flags: MessageFlags.Ephemeral });
        return;
      }
      const w = ensureMemberWallet(gData, target.id, target.tag);
      const embed = new EmbedBuilder()
        .setColor(0x1da1ff)
        .setTitle(`💰 Saldo Deposit • ${target.username}`)
        .addFields(
          { name: 'Saldo Tersedia', value: `**${formatRupiah(w.balance)}**`, inline: true },
          { name: 'Status Reseller', value: w.isReseller ? `✅ Aktif (-${proCfg.resellerDiscountPercent}%)` : 'Reguler', inline: true },
          { name: 'Total Deposit', value: formatRupiah(w.totalDeposited), inline: true },
          { name: 'Total Belanja', value: formatRupiah(w.totalSpent), inline: true }
        );
      await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
      return;
    }

    if (sub === 'bayar') {
      const jumlah = interaction.options.getInteger('nominal', true);
      const note = interaction.options.getString('catatan') ?? 'Pembayaran saldo';
      const res = adjustMemberBalance({
        gData,
        userId: interaction.user.id,
        tag: interaction.user.tag,
        delta: -jumlah,
        type: 'spend',
        note,
        actor: interaction.user.tag,
      });
      if (!res.ok) {
        await interaction.reply({ content: `⚠️ ${res.reason}`, flags: MessageFlags.Ephemeral });
        return;
      }
      saveStore(store);
      ctx.pushLog('payment', `Pembayaran saldo: ${interaction.user.tag}`, `${formatRupiah(jumlah)} · ${note}`);
      await interaction.reply({
        content: `✅ Berhasil membayar **${formatRupiah(jumlah)}** dengan saldo deposit (${note}).\nSisa saldo: **${formatRupiah(res.wallet.balance)}**.`,
        allowedMentions: { parse: [] },
      });
      return;
    }

    if (!isBotAdmin(member, gData)) {
      await interaction.reply({ content: 'Hanya Admin yang dapat mengelola saldo/reseller.', flags: MessageFlags.Ephemeral });
      return;
    }
    const target = interaction.options.getUser('member', true);
    if (sub === 'reseller') {
      const aktif = interaction.options.getBoolean('aktif', true);
      const w = toggleMemberReseller(gData, target.id, target.tag, aktif);
      saveStore(store);
      ctx.pushLog('system', `Status reseller diubah: ${target.tag}`, aktif ? `Aktif (-${proCfg.resellerDiscountPercent}%)` : 'Nonaktif');
      await interaction.reply({
        content: `✅ Status reseller <@${target.id}> sekarang **${w.isReseller ? `AKTIF (diskon ${proCfg.resellerDiscountPercent}%)` : 'NONAKTIF'}**.`,
        flags: MessageFlags.Ephemeral,
        allowedMentions: { parse: [] },
      });
      return;
    }
    const jumlah = interaction.options.getInteger('jumlah', true);
    const note = interaction.options.getString('catatan') ?? (sub === 'tambah' ? 'Top-up saldo' : 'Penyesuaian saldo');
    const res = adjustMemberBalance({
      gData,
      userId: target.id,
      tag: target.tag,
      delta: sub === 'tambah' ? jumlah : -jumlah,
      type: sub === 'tambah' ? 'deposit' : 'adjust',
      note,
      actor: interaction.user.tag,
    });
    if (!res.ok) {
      await interaction.reply({ content: `⚠️ ${res.reason}`, flags: MessageFlags.Ephemeral });
      return;
    }
    saveStore(store);
    ctx.pushLog('payment', `Saldo ${sub}: ${target.tag}`, `${formatRupiah(jumlah)} · ${note}`);
    await interaction.reply({
      content: `✅ Saldo <@${target.id}> diperbarui (**${sub === 'tambah' ? '+' : '-'}${formatRupiah(jumlah)}**). Saldo sekarang: **${formatRupiah(res.wallet.balance)}**.`,
      flags: MessageFlags.Ephemeral,
      allowedMentions: { parse: [] },
    });
    return;
  }

  if (interaction.commandName === 'notif-panel') {
    if (!isBotAdmin(member, gData)) {
      await interaction.reply({ content: 'Hanya Admin yang dapat mengirim panel notifikasi.', flags: MessageFlags.Ephemeral });
      return;
    }
    const ch = interaction.options.getChannel('channel') ?? interaction.channel;
    if (!ch || !('send' in ch)) {
      await interaction.reply({ content: 'Channel tujuan tidak valid.', flags: MessageFlags.Ephemeral });
      return;
    }
    await (ch as TextBasedChannel & { send: (p: unknown) => Promise<unknown> }).send(
      buildNotifPanelPayload(guild.name)
    );
    await interaction.reply({ content: `✅ Panel notifikasi restock & promo dikirim ke <#${ch.id}>.`, flags: MessageFlags.Ephemeral });
    return;
  }

  if (interaction.commandName === 'restock') {
    if (!isBotAdmin(member, gData)) {
      await interaction.reply({ content: 'Hanya Admin yang dapat mengirim notif restock.', flags: MessageFlags.Ephemeral });
      return;
    }
    const proCfg = ensureStoreProConfig(gData);
    const produk = interaction.options.getString('produk', true);
    const note = interaction.options.getString('catatan') ?? undefined;
    const targetChId = interaction.options.getChannel('channel')?.id ?? proCfg.notifyChannelId;
    const targetCh = targetChId
      ? guild.channels.cache.get(targetChId) ?? (await guild.channels.fetch(targetChId).catch(() => null))
      : interaction.channel;
    if (!targetCh || !('send' in targetCh)) {
      await interaction.reply({ content: 'Channel notifikasi belum diatur atau tidak ditemukan.', flags: MessageFlags.Ephemeral });
      return;
    }
    const payload = buildRestockMessagePayload({
      storeName: store.settings.storeName,
      product: produk,
      note,
      roleId: proCfg.restockRoleId || undefined,
    });
    await (targetCh as TextBasedChannel & { send: (p: unknown) => Promise<unknown> }).send(payload);
    proCfg.lastRestockAt = Date.now();
    saveStore(store);
    ctx.pushLog('system', `Notif restock dikirim: ${produk}`, guild.name);
    await interaction.reply({ content: `✅ Pengumuman restock **${produk}** dikirim ke <#${targetCh.id}>.`, flags: MessageFlags.Ephemeral });
    return;
  }
}

export async function handleButton(
  client: Client,
  interaction: ButtonInteraction,
  ctx: RuntimeContext
): Promise<void> {
  if (!interaction.guild) return;
  const store = ctx.getStore();
  const guild = interaction.guild;
  const gData = ensureGuildData(store, guild.id);
  const rawMember = interaction.member as GuildMember | null;
  const cachedMember = guild.members?.cache?.get?.(interaction.user.id) ?? null;
  const member =
    rawMember && 'roles' in rawMember && rawMember.roles && 'cache' in (rawMember.roles as unknown as Record<string, unknown>)
      ? rawMember
      : cachedMember ?? rawMember;

  if (interaction.customId === 'storepro:role:restock' || interaction.customId === 'storepro:role:promo') {
    const proCfg = ensureStoreProConfig(gData);
    const isRestock = interaction.customId === 'storepro:role:restock';
    const roleId = isRestock ? proCfg.restockRoleId : proCfg.promoRoleId;
    const label = isRestock ? 'Notif Restock' : 'Notif Promo';
    if (!roleId) {
      await interaction.reply({
        content: `⚠️ Role **${label}** belum diatur. Jalankan \`/setup-toko\` atau atur di tab **Toolkit Toko** dashboard.`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    const targetMember =
      member && 'roles' in member && 'add' in member.roles
        ? member
        : await guild.members.fetch(interaction.user.id).catch(() => null);
    if (!targetMember) {
      await interaction.reply({ content: 'Data member tidak ditemukan.', flags: MessageFlags.Ephemeral });
      return;
    }
    const has = targetMember.roles.cache.has(roleId);
    try {
      if (has) {
        await targetMember.roles.remove(roleId, `Linux Store ${label} opt-out`);
        await interaction.reply({ content: `🔕 Notifikasi **${label}** dimatikan.`, flags: MessageFlags.Ephemeral });
      } else {
        await targetMember.roles.add(roleId, `Linux Store ${label} opt-in`);
        await interaction.reply({ content: `🔔 Notifikasi **${label}** diaktifkan!`, flags: MessageFlags.Ephemeral });
      }
    } catch {
      await interaction.reply({
        content: `⚠️ Gagal mengubah role **${label}** (cek izin Manage Roles dan posisi role bot).`,
        flags: MessageFlags.Ephemeral,
      });
    }
    return;
  }

  if (interaction.customId.startsWith('gw_')) {
    const [action, gwId = ''] = interaction.customId.split(':');
    const list = ensureGiveaways(gData);
    const gw = list.find((g) => g.id === gwId);
    if (!gw) {
      await interaction.reply({ content: 'Data giveaway tidak ditemukan atau sudah dihapus.', flags: MessageFlags.Ephemeral });
      return;
    }

    const roleIdSet = new Set<string>();
    const rawRoles = member?.roles;
    if (rawRoles && 'cache' in rawRoles && rawRoles.cache) {
      for (const rId of rawRoles.cache.keys()) roleIdSet.add(rId);
    }

    if (action === 'gw_proof') {
      await interaction.reply({
        content: gw.fairSeedHash
          ? `🔐 **Bukti Undian Adil (Provably Fair)**\nGiveaway: **${gw.title}** (\`#${gw.id}\`)\nSHA-256 Hash: \`${gw.fairSeedHash}\`\nPeserta: **${gw.entries.length}** member (**${getTotalTickets(gw)}** tiket bobot)\nPemenang: ${gw.winners.map((w) => `<@${w.userId}> (${w.tickets} tiket)`).join(', ') || 'Tidak ada'}`
          : 'Giveaway ini belum selesai diundi.',
        flags: MessageFlags.Ephemeral,
        allowedMentions: { parse: [] },
      });
      return;
    }

    if (action === 'gw_list') {
      const sorted = gw.entries.slice().sort((a, b) => b.tickets - a.tickets).slice(0, 20);
      const totalTix = getTotalTickets(gw);
      const text =
        sorted.length > 0
          ? sorted
              .map((e, i) => `${i + 1}. <@${e.userId}> — **${e.tickets} tiket** (${computeWinOddsPct(e.tickets, totalTix, gw.winnerCount)}%)`)
              .join('\n')
          : '_Belum ada peserta._';
      await interaction.reply({
        embeds: [
          new EmbedBuilder()
            .setColor(0xec4899)
            .setTitle(`📜 Peserta Giveaway • ${gw.title}`)
            .setDescription(text)
            .setFooter({ text: `Menampilkan ${sorted.length}/${gw.entries.length} peserta · Total ${totalTix} tiket` }),
        ],
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (action === 'gw_odds') {
      const evalRes = evaluateGiveawayEntry({ gw, gData, userId: interaction.user.id, memberRoleIds: roleIdSet });
      if (!evalRes.ok) {
        await interaction.reply({ content: `⚠️ Belum memenuhi syarat:\n${evalRes.reason}`, flags: MessageFlags.Ephemeral });
        return;
      }
      const existing = gw.entries.find((e) => e.userId === interaction.user.id);
      const totalTix = getTotalTickets(gw) + (existing ? evalRes.tickets - existing.tickets : evalRes.tickets);
      const odds = computeWinOddsPct(evalRes.tickets, totalTix, gw.winnerCount);
      await interaction.reply({
        content: [
          `📊 **Estimasi Peluangmu — ${gw.title}**`,
          `Status: ${existing ? '✅ Sudah Terdaftar' : '⚪ Belum Ikut (klik **Ikut Giveaway**)'}`,
          `Total Tiket Kamu: **${evalRes.tickets} tiket**`,
          `Rincian Bonus:\n${evalRes.breakdown.map((b) => `• ${b}`).join('\n')}`,
          `Perkiraan Peluang Menang: **${odds}%**`,
        ].join('\n'),
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (action === 'gw_claim') {
      const winner = gw.winners.find((w) => w.userId === interaction.user.id);
      if (!winner && !isBotAdmin(member, gData)) {
        await interaction.reply({
          content: '⚠️ Tombol ini hanya untuk pemenang giveaway yang terpilih.',
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const deadlinePassed =
        gw.claimMinutes > 0 &&
        gw.endedAt &&
        Date.now() > gw.endedAt + gw.claimMinutes * 60_000;
      if (deadlinePassed && !isBotAdmin(member, gData)) {
        await interaction.reply({
          content: `⏱️ Batas waktu klaim (**${gw.claimMinutes} menit**) telah berakhir. Hubungi admin jika ada kendala.`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const claimRes = await openClaimTicketChannel({
        guild,
        gData,
        userId: interaction.user.id,
        userTag: interaction.user.tag,
        kind: 'giveaway_claim',
        title: `🎁 Klaim Hadiah Giveaway • ${gw.title}`,
        details: [
          `ID Giveaway: \`#${gw.id}\``,
          `Hadiah: **${gw.title}**`,
          winner?.promoCode ? `Kode Voucher DM: \`${winner.promoCode}\`` : '',
          `Bukti Fair Draw: \`${gw.fairSeedHash ?? '-'}\``,
          '',
          'Admin akan segera memverifikasi dan menyerahkan hadiahmu di tiket ini.',
        ]
          .filter(Boolean)
          .join('\n'),
        deadlineMinutes: gw.claimMinutes,
      });
      if (!claimRes.ok) {
        await interaction.reply({ content: `⚠️ ${claimRes.error}`, flags: MessageFlags.Ephemeral });
        return;
      }
      saveStore(store);
      ctx.pushLog('warranty', `Tiket klaim giveaway dibuka: ${gw.title} (#${claimRes.code})`, interaction.user.tag);
      await interaction.reply({
        content: `✅ Tiket klaim hadiah berhasil dibuka di <#${claimRes.channelId}>!`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (action === 'gw_join') {
      const gwSec = checkUserSecurityGate({
        gData,
        userId: interaction.user.id,
        action: 'giveaway',
        isAdmin: isBotAdmin(member, gData),
      });
      if (!gwSec.ok) {
        await interaction.reply({ content: `⛔ ${gwSec.reason}`, flags: MessageFlags.Ephemeral });
        return;
      }
      const reg = registerGiveawayEntry({
        gw,
        gData,
        userId: interaction.user.id,
        userTag: interaction.user.tag,
        memberRoleIds: roleIdSet,
      });
      if (!reg.ok) {
        await interaction.reply({ content: `⚠️ Gagal ikut giveaway:\n${reg.reason}`, flags: MessageFlags.Ephemeral });
        return;
      }
      saveStore(store);
      if (interaction.message && 'edit' in interaction.message && typeof interaction.message.edit === 'function') {
        await interaction.message
          .edit({ embeds: [buildGiveawayEmbed(gw, guild.name)], components: [buildGiveawayButtons(gw)] })
          .catch(() => undefined);
      }
      await interaction.reply({
        content: [
          reg.updated
            ? `🔄 **Tiket giveaway kamu diperbarui!**`
            : `🎉 **Berhasil terdaftar di giveaway ${gw.title}!**`,
          `🎟️ Total Tiket Kamu: **${reg.entry.tickets} tiket**`,
          `Rincian:\n${reg.entry.breakdown.map((b) => `• ${b}`).join('\n')}`,
          `📊 Peluang Menang Saat Ini: **${reg.oddsPct}%** (total ${reg.totalTickets} tiket dari ${gw.entries.length} peserta)`,
        ].join('\n'),
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
  }

  if (interaction.customId === 'warranty:claim' || interaction.customId === 'warranty:prize') {
    const secCheck = checkUserSecurityGate({
      gData,
      userId: interaction.user.id,
      action: 'ticket',
      isAdmin: isBotAdmin(member, gData),
    });
    if (!secCheck.ok) {
      await interaction.reply({ content: `⛔ ${secCheck.reason}`, flags: MessageFlags.Ephemeral });
      return;
    }
    const isPrize = interaction.customId === 'warranty:prize';
    const claimRes = await openClaimTicketChannel({
      guild,
      gData,
      userId: interaction.user.id,
      userTag: interaction.user.tag,
      kind: isPrize ? 'giveaway_claim' : 'warranty',
      title: isPrize ? '🎁 Klaim Hadiah Giveaway' : '🛡️ Klaim Garansi Pesanan',
      details: isPrize
        ? 'Silakan tulis **ID Giveaway** (contoh `#ab12cd34`) dan **username Roblox / tujuan pengiriman hadiah**.'
        : 'Silakan kirim **kode tiket/invoice**, **screenshot kendala**, dan penjelasan singkat agar admin bisa segera membantu garansi.',
      deadlineMinutes: gData.warrantyConfig?.defaultClaimMinutes ?? 30,
    });
    if (!claimRes.ok) {
      await interaction.reply({ content: `⚠️ ${claimRes.error}`, flags: MessageFlags.Ephemeral });
      return;
    }
    saveStore(store);
    ctx.pushLog('warranty', `Tiket ${isPrize ? 'klaim hadiah' : 'garansi'} dibuka (#${claimRes.code})`, interaction.user.tag);
    await interaction.reply({
      content: `✅ Tiket berhasil dibuka di <#${claimRes.channelId}>!`,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (interaction.customId.startsWith('vouch_rate:')) {
    const [, invoiceId = '', ratingRaw = '5'] = interaction.customId.split(':');
    const rating = Math.max(1, Math.min(5, Number.parseInt(ratingRaw, 10) || 5));
    const inv = gData.invoices.find((i) => i.id === invoiceId);
    if (!inv || inv.status !== 'paid') {
      await interaction.reply({
        content: 'Invoice belum di-ACC atau sudah tidak tersedia untuk testimoni.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    const existingVouch = (gData.vouches ?? []).find((v) => v.invoiceId === inv.id);
    if (existingVouch) {
      await interaction.reply({
        content: `Terima kasih! Kamu sudah mengirim testimoni (${existingVouch.rating}/5 ⭐) untuk transaksi **#${inv.ticketCode}**.`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    const ownerId = inv.buyerId ?? inv.submittedById;
    if (ownerId && ownerId !== interaction.user.id && !isBotAdmin(member, gData)) {
      await interaction.reply({
        content: 'Tombol testimoni ini khusus pembeli pada tiket tersebut.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    const modal = new ModalBuilder()
      .setCustomId(`vouch_modal:${inv.id}:${rating}`)
      .setTitle(`Testimoni ${rating}/5 Bintang (#${inv.ticketCode})`);
    modal.addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder()
          .setCustomId('review_text')
          .setLabel('Ulasan singkat (opsional)')
          .setPlaceholder('Contoh: Proses cepat, ramah, dan terpercaya!')
          .setStyle(TextInputStyle.Paragraph)
          .setRequired(false)
          .setMaxLength(500)
      )
    );
    await interaction.showModal(modal);
    return;
  }

  if (interaction.customId.startsWith('music:')) {
    const action = interaction.customId.slice('music:'.length);
    if (action === 'leave') {
      leaveGuildVoice(guild.id, { manual: true });
      const target = ensureGuildData(store, guild.id);
      if (target.music247) {
        target.music247.enabled = false;
        saveStore(store);
      }
      ctx.pushLog('music', `Tombol Leave ditekan oleh ${interaction.user.tag}`, guild.name);
      await interaction.update({
        content: '👋 Bot keluar dari voice channel.',
        embeds: [buildNowPlayingEmbed(getMusicSnapshot(guild.id))],
        components: [],
      });
      return;
    }
    if (
      action === 'toggle' ||
      action === 'skip' ||
      action === 'loop' ||
      action === 'stop' ||
      action === 'autoplay' ||
      action === 'mode247' ||
      action === '247' ||
      action === 'shuffle'
    ) {
      const normalizedAction = action === '247' ? 'mode247' : action;
      const r = controlMusic(guild.id, normalizedAction);
      if (!r.ok) {
        await interaction.reply({ content: r.message, flags: MessageFlags.Ephemeral });
        return;
      }
      await interaction.update({
        content: r.message,
        embeds: [buildNowPlayingEmbed(r.snapshot)],
        components: r.snapshot.connected ? buildMusicControlRows(r.snapshot) : [],
      });
      return;
    }
  }

  if (interaction.customId.startsWith('role:toggle:')) {
    const roleId = interaction.customId.slice('role:toggle:'.length).trim();
    const claim = await deferEphemeralClaim(interaction);
    if (claim === 'claimed_by_other') {
      return;
    }
    const deferred = claim === 'deferred';
    if (!/^\d{17,22}$/.test(roleId) || !interaction.guild) {
      await replyOrEditSafe(
        interaction,
        { content: 'Role tidak valid.', flags: MessageFlags.Ephemeral },
        deferred
      );
      return;
    }
    const targetMember =
      member ?? (await interaction.guild.members.fetch(interaction.user.id).catch(() => null));
    const role =
      interaction.guild.roles.cache.get(roleId) ??
      (await interaction.guild.roles.fetch(roleId).catch(() => null));
    if (!targetMember || !role || role.id === interaction.guild.id || role.managed) {
      await replyOrEditSafe(
        interaction,
        { content: 'Role ini tidak ditemukan atau tidak dapat diberikan secara otomatis.', flags: MessageFlags.Ephemeral },
        deferred
      );
      return;
    }
    const botMember = interaction.guild.members.me;
    if (
      botMember &&
      (!botMember.permissions.has(PermissionFlagsBits.ManageRoles) ||
        botMember.roles.highest.position <= role.position)
    ) {
      await replyOrEditSafe(
        interaction,
        {
          content: `Bot belum punya izin **Manage Roles** atau posisi role bot berada di bawah **@${role.name}**.`,
          flags: MessageFlags.Ephemeral,
        },
        deferred
      );
      return;
    }
    try {
      const hasRole =
        targetMember.roles && 'cache' in targetMember.roles
          ? targetMember.roles.cache.has(role.id)
          : false;
      if (hasRole) {
        await targetMember.roles.remove(role.id, 'Self-role button toggle');
        await replyOrEditSafe(
          interaction,
          { content: `Role **@${role.name}** berhasil dilepas.`, flags: MessageFlags.Ephemeral },
          deferred
        );
      } else {
        await targetMember.roles.add(role.id, 'Self-role button toggle');
        let removedNotice = '';
        const removeRoleId = (gData.rolePanelRemoveMap?.[role.id] ?? '').trim();
        if (removeRoleId && removeRoleId !== role.id && /^\d{17,22}$/.test(removeRoleId)) {
          const removeRole =
            interaction.guild.roles.cache.get(removeRoleId) ??
            (await interaction.guild.roles.fetch(removeRoleId).catch(() => null));
          const hasRemoveRole =
            targetMember.roles && 'cache' in targetMember.roles
              ? targetMember.roles.cache.has(removeRoleId)
              : false;
          if (hasRemoveRole) {
            try {
              if (
                botMember &&
                removeRole &&
                botMember.roles.highest.position <= removeRole.position
              ) {
                removedNotice = ` (Catatan: role **@${removeRole.name}** belum bisa dicabut karena posisi role bot berada di bawahnya.)`;
              } else {
                await targetMember.roles.remove(removeRoleId, 'Self-role auto-remove');
                removedNotice = removeRole
                  ? ` Role **@${removeRole.name}** otomatis dicabut.`
                  : ` Role <@&${removeRoleId}> otomatis dicabut.`;
              }
            } catch {
              removedNotice = removeRole
                ? ` (Gagal mencabut role **@${removeRole.name}**, cek posisi role bot.)`
                : ` (Gagal mencabut role <@&${removeRoleId}>, cek posisi role bot.)`;
            }
          }
        }
        await replyOrEditSafe(
          interaction,
          { content: `✅ Role **@${role.name}** berhasil diberikan!${removedNotice}`, flags: MessageFlags.Ephemeral },
          deferred
        );
      }
      ctx.pushLog('system', `Self-role toggle @${role.name}`, `Oleh ${interaction.user.tag} di ${interaction.guild.name}`);
    } catch {
      await replyOrEditSafe(
        interaction,
        { content: `Gagal mengubah role **@${role.name}**. Pastikan izin Manage Roles aktif.`, flags: MessageFlags.Ephemeral },
        deferred
      );
    }
    return;
  }

  if (interaction.customId === 'vienna_verify_open' || interaction.customId.startsWith('verify:')) {
    const existing = gData.verifyRecords[interaction.user.id];
    const legacyRoleId = interaction.customId.startsWith('verify:')
      ? interaction.customId.slice('verify:'.length).trim()
      : '';
    const verifyRoleId = gData.verify.verifyRoleId || legacyRoleId;

    if (existing && existing.leftAt !== null) {
      if (Date.now() - existing.leftAt <= 20 * DAY_MS) {
        const claim = await deferEphemeralClaim(interaction);
        if (claim === 'claimed_by_other') {
          return;
        }
        const deferred = claim === 'deferred';
        if (member && verifyRoleId && member.roles && 'add' in member.roles) {
          await member.roles.add(verifyRoleId, 'Restore verifikasi (kembali <=20 hari)');
        }
        existing.leftAt = null;
        saveStore(store);
        await replyOrEditSafe(
          interaction,
          {
            content: `Selamat datang kembali! Role verifikasi Anda telah dipulihkan berdasarkan identitas tersimpan (**${existing.chosenName}**).`,
            flags: MessageFlags.Ephemeral,
          },
          deferred
        );
        return;
      }
      delete gData.verifyRecords[interaction.user.id];
      saveStore(store);
    } else if (
      existing &&
      member &&
      verifyRoleId &&
      memberHasRole(member, verifyRoleId) &&
      Date.now() - existing.lastNameChangeAt < 30 * DAY_MS
    ) {
      const daysLeft = Math.ceil((30 * DAY_MS - (Date.now() - existing.lastNameChangeAt)) / DAY_MS);
      await interaction.reply({
        content: `Anda sudah terverifikasi. Perubahan nama berikutnya tersedia dalam **${daysLeft} hari**.`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const modal = new ModalBuilder()
      .setCustomId('vienna_verify_modal')
      .setTitle('Verifikasi Member');
    modal.addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder()
          .setCustomId('nickname')
          .setLabel('Nama panggilan server baru (maks 32 huruf)')
          .setStyle(TextInputStyle.Short)
          .setMaxLength(32)
          .setRequired(true)
      )
    );
    await interaction.showModal(modal);
    return;
  }

  if (interaction.customId === 'vienna_panel_check_promo') {
    const activePromos = getActivePromoList(gData);
    if (activePromos.length === 0) {
      await interaction.reply({
        content: 'Saat ini belum ada kode promo aktif.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    const lines = activePromos.slice(0, 15).map((p) => {
      const disc = p.discountType === 'percent' ? `${p.discountValue}%` : formatRupiah(p.discountValue);
      const min = p.minOrder > 0 ? ` · min ${formatRupiah(p.minOrder)}` : '';
      const quota = p.maxUses > 0 ? ` · sisa ${Math.max(0, p.maxUses - p.usedCount)}` : '';
      const exp = p.expiresAt ? ` · s/d <t:${Math.floor(p.expiresAt / 1000)}:R>` : '';
      return `• **\`${p.code}\`** — Diskon **${disc}**${min}${quota}${exp}`;
    });
    const embed = new EmbedBuilder()
      .setColor(0x1da1ff)
      .setTitle(`🏷️ Kode Promo Aktif • ${guild.name}`)
      .setDescription(lines.join('\n'))
      .setFooter({ text: 'Pilih voucher di dropdown Panel Order atau pakai /promo pakai <kode> di tiket.' });
    await interaction.reply({
      embeds: [embed],
      flags: MessageFlags.Ephemeral,
      allowedMentions: { parse: [] },
    });
    return;
  }

  const ticketType = parseTicketButtonType(interaction.customId);
  if (ticketType) {
    const ticketSec = checkUserSecurityGate({
      gData,
      userId: interaction.user.id,
      action: 'ticket',
      isAdmin: isBotAdmin(member, gData),
    });
    if (!ticketSec.ok) {
      await interaction
        .reply({
          content: `⛔ ${ticketSec.reason}`,
          flags: MessageFlags.Ephemeral,
        })
        .catch(() => undefined);
      return;
    }
    const ticketLockKey = `${guild.id}:${interaction.user.id}:${ticketType}`;
    const lastCreatedAt = recentTicketCreatedAt.get(ticketLockKey) ?? 0;
    if (ticketCreateInFlight.has(ticketLockKey) || Date.now() - lastCreatedAt < 5_000) {
      await interaction
        .reply({
          content: 'Tiket Anda sedang atau baru saja dibuat, mohon tunggu sebentar...',
          flags: MessageFlags.Ephemeral,
        })
        .catch(() => undefined);
      return;
    }
    ticketCreateInFlight.add(ticketLockKey);
    try {
    const claim = await deferEphemeralClaim(interaction);
    if (claim === 'claimed_by_other') {
      return;
    }
    const deferred = claim === 'deferred';
    const type: TicketType = ticketType;

    const isMemberRestricted =
      Boolean(gData.ticket.memberRoleId) &&
      memberHasRole(member, gData.ticket.memberRoleId) &&
      !isBotAdmin(member, gData);

    if (isMemberRestricted) {
      const existingActive = gData.activeTickets.find((t) => t.userId === interaction.user.id);
      if (existingActive) {
        await replyOrEditSafe(
          interaction,
          {
            content: `Anda masih memiliki 1 tiket aktif di <#${existingActive.channelId}>. Tutup tiket tersebut terlebih dahulu sebelum membuka tiket baru.`,
            flags: MessageFlags.Ephemeral,
          },
          deferred
        );
        return;
      }
    }

    const code = generateTicketCode(gData.usedTicketCodes);
    gData.usedTicketCodes.push(code);
    const slug = interaction.user.username.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12) || 'user';
    const chName = `${type}-${slug}-${code}`;
    const parentId =
      type === 'purchase'
        ? gData.ticket.purchaseCategoryId
        : type === 'report'
          ? gData.ticket.reportCategoryId
          : gData.ticket.questionCategoryId;

    const selectedInfo =
      type === 'purchase' ? extractPricelistInfo(interaction, gData) : { name: null, price: 0, matchedProduct: null };
    const panelDraft =
      type === 'purchase' && interaction.customId === 'vienna_ticket_buy'
        ? getPanelOrderDraft(guild.id, interaction.user.id)
        : null;
    const draftProd =
      !selectedInfo.matchedProduct && panelDraft?.productId
        ? gData.products.find((p) => p.id === panelDraft.productId) ?? null
        : null;
    const selectedProd = selectedInfo.matchedProduct ?? draftProd;
    const resolvedSeller =
      type === 'purchase' && selectedProd
        ? await resolveSellerMember(guild, selectedProd.sellerName, selectedProd.sellerUserId)
        : { userId: null, displayName: '' };
    const hasAssignedSeller = Boolean(resolvedSeller.userId);

    const botUserId = client.user?.id ?? guild.client?.user?.id;
    const permissionOverwrites: Array<{ id: string; allow?: bigint[]; deny?: bigint[] }> = [
      { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
      {
        id: interaction.user.id,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.AttachFiles,
          PermissionFlagsBits.ReadMessageHistory,
        ],
      },
      ...(botUserId
        ? [
            {
              id: botUserId,
              allow: [
                PermissionFlagsBits.ViewChannel,
                PermissionFlagsBits.SendMessages,
                PermissionFlagsBits.ManageChannels,
                PermissionFlagsBits.AttachFiles,
                PermissionFlagsBits.ManageRoles,
              ],
            },
          ]
        : []),
    ];

    if (hasAssignedSeller && resolvedSeller.userId) {
      permissionOverwrites.push({
        id: resolvedSeller.userId,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.AttachFiles,
          PermissionFlagsBits.EmbedLinks,
          PermissionFlagsBits.ReadMessageHistory,
          PermissionFlagsBits.ManageMessages,
        ],
      });
      if (gData.adminRoleId) {
        permissionOverwrites.push({
          id: gData.adminRoleId,
          allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory],
          deny: [PermissionFlagsBits.SendMessages],
        });
      }
    } else if (gData.adminRoleId) {
      permissionOverwrites.push({
        id: gData.adminRoleId,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.ReadMessageHistory,
          PermissionFlagsBits.ManageMessages,
        ],
      });
    }

    const expectedParentExists = Boolean(parentId && guild.channels?.cache?.has?.(parentId));
    if (expectedParentExists && guild.channels?.cache && typeof guild.channels.cache.values === 'function') {
      const samePrefix = `${type}-${slug}-`.toLowerCase();
      const nowTs = Date.now();
      const existingRecentInCategory = Array.from(guild.channels.cache.values()).find((ch) => {
        const candidate = ch as unknown as {
          id?: string;
          name?: string;
          type?: number;
          parentId?: string | null;
          createdTimestamp?: number;
        };
        if (!candidate.id || !candidate.name) return false;
        if (candidate.type !== ChannelType.GuildText) return false;
        if ((candidate.parentId ?? null) !== parentId) return false;
        if (!candidate.name.toLowerCase().startsWith(samePrefix)) return false;
        return Boolean(candidate.createdTimestamp && nowTs - candidate.createdTimestamp < 15_000);
      }) as unknown as { id: string } | undefined;
      if (existingRecentInCategory) {
        await replyOrEditSafe(
          interaction,
          {
            content: `Tiket Anda sudah dibuat di <#${existingRecentInCategory.id}>.`,
            flags: MessageFlags.Ephemeral,
          },
          deferred
        );
        return;
      }
    }

    let ticketChannel;
    try {
      ticketChannel = await guild.channels.create({
        name: chName,
        type: ChannelType.GuildText,
        parent: parentId || undefined,
        permissionOverwrites,
      });
    } catch (err) {
      if (!parentId || expectedParentExists) throw err;
      ticketChannel = await guild.channels.create({
        name: chName,
        type: ChannelType.GuildText,
        permissionOverwrites,
      });
    }

    const actualParentId = (ticketChannel as { parentId?: string | null }).parentId ?? (parentId || null);
    const activeTicketEntry: ActiveTicket = {
      code,
      channelId: ticketChannel.id,
      userId: interaction.user.id,
      username: interaction.user.username,
      type,
      ...(selectedProd
        ? {
            productId: selectedProd.id,
            productCode: selectedProd.code,
          }
        : {}),
      ...(resolvedSeller.displayName ? { sellerName: resolvedSeller.displayName } : {}),
      ...(resolvedSeller.userId ? { sellerUserId: resolvedSeller.userId } : {}),
      parentId: actualParentId,
      inExpectedCategory: !parentId || !expectedParentExists || actualParentId === parentId,
      createdAt: Date.now(),
    };
    gData.activeTickets.push(activeTicketEntry);
    recentTicketCreatedAt.set(ticketLockKey, Date.now());
    if (recentTicketCreatedAt.size > 500) {
      const cutoff = Date.now() - 60_000;
      for (const [key, ts] of recentTicketCreatedAt.entries()) {
        if (ts < cutoff) recentTicketCreatedAt.delete(key);
      }
    }
    saveStore(store);

    if (expectedParentExists) {
      void cleanupDuplicateOrphanTicketChannel(
        guild,
        gData,
        {
          id: ticketChannel.id,
          name: chName,
          type: ChannelType.GuildText,
          parentId: actualParentId,
          createdTimestamp: (ticketChannel as { createdTimestamp?: number }).createdTimestamp ?? Date.now(),
        },
        ctx
      ).catch(() => undefined);
    }

    const ticketLabel = type === 'purchase' ? 'Purchase' : type === 'report' ? 'Report' : 'Question';
    const ticketEmoji = type === 'purchase' ? '🛒' : type === 'report' ? '❗' : '❔';

    if (type === 'purchase') {
      const productCode = selectedProd?.code ?? '';
      const productName = selectedProd?.name ?? selectedInfo.name ?? `Order Tiket #${code}`;
      const productPrice = selectedProd?.price ?? selectedInfo.price ?? 0;
      const invoiceLabel = productCode ? `${productName} [${productCode}]` : productName;

      const invoiceId = crypto.randomUUID().slice(0, 8);
      const newInv: QrisInvoice = {
        id: invoiceId,
        ticketCode: code,
        channelId: ticketChannel.id,
        invoiceMessageId: '',
        reviewMessageId: null,
        buyerId: interaction.user.id,
        submittedById: null,
        product: invoiceLabel,
        amount: productPrice,
        proofUrl: null,
        ...(selectedProd ? { productId: selectedProd.id, productCode: selectedProd.code } : {}),
        ...(resolvedSeller.displayName ? { sellerName: resolvedSeller.displayName } : {}),
        ...(resolvedSeller.userId ? { sellerUserId: resolvedSeller.userId } : {}),
        status: 'unpaid',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      gData.invoices.unshift(newInv);

      let autoPromoMessage = '';
      if (panelDraft?.promoCode && newInv.amount > 0) {
        const promoRes = applyPromoCodeToInvoice(gData, panelDraft.promoCode, newInv);
        if (promoRes.ok) {
          autoPromoMessage = `\n\n🏷️ Voucher **\`${promoRes.promo.code}\`** otomatis dipasang (**-${formatRupiah(promoRes.discountAmount)}**). Total baru: **${formatRupiah(promoRes.finalAmount)}**.`;
          void syncPromoAnnouncementMessages({
            guild,
            gData,
            promo: promoRes.promo,
            botUserId: client.user?.id,
          }).catch(() => undefined);
        }
      }
      if (panelDraft) {
        panelOrderDrafts.delete(`${guild.id}:${interaction.user.id}`);
      }

      const welcomeCard = buildPurchaseWelcomeCard({
        userId: interaction.user.id,
        ticketCode: code,
        productName,
        productCode,
        amount: newInv.amount,
        invoiceId,
        products: gData.products,
        sellerName: resolvedSeller.displayName || undefined,
        sellerUserId: resolvedSeller.userId || undefined,
      });
      const mentionUsers = Array.from(
        new Set([interaction.user.id, ...(resolvedSeller.userId ? [resolvedSeller.userId] : [])])
      );
      const sentWelcome = await ticketChannel.send({
        components: [welcomeCard],
        flags: MessageFlags.IsComponentsV2,
        allowedMentions: { users: mentionUsers, parse: [] },
      });
      newInv.invoiceMessageId = sentWelcome.id;
      saveStore(store);

      if (autoPromoMessage) {
        await ticketChannel
          .send({
            content: autoPromoMessage.trim(),
            allowedMentions: { parse: [] },
          })
          .catch(() => undefined);
      }

      const storeStatus = ensureStoreStatus(gData);
      if (gData.ticket.purchaseWelcomeEnabled !== false) {
        const sellerLabel = resolvedSeller.userId
          ? `<@${resolvedSeller.userId}>`
          : resolvedSeller.displayName || 'Admin / Penjual';
        const autoWelcomeText = renderPurchaseWelcomeMessage(gData.ticket.purchaseWelcomeMessage, {
          userId: interaction.user.id,
          ticketCode: code,
          productName,
          sellerLabel,
          isOpen: storeStatus.isOpen,
        });
        const extraClosedNote =
          !storeStatus.isOpen && storeStatus.closedMessage?.trim()
            ? `\n\n${storeStatus.closedMessage.trim()}`
            : '';
        await ticketChannel
          .send({
            content: `${autoWelcomeText}${extraClosedNote}`,
            allowedMentions: { users: mentionUsers, parse: [] },
          })
          .catch(() => undefined);
      } else if (!storeStatus.isOpen && storeStatus.closedMessage?.trim()) {
        await ticketChannel
          .send({
            content: storeStatus.closedMessage.trim(),
            allowedMentions: { users: [interaction.user.id], parse: [] },
          })
          .catch(() => undefined);
      }

      // Notify assigned seller / guild owner via DM about the new product purchase
      const sellerNotifyUserId =
        resolvedSeller.userId ||
        (guild.ownerId && /^\d{15,25}$/.test(guild.ownerId) ? guild.ownerId : null);
      if (sellerNotifyUserId) {
        void notifySellerNewOrderDm({
          client,
          recipientUserId: sellerNotifyUserId,
          guildId: guild.id,
          guildName: guild.name,
          channelId: ticketChannel.id,
          ticketCode: code,
          buyerId: interaction.user.id,
          buyerTag: interaction.user.tag,
          productLabel: invoiceLabel,
          amount: productPrice,
        });
      }

      const sellerLogDetail = resolvedSeller.displayName ? ` · PJ: ${resolvedSeller.displayName}` : '';
      ctx.pushLog(
        'ticket',
        selectedInfo.name
          ? `Tiket #${code} (${type} · ${invoiceLabel}${sellerLogDetail}) dibuka`
          : `Tiket #${code} (${type}) dibuka`,
        interaction.user.tag
      );
      await replyOrEditSafe(
        interaction,
        {
          content: resolvedSeller.userId
            ? `Tiket Anda berhasil dibuat di <#${ticketChannel.id}> dan telah terhubung ke penanggung jawab <@${resolvedSeller.userId}>.`
            : `Tiket Anda berhasil dibuat di <#${ticketChannel.id}>.`,
          flags: MessageFlags.Ephemeral,
        },
        deferred
      );

      if (typeof interaction.user.send === 'function') {
        void interaction.user
          .send(`Tiket **${type.toUpperCase()}** Anda (#${code}) telah dibuka di **${guild.name}**: ${ticketChannel.url}`)
          .catch(() => undefined);
      }
      return;
    }

    const closeRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(`vienna_ticket_close:${code}`)
        .setLabel('Close Ticket (Admin)')
        .setEmoji('🔒')
        .setStyle(ButtonStyle.Danger)
    );
    const welcomeDesc = `Halo <@${interaction.user.id}>, silakan jelaskan kebutuhanmu. Staff kami akan segera membantu ,`;
    const welcomeCard = buildTextContainer({
      title: `${ticketEmoji} Ticket ${ticketLabel}`,
      description: welcomeDesc,
      footer: 'Channel ini hanya dapat dilihat oleh pembuat ticket, Admin ticket, dan bot.',
      actionRows: [closeRow],
    });
    await ticketChannel.send({
      components: [welcomeCard],
      flags: MessageFlags.IsComponentsV2,
      allowedMentions: { users: [interaction.user.id], parse: [] },
    });

    ctx.pushLog('ticket', `Tiket #${code} (${type}) dibuka`, interaction.user.tag);
    await replyOrEditSafe(
      interaction,
      {
        content: `Tiket Anda berhasil dibuat di <#${ticketChannel.id}>.`,
        flags: MessageFlags.Ephemeral,
      },
      deferred
    );

    if (typeof interaction.user.send === 'function') {
      void interaction.user
        .send(`Tiket **${type.toUpperCase()}** Anda (#${code}) telah dibuka di **${guild.name}**: ${ticketChannel.url}`)
        .catch(() => undefined);
    }
    return;
    } finally {
      ticketCreateInFlight.delete(ticketLockKey);
    }
  }

  if (interaction.customId.startsWith('vienna_ticket_qris:')) {
    const invoiceId = interaction.customId.slice('vienna_ticket_qris:'.length).trim();
    const inv = gData.invoices.find((i) => i.id === invoiceId);
    const activeTicket = gData.activeTickets.find((t) => t.channelId === interaction.channelId || (inv && t.code === inv.ticketCode));
    const sellerRef = activeTicket ?? (inv?.sellerUserId ? { sellerUserId: inv.sellerUserId } : undefined);
    if (inv && inv.buyerId && inv.buyerId !== interaction.user.id && !isTicketSellerOrAdmin(member, sellerRef, gData)) {
      await interaction.reply({ content: 'Tombol QRIS tiket ini khusus pemilik tiket, penanggung jawab produk, atau Admin.', flags: MessageFlags.Ephemeral });
      return;
    }
    const ch = interaction.channel;
    if (!ch || !ch.isTextBased() || !('send' in ch)) {
      await interaction.reply({ content: 'Channel tiket tidak ditemukan.', flags: MessageFlags.Ephemeral });
      return;
    }
    const claim = await deferEphemeralClaim(interaction);
    if (claim === 'claimed_by_other') {
      return;
    }
    const deferred = claim === 'deferred';
    const { invoice: sentInv, deduplicated } = await sendOrCreateQrisForChannel({
      guild,
      store,
      gData,
      channel: ch as unknown as QrisChannelLike,
      userId: interaction.user.id,
      botUserId: client.user?.id,
      preferredInvoiceId: invoiceId,
      ctx,
    });
    await replyOrEditSafe(
      interaction,
      {
        content: deduplicated
          ? `Kode pembayaran **QRIS** untuk **#${sentInv.ticketCode}** baru saja dikirim di channel ini.`
          : `Kode pembayaran **QRIS** untuk **#${sentInv.ticketCode}** (${sentInv.product}) telah dikirim di channel ini.`,
        flags: MessageFlags.Ephemeral,
      },
      deferred
    );
    return;
  }

  if (interaction.customId.startsWith('ticket:cancel:')) {
    await interaction.reply({ content: 'Penutupan tiket dibatalkan.', flags: MessageFlags.Ephemeral });
    return;
  }

  if (
    interaction.customId.startsWith('vienna_ticket_close:') ||
    interaction.customId.startsWith('ticket:close:') ||
    interaction.customId.startsWith('ticket:confirm:')
  ) {
    const parts = interaction.customId.split(':');
    const code = parts[parts.length - 1] ?? '';
    const activeTicket = gData.activeTickets.find((t) => t.code === code || t.channelId === interaction.channelId);
    const ticketInvoice = gData.invoices.find((i) => i.ticketCode === code || i.channelId === interaction.channelId);
    const sellerRef = getEffectiveSellerRef(gData, activeTicket, ticketInvoice);
    if (!isTicketSellerOrAdmin(member, sellerRef, gData)) {
      await interaction.reply({ content: 'Hanya Penanggung Jawab produk atau Admin yang dapat menutup tiket ini.', flags: MessageFlags.Ephemeral });
      return;
    }
    const closeLockKey = `${guild.id}:${interaction.channelId}`;
    if (ticketCloseInFlight.has(closeLockKey)) {
      await interaction
        .reply({ content: 'Tiket sedang ditutup, mohon tunggu sebentar...', flags: MessageFlags.Ephemeral })
        .catch(() => undefined);
      return;
    }
    ticketCloseInFlight.add(closeLockKey);
    try {
      const closeClaim = await deferPublicClaim(interaction);
      if (closeClaim === 'claimed_by_other') {
        return;
      }

      // Archive ticket chat transcript before deleting the channel
      const closedAt = Date.now();
      const chLike = interaction.channel as {
        name?: string;
        messages?: { fetch: (opts: { limit: number }) => Promise<{ values: () => Iterable<TranscriptMessageLike> }> };
      } | null;
      let transcriptMessages: TranscriptMessageLike[] = [];
      if (chLike?.messages && typeof chLike.messages.fetch === 'function') {
        try {
          const fetched = await chLike.messages.fetch({ limit: 100 });
          transcriptMessages = Array.from(fetched.values());
        } catch {
          transcriptMessages = [];
        }
      }
      const ticketBuyerId = activeTicket?.userId ?? ticketInvoice?.buyerId ?? ticketInvoice?.submittedById ?? undefined;
      const ticketType = activeTicket?.type ?? 'purchase';
      const channelName = chLike?.name ?? `ticket-${code}`;
      const formatted = formatTicketTranscript({
        guildName: guild.name,
        channelName,
        ticketCode: code || 'ticket',
        ticketType,
        buyerId: ticketBuyerId ?? undefined,
        closedByTag: interaction.user.tag,
        messages: transcriptMessages,
        closedAt,
      });
      const transcriptEntry: TranscriptEntry = {
        id: crypto.randomUUID().slice(0, 8),
        ticketCode: code || 'ticket',
        ticketType,
        userId: ticketBuyerId ?? undefined,
        channelId: interaction.channelId,
        closedByTag: interaction.user.tag,
        messageCount: formatted.messageCount,
        fileName: formatted.fileName,
        content: formatted.content,
        createdAt: closedAt,
      };
      gData.transcripts = [transcriptEntry, ...(gData.transcripts ?? [])].slice(0, MAX_TRANSCRIPTS_PER_GUILD);

      const transcriptAttachment = new AttachmentBuilder(Buffer.from(formatted.content, 'utf8'), {
        name: formatted.fileName,
      });
      const transcriptEmbed = new EmbedBuilder()
        .setColor(0x475569)
        .setTitle(`🗂️ Transkrip Tiket #${transcriptEntry.ticketCode}`)
        .addFields(
          { name: 'Channel', value: `#${channelName}`, inline: true },
          { name: 'Jenis', value: ticketType.toUpperCase(), inline: true },
          { name: 'Jumlah Pesan', value: `${formatted.messageCount}`, inline: true },
          { name: 'Pembeli', value: ticketBuyerId ? `<@${ticketBuyerId}>` : '-', inline: true },
          { name: 'Ditutup oleh', value: `<@${interaction.user.id}>`, inline: true }
        )
        .setTimestamp(closedAt);

      if (gData.ticket.transcriptChannelId) {
        try {
          const archCh = await guild.channels.fetch(gData.ticket.transcriptChannelId);
          if (archCh && archCh.isTextBased() && 'send' in archCh) {
            const sentArch = await archCh.send({
              embeds: [transcriptEmbed],
              files: [transcriptAttachment],
              allowedMentions: { parse: [] },
            });
            transcriptEntry.postedChannelId = archCh.id;
            if (sentArch && typeof sentArch === 'object' && 'id' in sentArch) {
              transcriptEntry.postedMessageId = String((sentArch as { id: unknown }).id);
            }
          }
        } catch {
          // Ignore transcript channel send error
        }
      }
      gData.activeTickets = gData.activeTickets.filter((t) => t.code !== code && t.channelId !== interaction.channelId);
      saveStore(store);
      ctx.pushLog('ticket', `Tiket #${code} ditutup & transkrip disimpan (${formatted.messageCount} pesan)`, `Oleh ${interaction.user.tag}`);
      const closeMessage = gData.ticket.transcriptChannelId
        ? 'Tiket ditutup, transkrip diarsipkan ke channel arsip server, dan channel akan dihapus dalam 3 detik...'
        : 'Tiket ditutup dan channel akan dihapus dalam 3 detik...';
      if (closeClaim === 'deferred') {
        await replyOrEditSafe(interaction, { content: closeMessage }, true);
      } else {
        await interaction.reply(closeMessage);
      }
      setTimeout(() => {
        void interaction.channel?.delete().catch(() => undefined);
      }, 3000).unref?.();
    } finally {
      ticketCloseInFlight.delete(closeLockKey);
    }
    return;
  }

  if (
    interaction.customId.startsWith('vienna_qris_acc:') ||
    interaction.customId.startsWith('payment:acc:')
  ) {
    const parts = interaction.customId.split(':');
    const invoiceId = parts[parts.length - 1] ?? '';
    const inv = findInvoiceForChannelInteraction(gData, invoiceId, interaction.channelId, ['pending', 'unpaid']);
    const activeTicket = gData.activeTickets.find(
      (t) => t.channelId === interaction.channelId || (inv && t.code === inv.ticketCode)
    );
    const sellerRef = getEffectiveSellerRef(gData, activeTicket, inv);
    if (!isTicketSellerOrAdmin(member, sellerRef, gData)) {
      await interaction.reply({
        content: 'Hanya Penanggung Jawab produk atau Admin yang dapat menyetujui (ACC) produk/pembayaran ini.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    if (!inv) {
      await interaction.reply({ content: 'Data invoice/produk tidak ditemukan.', flags: MessageFlags.Ephemeral });
      return;
    }
    if (inv.status === 'paid' || invoiceApproveInFlight.has(inv.id)) {
      await interaction.reply({ content: `Produk **#${inv.ticketCode}** sudah pernah di-ACC sebelumnya.`, flags: MessageFlags.Ephemeral });
      return;
    }
    if (inv.status === 'denied') {
      await interaction.reply({ content: 'Transaksi ini sudah ditolak. Buat invoice baru jika ingin ACC ulang.', flags: MessageFlags.Ephemeral });
      return;
    }

    invoiceApproveInFlight.add(inv.id);
    try {
      const accClaim = await deferPublicClaim(interaction);
      if (accClaim === 'claimed_by_other') {
        return;
      }
      const result = await approveInvoicePayment({
        client,
        guild,
        store,
        gData,
        channel: interaction.channel as unknown as {
          id: string;
          isTextBased: () => boolean;
          messages?: { fetch: (id: string) => Promise<{ edit: (payload: Record<string, unknown>) => Promise<unknown> }> };
        } | null,
        inv,
        approverId: interaction.user.id,
        approverTag: interaction.user.tag,
        isSellerOnly: !isBotAdmin(member, gData),
        ctx,
      });
      await replyOrEditSafe(
        interaction,
        {
          content: result.content,
          components: [result.closeRow],
          allowedMentions: { users: inv.buyerId ? [inv.buyerId] : [], parse: [] },
        },
        accClaim === 'deferred'
      );
      await sendVouchPromptIfNeeded(interaction.channel, gData, inv, { botUserId: client.user?.id });
    } finally {
      invoiceApproveInFlight.delete(inv.id);
    }
    return;
  }

  if (
    interaction.customId.startsWith('vienna_qris_submit:') ||
    interaction.customId.startsWith('payment:proof:')
  ) {
    const parts = interaction.customId.split(':');
    const invoiceId = parts[parts.length - 1] ?? '';
    const isLegacyProof = interaction.customId.startsWith('payment:proof:');
    const inv = isLegacyProof
      ? gData.invoices.find((i) => i.id === invoiceId)
      : findInvoiceForChannelInteraction(gData, invoiceId, interaction.channelId, ['unpaid', 'pending']);
    if (!inv) {
      await interaction.reply({
        content: isLegacyProof
          ? 'Invoice ini sudah diproses atau tidak tersedia.'
          : 'Data invoice tidak ditemukan di tiket ini.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    if (inv.status === 'paid') {
      await interaction.reply({ content: `Pembayaran **#${inv.ticketCode}** sudah di-ACC sebelumnya.`, flags: MessageFlags.Ephemeral });
      return;
    }
    if (inv.status === 'pending') {
      await interaction.reply({ content: `Bukti pembayaran **#${inv.ticketCode}** sudah terkirim dan sedang menunggu ACC Penanggung Jawab / Admin.`, flags: MessageFlags.Ephemeral });
      return;
    }
    if (inv.status === 'denied') {
      await interaction.reply({ content: 'Transaksi ini sudah ditolak. Silakan hubungi Penanggung Jawab / Admin untuk invoice baru.', flags: MessageFlags.Ephemeral });
      return;
    }

    const activeTicket = gData.activeTickets.find(
      (t) => t.channelId === interaction.channelId || t.code === inv.ticketCode
    );
    const sellerRef = getEffectiveSellerRef(gData, activeTicket, inv);
    const isBuyerOwner =
      !inv.buyerId ||
      inv.buyerId === interaction.user.id ||
      activeTicket?.userId === interaction.user.id;
    const isVerifiedMember =
      (Boolean(gData.verify.verifyRoleId) && memberHasRole(member, gData.verify.verifyRoleId)) ||
      (Boolean(gData.ticket.memberRoleId) && memberHasRole(member, gData.ticket.memberRoleId));
    const isStaff = isTicketSellerOrAdmin(member, sellerRef, gData);
    if (!isBuyerOwner && !isStaff && !isVerifiedMember) {
      await interaction.reply({ content: 'Tombol kirim bukti pembayaran ini hanya untuk pembeli pemilik tiket, role Member, Penanggung Jawab, atau Admin.', flags: MessageFlags.Ephemeral });
      return;
    }
    if (inv.buyerId && inv.buyerId !== interaction.user.id && !isStaff) {
      await interaction.reply({ content: 'Invoice pada tiket Purchase ini terkunci untuk pemilik tiket.', flags: MessageFlags.Ephemeral });
      return;
    }

    const claim = await deferEphemeralClaim(interaction);
    if (claim === 'claimed_by_other') {
      return;
    }
    const deferred = claim === 'deferred';

    // If the buyer already uploaded a proof image right before clicking Submit Payment Proof, attach it immediately.
    const ch = interaction.channel as unknown as {
      send?: (payload: Record<string, unknown>) => Promise<{ id: string }>;
      messages?: {
        fetch?: (opts: { limit: number }) => Promise<{
          values: () => IterableIterator<{
            id: string;
            author?: { id?: string };
            createdTimestamp?: number;
            attachments?: Map<string, { url: string; name: string; contentType?: string | null }>;
          }>;
        }>;
      };
    } | null;
    if (ch && typeof ch.send === 'function' && typeof ch.messages?.fetch === 'function') {
      try {
        const recent = await ch.messages.fetch({ limit: 8 });
        const priorProofMsg = Array.from(recent.values()).find((m) => {
          if (m.author?.id !== interaction.user.id) return false;
          if (!m.attachments || m.attachments.size === 0) return false;
          return Array.from(m.attachments.values()).some(
            (att) => att.contentType?.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(att.name)
          );
        });
        const priorAtt = priorProofMsg?.attachments
          ? Array.from(priorProofMsg.attachments.values()).find(
              (att) => att.contentType?.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(att.name)
            )
          : undefined;
        if (priorAtt) {
          await submitProofImageForInvoice({
            store,
            inv,
            submitterId: interaction.user.id,
            submitterTag: interaction.user.tag,
            proofUrl: priorAtt.url,
            channel: ch as unknown as ProofChannelLike,
            botUserId: client.user?.id,
            triggerMessageId: priorProofMsg?.id,
            replyFn: (payload) => ch.send!(payload as unknown as Record<string, unknown>),
            ctx,
          });
          await replyOrEditSafe(
            interaction,
            {
              content: `✅ Bukti pembayaran **#${inv.ticketCode}** berhasil dikirim dan menunggu tombol **ACC Produk** dari Penanggung Jawab / Admin.`,
              flags: MessageFlags.Ephemeral,
            },
            deferred
          );
          return;
        }
      } catch {
        // Fallback to waiting for the next image upload
      }
    }

    pendingProofUploads.set(`${interaction.channelId}:${interaction.user.id}`, {
      invoiceId: inv.id,
      guildId: guild.id,
      channelId: interaction.channelId,
      userId: interaction.user.id,
    });
    await replyOrEditSafe(
      interaction,
      {
        content: 'Silakan kirim **gambar bukti transfer QRIS** langsung di channel ini sekarang (tanpa batas waktu).',
        flags: MessageFlags.Ephemeral,
      },
      deferred
    );
    return;
  }

  if (
    interaction.customId.startsWith('vienna_qris_deny:') ||
    interaction.customId.startsWith('payment:deny:')
  ) {
    const parts = interaction.customId.split(':');
    const invoiceId = parts[parts.length - 1] ?? '';
    const inv = findInvoiceForChannelInteraction(gData, invoiceId, interaction.channelId, ['pending']);
    const activeTicket = gData.activeTickets.find((t) => t.channelId === interaction.channelId || (inv && t.code === inv.ticketCode));
    const sellerRef = getEffectiveSellerRef(gData, activeTicket, inv);
    if (!isTicketSellerOrAdmin(member, sellerRef, gData)) {
      await interaction.reply({ content: 'Hanya Penanggung Jawab produk atau Admin yang dapat menolak pembayaran.', flags: MessageFlags.Ephemeral });
      return;
    }
    if (!inv || inv.status !== 'pending') {
      await interaction.reply({ content: 'Transaksi tidak berstatus pending.', flags: MessageFlags.Ephemeral });
      return;
    }
    inv.status = 'denied';
    inv.updatedAt = Date.now();
    saveStore(store);

    await interaction.update({
      embeds: [
        new EmbedBuilder()
          .setColor(0xdc2626)
          .setTitle(`Pembayaran Ditolak • #${inv.ticketCode}`)
          .setDescription(`Ditolak oleh <@${interaction.user.id}>. Silakan buat invoice baru jika diperlukan.`),
      ],
      components: [],
    });
    ctx.pushLog('payment', `Pembayaran #${inv.ticketCode} ditolak`, interaction.user.tag);
    return;
  }

  if (interaction.customId.startsWith('vienna_ticket_wizard_finish:')) {
    const wizardId = interaction.customId.split(':')[1];
    const draft = ticketWizards.get(wizardId);
    if (!draft || draft.userId !== interaction.user.id || Date.now() > draft.expiresAt) {
      await interaction.reply({ content: 'Sesi wizard setup tiket kedaluwarsa. Jalankan `/set ticket` lagi.', flags: MessageFlags.Ephemeral });
      return;
    }
    const ch = guild.channels.cache.get(draft.panelChannelId);
    if (!ch || !ch.isTextBased()) {
      await interaction.reply({ content: 'Channel panel tiket tidak ditemukan.', flags: MessageFlags.Ephemeral });
      return;
    }
    gData.ticket = {
      ...gData.ticket,
      panelChannelId: draft.panelChannelId,
      panelTitle: draft.panelTitle,
      panelDescription: draft.panelDescription,
      purchaseCategoryId: draft.purchaseCategoryId,
      reportCategoryId: draft.reportCategoryId,
      questionCategoryId: draft.questionCategoryId,
      memberRoleId: draft.memberRoleId,
      purchaseLogChannelId: draft.purchaseLogChannelId,
    };

    const payload = await buildTicketPanelPayload(client, guild, gData, {
      dashboardUrl: store.bridgeConfig?.vercelAppUrl,
    });
    let updatedExisting = false;
    if (gData.ticket.panelMessageId) {
      try {
        const prevMsg = await ch.messages.fetch(gData.ticket.panelMessageId);
        if (!prevMsg.embeds.length && !prevMsg.content) {
          await prevMsg.edit({ ...payload, attachments: [] });
          updatedExisting = true;
        }
      } catch {
        updatedExisting = false;
      }
    }
    if (!updatedExisting) {
      const sent = await ch.send(payload);
      gData.ticket.panelMessageId = sent.id;
    }
    saveStore(store);
    ticketWizards.delete(wizardId);
    ctx.pushLog('ticket', `Panel tiket ${updatedExisting ? 'diperbarui' : 'dipasang'} di #${ch.name}`, interaction.user.tag);
    await interaction.update({
      content: `Setup tiket selesai! Panel aktif di <#${ch.id}>.`,
      components: [],
    });
    return;
  }

  if (interaction.customId.startsWith('vienna_preview_send:')) {
    const draftId = interaction.customId.split(':')[1];
    const draft = previewDrafts.get(draftId);
    if (!draft || draft.userId !== interaction.user.id || Date.now() > draft.expiresAt) {
      await interaction.reply({ content: 'Pratinjau sudah kedaluwarsa atau bukan milik Anda.', flags: MessageFlags.Ephemeral });
      return;
    }
    const ch =
      guild.channels.cache.get(draft.channelId) ??
      (await guild.channels.fetch(draft.channelId).catch(() => null));
    if (!ch || !ch.isTextBased()) {
      await interaction.reply({ content: 'Channel tujuan tidak ditemukan.', flags: MessageFlags.Ephemeral });
      return;
    }

    const canDeferUpdate = typeof (interaction as unknown as { deferUpdate?: unknown }).deferUpdate === 'function';
    if (canDeferUpdate) {
      await (interaction as unknown as { deferUpdate: () => Promise<unknown> }).deferUpdate().catch(() => undefined);
    }

    const files: AttachmentBuilder[] = [];
    let resolvedMediaUrl = draft.resolvedImageUrl;
    if (draft.resolvedImageUrl) {
      const att = await fetchCachedImageAttachment(
        draft.resolvedImageUrl,
        `${draft.kind}-${guild.id}-${draftId}`,
        `${draft.kind}-banner`
      );
      if (att) {
        files.push(att);
        resolvedMediaUrl = `attachment://${att.name}`;
      }
    }

    if (draft.kind === 'pricelist') {
      const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId('vienna_pricelist_buy')
          .setLabel('Buy')
          .setEmoji('🛒')
          .setStyle(ButtonStyle.Secondary)
      );
      const card = buildTextContainer({
        description: draft.description,
        imageUrl: resolvedMediaUrl,
        imageDescription: 'Banner pricelist',
        imageFirst: true,
        footer: 'Powered by Guard Sistem Linux Store • Support Server',
        actionRows: [row],
      });
      await ch.send({
        components: [card],
        files,
        flags: MessageFlags.IsComponentsV2,
        allowedMentions: { parse: [] },
      });
    } else {
      const card = buildTextContainer({
        title: draft.title || undefined,
        description: draft.description || undefined,
        accentColor: parseHexColor(draft.accentColor, 0xc9a45c),
        imageUrl: resolvedMediaUrl,
        imageDescription: 'Gambar pengumuman',
        footer: draft.footer || null,
      });
      await ch.send({
        components: [card],
        files,
        flags: MessageFlags.IsComponentsV2,
        allowedMentions: { parse: [] },
      });
    }

    previewDrafts.delete(draftId);
    const donePayload = {
      components: [buildTextContainer({ description: `Kartu berhasil dikirim ke <#${ch.id}>.` })],
      flags: MessageFlags.IsComponentsV2 as const,
    };
    if (canDeferUpdate && interaction.deferred) {
      await interaction.editReply({ components: donePayload.components });
    } else {
      await interaction.update(donePayload);
    }
    return;
  }

  if (interaction.customId.startsWith('vienna_preview_cancel:')) {
    const draftId = interaction.customId.split(':')[1];
    const draft = previewDrafts.get(draftId);
    if (!draft || draft.userId !== interaction.user.id) {
      await interaction.reply({ content: 'Hanya pembuat pratinjau yang dapat membatalkan.', flags: MessageFlags.Ephemeral });
      return;
    }
    previewDrafts.delete(draftId);
    await interaction.update({
      components: [buildTextContainer({ description: 'Dibatalkan.' })],
      flags: MessageFlags.IsComponentsV2,
    });
    return;
  }

  if (interaction.customId.startsWith('vienna_preview_edit:')) {
    const draftId = interaction.customId.split(':')[1];
    const draft = previewDrafts.get(draftId);
    if (!draft || draft.userId !== interaction.user.id || Date.now() > draft.expiresAt) {
      await interaction.reply({ content: 'Pratinjau sudah kedaluwarsa.', flags: MessageFlags.Ephemeral });
      return;
    }
    if (draft.kind === 'pricelist') {
      const modal = new ModalBuilder()
        .setCustomId(`vienna_pricelist_modal:${draft.channelId}`)
        .setTitle('Edit Kartu Pricelist');
      modal.addComponents(
        new ActionRowBuilder<TextInputBuilder>().addComponents(
          new TextInputBuilder()
            .setCustomId('image_url')
            .setLabel('URL Gambar HTTPS / Pinterest (opsional)')
            .setStyle(TextInputStyle.Short)
            .setValue(draft.imageInput)
            .setRequired(false)
        ),
        new ActionRowBuilder<TextInputBuilder>().addComponents(
          new TextInputBuilder()
            .setCustomId('description')
            .setLabel('Deskripsi Pricelist')
            .setStyle(TextInputStyle.Paragraph)
            .setValue(draft.description)
            .setRequired(true)
        )
      );
      await interaction.showModal(modal);
    } else {
      const modal = new ModalBuilder()
        .setCustomId(`vienna_announce_modal:${draft.channelId}`)
        .setTitle('Edit Announcement');
      modal.addComponents(
        new ActionRowBuilder<TextInputBuilder>().addComponents(
          new TextInputBuilder().setCustomId('title').setLabel('Judul (opsional)').setStyle(TextInputStyle.Short).setValue(draft.title).setRequired(false)
        ),
        new ActionRowBuilder<TextInputBuilder>().addComponents(
          new TextInputBuilder().setCustomId('description').setLabel('Deskripsi').setStyle(TextInputStyle.Paragraph).setValue(draft.description).setRequired(false)
        ),
        new ActionRowBuilder<TextInputBuilder>().addComponents(
          new TextInputBuilder().setCustomId('image_url').setLabel('URL Gambar HTTPS / Pinterest').setStyle(TextInputStyle.Short).setValue(draft.imageInput).setRequired(false)
        ),
        new ActionRowBuilder<TextInputBuilder>().addComponents(
          new TextInputBuilder().setCustomId('accent_color').setLabel('Warna HEX').setStyle(TextInputStyle.Short).setValue(draft.accentColor).setRequired(false)
        ),
        new ActionRowBuilder<TextInputBuilder>().addComponents(
          new TextInputBuilder().setCustomId('footer').setLabel('Footer kustom').setStyle(TextInputStyle.Short).setValue(draft.footer).setRequired(false)
        )
      );
      await interaction.showModal(modal);
    }
    return;
  }

  ctx.pushLog('error', 'Tombol tidak dikenali ditekan', `${interaction.customId} oleh ${interaction.user.tag}`);
  await interaction
    .reply({
      content: 'Tombol ini sudah tidak aktif atau belum dikenali. Jalankan `/panel ticket` untuk memperbarui panel.',
      flags: MessageFlags.Ephemeral,
    })
    .catch(() => undefined);
}

export async function handleModalSubmit(
  client: Client,
  interaction: ModalSubmitInteraction,
  ctx: RuntimeContext
): Promise<void> {
  if (!interaction.guild) return;
  const store = ctx.getStore();
  const guild = interaction.guild;
  const gData = ensureGuildData(store, guild.id);
  const member = interaction.member as GuildMember | null;

  if (interaction.customId.startsWith('vouch_modal:')) {
    const [, invoiceId = '', ratingRaw = '5'] = interaction.customId.split(':');
    const rating = Math.max(1, Math.min(5, Number.parseInt(ratingRaw, 10) || 5));
    const review = (interaction.fields.getTextInputValue('review_text') ?? '').trim().slice(0, 500);
    const inv = gData.invoices.find((i) => i.id === invoiceId);
    if (!inv || inv.status !== 'paid') {
      await interaction.reply({ content: 'Invoice tidak ditemukan atau belum di-ACC.', flags: MessageFlags.Ephemeral });
      return;
    }
    const ownerId = inv.buyerId ?? inv.submittedById;
    if (ownerId && ownerId !== interaction.user.id && !isBotAdmin(member, gData)) {
      await interaction.reply({ content: 'Form testimoni ini khusus pembeli pada tiket tersebut.', flags: MessageFlags.Ephemeral });
      return;
    }
    const already = (gData.vouches ?? []).find((v) => v.invoiceId === inv.id);
    if (already) {
      await interaction.reply({ content: 'Testimoni untuk transaksi ini sudah pernah dikirim.', flags: MessageFlags.Ephemeral });
      return;
    }
    const vouch: VouchEntry = {
      id: crypto.randomUUID().slice(0, 8),
      invoiceId: inv.id,
      ticketCode: inv.ticketCode,
      buyerId: interaction.user.id,
      buyerTag: interaction.user.tag,
      product: inv.product,
      amount: inv.amount,
      sellerName: inv.sellerName,
      sellerUserId: inv.sellerUserId,
      rating,
      review,
      channelId: interaction.channelId ?? undefined,
      createdAt: Date.now(),
    };
    gData.vouches = [vouch, ...(gData.vouches ?? [])].slice(0, MAX_VOUCHES_PER_GUILD);

    const vouchEmbed = buildVouchEmbed(vouch, guild.name);
    let postedChannelLabel = 'tiket ini';
    let posted = false;
    if (gData.ticket.vouchChannelId) {
      try {
        const vCh = await guild.channels.fetch(gData.ticket.vouchChannelId);
        if (vCh && vCh.isTextBased() && 'send' in vCh) {
          const sentVouch = await vCh.send({ embeds: [vouchEmbed], allowedMentions: { parse: [] } });
          vouch.channelId = vCh.id;
          if (sentVouch && typeof sentVouch === 'object' && 'id' in sentVouch) {
            vouch.messageId = String((sentVouch as { id: unknown }).id);
          }
          postedChannelLabel = `<#${vCh.id}>`;
          posted = true;
        }
      } catch (err) {
        posted = false;
        ctx.pushLog(
          'error',
          `Gagal kirim rating #${inv.ticketCode} ke channel feedback`,
          err instanceof Error ? err.message : String(err)
        );
      }
    }
    if (!posted && interaction.channel && interaction.channel.isTextBased() && 'send' in interaction.channel) {
      await interaction.channel.send({ embeds: [vouchEmbed], allowedMentions: { parse: [] } }).catch(() => undefined);
    }
    saveStore(store);

    if (interaction.message && 'edit' in interaction.message && typeof interaction.message.edit === 'function') {
      const disabledRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
        [1, 2, 3, 4, 5].map((star) =>
          new ButtonBuilder()
            .setCustomId(`vouch_done:${inv.id}:${star}`)
            .setLabel(`${star}`)
            .setEmoji('⭐')
            .setStyle(star === rating ? ButtonStyle.Success : ButtonStyle.Secondary)
            .setDisabled(true)
        )
      );
      await interaction.message.edit({ components: [disabledRow] }).catch(() => undefined);
    }

    ctx.pushLog('payment', `Testimoni baru ${rating}/5⭐ (#${inv.ticketCode})`, `${interaction.user.tag} · ${inv.product}`);
    await interaction.reply({
      content: `Terima kasih atas testimoni **${rating}/5 ⭐** kamu! Ulasan sudah diposting ke ${postedChannelLabel}.`,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (interaction.customId === 'vienna_verify_modal') {
    const rawNickname = interaction.fields.getTextInputValue('nickname').trim();
    if (!rawNickname) {
      await interaction.reply({ content: 'Nama panggilan tidak boleh kosong.', flags: MessageFlags.Ephemeral });
      return;
    }
    if (rawNickname.length > 32) {
      await interaction.reply({ content: 'Nama server maksimal 32 karakter.', flags: MessageFlags.Ephemeral });
      return;
    }
    const nickname = rawNickname;
    if (!member || !gData.verify.verifyRoleId) {
      await interaction.reply({ content: 'Konfigurasi verifikasi belum lengkap.', flags: MessageFlags.Ephemeral });
      return;
    }

    const prevNickname = member.nickname ?? null;
    try {
      await member.setNickname(nickname, 'Verifikasi member Guard Sistem Linux Store');
    } catch {
      await interaction.reply({
        content: 'Gagal mengubah nickname. Pastikan role bot lebih tinggi dan memiliki izin Manage Nicknames.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    try {
      await member.roles.add(gData.verify.verifyRoleId, 'Verifikasi member Guard Sistem Linux Store');
    } catch {
      await member.setNickname(prevNickname, 'Rollback nickname verifikasi').catch(() => undefined);
      await interaction.reply({
        content: 'Role verifikasi gagal diberikan (nickname dikembalikan). Pastikan role bot berada di atas role verifikasi.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const now = Date.now();
    gData.verifyRecords[member.id] = {
      userId: member.id,
      chosenName: nickname,
      verifiedAt: now,
      lastNameChangeAt: now,
      leftAt: null,
    };
    saveStore(store);

    const bannerUrl = gData.verifyBannerUrl || (process.env.VERIFY_BANNER_URL ?? '').trim();
    const files: AttachmentBuilder[] = [];
    let bannerAttachmentUrl: string | null = null;
    if (bannerUrl) {
      const att = await fetchCachedImageAttachment(bannerUrl, `verify-${guild.id}`, 'verify-banner');
      if (att) {
        files.push(att);
        bannerAttachmentUrl = `attachment://${att.name}`;
      }
    }

    const card = buildVerifyContainer({
      bannerUrl: bannerAttachmentUrl,
      avatarUrl: interaction.user.displayAvatarURL({ extension: 'png', size: 256 }),
      roleId: gData.verify.verifyRoleId,
      memberId: member.id,
      memberUsername: member.user.username,
      serverNickname: nickname,
      isSuccess: true,
    });
    await interaction.reply({
      components: [card],
      flags: MessageFlags.IsComponentsV2,
      files,
      allowedMentions: { users: [member.id], roles: [gData.verify.verifyRoleId], parse: [] },
    });
    ctx.pushLog('verify', `${interaction.user.tag} terverifikasi`, `Nickname: ${nickname}`);
    return;
  }

  if (interaction.customId.startsWith('vienna_inviter_modal:')) {
    const channelId = interaction.customId.split(':')[1];
    const template = interaction.fields.getTextInputValue('template');
    const res = resolveCustomEmojiShortcodes(template, client, guild);
    if (res.unresolved.length > 0) {
      await interaction.reply({
        content: `Shortcode emoji tidak dikenali: ${res.unresolved.join(', ')}.`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    gData.inviterChannelId = channelId;
    gData.inviterTemplate = res.text;
    saveStore(store);
    await interaction.reply({
      content: `Template inviter disimpan untuk channel <#${channelId}>.`,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (interaction.customId.startsWith('vienna_ticket_modal:')) {
    const wizardId = interaction.customId.split(':')[1];
    const draft = ticketWizards.get(wizardId);
    if (!draft || draft.userId !== interaction.user.id) {
      await interaction.reply({ content: 'Sesi wizard tidak ditemukan.', flags: MessageFlags.Ephemeral });
      return;
    }
    const titleRes = resolveCustomEmojiShortcodes(interaction.fields.getTextInputValue('panel_title'), client, guild);
    const descRes = resolveCustomEmojiShortcodes(interaction.fields.getTextInputValue('panel_desc'), client, guild);
    if (titleRes.unresolved.length > 0 || descRes.unresolved.length > 0) {
      await interaction.reply({
        content: `Shortcode emoji tidak ditemukan: ${[...titleRes.unresolved, ...descRes.unresolved].join(', ')}`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    draft.panelTitle = titleRes.text;
    draft.panelDescription = descRes.text;
    draft.expiresAt = Date.now() + 10 * 60_000;

    const rows = [
      new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(
        new ChannelSelectMenuBuilder()
          .setCustomId(`vienna_tw_cat_purchase:${wizardId}`)
          .setPlaceholder('Pilih Kategori Tiket BUY')
          .setChannelTypes(ChannelType.GuildCategory)
      ),
      new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(
        new ChannelSelectMenuBuilder()
          .setCustomId(`vienna_tw_cat_report:${wizardId}`)
          .setPlaceholder('Pilih Kategori Tiket REPORT')
          .setChannelTypes(ChannelType.GuildCategory)
      ),
      new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(
        new ChannelSelectMenuBuilder()
          .setCustomId(`vienna_tw_cat_question:${wizardId}`)
          .setPlaceholder('Pilih Kategori Tiket ASK')
          .setChannelTypes(ChannelType.GuildCategory)
      ),
      new ActionRowBuilder<RoleSelectMenuBuilder>().addComponents(
        new RoleSelectMenuBuilder()
          .setCustomId(`vienna_tw_member_role:${wizardId}`)
          .setPlaceholder('Pilih Role Member (limit 1 tiket aktif)')
      ),
      new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(
        new ChannelSelectMenuBuilder()
          .setCustomId(`vienna_tw_log_ch:${wizardId}`)
          .setPlaceholder('Pilih Channel Purchase Log')
          .setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
      ),
    ];

    const finishRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(`vienna_ticket_wizard_finish:${wizardId}`)
        .setLabel('Terbitkan Panel Tiket')
        .setStyle(ButtonStyle.Success)
    );

    await interaction.reply({
      content: 'Langkah 2/2: Pilih kategori tiket, Member role, dan channel Purchase Log di bawah (opsional jika sudah terisi), lalu klik **Terbitkan Panel Tiket**.',
      components: [...rows.slice(0, 4), finishRow],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (interaction.customId === 'vienna_edit_pesan_payment_modal') {
    const title = interaction.fields.getTextInputValue('title').trim();
    const body = interaction.fields.getTextInputValue('body').trim();
    const footer = interaction.fields.getTextInputValue('footer').trim();
    store.settings.paymentLogTitleTemplate = title;
    store.settings.paymentLogBodyTemplate = body;
    store.settings.paymentLogFooterTemplate = footer;
    saveStore(store);
    await interaction.reply({
      content: 'Template **Payment Log** berhasil diperbarui untuk transaksi baru.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (interaction.customId.startsWith('vienna_qris_modal:')) {
    const rawProduct = interaction.fields.getTextInputValue('product').trim();
    const rawPrice = interaction.fields.getTextInputValue('price').replace(/[^\d]/g, '');
    const amount = Number.parseInt(rawPrice, 10);
    if (!rawProduct || Number.isNaN(amount) || amount <= 0) {
      await interaction.reply({ content: 'Nama produk dan nominal harga angka (>0) wajib diisi.', flags: MessageFlags.Ephemeral });
      return;
    }

    const resProduct = resolveCustomEmojiShortcodes(rawProduct, client, guild);
    if (resProduct.unresolved.length > 0) {
      await interaction.reply({
        content: `Shortcode emoji tidak ditemukan: ${resProduct.unresolved.join(', ')}`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const activeTicket = gData.activeTickets.find((t) => t.channelId === interaction.channelId);
    const ticketCode = activeTicket?.code ?? generateTicketCode(gData.usedTicketCodes);
    if (!activeTicket) gData.usedTicketCodes.push(ticketCode);

    const invoiceId = crypto.randomUUID().slice(0, 8);
    const existingPlaceholder = gData.invoices.find(
      (i) =>
        i.channelId === interaction.channelId &&
        i.status === 'unpaid' &&
        (i.amount === 0 || i.product.startsWith('Order Tiket #'))
    );
    const draftInv: QrisInvoice = existingPlaceholder
      ? {
          ...existingPlaceholder,
          id: invoiceId,
          product: resProduct.text,
          amount,
          ...(activeTicket?.productId && !existingPlaceholder.productId ? { productId: activeTicket.productId } : {}),
          ...(activeTicket?.productCode && !existingPlaceholder.productCode ? { productCode: activeTicket.productCode } : {}),
          updatedAt: Date.now(),
        }
      : {
          id: invoiceId,
          ticketCode,
          channelId: interaction.channelId!,
          invoiceMessageId: '',
          reviewMessageId: null,
          buyerId: activeTicket?.type === 'purchase' ? activeTicket.userId : null,
          submittedById: null,
          product: resProduct.text,
          amount,
          proofUrl: null,
          ...(activeTicket?.productId ? { productId: activeTicket.productId } : {}),
          ...(activeTicket?.productCode ? { productCode: activeTicket.productCode } : {}),
          ...(activeTicket?.sellerName ? { sellerName: activeTicket.sellerName } : {}),
          ...(activeTicket?.sellerUserId ? { sellerUserId: activeTicket.sellerUserId } : {}),
          status: 'unpaid',
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };

    const { card, files } = await buildQrisCardMessagePayload({
      guild,
      gData,
      invoice: draftInv,
      activeTicket,
    });

    const sent = await interaction.reply({
      components: [card],
      files,
      flags: MessageFlags.IsComponentsV2,
      allowedMentions: { parse: [] },
      fetchReply: true,
    });
    draftInv.invoiceMessageId = sent.id;
    if (existingPlaceholder) {
      Object.assign(existingPlaceholder, draftInv);
    } else {
      gData.invoices.unshift(draftInv);
    }
    saveStore(store);
    ctx.pushLog('payment', `Invoice QRIS #${ticketCode} dibuat`, `${resProduct.text} · ${formatRupiah(amount)}`);
    return;
  }

  if (interaction.customId.startsWith('vienna_announce_modal:')) {
    const channelId = interaction.customId.split(':')[1];
    const title = interaction.fields.getTextInputValue('title').trim();
    const description = interaction.fields.getTextInputValue('description').trim();
    const imageInput = interaction.fields.getTextInputValue('image_url').trim();
    const rawColor = interaction.fields.getTextInputValue('accent_color').trim();
    const footer = interaction.fields.getTextInputValue('footer').trim();

    if (rawColor && !/^#[0-9a-fA-F]{6}$/.test(rawColor)) {
      await interaction.reply({
        components: [buildTextContainer({ description: 'Kode warna tidak valid. Gunakan format HEX seperti `#C9A45C`.' })],
        flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral,
      });
      return;
    }
    const accentColor = rawColor || '#C9A45C';

    if (!title && !description && !imageInput) {
      await interaction.reply({
        components: [buildTextContainer({ description: 'Minimal satu dari judul, deskripsi, atau gambar harus diisi.' })],
        flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral,
      });
      return;
    }

    const imgRes = await resolveImageOrPinterestUrl(imageInput);
    if (!imgRes.ok) {
      await interaction.reply({
        components: [buildTextContainer({ description: imgRes.error ?? 'URL gambar tidak valid.' })],
        flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral,
      });
      return;
    }

    const draftId = crypto.randomUUID().slice(0, 8);
    previewDrafts.set(draftId, {
      kind: 'announcement',
      userId: interaction.user.id,
      guildId: guild.id,
      channelId,
      title: resolveCustomEmojiShortcodes(title, client, guild).text,
      description: resolveCustomEmojiShortcodes(description, client, guild).text,
      imageInput,
      resolvedImageUrl: imgRes.imageUrl,
      sourceUrl: imgRes.sourceUrl,
      accentColor,
      footer,
      expiresAt: Date.now() + 10 * 60_000,
    });

    const draft = previewDrafts.get(draftId)!;
    const btnRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId(`vienna_preview_send:${draftId}`).setLabel('Kirim').setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId(`vienna_preview_edit:${draftId}`).setLabel('Edit').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId(`vienna_preview_cancel:${draftId}`).setLabel('Batal').setStyle(ButtonStyle.Danger)
    );

    const previewCard = buildTextContainer({
      title: draft.title || undefined,
      description: draft.description || undefined,
      accentColor: parseHexColor(draft.accentColor, 0xc9a45c),
      imageUrl: draft.resolvedImageUrl,
      imageDescription: 'Gambar pengumuman',
      footer: draft.footer || null,
      actionRows: [btnRow],
    });

    await interaction.reply({
      components: [previewCard],
      flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral,
    });
    return;
  }

  if (interaction.customId.startsWith('vienna_pricelist_modal:')) {
    const channelId = interaction.customId.split(':')[1];
    const imageInput = interaction.fields.getTextInputValue('image_url').trim();
    const description = interaction.fields.getTextInputValue('description').trim();

    const imgRes = await resolveImageOrPinterestUrl(imageInput);
    if (!imgRes.ok) {
      await interaction.reply({ content: imgRes.error ?? 'URL gambar tidak valid.', flags: MessageFlags.Ephemeral });
      return;
    }

    const descRes = resolveCustomEmojiShortcodes(description, client, guild);
    if (descRes.unresolved.length > 0) {
      await interaction.reply({
        content: `Shortcode emoji tidak ditemukan: ${descRes.unresolved.join(', ')}`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const draftId = crypto.randomUUID().slice(0, 8);
    previewDrafts.set(draftId, {
      kind: 'pricelist',
      userId: interaction.user.id,
      guildId: guild.id,
      channelId,
      title: '',
      description: descRes.text,
      imageInput,
      resolvedImageUrl: imgRes.imageUrl,
      sourceUrl: imgRes.sourceUrl,
      accentColor: '#4F46E5',
      footer: 'Powered by Guard Sistem Linux Store • Support Server',
      expiresAt: Date.now() + 10 * 60_000,
    });

    const btnRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId(`vienna_preview_send:${draftId}`).setLabel('Kirim').setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId(`vienna_preview_edit:${draftId}`).setLabel('Edit').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId(`vienna_preview_cancel:${draftId}`).setLabel('Batal').setStyle(ButtonStyle.Danger)
    );

    const previewCard = buildTextContainer({
      description: descRes.text,
      imageUrl: imgRes.imageUrl,
      imageDescription: 'Banner pricelist',
      imageFirst: true,
      footer: 'Powered by Guard Sistem Linux Store • Support Server',
      actionRows: [btnRow],
    });

    await interaction.reply({
      components: [previewCard],
      flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral,
    });
  }
}

async function handleChannelSelect(
  _client: Client,
  interaction: ChannelSelectMenuInteraction,
  _ctx: RuntimeContext
): Promise<void> {
  const [prefix, wizardId] = interaction.customId.split(':');
  const draft = ticketWizards.get(wizardId);
  if (!draft || draft.userId !== interaction.user.id) {
    await interaction.reply({ content: 'Sesi setup tidak ditemukan.', flags: MessageFlags.Ephemeral });
    return;
  }
  const selectedId = interaction.values[0] ?? '';
  if (prefix === 'vienna_tw_cat_purchase') draft.purchaseCategoryId = selectedId;
  if (prefix === 'vienna_tw_cat_report') draft.reportCategoryId = selectedId;
  if (prefix === 'vienna_tw_cat_question') draft.questionCategoryId = selectedId;
  if (prefix === 'vienna_tw_log_ch') draft.purchaseLogChannelId = selectedId;
  draft.expiresAt = Date.now() + 10 * 60_000;
  await interaction.deferUpdate();
}

async function handleRoleSelect(
  interaction: RoleSelectMenuInteraction,
  _ctx: RuntimeContext
): Promise<void> {
  const [prefix, wizardId] = interaction.customId.split(':');
  const draft = ticketWizards.get(wizardId);
  if (!draft || draft.userId !== interaction.user.id) {
    await interaction.reply({ content: 'Sesi setup tidak ditemukan.', flags: MessageFlags.Ephemeral });
    return;
  }
  if (prefix === 'vienna_tw_member_role') {
    draft.memberRoleId = interaction.values[0] ?? '';
  }
  draft.expiresAt = Date.now() + 10 * 60_000;
  await interaction.deferUpdate();
}

export async function handleStringSelect(
  interaction: StringSelectMenuInteraction,
  ctx: RuntimeContext
): Promise<void> {
  if (
    (interaction.customId === 'vienna_panel_product_select' ||
      interaction.customId === 'vienna_panel_promo_select') &&
    interaction.guild
  ) {
    const store = ctx.getStore();
    const gData = ensureGuildData(store, interaction.guild.id);
    const value = interaction.values[0] ?? '';

    if (interaction.customId === 'vienna_panel_product_select') {
      const prod = gData.products.find((p) => p.id === value);
      if (!prod) {
        await interaction.reply({
          content: 'Produk tidak ditemukan di katalog saat ini.',
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const draft = setPanelOrderDraft(interaction.guild.id, interaction.user.id, {
        productId: prod.id,
      });
      let promoNote = '';
      let estimated = prod.price;
      if (draft.promoCode) {
        const promoObj = (gData.promoCodes ?? []).find((p) => p.code === draft.promoCode);
        if (promoObj) {
          const fakeInv: QrisInvoice = {
            id: 'preview',
            ticketCode: 'PREVIEW',
            channelId: interaction.channelId ?? '',
            invoiceMessageId: '',
            reviewMessageId: null,
            buyerId: interaction.user.id,
            submittedById: null,
            product: prod.name,
            amount: prod.price,
            proofUrl: null,
            status: 'unpaid',
            createdAt: Date.now(),
            updatedAt: Date.now(),
          };
          const evalRes = evaluatePromoForInvoice(promoObj, fakeInv);
          if (evalRes.ok) {
            estimated = evalRes.finalAmount;
            promoNote = `\n• Voucher **\`${promoObj.code}\`**: -${formatRupiah(evalRes.discountAmount)}`;
          } else {
            promoNote = `\n• Voucher **\`${promoObj.code}\`**: ${evalRes.reason}`;
          }
        }
      }
      await interaction.reply({
        content: `🛒 Paket dipilih: **${prod.name}** (\`${prod.code}\`)\n• Harga: **${formatRupiah(prod.price)}**${promoNote}\n• Estimasi total: **${formatRupiah(estimated)}**\n\nKlik tombol **🎫 Buka Tiket Order** di atas untuk membuka tiket privat.`,
        flags: MessageFlags.Ephemeral,
        allowedMentions: { parse: [] },
      });
      return;
    }

    const promoCode = value === 'none' ? undefined : normalizePromoCode(value);
    const draft = setPanelOrderDraft(interaction.guild.id, interaction.user.id, {
      promoCode,
    });
    if (!promoCode) {
      await interaction.reply({
        content: '🏷️ Pilihan voucher direset (tanpa kode promo). Klik **🎫 Buka Tiket Order** untuk melanjutkan.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    const selectedProd = draft.productId
      ? gData.products.find((p) => p.id === draft.productId)
      : null;
    if (selectedProd) {
      const promoObj = (gData.promoCodes ?? []).find((p) => p.code === promoCode);
      if (!promoObj) {
        await interaction.reply({
          content: `⚠️ Voucher **\`${promoCode}\`** tidak ditemukan.`,
          flags: MessageFlags.Ephemeral,
          allowedMentions: { parse: [] },
        });
        return;
      }
      const fakeInv: QrisInvoice = {
        id: 'preview',
        ticketCode: 'PREVIEW',
        channelId: interaction.channelId ?? '',
        invoiceMessageId: '',
        reviewMessageId: null,
        buyerId: interaction.user.id,
        submittedById: null,
        product: selectedProd.name,
        amount: selectedProd.price,
        proofUrl: null,
        status: 'unpaid',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      const evalRes = evaluatePromoForInvoice(promoObj, fakeInv);
      if (evalRes.ok) {
        await interaction.reply({
          content: `🏷️ Voucher **\`${promoObj.code}\`** siap dipakai (**-${formatRupiah(evalRes.discountAmount)}**)\n• Paket: **${selectedProd.name}**\n• Estimasi total: **${formatRupiah(evalRes.finalAmount)}**\n\nKlik **🎫 Buka Tiket Order** di atas untuk membuka tiket dengan potongan otomatis.`,
          flags: MessageFlags.Ephemeral,
          allowedMentions: { parse: [] },
        });
        return;
      }
      await interaction.reply({
        content: `⚠️ Voucher **\`${promoObj.code}\`** belum dapat dipakai untuk **${selectedProd.name}**: ${evalRes.reason}`,
        flags: MessageFlags.Ephemeral,
        allowedMentions: { parse: [] },
      });
      return;
    }
    await interaction.reply({
      content: `🏷️ Voucher **\`${promoCode}\`** disimpan sementara. Silakan pilih paket di dropdown **Pilih Paket Robux / Produk** lalu klik **🎫 Buka Tiket Order**.`,
      flags: MessageFlags.Ephemeral,
      allowedMentions: { parse: [] },
    });
    return;
  }

  if (interaction.customId === 'level_redeem_select' && interaction.guild) {
    const store = ctx.getStore();
    const gData = ensureGuildData(store, interaction.guild.id);
    const rewardId = interaction.values[0] ?? '';
    const res = redeemShopReward({
      gData,
      userId: interaction.user.id,
      userTag: interaction.user.tag,
      rewardId,
    });
    if (!res.ok) {
      await interaction.reply({ content: `⚠️ ${res.reason}`, flags: MessageFlags.Ephemeral });
      return;
    }
    let roleStatus = '';
    if (res.roleIdToGrant) {
      const targetMember =
        (interaction.member as GuildMember | null) ??
        (await interaction.guild.members.fetch(interaction.user.id).catch(() => null));
      if (targetMember && 'roles' in targetMember && targetMember.roles && 'add' in targetMember.roles) {
        try {
          await targetMember.roles.add(res.roleIdToGrant, `Tukar poin Level: ${res.reward.name}`);
          roleStatus = `\n🏆 Role **${res.roleLabel ?? res.reward.name}** sudah ditambahkan ke akunmu!`;
        } catch {
          roleStatus = `\n⚠️ Gagal menambahkan role otomatis (cek hierarki role bot). Silakan hubungi Admin dengan bukti penukaran ini.`;
        }
      }
    }
    saveStore(store);

    const promoText = res.generatedPromo
      ? `\n🎟️ Kode Voucher Pribadi: **\`${res.generatedPromo.code}\`**\nPotongan: **${formatRupiah(res.generatedPromo.discountValue)}** (min. belanja ${formatRupiah(res.generatedPromo.minOrder)}, berlaku 14 hari, 1x pakai).\nGunakan di tiket pembelian: \`/promo pakai ${res.generatedPromo.code}\``
      : '';

    const redeemEmbed = new EmbedBuilder()
      .setColor(0x34d399)
      .setTitle(`🎁 Penukaran Poin • ${interaction.user.tag}`)
      .setDescription(
        `<@${interaction.user.id}> menukar **${res.reward.costPoints.toLocaleString('id-ID')} poin** untuk **${res.reward.name}**.\nSisa saldo: **${res.remainingPoints.toLocaleString('id-ID')} poin**.`
      )
      .setTimestamp();
    void postLevelLogEmbed(interaction.guild, gData, redeemEmbed, {
      botUserId: interaction.client?.user?.id,
    });
    ctx.pushLog('level', `Redeem poin: ${interaction.user.tag}`, res.reward.name);

    await interaction.reply({
      content: `✅ Berhasil menukar **${res.reward.name}** (-${res.reward.costPoints.toLocaleString('id-ID')} poin)!\nSisa saldo: **${res.remainingPoints.toLocaleString('id-ID')} poin**.${promoText}${roleStatus}`,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (interaction.customId === 'vienna_edit_pesan_select' && interaction.values[0] === 'payment_log') {
    const store = ctx.getStore();
    const modal = new ModalBuilder()
      .setCustomId('vienna_edit_pesan_payment_modal')
      .setTitle('Edit Template Payment Log');
    modal.addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder()
          .setCustomId('title')
          .setLabel('Judul ({store}, {ticket})')
          .setStyle(TextInputStyle.Short)
          .setValue(store.settings.paymentLogTitleTemplate)
          .setRequired(true)
      ),
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder()
          .setCustomId('body')
          .setLabel('Isi ({user}, {product}, {amount}, {date})')
          .setStyle(TextInputStyle.Paragraph)
          .setValue(store.settings.paymentLogBodyTemplate)
          .setRequired(true)
      ),
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder()
          .setCustomId('footer')
          .setLabel('Footer')
          .setStyle(TextInputStyle.Short)
          .setValue(store.settings.paymentLogFooterTemplate)
          .setRequired(true)
      )
    );
    await interaction.showModal(modal);
    return;
  }

  if (interaction.customId.startsWith('vienna_ticket_product_select:') && interaction.guild) {
    const store = ctx.getStore();
    const gData = ensureGuildData(store, interaction.guild.id);
    const productId = interaction.values[0] ?? '';
    const prod = gData.products.find((p) => p.id === productId);
    if (!prod) {
      await interaction.reply({ content: 'Produk tidak ditemukan di katalog.', flags: MessageFlags.Ephemeral });
      return;
    }

    const ticketCode = interaction.customId.slice('vienna_ticket_product_select:'.length).trim();
    const resolvedSeller = await resolveSellerMember(interaction.guild, prod.sellerName, prod.sellerUserId);
    const activeTicket = gData.activeTickets.find(
      (t) => t.code === ticketCode || t.channelId === interaction.channelId
    );
    if (activeTicket) {
      activeTicket.productId = prod.id;
      activeTicket.productCode = prod.code;
      activeTicket.sellerName = resolvedSeller.displayName || undefined;
      activeTicket.sellerUserId = resolvedSeller.userId || undefined;
    }

    let inv = gData.invoices.find(
      (i) => i.channelId === interaction.channelId && i.status === 'unpaid'
    );
    if (!inv) {
      inv = {
        id: crypto.randomUUID().slice(0, 8),
        ticketCode,
        channelId: interaction.channelId ?? '',
        invoiceMessageId: '',
        reviewMessageId: null,
        buyerId: interaction.user.id,
        submittedById: null,
        product: `${prod.name} [${prod.code}]`,
        amount: prod.price,
        proofUrl: null,
        productId: prod.id,
        productCode: prod.code,
        sellerName: resolvedSeller.displayName || undefined,
        sellerUserId: resolvedSeller.userId || undefined,
        status: 'unpaid',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      gData.invoices.unshift(inv);
    } else {
      const productChanged = inv.productId !== prod.id || inv.productCode !== prod.code;
      inv.product = `${prod.name} [${prod.code}]`;
      inv.productId = prod.id;
      inv.productCode = prod.code;
      if (productChanged || !inv.appliedPromoCode) {
        inv.amount = prod.price;
        if (productChanged && inv.appliedPromoCode) {
          inv.appliedPromoCode = undefined;
          inv.originalAmount = undefined;
          inv.discountAmount = undefined;
        }
      }
      inv.sellerName = resolvedSeller.displayName || undefined;
      inv.sellerUserId = resolvedSeller.userId || undefined;
      inv.updatedAt = Date.now();
    }
    saveStore(store);

    if (resolvedSeller.userId && interaction.channel && 'permissionOverwrites' in interaction.channel) {
      const overwrites = interaction.channel.permissionOverwrites;
      if (overwrites && typeof overwrites.edit === 'function') {
        await overwrites
          .edit(resolvedSeller.userId, {
            ViewChannel: true,
            SendMessages: true,
            AttachFiles: true,
            EmbedLinks: true,
            ReadMessageHistory: true,
            ManageMessages: true,
          })
          .catch(() => undefined);
        if (gData.adminRoleId) {
          await overwrites
            .edit(gData.adminRoleId, {
              ViewChannel: true,
              ReadMessageHistory: true,
              SendMessages: false,
            })
            .catch(() => undefined);
        }
      }
    }

    const qrisRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(`vienna_ticket_qris:${inv.id}`)
        .setLabel('Kirim QRIS')
        .setEmoji('💳')
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId(`vienna_qris_acc:${inv.id}`)
        .setLabel('ACC Produk')
        .setEmoji('✅')
        .setStyle(ButtonStyle.Success),
      new ButtonBuilder()
        .setCustomId(`vienna_ticket_close:${inv.ticketCode}`)
        .setLabel('Close Ticket')
        .setEmoji('🔒')
        .setStyle(ButtonStyle.Danger)
    );
    const sellerLabel = formatSellerMentionOrName(resolvedSeller.displayName, resolvedSeller.userId);
    const filledFormat = [
      '**FORMAT PEMBELIAN TERPILIH**',
      `• Pembeli          : <@${interaction.user.id}>`,
      `• Kode Produk      : \`${prod.code}\``,
      `• Nama Produk      : **${prod.name}**`,
      `• Nominal          : **${formatRupiah(prod.price)}**`,
      ...(sellerLabel ? [`• Penanggung Jawab : ${sellerLabel}`] : []),
      `• Kode Tiket       : \`#${inv.ticketCode}\``,
      '',
      resolvedSeller.userId
        ? `Tiket ini sekarang terkunci untuk pembeli & penanggung jawab <@${resolvedSeller.userId}>. Ketik **qris** / **kris** atau tekan tombol **Kirim QRIS** untuk membayar.`
        : 'Data sudah masuk ke **Riwayat Invoice QRIS Manual**. Ketik **qris** / **kris** atau tekan tombol **Kirim QRIS** untuk membayar.',
    ].join('\n');

    const mentionUsers = Array.from(
      new Set([interaction.user.id, ...(resolvedSeller.userId ? [resolvedSeller.userId] : [])])
    );
    await interaction.reply({
      content: filledFormat,
      components: [qrisRow],
      allowedMentions: { users: mentionUsers, parse: [] },
    });
    ctx.pushLog(
      'ticket',
      `Produk ${prod.code}${resolvedSeller.displayName ? ` (PJ: ${resolvedSeller.displayName})` : ''} dipilih di tiket #${inv.ticketCode}`,
      formatRupiah(prod.price)
    );
  }
}

export async function handleMessageReactionAdd(
  client: Client,
  reaction: {
    partial?: boolean;
    fetch?: () => Promise<unknown>;
    emoji?: { name?: string | null };
    message?: {
      id?: string;
      channelId?: string;
      guild?: Guild | null;
      channel?: Message['channel'] | null;
      author?: { id?: string } | null;
      partial?: boolean;
      fetch?: () => Promise<{ author?: { id?: string } | null; channelId?: string; guild?: Guild | null }>;
    };
  },
  user: { id: string; tag?: string; username?: string; bot?: boolean },
  ctx: RuntimeContext
): Promise<void> {
  if (!user || user.bot) return;
  try {
    if (reaction.partial && typeof reaction.fetch === 'function') {
      await reaction.fetch().catch(() => undefined);
    }
    const msg = reaction.message;
    if (!msg?.guild) return;
    let messageAuthorId = msg.author?.id ?? null;
    if (msg.partial && !messageAuthorId && typeof msg.fetch === 'function') {
      const full = await msg.fetch().catch(() => null);
      messageAuthorId = full?.author?.id ?? null;
    }
    const store = ctx.getStore();
    const gData = ensureGuildData(store, msg.guild.id);
    const channelId = msg.channelId ?? '';
    const userTag = user.tag || user.username || user.id;
    const res = awardReactionXp({
      gData,
      channelId,
      userId: user.id,
      userTag,
      messageAuthorId,
      emojiName: reaction.emoji?.name ?? '✨',
    });
    if (!res.awarded) return;
    saveStore(store);

    if (res.leveledUp) {
      const targetMember = await msg.guild.members.fetch(user.id).catch(() => null);
      const grantedRoles = targetMember
        ? await assignEligibleLevelRoles(targetMember, gData, res.newLevel)
        : [];
      if (grantedRoles.length > 0) saveStore(store);
      const embed = buildLevelUpEmbed({
        userId: user.id,
        userTag,
        oldLevel: res.oldLevel,
        newLevel: res.newLevel,
        totalXp: res.profile.xp,
        points: res.profile.points,
        grantedRoles,
      });
      void postLevelLogEmbed(msg.guild, gData, embed, {
        botUserId: client.user?.id,
        dedupeKey: `${userTag} → Level ${res.newLevel}`,
        announceChannel: msg.channel ?? null,
      });
      ctx.pushLog('level', `Level Up (reaksi): ${userTag} → Lv ${res.newLevel}`, `${res.profile.xp} XP`);
    }
  } catch {
    // Non-blocking reaction XP guard
  }
}

export async function runVoiceXpTick(client: Client, ctx: RuntimeContext): Promise<number> {
  const store = ctx.getStore();
  let awardedCount = 0;
  let dirty = false;

  for (const guild of client.guilds.cache.values()) {
    const gData = ensureGuildData(store, guild.id);
    const { config } = ensureLevelingData(gData);
    if (!config.enabled || config.voiceXpPerMin <= 0) continue;

    for (const vs of guild.voiceStates.cache.values()) {
      const ch = vs.channel;
      const member = vs.member;
      if (!ch || !member || member.user.bot) continue;
      if (guild.afkChannelId && ch.id === guild.afkChannelId) continue;
      if (config.excludedChannelIds.includes(ch.id)) continue;
      if (config.voiceRequireUnmuted && (vs.selfMute || vs.selfDeaf || vs.serverDeaf)) continue;
      if (config.voiceRequireMultiple) {
        const humanMembers = [...ch.members.values()].filter((m) => !m.user.bot).length;
        if (humanMembers < 2) continue;
      }

      const res = awardVoiceXp({
        gData,
        channelId: ch.id,
        userId: member.id,
        userTag: member.user.tag,
        minutes: 1,
      });
      if (!res.awarded) continue;
      awardedCount += 1;
      dirty = true;

      if (res.leveledUp) {
        const grantedRoles = await assignEligibleLevelRoles(member, gData, res.newLevel);
        const embed = buildLevelUpEmbed({
          userId: member.id,
          userTag: member.user.tag,
          oldLevel: res.oldLevel,
          newLevel: res.newLevel,
          totalXp: res.profile.xp,
          points: res.profile.points,
          grantedRoles,
        });
        void postLevelLogEmbed(guild, gData, embed, {
          botUserId: client.user?.id,
          dedupeKey: `${member.user.tag} → Level ${res.newLevel}`,
        });
        ctx.pushLog('level', `Level Up (voice): ${member.user.tag} → Lv ${res.newLevel}`, `${res.profile.xp} XP`);
      }
    }
  }

  if (dirty) {
    saveStore(store);
  }
  return awardedCount;
}

const giveawayFinalizeInFlight = new Set<string>();

export async function runDueGiveawaysTick(client: Client, ctx: RuntimeContext): Promise<number> {
  const store = ctx.getStore();
  const now = Date.now();
  let endedCount = 0;

  for (const [guildId, gData] of Object.entries(store.guilds)) {
    const list = gData?.giveaways;
    if (!Array.isArray(list) || list.length === 0) continue;

    for (const gw of list) {
      if (gw.status !== 'active' || gw.endsAt > now) continue;
      if (giveawayFinalizeInFlight.has(gw.id)) continue;
      giveawayFinalizeInFlight.add(gw.id);
      try {
        const guild = client.guilds.cache.get(guildId) ?? (await client.guilds.fetch(guildId).catch(() => null));
        const res = await finalizeGiveaway({ gw, gData, guild, reroll: false, now });
        saveStore(store);
        endedCount += 1;
        ctx.pushLog(
          'giveaway',
          `Giveaway berakhir otomatis: ${gw.title} (#${gw.id})`,
          `${res.winners.length} pemenang · hash ${res.fairSeedHash}`
        );
      } catch {
        // Keep safe for next tick
      } finally {
        giveawayFinalizeInFlight.delete(gw.id);
      }
    }
  }
  return endedCount;
}


