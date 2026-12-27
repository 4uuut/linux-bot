import crypto from 'node:crypto';
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  type Guild,
} from 'discord.js';
import type {
  GiveawayBonusRole,
  GiveawayEntry,
  GiveawayPrizeMode,
  GiveawayRecord,
  GuildViennaData,
  PromoCode,
} from '../src/types.ts';
import { ensureLevelingData } from './leveling.ts';
import { MAX_PROMO_CODES_PER_GUILD, normalizePromoCode } from './promo.ts';
import { formatRupiah } from './utils.ts';

export const MAX_GIVEAWAYS_PER_GUILD = 40;

const LEVEL_ROLE_BONUS_MAP: Record<number, number> = {
  5: 1,
  10: 1,
  20: 2,
  35: 3,
  50: 5,
};

export function ensureGiveaways(gData: GuildViennaData): GiveawayRecord[] {
  if (!Array.isArray(gData.giveaways)) {
    gData.giveaways = [];
  }
  return gData.giveaways;
}

export function createGiveawayRecord(params: {
  guildId: string;
  channelId: string;
  title: string;
  description?: string;
  bannerUrl?: string;
  durationMinutes: number;
  winnerCount?: number;
  prizeMode?: GiveawayPrizeMode;
  voucherDiscount?: number;
  voucherMinOrder?: number;
  prizeRoleId?: string;
  requiredRoleId?: string;
  minLevel?: number;
  minInvites?: number;
  minPaidOrders?: number;
  buyerBonusTickets?: number;
  invitesPerBonusTicket?: number;
  levelRoleMultiplierEnabled?: boolean;
  bonusRoles?: GiveawayBonusRole[];
  claimMinutes?: number;
  hostId: string;
  hostTag: string;
  now?: number;
}): GiveawayRecord {
  const now = params.now ?? Date.now();
  const safeDurationMin = Math.max(1, Math.min(60 * 24 * 30, Math.round(params.durationMinutes || 60)));
  const prizeMode: GiveawayPrizeMode =
    params.prizeMode === 'robux_voucher' || params.prizeMode === 'role' ? params.prizeMode : 'custom';
  return {
    id: crypto.randomUUID().slice(0, 8),
    guildId: params.guildId,
    channelId: params.channelId,
    messageId: null,
    title: params.title.trim().slice(0, 120),
    description: (params.description ?? '').trim().slice(0, 1000),
    bannerUrl: (params.bannerUrl ?? '').trim().slice(0, 600),
    winnerCount: Math.max(1, Math.min(20, Math.floor(params.winnerCount ?? 1))),
    prizeMode,
    voucherDiscount:
      prizeMode === 'robux_voucher' ? Math.max(100, Math.floor(params.voucherDiscount ?? 5000)) : undefined,
    voucherMinOrder:
      prizeMode === 'robux_voucher' ? Math.max(0, Math.floor(params.voucherMinOrder ?? 0)) : undefined,
    prizeRoleId: prizeMode === 'role' ? (params.prizeRoleId ?? '').trim() : undefined,
    requiredRoleId: (params.requiredRoleId ?? '').trim() || undefined,
    minLevel: Math.max(0, Math.floor(params.minLevel ?? 0)),
    minInvites: Math.max(0, Math.floor(params.minInvites ?? 0)),
    minPaidOrders: Math.max(0, Math.floor(params.minPaidOrders ?? 0)),
    buyerBonusTickets: Math.max(0, Math.min(20, Math.floor(params.buyerBonusTickets ?? 2))),
    invitesPerBonusTicket: Math.max(0, Math.min(25, Math.floor(params.invitesPerBonusTicket ?? 3))),
    levelRoleMultiplierEnabled: params.levelRoleMultiplierEnabled !== false,
    bonusRoles: Array.isArray(params.bonusRoles) ? params.bonusRoles.slice(0, 10) : [],
    claimMinutes: Math.max(0, Math.min(60 * 48, Math.floor(params.claimMinutes ?? 30))),
    hostId: params.hostId,
    hostTag: params.hostTag,
    entries: [],
    winners: [],
    fairSeedHash: null,
    status: 'active',
    createdAt: now,
    endsAt: now + safeDurationMin * 60_000,
    endedAt: null,
  };
}

