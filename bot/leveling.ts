import crypto from 'node:crypto';
import { EmbedBuilder, type Guild, type GuildMember, type Message } from 'discord.js';
import type {
  GuildViennaData,
  LevelLogEntry,
  LevelLogKind,
  LevelProfile,
  LevelRoleReward,
  LevelShopReward,
  LevelingConfig,
  PromoCode,
} from '../src/types.ts';
import { formatRupiah } from './utils.ts';
import { MAX_PROMO_CODES_PER_GUILD, normalizePromoCode } from './promo.ts';

export const MAX_LEVEL_LOGS_PER_GUILD = 200;

export const DEFAULT_LEVEL_ROLE_REWARDS: LevelRoleReward[] = [
  {
    level: 5,
    roleName: 'Member Aktif',
    description: 'Akses kirim gambar & link di channel diskusi.',
    color: '#38BDF8',
    roleId: '',
    hoist: false,
  },
  {
    level: 10,
    roleName: 'Regular Customer',
    description: 'Akses giveaway khusus member aktif.',
    color: '#34D399',
    roleId: '',
    hoist: false,
  },
  {
    level: 20,
    roleName: 'Loyal Member',
    description: 'Prioritas antrean tiket order.',
    color: '#A78BFA',
    roleId: '',
    hoist: true,
  },
  {
    level: 35,
    roleName: 'VIP Member',
    description: 'Diskon / promo spesial event Linux Store.',
    color: '#FBBF24',
    roleId: '',
    hoist: true,
  },
  {
    level: 50,
    roleName: 'Top Supporter',
    description: 'Custom role & akses channel eksklusif.',
    color: '#F43F5E',
    roleId: '',
    hoist: true,
  },
];

export const DEFAULT_LEVEL_SHOP_REWARDS: LevelShopReward[] = [
  {
    id: 'disc-robux-2k',
    name: 'Diskon Robux Rp 2.000',
    description: 'Voucher pribadi potongan Rp 2.000 (min. belanja Rp 10.000, berlaku 14 hari).',
    costPoints: 150,
    type: 'robux_discount',
    discountAmount: 2000,
    minOrder: 10000,
    enabled: true,
  },
  {
    id: 'disc-robux-5k',
    name: 'Diskon Robux Rp 5.000',
    description: 'Voucher pribadi potongan Rp 5.000 (min. belanja Rp 20.000, berlaku 14 hari).',
    costPoints: 350,
    type: 'robux_discount',
    discountAmount: 5000,
    minOrder: 20000,
    enabled: true,
  },
  {
    id: 'disc-robux-10k',
    name: 'Diskon Robux Rp 10.000',
    description: 'Voucher pribadi potongan Rp 10.000 (min. belanja Rp 35.000, berlaku 14 hari).',
    costPoints: 650,
    type: 'robux_discount',
    discountAmount: 10000,
    minOrder: 35000,
    enabled: true,
  },
  {
    id: 'role-member-aktif',
    name: 'Role Instan: Member Aktif',
    description: 'Langsung buka role Level 5 Member Aktif tanpa menunggu XP.',
    costPoints: 500,
    type: 'role',
    roleLevel: 5,
    roleId: '',
    enabled: true,
  },
];

export function createDefaultLevelingConfig(): LevelingConfig {
  return {
    enabled: true,
    logChannelId: '',
    announceInChannel: true,
    chatXp: 15,
    imageXp: 25,
    reactionXp: 8,
    voiceXpPerMin: 10,
    pointsPerXp: 1,
    chatCooldownSec: 45,
    imageCooldownSec: 45,
    reactionCooldownSec: 30,
    minMessageLength: 4,
    maxBurstMessagesPer10s: 5,
    voiceRequireUnmuted: false,
    voiceRequireMultiple: false,
    excludedChannelIds: [],
    rewards: structuredClone(DEFAULT_LEVEL_ROLE_REWARDS),
    shopRewards: structuredClone(DEFAULT_LEVEL_SHOP_REWARDS),
    updatedAt: Date.now(),
  };
}

export function ensureLevelingData(gData: GuildViennaData): {
  config: LevelingConfig;
  profiles: Record<string, LevelProfile>;
  logs: LevelLogEntry[];
} {
  if (!gData.levelingConfig) {
    gData.levelingConfig = createDefaultLevelingConfig();
  } else {
    const base = createDefaultLevelingConfig();
    gData.levelingConfig = {
      ...base,
      ...gData.levelingConfig,
      excludedChannelIds: Array.isArray(gData.levelingConfig.excludedChannelIds)
        ? gData.levelingConfig.excludedChannelIds
        : [],
      rewards:
        Array.isArray(gData.levelingConfig.rewards) && gData.levelingConfig.rewards.length > 0
          ? gData.levelingConfig.rewards
          : structuredClone(DEFAULT_LEVEL_ROLE_REWARDS),
      shopRewards:
        Array.isArray(gData.levelingConfig.shopRewards) && gData.levelingConfig.shopRewards.length > 0
          ? gData.levelingConfig.shopRewards
          : structuredClone(DEFAULT_LEVEL_SHOP_REWARDS),
    };
  }
  if (!gData.levelProfiles || typeof gData.levelProfiles !== 'object') {
    gData.levelProfiles = {};
  }
  if (!Array.isArray(gData.levelLogs)) {
    gData.levelLogs = [];
  }
  return {
    config: gData.levelingConfig,
    profiles: gData.levelProfiles,
    logs: gData.levelLogs,
  };
}

