export type BotConnectionState =
  | 'online'
  | 'connecting'
  | 'disconnected'
  | 'missing_token'
  | 'auth_error';

export type PresenceStatus = 'online' | 'idle' | 'dnd';

export type ActivityKind = 'Watching' | 'Playing' | 'Listening' | 'Competing';

export type MatchType = 'contains' | 'exact' | 'startsWith';

export type LogCategory =
  | 'command'
  | 'slash'
  | 'auto_reply'
  | 'welcome'
  | 'ticket'
  | 'payment'
  | 'verify'
  | 'mod'
  | 'music'
  | 'level'
  | 'giveaway'
  | 'security'
  | 'backup'
  | 'flashsale'
  | 'reminder'
  | 'warranty'
  | 'system'
  | 'error';

export type TicketType = 'purchase' | 'report' | 'question';

export type PunishmentType = 'warn' | 'timeout' | 'kick' | 'ban';

export type AutoModRuleKey =
  | 'antiSpam'
  | 'antiLink'
  | 'mentionSpam'
  | 'inviteFilter'
  | 'antiPhishing'
  | 'antiPorn'
  | 'antiImageSpam';

export type GuildStructureTrigger =
  | 'ready'
  | 'guild_join'
  | 'manual'
  | 'structure_change';

export interface GuildChannelSummary {
  id: string;
  name: string;
  type: 'text' | 'category' | 'voice';
  rawType?: 'text' | 'announcement' | 'category' | 'voice' | 'stage' | 'forum' | 'media';
  parentId?: string | null;
  parentName?: string | null;
  position?: number;
  nsfw?: boolean;
  topic?: string;
}

export interface GuildRoleSummary {
  id: string;
  name: string;
  position?: number;
  color?: string;
  hoist?: boolean;
  managed?: boolean;
  mentionable?: boolean;
  memberCount?: number;
}

export interface GuildStructureSnapshot {
  guildId: string;
  guildName: string;
  ownerId: string | null;
  memberCount: number;
  iconUrl: string | null;
  scannedAt: number;
  trigger: GuildStructureTrigger;
  channels: GuildChannelSummary[];
  roles: GuildRoleSummary[];
}

export interface GuildSummary {
  id: string;
  name: string;
  memberCount: number;
  iconUrl: string | null;
  ownerId?: string | null;
  lastScannedAt?: number | null;
  channels: GuildChannelSummary[];
  roles: GuildRoleSummary[];
}

export interface CustomCommand {
  id: string;
  trigger: string;
  description: string;
  response: string;
  isEmbed: boolean;
  embedColor: string;
  enabled: boolean;
  usageCount: number;
}

export interface AutoResponderRule {
  id: string;
  keyword: string;
  matchType: MatchType;
  reply: string;
  enabled: boolean;
  hitCount: number;
}

export interface BotSettings {
  prefix: string;
  presenceStatus: PresenceStatus;
  activityType: ActivityKind;
  activityText: string;
  welcomeEnabled: boolean;
  welcomeChannelId: string;
  welcomeTitle: string;
  welcomeMessage: string;
  autoKeepAlivePing: boolean;
  storeName: string;
  paymentLogTitleTemplate: string;
  paymentLogBodyTemplate: string;
  paymentLogFooterTemplate: string;
}

export interface VerifyConfig {
  channelId: string;
  panelMessageId: string;
  verifyRoleId: string;
  resetRoleId: string;
}

export interface VerifyRecord {
  userId: string;
  chosenName: string;
  verifiedAt: number;
  lastNameChangeAt: number;
  leftAt: number | null;
}

export interface TicketConfig {
  panelChannelId: string;
  panelMessageId: string;
  panelTitle: string;
  panelDescription: string;
  panelFooter?: string;
  purchaseCategoryId: string;
  reportCategoryId: string;
  questionCategoryId: string;
  memberRoleId: string;
  purchaseLogChannelId: string;
  vouchChannelId?: string;
  transcriptChannelId?: string;
  dmTranscript?: boolean;
  purchaseWelcomeEnabled?: boolean;
  purchaseWelcomeMessage?: string;
}