export function evaluateGiveawayEntry(params: {
  gw: GiveawayRecord;
  gData: GuildViennaData;
  userId: string;
  memberRoleIds: Set<string>;
}): { ok: true; tickets: number; breakdown: string[] } | { ok: false; reason: string } {
  const { gw, gData, userId, memberRoleIds } = params;
  if (gw.status !== 'active') {
    return { ok: false, reason: 'Giveaway ini sudah berakhir atau dibatalkan.' };
  }
  if (gw.requiredRoleId && !memberRoleIds.has(gw.requiredRoleId)) {
    return {
      ok: false,
      reason: `Kamu wajib memiliki role <@&${gw.requiredRoleId}> untuk ikut giveaway ini.`,
    };
  }
  const levelProfile = gData.levelProfiles?.[userId];
  const userLevel = levelProfile?.level ?? 0;
  if (gw.minLevel > 0 && userLevel < gw.minLevel) {
    return {
      ok: false,
      reason: `Minimal **Level ${gw.minLevel}** untuk ikut (level kamu sekarang: **Level ${userLevel}**). Aktif chat/foto/reaksi/voice untuk naik level!`,
    };
  }
  const userInvites = gData.inviteCounts?.[userId] ?? 0;
  if (gw.minInvites > 0 && userInvites < gw.minInvites) {
    return {
      ok: false,
      reason: `Minimal **${gw.minInvites} invite** untuk ikut (invite kamu sekarang: **${userInvites}**).`,
    };
  }
  const paidOrders = gData.customerProfiles?.[userId]?.paidCount ?? 0;
  if (gw.minPaidOrders > 0 && paidOrders < gw.minPaidOrders) {
    return {
      ok: false,
      reason: `Khusus pembeli yang punya minimal **${gw.minPaidOrders} transaksi ACC** (transaksi kamu: **${paidOrders}**).`,
    };
  }

  let tickets = 1;
  const breakdown: string[] = ['1 tiket dasar'];

  if (gw.buyerBonusTickets > 0 && paidOrders > 0) {
    tickets += gw.buyerBonusTickets;
    breakdown.push(`+${gw.buyerBonusTickets} bonus Pembeli Setia (${paidOrders}x order)`);
  }

  if (gw.invitesPerBonusTicket > 0 && userInvites >= gw.invitesPerBonusTicket) {
    const invBonus = Math.min(10, Math.floor(userInvites / gw.invitesPerBonusTicket));
    if (invBonus > 0) {
      tickets += invBonus;
      breakdown.push(`+${invBonus} bonus Invite (${userInvites} invite)`);
    }
  }

  if (gw.levelRoleMultiplierEnabled) {
    const { config: lvlCfg } = ensureLevelingData(gData);
    let bestBonus = 0;
    let bestName = '';
    for (const r of lvlCfg.rewards) {
      if (!r.roleId || !memberRoleIds.has(r.roleId)) continue;
      const bonus = LEVEL_ROLE_BONUS_MAP[r.level] ?? Math.max(1, Math.floor(r.level / 10));
      if (bonus > bestBonus) {
        bestBonus = bonus;
        bestName = r.roleName;
      }
    }
    if (bestBonus > 0) {
      tickets += bestBonus;
      breakdown.push(`+${bestBonus} bonus Role Level (${bestName})`);
    }
  }

  for (const br of gw.bonusRoles ?? []) {
    if (br.roleId && br.bonusTickets > 0 && memberRoleIds.has(br.roleId)) {
      tickets += br.bonusTickets;
      breakdown.push(`+${br.bonusTickets} bonus Role ${br.roleName}`);
    }
  }

  return { ok: true, tickets, breakdown };
}

