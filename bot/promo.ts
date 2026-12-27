import { EmbedBuilder } from 'discord.js';
import type {
  CustomerProfile,
  GuildViennaData,
  PromoCode,
  PromoRetentionConfig,
  QrisInvoice,
} from '../src/types.ts';
import { formatRupiah } from './utils.ts';

export const MAX_PROMO_CODES_PER_GUILD = 50;
export const DEFAULT_POINTS_PER_RUPIAH = 10_000;
export const DEFAULT_SILVER_THRESHOLD = 100_000;
export const DEFAULT_GOLD_THRESHOLD = 500_000;
export const DEFAULT_SULTAN_THRESHOLD = 1_500_000;

export const DEFAULT_FOLLOWUP_TEMPLATE =
  'Terima kasih sudah berbelanja **{produk}** (#{kode}) di **{server}**! 🎉\nKamu mendapat **+{poin} poin loyalitas** (total: **{total_poin} poin**, tier **{tier}**).\n{bonus_promo}';

export function createDefaultPromoConfig(): PromoRetentionConfig {
  return {
    loyaltyEnabled: true,
    pointsPerRupiah: DEFAULT_POINTS_PER_RUPIAH,
    silverThreshold: DEFAULT_SILVER_THRESHOLD,
    goldThreshold: DEFAULT_GOLD_THRESHOLD,
    sultanThreshold: DEFAULT_SULTAN_THRESHOLD,
    rewardRoleId: '',
    rewardMinSpent: DEFAULT_GOLD_THRESHOLD,
    promoChannelId: '',
    followUpEnabled: true,
    followUpMessage: DEFAULT_FOLLOWUP_TEMPLATE,
    updatedAt: Date.now(),
  };
}

export function ensurePromoConfig(gData: GuildViennaData): PromoRetentionConfig {
  if (!gData.promoConfig) {
    gData.promoConfig = createDefaultPromoConfig();
  }
  return gData.promoConfig;
}

export function normalizePromoCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 24);
}

export function isValidPromoCodeFormat(code: string): boolean {
  return /^[A-Z0-9_-]{3,24}$/.test(code);
}

export function evaluatePromoForInvoice(
  promo: PromoCode,
  invoice: QrisInvoice,
  now = Date.now()
): { ok: true; originalAmount: number; discountAmount: number; finalAmount: number } | { ok: false; reason: string } {
  if (invoice.status !== 'unpaid' && invoice.status !== 'pending') {
    return { ok: false, reason: 'Kode promo hanya bisa dipakai sebelum invoice di-ACC/ditolak.' };
  }
  if (invoice.appliedPromoCode) {
    return {
      ok: false,
      reason: `Invoice ini sudah memakai kode promo **${invoice.appliedPromoCode}** (maksimal 1 kode per transaksi).`,
    };
  }
  if (!promo.active) {
    return { ok: false, reason: `Kode promo **${promo.code}** sedang tidak aktif.` };
  }
  if (promo.expiresAt !== null && promo.expiresAt <= now) {
    return { ok: false, reason: `Kode promo **${promo.code}** sudah kedaluwarsa.` };
  }
  if (promo.maxUses > 0 && promo.usedCount >= promo.maxUses) {
    return { ok: false, reason: `Kuota kode promo **${promo.code}** sudah habis.` };
  }
  const baseAmount =
    typeof invoice.originalAmount === 'number' && invoice.originalAmount > 0
      ? invoice.originalAmount
      : invoice.amount;
  if (!Number.isFinite(baseAmount) || baseAmount <= 0) {
    return {
      ok: false,
      reason: 'Nominal invoice belum ditentukan sehingga potongan belum bisa dihitung otomatis.',
    };
  }
  if (promo.minOrder > 0 && baseAmount < promo.minOrder) {
    return {
      ok: false,
      reason: `Minimal belanja untuk kode **${promo.code}** adalah **${formatRupiah(promo.minOrder)}**.`,
    };
  }

  let discount =
    promo.discountType === 'percent'
      ? Math.floor((baseAmount * Math.min(95, Math.max(1, promo.discountValue))) / 100)
      : Math.floor(Math.max(0, promo.discountValue));
  // Never discount below Rp 1 so QRIS/invoice amounts stay positive and verifiable.
  if (discount >= baseAmount) {
    discount = Math.max(0, baseAmount - 1);
  }
  if (discount <= 0) {
    return { ok: false, reason: 'Potongan promo tidak valid untuk nominal ini.' };
  }
  return {
    ok: true,
    originalAmount: baseAmount,
    discountAmount: discount,
    finalAmount: baseAmount - discount,
  };
}