export function ensureLevelProfile(
  gData: GuildViennaData,
  userId: string,
  tag: string
): LevelProfile {
  const { profiles } = ensureLevelingData(gData);
  const existing = profiles[userId];
  if (existing) {
    if (tag && tag !== existing.tag) {
      existing.tag = tag;
    }
    if (!Array.isArray(existing.unlockedRoleLevels)) {
      existing.unlockedRoleLevels = [];
    }
    return existing;
  }
  const profile: LevelProfile = {
    userId,
    tag: tag || userId,
    xp: 0,
    points: 0,
    level: 0,
    messageCount: 0,
    imageCount: 0,
    reactionCount: 0,
    voiceMinutes: 0,
    spamStrikes: 0,
    lastMessageXpAt: 0,
    lastImageXpAt: 0,
    lastReactionXpAt: 0,
    lastVoiceXpAt: 0,
    lastLevelUpAt: 0,
    unlockedRoleLevels: [],
    updatedAt: Date.now(),
  };
  profiles[userId] = profile;
  return profile;
}

export function xpNeededForNextLevel(level: number): number {
  const safeLvl = Math.max(0, Math.floor(level));
  return 100 + safeLvl * 50;
}

export function computeLevelFromXp(totalXp: number): {
  level: number;
  currentLevelXp: number;
  nextLevelXp: number;
  progressPct: number;
} {
  let remaining = Math.max(0, Math.floor(Number.isFinite(totalXp) ? totalXp : 0));
  let level = 0;
  while (level < 250) {
    const need = xpNeededForNextLevel(level);
    if (remaining < need) {
      return {
        level,
        currentLevelXp: remaining,
        nextLevelXp: need,
        progressPct: Math.min(100, Math.round((remaining / need) * 100)),
      };
    }
    remaining -= need;
    level += 1;
  }
  const capNeed = xpNeededForNextLevel(level);
  return { level, currentLevelXp: remaining, nextLevelXp: capNeed, progressPct: 100 };
}

export function appendLevelLog(
  gData: GuildViennaData,
  entry: Omit<LevelLogEntry, 'id' | 'timestamp'> & { timestamp?: number }
): LevelLogEntry {
  const { logs } = ensureLevelingData(gData);
  const item: LevelLogEntry = {
    id: crypto.randomUUID().slice(0, 8),
    timestamp: entry.timestamp ?? Date.now(),
    userId: entry.userId,
    userTag: entry.userTag,
    kind: entry.kind,
    xpDelta: entry.xpDelta,
    pointsDelta: entry.pointsDelta,
    levelAfter: entry.levelAfter,
    detail: entry.detail.slice(0, 240),
  };
  logs.unshift(item);
  if (logs.length > MAX_LEVEL_LOGS_PER_GUILD) {
    logs.length = MAX_LEVEL_LOGS_PER_GUILD;
  }
  return item;
}

// In-memory anti-spam tracker (isolated per guild:user)
const recentBurstByUser = new Map<string, number[]>();
const lastNormalizedMsgByUser = new Map<string, { text: string; at: number }>();

export function clearLevelSpamStateForTests(): void {
  recentBurstByUser.clear();
  lastNormalizedMsgByUser.clear();
}

export function isImageAttachmentMessage(message: {
  attachments?: { values?: () => Iterable<{ contentType?: string | null; name?: string | null }> };
}): boolean {
  const list = [...(message.attachments?.values?.() ?? [])];
  if (list.length === 0) return false;
  return list.some((att) => {
    const ct = (att.contentType ?? '').toLowerCase();
    if (ct.startsWith('image/') || ct.startsWith('video/')) return true;
    const name = (att.name ?? '').toLowerCase();
    return /\.(png|jpe?g|gif|webp|bmp|mp4|mov|webm)$/.test(name);
  });
}