export function getTotalTickets(gw: GiveawayRecord): number {
  return gw.entries.reduce((sum, e) => sum + Math.max(1, e.tickets), 0);
}

export function computeWinOddsPct(userTickets: number, totalTickets: number, winnerCount: number): number {
  if (userTickets <= 0 || totalTickets <= 0) return 0;
  if (winnerCount >= 1 && userTickets >= totalTickets) return 100;
  // Probability of being drawn at least once in k weighted draws (approx exact for 1, tight upper cap for >1)
  const single = Math.min(1, userTickets / totalTickets);
  const prob = 1 - Math.pow(1 - single, Math.max(1, winnerCount));
  return Math.min(100, Math.round(prob * 1000) / 10);
}

export function registerGiveawayEntry(params: {
  gw: GiveawayRecord;
  gData: GuildViennaData;
  userId: string;
  userTag: string;
  memberRoleIds: Set<string>;
  now?: number;
}):
  | {
      ok: true;
      updated: boolean;
      entry: GiveawayEntry;
      totalTickets: number;
      oddsPct: number;
    }
  | { ok: false; reason: string } {
  const { gw, gData, userId, userTag, memberRoleIds, now = Date.now() } = params;
  const check = evaluateGiveawayEntry({ gw, gData, userId, memberRoleIds });
  if (!check.ok) return check;

  const existing = gw.entries.find((e) => e.userId === userId);
  let entry: GiveawayEntry;
  let updated = false;
  if (existing) {
    existing.tag = userTag;
    existing.tickets = check.tickets;
    existing.breakdown = check.breakdown;
    entry = existing;
    updated = true;
  } else {
    entry = {
      userId,
      tag: userTag,
      tickets: check.tickets,
      breakdown: check.breakdown,
      enteredAt: now,
    };
    gw.entries.push(entry);
  }
  const totalTickets = getTotalTickets(gw);
  const oddsPct = computeWinOddsPct(entry.tickets, totalTickets, gw.winnerCount);
  return { ok: true, updated, entry, totalTickets, oddsPct };
}

export function drawProvablyFairWinners(params: {
  gw: GiveawayRecord;
  excludeUserIds?: Set<string>;
  count?: number;
  seedOverride?: string;
  now?: number;
}): {
  winners: GiveawayEntry[];
  fairSeedHash: string;
  rawSeed: string;
} {
  const { gw, excludeUserIds = new Set(), count = gw.winnerCount, now = Date.now() } = params;
  const pool = gw.entries
    .filter((e) => !excludeUserIds.has(e.userId))
    .slice()
    .sort((a, b) => a.userId.localeCompare(b.userId));

  const rawSeed = params.seedOverride ?? crypto.randomBytes(12).toString('hex');
  const poolDigest = pool.map((e) => `${e.userId}:${e.tickets}`).join('|');
  const fairSeedHash = crypto
    .createHash('sha256')
    .update(`${gw.id}:${rawSeed}:${poolDigest}:${now}`)
    .digest('hex')
    .slice(0, 16)
    .toUpperCase();

  const picked: GiveawayEntry[] = [];
  const remaining = pool.slice();
  const targetCount = Math.min(Math.max(1, count), remaining.length);

  for (let round = 0; round < targetCount; round += 1) {
    const totalWeight = remaining.reduce((sum, e) => sum + Math.max(1, e.tickets), 0);
    if (totalWeight <= 0) break;
    const roundHash = crypto
      .createHash('sha256')
      .update(`${fairSeedHash}:${round}:${remaining.length}`)
      .digest();
    const randInt = roundHash.readUInt32BE(0);
    let cursor = randInt % totalWeight;
    let pickIdx = 0;
    for (let i = 0; i < remaining.length; i += 1) {
      cursor -= Math.max(1, remaining[i].tickets);
      if (cursor < 0) {
        pickIdx = i;
        break;
      }
    }
    const [winner] = remaining.splice(pickIdx, 1);
    if (winner) picked.push(winner);
  }

  return { winners: picked, fairSeedHash, rawSeed };
}