export function applyPromoCodeToInvoice(
  gData: GuildViennaData,
  rawCode: string,
  invoice: QrisInvoice,
  now = Date.now()
): { ok: true; promo: PromoCode; originalAmount: number; discountAmount: number; finalAmount: number } | { ok: false; reason: string } {
  const code = normalizePromoCode(rawCode);
  if (!isValidPromoCodeFormat(code)) {
    return { ok: false, reason: 'Format kode promo tidak valid (3–24 huruf/angka).' };
  }
  const promo = (gData.promoCodes ?? []).find((p) => p.code === code);
  if (!promo) {
    return { ok: false, reason: `Kode promo **${code}** tidak ditemukan.` };
  }
  const check = evaluatePromoForInvoice(promo, invoice, now);
  if (!check.ok) return check;

  invoice.originalAmount = check.originalAmount;
  invoice.discountAmount = check.discountAmount;
  invoice.appliedPromoCode = promo.code;
  invoice.amount = check.finalAmount;
  invoice.updatedAt = now;
  promo.usedCount += 1;

  return {
    ok: true,
    promo,
    originalAmount: check.originalAmount,
    discountAmount: check.discountAmount,
    finalAmount: check.finalAmount,
  };
}

export type CustomerTier = 'Bronze' | 'Silver' | 'Gold' | 'Sultan';

export function resolveCustomerTier(totalSpent: number, cfg: PromoRetentionConfig): CustomerTier {
  if (totalSpent >= cfg.sultanThreshold) return 'Sultan';
  if (totalSpent >= cfg.goldThreshold) return 'Gold';
  if (totalSpent >= cfg.silverThreshold) return 'Silver';
  return 'Bronze';
}

export function getTierEmoji(tier: CustomerTier): string {
  switch (tier) {
    case 'Sultan':
      return '👑';
    case 'Gold':
      return '🥇';
    case 'Silver':
      return '🥈';
    default:
      return '🥉';
  }
}

export function awardLoyaltyForPaidInvoice(
  gData: GuildViennaData,
  invoice: QrisInvoice,
  buyerTag?: string,
  now = Date.now()
): {
  awarded: boolean;
  pointsEarned: number;
  profile: CustomerProfile | null;
  tier: CustomerTier;
  tierUpgraded: boolean;
  shouldGrantVipRole: boolean;
} {
  const cfg = ensurePromoConfig(gData);
  const buyerId = invoice.buyerId ?? invoice.submittedById;
  if (!buyerId || invoice.loyaltyAwarded) {
    return {
      awarded: false,
      pointsEarned: 0,
      profile: buyerId ? (gData.customerProfiles?.[buyerId] ?? null) : null,
      tier: buyerId ? resolveCustomerTier(gData.customerProfiles?.[buyerId]?.totalSpent ?? 0, cfg) : 'Bronze',
      tierUpgraded: false,
      shouldGrantVipRole: false,
    };
  }

  if (!gData.customerProfiles) gData.customerProfiles = {};
  const existing = gData.customerProfiles[buyerId] ?? {
    userId: buyerId,
    tag: buyerTag || `User ${buyerId.slice(-4)}`,
    paidCount: 0,
    totalSpent: 0,
    points: 0,
    lastOrderAt: 0,
    vipGranted: false,
  };
  const prevTier = resolveCustomerTier(existing.totalSpent, cfg);
  const spentAmount = Number.isFinite(invoice.amount) && invoice.amount > 0 ? invoice.amount : 0;
  const divisor = Math.max(100, cfg.pointsPerRupiah || DEFAULT_POINTS_PER_RUPIAH);
  const pointsEarned = cfg.loyaltyEnabled && spentAmount > 0 ? Math.max(1, Math.floor(spentAmount / divisor)) : 0;

  existing.tag = buyerTag || existing.tag;
  existing.paidCount += 1;
  existing.totalSpent += spentAmount;
  existing.points += pointsEarned;
  existing.lastOrderAt = now;
  existing.lastProduct = invoice.product;
  gData.customerProfiles[buyerId] = existing;
  invoice.loyaltyAwarded = true;

  const nextTier = resolveCustomerTier(existing.totalSpent, cfg);
  const shouldGrantVipRole =
    Boolean(cfg.rewardRoleId) &&
    !existing.vipGranted &&
    cfg.rewardMinSpent > 0 &&
    existing.totalSpent >= cfg.rewardMinSpent;

  return {
    awarded: true,
    pointsEarned,
    profile: existing,
    tier: nextTier,
    tierUpgraded: nextTier !== prevTier,
    shouldGrantVipRole,
  };
}