function normalizeMessageForSpam(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, '[url]')
    .replace(/<a?:[a-z0-9_]+:\d+>/gi, '[emoji]')
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isLowQualitySpamText(raw: string, minLength: number): boolean {
  const normalized = normalizeMessageForSpam(raw);
  if (normalized.length < Math.max(1, minLength)) return true;
  // Single repeated character flood like "aaaaaaa" or "wwwwww"
  const compact = normalized.replace(/\s+/g, '');
  if (compact.length >= 5 && new Set(compact).size <= 1) return true;
  return false;
}

export interface XpAwardResult {
  awarded: boolean;
  reason?: string;
  kind: LevelLogKind;
  xpGained: number;
  pointsGained: number;
  oldLevel: number;
  newLevel: number;
  leveledUp: boolean;
  newlyUnlockedRewards: LevelRoleReward[];
  profile: LevelProfile;
}

function applyXpAndPoints(
  gData: GuildViennaData,
  profile: LevelProfile,
  xpAmount: number,
  kind: LevelLogKind,
  detail: string,
  now: number,
  explicitPointsOverride?: number
): XpAwardResult {
  const { config } = ensureLevelingData(gData);
  const safeXp = Math.max(0, Math.round(xpAmount));
  const pointsGained =
    typeof explicitPointsOverride === 'number'
      ? Math.round(explicitPointsOverride)
      : Math.max(0, Math.round(safeXp * Math.max(0, config.pointsPerXp)));

  const oldLevel = profile.level;
  profile.xp = Math.max(0, profile.xp + safeXp);
  profile.points = Math.max(0, profile.points + pointsGained);
  const computed = computeLevelFromXp(profile.xp);
  profile.level = computed.level;
  profile.updatedAt = now;

  const leveledUp = profile.level > oldLevel;
  const newlyUnlockedRewards: LevelRoleReward[] = [];
  if (leveledUp) {
    profile.lastLevelUpAt = now;
    for (const reward of config.rewards) {
      if (reward.level <= profile.level && !profile.unlockedRoleLevels.includes(reward.level)) {
        profile.unlockedRoleLevels.push(reward.level);
        newlyUnlockedRewards.push(reward);
      }
    }
    profile.unlockedRoleLevels.sort((a, b) => a - b);
    appendLevelLog(gData, {
      timestamp: now,
      userId: profile.userId,
      userTag: profile.tag,
      kind: 'level_up',
      xpDelta: safeXp,
      pointsDelta: pointsGained,
      levelAfter: profile.level,
      detail: `Naik level ${oldLevel} → ${profile.level}${newlyUnlockedRewards.length ? ` · Unlock: ${newlyUnlockedRewards.map((r) => r.roleName).join(', ')}` : ''}`,
    });
  } else if (safeXp > 0 || pointsGained !== 0) {
    appendLevelLog(gData, {
      timestamp: now,
      userId: profile.userId,
      userTag: profile.tag,
      kind,
      xpDelta: safeXp,
      pointsDelta: pointsGained,
      levelAfter: profile.level,
      detail,
    });
  }

  return {
    awarded: safeXp > 0 || pointsGained !== 0,
    kind,
    xpGained: safeXp,
    pointsGained,
    oldLevel,
    newLevel: profile.level,
    leveledUp,
    newlyUnlockedRewards,
    profile,
  };
}

