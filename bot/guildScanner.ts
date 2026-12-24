import { ChannelType } from 'discord.js';
import type { Guild } from 'discord.js';
import type {
  GuildChannelSummary,
  GuildRoleSummary,
  GuildStructureSnapshot,
  GuildStructureTrigger,
} from '../src/types.ts';

function mapChannelRawType(type: ChannelType): {
  kind: GuildChannelSummary['type'];
  rawType: GuildChannelSummary['rawType'];
} {
  switch (type) {
    case ChannelType.GuildCategory:
      return { kind: 'category', rawType: 'category' };
    case ChannelType.GuildAnnouncement:
      return { kind: 'text', rawType: 'announcement' };
    case ChannelType.GuildVoice:
      return { kind: 'voice', rawType: 'voice' };
    case ChannelType.GuildStageVoice:
      return { kind: 'voice', rawType: 'stage' };
    case ChannelType.GuildForum:
      return { kind: 'text', rawType: 'forum' };
    case ChannelType.GuildMedia:
      return { kind: 'text', rawType: 'media' };
    case ChannelType.GuildText:
    default:
      return { kind: 'text', rawType: 'text' };
  }
}

const SUPPORTED_CHANNEL_TYPES = new Set<ChannelType>([
  ChannelType.GuildText,
  ChannelType.GuildAnnouncement,
  ChannelType.GuildCategory,
  ChannelType.GuildVoice,
  ChannelType.GuildStageVoice,
  ChannelType.GuildForum,
  ChannelType.GuildMedia,
]);

export function buildGuildStructureSnapshot(
  guild: Guild,
  trigger: GuildStructureTrigger
): GuildStructureSnapshot {
  const rawChannels = [...(guild.channels?.cache?.values?.() ?? [])].filter((ch) =>
    SUPPORTED_CHANNEL_TYPES.has(ch.type)
  );

  const categoryNameById = new Map<string, string>();
  for (const ch of rawChannels) {
    if (ch.type === ChannelType.GuildCategory) {
      categoryNameById.set(ch.id, ch.name);
    }
  }

  const channels: GuildChannelSummary[] = rawChannels
    .map((ch) => {
      const { kind, rawType } = mapChannelRawType(ch.type);
      const rawParentId = 'parentId' in ch ? (ch.parentId as string | null | undefined) : null;
      const parentId = kind === 'category' ? null : (rawParentId ?? null);
      const position = 'rawPosition' in ch && typeof ch.rawPosition === 'number'
        ? ch.rawPosition
        : 'position' in ch && typeof ch.position === 'number'
          ? ch.position
          : 0;
      const nsfw = 'nsfw' in ch ? Boolean(ch.nsfw) : false;
      const topic =
        'topic' in ch && typeof ch.topic === 'string' && ch.topic.trim()
          ? ch.topic.trim().slice(0, 140)
          : undefined;

      return {
        id: ch.id,
        name: ch.name,
        type: kind,
        rawType,
        parentId,
        parentName: parentId ? (categoryNameById.get(parentId) ?? null) : null,
        position,
        nsfw,
        ...(topic ? { topic } : {}),
      };
    })
    .sort((a, b) => {
      if (a.type === 'category' && b.type !== 'category') return -1;
      if (a.type !== 'category' && b.type === 'category') return 1;
      const parentCmp = (a.parentName ?? '').localeCompare(b.parentName ?? '');
      if (parentCmp !== 0) return parentCmp;
      return (a.position ?? 0) - (b.position ?? 0);
    })
    .slice(0, 500);

  const everyoneId = guild.roles?.everyone?.id ?? guild.id;
  const roles: GuildRoleSummary[] = [...(guild.roles?.cache?.values?.() ?? [])]
    .filter((r) => r.id !== everyoneId)
    .map((r) => {
      const colorHex =
        typeof r.hexColor === 'string' && /^#[0-9a-f]{6}$/i.test(r.hexColor)
          ? r.hexColor
          : undefined;
      const memberCount =
        r.members && typeof r.members.size === 'number' ? r.members.size : undefined;
      return {
        id: r.id,
        name: r.name,
        position: typeof r.position === 'number' ? r.position : 0,
        ...(colorHex && colorHex !== '#000000' ? { color: colorHex } : {}),
        hoist: Boolean(r.hoist),
        managed: Boolean(r.managed),
        mentionable: Boolean(r.mentionable),
        ...(memberCount !== undefined ? { memberCount } : {}),
      };
    })
    .sort((a, b) => (b.position ?? 0) - (a.position ?? 0))
    .slice(0, 250);

  const iconUrl =
    typeof guild.iconURL === 'function' ? guild.iconURL({ size: 128 }) ?? null : null;

  return {
    guildId: guild.id,
    guildName: guild.name,
    ownerId: guild.ownerId ?? null,
    memberCount: guild.memberCount ?? 0,
    iconUrl,
    scannedAt: Date.now(),
    trigger,
    channels,
    roles,
  };
}