export function renderFollowUpMessage(
  template: string | undefined,
  vars: {
    serverName: string;
    product: string;
    ticketCode: string;
    pointsEarned: number;
    totalPoints: number;
    tier: CustomerTier;
    activePromoCode?: string;
  }
): string {
  const base = (template ?? '').trim() || DEFAULT_FOLLOWUP_TEMPLATE;
  const bonusPromo = vars.activePromoCode
    ? `🎁 Gunakan kode promo **${vars.activePromoCode}** untuk belanja berikutnya!`
    : 'Sampai jumpa di pesanan berikutnya ya!';
  return base
    .replace(/\{server\}/gi, vars.serverName)
    .replace(/\{produk\}/gi, vars.product)
    .replace(/\{kode\}/gi, vars.ticketCode)
    .replace(/\{poin\}/gi, String(vars.pointsEarned))
    .replace(/\{total_poin\}/gi, String(vars.totalPoints))
    .replace(/\{tier\}/gi, `${getTierEmoji(vars.tier)} ${vars.tier}`)
    .replace(/\{bonus_promo\}/gi, bonusPromo);
}

export function buildPromoCardEmbed(promo: PromoCode, guildName: string, now = Date.now()): EmbedBuilder {
  const discountLabel =
    promo.discountType === 'percent'
      ? `Diskon **${promo.discountValue}%**`
      : `Potongan **${formatRupiah(promo.discountValue)}**`;
  const isExpired = promo.expiresAt !== null && promo.expiresAt <= now;
  const isSoldOut = promo.maxUses > 0 && promo.usedCount >= promo.maxUses;
  const isInactive = !promo.active;
  const remaining = promo.maxUses > 0 ? Math.max(0, promo.maxUses - promo.usedCount) : null;
  const quotaLabel =
    promo.maxUses > 0
      ? isSoldOut
        ? `${promo.usedCount}/${promo.maxUses} terpakai (**HABIS**)`
        : `${promo.usedCount}/${promo.maxUses} terpakai (sisa **${remaining}**)`
      : `${promo.usedCount} terpakai (tanpa batas)`;
  const expLabel = promo.expiresAt
    ? isExpired
      ? 'Sudah berakhir'
      : `<t:${Math.floor(promo.expiresAt / 1000)}:R>`
    : 'Berlaku terus';

  const statusTag = isSoldOut
    ? ' • HABIS'
    : isExpired
      ? ' • KEDALUWARSA'
      : isInactive
        ? ' • NONAKTIF'
        : '';
  const color = isSoldOut || isExpired || isInactive ? 0x64748b : 0xec4899;
  const usageNote =
    isSoldOut || isExpired || isInactive
      ? '_Kode promo ini sedang tidak dapat digunakan._'
      : `Gunakan perintah \`/promo pakai ${promo.code}\` di dalam tiket pembelian sebelum pembayaran di-ACC!`;

  return new EmbedBuilder()
    .setColor(color)
    .setTitle(`🎉 PROMO SPESIAL • Kode: ${promo.code}${statusTag}`)
    .setDescription(
      `${promo.description ? `${promo.description}\n\n` : ''}${discountLabel}\n${usageNote}`
    )
    .addFields(
      { name: 'Minimal Belanja', value: promo.minOrder > 0 ? formatRupiah(promo.minOrder) : 'Tanpa minimal', inline: true },
      { name: 'Kuota', value: quotaLabel, inline: true },
      { name: 'Berakhir', value: expLabel, inline: true }
    )
    .setFooter({ text: `${guildName} • Promo & Retensi Pembeli` })
    .setTimestamp();
}

export function recordPromoAnnouncement(
  promo: PromoCode,
  channelId: string,
  messageId: string
): void {
  if (!channelId || !messageId) return;
  const list = Array.isArray(promo.announcedMessages) ? promo.announcedMessages : [];
  const filtered = list.filter(
    (entry) => !(entry.channelId === channelId && entry.messageId === messageId)
  );
  filtered.unshift({ channelId, messageId });
  promo.announcedMessages = filtered.slice(0, 5);
}