export function awardMessageXp(params: {
  gData: GuildViennaData;
  guildId: string;
  channelId: string;
  userId: string;
  userTag: string;
  content: string;
  hasImage: boolean;
  now?: number;
}): XpAwardResult {
  const { gData, guildId, channelId, userId, userTag, content, hasImage, now = Date.now() } = params;
  const { config } = ensureLevelingData(gData);
  const profile = ensureLevelProfile(gData, userId, userTag);

  if (!config.enabled) {
    return {
      awarded: false,
      reason: 'disabled',
      kind: hasImage ? 'image' : 'chat',
      xpGained: 0,
      pointsGained: 0,
      oldLevel: profile.level,
      newLevel: profile.level,
      leveledUp: false,
      newlyUnlockedRewards: [],
      profile,
    };
  }
  if (config.excludedChannelIds.includes(channelId)) {
    return {
      awarded: false,
      reason: 'excluded_channel',
      kind: hasImage ? 'image' : 'chat',
      xpGained: 0,
      pointsGained: 0,
      oldLevel: profile.level,
      newLevel: profile.level,
      leveledUp: false,
      newlyUnlockedRewards: [],
      profile,
    };
  }

  const key = `${guildId}:${userId}`;
  const bursts = (recentBurstByUser.get(key) ?? []).filter((ts) => now - ts <= 10_000);
  bursts.push(now);
  recentBurstByUser.set(key, bursts);
  if (bursts.length > Math.max(2, config.maxBurstMessagesPer10s)) {
    profile.spamStrikes += 1;
    profile.updatedAt = now;
    if (profile.spamStrikes % 3 === 1) {
      appendLevelLog(gData, {
        timestamp: now,
        userId,
        userTag,
        kind: 'spam_block',
        xpDelta: 0,
        pointsDelta: 0,
        levelAfter: profile.level,
        detail: `Anti-spam: flood pesan (${bursts.length} pesan/10 dtk), XP tidak dihitung.`,
      });
    }
    return {
      awarded: false,
      reason: 'spam_burst',
      kind: hasImage ? 'image' : 'chat',
      xpGained: 0,
      pointsGained: 0,
      oldLevel: profile.level,
      newLevel: profile.level,
      leveledUp: false,
      newlyUnlockedRewards: [],
      profile,
    };
  }

  if (hasImage) {
    const cooldownMs = Math.max(5, config.imageCooldownSec) * 1000;
    if (now - profile.lastImageXpAt < cooldownMs) {
      return {
        awarded: false,
        reason: 'image_cooldown',
        kind: 'image',
        xpGained: 0,
        pointsGained: 0,
        oldLevel: profile.level,
        newLevel: profile.level,
        leveledUp: false,
        newlyUnlockedRewards: [],
        profile,
      };
    }
    profile.lastImageXpAt = now;
    profile.imageCount += 1;
    return applyXpAndPoints(
      gData,
      profile,
      config.imageXp,
      'image',
      `Kirim foto/media di <#${channelId}>`,
      now
    );
  }

  if (isLowQualitySpamText(content, config.minMessageLength)) {
    return {
      awarded: false,
      reason: 'too_short_or_spam',
      kind: 'chat',
      xpGained: 0,
      pointsGained: 0,
      oldLevel: profile.level,
      newLevel: profile.level,
      leveledUp: false,
      newlyUnlockedRewards: [],
      profile,
    };
  }

  const normalized = normalizeMessageForSpam(content);
  const prev = lastNormalizedMsgByUser.get(key);
  if (prev && prev.text === normalized && now - prev.at <= 120_000) {
    profile.spamStrikes += 1;
    return {
      awarded: false,
      reason: 'duplicate_message',
      kind: 'chat',
      xpGained: 0,
      pointsGained: 0,
      oldLevel: profile.level,
      newLevel: profile.level,
      leveledUp: false,
      newlyUnlockedRewards: [],
      profile,
    };
  }
  lastNormalizedMsgByUser.set(key, { text: normalized, at: now });

  const cooldownMs = Math.max(5, config.chatCooldownSec) * 1000;
  if (now - profile.lastMessageXpAt < cooldownMs) {
    return {
      awarded: false,
      reason: 'chat_cooldown',
      kind: 'chat',
      xpGained: 0,
      pointsGained: 0,
      oldLevel: profile.level,
      newLevel: profile.level,
      leveledUp: false,
      newlyUnlockedRewards: [],
      profile,
    };
  }

  profile.lastMessageXpAt = now;
  profile.messageCount += 1;
  return applyXpAndPoints(
    gData,
    profile,
    config.chatXp,
    'chat',
    `Chat aktif di <#${channelId}>`,
    now
  );
}

export function awardReactionXp(params: {
  gData: GuildViennaData;
  channelId: string;
  userId: string;
  userTag: string;
  messageAuthorId?: string | null;
  emojiName: string;
  now?: number;
}): XpAwardResult {
  const { gData, channelId, userId, userTag, messageAuthorId, emojiName, now = Date.now() } = params;
  const { config } = ensureLevelingData(gData);
  const profile = ensureLevelProfile(gData, userId, userTag);

  if (!config.enabled || config.reactionXp <= 0) {
    return {
      awarded: false,
      reason: 'disabled',
      kind: 'reaction',
      xpGained: 0,
      pointsGained: 0,
      oldLevel: profile.level,
      newLevel: profile.level,
      leveledUp: false,
      newlyUnlockedRewards: [],
      profile,
    };
  }
  if (config.excludedChannelIds.includes(channelId)) {
    return {
      awarded: false,
      reason: 'excluded_channel',
      kind: 'reaction',
      xpGained: 0,
      pointsGained: 0,
      oldLevel: profile.level,
      newLevel: profile.level,
      leveledUp: false,
      newlyUnlockedRewards: [],
      profile,
    };
  }
  if (messageAuthorId && messageAuthorId === userId) {
    return {
      awarded: false,
      reason: 'self_reaction',
      kind: 'reaction',
      xpGained: 0,
      pointsGained: 0,
      oldLevel: profile.level,
      newLevel: profile.level,
      leveledUp: false,
      newlyUnlockedRewards: [],
      profile,
    };
  }
  const cooldownMs = Math.max(5, config.reactionCooldownSec) * 1000;
  if (now - profile.lastReactionXpAt < cooldownMs) {
    return {
      awarded: false,
      reason: 'reaction_cooldown',
      kind: 'reaction',
      xpGained: 0,
      pointsGained: 0,
      oldLevel: profile.level,
      newLevel: profile.level,
      leveledUp: false,
      newlyUnlockedRewards: [],
      profile,
    };
  }
  profile.lastReactionXpAt = now;
  profile.reactionCount += 1;
  return applyXpAndPoints(
    gData,
    profile,
    config.reactionXp,
    'reaction',
    `Reaksi ${emojiName || '✨'} di <#${channelId}>`,
    now
  );
}