export async function scanGuildStructure(
  guild: Guild,
  trigger: GuildStructureTrigger
): Promise<GuildStructureSnapshot> {
  if (typeof guild.channels?.fetch === 'function') {
    try {
      await Promise.race([
        guild.channels.fetch(),
        new Promise((resolve) => setTimeout(resolve, 6000)),
      ]);
    } catch {
      // Fall back to existing channel cache if fetch lacks permission or times out
    }
  }
  if (typeof guild.roles?.fetch === 'function') {
    try {
      await Promise.race([
        guild.roles.fetch(),
        new Promise((resolve) => setTimeout(resolve, 6000)),
      ]);
    } catch {
      // Fall back to existing role cache if fetch lacks permission or times out
    }
  }
  return buildGuildStructureSnapshot(guild, trigger);
}

export function formatStructureSummary(snapshot: GuildStructureSnapshot): {
  categoryCount: number;
  textCount: number;
  voiceCount: number;
  roleCount: number;
  previewText: string;
} {
  const categories = snapshot.channels.filter((c) => c.type === 'category');
  const textChannels = snapshot.channels.filter((c) => c.type === 'text');
  const voiceChannels = snapshot.channels.filter((c) => c.type === 'voice');

  const lines: string[] = [
    `**${snapshot.guildName}** (\`${snapshot.guildId}\`)`,
    `Member: **${snapshot.memberCount}** · Kategori: **${categories.length}** · Channel Teks: **${textChannels.length}** · Voice: **${voiceChannels.length}** · Role: **${snapshot.roles.length}**`,
    '',
  ];

  const uncategorized = snapshot.channels.filter((c) => c.type !== 'category' && !c.parentId);
  if (uncategorized.length > 0) {
    lines.push('**Tanpa Kategori**');
    for (const ch of uncategorized.slice(0, 12)) {
      lines.push(`• ${ch.type === 'voice' ? '🔊' : '#'}${ch.name} (\`${ch.id}\`)`);
    }
    if (uncategorized.length > 12) lines.push(`• ...+${uncategorized.length - 12} channel lainnya`);
    lines.push('');
  }

  for (const cat of categories.slice(0, 10)) {
    const children = snapshot.channels.filter((c) => c.parentId === cat.id);
    lines.push(`**📁 ${cat.name}** (\`${cat.id}\`)`);
    for (const ch of children.slice(0, 8)) {
      const icon = ch.type === 'voice' ? '🔊' : ch.nsfw ? '🔞' : '#';
      lines.push(`  • ${icon} ${ch.name} (\`${ch.id}\`)`);
    }
    if (children.length > 8) lines.push(`  • ...+${children.length - 8} channel`);
  }
  if (categories.length > 10) {
    lines.push(`...dan ${categories.length - 10} kategori lainnya (cek dashboard untuk daftar lengkap).`);
  }

  lines.push('');
  lines.push('**Role Teratas**');
  for (const role of snapshot.roles.slice(0, 12)) {
    lines.push(`• @${role.name} (\`${role.id}\`)`);
  }
  if (snapshot.roles.length > 12) {
    lines.push(`• ...+${snapshot.roles.length - 12} role lainnya`);
  }

  return {
    categoryCount: categories.length,
    textCount: textChannels.length,
    voiceCount: voiceChannels.length,
    roleCount: snapshot.roles.length,
    previewText: lines.join('\n').slice(0, 1900),
  };
}