interface PromoEditableMessage {
  id: string;
  author?: { id?: string };
  embeds?: Array<{ title?: string | null }>;
  edit?: (payload: Record<string, unknown>) => Promise<unknown>;
}

interface PromoSyncChannelLike {
  isTextBased?: () => boolean;
  messages?: {
    fetch?: (arg: string | { limit: number }) => Promise<unknown>;
  };
}

export async function syncPromoAnnouncementMessages(params: {
  guild: {
    name: string;
    channels?: { fetch?: (id: string) => Promise<unknown> };
  };
  gData: GuildViennaData;
  promo: PromoCode;
  botUserId?: string;
}): Promise<{ updated: number; discovered: boolean }> {
  const { guild, gData, promo, botUserId } = params;
  if (!guild.channels?.fetch) return { updated: 0, discovered: false };

  const embed = buildPromoCardEmbed(promo, guild.name);
  const targets = Array.isArray(promo.announcedMessages) ? [...promo.announcedMessages] : [];
  let updated = 0;
  let discovered = false;
  const validTargets: Array<{ channelId: string; messageId: string }> = [];

  for (const target of targets) {
    try {
      const ch = (await guild.channels.fetch(target.channelId)) as PromoSyncChannelLike | null;
      if (!ch || (ch.isTextBased && !ch.isTextBased()) || !ch.messages?.fetch) continue;
      const msg = (await ch.messages.fetch(target.messageId)) as PromoEditableMessage | null;
      if (!msg || typeof msg.edit !== 'function') continue;
      await msg.edit({ embeds: [embed], allowedMentions: { parse: [] } });
      validTargets.push(target);
      updated += 1;
    } catch {
      // Message or channel deleted/unreachable; drop stale reference
    }
  }

  // Fallback discovery: if no tracked message updated (e.g. promo announced before live-sync existed),
  // scan the latest 25 messages of the configured promoChannelId for this promo code card.
  if (updated === 0 && gData.promoConfig?.promoChannelId) {
    const chId = gData.promoConfig.promoChannelId;
    try {
      const ch = (await guild.channels.fetch(chId)) as PromoSyncChannelLike | null;
      if (ch && (!ch.isTextBased || ch.isTextBased()) && ch.messages?.fetch) {
        const fetched = (await ch.messages.fetch({ limit: 25 })) as { values?: () => IterableIterator<PromoEditableMessage> };
        const msgs = typeof fetched?.values === 'function' ? Array.from(fetched.values()) : [];
        const needle = `Kode: ${promo.code}`;
        for (const msg of msgs) {
          if (botUserId && msg.author?.id && msg.author.id !== botUserId) continue;
          const title = msg.embeds?.[0]?.title ?? '';
          if (title.includes(needle) && typeof msg.edit === 'function') {
            await msg.edit({ embeds: [embed], allowedMentions: { parse: [] } });
            validTargets.unshift({ channelId: chId, messageId: msg.id });
            updated += 1;
            discovered = true;
            break;
          }
        }
      }
    } catch {
      // Non-blocking
    }
  }

  if (validTargets.length > 0 || (promo.announcedMessages && promo.announcedMessages.length > 0)) {
    promo.announcedMessages = validTargets.slice(0, 5);
  }
  return { updated, discovered };
}

export function buildLoyaltyTopEmbed(
  profiles: Record<string, CustomerProfile> | undefined,
  cfg: PromoRetentionConfig,
  guildName: string
): EmbedBuilder {
  const ranked = Object.values(profiles ?? {})
    .sort((a, b) => b.totalSpent - a.totalSpent || b.points - a.points)
    .slice(0, 10);

  const lines =
    ranked.length > 0
      ? ranked.map((p, idx) => {
          const tier = resolveCustomerTier(p.totalSpent, cfg);
          return `**${idx + 1}.** <@${p.userId}> — ${getTierEmoji(tier)} ${tier} · **${p.points} poin** · ${p.paidCount}x (${formatRupiah(p.totalSpent)})`;
        })
      : ['Belum ada data pelanggan selesai.'];

  return new EmbedBuilder()
    .setColor(0xf59e0b)
    .setTitle(`🏆 Pelanggan Setia • ${guildName}`)
    .setDescription(lines.join('\n'))
    .setFooter({ text: `Rp ${cfg.pointsPerRupiah.toLocaleString('id-ID')} = 1 poin loyalitas` })
    .setTimestamp();
}