export function awardVoiceXp(params: {
  gData: GuildViennaData;
  channelId: string;
  userId: string;
  userTag: string;
  minutes?: number;
  now?: number;
}): XpAwardResult {
  const { gData, channelId, userId, userTag, minutes = 1, now = Date.now() } = params;
  const { config } = ensureLevelingData(gData);
  const profile = ensureLevelProfile(gData, userId, userTag);

  if (!config.enabled || config.voiceXpPerMin <= 0) {
    return {
      awarded: false,
      reason: 'disabled',
      kind: 'voice',
      xpGained: 0,
      pointsGained: 0,
      oldLevel: profile.level,
      newLevel: profile.level,
      leveledUp: false,
      newlyUnlockedRewards: [],
      profile,
    };
  }
  if (now - profile.lastVoiceXpAt < 50_000) {
    return {
      awarded: false,
      reason: 'voice_cooldown',
      kind: 'voice',
      xpGained: 0,
      pointsGained: 0,
      oldLevel: profile.level,
      newLevel: profile.level,
      leveledUp: false,
      newlyUnlockedRewards: [],
      profile,
    };
  }
  profile.lastVoiceXpAt = now;
  profile.voiceMinutes += Math.max(1, Math.round(minutes));
  const xpGain = Math.max(1, Math.round(config.voiceXpPerMin * Math.max(1, minutes)));
  return applyXpAndPoints(
    gData,
    profile,
    xpGain,
    'voice',
    `Aktif di voice <#${channelId}> (+${minutes} mnt)`,
    now
  );
}

export function adjustMemberXpOrPoints(params: {
  gData: GuildViennaData;
  userId: string;
  userTag: string;
  xpDelta: number;
  pointsDelta: number;
  reason: string;
  now?: number;
}): XpAwardResult {
  const { gData, userId, userTag, xpDelta, pointsDelta, reason, now = Date.now() } = params;
  const profile = ensureLevelProfile(gData, userId, userTag);
  const oldLevel = profile.level;
  profile.xp = Math.max(0, profile.xp + Math.round(xpDelta));
  profile.points = Math.max(0, profile.points + Math.round(pointsDelta));
  const computed = computeLevelFromXp(profile.xp);
  profile.level = computed.level;
  profile.updatedAt = now;

  const { config } = ensureLevelingData(gData);
  const newlyUnlockedRewards: LevelRoleReward[] = [];
  if (profile.level > oldLevel) {
    profile.lastLevelUpAt = now;
    for (const r of config.rewards) {
      if (r.level <= profile.level && !profile.unlockedRoleLevels.includes(r.level)) {
        profile.unlockedRoleLevels.push(r.level);
        newlyUnlockedRewards.push(r);
      }
    }
    profile.unlockedRoleLevels.sort((a, b) => a - b);
  } else {
    profile.unlockedRoleLevels = profile.unlockedRoleLevels.filter((lvl) => lvl <= profile.level);
  }

  appendLevelLog(gData, {
    timestamp: now,
    userId,
    userTag,
    kind: 'admin',
    xpDelta: Math.round(xpDelta),
    pointsDelta: Math.round(pointsDelta),
    levelAfter: profile.level,
    detail: reason || 'Penyesuaian XP/poin oleh Admin',
  });

  return {
    awarded: true,
    kind: 'admin',
    xpGained: Math.round(xpDelta),
    pointsGained: Math.round(pointsDelta),
    oldLevel,
    newLevel: profile.level,
    leveledUp: profile.level > oldLevel,
    newlyUnlockedRewards,
    profile,
  };
}

