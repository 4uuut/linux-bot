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
  status: 'unpaid' | 'pending' | 'paid' | 'denied';
  createdAt: number;
  updatedAt: number;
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
}