export function buildGiveawayButtons(gw: GiveawayRecord): ActionRowBuilder<ButtonBuilder> {
  if (gw.status !== 'active') {
    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(`gw_ended:${gw.id}`)
        .setLabel(gw.status === 'cancelled' ? 'Giveaway Dibatalkan' : 'Giveaway Selesai')
        .setEmoji(gw.status === 'cancelled' ? '✖️' : '🏁')
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(true),
      new ButtonBuilder()
        .setCustomId(`gw_proof:${gw.id}`)
        .setLabel('Bukti Fair Draw')
        .setEmoji('🔍')
        .setStyle(ButtonStyle.Primary)
    );
    if (gw.status === 'ended' && gw.winners.length > 0) {
      row.addComponents(
        new ButtonBuilder()
          .setCustomId(`gw_claim:${gw.id}`)
          .setLabel('Klaim Hadiah')
          .setEmoji('🎁')
          .setStyle(ButtonStyle.Success)
      );
    }
    return row;
  }
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`gw_join:${gw.id}`)
      .setLabel('Ikut Giveaway')
      .setEmoji('🎟️')
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(`gw_odds:${gw.id}`)
      .setLabel('Cek Peluangku')
      .setEmoji('📊')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(`gw_list:${gw.id}`)
      .setLabel('Peserta')
      .setEmoji('📜')
      .setStyle(ButtonStyle.Secondary)
  );
}