export function redeemShopReward(params: {
  gData: GuildViennaData;
  userId: string;
  userTag: string;
  rewardId: string;
  now?: number;
}):
  | {
      ok: true;
      reward: LevelShopReward;
      remainingPoints: number;
      generatedPromo?: PromoCode;
      roleIdToGrant?: string;
      roleLabel?: string;
    }
  | { ok: false; reason: string } {
  const { gData, userId, userTag, rewardId, now = Date.now() } = params;
  const { config } = ensureLevelingData(gData);
  const reward = config.shopRewards.find((r) => r.id === rewardId && r.enabled);
  if (!reward) {
    return { ok: false, reason: 'Hadiah tidak ditemukan atau sedang nonaktif.' };
  }
  const profile = ensureLevelProfile(gData, userId, userTag);
  if (profile.points < reward.costPoints) {
    return {
      ok: false,
      reason: `Poin belum cukup! Butuh **${reward.costPoints.toLocaleString('id-ID')} poin**, saldo kamu **${profile.points.toLocaleString('id-ID')} poin**.`,
    };
  }

  if (reward.type === 'robux_discount') {
    const discount = Math.max(100, Math.round(reward.discountAmount ?? 2000));
    const minOrder = Math.max(0, Math.round(reward.minOrder ?? 0));
    const rawRand = crypto.randomBytes(3).toString('hex').toUpperCase();
    const code = normalizePromoCode(`LVL-${rawRand}`);
    const promo: PromoCode = {
      code,
      description: `Hadiah Poin Level (${userTag}) — ${reward.name}`,
      discountType: 'fixed',
      discountValue: discount,
      minOrder,
      maxUses: 1,
      usedCount: 0,
      expiresAt: now + 14 * 24 * 60 * 60 * 1000,
      active: true,
      createdAt: now,
      createdBy: `level-shop:${userId}`,
    };
    gData.promoCodes = [promo, ...(gData.promoCodes ?? [])].slice(0, MAX_PROMO_CODES_PER_GUILD);
    profile.points -= reward.costPoints;
    profile.updatedAt = now;
    appendLevelLog(gData, {
      timestamp: now,
      userId,
      userTag,
      kind: 'redeem',
      xpDelta: 0,
      pointsDelta: -reward.costPoints,
      levelAfter: profile.level,
      detail: `Tukar ${reward.name} → kode ${promo.code}`,
    });
    return {
      ok: true,
      reward,
      remainingPoints: profile.points,
      generatedPromo: promo,
    };
  }

  // Role reward
  const matchedTier = reward.roleLevel
    ? config.rewards.find((r) => r.level === reward.roleLevel)
    : undefined;
  const targetRoleId = reward.roleId || matchedTier?.roleId || '';
  if (!targetRoleId) {
    return {
      ok: false,
      reason: 'Role hadiah ini belum dibuat di server. Minta Admin jalankan `/level setup-roles` terlebih dahulu.',
    };
  }
  profile.points -= reward.costPoints;
  profile.updatedAt = now;
  appendLevelLog(gData, {
    timestamp: now,
    userId,
    userTag,
    kind: 'redeem',
    xpDelta: 0,
    pointsDelta: -reward.costPoints,
    levelAfter: profile.level,
    detail: `Tukar ${reward.name} (role ${matchedTier?.roleName ?? targetRoleId})`,
  });
  return {
    ok: true,
    reward,
    remainingPoints: profile.points,
    roleIdToGrant: targetRoleId,
    roleLabel: matchedTier?.roleName ?? reward.name,
  };
}

