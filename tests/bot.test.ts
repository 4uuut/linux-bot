import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { ChannelType, MessageFlags, PermissionFlagsBits } from 'discord.js';

const testDataDirectory = path.join(os.tmpdir(), `vienna-bot-tests-${process.pid}-${Date.now()}`);
process.env.VIENNA_DATA_PATH = path.join(testDataDirectory, 'guilds.json');

import { buildViennaSlashCommands } from '../bot/commands.ts';
import { buildAnnouncementPayloads } from '../bot/announce.ts';
import {
  buildSalesCsv,
  buildVouchEmbed,
  computeSalesSummary,
  formatTicketTranscript,
  renderPurchaseWelcomeMessage,
} from '../bot/storeSuite.ts';
import {
  adjustMemberBalance,
  applyResellerDiscount,
  autoScaffoldStoreChannels,
  buildDynamicQrisPayload,
  buildNotifPanelPayload,
  buildRestockMessagePayload,
  calculateRobuxTax,
  computeCrc16Ccitt,
  computeOrderQueueSnapshot,
  decodeQrisPayloadFromImageBuffer,
  ensureStoreProConfig,
  parseQrisMetadata,
  renderDynamicQrisCardBuffer,
  toggleMemberReseller,
} from '../bot/storePro.ts';
import {
  buildManualProductCardPayload,
  buildPurchaseLogCard,
  buildTicketPanelPayload,
  buildVerifyContainer,
  cleanupDuplicateBotReplies,
  cleanupDuplicateInviterLogs,
  cleanupDuplicateOrphanTicketChannel,
  cleanupDuplicateQrisMessages,
  cleanupDuplicateVouchPrompts,
  cleanupDuplicateWelcomeMessages,
  resolveDashboardStoreUrl,
  sendVouchPromptIfNeeded,
  getEffectiveSellerRef,
  handleButton,
  handleGuildMemberAdd,
  handleGuildMemberRemove,
  handleInteractionCreate,
  handleMessageCreate,
  handleMessageUpdate,
  handleModalSubmit,
  handleSlashCommand,
  handleStringSelect,
  isTicketSellerOrAdmin,
  parseMusicPrefixCommand,
  publishManualProductCard,
  refreshSavedPanelsOnStartup,
  renderInviterText,
  renderWelcomeText,
  resolveInvoiceQrisConfig,
  resolveSellerMember,
  sanitizeSellerName,
  syncActiveTicketsWithDiscord,
} from '../bot/handlers.ts';
import { applyDeclarativeUpdate, buildExportBundle } from '../bot/importer.ts';
import { sanitizeBridgeStatus, verifyBridgeSecret } from '../bot/bridge.ts';
import { DEFAULT_STORE, ensureGuildData, loadStore, saveStore } from '../bot/store.ts';
import type { PersistedStore } from '../bot/store.ts';
import {
  clearAutoModTransientState,
  evaluateAutoModMessage,
  normalizeDomainList,
  resolveEscalatedPunishment,
} from '../bot/automod.ts';
import {
  formatStructureSummary,
  scanGuildStructure,
} from '../bot/guildScanner.ts';
import {
  buildFfmpegOpusArgs,
  buildMusicControlRows,
  buildNowPlayingEmbed,
  buildQueueEmbed,
  buildStartedPlayingEmbed,
  controlMusic,
  detectMusicQueryKind,
  formatSeconds,
  formatStartedPlayingLabel,
  getAllMusicSnapshots,
  getMusicSnapshot,
  handleVoiceStateUpdate,
  interleaveTracksBySource,
  isAutoplayCandidatePlayable,
  isFullLengthSoundCloudTrack,
  isRecoverableVoiceSocketError,
  isShortPreviewTitle,
  markTrackUnplayable,
  parseSpotifyEmbedHtml,
  resolveFfmpegBinary,
  resolveStartedPlayingChannels,
  scoreTrackCandidate,
} from '../bot/music.ts';
import {
  clearMusicSourceEmojiMap,
  renderMusicSourceLogoBuffer,
  resolveMusicLogoKey,
  setMusicSourceEmojiMap,
} from '../bot/musicIcons.ts';
import {
  fetchCachedImageAttachment,
  isAllowedDiscordCdnUrl,
  isSafeHttpsUrl,
  renderWelcomeBannerBuffer,
  resolveCustomEmojiShortcodes,
  resolveImageOrPinterestUrl,
} from '../bot/utils.ts';
import { getDashboardPath, parseAppRoute } from '../src/components/StoreLandingPage.tsx';

test.after(async () => {
  await fs.rm(testDataDirectory, { recursive: true, force: true });
});

function createRuntimeContext(initialStore?: PersistedStore) {
  let currentStore = initialStore ?? structuredClone(DEFAULT_STORE);
  const logs: Array<{ type: string; summary: string; detail: string }> = [];
  return {
    logs,
    getStore: () => currentStore,
    setStore: (next: PersistedStore) => {
      currentStore = next;
    },
    pushLog: (type: string, summary: string, detail: string) => {
      logs.push({ type, summary, detail });
    },
    getUptimeString: () => '0j 1m 0d',
  };
}

function makeMockClient(extraEmojis: Array<{ id: string; name: string; animated: boolean }> = []) {
  const emojiCache = new Map(extraEmojis.map((e) => [e.id, { ...e, toString: () => `<${e.animated ? 'a' : ''}:${e.name}:${e.id}>` }]));
  return {
    user: {
      id: 'bot-user-id',
      tag: 'Vienna Bot#0001',
      displayAvatarURL: () => 'https://cdn.example/bot-avatar.png',
    },
    ws: { ping: 24 },
    emojis: {
      cache: Object.assign(emojiCache, {
        filter(fn: (e: { id: string; name: string; animated: boolean }) => boolean) {
          const matches = [...emojiCache.values()].filter(fn);
          return {
            size: matches.length,
            first: () => matches[0] ?? null,
          };
        },
      }),
    },
    guilds: { cache: new Map() },
  };
}

function makeMockGuild(id = 'guild-test', emojis: Array<{ id: string; name: string; animated: boolean }> = []) {
  const emojiCache = new Map(emojis.map((e) => [e.id, { ...e, toString: () => `<${e.animated ? 'a' : ''}:${e.name}:${e.id}>` }]));
  const channelsMap = new Map<string, Record<string, unknown>>();
  return {
    id,
    name: 'Royal House Vallencourt',
    ownerId: 'owner-user-id',
    memberCount: 42,
    premiumTier: 2,
    createdAt: new Date('2025-01-01T00:00:00.000Z'),
    iconURL: () => 'https://cdn.example/server-icon.png',
    roles: { everyone: { id: id } },
    emojis: {
      cache: Object.assign(emojiCache, {
        filter(fn: (e: { id: string; name: string; animated: boolean }) => boolean) {
          const matches = [...emojiCache.values()].filter(fn);
          return {
            size: matches.length,
            first: () => matches[0] ?? null,
          };
        },
      }),
    },
    channels: {
      cache: channelsMap,
      fetch: async (channelId: string) => channelsMap.get(channelId) ?? null,
    },
    members: {
      fetch: async () => null,
    },
  };
}

function makeAdminMember(guildId = 'guild-test', id = 'admin-user') {
  return {
    id,
    guild: { id: guildId, ownerId: 'owner-user-id' },
    permissions: { has: (perm: bigint) => perm === PermissionFlagsBits.ManageGuild || perm === PermissionFlagsBits.Administrator },
    roles: {
      cache: { has: () => false },
      highest: { position: 10, comparePositionTo: (other: { position: number }) => 10 - other.position },
    },
  };
}

test('slash command definitions include store, ticket, verification, and moderation commands', () => {
  const commands = buildViennaSlashCommands().map((c) => c.toJSON());
  const names = commands.map((c) => c.name);
  for (const required of [
    'set',
    'inviter',
    'welcome',
    'invites',
    'inviter-test',
    'panel',
    'reset',
    'announcement',
    'pricelist',
    'qrist',
    'acc',
    'paymentlog',
    'hapus',
    'edit-pesan',
    'warn',
    'warnings',
    'clear-warnings',
    'timeout',
    'untimeout',
    'kick',
    'ban',
    'unban',
    'set-modlog',
    'modlogs',
    'case',
    'mod-config',
    'set-modrole',
    'set-punishment',
  ]) {
    assert.ok(names.includes(required), `Missing slash command: ${required}`);
  }

  const panelCmd = commands.find((c) => c.name === 'panel');
  const panelSubs = (panelCmd?.options ?? []).map((o: { name?: string }) => o.name);
  assert.ok(panelSubs.includes('verif'));
  assert.ok(panelSubs.includes('ticket'));

  const purge = commands.find((c) => c.name === 'hapus');
  const purgeSub = purge?.options?.[0] as { options?: Array<{ name: string; min_value: number; max_value: number; required: boolean }> } | undefined;
  const amount = purgeSub?.options?.[0]!;
  assert.equal(amount.name, 'jumlah');
  assert.equal(amount.min_value, 1);
  assert.equal(amount.max_value, 2147483647);
  assert.equal(amount.required, false);

  const pricelist = commands.find((c) => c.name === 'pricelist');
  assert.equal(pricelist?.default_member_permissions, PermissionFlagsBits.ManageGuild.toString());
  const editPesan = commands.find((c) => c.name === 'edit-pesan');
  assert.equal(editPesan?.default_member_permissions, PermissionFlagsBits.ManageGuild.toString());
});

test('purchase log card uses Components V2 with optional banner and official Discord CDN check', () => {
  const withImage = buildPurchaseLogCard({
    title: 'Linux Store — X6CV1',
    body: '**User**\n└ » <@buyer-123>\n\n**Item**\n└ » Vienna Premium\n\n**Total**\n└ » Rp 4.500',
    imageUrl: 'https://cdn.discordapp.com/attachments/1/2/payment-log.gif',
    storeName: 'Linux Store',
    footer: 'Pierre Store • Purchase Log • ✅ VERIFIED',
  }).toJSON();

  assert.equal(withImage.type, 17);
  assert.deepEqual(
    withImage.components.map((c: { type: number }) => c.type),
    [10, 14, 10, 12, 14, 10]
  );
  assert.equal((withImage.components[0] as { content: string }).content, '## Linux Store — X6CV1');
  assert.equal((withImage.components[5] as { content: string }).content, '-# Pierre Store • Purchase Log • ✅ VERIFIED');

  const withoutImage = buildPurchaseLogCard({
    title: 'Linux Store — X6CV2',
    body: '**User**\n└ » <@buyer-123>',
    storeName: 'Linux Store',
    footer: 'Pierre Store • Purchase Log • ✅ VERIFIED',
  }).toJSON();
  assert.deepEqual(
    withoutImage.components.map((c: { type: number }) => c.type),
    [10, 14, 10, 14, 10]
  );

  assert.equal(isAllowedDiscordCdnUrl('https://cdn.discordapp.com/attachments/1/2/banner.png?ex=123'), true);
  assert.equal(isAllowedDiscordCdnUrl('https://media.discordapp.net/attachments/1/2/banner.gif'), true);
  assert.equal(isAllowedDiscordCdnUrl('https://images.example/banner.jpg'), false);
});

test('/edit-pesan opens Payment Log selector and saves updated template placeholders', async () => {
  const ctx = createRuntimeContext();
  const client = makeMockClient();
  const guild = makeMockGuild('guild-edit-pesan');

  let replyPayload: Record<string, unknown> | undefined;
  await handleSlashCommand(
    client as never,
    {
      commandName: 'edit-pesan',
      guild,
      user: { id: 'admin-1', tag: 'Admin#0001' },
      member: makeAdminMember(guild.id, 'admin-1'),
      reply: async (payload: Record<string, unknown>) => {
        replyPayload = payload;
      },
    } as never,
    ctx
  );
  assert.ok(replyPayload?.components);

  let modalJson: Record<string, unknown> | undefined;
  await handleStringSelect(
    {
      customId: 'vienna_edit_pesan_select',
      values: ['payment_log'],
      showModal: async (modal: { toJSON: () => Record<string, unknown> }) => {
        modalJson = modal.toJSON();
      },
    } as never,
    ctx
  );
  assert.equal(modalJson?.custom_id, 'vienna_edit_pesan_payment_modal');

  let modalReply: Record<string, unknown> | undefined;
  await handleModalSubmit(
    client as never,
    {
      customId: 'vienna_edit_pesan_payment_modal',
      guild,
      member: makeAdminMember(guild.id, 'admin-1'),
      fields: {
        getTextInputValue: (id: string) =>
          ({
            title: '{store} | {ticket}',
            body: 'Pembeli {user} membeli {product} seharga {amount}',
            footer: 'Disetujui {date}',
          })[id] ?? '',
      },
      reply: async (payload: Record<string, unknown>) => {
        modalReply = payload;
      },
    } as never,
    ctx
  );
  assert.match(String(modalReply?.content), /berhasil diperbarui/);
  assert.equal(ctx.getStore().settings.paymentLogTitleTemplate, '{store} | {ticket}');
  assert.equal(ctx.getStore().settings.paymentLogBodyTemplate, 'Pembeli {user} membeli {product} seharga {amount}');
  assert.equal(ctx.getStore().settings.paymentLogFooterTemplate, 'Disetujui {date}');
});

test('custom emoji shortcodes resolve :name:, <:name:>, and external client cache', () => {
  const guild = makeMockGuild('emoji-guild', [
    { id: '123456789012345678', name: 'purn', animated: false },
    { id: '123456789012345679', name: 'sparkle', animated: true },
  ]);
  const client = makeMockClient([{ id: '123456789012345682', name: 'external', animated: true }]);

  const res1 = resolveCustomEmojiShortcodes(
    'Halo :purn: <:purn:> dan :sparkle: :external: <:already:123456789012345680>',
    client as never,
    guild as never
  );
  assert.equal(
    res1.text,
    'Halo <:purn:123456789012345678> <:purn:123456789012345678> dan <a:sparkle:123456789012345679> <a:external:123456789012345682> <:already:123456789012345680>'
  );
  assert.deepEqual(res1.unresolved, []);

  const res2 = resolveCustomEmojiShortcodes('Tidak ada :unknown:', client as never, guild as never);
  assert.deepEqual(res2.unresolved, ['unknown']);
});

test('/qrist invoice, buyer proof upload, and /acc payment publish Components V2 purchase log', async (t) => {
  const previousFetch = global.fetch;
  const png = createCanvas(2, 2).toBuffer('image/png');
  global.fetch = async () => new Response(new Uint8Array(png), { headers: { 'content-type': 'image/png' } });
  t.after(() => {
    global.fetch = previousFetch;
  });

  const ctx = createRuntimeContext();
  const guild = makeMockGuild('guild-qris-flow', [{ id: '123456789012345678', name: 'sparkle', animated: true }]);
  const client = makeMockClient();
  const gData = ensureGuildData(ctx.getStore(), guild.id);
  gData.qrisImageUrl = 'https://cdn.discordapp.com/attachments/1/2/qris.png';
  gData.paymentLogImageUrl = 'https://cdn.discordapp.com/attachments/1/2/paylog.png';
  gData.ticket.memberRoleId = 'member-role';
  gData.ticket.purchaseLogChannelId = 'log-channel';

  const logSent: Array<Record<string, unknown>> = [];
  guild.channels.cache.set('log-channel', {
    id: 'log-channel',
    isTextBased: () => true,
    send: async (payload: Record<string, unknown>) => {
      logSent.push(payload);
      return { id: 'log-msg-1' };
    },
  });

  let invoiceEdited: Record<string, unknown> | undefined;
  let reviewEdited: Record<string, unknown> | undefined;
  const ticketChannel = {
    id: 'ticket-channel-99',
    isTextBased: () => true,
    messages: {
      fetch: async (id: string) => {
        if (id === 'invoice-msg-1') {
          return { id, edit: async (p: Record<string, unknown>) => { invoiceEdited = p; } };
        }
        if (id === 'review-msg-1') {
          return { id, edit: async (p: Record<string, unknown>) => { reviewEdited = p; } };
        }
        return null;
      },
    },
  };

  let invoicePayload: Record<string, unknown> | undefined;
  await handleModalSubmit(
    client as never,
    {
      customId: `vienna_qris_modal:${ticketChannel.id}`,
      guild,
      channelId: ticketChannel.id,
      user: { id: 'admin-1', tag: 'Admin#0001' },
      fields: {
        getTextInputValue: (id: string) => ({ product: 'Item :sparkle:', price: '4500' })[id] ?? '',
      },
      reply: async (payload: Record<string, unknown>) => {
        invoicePayload = payload;
        return { id: 'invoice-msg-1' };
      },
    } as never,
    ctx
  );

  assert.equal(invoicePayload?.flags, MessageFlags.IsComponentsV2);
  const inv = gData.invoices[0];
  assert.equal(inv.status, 'unpaid');
  assert.equal(inv.amount, 4500);

  let proofPrompt: Record<string, unknown> | undefined;
  await handleButton(
    client as never,
    {
      customId: `vienna_qris_submit:${inv.id}`,
      guild,
      channelId: ticketChannel.id,
      user: { id: 'buyer-1', tag: 'Buyer#0001' },
      member: {
        id: 'buyer-1',
        guild,
        permissions: { has: () => false },
        roles: { cache: { has: (r: string) => r === 'member-role' } },
      },
      reply: async (payload: Record<string, unknown>) => {
        proofPrompt = payload;
      },
    } as never,
    ctx
  );
  assert.match(String(proofPrompt?.content), /bukti transfer QRIS/);

  await handleMessageCreate(
    client as never,
    {
      guild,
      channelId: ticketChannel.id,
      channel: ticketChannel,
      author: { id: 'buyer-1', tag: 'Buyer#0001', bot: false },
      member: { id: 'buyer-1', guild, permissions: { has: () => false }, roles: { cache: { has: () => true } } },
      content: '',
      attachments: Object.assign(
        new Map([
          ['att-1', { name: 'proof.png', contentType: 'image/png', url: 'https://cdn.discordapp.com/attachments/1/2/proof.png' }],
        ]),
        {
          first: () => ({ name: 'proof.png', contentType: 'image/png', url: 'https://cdn.discordapp.com/attachments/1/2/proof.png' }),
        }
      ),
      mentions: { users: { size: 0 }, roles: { size: 0 } },
      reply: async () => ({ id: 'review-msg-1' }),
    } as never,
    ctx
  );
  assert.equal(inv.status, 'pending');

  let accReply: Record<string, unknown> | undefined;
  await handleSlashCommand(
    client as never,
    {
      commandName: 'acc',
      guild,
      channelId: ticketChannel.id,
      channel: ticketChannel,
      user: { id: 'admin-1', tag: 'Admin#0001' },
      member: makeAdminMember(guild.id, 'admin-1'),
      options: { getSubcommand: () => 'payment' },
      reply: async (payload: Record<string, unknown>) => {
        accReply = payload;
      },
    } as never,
    ctx
  );

  assert.equal(inv.status, 'paid');
  assert.match(String(accReply?.content), /Pembayaran Berhasil/);
  assert.ok(invoiceEdited);
  assert.ok(reviewEdited);
  assert.equal(logSent.length, 1);
  assert.equal(logSent[0].flags, MessageFlags.IsComponentsV2);
});

test('AutoMod deletes invites, warns spam once with exact notice, and respects moderator exemption', async (t) => {
  const realSetTimeout = global.setTimeout;
  let scheduledDelete: (() => void) | undefined;
  global.setTimeout = ((cb: () => void) => {
    scheduledDelete = cb;
    return { unref() {} } as unknown as NodeJS.Timeout;
  }) as typeof setTimeout;
  t.after(() => {
    global.setTimeout = realSetTimeout;
  });

  const ctx = createRuntimeContext();
  const client = makeMockClient();
  const guild = makeMockGuild('guild-automod');
  const gData = ensureGuildData(ctx.getStore(), guild.id);
  gData.autoMod.antiSpam = true;
  gData.autoMod.inviteFilter = true;

  let deleted = 0;
  const notices: Array<Record<string, unknown>> = [];
  const normalMember = {
    id: 'member-1',
    guild,
    moderatable: false,
    kickable: false,
    bannable: false,
    permissions: { has: () => false },
    roles: { cache: { has: () => false } },
  };
  const channel = {
    id: 'chat-1',
    isTextBased: () => true,
    isDMBased: () => false,
    send: async (payload: Record<string, unknown>) => {
      notices.push(payload);
      return { delete: async () => { deleted += 10; } };
    },
  };

  await handleMessageCreate(
    client as never,
    {
      guild,
      channelId: channel.id,
      channel,
      author: { id: normalMember.id, tag: 'User#0001', bot: false },
      member: normalMember,
      content: 'Join https://discord.gg/abc123',
      attachments: new Map(),
      mentions: { users: { size: 0 }, roles: { size: 0 } },
      delete: async () => { deleted += 1; },
      reply: async () => {},
    } as never,
    ctx
  );
  assert.equal(deleted, 1);
  assert.equal(gData.modCases[0].action, 'automod');

  for (let i = 0; i < 5; i++) {
    await handleMessageCreate(
      client as never,
      {
        guild,
        channelId: channel.id,
        channel,
        author: { id: normalMember.id, tag: 'User#0001', bot: false },
        member: normalMember,
        content: 'spam chat',
        attachments: new Map(),
        mentions: { users: { size: 0 }, roles: { size: 0 } },
        delete: async () => { deleted += 1; },
        reply: async () => {},
      } as never,
      ctx
    );
  }
  assert.equal(notices[0].content, `<@${normalMember.id}> Jangan spam chat ya sayang🥰`);
  assert.deepEqual(notices[0].allowedMentions, { users: [normalMember.id], parse: [] });
  assert.equal(typeof scheduledDelete, 'function');
});

test('verification flow validates 32 char limit, rolls back nickname on role failure, and handles cooldown + 20-day return', async (t) => {
  const previousFetch = global.fetch;
  const png = createCanvas(2, 2).toBuffer('image/png');
  global.fetch = async () => new Response(new Uint8Array(png), { headers: { 'content-type': 'image/png' } });
  t.after(() => {
    global.fetch = previousFetch;
  });

  const ctx = createRuntimeContext();
  const client = makeMockClient();
  const guild = makeMockGuild('guild-verify-test');
  const gData = ensureGuildData(ctx.getStore(), guild.id);
  gData.verify.channelId = 'verify-ch';
  gData.verify.verifyRoleId = 'verify-role';
  gData.verifyBannerUrl = 'https://cdn.discordapp.com/attachments/1/2/verify.png';

  const roles = new Set<string>();
  const nicknameHistory: Array<string | null> = [];
  let shouldFailRoleAdd = false;
  const member = {
    id: 'verif-user-1',
    nickname: 'OldName',
    user: { username: 'VerifUser' },
    guild,
    roles: {
      cache: { has: (r: string) => roles.has(r) },
      add: async (r: string) => {
        if (shouldFailRoleAdd) throw new Error('Role assign error');
        roles.add(r);
      },
      remove: async (r: string) => {
        roles.delete(r);
      },
    },
    setNickname: async (val: string | null) => {
      nicknameHistory.push(val);
      member.nickname = val ?? 'OldName';
    },
  };

  // > 32 characters rejected before nickname/role change
  let tooLongReply: Record<string, unknown> | undefined;
  await handleModalSubmit(
    client as never,
    {
      customId: 'vienna_verify_modal',
      guild,
      member,
      user: { id: member.id, tag: 'VerifUser#0001', displayAvatarURL: () => 'https://cdn.example/u.png' },
      fields: { getTextInputValue: () => 'A'.repeat(33) },
      reply: async (p: Record<string, unknown>) => { tooLongReply = p; },
    } as never,
    ctx
  );
  assert.match(String(tooLongReply?.content), /maksimal 32 karakter/);
  assert.equal(nicknameHistory.length, 0);

  // Role failure rolls back nickname
  shouldFailRoleAdd = true;
  let rollbackReply: Record<string, unknown> | undefined;
  await handleModalSubmit(
    client as never,
    {
      customId: 'vienna_verify_modal',
      guild,
      member,
      user: { id: member.id, tag: 'VerifUser#0001', displayAvatarURL: () => 'https://cdn.example/u.png' },
      fields: { getTextInputValue: () => 'Aria' },
      reply: async (p: Record<string, unknown>) => { rollbackReply = p; },
    } as never,
    ctx
  );
  assert.match(String(rollbackReply?.content), /nickname dikembalikan/);
  assert.deepEqual(nicknameHistory, ['Aria', 'OldName']);

  // Successful verification posts Components V2 card & records cooldown
  shouldFailRoleAdd = false;
  let successReply: Record<string, unknown> | undefined;
  await handleModalSubmit(
    client as never,
    {
      customId: 'vienna_verify_modal',
      guild,
      member,
      user: { id: member.id, tag: 'VerifUser#0001', displayAvatarURL: () => 'https://cdn.example/u.png' },
      fields: { getTextInputValue: () => '**Aria #1**' },
      reply: async (p: Record<string, unknown>) => { successReply = p; },
    } as never,
    ctx
  );
  assert.equal(successReply?.flags, MessageFlags.IsComponentsV2);
  assert.equal(roles.has('verify-role'), true);

  // Clicking verify within 30 days hits cooldown
  let cooldownReply: Record<string, unknown> | undefined;
  await handleButton(
    client as never,
    {
      customId: 'vienna_verify_open',
      guild,
      member,
      user: { id: member.id },
      reply: async (p: Record<string, unknown>) => { cooldownReply = p; },
      showModal: async () => assert.fail('Should not open modal during 30-day cooldown'),
    } as never,
    ctx
  );
  assert.match(String(cooldownReply?.content), /30 hari|hari/i);

  // Member leaves & returns within 20 days -> role restored without changing nickname
  await handleGuildMemberRemove({ id: member.id, guild } as never, ctx);
  roles.delete('verify-role');
  let restoreReply: Record<string, unknown> | undefined;
  await handleButton(
    client as never,
    {
      customId: 'vienna_verify_open',
      guild,
      member,
      user: { id: member.id },
      reply: async (p: Record<string, unknown>) => { restoreReply = p; },
    } as never,
    ctx
  );
  assert.equal(roles.has('verify-role'), true);
  assert.match(String(restoreReply?.content), /dipulihkan/);

  // Verify container structure check
  const vCard = buildVerifyContainer({
    bannerUrl: 'https://cdn.example/banner.png',
    avatarUrl: 'https://cdn.example/avatar.png',
    roleId: 'role-1',
    isSuccess: false,
  }).toJSON();
  assert.equal(vCard.type, 17);
  assert.equal(vCard.components[0].type, 9);
  assert.equal(vCard.components[1].type, 12);
  assert.equal(vCard.components[2].type, 14);
  assert.equal(vCard.components[3].type, 1);
});