export function buildGiveawayEmbed(gw: GiveawayRecord, guildName: string): EmbedBuilder {
  const totalTickets = getTotalTickets(gw);
  const endsUnix = Math.floor(gw.endsAt / 1000);
  const reqParts: string[] = [];
  if (gw.requiredRoleId) reqParts.push(`Role <@&${gw.requiredRoleId}>`);
  if (gw.minLevel > 0) reqParts.push(`Min. **Level ${gw.minLevel}**`);
  if (gw.minInvites > 0) reqParts.push(`Min. **${gw.minInvites} invite**`);
  if (gw.minPaidOrders > 0) reqParts.push(`Min. **${gw.minPaidOrders}x beli (ACC)**`);

  const bonusParts: string[] = [];
  if (gw.levelRoleMultiplierEnabled) bonusParts.push('🏅 Role Level (+1 s/d +5 tiket)');
  if (gw.buyerBonusTickets > 0) bonusParts.push(`🛒 Pembeli Setia (+${gw.buyerBonusTickets} tiket)`);
  if (gw.invitesPerBonusTicket > 0) bonusParts.push(`📨 Invite (+1 tiket / ${gw.invitesPerBonusTicket} invite)`);
  for (const br of gw.bonusRoles ?? []) {
    bonusParts.push(`✨ ${br.roleName} (+${br.bonusTickets} tiket)`);
  }

  const prizeMeta =
    gw.prizeMode === 'robux_voucher'
      ? `Voucher Diskon Robux **${formatRupiah(gw.voucherDiscount ?? 5000)}** (otomatis DM pemenang!)`
      : gw.prizeMode === 'role' && gw.prizeRoleId
        ? `Role Otomatis <@&${gw.prizeRoleId}>`
        : gw.title;

  if (gw.status === 'active') {
    const embed = new EmbedBuilder()
      .setColor(0xec4899)
      .setTitle(`🎁 GIVEAWAY • ${gw.title}`)
      .setDescription(
        [
          gw.description || 'Klik tombol **Ikut Giveaway** di bawah! Semakin aktif di server, semakin banyak tiket peluang menangmu.',
          '',
          `🏆 **Hadiah:** ${prizeMeta}`,
          `👑 **Pemenang:** **${gw.winnerCount}** orang`,
          `⏳ **Berakhir:** <t:${endsUnix}:R> (<t:${endsUnix}:f>)`,
          gw.claimMinutes > 0 ? `⏱️ **Batas Klaim:** **${gw.claimMinutes} menit** setelah diundi` : '',
          `🎯 **Syarat:** ${reqParts.length > 0 ? reqParts.join(' · ') : 'Terbuka untuk semua member!'}`,
          bonusParts.length > 0 ? `⚡ **Bonus Tiket:**\n${bonusParts.map((b) => `└ ${b}`).join('\n')}` : '',
        ]
          .filter(Boolean)
          .join('\n')
      )
      .addFields(
        { name: 'Peserta Unik', value: `**${gw.entries.length}** member`, inline: true },
        { name: 'Total Tiket', value: `**${totalTickets}** tiket`, inline: true },
        { name: 'Host', value: `<@${gw.hostId}>`, inline: true }
      )
      .setFooter({ text: `${guildName} • ID #${gw.id} • Weighted Fair Draw (SHA-256)` })
      .setTimestamp(gw.endsAt);

    if (gw.bannerUrl && /^https?:\/\//i.test(gw.bannerUrl)) {
      embed.setImage(gw.bannerUrl);
    }
    return embed;
  }

  const winnerLines =
    gw.winners.length > 0
      ? gw.winners.map(
          (w, idx) =>
            `${idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : '🎉'} <@${w.userId}> (\`${w.tickets} tiket\`)` +
            (w.promoCode ? ' · 🎟️ Voucher dikirim via DM' : '') +
            (w.roleGranted ? ' · 🏅 Role diberikan otomatis' : '')
        )
      : ['_Tidak ada peserta yang memenuhi syarat._'];

  const endedEmbed = new EmbedBuilder()
    .setColor(gw.status === 'cancelled' ? 0x64748b : 0x10b981)
    .setTitle(
      gw.status === 'cancelled'
        ? `✖️ GIVEAWAY DIBATALKAN • ${gw.title}`
        : `🏁 HASIL GIVEAWAY • ${gw.title}`
    )
    .setDescription(
      [
        `🏆 **Hadiah:** ${prizeMeta}`,
        '',
        '**Pemenang:**',
        ...winnerLines,
        '',
        gw.claimMinutes > 0 && gw.winners.length > 0
          ? `⏱️ Silakan klaim hadiah dalam **${gw.claimMinutes} menit** dengan membuka tiket di server!`
          : '',
        gw.fairSeedHash ? `🔐 **Bukti Undian Adil (SHA-256):** \`${gw.fairSeedHash}\`` : '',
      ]
        .filter(Boolean)
        .join('\n')
    )
    .addFields(
      { name: 'Total Peserta', value: `${gw.entries.length} member`, inline: true },
      { name: 'Total Tiket', value: `${totalTickets} tiket`, inline: true },
      { name: 'Host', value: `<@${gw.hostId}>`, inline: true }
    )
    .setFooter({ text: `${guildName} • ID #${gw.id} • Selesai` })
    .setTimestamp(gw.endedAt ?? Date.now());

  if (gw.bannerUrl && /^https?:\/\//i.test(gw.bannerUrl)) {
    endedEmbed.setImage(gw.bannerUrl);
  }
  return endedEmbed;
}