export async function ensureLevelRewardRoles(
  guild: Guild,
  gData: GuildViennaData
): Promise<{
  created: Array<{ level: number; roleName: string; roleId: string }>;
  reused: Array<{ level: number; roleName: string; roleId: string }>;
  failed: Array<{ level: number; roleName: string; error: string }>;
}> {
  const { config } = ensureLevelingData(gData);
  await guild.roles.fetch().catch(() => undefined);

  const created: Array<{ level: number; roleName: string; roleId: string }> = [];
  const reused: Array<{ level: number; roleName: string; roleId: string }> = [];
  const failed: Array<{ level: number; roleName: string; error: string }> = [];

  for (const reward of config.rewards) {
    const existingById = reward.roleId ? guild.roles.cache.get(reward.roleId) : undefined;
    const existingByName = guild.roles.cache.find(
      (r) => r.name.trim().toLowerCase() === reward.roleName.trim().toLowerCase()
    );
    const matched = existingById ?? existingByName;
    if (matched) {
      reward.roleId = matched.id;
      reused.push({ level: reward.level, roleName: reward.roleName, roleId: matched.id });
    } else {
      try {
        const numericColor = Number.parseInt(reward.color.replace('#', ''), 16) || 0x38bdf8;
        const createdRole = await guild.roles.create({
          name: reward.roleName,
          color: numericColor,
          hoist: Boolean(reward.hoist),
          mentionable: false,
          reason: `Auto-create role reward Level ${reward.level} (${reward.roleName})`,
        });
        reward.roleId = createdRole.id;
        created.push({ level: reward.level, roleName: reward.roleName, roleId: createdRole.id });
      } catch (err) {
        failed.push({
          level: reward.level,
          roleName: reward.roleName,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    // Sync matching roleId into shop rewards automatically
    for (const shop of config.shopRewards) {
      if (shop.type === 'role' && shop.roleLevel === reward.level && reward.roleId) {
        shop.roleId = reward.roleId;
      }
    }
  }
  config.updatedAt = Date.now();
  return { created, reused, failed };
}

export async function assignEligibleLevelRoles(
  member: GuildMember,
  gData: GuildViennaData,
  level: number
): Promise<LevelRoleReward[]> {
  const { config } = ensureLevelingData(gData);
  const granted: LevelRoleReward[] = [];
  for (const reward of config.rewards) {
    if (!reward.roleId || reward.level > level) continue;
    if (member.roles.cache.has(reward.roleId)) continue;
    const role =
      member.guild.roles.cache.get(reward.roleId) ??
      (await member.guild.roles.fetch(reward.roleId).catch(() => null));
    if (!role) continue;
    try {
      await member.roles.add(role, `Reward otomatis mencapai Level ${reward.level}`);
      granted.push(reward);
      appendLevelLog(gData, {
        userId: member.id,
        userTag: member.user.tag,
        kind: 'role_grant',
        xpDelta: 0,
        pointsDelta: 0,
        levelAfter: level,
        detail: `Role ${reward.roleName} diberikan otomatis (Level ${reward.level})`,
      });
    } catch {
      // Ignore role hierarchy / missing ManageRoles permission errors safely
    }
  }
  return granted;
}

export function buildLevelInfoEmbed(gData: GuildViennaData, guildName: string): EmbedBuilder {
  const { config } = ensureLevelingData(gData);
  const roleLines = config.rewards
    .slice()
    .sort((a, b) => a.level - b.level)
    .map((r) => {
      const roleMention = r.roleId ? `<@&${r.roleId}>` : `**${r.roleName}**`;
      return `**Level ${r.level}** — ${roleMention}\n└ ${r.description}`;
    })
    .join('\n\n');

  const shopLines = config.shopRewards
    .filter((s) => s.enabled)
    .map(
      (s) =>
        `• **${s.name}** — \`${s.costPoints.toLocaleString('id-ID')} poin\`${
          s.discountAmount ? ` (${formatRupiah(s.discountAmount)})` : ''
        }`
    )
    .join('\n');

  return new EmbedBuilder()
    .setColor(0x6366f1)
    .setTitle(`✨ Sistem Level, XP & Reward — ${guildName}`)
    .setDescription(
      [
        '### ✨ Cara Mendapatkan XP & Poin',
        `• **Chat & Diskusi:** +**${config.chatXp} XP** per pesan di channel umum (cooldown ${config.chatCooldownSec} dtk).`,
        `• **Foto / Gambar:** +**${config.imageXp} XP** saat mengirim gambar/video (cooldown ${config.imageCooldownSec} dtk).`,
        `• **Reaction:** +**${config.reactionXp} XP** saat memberi reaksi emoji (cooldown ${config.reactionCooldownSec} dtk).`,
        `• **Voice Channel:** +**${config.voiceXpPerMin} XP**/menit saat aktif bergabung di voice channel.`,
        '• **No Spamming:** Pesan spam, flood, duplikat, atau tidak jelas tidak dihitung dan dapat berakibat reset XP/mute.',
        '',
        '### 🏆 Daftar Role & Reward Level',
        roleLines || '_Belum ada tier level._',
        '',
        '### 🎁 Tukar Poin (`/level tukar`)',
        shopLines || '_Belum ada hadiah di katalog._',
      ].join('\n')
    )
    .setFooter({ text: 'Gunakan /level cek • /level top • /level tukar' })
    .setTimestamp();
}

export function buildLevelProfileEmbed(
  profile: LevelProfile,
  gData: GuildViennaData,
  guildName: string,
  rank: number | null
): EmbedBuilder {
  const { config } = ensureLevelingData(gData);
  const progress = computeLevelFromXp(profile.xp);
  const filled = Math.max(0, Math.min(12, Math.round((progress.progressPct / 100) * 12)));
  const bar = `${'█'.repeat(filled)}${'░'.repeat(12 - filled)}`;
  const unlocked = config.rewards
    .filter((r) => r.level <= profile.level)
    .sort((a, b) => b.level - a.level);
  const nextReward = config.rewards
    .slice()
    .sort((a, b) => a.level - b.level)
    .find((r) => r.level > profile.level);

  return new EmbedBuilder()
    .setColor(0x38bdf8)
    .setTitle(`📊 Kartu Level • ${profile.tag}`)
    .setDescription(
      [
        rank ? `Peringkat Server: **#${rank}**` : '',
        `Level: **${profile.level}** · Total XP: **${profile.xp.toLocaleString('id-ID')}**`,
        `\`${bar}\` ${progress.currentLevelXp}/${progress.nextLevelXp} XP (${progress.progressPct}%)`,
        `Saldo Poin Tukar: **${profile.points.toLocaleString('id-ID')} poin**`,
        unlocked[0]
          ? `Role Level Tertinggi: **${unlocked[0].roleName}** (Lv ${unlocked[0].level})`
          : 'Role Level Tertinggi: _Belum ada_',
        nextReward
          ? `Target Berikutnya: **Level ${nextReward.level} — ${nextReward.roleName}**`
          : '🎉 Semua reward level sudah tercapai!',
      ]
        .filter(Boolean)
        .join('\n')
    )
    .addFields(
      { name: 'Chat', value: `${profile.messageCount} pesan`, inline: true },
      { name: 'Foto/Media', value: `${profile.imageCount} file`, inline: true },
      { name: 'Reaksi', value: `${profile.reactionCount}x`, inline: true },
      { name: 'Voice', value: `${profile.voiceMinutes} menit`, inline: true }
    )
    .setFooter({ text: `${guildName} • Level & Reward Log` })
    .setTimestamp();
}

export function buildLevelLeaderboardEmbed(gData: GuildViennaData, guildName: string): EmbedBuilder {
  const { profiles } = ensureLevelingData(gData);
  const top = Object.values(profiles)
    .sort((a, b) => b.xp - a.xp || b.points - a.points)
    .slice(0, 10);

  const lines = top.map((p, idx) => {
    const medal = idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `**#${idx + 1}**`;
    return `${medal} <@${p.userId}> — Lv **${p.level}** · \`${p.xp.toLocaleString('id-ID')} XP\` · **${p.points.toLocaleString('id-ID')} poin**`;
  });

  return new EmbedBuilder()
    .setColor(0xfbbf24)
    .setTitle(`🏆 Leaderboard Level — ${guildName}`)
    .setDescription(lines.length > 0 ? lines.join('\n') : '_Belum ada data XP. Yuk mulai chat, kirim foto, reaksi, atau join voice!_')
    .setFooter({ text: 'Tukar poin ke diskon Robux / role dengan /level tukar' })
    .setTimestamp();
}

export async function postLevelLogEmbed(
  guild: Guild,
  gData: GuildViennaData,
  embed: EmbedBuilder,
  options: { botUserId?: string; dedupeKey?: string; announceChannel?: Message['channel'] | null } = {}
): Promise<void> {
  const { config } = ensureLevelingData(gData);
  const payload = { embeds: [embed], allowedMentions: { parse: [] as readonly [] } };

  const targetChannelIds = new Set<string>();
  if (config.logChannelId) targetChannelIds.add(config.logChannelId);
  if (config.announceInChannel && options.announceChannel && 'id' in options.announceChannel && options.announceChannel.id) {
    targetChannelIds.add(options.announceChannel.id);
  }

  for (const chId of targetChannelIds) {
    try {
      const ch =
        guild.channels.cache.get(chId) ?? (await guild.channels.fetch(chId).catch(() => null));
      if (!ch || !ch.isTextBased() || !('send' in ch)) continue;

      if (options.dedupeKey && options.botUserId && 'messages' in ch && ch.messages?.fetch) {
        try {
          const recent = await ch.messages.fetch({ limit: 8 });
          const now = Date.now();
          const already = [...recent.values()].some((m) => {
            if (m.author?.id !== options.botUserId) return false;
            if (now - (m.createdTimestamp ?? 0) > 30_000) return false;
            const title = m.embeds?.[0]?.title ?? '';
            const desc = m.embeds?.[0]?.description ?? '';
            return title.includes(options.dedupeKey!) || desc.includes(options.dedupeKey!);
          });
          if (already) continue;
        } catch {
          // Proceed if missing ReadMessageHistory
        }
      }

      await ch.send(payload).catch(() => undefined);
    } catch {
      // Never block chat/voice on level log failure
    }
  }
}

export function buildLevelUpEmbed(params: {
  userId: string;
  userTag: string;
  oldLevel: number;
  newLevel: number;
  totalXp: number;
  points: number;
  grantedRoles: LevelRoleReward[];
}): EmbedBuilder {
  const { userId, userTag, oldLevel, newLevel, totalXp, points, grantedRoles } = params;
  const roleText =
    grantedRoles.length > 0
      ? `\n🏆 Role Baru: ${grantedRoles.map((r) => (r.roleId ? `<@&${r.roleId}>` : `**${r.roleName}**`)).join(', ')}`
      : '';
  return new EmbedBuilder()
    .setColor(0x34d399)
    .setTitle(`🎉 Level Up! • ${userTag} → Level ${newLevel}`)
    .setDescription(
      `Selamat <@${userId}>! Kamu naik dari **Level ${oldLevel}** ke **Level ${newLevel}**!\nTotal XP: **${totalXp.toLocaleString('id-ID')}** · Saldo Poin: **${points.toLocaleString('id-ID')} poin**${roleText}\nGunakan \`/level tukar\` untuk menukar poin jadi diskon Robux atau role.`
    )
    .setTimestamp();
}