test('announcement rejects invalid color/image and resolves pin.it oEmbed while blocking untrusted redirects', async (t) => {
  const previousFetch = global.fetch;
  global.fetch = async (input: string | URL | Request) => {
    const url = new URL(String(input));
    if (url.hostname === 'pin.it') {
      return new Response(null, {
        status: 302,
        headers: { location: 'https://www.pinterest.com/pin/99360735500167749/' },
      });
    }
    return new Response(
      JSON.stringify({
        type: 'rich',
        provider_name: 'Pinterest',
        thumbnail_url: 'https://i.pinimg.com/236x/a7/66/56/pin-preview.jpg',
      }),
      { headers: { 'content-type': 'application/json' } }
    );
  };
  t.after(() => {
    global.fetch = previousFetch;
  });

  const pinResolved = await resolveImageOrPinterestUrl('https://pin.it/abc123');
  assert.equal(pinResolved.ok, true);
  assert.equal(pinResolved.imageUrl, 'https://i.pinimg.com/236x/a7/66/56/pin-preview.jpg');

  global.fetch = async () =>
    new Response(null, { status: 302, headers: { location: 'https://evil.example/pin/123/' } });
  const untrusted = await resolveImageOrPinterestUrl('https://pin.it/evil');
  assert.equal(untrusted.ok, false);

  const ctx = createRuntimeContext();
  const client = makeMockClient();
  const guild = makeMockGuild('guild-announce-validation');
  let badColorReply: Record<string, unknown> | undefined;
  await handleModalSubmit(
    client as never,
    {
      customId: 'vienna_announce_modal:ch-1',
      guild,
      user: { id: 'admin-1' },
      fields: {
        getTextInputValue: (id: string) =>
          ({ title: '', description: 'Test', image_url: '', accent_color: 'gold', footer: '' })[id] ?? '',
      },
      reply: async (p: Record<string, unknown>) => { badColorReply = p; },
    } as never,
    ctx
  );
  assert.equal(badColorReply?.flags, MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral);
  assert.match(JSON.stringify(badColorReply?.components), /Kode warna tidak valid/);
});

test('image size > 8MB is rejected during streaming and welcome banner renders 735x250 with gradient fallback', async (t) => {
  const previousFetch = global.fetch;
  global.fetch = async () =>
    new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(new Uint8Array(8 * 1024 * 1024 + 1));
          controller.close();
        },
      }),
      { headers: { 'content-type': 'image/png' } }
    );
  t.after(() => {
    global.fetch = previousFetch;
  });

  await assert.rejects(
    fetchCachedImageAttachment(`https://cdn.example/oversized-${Date.now()}.png`, 'size-test', 'size-test', {
      strictSizeError: true,
    }),
    /melebihi batas ukuran 8 MB/
  );

  const pixel = createCanvas(1, 1).toBuffer('image/png');
  let callNum = 0;
  global.fetch = async () => {
    callNum += 1;
    if (callNum === 1) return new Response('', { status: 404 });
    return new Response(new Uint8Array(pixel), { headers: { 'content-type': 'image/png' } });
  };
  const buf = await renderWelcomeBannerBuffer(
    {
      displayName: 'ViennaUser',
      user: { username: 'ViennaUser', displayAvatarURL: () => 'https://cdn.example/avatar.png' },
    } as never,
    'https://cdn.example/missing-bg.png'
  );
  const img = await loadImage(buf);
  assert.equal(img.width, 735);
  assert.equal(img.height, 250);
});

test('renderWelcomeText, renderInviterText, startup legacy embed migration, and guild store validation work', async () => {
  const member = {
    id: '123',
    user: { username: 'ViennaUser' },
    guild: { name: 'Vienna Server' },
  };
  assert.equal(
    renderWelcomeText('Welcome {user} ({username}) to {server}', member),
    'Welcome <@123> (ViennaUser) to Vienna Server'
  );
  assert.equal(
    renderInviterText('{user} oleh {userinvite} ({total})', member, 'inv-1', 7),
    '<@123> oleh <@inv-1> (7)'
  );

  // Startup migrates legacy embed ticket panel to Components V2
  const ctx = createRuntimeContext();
  const client = makeMockClient();
  const guild = makeMockGuild('guild-startup-migrate');
  const gData = ensureGuildData(ctx.getStore(), guild.id);
  gData.ticketBannerUrl = '';
  gData.ticket.panelChannelId = 'ticket-ch';
  gData.ticket.panelMessageId = 'legacy-msg-1';
  let oldDeleted = false;
  let sentNew: Record<string, unknown> | undefined;
  guild.channels.cache.set('ticket-ch', {
    id: 'ticket-ch',
    isTextBased: () => true,
    messages: {
      fetch: async () => ({
        id: 'legacy-msg-1',
        embeds: [{}],
        content: '',
        delete: async () => { oldDeleted = true; },
      }),
    },
    send: async (payload: Record<string, unknown>) => {
      sentNew = payload;
      return { id: 'new-v2-msg-1' };
    },
  });
  client.guilds.cache.set(guild.id, guild);

  await refreshSavedPanelsOnStartup(client as never, ctx);
  assert.equal(oldDeleted, true);
  assert.equal(sentNew?.flags, MessageFlags.IsComponentsV2);
  assert.equal(ctx.getStore().guilds[guild.id].ticket.panelMessageId, 'new-v2-msg-1');

  // Importer supports native Vienna guilds.json and rejects executable files
  const store = loadStore();
  assert.throws(
    () => applyDeclarativeUpdate('index.js', 'console.log(1)', store, guild.id),
    /Demi keamanan/
  );

  // Store rejects guilds: null
  const invalidDir = await fs.mkdtemp(path.join(os.tmpdir(), 'vienna-invalid-store-'));
  const prevPath = process.env.VIENNA_DATA_PATH;
  process.env.VIENNA_DATA_PATH = path.join(invalidDir, 'guilds.json');
  await fs.writeFile(process.env.VIENNA_DATA_PATH, JSON.stringify({ guilds: null }), 'utf8');
  try {
    assert.throws(() => loadStore(), /tidak valid/);
  } finally {
    process.env.VIENNA_DATA_PATH = prevPath;
    await fs.rm(invalidDir, { recursive: true, force: true });
  }
});

test('legacy ticket/verify/payment buttons defer immediately and handle raw API member roles', async () => {
  const ctx = createRuntimeContext();
  const client = makeMockClient();
  const guild = makeMockGuild('guild-legacy-buttons');
  const gData = ensureGuildData(ctx.getStore(), guild.id);
  gData.ticket.memberRoleId = 'member-role';

  const createdChannels: Array<Record<string, unknown>> = [];
  const channelSends: Array<Record<string, unknown>> = [];
  (guild.channels as unknown as { create: (opts: Record<string, unknown>) => Promise<Record<string, unknown>> }).create =
    async (opts: Record<string, unknown>) => {
      createdChannels.push(opts);
      return {
        id: `ch-${createdChannels.length}`,
        url: `https://discord.com/channels/${guild.id}/ch-${createdChannels.length}`,
        send: async (payload: Record<string, unknown>) => {
          channelSends.push(payload);
          return { id: 'welcome-msg' };
        },
      };
    };

  let deferCalled = false;
  let editReplyPayload: Record<string, unknown> | undefined;
  const legacyTicketInteraction = {
    customId: 'ticket:create:panel1:order',
    guild,
    deferred: false,
    replied: false,
    user: { id: 'buyer-raw', username: 'BuyerRaw', tag: 'BuyerRaw#0001' },
    member: {
      id: 'buyer-raw',
      guild,
      permissions: '0',
      roles: ['member-role'],
    },
    deferReply: async (opts: { flags: number }) => {
      assert.equal(opts.flags, MessageFlags.Ephemeral);
      deferCalled = true;
      legacyTicketInteraction.deferred = true;
    },
    editReply: async (payload: Record<string, unknown>) => {
      editReplyPayload = payload;
    },
    reply: async () => assert.fail('Should editReply after deferReply'),
  };

  await handleButton(client as never, legacyTicketInteraction as never, ctx);
  assert.equal(deferCalled, true);
  assert.equal(createdChannels.length, 1);
  assert.match(String(createdChannels[0].name), /^purchase-buyerraw-/);
  assert.match(String(editReplyPayload?.content), /Tiket Anda berhasil dibuat/);
  assert.equal(gData.activeTickets.length, 1);
  assert.equal(channelSends.length, 2);
  assert.match(String(channelSends[1].content ?? ''), /<@buyer-raw>/);

  // Clicking again while active ticket exists hits 1-ticket restriction via editReply
  let restrictedEdit: Record<string, unknown> | undefined;
  const secondInteraction = {
    customId: 'ticket:create:panel1:ask',
    guild,
    deferred: false,
    replied: false,
    user: { id: 'buyer-raw', username: 'BuyerRaw', tag: 'BuyerRaw#0001' },
    member: { id: 'buyer-raw', guild, permissions: '0', roles: ['member-role'] },
    deferReply: async () => {
      secondInteraction.deferred = true;
    },
    editReply: async (payload: Record<string, unknown>) => {
      restrictedEdit = payload;
    },
    reply: async () => assert.fail('Should editReply after deferReply'),
  };
  await handleButton(client as never, secondInteraction as never, ctx);
  assert.match(String(restrictedEdit?.content), /masih memiliki 1 tiket aktif/);

  // Legacy verify:<roleId> opens modal cleanly
  let modalOpened = false;
  await handleButton(
    client as never,
    {
      customId: 'verify:role-legacy-1',
      guild,
      user: { id: 'new-user', tag: 'NewUser#0001' },
      member: { id: 'new-user', guild, permissions: '0', roles: [] },
      showModal: async () => {
        modalOpened = true;
      },
      reply: async () => assert.fail('Should open modal'),
    } as never,
    ctx
  );
  assert.equal(modalOpened, true);

  // Legacy payment:proof:<txId> responds cleanly without timing out
  let proofLegacyReply: Record<string, unknown> | undefined;
  await handleButton(
    client as never,
    {
      customId: 'payment:proof:nonexistent-tx',
      guild,
      channelId: 'ch-1',
      user: { id: 'buyer-raw', tag: 'BuyerRaw#0001' },
      member: { id: 'buyer-raw', guild, permissions: '0', roles: ['member-role'] },
      reply: async (p: Record<string, unknown>) => {
        proofLegacyReply = p;
      },
    } as never,
    ctx
  );
  assert.match(String(proofLegacyReply?.content), /tidak tersedia/);

  // Legacy ticket:close:<ticketId> closes ticket for admin
  let closeReply: unknown;
  await handleButton(
    client as never,
    {
      customId: `ticket:close:${gData.activeTickets[0].code}`,
      guild,
      channelId: 'ch-1',
      user: { id: 'admin-1', tag: 'Admin#0001' },
      member: makeAdminMember(guild.id, 'admin-1'),
      reply: async (p: unknown) => {
        closeReply = p;
      },
    } as never,
    ctx
  );
  assert.match(String(closeReply), /Tiket ditutup/);
  assert.equal(ctx.getStore().guilds[guild.id].activeTickets.length, 0);
});