export async function finalizeGiveaway(params: {
  gw: GiveawayRecord;
  gData: GuildViennaData;
  guild?: Guild | null;
  reroll?: boolean;
  now?: number;
}): Promise<{
  winners: GiveawayRecord['winners'];
  fairSeedHash: string;
}> {
  const { gw, gData, guild, reroll = false, now = Date.now() } = params;
  const exclude = reroll ? new Set(gw.winners.map((w) => w.userId)) : new Set<string>();
  const draw = drawProvablyFairWinners({ gw, excludeUserIds: exclude, now });

  const resolvedWinners: GiveawayRecord['winners'] = [];
  for (const w of draw.winners) {
    let promoCode: string | undefined;
    let roleGranted = false;

    if (gw.prizeMode === 'robux_voucher') {
      const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
      const code = normalizePromoCode(`GW-${rand}`);
      const promo: PromoCode = {
        code,
        description: `Hadiah Giveaway "${gw.title}" untuk ${w.tag}`,
        discountType: 'fixed',
        discountValue: Math.max(100, Math.floor(gw.voucherDiscount ?? 5000)),
        minOrder: Math.max(0, Math.floor(gw.voucherMinOrder ?? 0)),
        maxUses: 1,
        usedCount: 0,
        expiresAt: now + 30 * 24 * 60 * 60 * 1000,
        active: true,
        createdAt: now,
        createdBy: `giveaway:${gw.id}`,
      };
      gData.promoCodes = [promo, ...(gData.promoCodes ?? [])].slice(0, MAX_PROMO_CODES_PER_GUILD);
      promoCode = promo.code;

      if (guild) {
        const member = await guild.members.fetch(w.userId).catch(() => null);
        if (member) {
          await member
            .send({
              content: `🎉 **SELAMAT! Kamu menang giveaway "${gw.title}" di ${guild.name}!**\n\n🎟️ Kode Voucher Diskon Robux Pribadi: **\`${promo.code}\`**\n💰 Potongan: **${formatRupiah(promo.discountValue)}**${promo.minOrder > 0 ? ` (min. belanja ${formatRupiah(promo.minOrder)})` : ''}\n⏳ Berlaku **30 hari** (1x pakai).\nCara pakai: ketik \`/promo pakai ${promo.code}\` di tiket pembelian!`,
            })
            .catch(() => undefined);
        }
      }
    } else if (gw.prizeMode === 'role' && gw.prizeRoleId && guild) {
      const member = await guild.members.fetch(w.userId).catch(() => null);
      if (member) {
        try {
          await member.roles.add(gw.prizeRoleId, `Pemenang Giveaway "${gw.title}" (#${gw.id})`);
          roleGranted = true;
        } catch {
          roleGranted = false;
        }
      }
    }

    resolvedWinners.push({
      userId: w.userId,
      tag: w.tag,
      tickets: w.tickets,
      promoCode,
      roleGranted,
      drawnAt: now,
    });
  }

  gw.winners = resolvedWinners;
  gw.fairSeedHash = draw.fairSeedHash;
  gw.status = 'ended';
  gw.endedAt = now;

  if (guild) {
    try {
      const ch =
        guild.channels.cache.get(gw.channelId) ??
        (await guild.channels.fetch(gw.channelId).catch(() => null));
      if (ch && ch.isTextBased() && 'send' in ch) {
        const embed = buildGiveawayEmbed(gw, guild.name);
        const row = buildGiveawayButtons(gw);
        if (gw.messageId && 'messages' in ch && ch.messages?.fetch) {
          const orig = await ch.messages.fetch(gw.messageId).catch(() => null);
          if (orig && 'edit' in orig) {
            await orig.edit({ embeds: [embed], components: [row] }).catch(() => undefined);
          }
        }
        const announceText =
          resolvedWinners.length > 0
            ? `🎉 ${reroll ? '**REROLL!** ' : ''}Selamat kepada ${resolvedWinners.map((w) => `<@${w.userId}>`).join(', ')} yang memenangkan **${gw.title}**! (Fair Hash: \`${gw.fairSeedHash}\`)`
            : `Giveaway **${gw.title}** berakhir tanpa peserta yang memenuhi syarat.`;
        await ch
          .send({
            content: announceText,
            embeds: [embed],
            allowedMentions: { users: resolvedWinners.map((w) => w.userId), parse: [] },
          })
          .catch(() => undefined);
      }
    } catch {
      // Ignore Discord post error so state stays finalized
    }
  }

  return { winners: resolvedWinners, fairSeedHash: draw.fairSeedHash };
}