export interface ActiveTicket {
  code: string;
  channelId: string;
  userId: string;
  username: string;
  type: TicketType;
  productId?: string;
  productCode?: string;
  sellerName?: string;
  sellerUserId?: string;
  parentId?: string | null;
  inExpectedCategory?: boolean;
  createdAt: number;
  lastActivityAt?: number;
  lastReminderAt?: number;
}

export interface QrisInvoice {
  id: string;
  ticketCode: string;
  channelId: string;
  invoiceMessageId: string;
  reviewMessageId: string | null;
  buyerId: string | null;
  submittedById: string | null;
  product: string;
  amount: number;
  proofUrl: string | null;
  productId?: string;
  productCode?: string;
  sellerName?: string;
  sellerUserId?: string;
  originalAmount?: number;
  discountAmount?: number;
  appliedPromoCode?: string;
  loyaltyAwarded?: boolean;
  status: 'unpaid' | 'pending' | 'paid' | 'denied';
  createdAt: number;
  updatedAt: number;
  lastReminderAt?: number;
}

export interface ManualProduct {
  id: string;
  code: string;
  name: string;
  price: number;
  description: string;
  imageUrl: string;
  channelId: string;
  footer: string;
  sellerName?: string;
  sellerUserId?: string;
  sellerQrisUrl?: string;
  messageId: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface SharedProduct {
  id: string;
  code: string;
  name: string;
  price: number;
  description: string;
  imageUrl: string;
  footer: string;
  sellerName?: string;
  sellerUserId?: string;
  sellerQrisUrl?: string;
  originGuildId?: string;
  originGuildName?: string;
  createdAt: number;
  updatedAt: number;
}

export interface AutoModConfig {
  antiSpam: boolean;
  antiLink: boolean;
  mentionSpam: boolean;
  inviteFilter: boolean;
  antiPhishing: boolean;
  antiPorn: boolean;
  antiImageSpam: boolean;
  autoEscalate: boolean;
  allowedDomains?: string[];
  blockedDomains?: string[];
  punishments: Record<AutoModRuleKey, PunishmentType>;
}

export interface ModCase {
  caseNumber: number;
  action: 'warn' | 'timeout' | 'untimeout' | 'kick' | 'ban' | 'unban' | 'automod';
  targetId: string;
  targetTag: string;
  moderatorId: string;
  moderatorTag: string;
  reason: string;
  timestamp: number;
}

export interface GuildViennaData {
  guildId: string;
  applicationId: string;
  adminRoleId: string;
  modRoleId: string;
  modLogChannelId: string;
  orderChannelId: string;
  welcomeChannelId: string;
  welcomeTitle: string;
  welcomeDescription: string;
  welcomeBackgroundUrl: string;
  inviterChannelId: string;
  inviterTemplate: string;
  inviteCounts: Record<string, number>;
  verify: VerifyConfig;
  verifyBannerUrl: string;
  verifyRecords: Record<string, VerifyRecord>;
  ticket: TicketConfig;
  ticketBannerUrl: string;
  qrisImageUrl: string;
  paymentLogImageUrl: string;
  activeTickets: ActiveTicket[];
  usedTicketCodes: string[];
  invoices: QrisInvoice[];
  products: ManualProduct[];
  warnings: Record<string, Array<{ id: string; moderatorId: string; reason: string; timestamp: number }>>;
  modCases: ModCase[];
  autoMod: AutoModConfig;
  music247?: Music247Config;
  rolePanelRemoveMap?: Record<string, string>;
  announcementTemplates?: AnnouncementTemplate[];
  storeStatus?: StoreStatusConfig;
  vouches?: VouchEntry[];
  transcripts?: TranscriptEntry[];
  promoConfig?: PromoRetentionConfig;
  promoCodes?: PromoCode[];
  customerProfiles?: Record<string, CustomerProfile>;
  levelingConfig?: LevelingConfig;
  levelProfiles?: Record<string, LevelProfile>;
  levelLogs?: LevelLogEntry[];
  giveaways?: GiveawayRecord[];
  securityConfig?: SecurityConfig;
  reminderConfig?: ReminderConfig;
  warrantyConfig?: WarrantyConfig;
  flashSales?: FlashSaleItem[];
  storePro?: StoreProConfig;
}

export interface BlacklistEntry {
  userId: string;
  reason: string;
  addedBy: string;
  addedAt: number;
}

export interface SecurityConfig {
  blacklistEnabled: boolean;
  blacklistedUsers: BlacklistEntry[];
  minAccountAgeDays: number;
  blockTicketCreate: boolean;
  blockPromoClaim: boolean;
  blockGiveawayJoin: boolean;
}

export interface ReminderConfig {
  enabled: boolean;
  remindAfterMinutes: number;
  unpaidRemindAfterMinutes: number;
  autoCloseAfterMinutes: number;
  remindMessage: string;
}

export interface WarrantyConfig {
  enabled: boolean;
  channelId: string;
  categoryId: string;
  panelTitle: string;
  panelDescription: string;
  panelMessageId: string;
  defaultClaimMinutes: number;
}

export interface BackupConfig {
  enabled: boolean;
  intervalHours: number;
  maxKeep: number;
  lastBackupAt: number | null;
}

export interface BackupFileInfo {
  name: string;
  sizeBytes: number;
  createdAt: number;
}

export interface FlashSaleItem {
  id: string;
  productCode: string;
  productName: string;
  originalPrice: number;
  salePrice: number;
  channelId: string;
  announce: boolean;
  startsAt: number;
  endsAt: number;
  status: 'scheduled' | 'active' | 'ended' | 'cancelled';
  startedAnnouncedAt?: number | null;
  endedAt?: number | null;
  createdAt: number;
}

export interface AnalyticsSummary {
  guildId: string;
  totalInvoices: number;
  paidInvoices: number;
  pendingInvoices: number;
  unpaidInvoices: number;
  deniedInvoices: number;
  conversionRatePct: number;
  totalRevenue: number;
  avgOrderValue: number;
  peakHoursWib: Array<{ hour: number; orders: number; revenue: number }>;
  peakHour: number;
  topProducts: Array<{ product: string; count: number; revenue: number }>;
  promoPerformance: Array<{
    code: string;
    usedCount: number;
    maxUses: number;
    totalDiscountGiven: number;
    revenueFromPromo: number;
    active: boolean;
  }>;
  topInviters: Array<{ userId: string; invites: number }>;
}

export type GiveawayPrizeMode = 'custom' | 'robux_voucher' | 'role';

export interface GiveawayEntry {
  userId: string;
  tag: string;
  tickets: number;
  breakdown: string[];
  enteredAt: number;
}

export interface GiveawayBonusRole {
  roleId: string;
  roleName: string;
  bonusTickets: number;
}

export interface GiveawayRecord {
  id: string;
  guildId: string;
  channelId: string;
  messageId: string | null;
  title: string;
  description: string;
  bannerUrl: string;
  winnerCount: number;
  prizeMode: GiveawayPrizeMode;
  voucherDiscount?: number;
  voucherMinOrder?: number;
  prizeRoleId?: string;
  requiredRoleId?: string;
  minLevel: number;
  minInvites: number;
  minPaidOrders: number;
  buyerBonusTickets: number;
  invitesPerBonusTicket: number;
  levelRoleMultiplierEnabled: boolean;
  bonusRoles: GiveawayBonusRole[];
  claimMinutes: number;
  hostId: string;
  hostTag: string;
  entries: GiveawayEntry[];
  winners: Array<{
    userId: string;
    tag: string;
    tickets: number;
    promoCode?: string;
    roleGranted?: boolean;
    drawnAt: number;
  }>;
  fairSeedHash: string | null;
  status: 'active' | 'ended' | 'cancelled';
  createdAt: number;
  endsAt: number;
  endedAt: number | null;
}

export interface LevelRoleReward {
  level: number;
  roleName: string;
  description: string;
  color: string;
  roleId: string;
  hoist: boolean;
}

export type LevelShopRewardType = 'robux_discount' | 'role';

export interface LevelShopReward {
  id: string;
  name: string;
  description: string;
  costPoints: number;
  type: LevelShopRewardType;
  discountAmount?: number;
  minOrder?: number;
  roleId?: string;
  roleLevel?: number;
  enabled: boolean;
}

export interface LevelProfile {
  userId: string;
  tag: string;
  xp: number;
  points: number;
  level: number;
  messageCount: number;
  imageCount: number;
  reactionCount: number;
  voiceMinutes: number;
  spamStrikes: number;
  lastMessageXpAt: number;
  lastImageXpAt: number;
  lastReactionXpAt: number;
  lastVoiceXpAt: number;
  lastLevelUpAt: number;
  unlockedRoleLevels: number[];
  updatedAt: number;
}

export type LevelLogKind =
  | 'chat'
  | 'image'
  | 'reaction'
  | 'voice'
  | 'level_up'
  | 'role_grant'
  | 'redeem'
  | 'spam_block'
  | 'admin';

export interface LevelLogEntry {
  id: string;
  timestamp: number;
  userId: string;
  userTag: string;
  kind: LevelLogKind;
  xpDelta: number;
  pointsDelta: number;
  levelAfter: number;
  detail: string;
}

export interface LevelingConfig {
  enabled: boolean;
  logChannelId: string;
  announceInChannel: boolean;
  chatXp: number;
  imageXp: number;
  reactionXp: number;
  voiceXpPerMin: number;
  pointsPerXp: number;
  chatCooldownSec: number;
  imageCooldownSec: number;
  reactionCooldownSec: number;
  minMessageLength: number;
  maxBurstMessagesPer10s: number;
  voiceRequireUnmuted: boolean;
  voiceRequireMultiple: boolean;
  excludedChannelIds: string[];
  rewards: LevelRoleReward[];
  shopRewards: LevelShopReward[];
  updatedAt: number;
}

export type PromoDiscountType = 'percent' | 'fixed';

export interface PromoCode {
  code: string;
  description?: string;
  discountType: PromoDiscountType;
  discountValue: number;
  minOrder: number;
  maxUses: number;
  usedCount: number;
  expiresAt: number | null;
  active: boolean;
  createdAt: number;
  createdBy?: string;
  announcedMessages?: Array<{ channelId: string; messageId: string }>;
}

export interface CustomerProfile {
  userId: string;
  tag: string;
  paidCount: number;
  totalSpent: number;
  points: number;
  lastOrderAt: number;
  lastProduct?: string;
  vipGranted?: boolean;
}

export interface PromoRetentionConfig {
  loyaltyEnabled: boolean;
  pointsPerRupiah: number;
  silverThreshold: number;
  goldThreshold: number;
  sultanThreshold: number;
  rewardRoleId: string;
  rewardMinSpent: number;
  promoChannelId: string;
  followUpEnabled: boolean;
  followUpMessage: string;
  updatedAt: number;
}

export interface StoreStatusConfig {
  isOpen: boolean;
  closedMessage: string;
  statusChannelId: string;
  openChannelName: string;
  closedChannelName: string;
  announceChannelId?: string;
  updatedAt: number;
  updatedBy?: string;
}

export interface VouchEntry {
  id: string;
  invoiceId: string;
  ticketCode: string;
  buyerId: string;
  buyerTag: string;
  product: string;
  amount: number;
  sellerName?: string;
  sellerUserId?: string;
  rating: number;
  review: string;
  messageId?: string;
  channelId?: string;
  createdAt: number;
}

export interface TranscriptEntry {
  id: string;
  ticketCode: string;
  ticketType: TicketType;
  userId?: string;
  channelId: string;
  closedByTag: string;
  messageCount: number;
  fileName: string;
  content: string;
  postedChannelId?: string;
  postedMessageId?: string;
  createdAt: number;
}

export interface AnnouncementTemplate {
  id: string;
  name: string;
  categoryId?: string;
  channelId?: string;
  sendToCategory?: boolean;
  message: string;
  footerText?: string;
  asEmbed: boolean;
  embedColor: string;
  bannerUrl?: string;
  bannerPosition: 'top' | 'bottom';
  mentionMode: 'none' | 'everyone' | 'here' | 'role';
  mentionRoleId?: string;
  updatedAt: number;
}

export interface ActivityLogEntry {
  id: string;
  timestamp: number;
  type: LogCategory;
  summary: string;
  detail: string;
}

export interface BotStatusSnapshot {
  connected: boolean;
  state: BotConnectionState;
  errorMessage: string | null;
  botTag: string | null;
  botId: string | null;
  avatarUrl: string | null;
  pingMs: number | null;
  uptimeMs: number;
  startedAt: number;
  guildCount: number;
  memberCount: number;
  guilds: GuildSummary[];
  keepAliveUrl: string;
  tokenConfigured: boolean;
  slashCommandsRegistered: number;
  privilegedIntentsFallback: boolean;
  primaryGuildId: string;
}

export interface VercelBridgeConfig {
  enabled: boolean;
  vercelAppUrl: string;
  deployHookUrl: string;
  autoSyncOnChange: boolean;
  syncSecret: string;
  lastSyncAt: number | null;
  lastSyncDirection: 'push' | 'pull' | 'deploy' | 'test' | null;
  lastSyncStatus: 'ok' | 'error' | null;
  lastSyncMessage: string | null;
}

export interface VercelBridgeStatus {
  enabled: boolean;
  vercelAppUrl: string;
  hasDeployHook: boolean;
  deployHookHint: string | null;
  autoSyncOnChange: boolean;
  hasSyncSecret: boolean;
  syncSecretHint: string | null;
  secretSource: 'env' | 'store' | 'none';
  aiStudioUrl: string;
  lastSyncAt: number | null;
  lastSyncDirection: 'push' | 'pull' | 'deploy' | 'test' | null;
  lastSyncStatus: 'ok' | 'error' | null;
  lastSyncMessage: string | null;
}

export type MusicLoopMode = 'off' | 'track' | 'queue';

export type MusicSourceKind = 'youtube' | 'spotify' | 'soundcloud' | 'direct' | 'other';

export interface MusicTrackSummary {
  id: string;
  title: string;
  artist: string;
  url: string;
  source: MusicSourceKind;
  durationSec: number | null;
  durationFormatted: string;
  thumbnailUrl: string | null;
  requestedBy: string;
}

export interface Music247Config {
  enabled: boolean;
  voiceChannelId: string;
  textChannelId: string | null;
}

export interface ActiveMusicGuildSummary {
  guildId: string;
  guildName: string;
  voiceChannelId: string;
  voiceChannelName: string;
  state: 'idle' | 'playing' | 'paused' | 'buffering';
  nowPlayingTitle: string | null;
}

export interface AvailableMusicGuildSummary {
  id: string;
  name: string;
  voiceConnected: boolean;
  voiceChannelId: string | null;
  voiceChannelName: string | null;
}

export interface MusicGuildSnapshot {
  guildId: string;
  guildName?: string | null;
  connected: boolean;
  voiceChannelId: string | null;
  voiceChannelName: string | null;
  state: 'idle' | 'playing' | 'paused' | 'buffering';
  volume: number;
  loopMode: MusicLoopMode;
  autoplay: boolean;
  mode247: boolean;
  invitedByUserId?: string | null;
  nowPlaying: MusicTrackSummary | null;
  queue: MusicTrackSummary[];
  lastError: string | null;
  activeGuilds?: ActiveMusicGuildSummary[];
  availableGuilds?: AvailableMusicGuildSummary[];
}

export interface DashboardPayload {
  status: BotStatusSnapshot;
  settings: BotSettings;
  commands: CustomCommand[];
  autoResponders: AutoResponderRule[];
  logs: ActivityLogEntry[];
  guildData: GuildViennaData | null;
  structureSnapshots?: Record<string, GuildStructureSnapshot>;
  bridgeStatus?: VercelBridgeStatus;
  sharedProducts?: SharedProduct[];
}

export interface MemberWallet {
  userId: string;
  tag: string;
  balance: number;
  totalDeposited: number;
  totalSpent: number;
  isReseller: boolean;
  updatedAt: number;
}

export interface WalletLedgerEntry {
  id: string;
  userId: string;
  tag: string;
  type: 'deposit' | 'spend' | 'refund' | 'adjust';
  amount: number;
  balanceAfter: number;
  note: string;
  actor: string;
  createdAt: number;
}

export interface StoreProConfig {
  qrisStaticPayload: string;
  pricePer100Robux: number;
  avgMinutesPerOrder: number;
  queueChannelId: string;
  queueMessageId: string;
  restockRoleId: string;
  promoRoleId: string;
  notifyChannelId: string;
  resellerDiscountPercent: number;
  lastRestockAt: number | null;
  balances: Record<string, MemberWallet>;
  ledger: WalletLedgerEntry[];
}

export interface OrderQueueSnapshot {
  activeOrderCount: number;
  pendingReviewCount: number;
  unpaidOrderCount: number;
  totalInQueue: number;
  avgMinutesPerOrder: number;
  estimatedWaitMinutes: number;
  updatedAt: number;
}