test('/paymentlog posts exact Purchase Log Components V2 card and /panel ticket resends Ticket Center', async (t) => {
  const previousFetch = global.fetch;
  const png = createCanvas(2, 2).toBuffer('image/png');
  global.fetch = async () => new Response(new Uint8Array(png), { headers: { 'content-type': 'image/png' } });
  t.after(() => {
    global.fetch = previousFetch;
  });

  const ctx = createRuntimeContext();
  const client = makeMockClient();
  const guild = makeMockGuild('guild-paymentlog-cmd');
  const gData = ensureGuildData(ctx.getStore(), guild.id);
  gData.ticket.purchaseLogChannelId = 'paylog-ch';
  gData.ticket.panelChannelId = 'ticket-panel-ch';
  gData.ticketBannerUrl = '';
  gData.paymentLogImageUrl = 'https://cdn.discordapp.com/attachments/1/2/thanks_banner_585x75_uncut_v2.png';

  const sentPaylogs: Array<Record<string, unknown>> = [];
  const sentPanels: Array<Record<string, unknown>> = [];
  guild.channels.cache.set('paylog-ch', {
    id: 'paylog-ch',
    name: 'payment-log',
    isTextBased: () => true,
    send: async (payload: Record<string, unknown>) => {
      sentPaylogs.push(payload);
      return { id: 'paylog-msg-1' };
    },
  });
  guild.channels.cache.set('ticket-panel-ch', {
    id: 'ticket-panel-ch',
    name: 'purchase-ticket',
    isTextBased: () => true,
    send: async (payload: Record<string, unknown>) => {
      sentPanels.push(payload);
      return { id: 'panel-msg-new' };
    },
  });

  let paymentLogReply: Record<string, unknown> | undefined;
  const paylogInteraction = {
    commandName: 'paymentlog',
    guild,
    channelId: 'other-ch',
    deferred: false,
    user: { id: 'admin-1', tag: 'Admin#0001' },
    member: makeAdminMember(guild.id, 'admin-1'),
    options: {
      getUser: (name: string) => (name === 'pembeli' ? { id: 'erik-id', tag: 'erik#0001' } : null),
      getString: (name: string) => ({ item: 'Nitro 3Bulan', kode: 'dwgbm' })[name] ?? null,
      getInteger: (name: string) => (name === 'total' ? 40000 : null),
      getChannel: () => null,
    },
    deferReply: async () => {
      paylogInteraction.deferred = true;
    },
    editReply: async (p: Record<string, unknown>) => {
      paymentLogReply = p;
    },
    reply: async (p: Record<string, unknown>) => {
      paymentLogReply = p;
    },
  };

  await handleSlashCommand(client as never, paylogInteraction as never, ctx);
  assert.match(String(paymentLogReply?.content), /#DWGBM/);
  assert.equal(sentPaylogs.length, 1);
  assert.equal(sentPaylogs[0].flags, MessageFlags.IsComponentsV2);
  const serialized = JSON.stringify(sentPaylogs[0].components);
  assert.match(serialized, /Linux Store — DWGBM/);
  assert.match(serialized, /<@erik-id>/);
  assert.match(serialized, /Nitro 3Bulan/);
  assert.match(serialized, /Rp 40\.000/);
  assert.match(serialized, /Pierre Store • Purchase Log • ✅ VERIFIED/);

  let panelReply: Record<string, unknown> | undefined;
  const panelInteraction = {
    commandName: 'panel',
    guild,
    deferred: false,
    user: { id: 'admin-1', tag: 'Admin#0001' },
    member: makeAdminMember(guild.id, 'admin-1'),
    options: {
      getSubcommand: () => 'ticket',
    },
    deferReply: async () => {
      panelInteraction.deferred = true;
    },
    editReply: async (p: Record<string, unknown>) => {
      panelReply = p;
    },
    reply: async (p: Record<string, unknown>) => {
      panelReply = p;
    },
  };

  await handleSlashCommand(client as never, panelInteraction as never, ctx);
  assert.match(String(panelReply?.content), /Ticket Center/);
  assert.equal(sentPanels.length, 1);
  assert.equal(ctx.getStore().guilds[guild.id].ticket.panelMessageId, 'panel-msg-new');
});

test('/pricelist publishes interactive Buy button that auto-creates a purchase ticket channel', async () => {
  const ctx = createRuntimeContext();
  const client = makeMockClient();
  const guild = makeMockGuild('guild-pricelist-buy');
  const gData = ensureGuildData(ctx.getStore(), guild.id);
  gData.ticket.purchaseCategoryId = 'cat-purchase-1';

  const sentCards: Array<Record<string, unknown>> = [];
  guild.channels.cache.set('menu-ch', {
    id: 'menu-ch',
    name: 'menu-bot',
    isTextBased: () => true,
    send: async (payload: Record<string, unknown>) => {
      sentCards.push(payload);
      return { id: 'pricelist-msg-1' };
    },
  });

  const createdChannels: Array<Record<string, unknown>> = [];
  const ticketMessages: Array<Record<string, unknown>> = [];
  (guild.channels as unknown as { create: (opts: Record<string, unknown>) => Promise<Record<string, unknown>> }).create =
    async (opts: Record<string, unknown>) => {
      createdChannels.push(opts);
      return {
        id: 'ticket-auto-1',
        url: `https://discord.com/channels/${guild.id}/ticket-auto-1`,
        send: async (payload: Record<string, unknown>) => {
          ticketMessages.push(payload);
          return { id: 'welcome-ticket-1' };
        },
      };
    };

  let previewReply: Record<string, unknown> | undefined;
  await handleModalSubmit(
    client as never,
    {
      customId: 'vienna_pricelist_modal:menu-ch',
      guild,
      user: { id: 'admin-1', tag: 'Admin#0001' },
      fields: {
        getTextInputValue: (id: string) =>
          ({
            image_url: '',
            description: '## Starter Pack\n`Rp5.000`\n* Setup kategori & channel',
          })[id] ?? '',
      },
      reply: async (p: Record<string, unknown>) => {
        previewReply = p;
      },
    } as never,
    ctx
  );

  const previewJson = JSON.stringify(previewReply?.components);
  const draftMatch = previewJson.match(/vienna_preview_send:([a-z0-9-]+)/i);
  assert.ok(draftMatch?.[1], 'Preview draft ID should exist');

  await handleButton(
    client as never,
    {
      customId: `vienna_preview_send:${draftMatch[1]}`,
      guild,
      user: { id: 'admin-1', tag: 'Admin#0001' },
      member: makeAdminMember(guild.id, 'admin-1'),
      update: async () => {},
      reply: async () => {},
    } as never,
    ctx
  );

  assert.equal(sentCards.length, 1);
  const cardComponents = (sentCards[0].components as Array<{ toJSON: () => Record<string, unknown> }>)[0].toJSON();
  const cardJson = JSON.stringify(cardComponents);
  assert.match(cardJson, /"custom_id":"vienna_pricelist_buy"/);
  assert.match(cardJson, /"label":"Buy"/);

  let buyReply: Record<string, unknown> | undefined;
  const buyInteraction = {
    customId: 'vienna_pricelist_buy',
    guild,
    deferred: false,
    replied: false,
    message: { components: [cardComponents] },
    user: { id: 'buyer-99', username: 'BuyerNine', tag: 'BuyerNine#0001' },
    member: { id: 'buyer-99', guild, permissions: '0', roles: [] },
    deferReply: async () => {
      buyInteraction.deferred = true;
    },
    editReply: async (p: Record<string, unknown>) => {
      buyReply = p;
    },
    reply: async (p: Record<string, unknown>) => {
      buyReply = p;
    },
  };

  await handleButton(client as never, buyInteraction as never, ctx);
  assert.equal(createdChannels.length, 1);
  assert.match(String(createdChannels[0].name), /^purchase-buyernine-/);
  assert.equal(createdChannels[0].parent, 'cat-purchase-1');
  assert.match(String(buyReply?.content), /<#ticket-auto-1>/);
  assert.equal(ticketMessages.length, 2);
  assert.match(JSON.stringify(ticketMessages[0].components), /Starter Pack/);
  assert.match(String(ticketMessages[1].content ?? ''), /<@buyer-99>/);
});

test('handleMessageCreate deduplicates identical message IDs so cara order auto-reply sends only once', async () => {
  const ctx = createRuntimeContext();
  const client = makeMockClient();
  const guild = makeMockGuild('guild-dedup-order');
  ensureGuildData(ctx.getStore(), guild.id);

  const replies: Array<Record<string, unknown>> = [];
  const msg = {
    id: `msg-dup-${Date.now()}`,
    guild,
    channelId: 'ch-chat-1',
    content: 'cara order',
    attachments: new Map(),
    mentions: { users: new Map(), roles: new Map() },
    author: { id: 'buyer-1', bot: false, tag: 'Buyer#0001' },
    member: null,
    reply: async (payload: Record<string, unknown>) => {
      replies.push(payload);
      return { id: `reply-${replies.length}` };
    },
  };

  await Promise.all([
    handleMessageCreate(client as never, msg as never, ctx),
    handleMessageCreate(client as never, msg as never, ctx),
  ]);

  assert.equal(replies.length, 1);
  assert.match(String(replies[0].content), /tiket \*\*Buy\*\*/);
  const orderRule = ctx.getStore().autoResponders.find((r) => r.id === 'ar-order');
  assert.equal(orderRule?.hitCount, 1);
});

test('handleGuildMemberAdd sends bolded Welcome + banner & Inviter log, and /welcome, /invites, /inviter-test work', async (t) => {
  const previousFetch = global.fetch;
  const pixel = createCanvas(2, 2).toBuffer('image/png');
  global.fetch = async () => new Response(new Uint8Array(pixel), { headers: { 'content-type': 'image/png' } });
  t.after(() => {
    global.fetch = previousFetch;
  });

  const ctx = createRuntimeContext();
  const client = makeMockClient();
  const guild = makeMockGuild('guild-welcome-inviter');
  const gData = ensureGuildData(ctx.getStore(), guild.id);
  gData.welcomeChannelId = 'welcome-ch';
  gData.welcomeBackgroundUrl = '';
  gData.inviterChannelId = 'inviter-ch';
  gData.inviteCounts = { 'inviter-1': 7 };

  let inviteFetchCalls = 0;
  (guild as unknown as { invites: { fetch: () => Promise<Map<string, { code: string; uses: number; inviter?: { id: string } }>> } }).invites = {
    fetch: async () => {
      inviteFetchCalls += 1;
      return new Map([
        ['abc123', { code: 'abc123', uses: inviteFetchCalls === 1 ? 0 : 1, inviter: { id: 'inviter-1' } }],
      ]);
    },
  };

  const welcomeSent: Array<Record<string, unknown>> = [];
  const inviterSent: Array<Record<string, unknown>> = [];
  guild.channels.cache.set('welcome-ch', {
    id: 'welcome-ch',
    name: 'welcome',
    isTextBased: () => true,
    send: async (payload: Record<string, unknown>) => {
      welcomeSent.push(payload);
      return { id: `w-${welcomeSent.length}` };
    },
  });
  guild.channels.cache.set('inviter-ch', {
    id: 'inviter-ch',
    name: 'inviter-log',
    isTextBased: () => true,
    send: async (payload: Record<string, unknown>) => {
      inviterSent.push(payload);
      return { id: `i-${inviterSent.length}` };
    },
  });

  // Prime invite snapshot with first member (unknown delta), then test second member attributed to inviter-1
  const member1 = {
    id: 'member-init',
    displayName: 'InitUser',
    guild,
    user: { id: 'member-init', username: 'InitUser', tag: 'InitUser#0001', displayAvatarURL: () => 'https://cdn.example/a.png' },
  };
  await handleGuildMemberAdd(client as never, member1 as never, ctx);
  assert.equal(welcomeSent.length, 1);
  assert.match(String(welcomeSent[0].content), /\*\*𝑾𝒆𝒍𝒄𝒐𝒎𝒆, <@member-init>!\*\*/);
  assert.match(String(welcomeSent[0].content), /\*\*To the Royal House Vallencourt\.\*\*/);
  assert.equal((welcomeSent[0].files as unknown[]).length, 1);
  assert.equal(inviterSent.length, 1);
  assert.match(String(inviterSent[0].content), /tidak diketahui/);

  const member2 = {
    id: 'erik-id',
    displayName: 'erik',
    guild,
    user: { id: 'erik-id', username: 'erik', tag: 'erik#0001', displayAvatarURL: () => 'https://cdn.example/a2.png' },
  };
  await handleGuildMemberAdd(client as never, member2 as never, ctx);
  assert.equal(welcomeSent.length, 2);
  assert.equal(inviterSent.length, 2);
  assert.match(String(inviterSent[1].content), /Welcome to Royal House Vallencourt/i);
  assert.match(String(inviterSent[1].content), /<@erik-id>/);
  assert.match(String(inviterSent[1].content), /<@inviter-1>/);
  assert.match(String(inviterSent[1].content), /Total Invite :\*\* 8/);

  // /invites checks user total
  let invitesReply: Record<string, unknown> | undefined;
  await handleSlashCommand(
    client as never,
    {
      commandName: 'invites',
      guild,
      user: { id: 'admin-1', tag: 'Admin#0001' },
      member: makeAdminMember(guild.id, 'admin-1'),
      options: { getUser: () => ({ id: 'inviter-1', tag: 'Pacar viee#0001' }) },
      reply: async (p: Record<string, unknown>) => {
        invitesReply = p;
      },
    } as never,
    ctx
  );
  assert.match(String(invitesReply?.content), /\*\*8\*\* undangan tercatat/);

  // /welcome test + /inviter-test send preview messages
  let welcomeTestReply: Record<string, unknown> | undefined;
  const welcomeTestInt = {
    commandName: 'welcome',
    guild,
    channelId: 'welcome-ch',
    deferred: false,
    user: { id: 'admin-1', username: 'Admin', tag: 'Admin#0001' },
    member: makeAdminMember(guild.id, 'admin-1'),
    options: {
      getSubcommand: () => 'test',
      getUser: () => ({ id: 'raptor-1', username: 'raptorrr', tag: 'raptorrr#0001', displayAvatarURL: () => 'https://cdn.example/r.png' }),
    },
    deferReply: async () => {
      welcomeTestInt.deferred = true;
    },
    editReply: async (p: Record<string, unknown>) => {
      welcomeTestReply = p;
    },
    reply: async (p: Record<string, unknown>) => {
      welcomeTestReply = p;
    },
  };
  await handleSlashCommand(client as never, welcomeTestInt as never, ctx);
  assert.match(String(welcomeTestReply?.content), /Pratinjau Welcome/);
  assert.equal(welcomeSent.length, 3);

  let inviterTestReply: Record<string, unknown> | undefined;
  const inviterTestInt = {
    commandName: 'inviter-test',
    guild,
    channelId: 'inviter-ch',
    deferred: false,
    user: { id: 'admin-1', username: 'Admin', tag: 'Admin#0001' },
    member: makeAdminMember(guild.id, 'admin-1'),
    options: {
      getUser: (name: string) =>
        name === 'pembeli'
          ? null
          : name === 'pengundang'
            ? { id: 'inviter-1', username: 'Pacarviee', tag: 'Pacar viee#0001' }
            : { id: 'erik-id', username: 'erik', tag: 'erik#0001' },
    },
    deferReply: async () => {
      inviterTestInt.deferred = true;
    },
    editReply: async (p: Record<string, unknown>) => {
      inviterTestReply = p;
    },
    reply: async (p: Record<string, unknown>) => {
      inviterTestReply = p;
    },
  };
  await handleSlashCommand(client as never, inviterTestInt as never, ctx);
  assert.match(String(inviterTestReply?.content), /Contoh Inviter Log/);
  assert.equal(inviterSent.length, 3);
});

test('manual product publishes to chosen channel, Buy auto-creates format + QRIS invoice, and requesting kris sends saved QRIS', async (t) => {
  const previousFetch = global.fetch;
  const pixel = createCanvas(2, 2).toBuffer('image/png');
  const fetchedUrls: string[] = [];
  global.fetch = async (input: string | URL | Request) => {
    fetchedUrls.push(String(input));
    return new Response(new Uint8Array(pixel), { headers: { 'content-type': 'image/png' } });
  };
  t.after(() => {
    global.fetch = previousFetch;
  });

  const ctx = createRuntimeContext();
  const client = makeMockClient();
  const guild = makeMockGuild('guild-manual-product-flow');
  const gData = ensureGuildData(ctx.getStore(), guild.id);
  gData.qrisImageUrl = 'https://cdn.example/server-default-qris.png';
  gData.ticket.purchaseCategoryId = 'cat-purchase-prod';

  const product = {
    id: 'prod-comp-01',
    code: 'COMP-01',
    name: 'Completed Pack',
    price: 15000,
    description: 'Semua fitur Advanced\nSetup ticket system dasar\nEmbed rules & informasi',
    imageUrl: '',
    channelId: 'showcase-ch',
    footer: 'Powered by Vienna • Support Server',
    sellerQrisUrl: 'https://cdn.example/seller-own-qris.png',
    messageId: null,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  gData.products.push(product);

  const showcaseSent: Array<Record<string, unknown>> = [];
  guild.channels.cache.set('showcase-ch', {
    id: 'showcase-ch',
    name: 'showcase-pack',
    isTextBased: () => true,
    send: async (payload: Record<string, unknown>) => {
      showcaseSent.push(payload);
      return { id: 'prod-card-msg-1' };
    },
  });

  const published = await publishManualProductCard({
    client: client as never,
    guild: guild as never,
    store: ctx.getStore(),
    gData,
    product,
    channelId: 'showcase-ch',
    ctx,
  });
  assert.equal(published.messageId, 'prod-card-msg-1');
  assert.equal(showcaseSent.length, 1);
  const prodCardJson = JSON.stringify((showcaseSent[0].components as Array<{ toJSON: () => unknown }>)[0].toJSON());
  assert.match(prodCardJson, /Completed Pack/);
  assert.match(prodCardJson, /Rp15\.000/);
  assert.match(prodCardJson, /COMP-01/);
  assert.match(prodCardJson, /vienna_pricelist_buy:prod-comp-01/);

  const ticketChannelMsgs: Array<Record<string, unknown>> = [];
  (guild.channels as unknown as { create: (opts: Record<string, unknown>) => Promise<Record<string, unknown>> }).create =
    async () => ({
      id: 'ticket-prod-1',
      name: 'purchase-buyer-comp',
      url: `https://discord.com/channels/${guild.id}/ticket-prod-1`,
      send: async (payload: Record<string, unknown>) => {
        ticketChannelMsgs.push(payload);
        return { id: `tmsg-${ticketChannelMsgs.length}` };
      },
    });

  // 1. Click Buy on the manual product card -> auto welcome + purchase format + auto invoice
  let buyReply: Record<string, unknown> | undefined;
  const buyInt = {
    customId: 'vienna_pricelist_buy:prod-comp-01',
    guild,
    deferred: false,
    replied: false,
    user: { id: 'buyer-comp', username: 'BuyerComp', tag: 'BuyerComp#0001' },
    member: { id: 'buyer-comp', guild, permissions: '0', roles: [] },
    deferReply: async () => {
      buyInt.deferred = true;
    },
    editReply: async (p: Record<string, unknown>) => {
      buyReply = p;
    },
    reply: async (p: Record<string, unknown>) => {
      buyReply = p;
    },
  };
  await handleButton(client as never, buyInt as never, ctx);
  assert.match(String(buyReply?.content), /<#ticket-prod-1>/);
  assert.equal(ticketChannelMsgs.length, 2);
  assert.match(String(ticketChannelMsgs[1].content ?? ''), /<@buyer-comp>/);
  const welcomeJson = JSON.stringify((ticketChannelMsgs[0].components as Array<{ toJSON: () => unknown }>)[0].toJSON());
  assert.match(welcomeJson, /FORMAT PEMBELIAN/);
  assert.match(welcomeJson, /COMP-01/);
  assert.match(welcomeJson, /Completed Pack/);
  assert.match(welcomeJson, /Rp 15\.000/);
  assert.doesNotMatch(welcomeJson, /vienna_ticket_qris:/);
  assert.doesNotMatch(welcomeJson, /vienna_qris_acc:/);
  assert.match(welcomeJson, /vienna_ticket_close:/);

  assert.equal(gData.invoices.length, 1);
  assert.equal(gData.invoices[0].product, 'Completed Pack [COMP-01]');
  assert.equal(gData.invoices[0].amount, 15000);
  assert.equal(gData.invoices[0].status, 'unpaid');

  // 2. Buyer asks "minta kode pembayaran kris" inside the ticket -> auto sends saved QRIS + proof button
  await handleMessageCreate(
    client as never,
    {
      id: `msg-kris-${Date.now()}`,
      guild,
      channelId: 'ticket-prod-1',
      channel: {
        id: 'ticket-prod-1',
        name: 'purchase-buyer-comp',
        send: async (payload: Record<string, unknown>) => {
          ticketChannelMsgs.push(payload);
          return { id: `tmsg-${ticketChannelMsgs.length}` };
        },
      },
      content: 'kak minta kode pembayaran kris nya dong',
      attachments: new Map(),
      mentions: { users: new Map(), roles: new Map() },
      author: { id: 'buyer-comp', bot: false, tag: 'BuyerComp#0001' },
      member: null,
      reply: async () => ({ id: 'ignored' }),
    } as never,
    ctx
  );

  assert.equal(ticketChannelMsgs.length, 3);
  const qrisCardJson = JSON.stringify((ticketChannelMsgs[2].components as Array<{ toJSON: () => unknown }>)[0].toJSON());
  assert.match(qrisCardJson, /QRIS PAYMENT/);
  assert.match(qrisCardJson, /Completed Pack \[COMP-01\]/);
  assert.match(qrisCardJson, /vienna_qris_submit:/);
  assert.equal((ticketChannelMsgs[2].files as unknown[]).length, 1);
  assert.ok(fetchedUrls.includes('https://cdn.example/seller-own-qris.png'));
  assert.ok(!fetchedUrls.includes('https://cdn.example/server-default-qris.png'));
  assert.match(qrisCardJson, /QRIS Penanggung Jawab Produk/);
  assert.equal(gData.invoices.length, 1);
});

test('handleGuildMemberAdd prevents duplicate welcomes across concurrent events or recent channel messages', async (t) => {
  const previousFetch = global.fetch;
  const pixel = createCanvas(2, 2).toBuffer('image/png');
  global.fetch = async () => new Response(new Uint8Array(pixel), { headers: { 'content-type': 'image/png' } });
  t.after(() => {
    global.fetch = previousFetch;
  });

  const ctx = createRuntimeContext();
  const client = makeMockClient();
  const guild = makeMockGuild('guild-welcome-dedup');
  const gData = ensureGuildData(ctx.getStore(), guild.id);
  gData.welcomeChannelId = 'welcome-dedup-ch';
  gData.welcomeBackgroundUrl = '';

  const sentMessages: Array<{ id: string; createdTimestamp: number; author: { id: string }; content: string }> = [];
  guild.channels.cache.set('welcome-dedup-ch', {
    id: 'welcome-dedup-ch',
    name: 'welcome',
    isTextBased: () => true,
    messages: {
      fetch: async () => new Map(sentMessages.map((m) => [m.id, m])),
    },
    send: async (payload: Record<string, unknown>) => {
      const msg = {
        id: `w-msg-${sentMessages.length + 1}`,
        createdTimestamp: Date.now(),
        author: { id: client.user.id },
        content: String(payload.content ?? ''),
      };
      sentMessages.push(msg);
      return msg;
    },
  });

  const memberA = {
    id: 'dedup-user-a',
    displayName: 'Ndut',
    guild,
    user: { id: 'dedup-user-a', username: 'ndut', tag: 'ndut#0001', displayAvatarURL: () => 'https://cdn.example/a.png' },
  };
  await Promise.all([
    handleGuildMemberAdd(client as never, memberA as never, ctx),
    handleGuildMemberAdd(client as never, memberA as never, ctx),
  ]);
  assert.equal(sentMessages.length, 1);

  sentMessages.push({
    id: 'external-bot-msg',
    createdTimestamp: Date.now(),
    author: { id: client.user.id },
    content: '**𝑾𝒆𝒍𝒄𝒐𝒎𝒆, <@dedup-user-b>!**\n**To the Royal House Vallencourt.**',
  });
  const memberB = {
    id: 'dedup-user-b',
    displayName: 'OtherUser',
    guild,
    user: { id: 'dedup-user-b', username: 'other', tag: 'other#0001', displayAvatarURL: () => 'https://cdn.example/b.png' },
  };
  await handleGuildMemberAdd(client as never, memberB as never, ctx);
  assert.equal(sentMessages.length, 2);
});

test('Google Drive public link resolves to direct image, private HTML returns helpful error, and scenic welcome renders 735x250', async (t) => {
  const previousFetch = global.fetch;
  t.after(() => {
    global.fetch = previousFetch;
  });

  global.fetch = async (input: string | URL | Request) => {
    const url = String(input);
    if (url.includes('PUBLIC_DRIVE_ID')) {
      return new Response('', { headers: { 'content-type': 'image/png' } });
    }
    return new Response('<html>Sign in</html>', { headers: { 'content-type': 'text/html; charset=utf-8' } });
  };

  const okDrive = await resolveImageOrPinterestUrl('https://drive.google.com/file/d/PUBLIC_DRIVE_ID_12345/view?usp=drive_link');
  assert.equal(okDrive.ok, true);
  assert.match(String(okDrive.imageUrl), /lh3\.googleusercontent\.com\/d\/PUBLIC_DRIVE_ID_12345/);

  const privateDrive = await resolveImageOrPinterestUrl('https://drive.google.com/file/d/PRIVATE_DRIVE_ID_123/view?usp=drive_link');
  assert.equal(privateDrive.ok, false);
  assert.match(String(privateDrive.error), /Siapa saja yang memiliki link|Anyone with the link/i);

  const pixel = createCanvas(2, 2).toBuffer('image/png');
  global.fetch = async () => new Response(new Uint8Array(pixel), { headers: { 'content-type': 'image/png' } });
  const scenicBuf = await renderWelcomeBannerBuffer(
    {
      displayName: 'Ndut Sipetani',
      user: { username: 'ciikooo_', displayAvatarURL: () => 'https://cdn.example/avatar.png' },
    } as never,
    ''
  );
  const img = await loadImage(scenicBuf);
  assert.equal(img.width, 735);
  assert.equal(img.height, 250);
});

test('Vercel two-way bridge verifies secrets in constant time, rejects private SSRF URLs, and masks secrets', () => {
  assert.equal(verifyBridgeSecret('super-secret-token-1234', 'super-secret-token-1234'), true);
  assert.equal(verifyBridgeSecret('wrong-secret-token-1234', 'super-secret-token-1234'), false);
  assert.equal(verifyBridgeSecret('', 'super-secret-token-1234'), false);

  assert.equal(isSafeHttpsUrl('http://localhost:3000'), null);
  assert.equal(isSafeHttpsUrl('https://127.0.0.1/api'), null);
  assert.equal(isSafeHttpsUrl('https://169.254.169.254/latest'), null);
  assert.ok(isSafeHttpsUrl('https://vienna-dashboard.vercel.app'));

  const store = structuredClone(DEFAULT_STORE);
  store.bridgeConfig = {
    enabled: true,
    vercelAppUrl: 'https://vienna-dashboard.vercel.app',
    deployHookUrl: 'https://api.vercel.com/v1/integrations/deploy/prj_123/secret9999',
    autoSyncOnChange: true,
    syncSecret: 'abcd1234efgh5678ijkl',
    lastSyncAt: null,
    lastSyncDirection: null,
    lastSyncStatus: null,
    lastSyncMessage: null,
  };

  const sanitized = sanitizeBridgeStatus(store, 'https://ais-dev-example.run.app');
  assert.equal(sanitized.hasSyncSecret, true);
  assert.equal(sanitized.syncSecretHint, '••••ijkl');
  assert.equal(sanitized.hasDeployHook, true);
  assert.equal(sanitized.deployHookHint, '••••9999');
  assert.equal(JSON.stringify(sanitized).includes('abcd1234efgh5678ijkl'), false);

  const exported = buildExportBundle(store, 'guild-test');
  assert.equal(JSON.stringify(exported).includes('abcd1234efgh5678ijkl'), false);
  assert.equal(JSON.stringify(exported).includes('secret9999'), false);
});

test('fetchCachedImageAttachment refreshes expired Discord CDN URLs via bot token and caches result', async (t) => {
  const previousFetch = global.fetch;
  const previousToken = process.env.DISCORD_BOT_TOKEN;
  process.env.DISCORD_BOT_TOKEN = 'test-bot-token';

  const pixel = createCanvas(4, 4).toBuffer('image/png');
  const expiredUrl = `https://cdn.discordapp.com/attachments/1512484369431003198/1561741774005993512/test-${Date.now()}.gif?ex=expired&is=expired&hm=abc`;
  const refreshedUrl = 'https://cdn.discordapp.com/attachments/1512484369431003198/1561741774005993512/test-fresh.gif?ex=fresh&is=fresh&hm=xyz';

  const seenUrls: string[] = [];
  global.fetch = async (input: string | URL | Request) => {
    const url = String(input);
    seenUrls.push(url);
    if (url === expiredUrl) {
      return new Response('This content is no longer available.', { status: 404 });
    }
    if (url === 'https://discord.com/api/v10/attachments/refresh-urls') {
      return new Response(
        JSON.stringify({
          refreshed_urls: [{ original: expiredUrl, refreshed: refreshedUrl }],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
    if (url === refreshedUrl) {
      return new Response(new Uint8Array(pixel), { status: 200, headers: { 'content-type': 'image/gif' } });
    }
    return new Response('', { status: 404 });
  };

  t.after(() => {
    global.fetch = previousFetch;
    if (previousToken === undefined) {
      delete process.env.DISCORD_BOT_TOKEN;
    } else {
      process.env.DISCORD_BOT_TOKEN = previousToken;
    }
  });

  const prefix = `cdn-refresh-${Date.now()}`;
  const att = await fetchCachedImageAttachment(expiredUrl, prefix, 'welcome-bg');
  assert.ok(att);
  assert.equal(att.name, 'welcome-bg.gif');
  assert.ok(seenUrls.includes('https://discord.com/api/v10/attachments/refresh-urls'));
  assert.ok(seenUrls.includes(refreshedUrl));
});

test('music engine detects YouTube, Spotify, SoundCloud, direct audio, search queries, and rejects unsafe URLs', () => {
  assert.equal(detectMusicQueryKind('https://www.youtube.com/watch?v=dQw4w9WgXcQ').kind, 'youtube_video');
  assert.equal(detectMusicQueryKind('https://youtu.be/dQw4w9WgXcQ').kind, 'youtube_video');
  assert.equal(
    detectMusicQueryKind('https://www.youtube.com/playlist?list=PL123456789').kind,
    'youtube_playlist'
  );

  const spTrack = detectMusicQueryKind('https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT');
  assert.equal(spTrack.kind, 'spotify');
  if (spTrack.kind === 'spotify') {
    assert.equal(spTrack.spotifyType, 'track');
    assert.equal(spTrack.id, '4cOdK2wGLETKBW3PvgPWqT');
  }

  const spPlaylist = detectMusicQueryKind('https://open.spotify.com/intl-id/playlist/37i9dQZF1DXcBWIGoYBM5M');
  assert.equal(spPlaylist.kind, 'spotify');
  if (spPlaylist.kind === 'spotify') {
    assert.equal(spPlaylist.spotifyType, 'playlist');
    assert.equal(spPlaylist.id, '37i9dQZF1DXcBWIGoYBM5M');
  }

  assert.equal(detectMusicQueryKind('https://soundcloud.com/artist/track-name').kind, 'soundcloud');
  assert.equal(detectMusicQueryKind('https://cdn.example.com/audio/song.mp3').kind, 'direct_audio');
  assert.equal(detectMusicQueryKind('komang raim laode').kind, 'search');

  assert.equal(detectMusicQueryKind('http://localhost:3000/song.mp3').kind, 'invalid_url');
  assert.equal(detectMusicQueryKind('https://127.0.0.1/audio.mp3').kind, 'invalid_url');
  assert.equal(detectMusicQueryKind('https://169.254.169.254/latest/meta-data').kind, 'invalid_url');
  assert.equal(detectMusicQueryKind('file:///etc/passwd').kind, 'invalid_url');
});

test('parseSpotifyEmbedHtml extracts track and playlist items and formats duration safely', () => {
  const trackHtml = `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
    props: {
      pageProps: {
        state: {
          data: {
            entity: {
              title: 'Komang',
              artists: [{ name: 'Raim Laode' }],
              duration: 222000,
              visualIdentity: { image: [{ url: 'https://i.scdn.co/image/abc123' }] },
            },
          },
        },
      },
    },
  })}</script>`;

  const tracks = parseSpotifyEmbedHtml(trackHtml, 'track');
  assert.equal(tracks.length, 1);
  assert.equal(tracks[0].title, 'Komang');
  assert.equal(tracks[0].artist, 'Raim Laode');
  assert.equal(tracks[0].durationSec, 222);
  assert.equal(formatSeconds(222), '3:42');
  assert.equal(formatSeconds(3725), '1:02:05');

  const playlistHtml = `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
    props: {
      pageProps: {
        state: {
          data: {
            entity: {
              trackList: [
                { title: 'Song One', subtitle: 'Artist A', duration: 180000 },
                { title: 'Song Two', subtitle: 'Artist B', duration: 200000 },
              ],
            },
          },
        },
      },
    },
  })}</script>`;
  const playlistTracks = parseSpotifyEmbedHtml(playlistHtml, 'playlist');
  assert.equal(playlistTracks.length, 2);
  assert.equal(playlistTracks[1].title, 'Song Two');
  assert.equal(playlistTracks[1].artist, 'Artist B');
});

test('music slash commands are registered and idle guild snapshot + controls respond safely', () => {
  const names = buildViennaSlashCommands().map((c) => c.name);
  for (const cmd of [
    'join',
    'leave',
    'play',
    'pause',
    'resume',
    'skip',
    'stop',
    'queue',
    'nowplaying',
    'volume',
    'loop',
    'shuffle',
    'autoplay',
  ]) {
    assert.ok(names.includes(cmd), `Missing slash command /${cmd}`);
  }

  const snap = getMusicSnapshot('non-existent-guild');
  assert.equal(snap.connected, false);
  assert.equal(snap.autoplay, true);
  assert.equal(controlMusic('non-existent-guild', 'skip').ok, false);
  assert.ok(buildNowPlayingEmbed(snap).toJSON().title);
  assert.ok(buildQueueEmbed(snap).toJSON().title);
  const rows = buildMusicControlRows(snap);
  assert.equal(rows.length, 2);
  assert.match(JSON.stringify(rows[1].toJSON()), /music:autoplay/);
  assert.match(JSON.stringify(rows[1].toJSON()), /Autoplay: ON/);

  // m! prefix has been removed; g! and configured server prefix remain active
  const removedPrefix = parseMusicPrefixCommand(
    'm!p\nhttps://www.youtube.com/watch?v=f2lD7clyD3E&list=RDf2lD7clyD3E&start_radio=1',
    '!'
  );
  assert.equal(removedPrefix, null);
  const parsedMulti = parseMusicPrefixCommand(
    'g!play\nhttps://www.youtube.com/watch?v=f2lD7clyD3E&list=RDf2lD7clyD3E&start_radio=1',
    '!'
  );
  assert.deepEqual(parsedMulti, {
    prefixUsed: 'g!',
    trigger: 'play',
    arg: 'https://www.youtube.com/watch?v=f2lD7clyD3E&list=RDf2lD7clyD3E&start_radio=1',
  });
  assert.deepEqual(parseMusicPrefixCommand('!autoplay off', '!'), {
    prefixUsed: '!',
    trigger: 'autoplay',
    arg: 'off',
  });
  assert.deepEqual(parseMusicPrefixCommand('g!play https://open.spotify.com/track/12345', '!'), {
    prefixUsed: 'g!',
    trigger: 'play',
    arg: 'https://open.spotify.com/track/12345',
  });
  assert.deepEqual(parseMusicPrefixCommand('G!skip', '!'), {
    prefixUsed: 'g!',
    trigger: 'skip',
    arg: '',
  });
  assert.deepEqual(parseMusicPrefixCommand('g!247 on', '!'), {
    prefixUsed: 'g!',
    trigger: '247',
    arg: 'on',
  });
  assert.equal(parseMusicPrefixCommand('m!halo', '!'), null);
  assert.equal(parseMusicPrefixCommand('g!halo', '!'), null);

  const detectedRadio = detectMusicQueryKind(
    'https://www.youtube.com/watch?v=f2lD7clyD3E&list=RDf2lD7clyD3E&start_radio=1'
  );
  assert.equal(detectedRadio.kind, 'youtube_playlist');
  if (detectedRadio.kind === 'youtube_playlist') {
    assert.equal(detectedRadio.isRadio, true);
    assert.equal(detectedRadio.seedVideoId, 'f2lD7clyD3E');
  }
});

test('seller helpers sanitize names, resolve guild members, and authorize ticket actions', async () => {
  assert.equal(sanitizeSellerName('  @everyone  Penjual   Utama @here '), 'everyone Penjual Utama here');

  const sellerMember = {
    id: '222333444555666777',
    displayName: 'Kak Rina',
    nickname: 'Rina Store',
    user: { username: 'rina_seller', tag: 'rina_seller#0', globalName: 'Rina Global' },
  };
  const cacheMap = new Map<string, typeof sellerMember>([[sellerMember.id, sellerMember]]);
  const mockGuild = {
    members: {
      cache: {
        get: (id: string) => cacheMap.get(id),
        find: (fn: (m: typeof sellerMember) => boolean) => {
          for (const m of cacheMap.values()) {
            if (fn(m)) return m;
          }
          return undefined;
        },
      },
    },
  };

  assert.equal((await resolveSellerMember(mockGuild as never, '@rina_seller')).userId, sellerMember.id);
  assert.equal((await resolveSellerMember(mockGuild as never, 'Kak Rina')).userId, sellerMember.id);
  assert.equal((await resolveSellerMember(mockGuild as never, sellerMember.id)).userId, sellerMember.id);
  assert.equal((await resolveSellerMember(mockGuild as never, '@everyone')).userId, null);
  assert.equal((await resolveSellerMember(mockGuild as never, 'tidak_ada')).userId, null);

  const gData = ensureGuildData(structuredClone(DEFAULT_STORE), 'guild-seller-auth');
  gData.adminRoleId = '999888777666555444';

  const ticket = { sellerUserId: sellerMember.id };
  assert.equal(isTicketSellerOrAdmin(makeAdminMember('guild-seller-auth', 'admin-1') as never, ticket, gData), true);
  assert.equal(
    isTicketSellerOrAdmin({ id: sellerMember.id, permissions: '0', roles: [] } as never, ticket, gData),
    true
  );
  assert.equal(
    isTicketSellerOrAdmin({ id: 'random-user', permissions: '0', roles: [] } as never, ticket, gData),
    false
  );
});

test('product Buy button and dropdown assign seller, lock adminRoleId send permission, and allow seller close', async () => {
  const ctx = createRuntimeContext();
  const client = makeMockClient();
  const guild = makeMockGuild('guild-seller-ticket');
  const gData = ensureGuildData(ctx.getStore(), guild.id);
  gData.adminRoleId = '900000000000000001';
  gData.ticket.purchaseCategoryId = 'cat-seller-1';

  const sellerId = '800000000000000002';
  const sellerMember = {
    id: sellerId,
    displayName: 'Seller Budi',
    nickname: 'Budi',
    user: { username: 'budi_store', tag: 'budi_store#0', globalName: 'Budi Store' },
  };
  const memberCache = new Map<string, typeof sellerMember>([[sellerId, sellerMember]]);
  (guild as unknown as Record<string, unknown>).members = {
    cache: {
      get: (id: string) => memberCache.get(id),
      find: (fn: (m: typeof sellerMember) => boolean) => {
        for (const m of memberCache.values()) {
          if (fn(m)) return m;
        }
        return undefined;
      },
    },
  };

  const product = {
    id: 'prod-seller-1',
    code: 'NITRO-1',
    name: 'Nitro Boost 1 Bulan',
    price: 35000,
    description: 'Garansi penuh\nProses cepat',
    imageUrl: '',
    channelId: 'ch-catalog',
    footer: 'Powered by Vienna',
    sellerName: '@budi_store',
    sellerUserId: undefined,
    messageId: null,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  gData.products.push(product);

  const cardJson = JSON.stringify(
    buildManualProductCardPayload({ client: client as never, guild: guild as never, product, mediaUrl: null }).toJSON()
  );
  assert.match(cardJson, /Penanggung Jawab: \*\*@budi_store\*\*/);

  const createdChannels: Array<Record<string, unknown>> = [];
  const ticketMessages: Array<Record<string, unknown>> = [];
  (guild.channels as unknown as { create: (opts: Record<string, unknown>) => Promise<Record<string, unknown>> }).create =
    async (opts: Record<string, unknown>) => {
      createdChannels.push(opts);
      return {
        id: 'ch-seller-ticket-1',
        url: `https://discord.com/channels/${guild.id}/ch-seller-ticket-1`,
        send: async (payload: Record<string, unknown>) => {
          ticketMessages.push(payload);
          return { id: 'msg-welcome-seller-1' };
        },
      };
    };

  const buyInteraction = {
    customId: `vienna_pricelist_buy:${product.id}`,
    guild,
    deferred: false,
    replied: false,
    message: { components: [] },
    user: { id: 'buyer-55', username: 'BuyerLima', tag: 'BuyerLima#0001' },
    member: { id: 'buyer-55', guild, permissions: '0', roles: [] },
    deferReply: async () => {
      buyInteraction.deferred = true;
    },
    editReply: async () => {},
    reply: async () => {},
  };

  await handleButton(client as never, buyInteraction as never, ctx);

  assert.equal(createdChannels.length, 1);
  const overwrites = createdChannels[0].permissionOverwrites as Array<{ id: string; allow?: bigint[]; deny?: bigint[] }>;
  const sellerOw = overwrites.find((o) => o.id === sellerId);
  const adminRoleOw = overwrites.find((o) => o.id === gData.adminRoleId);
  assert.ok(sellerOw?.allow?.includes(PermissionFlagsBits.ViewChannel));
  assert.ok(sellerOw?.allow?.includes(PermissionFlagsBits.SendMessages));
  assert.ok(adminRoleOw?.allow?.includes(PermissionFlagsBits.ViewChannel));
  assert.ok(adminRoleOw?.deny?.includes(PermissionFlagsBits.SendMessages));

  const savedTicket = gData.activeTickets[0];
  assert.equal(savedTicket.sellerUserId, sellerId);
  assert.equal(savedTicket.sellerName, '@budi_store');
  assert.equal(savedTicket.productCode, 'NITRO-1');
  assert.equal(gData.invoices[0].sellerUserId, sellerId);
  assert.equal(gData.invoices[0].sellerName, '@budi_store');

  const welcomePayload = ticketMessages[0];
  assert.match(JSON.stringify(welcomePayload.components), new RegExp(`<@${sellerId}>`));
  const allowedMentions = welcomePayload.allowedMentions as { users: string[]; parse: string[] };
  assert.deepEqual(allowedMentions.parse, []);
  assert.ok(allowedMentions.users.includes('buyer-55'));
  assert.ok(allowedMentions.users.includes(sellerId));

  // Unrelated member cannot close
  let deniedClose = '';
  await handleButton(
    client as never,
    {
      customId: `vienna_ticket_close:${savedTicket.code}`,
      guild,
      channelId: savedTicket.channelId,
      user: { id: 'other-user', tag: 'Other#0001' },
      member: { id: 'other-user', guild, permissions: '0', roles: [] },
      reply: async (p: Record<string, unknown>) => {
        deniedClose = String(p.content);
      },
    } as never,
    ctx
  );
  assert.match(deniedClose, /Penanggung Jawab/);
  assert.equal(ctx.getStore().guilds[guild.id].activeTickets.length, 1);

  // Assigned seller CAN close
  let sellerClose = '';
  await handleButton(
    client as never,
    {
      customId: `vienna_ticket_close:${savedTicket.code}`,
      guild,
      channelId: savedTicket.channelId,
      user: { id: sellerId, tag: 'budi_store#0' },
      member: { id: sellerId, guild, permissions: '0', roles: [] },
      reply: async (p: unknown) => {
        sellerClose = String(p);
      },
    } as never,
    ctx
  );
  assert.match(sellerClose, /Tiket ditutup/);
  assert.equal(ctx.getStore().guilds[guild.id].activeTickets.length, 0);

  // Dropdown selection in an existing open purchase ticket locks channel to seller
  const editedOverwrites: Array<{ id: string; perms: Record<string, boolean> }> = [];
  let selectReply: Record<string, unknown> | undefined;
  ctx.getStore().guilds[guild.id].activeTickets.push({
    code: 'SEL999',
    channelId: 'ch-open-select',
    userId: 'buyer-66',
    username: 'BuyerEnam',
    type: 'purchase',
    createdAt: Date.now(),
  });
  await handleStringSelect(
    {
      customId: 'vienna_ticket_product_select:SEL999',
      guild,
      channelId: 'ch-open-select',
      channel: {
        permissionOverwrites: {
          edit: async (id: string, perms: Record<string, boolean>) => {
            editedOverwrites.push({ id, perms });
          },
        },
      },
      values: [product.id],
      user: { id: 'buyer-66', username: 'BuyerEnam', tag: 'BuyerEnam#0001' },
      reply: async (p: Record<string, unknown>) => {
        selectReply = p;
      },
    } as never,
    ctx
  );

  assert.equal(editedOverwrites.length, 2);
  assert.equal(editedOverwrites[0].id, sellerId);
  assert.equal(editedOverwrites[0].perms.SendMessages, true);
  assert.equal(editedOverwrites[1].id, gData.adminRoleId);
  assert.equal(editedOverwrites[1].perms.SendMessages, false);
  assert.match(String(selectReply?.content), new RegExp(`<@${sellerId}>`));
  assert.equal(ctx.getStore().guilds[guild.id].activeTickets.find((t) => t.code === 'SEL999')?.sellerUserId, sellerId);
});

test('buildFfmpegOpusArgs uses native libopus Ogg, HLS-safe flags, and strict protocol whitelist', () => {
  const hlsArgs = buildFfmpegOpusArgs(
    { kind: 'url', url: 'https://playback.media-streaming.soundcloud.cloud/abc/playlist.m3u8?exp=1' },
    85
  );
  assert.ok(hlsArgs.includes('libopus'));
  assert.ok(hlsArgs.includes('ogg'));
  assert.ok(hlsArgs.includes('-rw_timeout'));
  assert.ok(hlsArgs.includes('-http_seekable'));
  assert.ok(hlsArgs.includes('-http_persistent'));
  assert.equal(hlsArgs[hlsArgs.indexOf('-http_persistent') + 1], '0');
  assert.ok(!hlsArgs.includes('-reconnect_streamed'));
  const hlsWhitelistIdx = hlsArgs.indexOf('-protocol_whitelist');
  assert.ok(hlsWhitelistIdx >= 0);
  assert.equal(hlsArgs[hlsWhitelistIdx + 1], 'https,tls,tcp,crypto,http,httpproxy');
  assert.ok(!hlsArgs[hlsWhitelistIdx + 1].includes('file'));

  const directArgs = buildFfmpegOpusArgs({ kind: 'url', url: 'https://cdn.example.com/audio/track.mp3' }, 85);
  assert.ok(directArgs.includes('-reconnect'));
  assert.ok(directArgs.includes('-reconnect_streamed'));
  assert.ok(directArgs.includes('libopus'));
  assert.ok(directArgs.includes('ogg'));
  assert.ok(directArgs.includes('volume=0.85'));
  const directWhitelistIdx = directArgs.indexOf('-protocol_whitelist');
  assert.ok(directWhitelistIdx >= 0);
  assert.equal(directArgs[directWhitelistIdx + 1], 'https,tls,tcp,crypto,http,httpproxy');
  assert.ok(!directArgs[directWhitelistIdx + 1].includes('file'));

  const pipeArgs = buildFfmpegOpusArgs({ kind: 'pipe' }, 120);
  assert.ok(pipeArgs.includes('pipe:0'));
  assert.ok(pipeArgs.includes('libopus'));
  assert.ok(pipeArgs.includes('ogg'));
  assert.ok(pipeArgs.includes('volume=1.20'));
});

test('seller QRIS overrides server QRIS, never leaks server QRIS when missing, and QRIS/ticket buttons deduplicate', async () => {
  const ctx = createRuntimeContext();
  const client = makeMockClient();
  const guild = makeMockGuild('guild-seller-qris');
  const gData = ensureGuildData(ctx.getStore(), guild.id);
  gData.qrisImageUrl = 'https://cdn.example.com/server-discord-qris.png';

  const prodWithQris = {
    id: 'prod-qris-1',
    code: 'QRIS1',
    name: 'Akun Premium',
    price: 50000,
    description: 'Siap pakai',
    imageUrl: '',
    channelId: 'ch-cat',
    footer: 'Vienna',
    sellerName: '@penjual_a',
    sellerUserId: '123456789012345678',
    sellerQrisUrl: '/api/bot/assets/sellerqrisurl-abc123def456.png',
    messageId: null,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  const prodWithoutQris = {
    id: 'prod-qris-2',
    code: 'QRIS2',
    name: 'Jasa Edit',
    price: 25000,
    description: 'Cepat',
    imageUrl: '',
    channelId: 'ch-cat',
    footer: 'Vienna',
    sellerName: '@penjual_b',
    sellerUserId: '223456789012345678',
    messageId: null,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  gData.products.push(prodWithQris, prodWithoutQris);

  const cfgWithSellerQris = resolveInvoiceQrisConfig({
    guildId: guild.id,
    gData,
    invoice: {
      id: 'inv-1',
      ticketCode: 'TK1',
      channelId: 'ch-t1',
      invoiceMessageId: '',
      reviewMessageId: null,
      buyerId: 'buyer-1',
      submittedById: null,
      product: 'Akun Premium [QRIS1]',
      productId: prodWithQris.id,
      productCode: prodWithQris.code,
      amount: 50000,
      proofUrl: null,
      status: 'unpaid',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    },
  });
  assert.equal(cfgWithSellerQris.source, 'seller');
  assert.equal(cfgWithSellerQris.url, prodWithQris.sellerQrisUrl);

  // When a catalog product has NO seller QRIS, do NOT fall back to the server Discord QRIS.
  const cfgMissingSellerQris = resolveInvoiceQrisConfig({
    guildId: guild.id,
    gData,
    invoice: {
      id: 'inv-2',
      ticketCode: 'TK2',
      channelId: 'ch-t2',
      invoiceMessageId: '',
      reviewMessageId: null,
      buyerId: 'buyer-2',
      submittedById: null,
      product: 'Jasa Edit [QRIS2]',
      productId: prodWithoutQris.id,
      productCode: prodWithoutQris.code,
      amount: 25000,
      proofUrl: null,
      status: 'unpaid',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    },
  });
  assert.equal(cfgMissingSellerQris.source, 'seller_missing');
  assert.equal(cfgMissingSellerQris.url, '');

  // Ad-hoc invoice (no product) still uses store QRIS fallback.
  const cfgAdHoc = resolveInvoiceQrisConfig({
    guildId: guild.id,
    gData,
    invoice: {
      id: 'inv-3',
      ticketCode: 'TK3',
      channelId: 'ch-t3',
      invoiceMessageId: '',
      reviewMessageId: null,
      buyerId: 'buyer-3',
      submittedById: null,
      product: 'Order Custom',
      amount: 10000,
      proofUrl: null,
      status: 'unpaid',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    },
  });
  assert.equal(cfgAdHoc.source, 'store');
  assert.equal(cfgAdHoc.url, gData.qrisImageUrl);

  // Pressing the same QRIS button twice (or duplicate interaction ID) only sends 1 QRIS card.
  let sentCount = 0;
  const sentPayloads: Array<Record<string, unknown>> = [];
  const fakeChannel = {
    id: 'ch-dedupe-qris',
    isTextBased: () => true,
    send: async (payload: Record<string, unknown>) => {
      sentCount += 1;
      sentPayloads.push(payload);
      await new Promise((r) => setTimeout(r, 25));
      return { id: `msg-qris-${sentCount}` };
    },
  };
  gData.invoices.push({
    id: 'inv-dedupe',
    ticketCode: 'TKD1',
    channelId: fakeChannel.id,
    invoiceMessageId: '',
    reviewMessageId: null,
    buyerId: 'buyer-dedupe',
    submittedById: null,
    product: 'Jasa Edit [QRIS2]',
    productId: prodWithoutQris.id,
    productCode: prodWithoutQris.code,
    amount: 25000,
    proofUrl: null,
    status: 'unpaid',
    createdAt: Date.now(),
    updatedAt: Date.now(),
  });

  const makeQrisButtonInteraction = (interactionId: string) => ({
    id: interactionId,
    customId: 'vienna_ticket_qris:inv-dedupe',
    guild,
    channelId: fakeChannel.id,
    channel: fakeChannel,
    user: { id: 'buyer-dedupe', tag: 'Buyer#1' },
    member: { id: 'buyer-dedupe', guild, permissions: '0', roles: [] },
    deferred: false,
    replied: false,
    isChatInputCommand: () => false,
    isButton: () => true,
    isModalSubmit: () => false,
    isChannelSelectMenu: () => false,
    isRoleSelectMenu: () => false,
    isStringSelectMenu: () => false,
    isRepliable: () => true,
    deferReply: async function () { this.deferred = true; },
    editReply: async () => {},
    reply: async function () { this.replied = true; },
  });

  // 1) Duplicate interaction ID ignored
  await Promise.all([
    handleInteractionCreate(client as never, makeQrisButtonInteraction('int-same-1') as never, ctx),
    handleInteractionCreate(client as never, makeQrisButtonInteraction('int-same-1') as never, ctx),
  ]);
  assert.equal(sentCount, 1);

  // 2) Rapid double click with different interaction IDs deduplicated within 5s window
  await handleInteractionCreate(client as never, makeQrisButtonInteraction('int-rapid-2') as never, ctx);
  assert.equal(sentCount, 1);
  assert.match(JSON.stringify(sentPayloads[0].components), /QRIS penanggung jawab/);
});

test('music search filters out snipped previews and ranks full-length matching tracks ahead of 60s clips or compilations', () => {
  assert.equal(isShortPreviewTitle('Tulus - Hati Hati Di Jalan (Preview 1 menit)', 'Tulus Hati Hati Di Jalan'), true);
  assert.equal(isShortPreviewTitle('Tulus - Hati Hati Di Jalan (Preview 1 menit)', 'Hati Hati Di Jalan preview'), false);

  // Reject SNIP / truncated / snipped transcoding tracks
  assert.equal(
    isFullLengthSoundCloudTrack({
      title: 'Song A',
      duration: 30_000,
      full_duration: 210_000,
      policy: 'ALLOW',
      media: { transcodings: [{ url: 'https://api-v2.soundcloud.com/media/1', format: { protocol: 'hls', mime_type: 'audio/mp4' } }] },
    }),
    false
  );
  assert.equal(
    isFullLengthSoundCloudTrack({
      title: 'Song B',
      duration: 240_000,
      full_duration: 240_000,
      policy: 'ALLOW',
      media: { transcodings: [{ url: 'https://api-v2.soundcloud.com/media/2', snipped: true, format: { protocol: 'hls', mime_type: 'audio/mp4' } }] },
    }),
    false
  );
  assert.equal(
    isFullLengthSoundCloudTrack({
      title: 'Song C Full',
      duration: 242_000,
      full_duration: 242_000,
      policy: 'ALLOW',
      media: { transcodings: [{ url: 'https://api-v2.soundcloud.com/media/3', snipped: false, format: { protocol: 'hls', mime_type: 'audio/mp4' } }] },
    }),
    true
  );

  const fullScore = scoreTrackCandidate({
    title: 'TULUS - Hati-Hati di Jalan',
    durationSec: 242,
    query: 'Tulus Hati Hati di Jalan',
    expectedDurationSec: 245,
  });
  const clipScore = scoreTrackCandidate({
    title: 'TULUS - Hati-Hati di Jalan (60s Preview)',
    durationSec: 60,
    query: 'Tulus Hati Hati di Jalan',
    expectedDurationSec: 245,
  });
  const compilationScore = scoreTrackCandidate({
    title: 'HATI HATI DI JALAN',
    durationSec: 2760,
    query: 'Tulus Hati Hati di Jalan',
    expectedDurationSec: 245,
  });
  assert.ok(fullScore > clipScore);
  assert.ok(fullScore > compilationScore);
});

test('Penanggung Jawab can ACC Produk and Close Ticket, unrelated members are blocked, and swapped-order pricelist names match catalog', async () => {
  const ctx = createRuntimeContext();
  const client = makeMockClient();
  const guild = makeMockGuild('guild-pj-acc-close');
  const gData = ensureGuildData(ctx.getStore(), guild.id);
  gData.ticket.purchaseCategoryId = 'cat-pj-1';

  const sellerId = '777000111222333444';
  const product = {
    id: 'prod-rbx-100',
    code: 'RBX100',
    name: '100 Robux Instan',
    price: 20000,
    description: 'Proses cepat via username',
    imageUrl: '',
    channelId: 'ch-pricelist',
    footer: 'Vienna Store',
    sellerName: '@penjual_robux',
    sellerUserId: sellerId,
    messageId: null,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  gData.products.push(product);

  const ticketMessages: Array<Record<string, unknown>> = [];
  let editedInvoiceMsg: Record<string, unknown> | undefined;
  (guild.channels as unknown as { create: (opts: Record<string, unknown>) => Promise<Record<string, unknown>> }).create =
    async () => ({
      id: 'ch-pj-ticket-1',
      url: `https://discord.com/channels/${guild.id}/ch-pj-ticket-1`,
      isTextBased: () => true,
      send: async (payload: Record<string, unknown>) => {
        ticketMessages.push(payload);
        return { id: 'msg-pj-welcome-1' };
      },
      messages: {
        fetch: async (id: string) =>
          id === 'msg-pj-welcome-1'
            ? {
                id,
                edit: async (payload: Record<string, unknown>) => {
                  editedInvoiceMsg = payload;
                },
              }
            : null,
      },
    });

  // Generic Buy button whose card text swaps word order: "Robux 100 Instan" vs catalog "100 Robux Instan"
  const buyInteraction = {
    customId: 'vienna_pricelist_buy',
    guild,
    deferred: false,
    replied: false,
    message: {
      components: [
        {
          type: 17,
          components: [{ type: 10, content: '## Robux 100 Instan\n`Rp 20.000`' }],
        },
      ],
    },
    user: { id: 'buyer-pj-1', username: 'Leonard', tag: 'Leonard#0001' },
    member: { id: 'buyer-pj-1', guild, permissions: '0', roles: [] },
    deferReply: async () => {
      buyInteraction.deferred = true;
    },
    editReply: async () => {},
    reply: async () => {},
  };

  await handleButton(client as never, buyInteraction as never, ctx);

  assert.equal(gData.activeTickets.length, 1);
  assert.equal(gData.invoices.length, 1);
  const ticket = gData.activeTickets[0];
  const inv = gData.invoices[0];
  assert.equal(ticket.productCode, 'RBX100');
  assert.equal(ticket.sellerUserId, sellerId);
  assert.equal(ticket.sellerName, '@penjual_robux');

  const welcomeJson = JSON.stringify(ticketMessages[0].components);
  assert.doesNotMatch(welcomeJson, /vienna_ticket_qris:/);
  assert.doesNotMatch(welcomeJson, /vienna_qris_acc:/);
  assert.match(welcomeJson, /vienna_ticket_close:/);
  assert.doesNotMatch(welcomeJson, /Close Ticket \(Admin\)/);
  assert.match(welcomeJson, /RBX100/);
  assert.match(welcomeJson, new RegExp(`<@${sellerId}>`));

  // Simulate an older ticket where sellerUserId was not persisted on activeTicket/invoice —
  // getEffectiveSellerRef must still resolve it from the linked product.
  delete ticket.sellerUserId;
  delete inv.sellerUserId;
  assert.equal(getEffectiveSellerRef(gData, ticket, inv)?.sellerUserId, sellerId);

  const ticketChannelMock = {
    id: ticket.channelId,
    isTextBased: () => true,
    messages: {
      fetch: async (id: string) =>
        id === inv.invoiceMessageId
          ? {
              id,
              edit: async (payload: Record<string, unknown>) => {
                editedInvoiceMsg = payload;
              },
            }
          : null,
    },
  };

  // Unrelated member CANNOT ACC
  let deniedAccReply: Record<string, unknown> | undefined;
  await handleButton(
    client as never,
    {
      customId: `vienna_qris_acc:${inv.id}`,
      guild,
      channelId: ticket.channelId,
      channel: ticketChannelMock,
      user: { id: 'stranger-1', tag: 'Stranger#0001' },
      member: { id: 'stranger-1', guild, permissions: '0', roles: [] },
      reply: async (p: Record<string, unknown>) => {
        deniedAccReply = p;
      },
    } as never,
    ctx
  );
  assert.match(String(deniedAccReply?.content), /Hanya Penanggung Jawab produk atau Admin/);
  assert.equal(inv.status, 'unpaid');

  // Assigned Penanggung Jawab CAN ACC directly from the ticket
  let pjAccReply: Record<string, unknown> | undefined;
  await handleButton(
    client as never,
    {
      customId: `vienna_qris_acc:${inv.id}`,
      guild,
      channelId: ticket.channelId,
      channel: ticketChannelMock,
      user: { id: sellerId, tag: 'penjual_robux#0' },
      member: { id: sellerId, guild, permissions: '0', roles: [] },
      reply: async (p: Record<string, unknown>) => {
        pjAccReply = p;
      },
    } as never,
    ctx
  );
  assert.equal(inv.status, 'paid');
  assert.match(String(pjAccReply?.content), /Penanggung Jawab/);
  assert.match(JSON.stringify(pjAccReply?.components), /vienna_ticket_close:/);
  assert.ok(editedInvoiceMsg);
  assert.match(JSON.stringify(editedInvoiceMsg.components), /PAYMENT CONFIRMED/);
  assert.match(JSON.stringify(editedInvoiceMsg.components), /vienna_ticket_close:/);

  // Double-ACC is blocked without duplicating logs
  const logCountAfterAcc = ctx.logs.length;
  let dupAccReply: Record<string, unknown> | undefined;
  await handleButton(
    client as never,
    {
      customId: `vienna_qris_acc:${inv.id}`,
      guild,
      channelId: ticket.channelId,
      channel: ticketChannelMock,
      user: { id: sellerId, tag: 'penjual_robux#0' },
      member: { id: sellerId, guild, permissions: '0', roles: [] },
      reply: async (p: Record<string, unknown>) => {
        dupAccReply = p;
      },
    } as never,
    ctx
  );
  assert.match(String(dupAccReply?.content), /sudah pernah di-ACC/);
  assert.equal(ctx.logs.length, logCountAfterAcc);

  // Assigned Penanggung Jawab CAN Close Ticket (resolved via product link)
  let pjCloseReply = '';
  await handleButton(
    client as never,
    {
      customId: `vienna_ticket_close:${ticket.code}`,
      guild,
      channelId: ticket.channelId,
      user: { id: sellerId, tag: 'penjual_robux#0' },
      member: { id: sellerId, guild, permissions: '0', roles: [] },
      reply: async (p: unknown) => {
        pjCloseReply = String(p);
      },
    } as never,
    ctx
  );
  assert.match(pjCloseReply, /Tiket ditutup/);
  assert.equal(ctx.getStore().guilds[guild.id].activeTickets.length, 0);
});

test('guildScanner reads categories, channels, NSFW flags, and sorted roles, and /server-scan persists snapshot', async () => {
  const ctx = createRuntimeContext();
  const client = makeMockClient();
  const guild = makeMockGuild('1555999888777666555');

  const chMap = new Map<string, Record<string, unknown>>([
    ['cat-1', { id: 'cat-1', name: 'Informasi', type: ChannelType.GuildCategory, rawPosition: 0 }],
    ['ch-rules', { id: 'ch-rules', name: 'rules', type: ChannelType.GuildText, parentId: 'cat-1', rawPosition: 1, nsfw: false }],
    ['ch-nsfw', { id: 'ch-nsfw', name: 'age-gated', type: ChannelType.GuildText, parentId: 'cat-1', rawPosition: 2, nsfw: true }],
    ['vc-1', { id: 'vc-1', name: 'Lounge', type: ChannelType.GuildVoice, parentId: null, rawPosition: 3 }],
  ]);
  const roleMap = new Map<string, Record<string, unknown>>([
    [guild.id, { id: guild.id, name: '@everyone', position: 0 }],
    ['role-mod', { id: 'role-mod', name: 'Moderator', position: 5, hexColor: '#22c55e', hoist: true, managed: false, mentionable: true, members: { size: 3 } }],
    ['role-owner', { id: 'role-owner', name: 'Owner', position: 10, hexColor: '#6366f1', hoist: true, managed: false, mentionable: false, members: { size: 1 } }],
  ]);
  (guild.channels as unknown as Record<string, unknown>).cache = chMap;
  (guild.channels as unknown as Record<string, unknown>).fetch = async () => chMap;
  (guild.roles as unknown as Record<string, unknown>).everyone = { id: guild.id };
  (guild.roles as unknown as Record<string, unknown>).cache = roleMap;
  (guild.roles as unknown as Record<string, unknown>).fetch = async () => roleMap;

  const snap = await scanGuildStructure(guild as never, 'guild_join');
  assert.equal(snap.trigger, 'guild_join');
  assert.equal(snap.channels.length, 4);
  assert.equal(snap.channels.find((c) => c.id === 'ch-rules')?.parentName, 'Informasi');
  assert.equal(snap.channels.find((c) => c.id === 'ch-nsfw')?.nsfw, true);
  assert.equal(snap.roles.length, 2);
  assert.equal(snap.roles[0].name, 'Owner');
  assert.equal(snap.roles[1].name, 'Moderator');

  const summary = formatStructureSummary(snap);
  assert.equal(summary.categoryCount, 1);
  assert.equal(summary.textCount, 2);
  assert.equal(summary.voiceCount, 1);
  assert.match(summary.previewText, /Informasi/);
  assert.match(summary.previewText, /@Owner/);

  let scanReply = '';
  await handleSlashCommand(
    client as never,
    {
      commandName: 'server-scan',
      guild,
      user: { id: 'admin-1', tag: 'Admin#0001' },
      member: makeAdminMember(guild.id, 'admin-1'),
      deferReply: async () => {},
      editReply: async (p: Record<string, unknown>) => {
        scanReply = String(p.content);
      },
      reply: async (p: Record<string, unknown>) => {
        scanReply = String(p.content);
      },
    } as never,
    ctx
  );
  assert.match(scanReply, /Tersimpan/);
  assert.equal(ctx.getStore().structureSnapshots?.[guild.id]?.channels.length, 4);
});

test('AutoMod blocks phishing, malware, porn links/media, image spam, and supports auto-escalation + message edits', async () => {
  clearAutoModTransientState();
  const baseAutoMod = ensureGuildData(structuredClone(DEFAULT_STORE), 'g-automod-sec').autoMod;
  baseAutoMod.antiLink = false; // isolate phishing, porn, and image spam rules

  // 1. Phishing & typosquatting
  assert.equal(
    evaluateAutoModMessage({
      guildId: 'g-am',
      authorId: 'u1',
      content: 'Free nitro here! https://dlscord-nitro.com/claim',
      mentionCount: 0,
      autoMod: baseAutoMod,
    })?.rule,
    'antiPhishing'
  );
  assert.equal(
    evaluateAutoModMessage({
      guildId: 'g-am',
      authorId: 'u1',
      content: 'Check your trade https://steamcommunlty.com/id/test',
      mentionCount: 0,
      autoMod: baseAutoMod,
    })?.rule,
    'antiPhishing'
  );
  assert.equal(
    evaluateAutoModMessage({
      guildId: 'g-am',
      authorId: 'u1',
      content: 'Get free nitro https://bit.ly/abc123',
      mentionCount: 0,
      autoMod: baseAutoMod,
    })?.rule,
    'antiPhishing'
  );
  assert.equal(
    evaluateAutoModMessage({
      guildId: 'g-am',
      authorId: 'u1',
      content: 'Here is the file',
      mentionCount: 0,
      attachments: [{ name: 'nitro_generator.exe', contentType: 'application/octet-stream' }],
      autoMod: baseAutoMod,
    })?.rule,
    'antiPhishing'
  );

  // 2. Porn / NSFW links & media (blocked in regular channels, allowed in age-gated NSFW channel)
  assert.equal(
    evaluateAutoModMessage({
      guildId: 'g-am',
      authorId: 'u2',
      content: 'cek https://www.pornhub.com/view_video.php',
      mentionCount: 0,
      isNsfwChannel: false,
      autoMod: baseAutoMod,
    })?.rule,
    'antiPorn'
  );
  assert.equal(
    evaluateAutoModMessage({
      guildId: 'g-am',
      authorId: 'u2',
      content: 'visit example.xxx',
      mentionCount: 0,
      isNsfwChannel: false,
      autoMod: baseAutoMod,
    })?.rule,
    'antiPorn'
  );
  assert.equal(
    evaluateAutoModMessage({
      guildId: 'g-am',
      authorId: 'u2',
      content: 'nonton',
      mentionCount: 0,
      attachments: [{ name: 'SPOILER_bokep_viral.mp4', contentType: 'video/mp4', spoiler: true }],
      isNsfwChannel: false,
      autoMod: baseAutoMod,
    })?.rule,
    'antiPorn'
  );
  assert.equal(
    evaluateAutoModMessage({
      guildId: 'g-am',
      authorId: 'u2',
      content: 'cek https://www.pornhub.com/view_video.php',
      mentionCount: 0,
      isNsfwChannel: true,
      autoMod: baseAutoMod,
    }),
    null
  );

  // 3. Domain allowlist uses strict hostname boundary (notyoutube.com must NOT bypass youtube.com)
  const listAutoMod = {
    ...baseAutoMod,
    antiLink: true,
    allowedDomains: normalizeDomainList('youtube.com\nhttps://www.tenor.com/'),
    blockedDomains: normalizeDomainList('scam-custom.xyz'),
  };
  assert.equal(
    evaluateAutoModMessage({
      guildId: 'g-am',
      authorId: 'u3',
      content: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      mentionCount: 0,
      autoMod: listAutoMod,
    }),
    null
  );
  assert.equal(
    evaluateAutoModMessage({
      guildId: 'g-am',
      authorId: 'u3',
      content: 'https://notyoutube.com/bad',
      mentionCount: 0,
      autoMod: listAutoMod,
    })?.rule,
    'antiLink'
  );
  assert.equal(
    evaluateAutoModMessage({
      guildId: 'g-am',
      authorId: 'u3',
      content: 'https://scam-custom.xyz/login',
      mentionCount: 0,
      autoMod: listAutoMod,
    })?.rule,
    'antiPhishing'
  );

  // 4. Image spam: 4 attachments at once OR >3 image messages in 10s
  assert.equal(
    evaluateAutoModMessage({
      guildId: 'g-img',
      authorId: 'u4',
      content: '',
      mentionCount: 0,
      attachments: [
        { name: 'a.png', contentType: 'image/png' },
        { name: 'b.png', contentType: 'image/png' },
        { name: 'c.png', contentType: 'image/png' },
        { name: 'd.png', contentType: 'image/png' },
      ],
      autoMod: baseAutoMod,
    })?.rule,
    'antiImageSpam'
  );

  const now = Date.now();
  for (let i = 0; i < 3; i++) {
    assert.equal(
      evaluateAutoModMessage({
        guildId: 'g-img-rate',
        authorId: 'u5',
        content: '',
        mentionCount: 0,
        attachments: [{ name: `pic-${i}.jpg`, contentType: 'image/jpeg' }],
        autoMod: baseAutoMod,
        now: now + i * 1000,
      }),
      null
    );
  }
  assert.equal(
    evaluateAutoModMessage({
      guildId: 'g-img-rate',
      authorId: 'u5',
      content: '',
      mentionCount: 0,
      attachments: [{ name: 'pic-4.jpg', contentType: 'image/jpeg' }],
      autoMod: baseAutoMod,
      now: now + 3500,
    })?.rule,
    'antiImageSpam'
  );

  // 5. Auto-escalation ladder
  clearAutoModTransientState();
  assert.equal(
    resolveEscalatedPunishment({ guildId: 'g-esc', userId: 'u6', basePunishment: 'warn', autoEscalate: true }).punishment,
    'warn'
  );
  assert.equal(
    resolveEscalatedPunishment({ guildId: 'g-esc', userId: 'u6', basePunishment: 'warn', autoEscalate: true }).punishment,
    'timeout'
  );
  assert.equal(
    resolveEscalatedPunishment({ guildId: 'g-esc', userId: 'u6', basePunishment: 'warn', autoEscalate: true }).punishment,
    'kick'
  );
  const banStep = resolveEscalatedPunishment({ guildId: 'g-esc', userId: 'u6', basePunishment: 'warn', autoEscalate: true });
  assert.equal(banStep.punishment, 'ban');
  assert.equal(banStep.deleteMessageSeconds, 86_400);

  // 6. MessageUpdate bypass attempt triggers automatic ban + message delete + defanged log
  clearAutoModTransientState();
  const ctx = createRuntimeContext();
  const client = makeMockClient();
  const guild = makeMockGuild('g-edit-phish');
  const gData = ensureGuildData(ctx.getStore(), guild.id);
  let deleted = false;
  let banOpts: Record<string, unknown> | undefined;
  const badMember = {
    id: 'phisher-1',
    guild,
    moderatable: true,
    kickable: true,
    bannable: true,
    permissions: { has: () => false },
    roles: { cache: { has: () => false } },
    ban: async (opts: Record<string, unknown>) => {
      banOpts = opts;
    },
  };
  await handleMessageUpdate(
    client as never,
    {
      guild,
      channelId: 'ch-gen',
      channel: {
        id: 'ch-gen',
        nsfw: false,
        send: async () => null,
      },
      author: { id: 'phisher-1', tag: 'Phisher#0001', bot: false },
      member: badMember,
      content: 'Edited link: https://dlscord-nitro.com/free',
      attachments: new Map(),
      embeds: [],
      mentions: { users: { size: 0 }, roles: { size: 0 } },
      delete: async () => {
        deleted = true;
      },
    } as never,
    ctx
  );
  assert.equal(deleted, true);
  assert.equal(banOpts?.deleteMessageSeconds, 86_400);
  assert.equal(gData.modCases[0].action, 'automod');
  assert.match(gData.modCases[0].reason, /dlscord-nitro\[\.\]com/);
});

test('24/7 music mode registers /247, renders 24/7 controls, and never follows inviter out on voice leave', () => {
  const names = buildViennaSlashCommands().map((c) => c.name);
  assert.ok(names.includes('247'), 'Missing /247 slash command');

  assert.deepEqual(parseMusicPrefixCommand('!247 on', '!'), {
    prefixUsed: '!',
    trigger: '247',
    arg: 'on',
  });
  assert.equal(parseMusicPrefixCommand('m!24/7', '!'), null);
  assert.deepEqual(parseMusicPrefixCommand('g!24/7', '!'), {
    prefixUsed: 'g!',
    trigger: '24/7',
    arg: '',
  });
  assert.deepEqual(parseMusicPrefixCommand('!stay off', '!'), {
    prefixUsed: '!',
    trigger: 'stay',
    arg: 'off',
  });

  const snap = getMusicSnapshot('non-existent-247-guild');
  assert.equal(snap.mode247, false);
  assert.equal(controlMusic('non-existent-247-guild', 'mode247', 'on').ok, false);

  const activeSnap = {
    ...snap,
    connected: true,
    voiceChannelId: 'vc-1',
    voiceChannelName: 'Lounge 24/7',
    mode247: true,
    nowPlaying: {
      id: 'trk-1',
      title: 'Chill Song',
      artist: 'Artist',
      url: 'https://youtube.com/watch?v=abc',
      source: 'youtube' as const,
      durationSec: 210,
      durationFormatted: '3:30',
      thumbnailUrl: null,
      requestedBy: '<@u-1>',
    },
  };
  const embedJson = buildNowPlayingEmbed(activeSnap).toJSON();
  assert.ok(
    embedJson.fields?.some((f) => f.name === 'Mode 24/7' && f.value === 'ON'),
    'Embed should show Mode 24/7 ON field'
  );
  const rows = buildMusicControlRows(activeSnap);
  assert.match(JSON.stringify(rows[1].toJSON()), /music:247/);
  assert.match(JSON.stringify(rows[1].toJSON()), /24\/7: ON/);

  const vsResult = handleVoiceStateUpdate(
    'bot-1',
    { id: 'inviter-1', channelId: 'vc-1', guild: { id: 'non-existent-247-guild' } },
    { id: 'inviter-1', channelId: null, guild: { id: 'non-existent-247-guild' } }
  );
  assert.equal(vsResult, 'no_session');
  assert.ok(Array.isArray(getAllMusicSnapshots()));
});

test('autoplay filter rejects unplayable, unavailable, short preview, duplicate, and cached-failed tracks', () => {
  const validTrack = {
    title: 'Nadin Amizah - Bertaut',
    url: 'https://soundcloud.com/nadin-amizah/bertaut',
    durationSec: 245,
  };
  assert.equal(isAutoplayCandidatePlayable(validTrack, new Set(), new Set()), true);

  // Reject unsafe URLs / non-HTTPS
  assert.equal(
    isAutoplayCandidatePlayable(
      { ...validTrack, url: 'http://localhost:3000/stream.mp3' },
      new Set(),
      new Set()
    ),
    false
  );
  assert.equal(
    isAutoplayCandidatePlayable(
      { ...validTrack, url: 'javascript:alert(1)' },
      new Set(),
      new Set()
    ),
    false
  );

  // Reject deleted, private, unavailable titles
  for (const badTitle of [
    '[Deleted Video]',
    'Private video',
    'Video Unavailable in your country',
    'Track Removed by Copyright',
  ]) {
    assert.equal(
      isAutoplayCandidatePlayable({ ...validTrack, title: badTitle }, new Set(), new Set()),
      false,
      `Expected title to be rejected: ${badTitle}`
    );
  }

  // Reject short previews / snippets / out-of-range durations
  assert.equal(
    isAutoplayCandidatePlayable({ ...validTrack, title: 'Lagu Baru (1 menit preview)' }, new Set(), new Set()),
    false
  );
  assert.equal(
    isAutoplayCandidatePlayable({ ...validTrack, durationSec: 30 }, new Set(), new Set()),
    false
  );
  assert.equal(
    isAutoplayCandidatePlayable({ ...validTrack, durationSec: 16 * 60 }, new Set(), new Set()),
    false
  );

  // Reject history duplicates by title key
  const historyKeys = new Set(['title::nadin amizah - bertaut']);
  assert.equal(isAutoplayCandidatePlayable(validTrack, historyKeys, new Set()), false);

  // Reject tracks previously marked unplayable via live cache
  const brokenTrack = {
    title: 'Broken Audio Stream Test',
    url: 'https://soundcloud.com/test/broken-audio-stream',
    durationSec: 195,
  };
  assert.equal(isAutoplayCandidatePlayable(brokenTrack, new Set()), true);
  markTrackUnplayable(brokenTrack);
  assert.equal(isAutoplayCandidatePlayable(brokenTrack, new Set()), false);
});

test('compact Started playing embed matches minimal voice-chat style and handles edge cases', () => {
  assert.equal(
    formatStartedPlayingLabel({ title: 'Tak Mampu Mendua', artist: 'Kahitna' }),
    'Tak Mampu Mendua by Kahitna'
  );
  assert.equal(
    formatStartedPlayingLabel({ title: 'Kahitna - Tak Mampu Mendua', artist: 'Kahitna' }),
    'Kahitna - Tak Mampu Mendua'
  );
  assert.equal(
    formatStartedPlayingLabel({ title: 'Lagu Santai [Official Audio]', artist: 'SoundCloud' }),
    'Lagu Santai Official Audio'
  );

  const spotifyEmbed = buildStartedPlayingEmbed({
    title: 'Tak Mampu Mendua',
    artist: 'Kahitna',
    url: 'https://open.spotify.com/track/12345',
    source: 'spotify',
  }).toJSON();
  assert.equal(spotifyEmbed.color, 0x2b2d31);
  assert.equal(
    spotifyEmbed.description,
    '🟢 Started playing **[Tak Mampu Mendua by Kahitna](https://open.spotify.com/track/12345)**'
  );

  const scEmbed = buildStartedPlayingEmbed({
    title: 'Negoro Angin',
    artist: 'Niken Salindry',
    url: 'https://soundcloud.com/test/negoro-angin',
    source: 'soundcloud',
  }).toJSON();
  assert.equal(
    scEmbed.description,
    '🟠 Started playing **[Negoro Angin by Niken Salindry](https://soundcloud.com/test/negoro-angin)**'
  );

  const unsafeEmbed = buildStartedPlayingEmbed({
    title: 'Local Test',
    artist: 'Tester',
    url: 'javascript:alert(1)',
    source: 'other',
  }).toJSON();
  assert.equal(unsafeEmbed.description, '🎵 Started playing **Local Test by Tester**');
});

test('music source logo PNGs render at 128x128 and Started playing embed uses custom application emojis', async (t) => {
  t.after(() => clearMusicSourceEmojiMap());

  for (const key of ['spotify', 'youtube', 'soundcloud', 'audius', 'direct'] as const) {
    const png = renderMusicSourceLogoBuffer(key);
    const img = await loadImage(png);
    assert.equal(img.width, 128, `${key} width should be 128`);
    assert.equal(img.height, 128, `${key} height should be 128`);
  }

  assert.equal(resolveMusicLogoKey('other', 'https://audius.co/artist/song'), 'audius');
  assert.equal(resolveMusicLogoKey('youtube', 'https://youtube.com/watch?v=abc'), 'youtube');
  assert.equal(resolveMusicLogoKey('soundcloud', 'https://soundcloud.com/a/b'), 'soundcloud');
  assert.equal(resolveMusicLogoKey('spotify', 'https://open.spotify.com/track/1'), 'spotify');

  setMusicSourceEmojiMap({
    spotify: '<:linux_src_spotify:1001>',
    youtube: '<:linux_src_youtube:1002>',
    soundcloud: '<:linux_src_soundcloud:1003>',
    audius: '<:linux_src_audius:1004>',
    direct: '<:linux_src_direct:1005>',
  });

  const yt = buildStartedPlayingEmbed({
    title: 'Terbelah Jadi Dua',
    artist: 'Gloria Jessica',
    url: 'https://www.youtube.com/watch?v=xyz',
    source: 'youtube',
  }).toJSON();
  assert.equal(
    yt.description,
    '<:linux_src_youtube:1002> Started playing **[Terbelah Jadi Dua by Gloria Jessica](https://www.youtube.com/watch?v=xyz)**'
  );

  const sc = buildStartedPlayingEmbed({
    title: 'Samo Samo Rindu',
    artist: 'Opik Feat Shany',
    url: 'https://soundcloud.com/opik/samo-samo-rindu',
    source: 'soundcloud',
  }).toJSON();
  assert.equal(
    sc.description,
    '<:linux_src_soundcloud:1003> Started playing **[Samo Samo Rindu by Opik Feat Shany](https://soundcloud.com/opik/samo-samo-rindu)**'
  );

  const audius = buildStartedPlayingEmbed({
    title: 'Chill Wave',
    artist: 'Creator',
    url: 'https://audius.co/creator/chill-wave',
    source: 'other',
  }).toJSON();
  assert.equal(
    audius.description,
    '<:linux_src_audius:1004> Started playing **[Chill Wave by Creator](https://audius.co/creator/chill-wave)**'
  );
});

test('music prefix commands deduplicate rapid repeats and Started playing targets only one channel', async () => {
  // 1. Voice channel is preferred and returns ONLY 1 channel even if textChannel is different
  const voiceCh = { id: 'vc-1', send: async () => undefined };
  const textCh = { id: 'tc-1', send: async () => undefined };
  const singleTarget = resolveStartedPlayingChannels({
    guild: { channels: { cache: new Map([['vc-1', voiceCh]]) } },
    voiceChannelId: 'vc-1',
    textChannel: textCh,
  } as never);
  assert.equal(singleTarget.length, 1);
  assert.equal(singleTarget[0].id, 'vc-1');

  // 2. Falls back to textChannel only when voice channel is unavailable / not sendable
  const fallbackTarget = resolveStartedPlayingChannels({
    guild: {
      members: { me: {} },
      channels: {
        cache: new Map([
          [
            'vc-1',
            {
              id: 'vc-1',
              send: async () => undefined,
              permissionsFor: () => ({ has: () => false }),
            },
          ],
        ]),
      },
    },
    voiceChannelId: 'vc-1',
    textChannel: textCh,
  } as never);
  assert.equal(fallbackTarget.length, 1);
  assert.equal(fallbackTarget[0].id, 'tc-1');

  // 3. Rapid duplicate g!skip (even with different message IDs) only replies once
  const ctx = createRuntimeContext();
  const client = makeMockClient();
  const guild = makeMockGuild('guild-dedup-music');
  const replies: string[] = [];
  const makeMsg = (id: string) => ({
    id,
    content: 'g!skip',
    author: { id: 'user-dedup-1', tag: 'Tester#0001', bot: false },
    guild,
    channelId: 'vc-dedup',
    channel: { id: 'vc-dedup', nsfw: false, send: async () => null },
    member: { id: 'user-dedup-1', guild, permissions: { has: () => false }, roles: { cache: { has: () => false } }, voice: { channel: null } },
    attachments: new Map(),
    embeds: [],
    mentions: { users: { size: 0 }, roles: { size: 0 } },
    reply: async (payload: string | { content?: string }) => {
      replies.push(typeof payload === 'string' ? payload : String(payload.content ?? ''));
    },
  });

  await handleMessageCreate(client as never, makeMsg('m-dedup-1') as never, ctx);
  await handleMessageCreate(client as never, makeMsg('m-dedup-2') as never, ctx);
  assert.equal(replies.length, 1);
});

test('autoplay interleaves Spotify, YouTube, SoundCloud, Audius, rejects junk titles, and stays silent when another instance is in voice', async () => {
  // 1. Junk punctuation-only title rejected
  assert.equal(
    isAutoplayCandidatePlayable(
      { title: '(x,,,,+', url: 'https://soundcloud.com/test/junk', durationSec: 180 },
      new Set(),
      new Set()
    ),
    false
  );

  // 2. Round-robin interleave avoids repeating previous source (soundcloud)
  const makeTrack = (source: 'spotify' | 'youtube' | 'soundcloud' | 'other', id: string) => ({
    id,
    title: `Song ${source} ${id}`,
    artist: 'Artist',
    url: `https://example.com/${source}/${id}`,
    source,
    durationSec: 200,
    durationFormatted: '3:20',
    thumbnailUrl: null,
    requestedBy: 'Autoplay',
  });
  const mixed = interleaveTracksBySource(
    [
      [makeTrack('soundcloud', 'sc1'), makeTrack('soundcloud', 'sc2')],
      [makeTrack('spotify', 'sp1'), makeTrack('spotify', 'sp2')],
      [makeTrack('youtube', 'yt1'), makeTrack('youtube', 'yt2')],
      [makeTrack('other', 'au1')],
    ],
    'soundcloud',
    6
  );
  assert.equal(mixed.length, 6);
  assert.notEqual(mixed[0].source, 'soundcloud');
  const uniqueSources = new Set(mixed.map((t) => t.source));
  assert.equal(uniqueSources.size, 4);

  // 3. Idle instance stays silent on g!skip when gateway shows bot is already in voice (on another instance)
  const ctx = createRuntimeContext();
  const client = makeMockClient();
  const guild = makeMockGuild('guild-other-instance-voice');
  (guild.members as unknown as { me: { voice: { channelId: string } } }).me = {
    voice: { channelId: 'vc-remote-1' },
  };
  const replies: string[] = [];
  await handleMessageCreate(
    client as never,
    {
      id: 'm-remote-skip-1',
      content: 'G!skip',
      author: { id: 'user-remote', tag: 'Tester#0001', bot: false },
      guild,
      channelId: 'vc-remote-1',
      channel: { id: 'vc-remote-1', nsfw: false, send: async () => null },
      member: {
        id: 'user-remote',
        guild,
        permissions: { has: () => false },
        roles: { cache: { has: () => false } },
        voice: { channel: null },
      },
      attachments: new Map(),
      embeds: [],
      mentions: { users: { size: 0 }, roles: { size: 0 } },
      reply: async (payload: string | { content?: string }) => {
        replies.push(typeof payload === 'string' ? payload : String(payload.content ?? ''));
      },
    } as never,
    ctx
  );
  assert.equal(replies.length, 0);
});

test('role:toggle button adds missing role, removes existing role, and rejects invalid or managed roles', async () => {
  const ctx = createRuntimeContext();
  const client = makeMockClient();
  const roleId = '123456789012345678';
  const managedRoleId = '123456789012345679';
  const removeRoleId = '1530908020848984195';
  const guildId = '111222333444555666';

  const memberRoleSet = new Set<string>();
  const addedRoles: string[] = [];
  const removedRoles: string[] = [];

  const rolesMap = new Map([
    [roleId, { id: roleId, name: 'VIP', managed: false, position: 2 }],
    [managedRoleId, { id: managedRoleId, name: 'BotRole', managed: true, position: 1 }],
    [removeRoleId, { id: removeRoleId, name: 'Imigran Gelap', managed: false, position: 1 }],
  ]);

  const member = {
    id: 'member-role-1',
    roles: {
      cache: { has: (id: string) => memberRoleSet.has(id) },
      add: async (id: string) => {
        addedRoles.push(id);
        memberRoleSet.add(id);
      },
      remove: async (id: string) => {
        removedRoles.push(id);
        memberRoleSet.delete(id);
      },
    },
  };

  const guild = {
    id: guildId,
    name: 'Test Server',
    roles: {
      cache: { get: (id: string) => rolesMap.get(id) },
      fetch: async (id: string) => rolesMap.get(id) ?? null,
    },
    members: {
      fetch: async () => member,
      me: {
        permissions: { has: () => true },
        roles: { highest: { position: 10 } },
      },
    },
  };

  const makeButtonInt = (customId: string) => {
    const messages: string[] = [];
    let deferred = false;
    return {
      customId,
      guild,
      guildId,
      user: { id: member.id, tag: 'Member#0001' },
      member,
      deferred: false,
      replied: false,
      deferReply: async function () {
        deferred = true;
        this.deferred = true;
      },
      editReply: async function (payload: { content?: string }) {
        messages.push(String(payload.content ?? ''));
      },
      reply: async function (payload: { content?: string }) {
        this.replied = true;
        messages.push(String(payload.content ?? ''));
      },
      _getMessages: () => messages,
      _wasDeferred: () => deferred,
    };
  };

  // 1. Add role when absent
  const addInt = makeButtonInt(`role:toggle:${roleId}`);
  await handleButton(client as never, addInt as never, ctx);
  assert.deepEqual(addedRoles, [roleId]);
  assert.match(addInt._getMessages().join(' '), /berhasil diberikan/i);

  // 2. Remove role when present
  const remInt = makeButtonInt(`role:toggle:${roleId}`);
  await handleButton(client as never, remInt as never, ctx);
  assert.deepEqual(removedRoles, [roleId]);
  assert.match(remInt._getMessages().join(' '), /berhasil dilepas/i);

  // 3. Reject managed role
  const managedInt = makeButtonInt(`role:toggle:${managedRoleId}`);
  await handleButton(client as never, managedInt as never, ctx);
  assert.equal(addedRoles.length, 1);
  assert.match(managedInt._getMessages().join(' '), /tidak dapat diberikan/i);

  // 4. Reject invalid role ID
  const invalidInt = makeButtonInt('role:toggle:not-a-snowflake');
  await handleButton(client as never, invalidInt as never, ctx);
  assert.match(invalidInt._getMessages().join(' '), /tidak valid/i);

  // 5. Auto-remove mapped role when granting role
  const gData = ensureGuildData(ctx.getStore(), guildId);
  gData.rolePanelRemoveMap = { [roleId]: removeRoleId };
  memberRoleSet.clear();
  memberRoleSet.add(removeRoleId);
  const autoRemInt = makeButtonInt(`role:toggle:${roleId}`);
  await handleButton(client as never, autoRemInt as never, ctx);
  assert.equal(memberRoleSet.has(roleId), true);
  assert.equal(memberRoleSet.has(removeRoleId), false);
  assert.match(autoRemInt._getMessages().join(' '), /otomatis dicabut/i);
});

test('guild qrisImageUrl overrides QRIS_IMAGE_URL env and 40060 claim conflict prevents duplicate ticket, QRIS, ACC, and close actions', async () => {
  const prevEnvQris = process.env.QRIS_IMAGE_URL;
  process.env.QRIS_IMAGE_URL = 'https://cdn.example.com/old-env-qris.png';
  const prioCtx = createRuntimeContext();
  try {
    const gData = ensureGuildData(prioCtx.getStore(), 'g-qris-prio');
    gData.qrisImageUrl = '/api/bot/assets/qrisimageurl-newtest.jpg';
    const cfg = resolveInvoiceQrisConfig({
      guildId: 'g-qris-prio',
      gData,
      invoice: {
        id: 'inv-prio',
        ticketCode: 'PRIO1',
        channelId: 'ch-prio',
        invoiceMessageId: 'm-1',
        reviewMessageId: null,
        buyerId: 'buyer-1',
        submittedById: null,
        product: 'Order Biasa',
        amount: 25000,
        proofUrl: null,
        status: 'unpaid',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      },
    });
    assert.equal(cfg.url, '/api/bot/assets/qrisimageurl-newtest.jpg');
  } finally {
    if (prevEnvQris === undefined) {
      delete process.env.QRIS_IMAGE_URL;
    } else {
      process.env.QRIS_IMAGE_URL = prevEnvQris;
    }
  }

  // Simulate a second bot instance receiving 40060 Interaction already acknowledged
  const ctx = createRuntimeContext();
  const gData = ensureGuildData(ctx.getStore(), 'g-claim-40060');
  gData.adminRoleId = 'role-admin';
  gData.ticket.purchaseLogChannelId = 'ch-log';
  let createdChannels = 0;
  let sentMessages = 0;
  let logMessages = 0;
  let deletedChannel = false;

  const guild = {
    id: 'g-claim-40060',
    name: 'Test Server',
    roles: { everyone: { id: 'everyone' } },
    channels: {
      cache: {
        get: (id: string) =>
          id === 'ch-log'
            ? {
                id: 'ch-log',
                isTextBased: () => true,
                send: async () => {
                  logMessages += 1;
                  return { id: 'log-1' };
                },
              }
            : undefined,
      },
      create: async () => {
        createdChannels += 1;
        return {
          id: `ch-created-${createdChannels}`,
          url: `https://discord.com/channels/g/${createdChannels}`,
          send: async () => {
            sentMessages += 1;
            return { id: 'msg-1' };
          },
        };
      },
    },
  };

  const client = { user: { id: 'bot-1' } };
  const adminMember = {
    id: 'admin-1',
    roles: { cache: new Map([['role-admin', { id: 'role-admin' }]]) },
    permissions: { has: () => true },
  };
  const inv = {
    id: 'inv-40060',
    ticketCode: 'CLM01',
    channelId: 'ch-ticket',
    invoiceMessageId: 'msg-inv',
    reviewMessageId: null,
    buyerId: 'buyer-1',
    submittedById: null,
    product: 'Paket Test',
    amount: 10000,
    proofUrl: null,
    status: 'unpaid' as const,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  gData.invoices.push(inv);
  gData.activeTickets.push({
    code: 'CLM01',
    channelId: 'ch-ticket',
    userId: 'buyer-1',
    username: 'buyer',
    type: 'purchase',
    createdAt: Date.now(),
  });

  const makeConflictBtn = (customId: string) => ({
    customId,
    guild,
    guildId: guild.id,
    channelId: 'ch-ticket',
    channel: {
      id: 'ch-ticket',
      isTextBased: () => true,
      send: async () => {
        sentMessages += 1;
        return { id: 'qris-msg' };
      },
      delete: async () => {
        deletedChannel = true;
      },
    },
    user: { id: 'admin-1', username: 'admin', tag: 'admin#0001' },
    member: adminMember,
    deferred: false,
    replied: false,
    deferReply: async () => {
      const err = Object.assign(new Error('Interaction has already been acknowledged.'), { code: 40060 });
      throw err;
    },
    editReply: async () => {
      sentMessages += 1;
    },
    reply: async () => {
      sentMessages += 1;
    },
  });

  await handleButton(client as never, makeConflictBtn('vienna_ticket_buy') as never, ctx);
  await handleButton(client as never, makeConflictBtn('vienna_ticket_qris:inv-40060') as never, ctx);
  await handleButton(client as never, makeConflictBtn('vienna_qris_acc:inv-40060') as never, ctx);
  await handleButton(client as never, makeConflictBtn('vienna_ticket_close:CLM01') as never, ctx);

  assert.equal(createdChannels, 0, '40060 conflict must not create duplicate ticket channel');
  assert.equal(sentMessages, 0, '40060 conflict must not send duplicate QRIS or reply');
  assert.equal(logMessages, 0, '40060 conflict must not send duplicate purchase log');
  assert.equal(inv.status, 'unpaid', '40060 conflict must not mutate invoice status');
  assert.equal(gData.activeTickets.length, 1, '40060 conflict must not remove active ticket');
  assert.equal(deletedChannel, false, '40060 conflict must not delete channel');
});

test('syncActiveTicketsWithDiscord detects live tickets and cleanupDuplicateOrphanTicketChannel deletes stray outside-category duplicate in both race orders', async () => {
  const ctx = createRuntimeContext();
  const gData = ensureGuildData(ctx.getStore(), 'g-sync-dup');
  gData.ticket.questionCategoryId = 'cat-ticket-log';

  const now = Date.now();
  const deleted: string[] = [];
  const makeCh = (id: string, name: string, type: number, parentId: string | null, createdTimestamp: number) => ({
    id,
    name,
    type,
    parentId,
    createdTimestamp,
    delete: async () => {
      deleted.push(id);
    },
  });

  const catCh = makeCh('cat-ticket-log', 'CHANEL TIKET LOG', ChannelType.GuildCategory, null, now - 60_000);
  const validTicket = makeCh('ch-valid', 'question-linuxsamp-8gjyd', ChannelType.GuildText, 'cat-ticket-log', now);
  const orphanTicket = makeCh('ch-orphan', 'question-linuxsamp-8tnc4', ChannelType.GuildText, null, now + 500);
  const cache = new Map([
    [catCh.id, catCh],
    [validTicket.id, validTicket],
    [orphanTicket.id, orphanTicket],
  ]);
  const guild = { id: 'g-sync-dup', channels: { cache } };

  // 1. Live sync discovers both tickets and flags the one outside category
  gData.activeTickets = [
    {
      code: 'stale1',
      channelId: 'ch-deleted',
      userId: 'u1',
      username: 'old',
      type: 'question',
      createdAt: now - 10_000,
    },
  ];
  const changed = syncActiveTicketsWithDiscord(guild as never, gData);
  assert.equal(changed, true);
  assert.equal(gData.activeTickets.length, 2);
  const syncedValid = gData.activeTickets.find((t) => t.channelId === 'ch-valid');
  const syncedOrphan = gData.activeTickets.find((t) => t.channelId === 'ch-orphan');
  assert.equal(syncedValid?.inExpectedCategory, true);
  assert.equal(syncedOrphan?.inExpectedCategory, false);

  // 2. Cleanup when triggered by valid inside-category channel deletes orphan duplicate
  const removed1 = await cleanupDuplicateOrphanTicketChannel(guild as never, gData, validTicket, ctx);
  assert.deepEqual(removed1, ['ch-orphan']);
  assert.deepEqual(deleted, ['ch-orphan']);

  // 3. Cleanup when triggered by orphan outside-category channel also deletes orphan duplicate
  deleted.length = 0;
  const removed2 = await cleanupDuplicateOrphanTicketChannel(guild as never, gData, orphanTicket, ctx);
  assert.deepEqual(removed2, ['ch-orphan']);
  assert.deepEqual(deleted, ['ch-orphan']);
});

test('cleanupDuplicateQrisMessages keeps only the smallest snowflake QRIS card and ignores unrelated messages', async () => {
  const now = Date.now();
  const deleted: string[] = [];
  let keptId = '';
  const qrisCard = (customId: string) => ({
    components: [{ content: '## ୨୧ QRIS PAYMENT' }, { custom_id: customId }],
  });
  const msgs = new Map([
    [
      '1586000000000000100',
      {
        id: '1586000000000000100',
        author: { id: 'bot-1' },
        createdTimestamp: now,
        components: qrisCard('vienna_qris_acc:cdb5776b').components,
        delete: async () => {
          deleted.push('1586000000000000100');
        },
      },
    ],
    [
      '1586000000000000200',
      {
        id: '1586000000000000200',
        author: { id: 'bot-1' },
        createdTimestamp: now + 300,
        components: qrisCard('vienna_qris_acc:d1618867').components,
        delete: async () => {
          deleted.push('1586000000000000200');
        },
      },
    ],
    [
      '1586000000000000250',
      {
        id: '1586000000000000250',
        author: { id: 'other-bot' },
        createdTimestamp: now + 400,
        components: qrisCard('vienna_qris_acc:other').components,
        delete: async () => {
          deleted.push('1586000000000000250');
        },
      },
    ],
  ]);

  const removed = await cleanupDuplicateQrisMessages({
    channel: {
      id: 'ch-qris',
      send: async () => ({ id: '0' }),
      messages: { fetch: async () => msgs },
    },
    botUserId: 'bot-1',
    referenceTimestamp: now,
    onKeptId: (id) => {
      keptId = id;
    },
  });

  assert.deepEqual(removed, ['1586000000000000200']);
  assert.deepEqual(deleted, ['1586000000000000200']);
  assert.equal(keptId, '1586000000000000100');
});

test('Submit Payment Proof allows buyer/@Member with stale invoice ID fallback, attaches prior proof image, and direct uploads post ACC review card', async () => {
  const ctx = createRuntimeContext();
  const gData = ensureGuildData(ctx.getStore(), 'g-proof-fix');
  gData.verify.verifyRoleId = '1530904606589063224';
  gData.ticket.memberRoleId = '1555831898562101268'; // Stale old-server role ID

  const buyerId = 'buyer-ziaoupow';
  const chId = 'ch-purchase-proof';
  const inv = {
    id: 'e588cb60',
    ticketCode: '3wo7v',
    channelId: chId,
    invoiceMessageId: 'm-qris-1',
    reviewMessageId: null,
    buyerId,
    submittedById: null,
    product: 'Robux 500 [RBXI-005]',
    amount: 100000,
    proofUrl: null,
    status: 'unpaid' as const,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  gData.invoices.push(inv);
  gData.activeTickets.push({
    code: '3wo7v',
    channelId: chId,
    userId: buyerId,
    username: 'ziaoupow',
    type: 'purchase',
    sellerUserId: 'seller-1',
    sellerName: '@linuxsamp',
    createdAt: Date.now(),
  });

  const sentToChannel: Array<Record<string, unknown>> = [];
  const replies: string[] = [];
  const buyerMember = {
    id: buyerId,
    roles: { cache: new Map([['1530904606589063224', { id: '1530904606589063224' }]]) },
    permissions: { has: () => false },
  };
  const guild = { id: 'g-proof-fix', name: 'Linux Store' };
  const client = { user: { id: 'bot-1' } };

  // 1. Clicking Submit Payment Proof with an ID from another instance still finds unpaid channel invoice
  //    AND automatically attaches the already-uploaded certificate image!
  const priorImgMsg = {
    id: 'm-cert-1',
    author: { id: buyerId },
    createdTimestamp: Date.now(),
    attachments: new Map([
      ['a1', { url: 'https://cdn.example.com/sertifikat.jpg', name: 'sertifikat.jpg', contentType: 'image/jpeg' }],
    ]),
  };
  const btnInt = {
    customId: 'vienna_qris_submit:other-instance-id',
    guild,
    guildId: guild.id,
    channelId: chId,
    channel: {
      id: chId,
      name: 'purchase-ziaoupow-3wo7v',
      send: async (payload: Record<string, unknown>) => {
        sentToChannel.push(payload);
        return { id: 'm-review-1' };
      },
      messages: { fetch: async () => new Map([[priorImgMsg.id, priorImgMsg]]) },
    },
    user: { id: buyerId, username: 'ziaoupow', tag: 'ziaoupow#0001' },
    member: buyerMember,
    deferred: false,
    replied: false,
    deferReply: async function () {
      this.deferred = true;
    },
    editReply: async function (payload: { content?: string }) {
      replies.push(String(payload.content ?? ''));
    },
    reply: async function (payload: { content?: string }) {
      this.replied = true;
      replies.push(String(payload.content ?? ''));
    },
  };

  await handleButton(client as never, btnInt as never, ctx);
  assert.equal(inv.status, 'pending');
  assert.equal(inv.proofUrl, 'https://cdn.example.com/sertifikat.jpg');
  assert.equal(sentToChannel.length, 1);
  assert.match(JSON.stringify(sentToChannel[0].components), /vienna_qris_acc:e588cb60/);
  assert.match(JSON.stringify(sentToChannel[0].components), /vienna_qris_deny:e588cb60/);
  assert.match(replies.join(' '), /berhasil dikirim/i);

  // 2. Direct image upload in a fresh unpaid purchase ticket (without clicking button first)
  //    automatically posts the review card with ACC Produk + Deny Payment buttons.
  const inv2 = {
    ...inv,
    id: 'inv-direct-2',
    ticketCode: 'dir02',
    channelId: 'ch-direct-2',
    proofUrl: null,
    reviewMessageId: null,
    status: 'unpaid' as const,
  };
  gData.invoices.push(inv2);
  const directReplies: Array<Record<string, unknown>> = [];
  await handleMessageCreate(
    client as never,
    {
      id: 'msg-direct-proof-2',
      guild,
      guildId: guild.id,
      channelId: 'ch-direct-2',
      channel: { id: 'ch-direct-2', name: 'purchase-ziaoupow-dir02', send: async () => ({ id: 'x' }) },
      author: { id: buyerId, tag: 'ziaoupow#0001', bot: false },
      member: buyerMember,
      content: '',
      attachments: new Map([
        ['att2', { url: 'https://cdn.example.com/bukti2.png', name: 'bukti2.png', contentType: 'image/png' }],
      ]),
      embeds: [],
      mentions: { users: { size: 0 }, roles: { size: 0 } },
      reply: async (payload: Record<string, unknown>) => {
        directReplies.push(payload);
        return { id: 'm-review-2' };
      },
    } as never,
    ctx
  );
  assert.equal(inv2.status, 'pending');
  assert.equal(inv2.proofUrl, 'https://cdn.example.com/bukti2.png');
  assert.equal(directReplies.length, 1);
  assert.match(JSON.stringify(directReplies[0].components), /vienna_qris_acc:inv-direct-2/);
  assert.match(JSON.stringify(directReplies[0].components), /vienna_qris_deny:inv-direct-2/);
});

test('isRecoverableVoiceSocketError detects UDP IP discovery/socket disconnects and ignores non-network errors', () => {
  assert.equal(isRecoverableVoiceSocketError('Cannot perform IP discovery - socket closed'), true);
  assert.equal(isRecoverableVoiceSocketError('read ECONNRESET'), true);
  assert.equal(isRecoverableVoiceSocketError('WebSocket connection aborted'), true);
  assert.equal(isRecoverableVoiceSocketError('UDP timeout while sending packet'), true);
  assert.equal(isRecoverableVoiceSocketError('Invalid volume value'), false);
  assert.equal(isRecoverableVoiceSocketError(''), false);
});

test('buildAnnouncementPayloads handles text-only, image-only, top/bottom banners in unified card, and safe mentions', () => {
  // Reject empty announcement
  const emptyRes = buildAnnouncementPayloads({ title: '', message: '', imageRef: '' });
  assert.equal(emptyRes.ok, false);

  // Text only (unified Components V2 card)
  const textOnly = buildAnnouncementPayloads({
    message: 'Toko buka kembali.',
    asEmbed: true,
    embedColor: 0x4f46e5,
    mentionMode: 'none',
  });
  assert.equal(textOnly.ok, true);
  if (textOnly.ok) {
    assert.equal(textOnly.payloads.length, 1);
    assert.equal(textOnly.payloads[0].flags, MessageFlags.IsComponentsV2);
    assert.equal(textOnly.payloads[0].components?.length, 1);
    const json = JSON.stringify(textOnly.payloads[0].components?.[0].toJSON());
    assert.match(json, /Toko buka kembali/);
    assert.doesNotMatch(json, /attachment:\/\//);
    assert.deepEqual(textOnly.payloads[0].allowedMentions, { parse: [] });
  }

  // Image only (unified card)
  const imgOnly = buildAnnouncementPayloads({
    imageRef: 'attachment://announcement-banner.png',
    asEmbed: true,
    files: [{ name: 'announcement-banner.png' }],
  });
  assert.equal(imgOnly.ok, true);
  if (imgOnly.ok) {
    assert.equal(imgOnly.payloads.length, 1);
    assert.equal(imgOnly.payloads[0].flags, MessageFlags.IsComponentsV2);
    assert.match(
      JSON.stringify(imgOnly.payloads[0].components?.[0].toJSON()),
      /attachment:\/\/announcement-banner\.png/
    );
  }

  // Banner ABOVE text (unified single card: media gallery appears BEFORE text display)
  const topCard = buildAnnouncementPayloads({
    message: 'Diskon 50% hari ini!',
    imageRef: 'attachment://banner.png',
    bannerPosition: 'top',
    asEmbed: true,
    mentionMode: 'everyone',
    files: [{ name: 'banner.png' }],
  });
  assert.equal(topCard.ok, true);
  if (topCard.ok) {
    assert.equal(topCard.payloads.length, 1);
    assert.equal(topCard.payloads[0].flags, MessageFlags.IsComponentsV2);
    assert.equal(topCard.payloads[0].content, undefined);
    assert.deepEqual(topCard.payloads[0].allowedMentions, { parse: ['everyone'] });
    assert.equal(topCard.payloads[0].components?.length, 2);
    assert.match(JSON.stringify(topCard.payloads[0].components?.[0].toJSON()), /@everyone/);
    const containerJson = JSON.stringify(topCard.payloads[0].components?.[1].toJSON());
    assert.ok(
      containerJson.indexOf('attachment://banner.png') < containerJson.indexOf('Diskon 50% hari ini!'),
      'Banner must appear BEFORE text inside the unified card'
    );
  }

  // Banner ABOVE text (plain): 2 ordered messages (banner first, text second)
  const topPlain = buildAnnouncementPayloads({
    message: 'Halo semua!',
    imageRef: 'attachment://banner.png',
    bannerPosition: 'top',
    asEmbed: false,
    mentionMode: 'role',
    mentionRoleId: '1530904606589063224',
    files: [{ name: 'banner.png' }],
  });
  assert.equal(topPlain.ok, true);
  if (topPlain.ok) {
    assert.equal(topPlain.payloads.length, 2);
    assert.equal(topPlain.payloads[0].content, '<@&1530904606589063224>');
    assert.deepEqual(topPlain.payloads[0].allowedMentions, { parse: [], roles: ['1530904606589063224'] });
    assert.equal(topPlain.payloads[1].content, 'Halo semua!');
    assert.deepEqual(topPlain.payloads[1].allowedMentions, { parse: [] });
  }

  // Banner BELOW text (unified single card: text display appears BEFORE media gallery + footer)
  const bottomCard = buildAnnouncementPayloads({
    message: 'Versi baru tersedia.',
    imageRef: 'attachment://banner.png',
    bannerPosition: 'bottom',
    asEmbed: true,
    footerText: 'Linux Store',
    files: [{ name: 'banner.png' }],
  });
  assert.equal(bottomCard.ok, true);
  if (bottomCard.ok) {
    assert.equal(bottomCard.payloads.length, 1);
    assert.equal(bottomCard.payloads[0].flags, MessageFlags.IsComponentsV2);
    const containerJson = JSON.stringify(bottomCard.payloads[0].components?.[0].toJSON());
    assert.ok(
      containerJson.indexOf('Versi baru tersedia.') < containerJson.indexOf('attachment://banner.png'),
      'Text must appear BEFORE banner inside the unified card'
    );
    assert.ok(containerJson.indexOf('Linux Store') > containerJson.indexOf('attachment://banner.png'));
  }
});

test('storeSuite helpers render welcome message, transcript, sales summary, safe CSV, and vouch embed', () => {
  const welcome = renderPurchaseWelcomeMessage(
    'Halo {user} tiket #{kode} produk {produk} PJ {penjual} status {status_toko}',
    {
      userId: '123456789012345678',
      ticketCode: 'LS-001',
      productName: 'Robux 500',
      sellerLabel: 'Admin Budi',
      isOpen: false,
    }
  );
  assert.match(welcome, /<@123456789012345678>/);
  assert.match(welcome, /LS-001/);
  assert.match(welcome, /Robux 500/);
  assert.match(welcome, /Admin Budi/);
  assert.match(welcome, /TUTUP/);

  const transcript = formatTicketTranscript({
    guildName: 'Linux Store',
    channelName: 'ticket-ls-001',
    ticketCode: 'LS-001',
    ticketType: 'purchase',
    buyerId: '123456789012345678',
    closedByTag: 'admin#0',
    closedAt: 1_700_000_000_000,
    messages: [
      { createdTimestamp: 1_700_000_000_000, author: { tag: 'admin#0', bot: false }, content: 'Siap diproses' },
      { createdTimestamp: 1_699_999_990_000, author: { tag: 'buyer#0', bot: false }, content: 'Halo min mau beli' },
    ],
  });
  assert.equal(transcript.messageCount, 2);
  assert.equal(transcript.fileName, 'transkrip-ls-001.txt');
  assert.ok(
    transcript.content.indexOf('Halo min mau beli') < transcript.content.indexOf('Siap diproses'),
    'Transcript messages should be chronologically ordered'
  );

  const now = Date.now();
  const invoices = [
    {
      id: 'inv-1',
      ticketCode: 'LS-001',
      channelId: 'ch-1',
      invoiceMessageId: 'm-1',
      reviewMessageId: null,
      buyerId: 'buyer-1',
      submittedById: 'buyer-1',
      product: 'Robux 500',
      amount: 50000,
      sellerName: 'Budi',
      proofUrl: null,
      status: 'paid' as const,
      createdAt: now - 1000,
      updatedAt: now - 1000,
    },
    {
      id: 'inv-2',
      ticketCode: 'LS-002',
      channelId: 'ch-2',
      invoiceMessageId: 'm-2',
      reviewMessageId: null,
      buyerId: 'buyer-2',
      submittedById: 'buyer-2',
      product: '=SUM(A1:A2)',
      amount: 75000,
      sellerName: 'Siti',
      proofUrl: null,
      status: 'paid' as const,
      createdAt: now - 10 * 24 * 60 * 60 * 1000,
      updatedAt: now - 10 * 24 * 60 * 60 * 1000,
    },
    {
      id: 'inv-3',
      ticketCode: 'LS-003',
      channelId: 'ch-3',
      invoiceMessageId: 'm-3',
      reviewMessageId: null,
      buyerId: 'buyer-3',
      submittedById: null,
      product: 'Pending Item',
      amount: 99999,
      proofUrl: null,
      status: 'pending' as const,
      createdAt: now,
      updatedAt: now,
    },
  ];
  const summary = computeSalesSummary(invoices, now);
  assert.equal(summary.today.count, 1);
  assert.equal(summary.today.revenue, 50000);
  assert.equal(summary.last7d.revenue, 50000);
  assert.equal(summary.last30d.count, 2);
  assert.equal(summary.total.revenue, 125000);
  assert.equal(summary.bySeller.length, 2);

  const csv = buildSalesCsv(invoices);
  assert.match(csv, /"'=SUM\(A1:A2\)"/, 'Formula-starting CSV cell must be prefixed with apostrophe');
  assert.doesNotMatch(csv, /Pending Item/);

  const vouchJson = buildVouchEmbed(
    {
      id: 'v-1',
      invoiceId: 'inv-1',
      ticketCode: 'LS-001',
      buyerId: 'buyer-1',
      buyerTag: 'buyer#0',
      product: 'Robux 500',
      amount: 50000,
      rating: 5,
      review: 'Mantap cepat!',
      createdAt: now,
    },
    'Linux Store'
  ).toJSON();
  assert.match(vouchJson.title ?? '', /5\/5/);
  assert.match(vouchJson.description ?? '', /Mantap cepat!/);
});

test('46. Promo & Retensi Pembeli: validasi diskon, anti dobel-promo, poin loyalitas idempoten, VIP role, dan embed', async () => {
  const {
    applyPromoCodeToInvoice,
    awardLoyaltyForPaidInvoice,
    buildLoyaltyTopEmbed,
    buildPromoCardEmbed,
    ensurePromoConfig,
    renderFollowUpMessage,
  } = await import('../bot/promo.ts');
  const { createDefaultGuildData } = await import('../bot/store.ts');

  const gData = createDefaultGuildData('guild-promo');
  const cfg = ensurePromoConfig(gData);
  cfg.pointsPerRupiah = 10_000;
  cfg.silverThreshold = 100_000;
  cfg.goldThreshold = 300_000;
  cfg.sultanThreshold = 1_000_000;
  cfg.rewardRoleId = '999888777666555444';
  cfg.rewardMinSpent = 150_000;

  const now = Date.now();
  gData.promoCodes = [
    {
      code: 'HEMAT20',
      discountType: 'percent',
      discountValue: 20,
      minOrder: 50_000,
      maxUses: 1,
      usedCount: 0,
      expiresAt: now + 86_400_000,
      active: true,
      createdAt: now,
    },
    {
      code: 'POTONG15K',
      discountType: 'fixed',
      discountValue: 15_000,
      minOrder: 0,
      maxUses: 0,
      usedCount: 0,
      expiresAt: null,
      active: true,
      createdAt: now,
    },
    {
      code: 'EXPIRED',
      discountType: 'percent',
      discountValue: 10,
      minOrder: 0,
      maxUses: 0,
      usedCount: 0,
      expiresAt: now - 1000,
      active: true,
      createdAt: now,
    },
  ];

  type TestInvoice = import('../src/types.ts').QrisInvoice;
  const invSmall: TestInvoice = {
    id: 'inv-small',
    ticketCode: 'LS-100',
    channelId: 'ch-p1',
    invoiceMessageId: 'm-p1',
    reviewMessageId: null,
    buyerId: 'buyer-a',
    submittedById: 'buyer-a',
    product: 'Topup Kecil',
    amount: 30_000,
    proofUrl: null,
    status: 'unpaid',
    createdAt: now,
    updatedAt: now,
  };
  const rejectMin = applyPromoCodeToInvoice(gData, 'HEMAT20', invSmall, now);
  assert.equal(rejectMin.ok, false);
  const rejectExp = applyPromoCodeToInvoice(gData, 'EXPIRED', invSmall, now);
  assert.equal(rejectExp.ok, false);

  const okFixed = applyPromoCodeToInvoice(gData, 'potong15k', invSmall, now);
  assert.equal(okFixed.ok, true);
  assert.equal(invSmall.originalAmount, 30_000);
  assert.equal(invSmall.discountAmount, 15_000);
  assert.equal(invSmall.amount, 15_000);
  assert.equal(invSmall.appliedPromoCode, 'POTONG15K');

  const invBig: TestInvoice = {
    id: 'inv-big',
    ticketCode: 'LS-101',
    channelId: 'ch-p2',
    invoiceMessageId: 'm-p2',
    reviewMessageId: null,
    buyerId: 'buyer-a',
    submittedById: 'buyer-a',
    product: 'Robux Besar',
    amount: 200_000,
    proofUrl: null,
    status: 'pending',
    createdAt: now,
    updatedAt: now,
  };
  const okPct = applyPromoCodeToInvoice(gData, 'HEMAT20', invBig, now);
  assert.equal(okPct.ok, true);
  assert.equal(invBig.discountAmount, 40_000);
  assert.equal(invBig.amount, 160_000);
  // Anti dobel-promo on same invoice
  const rejectDup = applyPromoCodeToInvoice(gData, 'POTONG15K', invBig, now);
  assert.equal(rejectDup.ok, false);

  // Quota exhausted (maxUses = 1)
  const invQuota = { ...invBig, id: 'inv-quota', appliedPromoCode: undefined, originalAmount: undefined, discountAmount: undefined, amount: 100_000 };
  const rejectQuota = applyPromoCodeToInvoice(gData, 'HEMAT20', invQuota, now);
  assert.equal(rejectQuota.ok, false);

  // Loyalty idempotency + VIP role trigger
  invBig.status = 'paid';
  const award1 = awardLoyaltyForPaidInvoice(gData, invBig, 'buyerA#0', now);
  assert.equal(award1.awarded, true);
  assert.equal(award1.pointsEarned, 16);
  assert.equal(award1.tier, 'Silver');
  assert.equal(award1.shouldGrantVipRole, true);

  // Second call on same invoice must NOT double-award points
  const award2 = awardLoyaltyForPaidInvoice(gData, invBig, 'buyerA#0', now);
  assert.equal(award2.awarded, false);
  assert.equal(gData.customerProfiles?.['buyer-a']?.points, 16);
  assert.equal(gData.customerProfiles?.['buyer-a']?.paidCount, 1);

  const followUp = renderFollowUpMessage(undefined, {
    serverName: 'Linux Store',
    product: 'Robux Besar',
    ticketCode: 'LS-101',
    pointsEarned: 16,
    totalPoints: 16,
    tier: 'Silver',
    activePromoCode: 'POTONG15K',
  });
  assert.match(followUp, /POTONG15K/);
  assert.match(followUp, /\+16 poin/);

  const promoEmbed = buildPromoCardEmbed(gData.promoCodes[0], 'Linux Store').toJSON();
  assert.match(promoEmbed.title ?? '', /HEMAT20/);
  const topEmbed = buildLoyaltyTopEmbed(gData.customerProfiles, cfg, 'Linux Store').toJSON();
  assert.match(topEmbed.description ?? '', /buyer-a/);
});

test('47. Anti duplikat Bukti Pembayaran (pilih kartu promo), izin slash command per role, dan live-edit kuota voucher', async () => {
  const { cleanupDuplicateProofMessages } = await import('../bot/handlers.ts');
  const {
    buildPromoCardEmbed,
    ensurePromoConfig,
    recordPromoAnnouncement,
    syncPromoAnnouncementMessages,
  } = await import('../bot/promo.ts');
  const { buildViennaSlashCommands } = await import('../bot/commands.ts');
  const { createDefaultGuildData } = await import('../bot/store.ts');

  // 1) Duplicate Bukti Pembayaran sweep keeps the discounted Kode Promo card and deletes stale Rp 20.000 card
  const deleted: string[] = [];
  const resSweep = await cleanupDuplicateProofMessages({
    botUserId: 'bot-1',
    ticketCode: 'm4o1z',
    triggerMessageId: 'msg-buyer-1',
    referenceTimestamp: 1000,
    channel: {
      messages: {
        fetch: async () =>
          new Map([
            [
              '200',
              {
                id: '200',
                author: { id: 'bot-1' },
                createdTimestamp: 1200,
                reference: { messageId: 'msg-buyer-1' },
                embeds: [{ title: 'Bukti Pembayaran • #m4o1z', fields: [{ name: 'Nominal', value: 'Rp 20.000' }] }],
                delete: async () => {
                  deleted.push('200');
                },
              },
            ],
            [
              '201',
              {
                id: '201',
                author: { id: 'bot-1' },
                createdTimestamp: 1250,
                reference: { messageId: 'msg-buyer-1' },
                embeds: [
                  {
                    title: 'Bukti Pembayaran • #m4o1z',
                    fields: [
                      { name: 'Nominal', value: 'Rp 18.000' },
                      { name: 'Kode Promo', value: '`GRANDOPENING` (-Rp 2.000)' },
                    ],
                  },
                ],
                delete: async () => {
                  deleted.push('201');
                },
              },
            ],
          ]),
      },
    },
  });
  assert.equal(resSweep.keptId, '201');
  assert.deepEqual(deleted, ['200']);

  // 2) Live-edit promo announcement quota (tracked + fallback discovery)
  const gData = createDefaultGuildData('guild-live-promo');
  const cfg = ensurePromoConfig(gData);
  cfg.promoChannelId = 'ch-promo';
  const promo: import('../src/types.ts').PromoCode = {
    code: 'GRANDOPENING',
    discountType: 'fixed',
    discountValue: 2000,
    minOrder: 20000,
    maxUses: 10,
    usedCount: 2,
    expiresAt: Date.now() + 86_400_000,
    active: true,
    createdAt: Date.now(),
  };
  const embedWithQuota = buildPromoCardEmbed(promo, 'Linux Store').toJSON();
  const quotaField = embedWithQuota.fields?.find((f) => f.name === 'Kuota');
  assert.match(quotaField?.value ?? '', /2\/10 terpakai \(sisa \*\*8\*\*\)/);

  let editedPayload: Record<string, unknown> | null = null;
  const fakeGuild = {
    name: 'Linux Store',
    channels: {
      fetch: async () => ({
        isTextBased: () => true,
        messages: {
          fetch: async (arg: string | { limit: number }) => {
            if (typeof arg === 'string') {
              return {
                id: arg,
                author: { id: 'bot-1' },
                embeds: [{ title: '🎉 PROMO SPESIAL • Kode: GRANDOPENING' }],
                edit: async (payload: Record<string, unknown>) => {
                  editedPayload = payload;
                },
              };
            }
            return new Map([
              [
                'msg-old-promo',
                {
                  id: 'msg-old-promo',
                  author: { id: 'bot-1' },
                  embeds: [{ title: '🎉 PROMO SPESIAL • Kode: GRANDOPENING' }],
                  edit: async (payload: Record<string, unknown>) => {
                    editedPayload = payload;
                  },
                },
              ],
            ]);
          },
        },
      }),
    },
  };

  // Fallback discovery updates already-posted promo card and records its messageId
  const sync1 = await syncPromoAnnouncementMessages({ guild: fakeGuild, gData, promo, botUserId: 'bot-1' });
  assert.equal(sync1.updated, 1);
  assert.equal(sync1.discovered, true);
  assert.equal(promo.announcedMessages?.[0]?.messageId, 'msg-old-promo');
  assert.ok(editedPayload);

  // Sold-out state flips title to HABIS
  promo.usedCount = 10;
  recordPromoAnnouncement(promo, 'ch-promo', 'msg-old-promo');
  const sync2 = await syncPromoAnnouncementMessages({ guild: fakeGuild, gData, promo, botUserId: 'bot-1' });
  assert.equal(sync2.updated, 1);
  assert.equal(sync2.discovered, false);
  const soldOutJson = buildPromoCardEmbed(promo, 'Linux Store').toJSON();
  assert.match(soldOutJson.title ?? '', /HABIS/);

  // 3) Strict defaultMemberPermissions on staff/admin commands vs accessible member commands
  const cmds = buildViennaSlashCommands().map((c) => c.toJSON());
  const byName = new Map(cmds.map((c) => [c.name, c]));
  for (const restricted of ['poll', 'say', 'set', 'panel', 'reset', 'inviter', 'announcement', 'hapus', 'warn', 'kick', 'ban', 'timeout', 'rekap', '247']) {
    assert.ok(
      Boolean(byName.get(restricted)?.default_member_permissions),
      `/${restricted} harus memiliki default_member_permissions`
    );
  }
  for (const memberAllowed of ['ping', 'help', 'promo', 'poin', 'toko', 'play', 'queue']) {
    assert.equal(
      byName.get(memberAllowed)?.default_member_permissions ?? undefined,
      undefined,
      `/${memberAllowed} harus tetap bisa diakses anggota biasa`
    );
  }
});

test('48) Anti-double chat (!aturan, !halo, cara order, inviter log) & prompt rating pasca-ACC', async () => {
  // 1) Duplicate bot replies for the same trigger message ID keep smallest snowflake ID
  const deletedReplyIds: string[] = [];
  const replyMsgs = [
    {
      id: '1590000000000000200',
      author: { id: 'bot-1' },
      reference: { messageId: 'trig-aturan' },
      delete: async () => {
        deletedReplyIds.push('1590000000000000200');
      },
    },
    {
      id: '1590000000000000100',
      author: { id: 'bot-1' },
      reference: { messageId: 'trig-aturan' },
      delete: async () => {
        deletedReplyIds.push('1590000000000000100');
      },
    },
    {
      id: '1590000000000000150',
      author: { id: 'bot-1' },
      reference: { messageId: 'trig-other' },
      delete: async () => {
        deletedReplyIds.push('1590000000000000150');
      },
    },
  ];
  const replyRes = await cleanupDuplicateBotReplies({
    channel: {
      messages: { fetch: async () => ({ values: () => replyMsgs }) },
    },
    botUserId: 'bot-1',
    triggerMessageId: 'trig-aturan',
  });
  assert.equal(replyRes.keptId, '1590000000000000100');
  assert.deepEqual(replyRes.deletedIds, ['1590000000000000200']);
  assert.deepEqual(deletedReplyIds, ['1590000000000000200']);

  // 2) Duplicate inviter logs for the same joining member keep smallest snowflake ID
  const now = Date.now();
  const deletedInvIds: string[] = [];
  const invMsgs = [
    {
      id: '1590000000000000400',
      createdTimestamp: now - 2000,
      author: { id: 'bot-1' },
      content: '୨୧ · ❀ Welcome to Linux Store ❀ · ୨୧\n⌘ Welcome : <@123456789012345678>\n✿ Invited by : <@999>',
      delete: async () => {
        deletedInvIds.push('1590000000000000400');
      },
    },
    {
      id: '1590000000000000300',
      createdTimestamp: now - 2100,
      author: { id: 'bot-1' },
      content: '୨୧ · ❀ Welcome to Linux Store ❀ · ୨୧\n⌘ Welcome : <@123456789012345678>\n✿ Invited by : <@999>',
      delete: async () => {
        deletedInvIds.push('1590000000000000300');
      },
    },
  ];
  const invRes = await cleanupDuplicateInviterLogs({
    channel: {
      messages: { fetch: async () => ({ values: () => invMsgs }) },
    },
    botUserId: 'bot-1',
    memberId: '123456789012345678',
    now,
  });
  assert.equal(invRes.keptId, '1590000000000000300');
  assert.deepEqual(invRes.deletedIds, ['1590000000000000400']);
  assert.deepEqual(deletedInvIds, ['1590000000000000400']);

  // 3) Vouch prompt includes target feedback channel <#1586047784182751283> and deduplicates
  const store = structuredClone(DEFAULT_STORE);
  const gData = ensureGuildData(store, '1530904606589063222');
  gData.ticket.vouchChannelId = '1586047784182751283';
  const invoice = {
    id: 'inv-rating-1',
    ticketCode: 'rt101',
    channelId: 'ch-ticket-1',
    buyerId: 'buyer-1',
    buyerTag: 'Buyer#0001',
    product: '100 Robux',
    amount: 20000,
    note: '',
    status: 'paid' as const,
    invoiceMessageId: '',
    reviewMessageId: '',
    submittedById: 'buyer-1',
    proofUrl: '',
    createdAt: now,
    updatedAt: now,
    createdById: 'buyer-1',
    createdByTag: 'Buyer#0001',
  };
  const sentPayloads: Array<Record<string, unknown>> = [];
  const fakeTicketCh = {
    isTextBased: () => true,
    messages: { fetch: async () => ({ values: () => [] }) },
    send: async (payload: Record<string, unknown>) => {
      sentPayloads.push(payload);
      return { id: 'msg-vouch-1' };
    },
  };
  const firstSent = await sendVouchPromptIfNeeded(fakeTicketCh, gData, invoice, { botUserId: 'bot-1' });
  assert.equal(firstSent, true);
  assert.equal(sentPayloads.length, 1);
  const sentEmbed = (sentPayloads[0].embeds as Array<{ toJSON: () => { title?: string; description?: string } }>)[0].toJSON();
  assert.match(sentEmbed.title ?? '', /Rating/);
  assert.match(sentEmbed.description ?? '', /<#1586047784182751283>/);
  assert.match(sentEmbed.description ?? '', /#rt101/);

  // Calling again when prompt already exists in channel skips sending
  const existingChannel = {
    isTextBased: () => true,
    messages: {
      fetch: async () => ({
        values: () => [
          {
            id: 'msg-vouch-1',
            author: { id: 'bot-1', bot: true },
            embeds: [{ title: sentEmbed.title, description: sentEmbed.description }],
          },
        ],
      }),
    },
    send: async (payload: Record<string, unknown>) => {
      sentPayloads.push(payload);
      return { id: 'msg-vouch-2' };
    },
  };
  const secondSent = await sendVouchPromptIfNeeded(existingChannel, gData, invoice, { botUserId: 'bot-1' });
  assert.equal(secondSent, false);
  assert.equal(sentPayloads.length, 1);

  // Cleanup duplicate vouch prompts keeps smallest ID
  const deletedVouchIds: string[] = [];
  const vouchSweep = await cleanupDuplicateVouchPrompts({
    channel: {
      messages: {
        fetch: async () => ({
          values: () => [
            {
              id: '1590000000000000900',
              author: { id: 'bot-1', bot: true },
              embeds: [{ title: sentEmbed.title, description: sentEmbed.description }],
              delete: async () => {
                deletedVouchIds.push('1590000000000000900');
              },
            },
            {
              id: '1590000000000000800',
              author: { id: 'bot-1', bot: true },
              embeds: [{ title: sentEmbed.title, description: sentEmbed.description }],
              delete: async () => {
                deletedVouchIds.push('1590000000000000800');
              },
            },
          ],
        }),
      },
    },
    botUserId: 'bot-1',
    ticketCode: 'rt101',
  });
  assert.equal(vouchSweep.keptId, '1590000000000000800');
  assert.deepEqual(vouchSweep.deletedIds, ['1590000000000000900']);
  assert.deepEqual(deletedVouchIds, ['1590000000000000900']);

  // 4) ACC Produk button handler calls sendVouchPromptIfNeeded (parity with /acc payment)
  const handlersSource = await fs.readFile(path.join(process.cwd(), 'bot', 'handlers.ts'), 'utf8');
  const accBtnIdx = handlersSource.indexOf('const accClaim = await deferPublicClaim(interaction);');
  assert.ok(accBtnIdx > -1, 'ACC Produk button block must exist');
  const accBtnWindow = handlersSource.slice(accBtnIdx, accBtnIdx + 1200);
  assert.match(accBtnWindow, /sendVouchPromptIfNeeded\(/, 'ACC Produk button must send rating prompt');
});

test('49) Level & XP Log: chat, foto, reaction, voice, anti-spam, auto-role 5 tier & tukar diskon Robux', async () => {
  const {
    adjustMemberXpOrPoints,
    awardMessageXp,
    awardReactionXp,
    awardVoiceXp,
    clearLevelSpamStateForTests,
    computeLevelFromXp,
    ensureLevelRewardRoles,
    ensureLevelingData,
    redeemShopReward,
  } = await import('../bot/leveling.ts');
  const { applyPromoCodeToInvoice } = await import('../bot/promo.ts');

  clearLevelSpamStateForTests();
  const store = structuredClone(DEFAULT_STORE);
  const gData = ensureGuildData(store, '1530904606589063222');
  const { config } = ensureLevelingData(gData);

  // Verify exact 5 requested role reward tiers exist
  assert.deepEqual(
    config.rewards.map((r) => [r.level, r.roleName]),
    [
      [5, 'Member Aktif'],
      [10, 'Regular Customer'],
      [20, 'Loyal Member'],
      [35, 'VIP Member'],
      [50, 'Top Supporter'],
    ]
  );

  // 1) Chat XP + cooldown + duplicate + gibberish anti-spam
  const t0 = 1_798_000_000_000;
  const r1 = awardMessageXp({
    gData,
    guildId: 'g1',
    channelId: 'ch-umum',
    userId: 'u1',
    userTag: 'User#1',
    content: 'halo semuanya selamat malam!',
    hasImage: false,
    now: t0,
  });
  assert.equal(r1.awarded, true);
  assert.equal(r1.xpGained, 15);
  assert.equal(r1.pointsGained, 15);

  const dup = awardMessageXp({
    gData,
    guildId: 'g1',
    channelId: 'ch-umum',
    userId: 'u1',
    userTag: 'User#1',
    content: 'halo semuanya selamat malam!',
    hasImage: false,
    now: t0 + 60_000,
  });
  assert.equal(dup.awarded, false);
  assert.equal(dup.reason, 'duplicate_message');

  const shortSpam = awardMessageXp({
    gData,
    guildId: 'g1',
    channelId: 'ch-umum',
    userId: 'u1',
    userTag: 'User#1',
    content: 'aaaaaaa',
    hasImage: false,
    now: t0 + 120_000,
  });
  assert.equal(shortSpam.awarded, false);

  // 2) Image XP
  const img = awardMessageXp({
    gData,
    guildId: 'g1',
    channelId: 'ch-umum',
    userId: 'u1',
    userTag: 'User#1',
    content: '',
    hasImage: true,
    now: t0 + 120_000,
  });
  assert.equal(img.awarded, true);
  assert.equal(img.xpGained, 25);

  // 3) Reaction XP + self-reaction blocked
  const selfReact = awardReactionXp({
    gData,
    channelId: 'ch-umum',
    userId: 'u1',
    userTag: 'User#1',
    messageAuthorId: 'u1',
    emojiName: '👍',
    now: t0 + 130_000,
  });
  assert.equal(selfReact.awarded, false);
  assert.equal(selfReact.reason, 'self_reaction');

  const reactOk = awardReactionXp({
    gData,
    channelId: 'ch-umum',
    userId: 'u1',
    userTag: 'User#1',
    messageAuthorId: 'u2',
    emojiName: '🔥',
    now: t0 + 131_000,
  });
  assert.equal(reactOk.awarded, true);
  assert.equal(reactOk.xpGained, 8);

  // 4) Voice XP
  const voiceOk = awardVoiceXp({
    gData,
    channelId: 'vc-1',
    userId: 'u1',
    userTag: 'User#1',
    minutes: 1,
    now: t0 + 140_000,
  });
  assert.equal(voiceOk.awarded, true);
  assert.equal(voiceOk.xpGained, 10);

  // 5) Level progression + redeem Robux discount voucher (compatible with /promo pakai)
  const lvCheck = computeLevelFromXp(1000);
  assert.equal(lvCheck.level, 5);
  adjustMemberXpOrPoints({
    gData,
    userId: 'u1',
    userTag: 'User#1',
    xpDelta: 1000,
    pointsDelta: 300,
    reason: 'Bonus testing',
    now: t0 + 150_000,
  });
  const levelBeforeRedeem = gData.levelProfiles!.u1.level;
  const redeem = redeemShopReward({
    gData,
    userId: 'u1',
    userTag: 'User#1',
    rewardId: 'disc-robux-2k',
    now: t0 + 160_000,
  });
  assert.equal(redeem.ok, true);
  if (!redeem.ok) return;
  assert.ok(redeem.generatedPromo);
  assert.equal(gData.levelProfiles!.u1.level, levelBeforeRedeem, 'Tukar poin tidak boleh menurunkan level');

  const testInv = {
    id: 'inv-lvl-1',
    ticketCode: 'lvl01',
    channelId: 'ch-t1',
    buyerId: 'u1',
    buyerTag: 'User#1',
    product: '100 Robux',
    amount: 20000,
    note: '',
    status: 'unpaid' as const,
    invoiceMessageId: '',
    reviewMessageId: '',
    submittedById: 'u1',
    proofUrl: '',
    createdAt: t0 + 170_000,
    updatedAt: t0 + 170_000,
    createdById: 'u1',
    createdByTag: 'User#1',
  };
  const promoApplied = applyPromoCodeToInvoice(gData, redeem.generatedPromo!.code, testInv, t0 + 170_000);
  assert.equal(promoApplied.ok, true);
  if (promoApplied.ok) {
    assert.equal(promoApplied.discountAmount, 2000);
    assert.equal(promoApplied.finalAmount, 18000);
  }

  // 6) Auto-create 5 roles & reuse on second call (no duplicate roles)
  const roleCache = new Map<string, { id: string; name: string }>();
  roleCache.set('existing-1', { id: 'existing-1', name: 'Member Aktif' });
  let createCalls = 0;
  const fakeGuild = {
    roles: {
      cache: {
        get: (id: string) => roleCache.get(id),
        find: (fn: (r: { id: string; name: string }) => boolean) => {
          for (const r of roleCache.values()) {
            if (fn(r)) return r;
          }
          return undefined;
        },
      },
      fetch: async () => roleCache,
      create: async (opts: { name: string }) => {
        createCalls += 1;
        const created = { id: `role-new-${createCalls}`, name: opts.name };
        roleCache.set(created.id, created);
        return created;
      },
    },
  } as unknown as Parameters<typeof ensureLevelRewardRoles>[0];

  const sync1 = await ensureLevelRewardRoles(fakeGuild, gData);
  assert.equal(sync1.reused.length, 1);
  assert.equal(sync1.created.length, 4);
  assert.equal(sync1.failed.length, 0);

  const sync2 = await ensureLevelRewardRoles(fakeGuild, gData);
  assert.equal(sync2.reused.length, 5);
  assert.equal(sync2.created.length, 0);

  // 7) Slash command /level registered
  const cmds = buildViennaSlashCommands().map((c) => c.toJSON());
  assert.ok(cmds.some((c) => c.name === 'level'), '/level harus terdaftar');
});

test('50) Katalog Produk Global lintas server: simpan sekali & kirim ke server mana saja', async () => {
  const { applySharedProductToGuild, upsertSharedProductFromManual } = await import('../bot/store.ts');
  const store = structuredClone(DEFAULT_STORE);
  const gLinux = ensureGuildData(store, '1530904606589063222');
  const gOther = ensureGuildData(store, '1165229674402676779');
  const now = Date.now();
  const originProd = {
    id: 'prd-orig-1',
    code: 'RBX-100',
    name: '100 Robux',
    price: 20000,
    description: 'Proses cepat via gift/gamepass',
    imageUrl: 'https://example.com/rbx.png',
    channelId: 'ch-linux-1',
    footer: 'Linux Store',
    sellerName: 'Akmal',
    sellerUserId: '1263113455108624485',
    messageId: null,
    createdAt: now,
    updatedAt: now,
  };
  gLinux.products.push(originProd);

  const shared = upsertSharedProductFromManual(store, originProd, '1530904606589063222', 'Linux Store');
  assert.equal(store.sharedProducts?.length, 1);
  assert.equal(shared.code, 'RBX-100');
  assert.equal(shared.originGuildName, 'Linux Store');

  // Updating same product code refreshes existing global entry instead of duplicating
  const updated = upsertSharedProductFromManual(store, { ...originProd, price: 19000 }, '1530904606589063222', 'Linux Store');
  assert.equal(store.sharedProducts?.length, 1);
  assert.equal(updated.price, 19000);

  // Applying to a second guild creates a usable local Buy product cleanly
  const synced1 = applySharedProductToGuild(store, gOther, updated, 'ch-honey-1');
  assert.equal(gOther.products.length, 1);
  assert.equal(synced1.price, 19000);
  assert.equal(synced1.channelId, 'ch-honey-1');

  // Re-applying updates the existing target guild entry without duplicating
  const synced2 = applySharedProductToGuild(store, gOther, { ...updated, price: 18500 }, 'ch-honey-2');
  assert.equal(gOther.products.length, 1);
  assert.equal(synced2.price, 18500);
  assert.equal(synced2.channelId, 'ch-honey-2');
});

test('51) Giveaway Weighted Fair-Draw: bonus tiket Level/Buyer/Invite, syarat, SHA-256, auto-voucher & reroll', async () => {
  const {
    computeWinOddsPct,
    createGiveawayRecord,
    drawProvablyFairWinners,
    ensureGiveaways,
    finalizeGiveaway,
    registerGiveawayEntry,
  } = await import('../bot/giveaway.ts');
  const { ensureLevelingData } = await import('../bot/leveling.ts');
  const { applyPromoCodeToInvoice } = await import('../bot/promo.ts');

  const store = structuredClone(DEFAULT_STORE);
  const gData = ensureGuildData(store, '1530904606589063222');
  const { config: lvlCfg } = ensureLevelingData(gData);
  const roleLv20 = lvlCfg.rewards.find((r) => r.level === 20)!;
  roleLv20.roleId = 'role-lv-20';

  // Member data: u-blocked (below minLevel), u-basic (meets min), u-vip (buyer + invites + Lv20 role)
  gData.levelProfiles = {
    'u-blocked': {
      userId: 'u-blocked',
      tag: 'Newbie#1',
      xp: 0,
      points: 0,
      level: 1,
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
      updatedAt: 0,
    },
    'u-basic': {
      userId: 'u-basic',
      tag: 'Basic#2',
      xp: 600,
      points: 100,
      level: 5,
      messageCount: 20,
      imageCount: 2,
      reactionCount: 5,
      voiceMinutes: 10,
      spamStrikes: 0,
      lastMessageXpAt: 0,
      lastImageXpAt: 0,
      lastReactionXpAt: 0,
      lastVoiceXpAt: 0,
      lastLevelUpAt: 0,
      unlockedRoleLevels: [5],
      updatedAt: 0,
    },
    'u-vip': {
      userId: 'u-vip',
      tag: 'Sultan#3',
      xp: 5000,
      points: 900,
      level: 20,
      messageCount: 150,
      imageCount: 20,
      reactionCount: 40,
      voiceMinutes: 80,
      spamStrikes: 0,
      lastMessageXpAt: 0,
      lastImageXpAt: 0,
      lastReactionXpAt: 0,
      lastVoiceXpAt: 0,
      lastLevelUpAt: 0,
      unlockedRoleLevels: [5, 10, 20],
      updatedAt: 0,
    },
  };
  gData.inviteCounts = { 'u-vip': 6 };
  gData.customerProfiles = {
    'u-vip': {
      userId: 'u-vip',
      tag: 'Sultan#3',
      paidCount: 3,
      totalSpent: 150000,
      points: 15,
      lastOrderAt: 2000,
    },
  };

  const gw = createGiveawayRecord({
    guildId: '1530904606589063222',
    channelId: 'ch-gw-1',
    title: 'Voucher Robux 5K',
    durationMinutes: 60,
    winnerCount: 1,
    prizeMode: 'robux_voucher',
    voucherDiscount: 5000,
    voucherMinOrder: 15000,
    minLevel: 5,
    buyerBonusTickets: 2,
    invitesPerBonusTicket: 3,
    levelRoleMultiplierEnabled: true,
    hostId: 'admin-1',
    hostTag: 'Admin#0',
    now: 1_700_000_000_000,
  });
  ensureGiveaways(gData).push(gw);

  // 1) Gating rejects member below minLevel
  const blocked = registerGiveawayEntry({
    gw,
    gData,
    userId: 'u-blocked',
    userTag: 'Newbie#1',
    memberRoleIds: new Set(),
  });
  assert.equal(blocked.ok, false);

  // 2) Basic member gets 1 ticket
  const basic = registerGiveawayEntry({
    gw,
    gData,
    userId: 'u-basic',
    userTag: 'Basic#2',
    memberRoleIds: new Set(),
  });
  assert.equal(basic.ok, true);
  if (basic.ok) assert.equal(basic.entry.tickets, 1);

  // 3) VIP gets 1 (base) + 2 (buyer) + 2 (6 invites / 3) + 2 (Lv20 role) = 7 tickets
  const vip = registerGiveawayEntry({
    gw,
    gData,
    userId: 'u-vip',
    userTag: 'Sultan#3',
    memberRoleIds: new Set(['role-lv-20']),
  });
  assert.equal(vip.ok, true);
  if (vip.ok) {
    assert.equal(vip.entry.tickets, 7);
    assert.equal(vip.totalTickets, 8);
    assert.equal(computeWinOddsPct(7, 8, 1), 87.5);
  }

  // 4) Deterministic SHA-256 draw
  const d1 = drawProvablyFairWinners({ gw, seedOverride: 'FIXED_SEED_ABC', now: 123456 });
  const d2 = drawProvablyFairWinners({ gw, seedOverride: 'FIXED_SEED_ABC', now: 123456 });
  assert.equal(d1.fairSeedHash, d2.fairSeedHash);
  assert.equal(d1.winners[0].userId, d2.winners[0].userId);

  // 5) Finalize auto-generates single-use personal GW- voucher compatible with promo engine
  const fin = await finalizeGiveaway({ gw, gData, guild: null, reroll: false, now: 1_700_000_005_000 });
  assert.equal(gw.status, 'ended');
  assert.equal(fin.winners.length, 1);
  assert.ok(fin.fairSeedHash.length === 16);
  const firstWinner = fin.winners[0];
  assert.ok(firstWinner.promoCode?.startsWith('GW-'));

  const dummyInv = {
    id: 'inv-gw-1',
    ticketCode: 'gw01',
    channelId: 'ch-t1',
    buyerId: firstWinner.userId,
    buyerTag: firstWinner.tag,
    product: '100 Robux',
    amount: 20000,
    note: '',
    status: 'unpaid' as const,
    invoiceMessageId: '',
    reviewMessageId: '',
    submittedById: firstWinner.userId,
    proofUrl: '',
    createdAt: 1_700_000_006_000,
    updatedAt: 1_700_000_006_000,
    createdById: firstWinner.userId,
    createdByTag: firstWinner.tag,
  };
  const promoCheck = applyPromoCodeToInvoice(gData, firstWinner.promoCode!, dummyInv, 1_700_000_006_000);
  assert.equal(promoCheck.ok, true);
  if (promoCheck.ok) {
    assert.equal(promoCheck.discountAmount, 5000);
    assert.equal(promoCheck.finalAmount, 15000);
  }

  // 6) Reroll excludes previous winner
  const reroll = await finalizeGiveaway({ gw, gData, guild: null, reroll: true, now: 1_700_000_010_000 });
  assert.equal(reroll.winners.length, 1);
  assert.notEqual(reroll.winners[0].userId, firstWinner.userId);

  // 7) Slash command /giveaway registered
  const cmds = buildViennaSlashCommands().map((c) => c.toJSON());
  assert.ok(cmds.some((c) => c.name === 'giveaway'), '/giveaway harus terdaftar');
});

test('52) Inviter gaya baru, Anti-Alt & Blacklist, Flash Sale otomatis, Analitik, Garansi & Backup/Restore', async () => {
  const {
    DEFAULT_INVITER_TEMPLATE,
    buildWarrantyPanelPayload,
    checkUserSecurityGate,
    computeGuildAnalytics,
    createFlashSaleRecord,
    createStoreBackup,
    deleteStoreBackup,
    ensureSecurityConfig,
    getDiscordAccountAgeDays,
    listStoreBackups,
    readStoreBackup,
    runFlashSalesTick,
  } = await import('../bot/ops.ts');

  const store = structuredClone(DEFAULT_STORE);
  const gData = ensureGuildData(store, '1530904606589063222');

  // 1) New Inviter Tracker template matches requested style & aliases
  const rendered = renderInviterText(
    DEFAULT_INVITER_TEMPLATE,
    { id: '111222333', guild: { name: 'Linux Store' } },
    '444555666',
    3
  );
  assert.match(rendered, /> 💎 \*\*WELCOME TO LINUX STORE\*\* 💎/);
  assert.match(rendered, /Tempat Top-Up Robux Cepat, Legal & Terpercaya/);
  assert.match(rendered, /▸ \*\*Member :\*\* <@111222333>/);
  assert.match(rendered, /▸ \*\*Diundang oleh :\*\* <@444555666>/);
  assert.match(rendered, /▸ \*\*Total Invite :\*\* 3/);

  const aliasRendered = renderInviterText('{user} by {inviter} ({invites})', { id: '1' }, '2', 5);
  assert.equal(aliasRendered, '<@1> by <@2> (5)');

  // 2) Blacklist & Anti-Alt Account age gate
  const sec = ensureSecurityConfig(gData);
  sec.minAccountAgeDays = 30;
  sec.blacklistedUsers.push({
    userId: '999999999999999999',
    reason: 'Scam',
    addedBy: 'admin',
    addedAt: Date.now(),
  });
  const blCheck = checkUserSecurityGate({
    gData,
    userId: '999999999999999999',
    action: 'ticket',
  });
  assert.equal(blCheck.ok, false);
  if (!blCheck.ok) assert.equal(blCheck.kind, 'blacklist');

  // Admin bypasses blacklist
  assert.equal(
    checkUserSecurityGate({ gData, userId: '999999999999999999', action: 'ticket', isAdmin: true }).ok,
    true
  );

  // Fresh snowflake (created 2 days before now) blocked by anti-alt
  const now = 1_750_000_000_000;
  const freshSnowflake = String((BigInt(now - 2 * 86_400_000) - 1420070400000n) << 22n);
  const oldSnowflake = String((BigInt(now - 100 * 86_400_000) - 1420070400000n) << 22n);
  assert.equal(getDiscordAccountAgeDays(freshSnowflake, now), 2);
  const altCheck = checkUserSecurityGate({ gData, userId: freshSnowflake, action: 'giveaway', now });
  assert.equal(altCheck.ok, false);
  if (!altCheck.ok) assert.equal(altCheck.kind, 'alt');
  assert.equal(checkUserSecurityGate({ gData, userId: oldSnowflake, action: 'giveaway', now }).ok, true);

  // 3) Flash Sale starts (price drops) & ends (price reverts cleanly)
  gData.products.push({
    id: 'p-fs-1',
    code: 'RBX-FS',
    name: '200 Robux',
    price: 40000,
    description: 'Test',
    imageUrl: '',
    channelId: 'ch-1',
    footer: 'Linux Store',
    messageId: null,
    createdAt: now,
    updatedAt: now,
  });
  const fsRes = createFlashSaleRecord({
    gData,
    productCode: 'RBX-FS',
    salePrice: 30000,
    channelId: 'ch-1',
    announce: false,
    startsAt: now,
    endsAt: now + 60 * 60_000,
    now,
  });
  assert.equal(fsRes.ok, true);
  await runFlashSalesTick({ store, now: now + 1000 });
  assert.equal(gData.products[0].price, 30000);
  await runFlashSalesTick({ store, now: now + 61 * 60_000 });
  assert.equal(gData.products[0].price, 40000);
  assert.equal(gData.flashSales![0].status, 'ended');

  // 4) Warranty panel payload builds both Claim buttons
  const warPayload = buildWarrantyPanelPayload(gData.warrantyConfig!, 'Linux Store');
  assert.equal(warPayload.components[0].components.length, 2);

  // 5) Analytics computes conversion rate, revenue, avg order & WIB peak hour
  gData.invoices.push(
    {
      id: 'an-1',
      ticketCode: 'a1',
      channelId: 'c1',
      invoiceMessageId: '',
      reviewMessageId: null,
      buyerId: 'u1',
      submittedById: 'u1',
      product: '100 Robux',
      amount: 20000,
      proofUrl: null,
      status: 'paid',
      appliedPromoCode: 'TEST',
      discountAmount: 2000,
      createdAt: Date.UTC(2026, 0, 1, 13, 0, 0), // 20:00 WIB
      updatedAt: Date.UTC(2026, 0, 1, 13, 5, 0),
    },
    {
      id: 'an-2',
      ticketCode: 'a2',
      channelId: 'c2',
      invoiceMessageId: '',
      reviewMessageId: null,
      buyerId: 'u2',
      submittedById: 'u2',
      product: '100 Robux',
      amount: 20000,
      proofUrl: null,
      status: 'unpaid',
      createdAt: Date.UTC(2026, 0, 1, 13, 10, 0), // 20:00 WIB
      updatedAt: Date.UTC(2026, 0, 1, 13, 10, 0),
    }
  );
  const an = computeGuildAnalytics('1530904606589063222', gData);
  assert.equal(an.conversionRatePct, 50);
  assert.equal(an.totalRevenue, 20000);
  assert.equal(an.peakHour, 20);

  // 6) Backup create, list, read, path-traversal guard, and delete
  const bk = createStoreBackup(store, 'unit', now);
  assert.ok(listStoreBackups().some((b) => b.name === bk.name));
  const readOk = readStoreBackup(bk.name);
  assert.equal(readOk.ok, true);
  assert.equal(readStoreBackup('../guilds.json').ok, false);
  assert.equal(deleteStoreBackup(bk.name), true);
});

test('53) Nonaktifkan DM transkrip tiket & tetap kirim DM notifikasi pembelian baru ke penjual/admin', async () => {
  const { notifySellerNewOrderDm } = await import('../bot/handlers.ts');
  const dmSent: Array<{ to: string; payload: Record<string, unknown> }> = [];
  const fakeClient = {
    users: {
      fetch: async (id: string) => ({
        id,
        send: async (payload: Record<string, unknown>) => {
          dmSent.push({ to: id, payload });
        },
      }),
    },
  };

  // 1) New purchase notification sends DM with product, price, buyer, ticket code & clickable link
  const ok = await notifySellerNewOrderDm({
    client: fakeClient as never,
    recipientUserId: '1263113455108624485',
    guildId: '1530904606589063222',
    guildName: 'Linux Store',
    channelId: '1586047784182751283',
    ticketCode: 'abc12',
    buyerId: '999888777666555444',
    buyerTag: 'Pembeli#1',
    productLabel: '200 Robux [RBXI-002]',
    amount: 40000,
  });
  assert.equal(ok, true);
  assert.equal(dmSent.length, 1);
  assert.equal(dmSent[0].to, '1263113455108624485');
  assert.match(String(dmSent[0].payload.content), /200 Robux \[RBXI-002\]/);
  assert.match(
    String(dmSent[0].payload.content),
    /https:\/\/discord\.com\/channels\/1530904606589063222\/1586047784182751283/
  );

  // 2) Store defaults permanently keep dmTranscript disabled
  const freshStore = structuredClone(DEFAULT_STORE);
  const gData = ensureGuildData(freshStore, '1530904606589063222');
  assert.equal(gData.ticket.dmTranscript, false);

  // Even if legacy data had dmTranscript: true, ensureGuildData normalizes it to false
  freshStore.guilds['1530904606589063222'].ticket.dmTranscript = true;
  const merged = ensureGuildData(freshStore, '1530904606589063222');
  assert.equal(merged.ticket.dmTranscript, false);
});

test('54) Stop spam reminder tiket 20 menit, skip invoice pending & dedup welcome banner deterministik', async () => {
  const { runTicketRemindersTick } = await import('../bot/ops.ts');
  const now = 1_790_000_000_000;
  const store = structuredClone(DEFAULT_STORE);
  const gData = ensureGuildData(store, '1530904606589063222');
  gData.reminderConfig = {
    enabled: true,
    remindAfterMinutes: 30,
    unpaidRemindAfterMinutes: 20,
    autoCloseAfterMinutes: 0,
    remindMessage: 'Halo {user}, pengingat ramah: tiket/pembayaran kamu masih menunggu konfirmasi.',
  };

  const sentReminders: string[] = [];
  const channelMsgs: Array<{ author: { id: string }; content: string }> = [];
  const ticketCh = {
    isTextBased: () => true,
    messages: {
      fetch: async () => ({ values: () => channelMsgs }),
    },
    send: async (payload: { content: string }) => {
      sentReminders.push(payload.content);
      channelMsgs.push({ author: { id: 'bot-1' }, content: payload.content });
    },
  };

  // Ticket 1: unpaid & idle 25 minutes -> should remind ONCE, NOT again at 45m/65m
  gData.activeTickets.push({
    code: 't-unpaid',
    channelId: 'ch-unpaid',
    userId: 'user-rey',
    username: 'Rey',
    type: 'purchase',
    createdAt: now - 25 * 60_000,
    lastActivityAt: now - 25 * 60_000,
  });
  gData.invoices.push({
    id: 'inv-unpaid',
    ticketCode: 't-unpaid',
    channelId: 'ch-unpaid',
    invoiceMessageId: '',
    reviewMessageId: null,
    buyerId: 'user-rey',
    submittedById: 'user-rey',
    product: '100 Robux',
    amount: 20000,
    proofUrl: null,
    status: 'unpaid',
    createdAt: now - 25 * 60_000,
    updatedAt: now - 25 * 60_000,
  });

  // Ticket 2: pending invoice (proof uploaded) -> should NOT remind buyer
  const pendingSent: string[] = [];
  gData.activeTickets.push({
    code: 't-pending',
    channelId: 'ch-pending',
    userId: 'user-b',
    username: 'BuyerB',
    type: 'purchase',
    createdAt: now - 60 * 60_000,
    lastActivityAt: now - 60 * 60_000,
  });
  gData.invoices.push({
    id: 'inv-pending',
    ticketCode: 't-pending',
    channelId: 'ch-pending',
    invoiceMessageId: '',
    reviewMessageId: 'rev-1',
    buyerId: 'user-b',
    submittedById: 'user-b',
    product: '200 Robux',
    amount: 40000,
    proofUrl: 'https://cdn.discordapp.com/proof.png',
    status: 'pending',
    createdAt: now - 60 * 60_000,
    updatedAt: now - 60 * 60_000,
  });

  const fakeClient = {
    user: { id: 'bot-1' },
    guilds: {
      cache: new Map([
        [
          '1530904606589063222',
          {
            channels: {
              cache: new Map<string, unknown>([
                ['ch-unpaid', ticketCh],
                [
                  'ch-pending',
                  {
                    isTextBased: () => true,
                    send: async (p: { content: string }) => {
                      pendingSent.push(p.content);
                    },
                  },
                ],
              ]),
            },
          },
        ],
      ]),
    },
  };

  // First tick sends exactly 1 reminder to ch-unpaid, 0 to ch-pending
  const r1 = await runTicketRemindersTick({ client: fakeClient as never, store, now });
  assert.equal(r1.reminded, 1);
  assert.equal(sentReminders.length, 1);
  assert.equal(pendingSent.length, 0);

  // Subsequent ticks 20m, 40m, 60m later send ZERO more reminders
  const r2 = await runTicketRemindersTick({ client: fakeClient as never, store, now: now + 20 * 60_000 });
  const r3 = await runTicketRemindersTick({ client: fakeClient as never, store, now: now + 60 * 60_000 });
  assert.equal(r2.reminded, 0);
  assert.equal(r3.reminded, 0);
  assert.equal(sentReminders.length, 1);

  // Fresh store (simulating 2nd instance without lastReminderAt) sees ⏰ already in channel -> skips
  const store2 = structuredClone(store);
  store2.guilds['1530904606589063222'].activeTickets[0].lastReminderAt = undefined;
  store2.guilds['1530904606589063222'].invoices[0].lastReminderAt = undefined;
  const rDup = await runTicketRemindersTick({ client: fakeClient as never, store: store2, now: now + 25 * 60_000 });
  assert.equal(rDup.reminded, 0);
  assert.equal(sentReminders.length, 1);

  // Welcome dedup deterministically keeps the larger valid banner attachment over a smaller broken duplicate
  const deletedWelcomeIds: string[] = [];
  const welcomeRes = await cleanupDuplicateWelcomeMessages({
    channel: {
      send: async () => ({}),
      messages: {
        fetch: async () => ({
          values: () => [
            {
              id: '1590000000000000100',
              createdTimestamp: now - 3000,
              author: { id: 'bot-1' },
              content: 'Welcome, <@444555666777888999>!',
              attachments: { first: () => ({ size: 42000 }) },
              delete: async () => {
                deletedWelcomeIds.push('1590000000000000100');
              },
            },
            {
              id: '1590000000000000200',
              createdTimestamp: now - 2000,
              author: { id: 'bot-1' },
              content: 'Welcome, <@444555666777888999>!',
              attachments: { first: () => ({ size: 95000 }) },
              delete: async () => {
                deletedWelcomeIds.push('1590000000000000200');
              },
            },
          ],
        }),
      },
    },
    botUserId: 'bot-1',
    memberId: '444555666777888999',
    now,
  });
  assert.equal(welcomeRes.keptId, '1590000000000000200');
  assert.deepEqual(deletedWelcomeIds, ['1590000000000000100']);
});

test('resolveFfmpegBinary resolves bundled executable and encodes valid Ogg/Opus bytes', async () => {
  const prevEnv = process.env.FFMPEG_PATH;
  delete process.env.FFMPEG_PATH;
  try {
    const bin = resolveFfmpegBinary();
    assert.ok(bin.includes('ffmpeg-static'), `Expected ffmpeg-static path, got: ${bin}`);
    const args = buildFfmpegOpusArgs({ kind: 'test_tone' }, 85);
    const { exitCode, stdoutBytes, header } = await new Promise<{
      exitCode: number | null;
      stdoutBytes: number;
      header: string;
    }>((resolve, reject) => {
      const child = spawn(bin, args, { shell: false, stdio: ['ignore', 'pipe', 'pipe'] });
      const chunks: Buffer[] = [];
      let total = 0;
      child.stdout.on('data', (chunk: Buffer) => {
        if (chunks.length === 0) chunks.push(chunk);
        total += chunk.length;
      });
      child.on('error', reject);
      child.on('close', (code) => {
        resolve({
          exitCode: code,
          stdoutBytes: total,
          header: chunks[0]?.subarray(0, 4).toString('ascii') ?? '',
        });
      });
    });
    assert.equal(exitCode, 0);
    assert.equal(header, 'OggS');
    assert.ok(stdoutBytes > 1000, `Expected >1000 Opus bytes, got ${stdoutBytes}`);
  } finally {
    if (prevEnv === undefined) {
      delete process.env.FFMPEG_PATH;
    } else {
      process.env.FFMPEG_PATH = prevEnv;
    }
  }
});

test('56) Panel Order Discord ticket panel renders dropdowns + Cek Promo + Dashboard link, and SPA routes map / & /dashboard/<tab>', async () => {
  assert.deepEqual(parseAppRoute('/'), { viewMode: 'landing', tab: 'overview' });
  assert.deepEqual(parseAppRoute('/dashboard'), { viewMode: 'dashboard', tab: 'overview' });
  assert.deepEqual(parseAppRoute('/dashboard/store'), { viewMode: 'dashboard', tab: 'store' });
  assert.deepEqual(parseAppRoute('/dashboard/toko'), { viewMode: 'dashboard', tab: 'store' });
  assert.deepEqual(parseAppRoute('/dashboard/musik'), { viewMode: 'dashboard', tab: 'music' });
  assert.deepEqual(parseAppRoute('/', '#dashboard/promo'), { viewMode: 'dashboard', tab: 'promo' });
  assert.equal(getDashboardPath('overview'), '/dashboard');
  assert.equal(getDashboardPath('store'), '/dashboard/store');
  assert.equal(getDashboardPath('giveaway'), '/dashboard/giveaway');

  assert.equal(resolveDashboardStoreUrl(''), 'https://linux-store.vercel.app/dashboard/store');
  assert.equal(resolveDashboardStoreUrl('http://localhost:3000'), 'https://linux-store.vercel.app/dashboard/store');
  assert.equal(
    resolveDashboardStoreUrl('https://linux-store.vercel.app/'),
    'https://linux-store.vercel.app/dashboard/store'
  );

  const client = makeMockClient();
  const guild = makeMockGuild('guild-panel-order');
  const store = structuredClone(DEFAULT_STORE);
  const gData = ensureGuildData(store, guild.id);
  gData.ticket.panelTitle = '';
  gData.ticket.panelDescription = '';
  gData.products = [
    {
      id: 'prod-rbx-100',
      code: 'RBXI-001',
      name: '100 Robux',
      price: 20000,
      description: 'Top-up cepat',
      imageUrl: '',
      channelId: 'ch-cat',
      footer: 'Linux Store',
      messageId: null,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    },
  ];
  gData.promoCodes = [
    {
      code: 'GRANDOPENING',
      description: 'Promo pembukaan',
      discountType: 'fixed',
      discountValue: 2000,
      minOrder: 10000,
      maxUses: 10,
      usedCount: 0,
      expiresAt: null,
      active: true,
      createdAt: Date.now(),
    },
  ];

  const payload = await buildTicketPanelPayload(client as never, guild as never, gData, {
    dashboardUrl: 'https://linux-store.vercel.app',
  });
  const json = JSON.stringify(payload.components.map((c) => c.toJSON()));
  assert.match(json, /Panel Order · Linux Store/);
  assert.match(json, /vienna_panel_product_select/);
  assert.match(json, /vienna_panel_promo_select/);
  assert.match(json, /vienna_ticket_buy/);
  assert.match(json, /Buka Tiket Order/);
  assert.match(json, /vienna_panel_check_promo/);
  assert.match(json, /Cek Promo/);
  assert.doesNotMatch(json, /Atur di Dashboard/);
  assert.match(json, /vienna_ticket_report/);
  assert.match(json, /vienna_ticket_ask/);
});

test('57. Store Pro toolkit: tax calc, dynamic QRIS, queue ETA, wallet/reseller, notif roles & idempotent scaffold', async () => {
  // 1) Kalkulator Pajak Robux
  const net100 = calculateRobuxTax(100, 'net', 20000);
  assert.equal(net100.gamepassPrice, 143);
  assert.equal(net100.netReceived, 100);
  assert.equal(net100.taxAmount, 43);
  assert.equal(net100.estimatedRupiah, 20000);

  const gross1000 = calculateRobuxTax(1000, 'gross', 20000);
  assert.equal(gross1000.gamepassPrice, 1000);
  assert.equal(gross1000.netReceived, 700);
  assert.equal(gross1000.taxAmount, 300);

  // 2) QRIS Nominal Dinamis + CRC16 + PNG Render
  const staticBody =
    '00020101021126590014ID.LINKAJA.WWW01189360091100222334450208123456780303UMI5204541153033605802ID5911LINUX STORE6007JAKARTA6304';
  const staticPayload = `${staticBody}${computeCrc16Ccitt(staticBody)}`;
  const dyn = buildDynamicQrisPayload(staticPayload, 25000);
  assert.equal(dyn.ok, true);
  if (dyn.ok) {
    assert.match(dyn.payload, /010212/);
    assert.match(dyn.payload, /5405250005802ID/);
    const expectedCrc = computeCrc16Ccitt(dyn.payload.slice(0, -4));
    assert.equal(dyn.payload.slice(-4), expectedCrc);
    const pngBuf = await renderDynamicQrisCardBuffer({
      payload: dyn.payload,
      amount: dyn.amount,
      ticketCode: 'ORD-57',
      storeName: 'Linux Store',
    });
    const rendered = await loadImage(pngBuf);
    assert.equal(rendered.width, 720);
    assert.equal(rendered.height, 860);
    const decodedBack = await decodeQrisPayloadFromImageBuffer(pngBuf);
    assert.equal(decodedBack.ok, true);
    if (decodedBack.ok) {
      assert.equal(decodedBack.payload, dyn.payload);
      assert.equal(decodedBack.metadata.merchantName, 'LINUX STORE');
      assert.equal(decodedBack.metadata.isDynamic, true);
      assert.equal(decodedBack.metadata.crcValid, true);
    }
    const parsedMeta = parseQrisMetadata(dyn.payload);
    assert.equal(parsedMeta?.merchantCity, 'JAKARTA');
  }
  const staticAmt = buildDynamicQrisPayload(staticPayload, 25000, { mode: 'static_amount' });
  assert.equal(staticAmt.ok, true);
  if (staticAmt.ok) {
    assert.match(staticAmt.payload, /010211/);
    assert.match(staticAmt.payload, /5405250005802ID/);
    assert.equal(staticAmt.payload.slice(-4), computeCrc16Ccitt(staticAmt.payload.slice(0, -4)));
  }
  const invalidDyn = buildDynamicQrisPayload('INVALID_QRIS', 10000);
  assert.equal(invalidDyn.ok, false);

  // 3) Status Antrean Order Real-Time
  const store = structuredClone(DEFAULT_STORE);
  const gData = ensureGuildData(store, 'guild-pro-57');
  const proCfg = ensureStoreProConfig(gData);
  proCfg.avgMinutesPerOrder = 7;
  gData.activeTickets = [
    {
      code: 'ORD-1',
      channelId: 't-1',
      type: 'purchase',
      userId: '111111111111111111',
      username: 'buyer1',
      createdAt: Date.now(),
    },
    {
      code: 'ORD-2',
      channelId: 't-2',
      type: 'purchase',
      userId: '222222222222222222',
      username: 'buyer2',
      createdAt: Date.now(),
    },
    {
      code: 'ASK-1',
      channelId: 't-3',
      type: 'question',
      userId: '333333333333333333',
      username: 'asker1',
      createdAt: Date.now(),
    },
  ];
  gData.invoices = [
    {
      id: 'inv-1',
      ticketCode: 'ORD-1',
      channelId: 't-1',
      invoiceMessageId: 'msg-1',
      reviewMessageId: null,
      buyerId: '111111111111111111',
      submittedById: '111111111111111111',
      product: '100 Robux',
      amount: 20000,
      proofUrl: null,
      status: 'pending',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    },
  ];
  const queue = computeOrderQueueSnapshot(gData);
  assert.equal(queue.activeOrderCount, 2);
  assert.equal(queue.pendingReviewCount, 1);
  assert.equal(queue.unpaidOrderCount, 1);
  assert.equal(queue.estimatedWaitMinutes, 14);

  // 4) Saldo Deposit & Harga Reseller
  const dep = adjustMemberBalance({
    gData,
    userId: '111111111111111111',
    tag: 'buyer1',
    delta: 50000,
    type: 'deposit',
    note: 'Top-up awal',
    actor: 'admin',
  });
  assert.equal(dep.ok, true);
  const spend = adjustMemberBalance({
    gData,
    userId: '111111111111111111',
    tag: 'buyer1',
    delta: -15000,
    type: 'spend',
    note: 'Order 1',
    actor: 'system',
  });
  assert.equal(spend.ok, true);
  if (spend.ok) {
    assert.equal(spend.wallet.balance, 35000);
    assert.equal(spend.wallet.totalDeposited, 50000);
    assert.equal(spend.wallet.totalSpent, 15000);
  }
  const overdraft = adjustMemberBalance({
    gData,
    userId: '111111111111111111',
    tag: 'buyer1',
    delta: -99999,
    type: 'spend',
    note: 'Melebihi saldo',
    actor: 'system',
  });
  assert.equal(overdraft.ok, false);
  const resWallet = toggleMemberReseller(gData, '111111111111111111', 'buyer1', true);
  assert.equal(resWallet.isReseller, true);
  proCfg.resellerDiscountPercent = 10;
  const discounted = applyResellerDiscount(50000, proCfg, resWallet.isReseller);
  assert.equal(discounted.discountAmount, 5000);
  assert.equal(discounted.finalAmount, 45000);

  // 5) Notif Restock & Flash Sale Role
  const notifPanel = buildNotifPanelPayload('Linux Store');
  const panelJson = JSON.stringify(notifPanel.components.map((c) => c.toJSON()));
  assert.match(panelJson, /storepro:role:restock/);
  assert.match(panelJson, /storepro:role:promo/);
  const restockMsg = buildRestockMessagePayload({
    storeName: 'Linux Store',
    product: '1000 Robux',
    note: 'Stok 50k R$',
    roleId: '999999999999999999',
  });
  assert.deepEqual(restockMsg.allowedMentions, { roles: ['999999999999999999'], parse: [] });
  assert.match(restockMsg.content, /<@&999999999999999999>/);
  assert.doesNotMatch(restockMsg.content, /@everyone|@here/);

  // 6) Idempotent Auto Buat Channel Toko
  let idSeq = 1;
  const chCache = new Map<string, { id: string; name: string; type: number; parentId?: string }>();
  const roleCache = new Map<string, { id: string; name: string }>();
  roleCache.set('ev', { id: 'ev', name: '@everyone' });
  const fakeGuild = {
    id: 'guild-pro-57',
    name: 'Linux Store Test',
    client: { user: { id: '888888888888888888' } },
    channels: {
      cache: chCache,
      async create(opts: { name: string; type: number; parent?: string }) {
        const ch = {
          id: `7000000000000000${String(idSeq++).padStart(2, '0')}`,
          name: opts.name,
          type: opts.type,
          parentId: opts.parent,
        };
        chCache.set(ch.id, ch);
        return ch;
      },
    },
    roles: {
      everyone: { id: 'ev' },
      cache: roleCache,
      async create(opts: { name: string }) {
        const r = {
          id: `8000000000000000${String(idSeq++).padStart(2, '0')}`,
          name: opts.name,
        };
        roleCache.set(r.id, r);
        return r;
      },
    },
  };

  const firstRun = await autoScaffoldStoreChannels({
    guild: fakeGuild as never,
    gData,
    createRoles: true,
  });
  assert.equal(firstRun.created.length, 12); // 3 categories + 9 channels
  assert.equal(firstRun.rolesCreated.length, 2); // Notif-Restock + Notif-Promo
  assert.equal(gData.ticket.panelChannelId, firstRun.bindings.panelChannelId);
  assert.equal(gData.storePro?.queueChannelId, firstRun.bindings.queueChannelId);

  const secondRun = await autoScaffoldStoreChannels({
    guild: fakeGuild as never,
    gData,
    createRoles: true,
  });
  assert.equal(secondRun.created.length, 0);
  assert.equal(secondRun.rolesCreated.length, 0);
  assert.equal(secondRun.reused.length, 14);
});






