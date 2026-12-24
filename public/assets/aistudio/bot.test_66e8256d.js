const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { ChannelType, MessageFlags, PermissionFlagsBits } = require("discord.js");
const { createCanvas } = require("@napi-rs/canvas");

process.env.DISCORD_TOKEN = "unit-test-token";
const testDataDirectory = path.join(os.tmpdir(), `vienna-feature-tests-${process.pid}-${Date.now()}`);
process.env.VIENNA_DATA_PATH = path.join(testDataDirectory, "guilds.json");

const { buildCommands } = require("../src/commands");
const { deployCommands } = require("../src/deploy-commands");
const config = require("../src/config");
const {
  handleButton,
  handleModal,
  handleAnnouncementComponents,
  handlePricelistComponents,
  handleMessageEditorSelect,
  resolveAnnouncementImage,
  resolveConfiguredImageUrls,
  fetchImageAsset,
  fetchConfiguredImageAsset,
  isOfficialDiscordImageUrl,
  resolveEmojiShortcodes,
  client,
  buildPurchaseLogCard,
  handleTicketInteraction,
  handlePaymentComponents,
  handlePaymentProofMessage,
  handlePurgeMessage,
  recoverPaymentTransactions,
  handleSlashCommand,
  handleMemberJoin,
  handleMemberRemove,
  handleAutoModerationMessage,
  buildVerificationCard,
  syncTicketPanel,
  syncVerificationPanel,
  createWelcomeBanner,
  renderWelcome,
  store: botStore,
} = require("../src/index");
const { createStore } = require("../src/storage");

test.after(() => fs.rm(testDataDirectory, { recursive: true, force: true }));

function makeTextChannel() {
  return {
    id: "channel-1",
    type: ChannelType.GuildText,
    toString: () => "<#channel-1>",
    guild: { members: { me: { permissionsIn: () => ({ has: () => true }) } } },
  };
}

function makeCommandInteraction(commandName, options = {}) {
  return {
    commandName,
    guildId: "guild-test",
    inGuild: () => true,
    memberPermissions: { has: (permission) => permission === PermissionFlagsBits.ManageGuild },
    options,
  };
}

async function saveVerificationSettings(guildId, {
  channelId = "verification-channel",
  roleId = "verification-role",
  resetRoleId = "verification-reset-role",
} = {}) {
  await botStore.updateGuild(guildId, {
    verificationChannelId: channelId,
    verificationRoleId: roleId,
    verificationResetRoleId: resetRoleId,
  });
}

test("command definitions reproduce the observable command set", () => {
  const commands = buildCommands().map((command) => command.toJSON());
  const moderationCommands = [
    "warn",
    "warnings",
    "clear-warnings",
    "timeout",
    "untimeout",
    "kick",
    "ban",
    "unban",
    "set-modlog",
    "modlogs",
    "case",
    "mod-config",
    "set-modrole",
    "set-punishment",
  ];
  assert.deepEqual(commands.slice(0, moderationCommands.length).map((command) => command.name), moderationCommands);
  assert.deepEqual(commands.slice(moderationCommands.length).map((command) => command.name), [
    "set",
    "inviter",
    "panel",
    "reset",
    "announcement",
    "pricelist",
    "qrist",
    "acc",
    "hapus",
    "edit-pesan",
  ]);
  assert.ok(commands.slice(0, moderationCommands.length)
    .every((command) => command.default_member_permissions === null));

  const welcome = commands.find((command) => command.name === "set").options[0];
  assert.equal(commands.find((command) => command.name === "set").default_member_permissions, null);
  assert.equal(welcome.name, "welcome");
  assert.deepEqual(welcome.options.map((option) => option.name), ["channel", "judul", "deskripsi"]);
  assert.equal(welcome.options[0].required, true);
  assert.equal(welcome.options[1].required, false);
  assert.equal(welcome.options[2].required, false);
  const ticket = commands.find((command) => command.name === "set").options[1];
  assert.equal(ticket.name, "ticket");
  assert.deepEqual(ticket.options.map((option) => option.name), ["channel"]);
  assert.equal(ticket.options[0].required, true);
  const setVerify = commands.find((command) => command.name === "set").options[2];
  assert.equal(setVerify.name, "verify");
  assert.deepEqual(setVerify.options.map((option) => option.name), ["channel", "role", "reset_role"]);
  const setOrder = commands.find((command) => command.name === "set").options[3];
  assert.equal(setOrder.name, "order");
  assert.deepEqual(setOrder.options.map((option) => option.name), ["channel"]);

  const inviter = commands.find((command) => command.name === "inviter");
  assert.deepEqual(inviter.options.map((option) => option.name), ["channel"]);

  const purge = commands.find((command) => command.name === "hapus");
  const amount = purge.options[0].options[0];
  assert.equal(amount.name, "jumlah");
  assert.equal(amount.min_value, 1);
  assert.equal(amount.max_value, 2147483647);
  assert.equal(amount.required, false);
  const verifySubcommand = commands.find((command) => command.name === "panel").options[0];
  assert.equal(verifySubcommand.name, "verif");
  assert.deepEqual(verifySubcommand.options, []);

  const resetCommand = commands.find((command) => command.name === "reset");
  const resetVerification = resetCommand.options[0];
  assert.equal(resetCommand.default_member_permissions, null);
  assert.equal(resetVerification.name, "verif");
  assert.equal(resetVerification.options[0].name, "anggota");
  assert.equal(resetVerification.options[0].required, true);

  const announcement = commands.find((command) => command.name === "announcement");
  assert.deepEqual(announcement.options.map((option) => option.name), ["channel"]);
  assert.equal(announcement.options[0].required, true);

  const pricelist = commands.find((command) => command.name === "pricelist");
  assert.equal(pricelist.default_member_permissions, PermissionFlagsBits.ManageGuild.toString());
  assert.deepEqual(pricelist.options, []);
  const qrist = commands.find((command) => command.name === "qrist");
  assert.equal(qrist.default_member_permissions, null);
  assert.deepEqual(qrist.options, []);
  const paymentApproval = commands.find((command) => command.name === "acc");
  assert.equal(paymentApproval.default_member_permissions, null);
  assert.deepEqual(paymentApproval.options.map((option) => option.name), ["payment"]);
  assert.deepEqual(paymentApproval.options[0].options, []);
});

test("slash command deployment registers the qrist command to the configured guild", async (t) => {
  const previousApplicationId = config.applicationId;
  const previousGuildId = config.guildId;
  const previousLog = console.log;
  config.applicationId = "application-test";
  config.guildId = "guild-test";
  let request;
  console.log = () => {};
  t.after(() => {
    config.applicationId = previousApplicationId;
    config.guildId = previousGuildId;
    console.log = previousLog;
  });

  await deployCommands({
    put: async (route, payload) => { request = { route, payload }; },
  });

  assert.equal(request.route, "/applications/application-test/guilds/guild-test/commands");
  assert.ok(request.payload.body.some((command) => command.name === "qrist"));
});

test("purchase log displays ticket, buyer, item, total, image URL, and verified footer in order", () => {
  const card = buildPurchaseLogCard({
    buyerUserId: "buyer-123",
    productName: "Vienna Premium",
    amount: 4500,
    transactionId: "transaction-123",
    ticketNumber: "X6CV1",
    approvedAt: "2026-10-23T01:00:00.000Z",
    purchaseLogImageUrl: "https://cdn.discordapp.com/attachments/1/2/payment-log.gif",
  }, "X6CV1", "Aurevien Store").toJSON();
  const components = card.components;
  const text = components
    .filter((component) => component.type === 10)
    .map((component) => component.content)
    .join("\n");
  const gallery = components.find((component) => component.type === 12);

  assert.equal(card.type, 17);
  assert.equal(card.accent_color, undefined);
  assert.equal(components.map((component) => component.type).join(","), "10,14,10,12,14,10");
  assert.match(components[0].content, /^## Aurevien Store — X6CV1$/);
  assert.equal(components[1].divider, true);
  assert.match(components[2].content, /\*\*User\*\*\n└ » <@buyer-123>/);
  assert.match(components[2].content, /\*\*Item\*\*\n└ » Vienna Premium/);
  assert.match(components[2].content, /\*\*Total\*\*\n└ » Rp\s*4\.500/);
  assert.equal(gallery.items[0].media.url, "https://cdn.discordapp.com/attachments/1/2/payment-log.gif");
  assert.equal(components[4].divider, true);
  assert.equal(components[5].content, "-# Pierre Store • Purchase Log • ✅ VERIFIED");
  assert.doesNotMatch(text, /transaction-123|NOMOR TICKET|STATUS|WAKTU|2026/);
  assert.equal(isOfficialDiscordImageUrl("https://cdn.discordapp.com/attachments/1/2/banner.png?ex=123"), true);
  assert.equal(isOfficialDiscordImageUrl("https://media.discordapp.net/attachments/1/2/banner.gif"), true);
  assert.equal(isOfficialDiscordImageUrl("https://images.example/banner.jpg"), false);
});

test("purchase log omits the optional image when no URL is configured", () => {
  const card = buildPurchaseLogCard({
    buyerUserId: "buyer-123",
    productName: "Vienna Premium",
    amount: 4500,
  }, "X6CV2", "Aurevien Store").toJSON();

  assert.deepEqual(card.components.map((component) => component.type), [10, 14, 10, 14, 10]);
  assert.equal(card.components[0].content, "## Aurevien Store — X6CV2");
  assert.equal(card.components[1].divider, true);
  assert.equal(card.components[3].divider, true);
  assert.equal(card.components[4].content, "-# Pierre Store • Purchase Log • ✅ VERIFIED");
});

test("/edit-pesan opens a Payment Log selector and a placeholder-guided template modal", async () => {
  let panel;
  const command = makeCommandInteraction("edit-pesan");
  command.memberPermissions = { has: (permission) => permission === PermissionFlagsBits.ManageGuild };
  command.reply = async (payload) => { panel = payload; };
  await handleSlashCommand(command);

  const panelData = panel.components[0].toJSON();
  const menu = panelData.components.find((component) => component.type === 1).components[0];
  assert.equal(panel.flags, MessageFlags.Ephemeral | MessageFlags.IsComponentsV2);
  assert.equal(menu.custom_id, "message-editor:select");
  assert.equal(menu.options[0].value, "payment-log");
  assert.match(panelData.components[0].content, /`\{user\}` mention buyer/);
  assert.match(panelData.components[0].content, /`\{amount\}` total rupiah/);

  let modal;
  await handleMessageEditorSelect({
    customId: "message-editor:select",
    values: ["payment-log"],
    guildId: command.guildId,
    memberPermissions: command.memberPermissions,
    showModal: async (value) => { modal = value.toJSON(); },
  });
  assert.equal(modal.custom_id, "message-editor:payment-log");
  assert.deepEqual(modal.components.map((row) => row.components[0].custom_id), ["title", "body", "footer"]);
  assert.match(modal.components[0].components[0].placeholder, /\{store\} — \{ticket\}/);
  assert.match(modal.components[1].components[0].placeholder, /\{user\}=mention buyer/);
  assert.match(modal.components[2].components[0].placeholder, /\{date\}=waktu persetujuan/);
});

test("Payment Log template editor saves placeholders and renders buyer mention for new logs", async () => {
  const guildId = "guild-payment-log-template";
  let response;
  await handleModal({
    customId: "message-editor:payment-log",
    guildId,
    guild: { emojis: { cache: new Map() } },
    memberPermissions: { has: (permission) => permission === PermissionFlagsBits.ManageGuild },
    fields: {
      getTextInputValue: (id) => ({
        title: "{store} | {ticket}",
        body: "Pembeli {user} membeli {product} seharga {amount}",
        footer: "Disetujui {date}",
      })[id],
    },
    deferReply: async (options) => assert.equal(options.flags, MessageFlags.Ephemeral),
    editReply: async (value) => { response = value; },
  });

  assert.match(response, /berhasil disimpan/);
  const templates = botStore.getGuild(guildId).paymentLogTemplates;
  assert.deepEqual(templates, {
    title: "{store} | {ticket}",
    body: "Pembeli {user} membeli {product} seharga {amount}",
    footer: "Disetujui {date}",
  });
  const card = buildPurchaseLogCard({
    buyerUserId: "buyer-55",
    productName: "Paket Vienna",
    amount: 5000,
    approvedAt: "2026-10-26T12:00:00.000Z",
  }, "TKT55", "Toko Contoh", templates).toJSON();
  const text = card.components.filter((component) => component.type === 10)
    .map((component) => component.content).join("\n");
  assert.equal(card.components[0].content, "## Toko Contoh | TKT55");
  assert.match(text, /Pembeli <@buyer-55> membeli Paket Vienna seharga Rp\s*5\.000/);
  assert.match(text, /Disetujui 26\/10\/2026/);
});

test("custom emoji shortcodes resolve to Discord markup and unknown names are reported", async () => {
  const guild = {
    emojis: {
      cache: new Map([
        ["emoji-static", { id: "123456789012345678", name: "purn", animated: false }],
        ["emoji-animated", { id: "123456789012345679", name: "sparkle", animated: true }],
      ]),
    },
  };
  const resolved = await resolveEmojiShortcodes("Halo :purn: dan :sparkle: <:already:123456789012345680>", guild);
  assert.equal(
    resolved.text,
    "Halo <:purn:123456789012345678> dan <a:sparkle:123456789012345679> <:already:123456789012345680>",
  );
  assert.deepEqual(resolved.unresolved, []);
  assert.deepEqual((await resolveEmojiShortcodes("Tidak ada :unknown:", guild)).unresolved, [":unknown:"]);
});

test("custom emoji resolver fetches current guild emoji data when cache has no match", async () => {
  let fetchCount = 0;
  const guild = {
    id: "emoji-fetch-guild",
    emojis: {
      cache: new Map(),
      fetch: async () => {
        fetchCount += 1;
        const emoji = { id: "123456789012345678", name: "purn", animated: true };
        guild.emojis.cache.set(emoji.id, emoji);
        return guild.emojis.cache;
      },
    },
  };
  const result = await resolveEmojiShortcodes("Panel :purn:", guild);
  assert.equal(result.text, "Panel <a:purn:123456789012345678>");
  assert.deepEqual(result.unresolved, []);
  assert.equal(fetchCount, 1);
});

test("custom emoji resolver refreshes a non-empty current guild cache before giving up", async () => {
  let fetchCount = 0;
  const guild = {
    id: "emoji-refresh-guild",
    emojis: {
      cache: new Map([["old-emoji", { id: "old-emoji", name: "old", animated: false }]]),
      fetch: async () => {
        fetchCount += 1;
        const emoji = { id: "123456789012345684", name: "newemoji", animated: false };
        guild.emojis.cache.set(emoji.id, emoji);
        return guild.emojis.cache;
      },
    },
  };
  const result = await resolveEmojiShortcodes("Panel :newemoji:", guild);

  assert.equal(result.text, "Panel <:newemoji:123456789012345684>");
  assert.deepEqual(result.unresolved, []);
  assert.equal(fetchCount, 1);
});

test("custom emoji shortcodes resolve from another bot-accessible guild", async (t) => {
  const sourceGuild = {
    id: "external-emoji-source",
    emojis: {
      cache: new Map([["external-emoji", {
        id: "123456789012345682",
        name: "external",
        animated: true,
      }]]),
    },
  };
  client.guilds.cache.set(sourceGuild.id, sourceGuild);
  t.after(() => client.guilds.cache.delete(sourceGuild.id));

  const result = await resolveEmojiShortcodes(":external: hello", {
    id: "emoji-destination",
    emojis: { cache: new Map() },
  });

  assert.equal(result.text, "<a:external:123456789012345682> hello");
  assert.deepEqual(result.unresolved, []);
});

test("custom emoji resolver fetches uncached emoji from another bot-accessible guild", async (t) => {
  let fetchCount = 0;
  const externalEmoji = { id: "123456789012345683", name: "external", animated: false };
  const sourceGuild = {
    id: "uncached-external-emoji-source",
    emojis: {
      cache: new Map(),
      fetch: async () => {
        fetchCount += 1;
        return new Map([[externalEmoji.id, externalEmoji]]);
      },
    },
  };
  client.guilds.cache.set(sourceGuild.id, sourceGuild);
  t.after(() => client.guilds.cache.delete(sourceGuild.id));

  const result = await resolveEmojiShortcodes(":external: hello", {
    id: "emoji-destination",
    emojis: { cache: new Map() },
  });

  assert.equal(result.text, "<:external:123456789012345683> hello");
  assert.deepEqual(result.unresolved, []);
  assert.equal(fetchCount, 1);
});

test("/qrist keeps the manual Purchase invoice form enabled", async (t) => {
  const previousQrisImageUrl = config.qrisImageUrl;
  config.qrisImageUrl = "https://cdn.example/qris.png";
  t.after(() => { config.qrisImageUrl = previousQrisImageUrl; });

  let modal;
  const channel = {
    id: "general-channel",
    type: ChannelType.GuildText,
    permissionsFor: () => ({ has: () => true }),
  };
  await handleSlashCommand({
    commandName: "qrist",
    guildId: "guild-manual-payment",
    guild: { members: { me: {} } },
    channel,
    memberPermissions: { has: (permission) => permission === PermissionFlagsBits.ManageGuild },
    inGuild: () => true,
    showModal: async (value) => { modal = value.toJSON(); },
  });
  assert.equal(modal.title, "Buat Tagihan QRIS");
  assert.deepEqual(modal.components.map((row) => row.components[0].custom_id), ["product", "price"]);
  assert.equal(modal.components[1].components[0].label, "Harga (angka saja, tanpa Rp/titik)");
  assert.equal(modal.components[1].components[0].max_length, 16);
});

test("/qrist creates a pending invoice that cannot become paid without admin approval", async (t) => {
  const oldConfig = {
    qrisImageUrl: config.qrisImageUrl,
    paymentLogImageUrl: config.paymentLogImageUrl,
    paymentLogStoreName: config.paymentLogStoreName,
  };
  const previousAdminRoleId = config.adminRoleId;
  config.adminRoleId = "ticket-admin-role";
  t.after(() => { config.adminRoleId = previousAdminRoleId; });
  const previousFetch = global.fetch;
  const paymentLogChannelId = "purchase-log-test";
  config.qrisImageUrl = "https://cdn.example/manual-qris.png";
  config.paymentLogImageUrl = "https://cdn.discordapp.com/attachments/123/456/purchase-log.png";
  config.paymentLogStoreName = ":sparkle: Store";
  await botStore.updateGuild("manual-payment-guild", {
    purchaseLogChannelId: paymentLogChannelId,
    ticketAdminRoleId: "ticket-admin",
    ticketMemberRoleId: "ticket-member",
  });
  global.fetch = async () => new Response(
    Uint8Array.from([137, 80, 78, 71]),
    { headers: { "content-type": "image/png" } },
  );
  t.after(() => {
    Object.assign(config, oldConfig);
    global.fetch = previousFetch;
  });

  const logChannel = {
    id: paymentLogChannelId,
    type: ChannelType.GuildText,
    permissionsFor: () => ({ has: () => true }),
    messages: { fetch: async () => new Map() },
    sent: [],
    send: async (payload) => {
      logChannel.payload = payload;
      logChannel.sent.push(payload);
      return { id: "purchase-log-message" };
    },
  };
  const paymentMessage = {
    id: "manual-payment-message-1",
    edit: async (payload) => { paymentMessage.edited = payload; },
    reply: async (payload) => {
      paymentMessage.replyPayload = payload;
      return { id: "payment-success-reply" };
    },
  };
  const reviewMessage = {
    id: "manual-payment-message-2",
    edit: async (payload) => { reviewMessage.edited = payload; },
  };
  const paymentTicket = {
    id: "general-payment-channel",
    name: "purchase-kaneki-x6cv1",
    topic: `vienna-ticket:${JSON.stringify({
      version: 1,
      type: "order",
      creatorId: "invoice-buyer",
      adminRoleId: "ticket-admin",
      ticketId: "order-ticket-id",
      ticketNumber: "X6CV1",
    })}`,
    type: ChannelType.GuildText,
    permissionsFor: () => ({ has: () => true }),
    messages: {
      fetch: async (query) => {
        if (query?.limit) return new Map();
        return ({
          "manual-payment-message-1": paymentMessage,
          "manual-payment-message-2": reviewMessage,
        })[query] || null;
      },
    },
    sent: [],
    send: async (payload) => {
      paymentTicket.sent.push(payload);
      paymentTicket.payload = payload;
      return { id: `manual-payment-message-${paymentTicket.sent.length}` };
    },
  };
  const guild = {
    id: "manual-payment-guild",
    emojis: {
      cache: new Map([["external-emoji", {
        id: "123456789012345678",
        name: "sparkle",
        animated: true,
      }]]),
    },
    members: { me: { permissions: { has: () => true } } },
    unavailableTicketChannelId: null,
    unavailableTicketFetches: 0,
    channels: {
      fetch: async (id) => {
        if (id === guild.unavailableTicketChannelId) {
          guild.unavailableTicketFetches += 1;
          const error = new Error("Unknown Channel");
          error.code = 10003;
          throw error;
        }
        return ({
          [paymentTicket.id]: paymentTicket,
          [logChannel.id]: logChannel,
        })[id] || null;
      },
    },
  };
  const interaction = {
    customId: `qrist-submit:${paymentTicket.id}`,
    guildId: guild.id,
    guild,
    channel: paymentTicket,
    channelId: paymentTicket.id,
    user: { id: "invoice-admin" },
    memberPermissions: { has: (permission) => permission === PermissionFlagsBits.ManageGuild },
    fields: {
      getTextInputValue: (field) => ({
        product: "Test :sparkle: item",
        price: "4500",
      })[field],
    },
    reply: async (payload) => { interaction.replyPayload = payload; },
    deferReply: async () => { interaction.deferred = true; },
    editReply: async (payload) => { interaction.replyPayload = payload; },
  };
  await handleModal(interaction);
  assert.match(interaction.replyPayload.content, /Tagihan QRIS dibuat/);
  const invoice = paymentTicket.payload.components[0].toJSON();
  assert.equal(invoice.components.some((component) => component.type === 12), true);
  const proofButton = invoice.components.find((component) => component.type === 1)
    .components.find((component) => component.custom_id?.startsWith("payment:proof:"));
  assert.equal(proofButton.label, "Submit Payment Proof");
  assert.match(invoice.components.filter((component) => component.type === 10)
    .map((component) => component.content).join("\n"), /Pending/);
  const invoiceText = invoice.components.filter((component) => component.type === 10)
    .map((component) => component.content).join("\n");
  assert.match(invoiceText, /Rp\s*4\.500/);
  assert.match(invoiceText, /Ticket:\*\*\n```ansi\n\u001b\[33mX6CV1\u001b\[0m\n```/);
  assert.match(invoiceText, /Test <a:sparkle:123456789012345678> item/);

  const data = createStore(process.env.VIENNA_DATA_PATH);
  await data.load();
  const transactions = Object.values(data.getGuild(guild.id).paymentTransactions);
  assert.equal(transactions.length, 1);
  assert.equal(transactions[0].paymentStatus, "PENDING");
  assert.equal(transactions[0].ticketNumber, "X6CV1");
  assert.equal(transactions[0].buyerUserId, "invoice-buyer");
  assert.equal(transactions[0].orderTicketId, "order-ticket-id");
  assert.equal(transactions[0].amount, 4500);
  assert.equal(transactions[0].approvedBy, undefined);
  assert.equal(transactions[0].proofUploadExpiresAt, undefined);

  let proofPrompt;
  let adminProofReply;
  await handlePaymentComponents({
    customId: `payment:proof:${transactions[0].transactionId}`,
    guildId: guild.id,
    user: { id: "invoice-admin", bot: false },
    member: { roles: { cache: { has: (roleId) => roleId === "ticket-admin" } } },
    memberPermissions: { has: (permission) => permission === PermissionFlagsBits.ManageGuild },
    message: { id: "manual-payment-message-1" },
    reply: async (payload) => { adminProofReply = payload; },
  });
  assert.match(adminProofReply.content, /role Member ticket/);

  await handlePaymentComponents({
    customId: `payment:proof:${transactions[0].transactionId}`,
    guildId: guild.id,
    user: { id: "invoice-buyer", bot: false },
    member: { roles: { cache: { has: (roleId) => roleId === "ticket-member" } } },
    message: { id: "manual-payment-message-1" },
    reply: async (payload) => { proofPrompt = payload; },
  });
  assert.equal(proofPrompt.content, "Silahkan upload bukti pembayaran anda di sini.");
  assert.doesNotMatch(proofPrompt.content, /15 menit/);
  await data.load();
  const claimedTransaction = data.getGuild(guild.id).paymentTransactions[transactions[0].transactionId];
  assert.equal(claimedTransaction.buyerUserId, "invoice-buyer");

  await handlePaymentProofMessage({
    id: "buyer-proof-source-message",
    guild,
    guildId: guild.id,
    channel: paymentTicket,
    channelId: paymentTicket.id,
    author: { id: "invoice-buyer", bot: false },
    member: { roles: { cache: { has: (roleId) => roleId === "ticket-member" } } },
    attachments: new Map([["proof-image", {
      contentType: "image/png",
      size: 4,
      url: "https://cdn.discordapp.com/attachments/test/proof.png",
    }]]),
  });
  await data.load();
  const pendingTransaction = data.getGuild(guild.id).paymentTransactions[transactions[0].transactionId];
  assert.equal(pendingTransaction.paymentStatus, "PENDING VERIFICATION");
  assert.equal(pendingTransaction.reviewMessageId, "manual-payment-message-2");
  const reviewPayload = paymentTicket.sent[1];
  assert.equal(reviewPayload.flags, MessageFlags.IsComponentsV2);
  assert.equal(reviewPayload.files[0].name, pendingTransaction.paymentProof.filename);
  assert.match(JSON.stringify(reviewPayload.components[0].toJSON()), /Deny Payment/);
  assert.doesNotMatch(JSON.stringify(reviewPayload.components[0].toJSON()), /Approve Payment/);
  assert.equal(paymentTicket.sent[2], "Bukti pembayaran diteruskan kepada admin. Status tetap menunggu verifikasi manual.");

  let approvalResponse;
  await handleSlashCommand({
    commandName: "acc",
    guildId: guild.id,
    guild,
    channel: paymentTicket,
    channelId: paymentTicket.id,
    inGuild: () => true,
    options: { getSubcommand: () => "payment" },
    memberPermissions: { has: (permission) => permission === PermissionFlagsBits.ManageGuild },
    user: { id: "invoice-admin" },
    deferReply: async () => {},
    editReply: async (payload) => { approvalResponse = payload; },
  });
  await data.load();
  const approvedTransaction = data.getGuild(guild.id).paymentTransactions[transactions[0].transactionId];
  assert.equal(approvedTransaction.paymentStatus, "PAID");
  assert.equal(reviewMessage.edited.components[0].toJSON().components[0].content.includes("APPROVED"), true);
  assert.equal(reviewMessage.edited.files[0].name, approvedTransaction.paymentProof.filename);
  assert.ok(Buffer.isBuffer(reviewMessage.edited.files[0].attachment));
  assert.equal(paymentMessage.edited.components[0].toJSON().components[0].content.includes("PAYMENT CONFIRMED"), true);
  assert.match(paymentMessage.replyPayload.content, /Pembayaran Berhasil/);
  assert.match(paymentMessage.replyPayload.content, /berbelanja di Aurevien Empire/);
  assert.doesNotMatch(paymentMessage.replyPayload.content, /BloomStore/);
  assert.equal(logChannel.payload.flags, MessageFlags.IsComponentsV2);
  const purchaseLog = logChannel.payload.components[0].toJSON();
  assert.equal(purchaseLog.components[0].content, "## <a:sparkle:123456789012345678> Store — X6CV1");
  assert.equal(purchaseLog.components[1].type, 14);
  assert.match(purchaseLog.components[2].content, /<@invoice-buyer>/);
  assert.match(purchaseLog.components[2].content, /Test <a:sparkle:123456789012345678> item/);
  assert.match(purchaseLog.components[2].content, /Rp\s*4\.500/);
  assert.equal(purchaseLog.components[3].type, 12);
  const purchaseLogImageUrl = purchaseLog.components[3].items[0].media.url;
  assert.match(purchaseLogImageUrl, /^attachment:\/\/vienna-/);
  assert.equal(logChannel.payload.files[0].name, purchaseLogImageUrl.slice("attachment://".length));
  assert.ok(Buffer.isBuffer(logChannel.payload.files[0].attachment));
  assert.equal(purchaseLog.components[4].type, 14);
  assert.equal(purchaseLog.components[5].content, "-# Pierre Store • Purchase Log • ✅ VERIFIED");
  assert.equal(logChannel.payload.files[0].name, purchaseLogImageUrl.slice("attachment://".length));
  assert.match(approvalResponse, /purchase log/);

  const missingTicket = {
    id: "deleted-ticket-channel",
    type: ChannelType.GuildText,
    permissionsFor: () => ({ has: () => true }),
    sent: [],
    messages: {
      fetch: async (query) => {
        if (query?.limit) return new Map();
        return ({
          "deleted-ticket-payment-message": missingTicket.paymentMessage,
          "deleted-ticket-review-message": missingTicket.reviewMessage,
        })[query] || null;
      },
    },
    send: async (payload) => {
      missingTicket.sent.push(payload);
      return { id: `deleted-ticket-message-${missingTicket.sent.length}` };
    },
  };
  missingTicket.paymentMessage = {
    id: "deleted-ticket-payment-message",
    edit: async (payload) => { missingTicket.paymentMessage.edited = payload; },
    reply: async (payload) => {
      missingTicket.paymentMessage.replyPayload = payload;
      return { id: "deleted-ticket-payment-reply" };
    },
  };
  missingTicket.reviewMessage = {
    id: "deleted-ticket-review-message",
    edit: async (payload) => { missingTicket.reviewMessage.edited = payload; },
  };
  guild.channels.fetch = async (id) => {
    if (id === guild.unavailableTicketChannelId) {
      guild.unavailableTicketFetches += 1;
      const error = new Error("Unknown Channel");
      error.code = 10003;
      throw error;
    }
    return ({
      [paymentTicket.id]: paymentTicket,
      [missingTicket.id]: missingTicket,
      [logChannel.id]: logChannel,
    })[id] || null;
  };
  await handleModal({
    customId: `qrist-submit:${missingTicket.id}`,
    guildId: guild.id,
    guild,
    channel: missingTicket,
    channelId: missingTicket.id,
    user: { id: "invoice-admin" },
    memberPermissions: { has: (permission) => permission === PermissionFlagsBits.ManageGuild },
    fields: { getTextInputValue: (field) => ({ product: "Deleted ticket order", price: "9500" })[field] },
    reply: async () => {},
    deferReply: async () => {},
    editReply: async () => {},
  });
  await data.load();
  const secondTransaction = Object.values(data.getGuild(guild.id).paymentTransactions)
    .find((transaction) => transaction.ticketChannelId === missingTicket.id);
  await handlePaymentComponents({
    customId: `payment:proof:${secondTransaction.transactionId}`,
    guildId: guild.id,
    user: { id: "deleted-ticket-buyer", bot: false },
    member: { roles: { cache: { has: (roleId) => roleId === "ticket-member" } } },
    message: { id: secondTransaction.discordPaymentMessageId },
    reply: async () => {},
  });
  await handlePaymentProofMessage({
    id: "deleted-ticket-proof-source",
    guild,
    guildId: guild.id,
    channel: missingTicket,
    channelId: missingTicket.id,
    author: { id: "deleted-ticket-buyer", bot: false },
    member: { roles: { cache: { has: (roleId) => roleId === "ticket-member" } } },
    attachments: new Map([["proof-image", {
      contentType: "image/png",
      size: 4,
      url: "https://cdn.discordapp.com/attachments/test/deleted-ticket-proof.png",
    }]]),
  });
  guild.unavailableTicketChannelId = missingTicket.id;
  let deletedTicketApproval;
  await handleSlashCommand({
    commandName: "acc",
    guildId: guild.id,
    guild,
    channel: missingTicket,
    channelId: missingTicket.id,
    inGuild: () => true,
    options: { getSubcommand: () => "payment" },
    memberPermissions: { has: (permission) => permission === PermissionFlagsBits.ManageGuild },
    user: { id: "invoice-admin" },
    deferReply: async () => {},
    editReply: async (payload) => { deletedTicketApproval = payload; },
  });
  await data.load();
  const unavailableTransaction = data.getGuild(guild.id).paymentTransactions[secondTransaction.transactionId];
  assert.equal(unavailableTransaction.ticketChannelUnavailable, true);
  assert.equal(unavailableTransaction.paymentStatus, "PAID");
  assert.equal(unavailableTransaction.purchaseLogSent, true);
  assert.equal(guild.unavailableTicketFetches, 1);
  assert.match(deletedTicketApproval, /Channel ticket sudah tidak tersedia/);
  const logCountAfterApproval = logChannel.sent.length;
  await recoverPaymentTransactions(guild);
  await data.load();
  assert.equal(guild.unavailableTicketFetches, 1);
  assert.equal(logChannel.sent.length, logCountAfterApproval);
});

test("failed QRIS invoice creation is rolled back and can be retried", async (t) => {
  const previousFetch = global.fetch;
  const previousQrisImageUrl = config.qrisImageUrl;
  const previousConsoleError = console.error;
  const png = createCanvas(1, 1).toBuffer("image/png");
  global.fetch = async () => new Response(png, { headers: { "content-type": "image/png" } });
  config.qrisImageUrl = "https://cdn.example/qris-retry-test.png";
  t.after(() => {
    global.fetch = previousFetch;
    config.qrisImageUrl = previousQrisImageUrl;
    console.error = previousConsoleError;
  });
  console.error = () => {};

  let shouldFail = true;
  let sendCount = 0;
  const channel = {
    id: "qris-retry-channel",
    type: ChannelType.GuildText,
    permissionsFor: () => ({ has: () => true }),
    send: async () => {
      sendCount += 1;
      if (shouldFail) throw new Error("simulated Discord send failure");
      return { id: "qris-retry-invoice-message" };
    },
  };
  const guild = {
    id: "guild-qris-retry",
    members: { me: {} },
  };
  let reply;
  const interaction = {
    customId: `qrist-submit:${channel.id}`,
    guildId: guild.id,
    guild,
    channel,
    channelId: channel.id,
    user: { id: "qris-admin" },
    memberPermissions: { has: (permission) => permission === PermissionFlagsBits.ManageGuild },
    fields: { getTextInputValue: (field) => ({ product: "Retry Item", price: "12000" })[field] },
    reply: async (payload) => { reply = payload; },
    deferReply: async () => {},
    editReply: async (payload) => { reply = payload; },
  };

  await handleModal(interaction);
  assert.match(reply.content, /Tagihan QRIS gagal dibuat/);
  assert.deepEqual(botStore.getGuild(guild.id).paymentTransactions || {}, {});

  shouldFail = false;
  await handleModal(interaction);
  assert.match(reply.content, /Tagihan QRIS dibuat/);
  assert.equal(sendCount, 2);
  const transactions = Object.values(botStore.getGuild(guild.id).paymentTransactions);
  assert.equal(transactions.length, 1);
  assert.equal(transactions[0].discordPaymentMessageId, "qris-retry-invoice-message");
});

test("QRIS allows new general-channel invoices and retries after denial, but blocks active duplicates", async (t) => {
  const previousFetch = global.fetch;
  const previousQrisImageUrl = config.qrisImageUrl;
  const png = createCanvas(1, 1).toBuffer("image/png");
  global.fetch = async () => new Response(png, { headers: { "content-type": "image/png" } });
  config.qrisImageUrl = "https://cdn.example/qris-duplicate-test.png";
  t.after(() => {
    global.fetch = previousFetch;
    config.qrisImageUrl = previousQrisImageUrl;
  });

  const scenarios = [
    { name: "general-paid", status: "PAID", purchase: false, allowed: true },
    { name: "general-denied", status: "DENIED", purchase: false, allowed: true },
    { name: "general-pending", status: "PENDING", purchase: false, allowed: false },
    { name: "purchase-denied", status: "DENIED", purchase: true, allowed: true },
    { name: "purchase-paid", status: "PAID", purchase: true, allowed: false },
  ];
  let sendCount = 0;
  for (const scenario of scenarios) {
    const guildId = `guild-qris-${scenario.name}`;
    const channelId = `channel-qris-${scenario.name}`;
    const ticketId = `ticket-qris-${scenario.name}`;
    const channel = {
      id: channelId,
      name: scenario.purchase ? "purchase-test-x6cv1" : channelId,
      topic: scenario.purchase
        ? `vienna-ticket:${JSON.stringify({
          version: 1,
          type: "order",
          creatorId: "buyer",
          adminRoleId: "ticket-admin",
          ticketId,
          ticketNumber: "X6CV1",
        })}`
        : null,
      type: ChannelType.GuildText,
      permissionsFor: () => ({ has: () => true }),
      send: async () => {
        sendCount += 1;
        return { id: `invoice-${scenario.name}` };
      },
    };
    const orderTicketId = scenario.purchase ? ticketId : channelId;
    await botStore.updateGuild(guildId, {
      paymentTransactions: {
        previous: { transactionId: "previous", orderTicketId, paymentStatus: scenario.status },
      },
    });
    let reply;
    await handleModal({
      customId: `qrist-submit:${channelId}`,
      guildId,
      guild: { id: guildId, members: { me: {} } },
      channel,
      channelId,
      user: { id: "qris-admin" },
      memberPermissions: { has: (permission) => permission === PermissionFlagsBits.ManageGuild },
      fields: { getTextInputValue: (field) => ({ product: "Next Item", price: "15000" })[field] },
      reply: async (payload) => { reply = payload; },
      deferReply: async () => {},
      editReply: async (payload) => { reply = payload; },
    });
    assert.equal(/Tagihan QRIS dibuat/.test(reply.content), scenario.allowed, scenario.name);
  }
  assert.equal(sendCount, 3);
});

test("moderation commands save warning cases and allow listing and clearing them", async () => {
  const targetUser = {
    id: "moderation-target-1234",
    bot: false,
    send: async () => {},
    toString: () => `<@moderation-target-1234>`,
  };
  const targetMember = { id: targetUser.id };
  const guild = {
    id: "guild-moderation-warnings",
    name: "Moderation Test",
    emojis: {
      cache: new Map([
        ["moderation-shield", { id: "123456789012345690", name: "shield", animated: false }],
        ["moderation-check", { id: "123456789012345691", name: "check", animated: true }],
      ]),
    },
    members: {
      fetch: async (id) => (id === targetUser.id ? targetMember : null),
      me: { permissions: { has: () => true } },
    },
  };
  const permissionSet = {
    has: (permission) => permission === PermissionFlagsBits.ManageMessages
      || permission === PermissionFlagsBits.ManageGuild,
  };
  const makeInteraction = (commandName, values) => {
    const interaction = {
      commandName,
      guildId: guild.id,
      guild,
      user: { id: "moderator-1234" },
      memberPermissions: permissionSet,
      inGuild: () => true,
      options: {
        getUser: () => targetUser,
        getString: (name) => values[name] ?? null,
        getInteger: (name) => values[name] ?? null,
      },
      reply: async (payload) => { interaction.replyPayload = payload; },
      deferReply: async (payload) => { interaction.deferredPayload = payload; },
      editReply: async (payload) => { interaction.editPayload = payload; },
    };
    return interaction;
  };

  const warn = makeInteraction("warn", { alasan: "Uji :shield: moderation warning" });
  await handleSlashCommand(warn);
  assert.match(warn.editPayload, /WARN berhasil/);
  assert.match(warn.editPayload, /Case #1/);

  const warnings = makeInteraction("warnings", {});
  await handleSlashCommand(warnings);
  assert.match(warnings.replyPayload.content, /Uji <:shield:123456789012345690> moderation warning/);

  const modlogs = makeInteraction("modlogs", { jumlah: 10 });
  await handleSlashCommand(modlogs);
  assert.match(modlogs.replyPayload.content, /#1 WARN/);

  const caseDetails = makeInteraction("case", { id: 1 });
  await handleSlashCommand(caseDetails);
  assert.match(caseDetails.replyPayload.content, /Case #1 • WARN/);

  const clear = makeInteraction("clear-warnings", { alasan: "Sudah :check: ditinjau" });
  await handleSlashCommand(clear);
  assert.match(clear.editPayload, /1 warning aktif/);

  const data = createStore(process.env.VIENNA_DATA_PATH);
  await data.load();
  const cases = data.getGuild(guild.id).moderationCases;
  assert.equal(cases.length, 2);
  assert.equal(cases[0].action, "warn");
  assert.match(cases[0].reason, /<:shield:123456789012345690>/);
  assert.equal(cases[0].warningActive, false);
  assert.equal(cases[0].warningClearedBy, "moderator-1234");
  assert.equal(cases[1].action, "clear-warnings");
  assert.match(cases[1].reason, /<a:check:123456789012345691>/);
});

test("AutoMod deletes invite links, records a warning case, and ignores moderator messages", async () => {
  const guildId = "guild-moderation-automod";
  let deleted = 0;
  let memberFetches = 0;
  const member = {
    id: "automod-target-1234",
    permissions: { has: () => false },
    roles: { cache: { has: () => false } },
  };
  const guild = {
    id: guildId,
    members: {
      me: { permissions: { has: () => true } },
      fetch: async () => { memberFetches += 1; return member; },
    },
  };
  const message = {
    guild,
    author: { id: member.id, bot: false },
    content: "Join https://discord.gg/abc123",
    mentions: { users: { size: 0 }, roles: { size: 0 } },
    delete: async () => { deleted += 1; },
  };

  await handleAutoModerationMessage(message);
  assert.equal(deleted, 1);
  assert.equal(memberFetches, 1);

  const moderatorMessage = {
    ...message,
    author: { id: "moderator-automod-1234", bot: false },
    member: {
      permissions: { has: (permission) => permission === PermissionFlagsBits.ManageMessages },
      roles: { cache: { has: () => false } },
    },
    delete: async () => { deleted += 1; },
  };
  await handleAutoModerationMessage(moderatorMessage);
  assert.equal(deleted, 1);

  const data = createStore(process.env.VIENNA_DATA_PATH);
  await data.load();
  const record = data.getGuild(guildId).moderationCases[0];
  assert.equal(record.rule, "invite");
  assert.equal(record.action, "warn");
  assert.equal(record.source, "automod");
  assert.equal(record.warningActive, true);
});

test("AutoMod detects spam, notifies once per event, and logs activity details", async (t) => {
  const guildId = "guild-moderation-mention-spam";
  let deleted = 0;
  const notices = [];
  const activityLogs = [];
  let notificationDelete;
  let notificationDeleteDelay;
  const realSetTimeout = global.setTimeout;
  global.setTimeout = (callback, delay) => {
    notificationDelete = callback;
    notificationDeleteDelay = delay;
    return { unref() {} };
  };
  t.after(() => { global.setTimeout = realSetTimeout; });
  const member = {
    id: "mention-spammer-1234",
    permissions: { has: () => false },
    roles: { cache: { has: () => false } },
  };
  const logChannel = {
    id: "moderation-activity-log",
    type: ChannelType.GuildText,
    permissionsFor: () => ({ has: () => true }),
    send: async (payload) => { activityLogs.push(payload); },
  };
  const guild = {
    id: guildId,
    members: {
      me: { permissions: { has: () => true } },
      fetch: async () => member,
    },
    channels: {
      fetch: async () => logChannel,
    },
  };
  const chatChannel = {
    id: "spam-chat-channel",
    send: async (payload) => {
      notices.push(payload);
      return { id: "spam-notification", delete: async () => { notices.push("deleted"); } };
    },
  };
  const normalChannel = { id: "normal-chat-channel" };
  const configureLog = {
    commandName: "set-modlog",
    guildId,
    guild,
    inGuild: () => true,
    memberPermissions: { has: (permission) => permission === PermissionFlagsBits.ManageGuild },
    options: { getChannel: () => logChannel },
    reply: async () => {},
  };
  await handleSlashCommand(configureLog);
  const makeMessage = (content, channel = chatChannel) => ({
    guild,
    channel,
    channelId: channel.id,
    author: {
      id: member.id,
      bot: false,
      send: async (contentMessage) => { notices.push(contentMessage); },
    },
    member,
    content,
    delete: async () => { deleted += 1; },
  });

  for (let index = 0; index < 3; index += 1) {
    await handleAutoModerationMessage(makeMessage("pesan normal", normalChannel));
  }
  assert.equal(deleted, 0);

  await handleAutoModerationMessage(makeMessage("<@12345678901234567> ".repeat(5), {
    ...chatChannel,
    id: "mention-test-channel",
  }));
  assert.equal(deleted, 1);

  for (let index = 0; index < 3; index += 1) {
    await handleAutoModerationMessage(makeMessage("pesan bertubi-tubi"));
  }
  assert.equal(deleted, 1);
  await handleAutoModerationMessage(makeMessage("pesan bertubi-tubi"));
  assert.equal(deleted, 2);
  const publicNotices = notices.filter((notice) => typeof notice === "object");
  assert.equal(publicNotices.length, 1);
  assert.equal(publicNotices[0].content, `<@${member.id}> Jangan spam chat ya sayang🥰`);
  assert.deepEqual(publicNotices[0].allowedMentions, { users: [member.id], parse: [] });
  assert.equal(notificationDeleteDelay, 5000);
  const spamLogs = activityLogs.filter((log) => (
    log.embeds[0].data.fields.some((field) => field.name === "Jumlah pesan")
  ));
  assert.equal(spamLogs.length, 1);
  const logFields = spamLogs[0].embeds[0].data.fields;
  assert.equal(logFields.find((field) => field.name === "Jumlah pesan").value, "4");
  assert.equal(logFields.find((field) => field.name === "Channel asal").value, `<#${chatChannel.id}>`);
  await notificationDelete();
  assert.ok(notices.includes("deleted"));

  await handleAutoModerationMessage(makeMessage("pesan tambahan pada event sama"));
  assert.equal(deleted, 3);
  assert.equal(activityLogs.filter((log) => (
    log.embeds[0].data.fields.some((field) => field.name === "Jumlah pesan")
  )).length, 1);

  const data = createStore(process.env.VIENNA_DATA_PATH);
  await data.load();
  const cases = data.getGuild(guildId).moderationCases;
  assert.deepEqual(cases.map((entry) => entry.rule), ["mention", "spam"]);
  assert.equal(cases[1].activity.channelId, chatChannel.id);
  assert.equal(cases[1].activity.messageCount, 4);
});

test("moderation configuration persists AutoMod filters and per-rule punishments", async () => {
  const guildId = "guild-moderation-config";
  const makeConfigInteraction = (commandName, options) => {
    const interaction = {
      commandName,
      guildId,
      guild: { id: guildId },
      memberPermissions: { has: (permission) => permission === PermissionFlagsBits.ManageGuild },
      inGuild: () => true,
      options,
      reply: async (payload) => { interaction.replyPayload = payload; },
    };
    return interaction;
  };
  const configInteraction = makeConfigInteraction("mod-config", {
    getBoolean: (name) => ({
      anti_spam: false,
      anti_link: false,
      anti_mention: null,
      anti_invite: null,
    })[name],
  });
  await handleSlashCommand(configInteraction);
  assert.match(configInteraction.replyPayload.content, /Anti-link: \*\*Nonaktif\*\*/);

  const punishmentInteraction = makeConfigInteraction("set-punishment", {
    getString: (name) => ({ aturan: "spam", hukuman: "timeout" })[name],
    getInteger: () => 12,
  });
  await handleSlashCommand(punishmentInteraction);
  assert.match(punishmentInteraction.replyPayload.content, /timeout\*\* selama 12 menit/);

  const data = createStore(process.env.VIENNA_DATA_PATH);
  await data.load();
  const saved = data.getGuild(guildId);
  assert.equal(saved.moderationConfig.antiSpam, false);
  assert.equal(saved.moderationConfig.antiLink, false);
  assert.deepEqual(saved.moderationPunishments.spam, { action: "timeout", durationMinutes: 12 });
});

test("timeout checks bot permissions and moderator role hierarchy before acting", async () => {
  const guildId = "guild-moderation-timeout";
  let timeoutMilliseconds;
  const makeMember = (id, position, overrides = {}) => ({
    id,
    roles: {
      highest: {
        position,
        comparePositionTo(other) { return this.position - other.position; },
      },
    },
    ...overrides,
  });
  const actor = makeMember("timeout-moderator-1234", 5);
  const targetUser = { id: "timeout-target-12345", bot: false, toString: () => `<@${targetUser.id}>` };
  const target = makeMember(targetUser.id, 3, {
    moderatable: true,
    timeout: async (duration) => { timeoutMilliseconds = duration; },
  });
  const highRoleTarget = makeMember("timeout-target-highrole", 7, {
    moderatable: true,
    timeout: async () => assert.fail("target dengan role lebih tinggi tidak boleh di-timeout"),
  });
  const botMember = {
    permissions: { has: (permission) => permission === PermissionFlagsBits.ModerateMembers },
    roles: {
      highest: {
        position: 10,
        comparePositionTo(other) { return this.position - other.position; },
      },
    },
  };
  const guild = {
    id: guildId,
    ownerId: "server-owner",
    members: {
      me: botMember,
      fetch: async (id) => ({ [actor.id]: actor, [target.id]: target, [highRoleTarget.id]: highRoleTarget })[id] || null,
    },
  };
  const makeInteraction = (targetMember, userId = targetUser.id) => {
    const interaction = {
      commandName: "timeout",
      guildId,
      guild,
      user: { id: actor.id },
      memberPermissions: {
        has: (permission) => permission === PermissionFlagsBits.ModerateMembers
          || permission === PermissionFlagsBits.ManageGuild,
      },
      inGuild: () => true,
      options: {
        getUser: () => ({ ...targetUser, id: userId }),
        getString: () => "Pelanggaran aturan",
        getInteger: () => 15,
      },
      deferReply: async () => {},
      editReply: async (payload) => { interaction.editPayload = payload; },
    };
    return interaction;
  };

  await handleSlashCommand(makeInteraction(target));
  assert.equal(timeoutMilliseconds, 15 * 60 * 1000);

  const hierarchyInteraction = makeInteraction(highRoleTarget, highRoleTarget.id);
  await handleSlashCommand(hierarchyInteraction);
  assert.match(hierarchyInteraction.editPayload, /Role target harus lebih rendah/);
});

test("/pricelist previews Markdown and image before publishing with an ORDER link", async (t) => {
  await botStore.updateGuild("guild-pricelist", { orderChannelId: "order-channel" });

  let posted;
  let openedModal;
  let previewReply;
  let editedModal;
  let finalReply;
  const destination = {
    ...makeTextChannel(),
    id: "pricelist-destination",
    send: async (payload) => { posted = payload; },
  };
  const orderChannel = {
    ...makeTextChannel(),
    id: "order-channel",
  };
  const guild = {
    channels: {
      fetch: async (id) => ({
        "order-channel": orderChannel,
        "pricelist-destination": destination,
      })[id] || null,
    },
    emojis: {
      cache: new Map([["emoji-sparkle", { id: "123456789012345678", name: "sparkle", animated: true }]]),
    },
  };
  const command = {
    commandName: "pricelist",
    guildId: "guild-pricelist",
    guild,
    channel: destination,
    user: { id: "pricelist-admin" },
    memberPermissions: { has: (permission) => permission === PermissionFlagsBits.ManageGuild },
    inGuild: () => true,
    options: {},
    showModal: async (modal) => { openedModal = modal.toJSON(); },
  };

  await handleSlashCommand(command);
  assert.equal(openedModal.title, "Buat Pricelist");
  assert.deepEqual(
    openedModal.components.map((row) => row.components[0].custom_id),
    ["image", "description"],
  );
  assert.equal(openedModal.components[0].components[0].required, false);
  assert.equal(openedModal.components[1].components[0].required, true);
  const flowId = openedModal.custom_id.slice("pricelist-submit:".length);

  const submit = (description, image = "https://cdn.example/pricelist.png") => handleModal({
    customId: `pricelist-submit:${flowId}`,
    guildId: command.guildId,
    guild,
    user: command.user,
    fields: {
      getTextInputValue: (id) => ({
        image,
        description,
      })[id],
    },
    deferReply: async (options) => {
      assert.equal(options.flags, MessageFlags.Ephemeral | MessageFlags.IsComponentsV2);
    },
    editReply: async (payload) => { previewReply = payload; },
  });

  await submit("## Paket Premium\n- Harga: **Rp 50.000**\n- Bonus :sparkle:");
  const previewCard = previewReply.components[0].toJSON();
  const previewText = previewCard.components.find((component) => component.type === 10).content;
  assert.equal(previewReply.flags, MessageFlags.IsComponentsV2);
  assert.equal(previewCard.type, 17);
  assert.equal(previewCard.components[0].type, 12);
  assert.equal(previewCard.components[0].items[0].media.url, "https://cdn.example/pricelist.png");
  assert.match(previewText, /## Paket Premium\n- Harga: \*\*Rp 50\.000\*\*\n- Bonus <a:sparkle:123456789012345678>/);
  assert.match(previewCard.components.at(-1).content, /Powered by Vienna • Support Server/);
  const previewButtons = previewCard.components.filter((component) => component.type === 1);
  assert.deepEqual(previewButtons[0].components.map((button) => button.label), ["Edit", "Kirim", "Batal"]);
  assert.equal(previewButtons[1].components[0].style, 5);
  assert.equal(
    previewButtons[1].components[0].url,
    `https://discord.com/channels/${command.guildId}/${orderChannel.id}`,
  );

  await handlePricelistComponents({
    customId: previewButtons[0].components[0].custom_id,
    guildId: command.guildId,
    user: command.user,
    isButton: () => true,
    showModal: async (modal) => { editedModal = modal.toJSON(); },
  });
  assert.equal(editedModal.components[1].components[0].value, "## Paket Premium\n- Harga: **Rp 50.000**\n- Bonus <a:sparkle:123456789012345678>");

  await submit("## Paket Revisi\n*Detail terbaru*");
  const revisedCard = previewReply.components[0].toJSON();
  const revisedActions = revisedCard.components.find((component) => component.type === 1);
  await handlePricelistComponents({
    customId: revisedActions.components[1].custom_id,
    guildId: command.guildId,
    user: command.user,
    guild,
    isButton: () => true,
    deferUpdate: async () => {},
    editReply: async (payload) => { finalReply = payload; },
  });

  const publishedCard = posted.components[0].toJSON();
  assert.equal(posted.flags, MessageFlags.IsComponentsV2);
  assert.deepEqual(posted.allowedMentions, { parse: [] });
  assert.equal(publishedCard.components[0].type, 12);
  assert.equal(publishedCard.components[0].items[0].media.url, "https://cdn.example/pricelist.png");
  assert.match(publishedCard.components.find((component) => component.type === 10).content, /## Paket Revisi\n\*Detail terbaru\*/);
  const publishedOrderRow = publishedCard.components.find((component) => (
    component.type === 1 && component.components[0].style === 5
  ));
  assert.equal(publishedOrderRow.components[0].url, `https://discord.com/channels/${command.guildId}/${orderChannel.id}`);
  assert.match(publishedCard.components.at(-1).content, /Powered by Vienna • Support Server/);
  assert.match(JSON.stringify(finalReply.components[0].toJSON()), /Pricelist berhasil dikirim/);
});

test("reset verif removes the selected member's verification role and saved cooldown", async (t) => {
  const previousBannerUrl = config.verifyBannerUrl;
  const previousFetch = global.fetch;
  const imageBuffer = createCanvas(1, 1).toBuffer("image/png");
  global.fetch = async () => new Response(imageBuffer, { headers: { "content-type": "image/png" } });
  t.after(() => { global.fetch = previousFetch; });
  const channelId = "channel-verify";
  const roleId = "role-reset";
  const resetRoleId = "role-reset-authorized";
  await saveVerificationSettings("verification-reset-guild", { channelId, roleId, resetRoleId });
  config.verifyBannerUrl = "https://cdn.example/banner.png";

  const role = { id: "role-reset", editable: true, toString: () => "<@&role-reset>" };
  const accessRole = { id: "role-reset-authorized" };
  const roles = new Set();
  let nickname = null;
  const member = {
    id: "reset-target",
    nickname,
    user: { username: "ResetTarget" },
    roles: {
      cache: { has: (roleId) => roles.has(roleId) },
      add: async (value) => roles.add(value.id),
      remove: async (value) => roles.delete(value.id),
    },
    setNickname: async (value) => { nickname = value; },
  };
  const guild = {
    id: "verification-reset-guild",
    roles: { fetch: async (id) => id === role.id ? role : accessRole },
    members: {
      me: { permissions: { has: () => true } },
      fetch: async (id) => {
        if (id === "reset-admin") throw new Error("executor fetch should not be needed");
        return member;
      },
    },
  };
  const submit = {
    customId: "verify-submit:role-reset",
    guildId: guild.id,
    channelId: "channel-verify",
    channel: { send: async () => {} },
    guild,
    user: { id: member.id, displayAvatarURL: () => "https://cdn.example/user.png" },
    fields: { getTextInputValue: () => "Nama Pilihan" },
    deferReply: async () => {},
    editReply: async () => {},
  };

  try {
    await handleModal(submit);
    assert.equal(roles.has(role.id), true);
    assert.ok(JSON.parse(await fs.readFile(process.env.VIENNA_DATA_PATH, "utf8"))
      .guilds[guild.id].verificationMembers[member.id]);

    let response;
    const reset = makeCommandInteraction("reset", {
      getSubcommand: () => "verif",
      getUser: () => ({ id: member.id, toString: () => `<@${member.id}>` }),
    });
    reset.guildId = guild.id;
    reset.guild = guild;
    reset.member = { roles: [accessRole.id] };
    reset.user = { id: "reset-admin" };
    reset.deferReply = async (options) => assert.equal(options.flags, MessageFlags.Ephemeral);
    reset.editReply = async (content) => { response = content; };

    await handleSlashCommand(reset);

    assert.equal(roles.has(role.id), false);
    assert.equal(nickname, "Nama Pilihan", "reset must not change the member's nickname");
    assert.match(response, /role verifikasi dicabut/);
    assert.match(response, /data dan cooldown verifikasi dihapus/);
    const state = JSON.parse(await fs.readFile(process.env.VIENNA_DATA_PATH, "utf8"));
    assert.equal(state.guilds[guild.id].verificationMembers[member.id], undefined);
  } finally {
    config.verifyBannerUrl = previousBannerUrl;
  }
});

test("reset verif rejects callers without the configured access role", async (t) => {
  const previousAdminRoleId = config.adminRoleId;
  config.adminRoleId = "";
  t.after(() => { config.adminRoleId = previousAdminRoleId; });
  await saveVerificationSettings("verification-reset-denied-guild", {
    channelId: "channel-reset-denied",
    roleId: "role-reset",
    resetRoleId: "role-reset-authorized",
  });
  let response;
  const interaction = makeCommandInteraction("reset", {
    getSubcommand: () => "verif",
    getUser: () => ({ id: "reset-target", bot: false }),
  });
  interaction.guildId = "verification-reset-denied-guild";
  interaction.user = { id: "unprivileged" };
  interaction.memberPermissions = { has: () => false };
  interaction.guild = {
    roles: { fetch: async (id) => ({ id }) },
    members: {
      fetch: async (id) => ({
        id,
        roles: { cache: { has: () => false } },
        nickname: null,
        user: { username: "ResetTarget" },
        roles: { cache: { has: () => false }, remove: async () => {} },
      }),
    },
  };
  interaction.deferReply = async () => {};
  interaction.editReply = async (value) => { response = value; };

  await handleSlashCommand(interaction);
  assert.match(response, /tidak memiliki role yang diizinkan/);
});

test("reset verif reports when the allowed access role is not configured", async (t) => {
  const previousAdminRoleId = config.adminRoleId;
  config.adminRoleId = "";
  t.after(() => { config.adminRoleId = previousAdminRoleId; });
  await botStore.updateGuild("guild-test", {
    verificationRoleId: "verification-role",
    verificationResetRoleId: null,
  });
  let response;
  const interaction = makeCommandInteraction("reset", {
    getSubcommand: () => "verif",
    getUser: () => ({ id: "reset-target", bot: false }),
  });
  interaction.memberPermissions = { has: () => false };
  interaction.reply = async (value) => { response = value; };

  await handleSlashCommand(interaction);
  assert.match(response.content, /Role izin reset belum diatur/);
  assert.equal(response.flags, MessageFlags.Ephemeral);
});

test("reset verif rejects bot accounts as targets", async () => {
  await saveVerificationSettings("guild-test", {
    channelId: "channel-reset-bot-target",
    roleId: "role-reset-target",
    resetRoleId: "role-reset-authorized",
  });
  let response;
  const interaction = makeCommandInteraction("reset", {
    getSubcommand: () => "verif",
    getUser: () => ({ id: "bot-target", bot: true }),
  });
  interaction.reply = async (value) => { response = value; };

  await handleSlashCommand(interaction);
  assert.match(response.content, /akun bot tidak dapat di-reset/);
  assert.equal(response.flags, MessageFlags.Ephemeral);
});

test("welcome command saves a channel and optional title and description", async () => {
  const channel = makeTextChannel();
  const interaction = makeCommandInteraction("set", {
    getChannel: () => channel,
    getSubcommand: () => "welcome",
    getString: (name) => ({
      judul: ":welcome: Halo {user}",
      deskripsi: "Selamat datang :sparkle:!",
    })[name] || null,
  });
  interaction.guild = {
    emojis: {
      cache: new Map([
        ["emoji-welcome", { id: "123456789012345678", name: "welcome", animated: false }],
        ["emoji-sparkle", { id: "123456789012345679", name: "sparkle", animated: true }],
      ]),
    },
  };
  interaction.memberPermissions = { has: (permission) => permission === PermissionFlagsBits.ManageGuild };

  interaction.deferReply = async () => {};
  interaction.editReply = async (response) => assert.match(response.content, /welcome disimpan/);
  await handleSlashCommand(interaction);

  const state = JSON.parse(await fs.readFile(process.env.VIENNA_DATA_PATH, "utf8"));
  assert.equal(state.guilds["guild-test"].welcomeChannelId, "channel-1");
  assert.equal(state.guilds["guild-test"].welcomeTitle, "<:welcome:123456789012345678> Halo {user}");
  assert.equal(state.guilds["guild-test"].welcomeDescription, "Selamat datang <a:sparkle:123456789012345679>!");
});

test("welcome command responds when a shortcode cannot be resolved", async () => {
  const guildId = "guild-unknown-emoji";
  let response;
  const interaction = makeCommandInteraction("set", {
    getChannel: () => makeTextChannel(),
    getSubcommand: () => "welcome",
    getString: (name) => ({ judul: ":notinstalled:", deskripsi: "Welcome" })[name] || null,
  });
  interaction.guildId = guildId;
  interaction.guild = { id: guildId, emojis: { cache: new Map() } };
  interaction.memberPermissions = { has: (permission) => permission === PermissionFlagsBits.ManageGuild };
  interaction.deferReply = async (options) => assert.equal(options.flags, MessageFlags.Ephemeral);
  interaction.editReply = async (payload) => { response = payload; };

  await handleSlashCommand(interaction);

  assert.match(response.content, /notinstalled/);
  assert.equal(response.flags, MessageFlags.Ephemeral);
  assert.equal(botStore.getGuild(guildId).welcomeChannelId, undefined);
});

test("set order saves the channel used by pricelist buttons", async () => {
  const channel = { ...makeTextChannel(), id: "saved-order-channel" };
  const interaction = makeCommandInteraction("set", {
    getSubcommand: () => "order",
    getChannel: () => channel,
  });
  interaction.memberPermissions = { has: (permission) => permission === PermissionFlagsBits.ManageGuild };
  let response;
  interaction.reply = async (payload) => { response = payload; };

  await handleSlashCommand(interaction);

  assert.match(response.content, /Channel tujuan tombol ORDER disimpan/);
  assert.equal(botStore.getGuild(interaction.guildId).orderChannelId, channel.id);
});

test("set ticket saves its configuration, posts a panel, and creates private tickets", async (t) => {
  const previousAdminRoleId = config.adminRoleId;
  config.adminRoleId = "ticket-admin-role";
  t.after(() => { config.adminRoleId = previousAdminRoleId; });
  const originalFetch = global.fetch;
  const png = createCanvas(1, 1).toBuffer("image/png");
  global.fetch = async () => new Response(png, { headers: { "content-type": "image/png" } });
  t.after(() => { global.fetch = originalFetch; });
  const oldTicketBannerUrl = config.ticketBannerUrl;
  config.ticketBannerUrl = "https://cdn.example/ticket-banner.png";
  const panelMessages = [];
  const userDms = [];
  let scheduledDelete;
  const originalSetTimeout = global.setTimeout;
  global.setTimeout = (callback, delay, ...args) => {
    if (delay === 5000) {
      scheduledDelete = callback;
      return { unref() {} };
    }
    return originalSetTimeout(callback, delay, ...args);
  };
  t.after(() => {
    global.setTimeout = originalSetTimeout;
    config.ticketBannerUrl = oldTicketBannerUrl;
  });

  const panelChannel = {
    ...makeTextChannel(),
    send: async (payload) => {
      if (payload.components?.[0]?.toJSON) {
        const card = payload.components[0].toJSON();
        const panelId = card.components
          .find((component) => component.type === 1)
          .components[0].custom_id.split(":")[2];
        assert.equal(botStore.getGuild("guild-test").ticketPanelId, panelId);
      }
      const sentMessage = {
        id: `ticket-panel-${panelMessages.length + 1}`,
        payload,
        delete: async () => { sentMessage.deleted = true; },
      };
      panelMessages.push(sentMessage);
      return sentMessage;
    },
    permissionsFor: () => ({
      has: (permission) => [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.EmbedLinks,
        PermissionFlagsBits.AttachFiles,
      ].includes(permission),
    }),
  };
  const paymentLogChannel = {
    ...makeTextChannel(),
    id: "ticket-payment-log-channel",
    permissionsFor: () => ({
      has: (permission) => [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
      ].includes(permission),
    }),
  };
  const orderCategory = { id: "ticket-order-category", type: ChannelType.GuildCategory };
  const reportCategory = { id: "ticket-report-category", type: ChannelType.GuildCategory };
  const askCategory = { id: "ticket-ask-category", type: ChannelType.GuildCategory };
  const adminRole = { id: "ticket-admin-role" };
  const memberRole = { id: "ticket-member-role" };
  const channels = new Map([
    [panelChannel.id, panelChannel],
    [paymentLogChannel.id, paymentLogChannel],
    [orderCategory.id, orderCategory],
    [reportCategory.id, reportCategory],
    [askCategory.id, askCategory],
  ]);
  let panelPayload;
  let createdChannel;
  let createCount = 0;
  const guild = {
    id: "guild-test",
    emojis: {
      cache: new Map([
        ["emoji-welcome", { id: "123456789012345678", name: "welcome", animated: false }],
        ["emoji-staff", { id: "123456789012345680", name: "staff", animated: false }],
        ["emoji-party", { id: "123456789012345681", name: "party", animated: true }],
      ]),
    },
    members: {
      me: {
        id: "bot-ticket",
        permissions: { has: (permission) => permission === PermissionFlagsBits.ManageChannels },
      },
    },
    channels: {
      fetch: async (id) => id ? channels.get(id) : new Map(channels),
      create: async (options) => {
        createCount += 1;
        createdChannel = {
          id: "ticket-channel-1",
          name: options.name,
          topic: options.topic,
          parentId: options.parent,
          send: async (payload) => { createdChannel.welcome = payload; },
          delete: async () => { createdChannel.deleted = true; },
          toString: () => "<#ticket-channel-1>",
        };
        channels.set(createdChannel.id, createdChannel);
        createdChannel.createOptions = options;
        return createdChannel;
      },
    },
    roles: {
      fetch: async (id) => [adminRole, memberRole].find((role) => role.id === id) || null,
    },
  };
  const setup = makeCommandInteraction("set", {
    getSubcommand: () => "ticket",
    getChannel: () => panelChannel,
  });
  setup.guild = guild;
  setup.user = { id: "ticket-admin" };
  setup.memberPermissions = { has: (permission) => permission === PermissionFlagsBits.ManageGuild };
  let setupModal;
  setup.showModal = async (modal) => { setupModal = modal.toJSON(); };

  await handleSlashCommand(setup);
  assert.equal(setupModal.title, "Judul dan Deskripsi Panel");
  assert.deepEqual(setupModal.components.map((row) => row.components[0].custom_id), [
    "ticket-title",
    "ticket-description",
  ]);

  let setupNext;
  await handleModal({
    customId: setupModal.custom_id,
    guildId: guild.id,
    guild,
    user: setup.user,
    fields: {
      getTextInputValue: (id) => ({
        "ticket-title": ':welcome: 🎫 **Bantuan #1 "Vienna"**',
        "ticket-description": "> Pilih kategori.\n- Tanya :staff: atau :party:",
      })[id],
    },
    deferReply: async (options) => assert.equal(options.flags, MessageFlags.Ephemeral),
    editReply: async (payload) => { setupNext = payload; },
  });
  const continueId = setupNext.components[0].components[0].data.custom_id;
  let roleSetupModal;
  await handleTicketInteraction({
    customId: continueId,
    guildId: guild.id,
    guild,
    user: setup.user,
    showModal: async (modal) => { roleSetupModal = modal.toJSON(); },
  });
  assert.equal(roleSetupModal.title, "Kategori dan Role Ticket");
  assert.deepEqual(roleSetupModal.components.map((component) => component.component.custom_id), [
    "purchase-category",
    "report-category",
    "question-category",
    "member-role",
  ]);

  let setupReply;
  panelPayload = null;
  await handleModal({
    customId: roleSetupModal.custom_id,
    guildId: guild.id,
    guild,
    user: setup.user,
    fields: {
      getSelectedChannels: (id) => ({
        "purchase-category": { first: () => orderCategory },
        "report-category": { first: () => reportCategory },
        "question-category": { first: () => askCategory },
      })[id],
      getSelectedRoles: () => ({ first: () => memberRole }),
    },
    reply: async (payload) => { setupReply = payload; },
  });
  const paymentLogContinueId = setupReply.components[0].components[0].data.custom_id;
  let paymentLogSetupModal;
  await handleTicketInteraction({
    customId: paymentLogContinueId,
    guildId: guild.id,
    guild,
    user: setup.user,
    showModal: async (modal) => { paymentLogSetupModal = modal.toJSON(); },
  });
  assert.equal(paymentLogSetupModal.title, "Channel Log Pembayaran");
  assert.equal(paymentLogSetupModal.components[0].component.custom_id, "payment-log-channel");
  await handleModal({
    customId: paymentLogSetupModal.custom_id,
    guildId: guild.id,
    guild,
    user: setup.user,
    fields: {
      getSelectedChannels: () => ({ first: () => paymentLogChannel }),
    },
    deferReply: async (options) => assert.equal(options.flags, MessageFlags.Ephemeral),
    editReply: async (message) => { setupReply = message; },
  });
  assert.match(setupReply, /Panel ticket berhasil dikirim/);

  panelPayload = panelMessages[0].payload;
  const panelCard = panelPayload.components[0].toJSON();
  const panelRows = panelCard.components.filter((component) => component.type === 1);
  const panelButtons = panelRows.flatMap((row) => row.components);
  const panelRow = panelRows[0];
  const panelId = panelButtons[0].custom_id.split(":")[2];
  const panelTexts = panelCard.components.filter((component) => component.type === 10).map((component) => component.content);
  const panelText = panelTexts.join("\n");
  const panelMedia = panelCard.components.find((component) => component.type === 12);
  const panelFooterIndex = panelCard.components.findIndex((component) => (
    component.type === 10 && component.content.includes("We Appreciate Your Support")
  ));
  assert.equal(panelPayload.flags, MessageFlags.IsComponentsV2);
  assert.deepEqual(panelPayload.allowedMentions, { parse: [] });
  assert.equal(panelCard.type, 17);
  assert.equal(panelCard.components[0].type, 12, "ticket banner is rendered above the title");
  assert.ok(panelCard.components.indexOf(panelMedia) < panelCard.components.findIndex((component) => (
    component.type === 10 && component.content.includes("Bantuan #1")
  )));
  assert.equal(panelRows.length, 1);
  assert.equal(panelRows[0].components.length, 3);
  assert.match(panelText, /<:welcome:123456789012345678> 🎫 \*\*Bantuan #1 "Vienna"\*\*/);
  assert.match(panelText, /> Pilih kategori\.\n- Tanya <:staff:123456789012345680> atau <a:party:123456789012345681>/);
  assert.equal(panelCard.accent_color, undefined);
  assert.equal(panelCard.components.filter((component) => component.type === 14).length, 3);
  assert.match(panelMedia.items[0].media.url, /^attachment:\/\/vienna-/);
  assert.ok(panelCard.components.indexOf(panelRow) < panelFooterIndex);
  assert.equal(panelPayload.files[0].name, panelMedia.items[0].media.url.slice("attachment://".length));
  assert.equal(panelButtons[0].custom_id, `ticket:create:${panelId}:order`);
  assert.equal(panelButtons[1].custom_id, `ticket:create:${panelId}:report`);
  assert.equal(panelButtons[2].custom_id, `ticket:create:${panelId}:ask`);
  assert.equal(panelButtons[0].label, "Buy");
  assert.equal(panelButtons[0].emoji.name, "🛒");
  assert.equal(panelButtons[1].label, "Report");
  assert.equal(panelButtons[1].emoji.name, "❗");
  assert.equal(panelButtons[2].label, "Ask");
  assert.equal(panelButtons[2].emoji.name, "❔");
  assert.equal(panelButtons[0].style, 2);
  assert.equal(
    panelButtons[0].style,
    panelButtons[1].style,
  );
  const saved = JSON.parse(await fs.readFile(process.env.VIENNA_DATA_PATH, "utf8")).guilds["guild-test"];
  assert.equal(saved.ticketPanelId, panelId);
  assert.equal(saved.ticketPanelChannelId, panelChannel.id);
  assert.equal(saved.purchaseLogChannelId, paymentLogChannel.id);
  assert.equal(saved.ticketPurchaseCategoryId, orderCategory.id);
  assert.equal(saved.ticketReportCategoryId, reportCategory.id);
  assert.equal(saved.ticketQuestionCategoryId, askCategory.id);
  assert.equal(saved.ticketAdminRoleId, adminRole.id);
  assert.equal(saved.ticketMemberRoleId, memberRole.id);
  assert.equal(saved.ticketTitle, '<:welcome:123456789012345678> 🎫 **Bantuan #1 "Vienna"**');
  assert.equal(saved.ticketDescription, "> Pilih kategori.\n- Tanya <:staff:123456789012345680> atau <a:party:123456789012345681>");
  assert.equal(saved.ticketEmbedColor, undefined);
  assert.equal(saved.ticketOrderButtonLabel, "Buy");
  assert.equal(saved.ticketReportButtonLabel, "Report");
  assert.equal(saved.ticketAskButtonLabel, "Ask");
  await botStore.updateGuild(guild.id, {
    ticketWelcomeDescription: "Halo {user}, gunakan emoji external :staff: jika perlu.",
  });

  let createReply;
  const creator = { id: "ticket-user-1234", username: "Vienna User", bot: false, tag: "Vienna User#0001" };
  const createInteraction = {
    customId: `ticket:create:${panelId}:order`,
    channelId: panelChannel.id,
    guildId: guild.id,
    guild,
    client: { user: { id: "bot-ticket" } },
    channel: panelChannel,
    user: { ...creator, send: async (payload) => { userDms.push(payload); } },
    member: { roles: { cache: { has: (id) => id === memberRole.id } } },
    deferUpdate: async () => {},
    followUp: async (message) => { createReply = message; },
  };
  let rejectedMemberReply;
  await handleTicketInteraction({
    ...createInteraction,
    user: { ...creator, id: "ticket-user-no-role" },
    member: { roles: { cache: { has: () => false } } },
    followUp: async (message) => { rejectedMemberReply = message; },
  });
  assert.match(rejectedMemberReply.content, /role Member ticket atau Admin ticket/);
  assert.equal(createCount, 0);

  assert.equal(await handleTicketInteraction(createInteraction), true);
  assert.match(userDms[0].content, /Ticket Purchase kamu berhasil dibuka/);
  assert.equal(panelMessages[1].payload.content, "<@ticket-user-1234> ticket Purchase berhasil dibuka: <#ticket-channel-1>.");
  assert.deepEqual(panelMessages[1].payload.allowedMentions, { users: [creator.id], parse: [] });
  assert.equal(typeof scheduledDelete, "function");
  scheduledDelete();
  await Promise.resolve();
  assert.equal(panelMessages[1].deleted, true);
  assert.equal(createdChannel.createOptions.parent, orderCategory.id);
  assert.match(createdChannel.name, /^purchase-vienna-user-[a-z0-9]{5}$/);
  const createdTicketTopic = JSON.parse(createdChannel.topic.slice("vienna-ticket:".length));
  assert.match(createdTicketTopic.ticketNumber, /^[A-Z0-9]{5}$/);
  assert.equal(createdChannel.name.endsWith(createdTicketTopic.ticketNumber.toLowerCase()), true);
  assert.ok(botStore.getGuild(guild.id).usedTicketCodes.includes(createdTicketTopic.ticketNumber));
  assert.deepEqual(createdChannel.createOptions.permissionOverwrites.map((overwrite) => overwrite.id), [
    guild.id,
    creator.id,
    adminRole.id,
    "bot-ticket",
  ]);
  const welcomeCard = createdChannel.welcome.components[0].toJSON();
  const welcomeText = welcomeCard.components.filter((component) => component.type === 10)
    .map((component) => component.content).join("\n");
  const welcomeRow = welcomeCard.components.find((component) => component.type === 1);
  assert.equal(createdChannel.welcome.flags, MessageFlags.IsComponentsV2);
  assert.match(welcomeText, /🛒 Ticket Purchase/);
  assert.match(welcomeText, /Halo <@ticket-user-1234>, gunakan emoji external <\:staff:123456789012345680> jika perlu\./);
  assert.equal(welcomeCard.accent_color, undefined);
  assert.match(welcomeRow.components[0].custom_id, /^ticket:close:/);
  assert.ok(welcomeCard.components.indexOf(welcomeRow) < welcomeCard.components.findIndex((component) => (
    component.type === 10 && component.content.includes("Admin ticket")
  )));

  let duplicateReply;
  await handleTicketInteraction({
    ...createInteraction,
    followUp: async (message) => { duplicateReply = message; },
  });
  assert.match(duplicateReply.content, /ticket aktif/);
  assert.equal(createCount, 1);

  let crossTypeReply;
  await handleTicketInteraction({
    ...createInteraction,
    customId: `ticket:create:${panelId}:report`,
    followUp: async (message) => { crossTypeReply = message; },
  });
  assert.match(crossTypeReply.content, /ticket aktif/);
  assert.equal(createCount, 1);

  let closePrompt;
  const ticketId = welcomeRow.components[0].custom_id.split(":")[2];
  await handleTicketInteraction({
    customId: `ticket:close:${ticketId}`,
    channel: createdChannel,
    channelId: createdChannel.id,
    user: creator,
    guildId: guild.id,
    guild,
    member: { roles: { cache: { has: () => false } } },
    reply: async (payload) => { closePrompt = payload; },
  });
  assert.match(closePrompt.content, /Hanya role Admin ticket/);

  let closeConfirmed = false;
  await handleTicketInteraction({
    customId: `ticket:confirm:${ticketId}`,
    channel: createdChannel,
    channelId: createdChannel.id,
    guildId: guild.id,
    guild,
    user: { id: "ticket-admin-user" },
    member: { roles: { cache: { has: (id) => id === adminRole.id } } },
    deferUpdate: async () => { closeConfirmed = true; },
  });
  assert.equal(closeConfirmed, true);
  assert.equal(createdChannel.deleted, true);

  await handleTicketInteraction({
    ...createInteraction,
    customId: `ticket:create:${panelId}:report`,
    user: {
      ...creator,
      id: "ticket-admin-user",
      username: "Ticket Admin",
      send: async (payload) => { userDms.push(payload); },
    },
    member: { roles: { cache: { has: (id) => id === adminRole.id } } },
    channel: panelChannel,
  });
  assert.equal(createdChannel.createOptions.parent, reportCategory.id);
  assert.match(createdChannel.name, /^report-ticket-admin-[a-z0-9]{5}$/);
  assert.match(panelMessages[2].payload.content, /ticket Report berhasil dibuka/);
  assert.equal(createCount, 2);

  const createCountBeforeRace = createCount;
  const raceReplies = [];
  const raceUser = {
    ...creator,
    id: "ticket-race-user",
    send: async () => {},
  };
  const concurrentTicketInteractions = ["order", "report"].map((type) => ({
    ...createInteraction,
    customId: `ticket:create:${panelId}:${type}`,
    user: raceUser,
    member: { roles: { cache: { has: (id) => id === memberRole.id } } },
    reply: async (message) => raceReplies.push(message),
    followUp: async (message) => raceReplies.push(message),
  }));
  await Promise.all(concurrentTicketInteractions.map((interaction) => handleTicketInteraction(interaction)));
  assert.equal(createCount, createCountBeforeRace + 1);
  assert.ok(raceReplies.some((message) => /Ticket sedang dibuat|ticket aktif/.test(message.content)));
});

test("startup refreshes the saved ticket panel using current color and uploaded banner", async (t) => {
  const originalFetch = global.fetch;
  const png = createCanvas(1, 1).toBuffer("image/png");
  global.fetch = async () => new Response(png, { headers: { "content-type": "image/png" } });
  t.after(() => { global.fetch = originalFetch; });
  const panelMessage = {
    id: "saved-ticket-message",
    components: [{
      components: [{ customId: "ticket:create:saved-ticket-panel:order" }],
    }],
    edit: async (payload) => { panelMessage.edited = payload; },
  };
  const channel = {
    id: "ticket-panel-channel",
    type: ChannelType.GuildText,
    messages: { fetch: async () => panelMessage },
  };
  const guild = { id: "guild-sync-ticket", channels: { fetch: async () => channel } };
  const previousBanner = config.ticketBannerUrl;
  config.ticketBannerUrl = "https://images.example/vienna-ticket.png";
  try {
    await syncTicketPanel(guild, {
      ticketPanelId: "saved-ticket-panel",
      ticketPanelMessageId: panelMessage.id,
      ticketPanelChannelId: channel.id,
      ticketTitle: "Ticket Vienna",
      ticketDescription: "Hubungi staff.",
      ticketOrderButtonLabel: "Order",
      ticketReportButtonLabel: "Report",
      ticketAskButtonLabel: "Question",
    });
    const card = panelMessage.edited.components[0].toJSON();
    const media = card.components.find((component) => component.type === 12);
    const text = card.components.find((component) => component.type === 10).content;
    assert.equal(panelMessage.edited.flags, MessageFlags.IsComponentsV2);
    assert.equal(card.accent_color, undefined);
    assert.match(media.items[0].media.url, /^attachment:\/\/vienna-/);
    assert.equal(panelMessage.edited.files[0].name, media.items[0].media.url.slice("attachment://".length));
    assert.match(text, /Ticket Vienna/);
  } finally {
    config.ticketBannerUrl = previousBanner;
  }
});

test("startup migrates legacy ticket category settings and default Order button", async (t) => {
  const previousBanner = config.ticketBannerUrl;
  config.ticketBannerUrl = "";
  t.after(() => { config.ticketBannerUrl = previousBanner; });

  const panelMessage = {
    id: "saved-ticket-panel",
    components: [{ components: [{ customId: "ticket:create:sync-ticket-labels:order" }] }],
    edit: async (payload) => { panelMessage.edited = payload; },
  };
  const channel = {
    id: "saved-ticket-channel",
    type: ChannelType.GuildText,
    messages: { fetch: async () => panelMessage },
  };

  await syncTicketPanel({
    id: "guild-sync-ticket-labels",
    emojis: {
      cache: new Map([
        ["emoji-ticket", { id: "123456789012345678", name: "ticket", animated: false }],
        ["emoji-staff", { id: "123456789012345679", name: "staff", animated: true }],
      ]),
    },
    channels: { fetch: async () => channel },
  }, {
    ticketPanelId: "sync-ticket-labels",
    ticketPanelMessageId: panelMessage.id,
    ticketPanelChannelId: channel.id,
    ticketTitle: ":ticket: Ticket Center",
    ticketDescription: "Pilih kategori :staff:.",
    ticketOrderButtonLabel: ":ticket: Buy now",
    ticketReportButtonLabel: "Report",
    ticketAskButtonLabel: "Question",
    ticketOrderCategoryId: "legacy-purchase-category",
    ticketReportCategoryId: "legacy-report-category",
    ticketAskCategoryId: "legacy-question-category",
    ticketStaffRoleId: "deleted-staff-role",
  });

  const buttonRows = panelMessage.edited.components[0].toJSON().components
    .filter((component) => component.type === 1);
  const buttons = buttonRows.flatMap((row) => row.components);
  assert.equal(buttonRows.length, 1);
  assert.equal(buttonRows[0].components.length, 3);
  assert.equal(buttons[0].label, "Buy now");
  assert.equal(buttons[1].label, "Report");
  assert.equal(buttons[2].label, "Ask");
  assert.equal(buttons[0].emoji.name, "ticket");
  assert.equal(buttons[0].emoji.id, "123456789012345678");
  assert.equal(buttons[1].emoji.name, "❗");
  assert.equal(buttons[2].emoji.name, "❔");
  const syncedPanelText = panelMessage.edited.components[0].toJSON().components
    .filter((component) => component.type === 10)
    .map((component) => component.content)
    .join("\n");
  assert.match(syncedPanelText, /<:ticket:123456789012345678> Ticket Center/);
  assert.match(syncedPanelText, /Pilih kategori <a:staff:123456789012345679>/);

  const saved = createStore(process.env.VIENNA_DATA_PATH);
  await saved.load();
  const guildSettings = saved.getGuild("guild-sync-ticket-labels");
  assert.equal(guildSettings.ticketPurchaseCategoryId, "legacy-purchase-category");
  assert.equal(guildSettings.ticketReportCategoryId, "legacy-report-category");
  assert.equal(guildSettings.ticketQuestionCategoryId, "legacy-question-category");
  assert.equal(guildSettings.ticketOrderButtonLabel, "<:ticket:123456789012345678> Buy now");
  assert.equal(guildSettings.ticketTitle, "<:ticket:123456789012345678> Ticket Center");
  assert.equal(guildSettings.ticketDescription, "Pilih kategori <a:staff:123456789012345679>.");
});

test("startup replaces a legacy ticket embed with a Components V2 panel", async () => {
  const oldMessage = {
    id: "legacy-ticket-message",
    embeds: [{}],
    content: "",
    components: [{
      components: [{ customId: "ticket:create:legacy-ticket-panel:order" }],
    }],
    edit: async () => {
      throw new Error("Legacy panel should be replaced, not edited as Components V2.");
    },
    delete: async () => { oldMessage.deleted = true; },
  };
  let sent;
  const replacementMessage = { id: "new-v2-ticket-message" };
  const channel = {
    id: "legacy-ticket-channel",
    type: ChannelType.GuildText,
    messages: { fetch: async () => oldMessage },
    send: async (payload) => {
      sent = payload;
      return replacementMessage;
    },
  };
  const guild = { id: "guild-migrate-legacy-ticket", channels: { fetch: async () => channel } };
  const previousBanner = config.ticketBannerUrl;
  config.ticketBannerUrl = "";

  try {
    await syncTicketPanel(guild, {
      ticketPanelId: "legacy-ticket-panel",
      ticketPanelMessageId: oldMessage.id,
      ticketPanelChannelId: channel.id,
      ticketTitle: "Ticket Vienna",
      ticketDescription: "Hubungi staff.",
      ticketOrderButtonLabel: "Order",
      ticketReportButtonLabel: "Report",
      ticketAskButtonLabel: "Question",
    });

    assert.equal(sent.flags, MessageFlags.IsComponentsV2);
    assert.equal(sent.components[0].toJSON().type, 17);
    assert.equal(oldMessage.deleted, true);
    const persistedStore = createStore(process.env.VIENNA_DATA_PATH);
    await persistedStore.load();
    assert.equal(
      persistedStore.getGuild(guild.id).ticketPanelMessageId,
      replacementMessage.id,
    );
  } finally {
    config.ticketBannerUrl = previousBanner;
  }
});

test("startup refreshes the saved verification panel with an uploaded banner", async (t) => {
  const originalFetch = global.fetch;
  const png = createCanvas(1, 1).toBuffer("image/png");
  global.fetch = async () => new Response(png, { headers: { "content-type": "image/png" } });
  t.after(() => { global.fetch = originalFetch; });
  const previousBanner = config.verifyBannerUrl;
  config.verifyBannerUrl = "https://images.example/vienna-verify.png";
  const verificationChannelId = "verify-panel-channel";
  const verificationRoleId = "verify-panel-role";
  const component = {
    toJSON: () => ({
      content: "### VERIFIKASI ANGGOTA",
      components: [{ custom_id: `verify:${verificationRoleId}` }],
    }),
  };
  const panelMessage = {
    id: "saved-verify-message",
    components: [component],
    edit: async (payload) => { panelMessage.edited = payload; },
  };
  const channel = {
    id: verificationChannelId,
    type: ChannelType.GuildText,
    messages: { fetch: async () => panelMessage },
  };
  const role = { id: verificationRoleId };
  const guild = {
    id: "guild-sync-verification",
    channels: { fetch: async () => channel },
    roles: { fetch: async () => role },
    iconURL: () => "https://images.example/server.png",
  };
  try {
    await syncVerificationPanel(guild, {
      verificationChannelId,
      verificationRoleId,
      verificationPanelMessageId: panelMessage.id,
    });
    assert.ok(panelMessage.edited.components);
    const componentData = panelMessage.edited.components[0].toJSON();
    const componentJson = JSON.stringify(componentData);
    assert.match(componentJson, /attachment:\/\/vienna-/);
    assert.equal(panelMessage.edited.flags, MessageFlags.IsComponentsV2);
    assert.equal(
      panelMessage.edited.files[0].name,
      componentJson.match(/attachment:\/\/([^"]+)/)[1],
    );
  } finally {
    config.verifyBannerUrl = previousBanner;
  }
});

test("startup does not post a duplicate when the saved ticket panel is missing", async (t) => {
  const previousFetch = global.fetch;
  const previousBanner = config.ticketBannerUrl;
  const imageBuffer = createCanvas(1, 1).toBuffer("image/png");
  config.ticketBannerUrl = "https://images.example/recreated-ticket.png";
  global.fetch = async () => new Response(imageBuffer, { headers: { "content-type": "image/png" } });
  t.after(() => {
    global.fetch = previousFetch;
    config.ticketBannerUrl = previousBanner;
  });
  const channel = {
    id: "ticket-panel-recreate-channel",
    type: ChannelType.GuildText,
    messages: {
      fetch: async (id) => {
        if (typeof id === "string") throw new Error("Unknown Message");
        return [];
      },
    },
    send: async () => {
      channel.sent = true;
      return { id: "replacement-ticket-panel-message" };
    },
  };
  const guild = {
    id: "guild-recreate-ticket-panel",
    channels: { fetch: async () => channel },
  };
  const settings = {
    ticketPanelId: "saved-ticket-panel-id",
    ticketPanelMessageId: "deleted-ticket-panel-message",
    ticketPanelChannelId: channel.id,
    ticketTitle: "Ticket Vienna",
    ticketDescription: "Pilih kategori.",
    ticketOrderButtonLabel: "Order",
    ticketReportButtonLabel: "Report",
    ticketAskButtonLabel: "Question",
  };

  await syncTicketPanel(guild, settings);

  assert.equal(channel.sent, undefined);
  const saved = JSON.parse(await fs.readFile(process.env.VIENNA_DATA_PATH, "utf8"));
  assert.equal(saved.guilds[guild.id], undefined);
});

test("startup does not recreate a missing verification panel automatically", async (t) => {
  const previousFetch = global.fetch;
  const previousBanner = config.verifyBannerUrl;
  const imageBuffer = createCanvas(1, 1).toBuffer("image/png");
  const verificationChannelId = "verification-panel-recreate-channel";
  const verificationRoleId = "verification-panel-recreate-role";
  config.verifyBannerUrl = "https://images.example/recreated-verification.png";
  global.fetch = async () => new Response(imageBuffer, { headers: { "content-type": "image/png" } });
  t.after(() => {
    global.fetch = previousFetch;
    config.verifyBannerUrl = previousBanner;
  });
  const channel = {
    id: verificationChannelId,
    type: ChannelType.GuildText,
    messages: {
      fetch: async (id) => {
        if (typeof id === "string") throw new Error("Unknown Message");
        return [];
      },
    },
  };
  const role = { id: verificationRoleId };
  const guild = {
    id: "guild-recreate-verification-panel",
    channels: { fetch: async () => channel },
    roles: { fetch: async () => role },
    iconURL: () => "https://images.example/server.png",
  };

  await syncVerificationPanel(guild, {
    verificationChannelId,
    verificationRoleId,
    verificationPanelMessageId: "deleted-verification-panel",
  });

  assert.equal(channel.sent, undefined);
});

test("inviter configuration persists its selected channel", async () => {
  const channel = makeTextChannel();
  const interaction = makeCommandInteraction("inviter", {
    getChannel: () => channel,
  });
  interaction.guild = { id: "guild-test", invites: { fetch: async () => [] } };
  interaction.showModal = async (modal) => {
    assert.equal(modal.toJSON().custom_id, "inviter:channel-1");
  };
  await handleSlashCommand(interaction);

  const submit = {
    customId: "inviter:channel-1",
    guildId: "guild-test",
    guild: {
      channels: { cache: new Map([["channel-1", channel]]) },
      invites: { fetch: async () => [] },
    },
    fields: { getTextInputValue: () => "Pesan {user} oleh {userinvite} ({total})" },
    reply: async (response) => assert.match(response.content, /Pesan inviter disimpan/),
  };
  await handleModal(submit);
  const state = JSON.parse(await fs.readFile(process.env.VIENNA_DATA_PATH, "utf8"));
  assert.equal(state.guilds["guild-test"].inviterChannelId, "channel-1");
  assert.equal(state.guilds["guild-test"].inviterMessageTemplate, "Pesan {user} oleh {userinvite} ({total})");
});

test("inviter template mentions both users and permanently counts successful invites", async () => {
  let inviteUses = 0;
  const invites = [{
    code: "invite-code",
    uses: inviteUses,
    inviter: { id: "inviter-user" },
  }];
  const guild = {
    id: "guild-inviter-test",
    emojis: {
      cache: new Map([["emoji-invite", { id: "123456789012345678", name: "invite", animated: false }]]),
    },
    invites: {
      fetch: async () => invites,
    },
  };
  const messages = [];
  const channel = {
    ...makeTextChannel(),
    send: async (message) => messages.push(message),
  };
  const configuration = makeCommandInteraction("inviter", {
    getChannel: () => channel,
  });
  configuration.guildId = guild.id;
  configuration.guild = guild;
  configuration.showModal = async (modal) => {
    assert.equal(modal.toJSON().custom_id, "inviter:channel-1");
  };
  await handleSlashCommand(configuration);
  await handleModal({
    customId: "inviter:channel-1",
    guildId: guild.id,
    guild: {
      ...guild,
      channels: { cache: new Map([["channel-1", channel]]) },
    },
    fields: { getTextInputValue: () => ":invite: {user} diundang oleh {userinvite}; total {total}" },
    deferReply: async (options) => assert.equal(options.flags, MessageFlags.Ephemeral),
    editReply: async (response) => assert.match(response.content, /Pesan inviter disimpan/),
  });

  for (const [memberId, uses] of [["new-member-1", 1], ["new-member-2", 2]]) {
    inviteUses = uses;
    invites[0].uses = inviteUses;
    const member = {
      id: memberId,
      user: { username: memberId },
      guild: {
        ...guild,
        channels: { cache: new Map([["channel-1", channel]]) },
      },
    };
    await handleMemberJoin(member);
  }

  assert.equal(messages[0].content, "<:invite:123456789012345678> <@new-member-1> diundang oleh <@inviter-user>; total 1");
  assert.deepEqual(messages[0].allowedMentions, {
    users: ["new-member-1", "inviter-user"],
    parse: [],
  });
  assert.equal(messages[1].content, "<:invite:123456789012345678> <@new-member-2> diundang oleh <@inviter-user>; total 2");

  const state = JSON.parse(await fs.readFile(process.env.VIENNA_DATA_PATH, "utf8"));
  assert.equal(state.guilds["guild-inviter-test"].inviteTotals["inviter-user"], 2);
  assert.equal(state.guilds["guild-inviter-test"].inviterMessageTemplate, "<:invite:123456789012345678> {user} diundang oleh {userinvite}; total {total}");
});

test("concurrent member joins attribute a single invite-use increase only once", async () => {
  const invite = { code: "race-invite", uses: 0, inviter: { id: "race-inviter" } };
  const messages = [];
  const channel = {
    ...makeTextChannel(),
    id: "race-inviter-channel",
    send: async (message) => messages.push(message),
  };
  const guild = {
    id: "guild-inviter-race",
    invites: {
      fetch: async () => {
        await new Promise((resolve) => setTimeout(resolve, 10));
        return [invite];
      },
    },
    channels: { cache: new Map([[channel.id, channel]]) },
  };
  await botStore.updateGuild(guild.id, {
    inviterChannelId: channel.id,
    inviterMessageTemplate: "{userinvite} {total}",
  });
  await handleModal({
    customId: `inviter:${channel.id}`,
    guildId: guild.id,
    guild,
    fields: { getTextInputValue: () => "{userinvite} {total}" },
    reply: async () => {},
  });

  invite.uses = 1;
  await Promise.all(["race-member-1", "race-member-2"].map((id) => handleMemberJoin({
    id,
    user: { username: id },
    guild,
  })));

  assert.equal(botStore.getGuild(guild.id).inviteTotals["race-inviter"], 1);
  assert.equal(messages.filter((message) => message.content.includes("<@race-inviter>")).length, 1);
  assert.equal(messages.filter((message) => message.content.includes("tidak diketahui")).length, 1);
});

test("inviter template preserves custom formatting and new lines", () => {
  const member = { id: "member-1" };
  assert.equal(
    require("../src/index").renderInviter(
      "**{user}**\n<a:sparkle:123456789012345679> Diundang oleh {userinvite}\nTotal: `{total}`",
      member,
      "inviter-2",
      12,
    ),
    "**<@member-1>**\n<a:sparkle:123456789012345679> Diundang oleh <@inviter-2>\nTotal: `12`",
  );
});

test("joining member is mentioned and receives the generated welcome banner", async (t) => {
  const previousFetch = global.fetch;
  const pixel = createCanvas(1, 1).toBuffer("image/png");
  global.fetch = async () => new Response(pixel, {
    headers: { "content-type": "image/png" },
  });
  t.after(() => { global.fetch = previousFetch; });

  const messages = [];
  const channel = {
    ...makeTextChannel(),
    send: async (message) => messages.push(message),
  };
  const member = {
    id: "member-22",
    displayName: "ViennaMember",
    user: {
      username: "ViennaMember",
      displayAvatarURL: () => "https://cdn.example/avatar.png",
    },
    guild: {
      id: "guild-test",
      channels: { cache: new Map([["channel-1", channel]]) },
      invites: { fetch: async () => [] },
    },
  };
  await handleMemberJoin(member);

  assert.equal(
    messages[0].content,
    "**<:welcome:123456789012345678> Halo <@member-22>**\nSelamat datang <a:sparkle:123456789012345679>!",
  );
  assert.deepEqual(messages[0].allowedMentions, { users: ["member-22"], parse: [] });
  assert.equal(messages[0].files[0].name, "welcome.png");
});

test("announcement slash asks only for a channel, then opens the content form", async () => {
  const channel = makeTextChannel();
  const interaction = makeCommandInteraction("announcement", {
    getChannel: () => channel,
  });
  interaction.showModal = async (modal) => {
    const form = modal.toJSON();
    assert.equal(form.custom_id, "announcement:channel-1");
    assert.deepEqual(
      form.components.map((row) => row.components[0].custom_id),
      ["title", "description", "image", "color", "footer"],
    );
    assert.deepEqual(
      form.components.map((row) => row.components[0].required),
      [false, false, false, false, false],
    );
    assert.equal(form.components.at(-1).components[0].label, "Footer + emoji :nama: / <:nama:id>");
  };

  await handleSlashCommand(interaction);
});

test("announcement preview and sent announcement use Components V2", async () => {
  let modalReply;
  let sent;
  let finalMessage;
  const channel = {
    ...makeTextChannel(),
    send: async (payload) => { sent = payload; },
  };
  const guild = {
    channels: { fetch: async () => channel },
    emojis: {
      cache: new Map([
        ["emoji-store", { id: "123456789012345678", name: "store", animated: false }],
        ["emoji-sparkle", { id: "123456789012345679", name: "sparkle", animated: true }],
      ]),
    },
  };
  const modal = {
    customId: "announcement:channel-1",
    guildId: "guild-announcement-flow",
    guild,
    user: { id: "admin-1" },
    fields: {
      getTextInputValue: (id) => ({
        title: '**Pengumuman #1 "Vienna"**',
        description: "> **Isi pengumuman**\n- Info <:news:12345678901234567>\n- GIF <a:party:12345678901234568>",
        image: "https://cdn.example/announcement.png",
        color: "#C9A45C",
        footer: "Dipersembahkan oleh **Vienna** ✨",
      })[id],
    },
    deferReply: async (options) => {
      assert.equal(options.flags, MessageFlags.Ephemeral | MessageFlags.IsComponentsV2);
    },
    editReply: async (payload) => { modalReply = payload; },
  };

  await handleModal(modal);
  assert.equal(modalReply.flags, MessageFlags.IsComponentsV2);
  assert.equal(modalReply.components.length, 1);
  const preview = modalReply.components[0].toJSON();
  const previewRows = preview.components.filter((component) => component.type === 1);
  const sendButtonId = previewRows[0].components[0].custom_id;
  const previewFooter = preview.components.filter((component) => component.type === 10).at(-1).content;
  assert.equal(previewRows.length, 1);
  assert.notEqual(previewRows[0].components[0].disabled, true);
  assert.match(previewFooter, /Dipersembahkan oleh \*\*Vienna\*\* ✨/);

  const send = {
    customId: sendButtonId,
    guildId: modal.guildId,
    user: modal.user,
    guild,
    isButton: () => true,
    deferUpdate: async () => {},
    editReply: async (payload) => { finalMessage = payload; },
  };
  await handleAnnouncementComponents(send);

  const sentCard = sent.components[0].toJSON();
  const sentText = sentCard.components.filter((component) => component.type === 10)
    .map((component) => component.content).join("\n");
  const sentMedia = sentCard.components.find((component) => component.type === 12);
  const sentFooter = sentCard.components.filter((component) => component.type === 10).at(-1).content;
  assert.equal(sent.flags, MessageFlags.IsComponentsV2);
  assert.equal(sentCard.type, 17);
  assert.match(sentText, /## \*\*Pengumuman #1 "Vienna"\*\*/);
  assert.match(sentText, /> \*\*Isi pengumuman\*\*\n- Info <:news:12345678901234567>\n- GIF <a:party:12345678901234568>/);
  assert.equal(sentMedia.items[0].media.url, "https://cdn.example/announcement.png");
  assert.equal(sentCard.accent_color, 0xc9a45c);
  assert.match(sentFooter, /Dipersembahkan oleh \*\*Vienna\*\* ✨/);
  assert.equal(finalMessage.components[0].toJSON().type, 17);
  assert.match(JSON.stringify(finalMessage.components[0].toJSON()), /berhasil dikirim/);
});

test("announcement accepts short Pinterest links using the public oEmbed thumbnail and previews it", async (t) => {
  const previousFetch = global.fetch;
  const requests = [];
  global.fetch = async (input, options) => {
    const url = new URL(input);
    requests.push({ url, options });
    if (url.hostname === "pin.it") {
      return new Response(null, {
        status: 302,
        headers: { location: "https://www.pinterest.com/pin/99360735500167749/" },
      });
    }
    return new Response(JSON.stringify({
      version: "1.0",
      type: "rich",
      provider_name: "Pinterest",
      thumbnail_url: "https://i.pinimg.com/236x/a7/66/56/pin-preview.jpg",
    }), { headers: { "content-type": "application/json" } });
  };
  t.after(() => { global.fetch = previousFetch; });

  let response;
  let deferred = false;
  const channel = makeTextChannel();
  const interaction = {
    customId: "announcement:channel-1",
    guildId: "guild-pinterest-preview",
    user: { id: "pinterest-admin" },
    guild: { channels: { fetch: async () => channel } },
    fields: {
      getTextInputValue: (id) => ({
        title: "Pin pilihan",
        description: "Lihat pratinjau.",
        image: "https://pin.it/abc123",
        color: "#C9A45C",
        footer: "",
      })[id],
    },
    deferReply: async (payload) => {
      deferred = true;
      assert.equal(payload.flags, MessageFlags.Ephemeral | MessageFlags.IsComponentsV2);
    },
    deferred: true,
    editReply: async (payload) => { response = payload; },
  };

  await handleModal(interaction);

  assert.equal(deferred, true);
  assert.equal(requests.length, 2);
  assert.equal(requests[0].options.redirect, "manual");
  assert.equal(requests[1].options.headers.Accept, "application/json");
  assert.equal(requests[1].options.headers.Cookie, undefined);
  assert.match(requests[1].url.href, /^https:\/\/www\.pinterest\.com\/oembed\.json/);
  const card = response.components[0].toJSON();
  const text = card.components.filter((component) => component.type === 10)
    .map((component) => component.content).join("\n");
  const media = card.components.find((component) => component.type === 12);
  assert.equal(response.flags, MessageFlags.IsComponentsV2);
  assert.equal(media.items[0].media.url, "https://i.pinimg.com/236x/a7/66/56/pin-preview.jpg");
  assert.equal(card.components.some((component) => (
    component.type === 10 && component.content.startsWith("-# ")
  )), false);
  assert.match(text, /thumbnail publik/);
  assert.match(text, /video tidak dikirim sebagai GIF/);
  assert.match(text, /https:\/\/www\.pinterest\.com\/pin\/99360735500167749\//);
});

test("direct GIF URLs retain their animation URL and unsupported media is rejected", async () => {
  const gif = await resolveAnnouncementImage("https://cdn.example/animation.gif?token=valid");
  assert.equal(gif.imageUrl, "https://cdn.example/animation.gif?token=valid");
  assert.equal(gif.animated, true);

  await assert.rejects(
    resolveAnnouncementImage("https://www.example.com/page"),
    /file gambar langsung yang dikenali/,
  );
});

test("image downloads stop at the size limit even when the server omits content-length", async (t) => {
  const previousFetch = global.fetch;
  global.fetch = async () => new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(8 * 1024 * 1024 + 1));
      controller.close();
    },
  }), { headers: { "content-type": "image/png" } });
  t.after(() => { global.fetch = previousFetch; });

  await assert.rejects(
    fetchImageAsset(`https://cdn.example/oversized-${Date.now()}.png`, "test image"),
    /melebihi batas ukuran 8 MB/,
  );
});

test("expired image URLs use the persistent local image cache", async (t) => {
  const previousFetch = global.fetch;
  const imageBuffer = createCanvas(1, 1).toBuffer("image/png");
  global.fetch = async () => new Response(imageBuffer, { headers: { "content-type": "image/png" } });
  const url = `https://cdn.example/cached-${Date.now()}.png?sig=expires`;
  const firstImage = await fetchImageAsset(url, "test image");
  global.fetch = async () => { throw new Error("expired URL"); };
  const originalConsoleWarn = console.warn;
  console.warn = () => {};
  t.after(() => {
    global.fetch = previousFetch;
    console.warn = originalConsoleWarn;
  });

  const cachedImage = await fetchImageAsset(url, "test image");

  assert.equal(cachedImage.filename, firstImage.filename);
  assert.deepEqual(cachedImage.buffer, imageBuffer);
});

test("configured image URLs are backed by a durable cache after their CDN links expire", async (t) => {
  const previousDataPath = config.dataPath;
  const previousFetch = global.fetch;
  const originalConsoleWarn = console.warn;
  config.dataPath = path.join(testDataDirectory, "configured-images", "guilds.json");
  const imageBuffer = createCanvas(2, 2).toBuffer("image/png");
  let fetchCount = 0;
  const warnings = [];
  global.fetch = async () => {
    fetchCount += 1;
    if (fetchCount > 1) throw new Error("signed CDN URL expired");
    return new Response(imageBuffer, { headers: { "content-type": "image/png" } });
  };
  console.warn = (...args) => warnings.push(args.join(" "));
  t.after(() => {
    config.dataPath = previousDataPath;
    global.fetch = previousFetch;
    console.warn = originalConsoleWarn;
  });

  const originalUrl = "https://cdn.example/bloom-banner.png?ex=expired";
  const firstAsset = await fetchConfiguredImageAsset("ticketBannerUrl", "Ticket banner", originalUrl);
  const recoveredAsset = await fetchConfiguredImageAsset(
    "ticketBannerUrl",
    "Ticket banner",
    "https://cdn.example/new-signed-url.png?ex=also-expired",
  );
  const stillCachedAsset = await fetchConfiguredImageAsset(
    "ticketBannerUrl",
    "Ticket banner",
    "https://cdn.example/new-signed-url.png?ex=also-expired",
  );

  assert.equal(fetchCount, 2);
  assert.deepEqual(firstAsset.buffer, imageBuffer);
  assert.deepEqual(recoveredAsset.buffer, imageBuffer);
  assert.deepEqual(stillCachedAsset.buffer, imageBuffer);
  assert.ok(warnings.some((warning) => warning.includes("gambar dari cache persisten tetap digunakan")));
});

test("legacy URL image caches are promoted to the durable per-feature cache", async (t) => {
  const previousDataPath = config.dataPath;
  const previousFetch = global.fetch;
  const originalConsoleWarn = console.warn;
  config.dataPath = path.join(testDataDirectory, "legacy-image-cache", "guilds.json");
  const imageBuffer = createCanvas(2, 2).toBuffer("image/png");
  let fetchCount = 0;
  global.fetch = async () => {
    fetchCount += 1;
    if (fetchCount > 1) throw new Error("signed CDN URL expired");
    return new Response(imageBuffer, { headers: { "content-type": "image/png" } });
  };
  console.warn = () => {};
  t.after(() => {
    config.dataPath = previousDataPath;
    global.fetch = previousFetch;
    console.warn = originalConsoleWarn;
  });

  const url = "https://cdn.example/existing-legacy-cache.png?ex=expired";
  await fetchImageAsset(url, "Legacy ticket banner");
  const migrated = await fetchConfiguredImageAsset("ticketBannerUrl", "Legacy ticket banner", url);
  const afterRestart = await fetchConfiguredImageAsset("ticketBannerUrl", "Legacy ticket banner", url);

  assert.equal(fetchCount, 2);
  assert.deepEqual(migrated.buffer, imageBuffer);
  assert.deepEqual(afterRestart.buffer, imageBuffer);
});

test("animated GIF panel images retain the original GIF attachment", async (t) => {
  const previousFetch = global.fetch;
  const gifBuffer = Buffer.from("R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=", "base64");
  global.fetch = async () => new Response(gifBuffer, { headers: { "content-type": "image/gif" } });
  t.after(() => { global.fetch = previousFetch; });

  const image = await fetchImageAsset(`https://cdn.example/panel-${Date.now()}.gif`, "GIF panel");

  assert.equal(image.contentType, "image/gif");
  assert.match(image.filename, /\.gif$/);
  assert.deepEqual(image.buffer, gifBuffer);
});

test("Pinterest oEmbed refuses redirects to untrusted hosts", async (t) => {
  const previousFetch = global.fetch;
  global.fetch = async () => new Response(null, {
    status: 302,
    headers: { location: "https://evil.example/pin/123456/" },
  });
  t.after(() => { global.fetch = previousFetch; });

  await assert.rejects(
    resolveAnnouncementImage("https://www.pinterest.com/pin/123456/"),
    /mengalihkan permintaan pratinjau/,
  );
});

test("configured welcome, verification, and ticket Pinterest links resolve at startup", async (t) => {
  const configKeys = ["welcomeBackgroundUrl", "verifyBannerUrl", "ticketBannerUrl"];
  const previousValues = Object.fromEntries(configKeys.map((key) => [key, config[key]]));
  for (const [index, key] of configKeys.entries()) {
    config[key] = `https://www.pinterest.com/pin/${100000 + index}/`;
  }
  const previousFetch = global.fetch;
  global.fetch = async (input, options) => {
    const url = new URL(input);
    if (url.hostname === "i.pinimg.com") {
      return new Response(createCanvas(1, 1).toBuffer("image/png"), {
        headers: { "content-type": "image/png" },
      });
    }
    assert.equal(options.redirect, "error");
    assert.match(url.pathname, /^\/oembed\.json\/$/);
    const pinId = url.searchParams.get("url").match(/\/pin\/(\d+)\//)[1];
    return new Response(JSON.stringify({
      type: "rich",
      provider_name: "Pinterest",
      thumbnail_url: `https://i.pinimg.com/236x/example-${pinId}.jpg`,
    }), { headers: { "content-type": "application/json" } });
  };
  const previousConsoleLog = console.log;
  console.log = () => {};
  t.after(() => {
    global.fetch = previousFetch;
    console.log = previousConsoleLog;
    Object.assign(config, previousValues);
  });

  await resolveConfiguredImageUrls();

  assert.equal(config.welcomeBackgroundUrl, "https://i.pinimg.com/236x/example-100000.jpg");
  assert.equal(config.verifyBannerUrl, "https://i.pinimg.com/236x/example-100001.jpg");
  assert.equal(config.ticketBannerUrl, "https://i.pinimg.com/236x/example-100002.jpg");
});

test("announcement sends Components V2 and retains direct image URLs", async () => {
  let modalReply;
  let sent;
  let finalMessage;
  const channel = {
    ...makeTextChannel(),
    send: async (payload) => { sent = payload; },
  };
  const guild = {
    channels: { fetch: async () => channel },
    emojis: {
      cache: new Map([
        ["emoji-store", { id: "123456789012345678", name: "store", animated: false }],
        ["emoji-sparkle", { id: "123456789012345679", name: "sparkle", animated: true }],
      ]),
    },
  };
  const user = { id: "admin-plain" };
  await handleModal({
    customId: "announcement:channel-1",
    guildId: "guild-announcement-plain",
    guild,
    user,
    fields: {
      getTextInputValue: (id) => ({
        title: ":store: Info",
        description: "Pesan biasa :sparkle:",
        image: "https://cdn.example/info.png",
        color: "",
        footer: "© :sparkle:",
      })[id],
    },
    deferReply: async (options) => {
      assert.equal(options.flags, MessageFlags.Ephemeral | MessageFlags.IsComponentsV2);
    },
    editReply: async (payload) => { modalReply = payload; },
  });
  const flowId = modalReply.components[0].toJSON().components
    .find((component) => component.type === 1).components[0].custom_id.split(":")[1];
  const sendButtonId = `announcement-action:${flowId}:send`;
  await handleAnnouncementComponents({
    customId: sendButtonId,
    guildId: "guild-announcement-plain",
    user,
    guild,
    isButton: () => true,
    deferUpdate: async () => {},
    editReply: async (payload) => { finalMessage = payload; },
  });

  const card = sent.components[0].toJSON();
  const text = card.components.filter((component) => component.type === 10)
    .map((component) => component.content).join("\n");
  assert.equal(sent.flags, MessageFlags.IsComponentsV2);
  assert.match(text, /<:store:123456789012345678> Info/);
  assert.match(text, /Pesan biasa <a:sparkle:123456789012345679>/);
  assert.match(text, /-# © <a:sparkle:123456789012345679>/);
  assert.equal(card.components.find((component) => component.type === 12).items[0].media.url, "https://cdn.example/info.png");
  assert.equal(card.components.some((component) => (
    component.type === 10 && component.content.startsWith("-# ")
  )), true);
  assert.deepEqual(sent.allowedMentions, { parse: [] });
  assert.match(JSON.stringify(finalMessage.components[0].toJSON()), /berhasil dikirim/);
});

test("purge deletes recent and old messages and reports its result", async () => {
  let requestedCount;
  let oldDeleted = false;
  const messages = new Map([
    ["recent-1", { id: "recent-1", createdTimestamp: Date.now() }],
    ["old-1", {
      id: "old-1",
      createdTimestamp: Date.now() - 15 * 24 * 60 * 60 * 1000,
      delete: async () => { oldDeleted = true; },
    }],
  ]);
  const channel = {
    ...makeTextChannel(),
    messages: { fetch: async (options) => {
      requestedCount = options.limit;
      assert.equal(options.before, undefined);
      return messages;
    } },
    bulkDelete: async (ids, filterOld) => {
      assert.equal(filterOld, true);
      assert.deepEqual(ids, ["recent-1"]);
      return new Map([["recent-1", {}]]);
    },
  };
  const interaction = makeCommandInteraction("hapus", {
    getInteger: () => null,
  });
  interaction.user = { id: "guild-owner" };
  interaction.guild = { ownerId: "guild-owner" };
  interaction.channel = channel;
  interaction.deferReply = async (options) => assert.equal(options.flags, MessageFlags.Ephemeral);
  let response;
  interaction.editReply = async (content) => { response = content; };

  await handleSlashCommand(interaction);
  assert.equal(requestedCount, 100);
  assert.equal(oldDeleted, true);
  assert.match(response, /2 pesan/);
});

test("!hapus without a count processes history for the configured admin role", async (t) => {
  const previousAdminRoleId = config.adminRoleId;
  config.adminRoleId = "admin-role";
  t.after(() => { config.adminRoleId = previousAdminRoleId; });
  let fetchOptions;
  let oldDeleted = false;
  let statusText;
  const channel = {
    ...makeTextChannel(),
    messages: { fetch: async (options) => {
      fetchOptions = options;
      return new Map([["old-1", {
        id: "old-1",
        createdTimestamp: Date.now() - 15 * 24 * 60 * 60 * 1000,
        delete: async () => { oldDeleted = true; },
      }]]);
    } },
  };
  const message = {
    id: "command-message",
    content: "!hapus",
    author: { id: "role-admin" },
    guild: { ownerId: "server-owner" },
    member: {
      permissions: { has: () => false },
      roles: { cache: { has: (roleId) => roleId === config.adminRoleId } },
    },
    channel,
    reply: async (content) => ({
      edit: async (edited) => { statusText = edited; },
      content,
    }),
  };

  await handlePurgeMessage(message);
  assert.equal(fetchOptions.before, message.id);
  assert.equal(oldDeleted, true);
  assert.match(statusText, /1 pesan dihapus/);
});

test("purge slash and shortcut reject members without admin access", async () => {
  const interaction = makeCommandInteraction("hapus", { getInteger: () => 1 });
  interaction.user = { id: "ordinary-member" };
  interaction.guild = { ownerId: "server-owner" };
  interaction.memberPermissions = { has: () => false };
  let slashReply;
  interaction.reply = async (payload) => { slashReply = payload; };
  await handleSlashCommand(interaction);
  assert.match(slashReply.content, /hanya dapat digunakan administrator/);

  let messageReply;
  await handlePurgeMessage({
    content: "!hapus",
    author: { id: "ordinary-member" },
    guild: { ownerId: "server-owner" },
    member: { permissions: { has: () => false }, roles: { cache: { has: () => false } } },
    reply: async (content) => { messageReply = content; },
  });
  assert.match(messageReply, /hanya dapat digunakan administrator/);
});

test("verification setup posts a role-specific button", async (t) => {
  const previousFetch = global.fetch;
  const imageBuffer = createCanvas(1, 1).toBuffer("image/png");
  global.fetch = async () => new Response(imageBuffer, { headers: { "content-type": "image/png" } });
  t.after(() => { global.fetch = previousFetch; });
  let posted;
  const previousBanner = config.verifyBannerUrl;
  const channelId = "channel-verify";
  const roleId = "role-1";
  const resetRoleId = "role-reset";
  config.verifyBannerUrl = "https://cdn.example/banner.png";
  const channel = {
    ...makeTextChannel(),
    id: channelId,
    send: async (message) => {
      posted = message;
      return { id: "verify-panel-message" };
    },
  };
  const role = { id: roleId, editable: true };
  const resetRole = { id: resetRoleId };
  const interaction = makeCommandInteraction("set", {
    getSubcommand: () => "verify",
    getChannel: () => channel,
    getRole: (name) => name === "role" ? role : resetRole,
  });
  interaction.guildId = "guild-test";
  interaction.memberPermissions = { has: (permission) => permission === PermissionFlagsBits.ManageGuild };
  interaction.guild = {
    channels: {
      cache: new Map([[channel.id, channel]]),
      fetch: async (channelId) => channelId === channel.id ? channel : null,
    },
    roles: {
      cache: new Map([[role.id, role], [resetRole.id, resetRole]]),
      fetch: async (selectedRoleId) => [role, resetRole].find((item) => item.id === selectedRoleId) || null,
    },
    members: { me: { permissions: { has: () => true }, permissionsIn: () => ({ has: () => true }) } },
    iconURL: () => "https://cdn.example/server.png",
  };
  interaction.client = {
    user: { displayAvatarURL: () => "https://cdn.example/bot.png" },
  };
  interaction.deferReply = async (options) => assert.equal(options.flags, MessageFlags.Ephemeral);
  interaction.editReply = async (response) => assert.match(response, /Panel verifikasi dikirim/);

  try {
    await handleSlashCommand(interaction);
    const payload = posted.components[0].toJSON();
    assert.equal(posted.flags, MessageFlags.IsComponentsV2);
    assert.equal(payload.type, 17);
    assert.equal(payload.components[0].type, 9);
    assert.equal(payload.components[1].type, 12);
    assert.equal(payload.components[2].type, 14);
    assert.equal(payload.components[3].type, 1);
    assert.equal(payload.components[3].components[0].custom_id, "verify:role-1");
    assert.equal(payload.components[3].components[0].label, "✦ Verifikasi Sekarang");
    assert.equal(payload.components.filter((component) => component.type === 14).length, 1);
    assert.equal(posted.embeds, undefined);
    assert.match(JSON.stringify(payload), /attachment:\/\/vienna-/);
    assert.equal(posted.files.length, 1);
    const savedSettings = botStore.getGuild(interaction.guildId);
    assert.equal(savedSettings.verificationChannelId, channel.id);
    assert.equal(savedSettings.verificationRoleId, role.id);
    assert.equal(savedSettings.verificationResetRoleId, resetRole.id);
    assert.equal(savedSettings.verificationPanelMessageId, "verify-panel-message");
  } finally {
    config.verifyBannerUrl = previousBanner;
  }
});

test("verification setup reports a selected channel that cannot be fetched", async (t) => {
  const previousBanner = config.verifyBannerUrl;
  config.verifyBannerUrl = "https://cdn.example/banner.png";
  const channel = { id: "missing-verification-channel", type: ChannelType.GuildText };
  const role = { id: "verification-role" };
  const resetRole = { id: "reset-role" };
  let response;
  const previousConsoleError = console.error;
  console.error = () => {};
  t.after(() => { console.error = previousConsoleError; });
  const interaction = makeCommandInteraction("set", {
    getSubcommand: () => "verify",
    getChannel: () => channel,
    getRole: (name) => name === "role" ? role : resetRole,
  });
  interaction.guildId = "missing-verification-channel-guild";
  interaction.memberPermissions = { has: (permission) => permission === PermissionFlagsBits.ManageGuild };
  interaction.guild = {
    id: "guild-test",
    channels: { fetch: async () => { throw new Error("Unknown Channel"); } },
    roles: { fetch: async (roleId) => ({ id: roleId }) },
  };
  interaction.deferReply = async (options) => assert.equal(options.flags, MessageFlags.Ephemeral);
  interaction.editReply = async (value) => { response = value; };

  try {
    await handleSlashCommand(interaction);
    assert.match(response, /Panel verifikasi gagal disiapkan/);
  } finally {
    config.verifyBannerUrl = previousBanner;
  }
});

test("verification panel command reports when settings have not been configured", async () => {
  let response;
  const interaction = makeCommandInteraction("panel", {});
  interaction.guildId = "verification-unconfigured-guild";
  interaction.reply = async (value) => { response = value; };

  await handleSlashCommand(interaction);

  assert.match(response.content, /Jalankan `\/set verify`/);
  assert.equal(response.flags, MessageFlags.Ephemeral);
});

test("saved verification panel with an old role button uses the active configured role", async (t) => {
  const previousFetch = global.fetch;
  const imageBuffer = createCanvas(1, 1).toBuffer("image/png");
  global.fetch = async () => new Response(imageBuffer, { headers: { "content-type": "image/png" } });
  const channelId = "channel-verify-active";
  const roleId = "role-verify-active";
  const previousBanner = config.verifyBannerUrl;
  await saveVerificationSettings("guild-stale-verification-button", { channelId, roleId });
  config.verifyBannerUrl = "https://cdn.example/banner.png";
  const role = { id: roleId, editable: true };
  const panelMessage = {
    id: "active-verification-panel",
    components: [],
    edit: async () => {},
    author: { id: "bot-verify" },
  };
  const channel = {
    id: channelId,
    type: ChannelType.GuildText,
    messages: {
      fetch: async (id) => {
        if (id === "previous-panel-id") return panelMessage;
        return [];
      },
    },
  };
  const guild = {
    id: "guild-stale-verification-button",
    channels: { fetch: async () => channel },
    roles: { fetch: async () => role },
    members: {
      me: { permissions: { has: () => true } },
      fetch: async () => ({ id: "verif-clicker", roles: { cache: { has: () => false } } }),
    },
    iconURL: () => "https://images.example/server.png",
  };
  let modalData;
  const interaction = {
    customId: "verify:role-verify-old",
    channelId,
    guildId: guild.id,
    guild,
    client: { user: { id: "bot-verify", displayAvatarURL: () => "https://images.example/bot.png" } },
    message: panelMessage,
    user: { id: "verif-clicker" },
    reply: async (response) => assert.fail(response.content),
    showModal: async (modal) => { modalData = modal.toJSON(); },
  };
  t.after(() => {
    global.fetch = previousFetch;
    config.verifyBannerUrl = previousBanner;
  });

  await botStore.updateGuild(guild.id, { verificationPanelMessageId: "previous-panel-id" });
  await syncVerificationPanel(guild, {
    verificationChannelId: channelId,
    verificationRoleId: roleId,
    verificationPanelMessageId: "previous-panel-id",
  });
  await handleButton(interaction);

  assert.equal(modalData.custom_id, "verify-submit:role-verify-active");
});

test("verification button opens a single-name identity modal before assigning role", async () => {
  const previousBanner = config.verifyBannerUrl;
  config.verifyBannerUrl = "https://cdn.example/banner.png";
  await saveVerificationSettings("verification-modal-open-test", {
    channelId: "channel-verify",
    roleId: "role-1",
  });
  const role = { id: "role-1", name: "Verified", editable: true, toString: () => "<@&role-1>" };
  let modalData;
  const interaction = {
    customId: "verify:role-1",
    channelId: "channel-verify",
    guildId: "verification-modal-open-test",
    guild: {
      id: "verification-modal-open-test",
      roles: {
        cache: { get: () => role },
        fetch: async () => role,
      },
      members: {
        me: { permissions: { has: () => true } },
        fetch: async () => ({ id: "user-1", roles: { cache: { has: () => false } } }),
      },
    },
    user: { id: "user-1" },
    reply: async (response) => assert.fail(response.content),
    showModal: async (modal) => { modalData = modal.toJSON(); },
  };

  try {
    await handleButton(interaction);
    assert.equal(modalData.custom_id, "verify-submit:role-1");
    assert.equal(modalData.title, "Atur Identitas Vienna");
    assert.deepEqual(
      modalData.components.map((row) => row.components[0].label),
      ["Nama baru di server"],
    );
    assert.deepEqual(
      modalData.components.map((row) => row.components[0].required),
      [true],
    );
  } finally {
    config.verifyBannerUrl = previousBanner;
  }
});

test("verification modal sets one nickname and posts permanent identity card with its own button", async (t) => {
  const previousFetch = global.fetch;
  const imageBuffer = createCanvas(1, 1).toBuffer("image/png");
  global.fetch = async () => new Response(imageBuffer, { headers: { "content-type": "image/png" } });
  t.after(() => { global.fetch = previousFetch; });
  const previousBanner = config.verifyBannerUrl;
  config.verifyBannerUrl = "https://cdn.example/banner.png";
  await saveVerificationSettings("verify-modal-success-test", {
    channelId: "channel-verify",
    roleId: "role-1",
  });
  let sent;
  let assignedRole;
  let nicknameSet;
  let response;
  const assignedRoles = new Set();
  const role = { id: "role-1", editable: true, toString: () => "<@&role-1>" };
  const member = {
    id: "user-1",
    nickname: null,
    user: { username: "ViennaUser" },
    toString: () => "<@user-1>",
    roles: {
      cache: { has: (roleId) => assignedRoles.has(roleId) },
      add: async (value) => { assignedRole = value; assignedRoles.add(value.id); },
      remove: async () => {},
    },
    setNickname: async (value) => { nicknameSet = value; member.nickname = value; },
  };
  const channel = {
    id: "channel-verify",
    send: async (message) => { sent = message; },
  };
  const interaction = {
    customId: "verify-submit:role-1",
    guildId: "verify-modal-success-test",
    channelId: "channel-verify",
    channel,
    guild: {
      id: "verify-modal-success-test",
      roles: { fetch: async () => role },
      members: {
        me: { permissions: { has: () => true } },
        fetch: async () => member,
      },
    },
    user: {
      id: "user-1",
      displayAvatarURL: () => "https://cdn.example/user.png",
    },
    fields: { getTextInputValue: () => "**Aria #1**" },
    deferReply: async (options) => assert.equal(options.flags, MessageFlags.Ephemeral),
    editReply: async (value) => { response = value; },
  };
  const RealDate = global.Date;

  try {
    await handleModal(interaction);
    assert.equal(nicknameSet, "**Aria #1**");
    assert.equal(assignedRole, role);
    assert.match(response, /Verifikasi berhasil/);
    assert.equal(sent.flags, MessageFlags.IsComponentsV2);
    const components = sent.components[0].toJSON().components;
    const statusText = components[0].components[0].content;
    assert.match(statusText, /<@user-1>/);
    assert.match(statusText, /Nama server/);
    assert.match(statusText, /\*\*Aria #1\*\*/);
    assert.doesNotMatch(statusText, /Nama panggilan/);
    assert.match(JSON.stringify(sent.components[0].toJSON()), /attachment:\/\/vienna-/);
    assert.equal(sent.files.length, 1);
    assert.equal(components.find((component) => component.type === 1).components[0].custom_id, "verify:role-1");
    assert.deepEqual(sent.allowedMentions, { parse: [], users: ["user-1"], roles: ["role-1"] });

    const now = RealDate.now();
    const returnedAt = now + 19 * 24 * 60 * 60 * 1000;
    global.Date = class extends RealDate {
      constructor(...args) {
        super(...(args.length ? args : [returnedAt]));
      }

      static now() {
        return returnedAt;
      }
    };
    await handleMemberRemove({
      id: member.id,
      guild: { id: interaction.guild.id },
    });
    assignedRoles.delete(role.id);
    member.nickname = null;
    let restoreReply;
    let restoreAnnouncement;
    const returnInteraction = {
      customId: "verify:role-1",
      guildId: interaction.guildId,
      channelId: "channel-verify",
      channel: {
        id: "channel-verify",
        send: async (message) => { restoreAnnouncement = message; },
      },
      guild: interaction.guild,
      user: interaction.user,
      deferReply: async (options) => assert.equal(options.flags, MessageFlags.Ephemeral),
      editReply: async (value) => { restoreReply = value; },
    };
    await handleButton(returnInteraction);
    assert.ok(assignedRoles.has(role.id));
    assert.equal(nicknameSet, "**Aria #1**", "return within 20 days must not set nickname again");
    assert.match(restoreReply, /dipulihkan menggunakan identitas tersimpan/);
    assert.match(
      restoreAnnouncement.components[0].toJSON().components[0].components[0].content,
      /\*\*Aria #1\*\*/,
    );
  } finally {
    global.Date = RealDate;
    config.verifyBannerUrl = previousBanner;
  }
});

test("verified member cannot update identity before the 30-day cooldown", async () => {
  const previousBanner = config.verifyBannerUrl;
  config.verifyBannerUrl = "https://cdn.example/banner.png";
  await saveVerificationSettings("verification-cooldown-guild", {
    channelId: "channel-verify",
    roleId: "role-1",
  });
  let sentCount = 0;
  let response;
  let modalOpened = false;
  let modalData;
  const role = { id: "role-1", editable: true, toString: () => "<@&role-1>" };
  const roles = new Set();
  const member = {
    id: "cooldown-user",
    nickname: null,
    user: { username: "CooldownUser" },
    toString: () => "<@cooldown-user>",
    roles: {
      cache: { has: (roleId) => roles.has(roleId) },
      add: async (value) => roles.add(value.id),
      remove: async (value) => roles.delete(value.id),
    },
    setNickname: async (value) => { member.nickname = value; },
  };
  const channel = { id: "channel-verify", send: async () => { sentCount += 1; } };
  const guild = {
    id: "verification-cooldown-guild",
    roles: {
      cache: new Map([[role.id, role]]),
      fetch: async () => role,
    },
    members: {
      me: { permissions: { has: () => true } },
      fetch: async () => member,
    },
  };
  const submitInteraction = {
    customId: "verify-submit:role-1",
    guildId: guild.id,
    channelId: "channel-verify",
    channel,
    guild,
    user: { id: member.id, displayAvatarURL: () => "https://cdn.example/user.png" },
    fields: { getTextInputValue: () => "Aria" },
    deferReply: async () => {},
    editReply: async () => {},
  };
  const buttonInteraction = {
    customId: "verify:role-1",
    channelId: "channel-verify",
    guildId: guild.id,
    guild,
    user: { id: member.id },
    reply: async (value) => { response = value; },
    showModal: async (modal) => { modalOpened = true; modalData = modal.toJSON(); },
  };

  try {
    await handleModal(submitInteraction);
    assert.ok(roles.has(role.id));
    await handleButton(buttonInteraction);
    assert.equal(sentCount, 1);
    assert.equal(modalOpened, false);
    assert.match(response.content, /Nama verifikasi masih terkunci/);
    assert.equal(response.flags, MessageFlags.Ephemeral);
  } finally {
    config.verifyBannerUrl = previousBanner;
  }
});

test("member returning after 20 days loses old data and can immediately choose a new name", async () => {
  const previousBanner = config.verifyBannerUrl;
  config.verifyBannerUrl = "https://cdn.example/banner.png";
  await saveVerificationSettings("verification-after-20-guild", {
    channelId: "channel-verify",
    roleId: "role-1",
  });
  const RealDate = global.Date;
  const verificationTime = RealDate.UTC(2025, 0, 1);
  let fakeNow = verificationTime;
  global.Date = class extends RealDate {
    constructor(...args) {
      super(...(args.length ? args : [fakeNow]));
    }

    static now() {
      return fakeNow;
    }

    static UTC(...args) {
      return RealDate.UTC(...args);
    }
  };

  const roles = new Set();
  const role = { id: "role-1", editable: true, toString: () => "<@&role-1>" };
  const member = {
    id: "returned-after-20",
    nickname: null,
    user: { username: "ReturnedUser" },
    roles: {
      cache: { has: (roleId) => roles.has(roleId) },
      add: async (selectedRole) => roles.add(selectedRole.id),
      remove: async (selectedRole) => roles.delete(selectedRole.id),
    },
    setNickname: async (value) => { member.nickname = value; },
  };
  const channel = { id: "channel-verify", send: async () => {} };
  const guild = {
    id: "verification-after-20-guild",
    roles: { fetch: async () => role },
    members: {
      me: { permissions: { has: () => true } },
      fetch: async () => member,
    },
  };
  const user = {
    id: member.id,
    displayAvatarURL: () => "https://cdn.example/user.png",
  };
  let response;
  let modalOpened = false;
  let modalData;
  const submit = {
    customId: "verify-submit:role-1",
    guildId: guild.id,
    channelId: channel.id,
    channel,
    guild,
    user,
    fields: { getTextInputValue: () => "Aria Lama" },
    deferReply: async () => {},
    editReply: async () => {},
  };
  const button = {
    customId: "verify:role-1",
    guildId: guild.id,
    channelId: channel.id,
    channel,
    guild,
    user,
    reply: async (value) => { response = value; },
    showModal: async (modal) => { modalOpened = true; modalData = modal.toJSON(); },
  };

  try {
    await handleModal(submit);
    await handleMemberRemove({ id: member.id, guild });
    roles.delete(role.id);
    fakeNow = verificationTime + 21 * 24 * 60 * 60 * 1000;
    await handleButton(button);
    assert.equal(response, undefined);
    assert.equal(roles.has(role.id), false);
    assert.equal(modalOpened, true);
    assert.deepEqual(modalData.components.map((row) => row.components[0].label), ["Nama baru di server"]);

    let savedNickname;
    let announcement;
    member.setNickname = async (value) => { savedNickname = value; };
    channel.send = async (message) => { announcement = message; };
    submit.fields = { getTextInputValue: () => "Nama Baru" };
    submit.editReply = async (value) => { response = value; };
    await handleModal(submit);
    assert.equal(savedNickname, "Nama Baru");
    assert.match(response, /Verifikasi berhasil/);
    assert.match(
      announcement.components[0].toJSON().components[0].components[0].content,
      /Nama Baru/,
    );
    const state = JSON.parse(await fs.readFile(process.env.VIENNA_DATA_PATH, "utf8"));
    assert.equal(state.guilds[guild.id].verificationMembers[member.id].name, "Nama Baru");
  } finally {
    global.Date = RealDate;
    config.verifyBannerUrl = previousBanner;
  }
});

test("server nickname over Discord limit is rejected before nickname or role changes", async () => {
  const previousBanner = config.verifyBannerUrl;
  config.verifyBannerUrl = "https://cdn.example/banner.png";
  await saveVerificationSettings("nickname-limit-guild", {
    channelId: "channel-verify",
    roleId: "role-1",
  });
  let response;
  let sentCount = 0;
  let nicknameChanged = false;
  let roleAssigned = false;
  const interaction = {
    customId: "verify-submit:role-1",
    guildId: "nickname-limit-guild",
    channelId: "channel-verify",
    channel: { send: async () => { sentCount += 1; } },
    guild: {
      roles: { fetch: async () => ({ id: "role-1", editable: true }) },
      members: {
        me: { permissions: { has: () => true } },
        fetch: async () => ({
          nickname: null,
          roles: {
            cache: { has: () => false },
            add: async () => { roleAssigned = true; },
          },
          setNickname: async () => { nicknameChanged = true; },
        }),
      },
    },
    user: { id: "user-1" },
    fields: { getTextInputValue: () => "A".repeat(33) },
    deferReply: async (options) => assert.equal(options.flags, MessageFlags.Ephemeral),
    editReply: async (value) => { response = value; },
  };

  try {
    await handleModal(interaction);
    assert.match(response, /maksimal 32 karakter/);
    assert.equal(nicknameChanged, false);
    assert.equal(roleAssigned, false);
    assert.equal(sentCount, 0);
  } finally {
    config.verifyBannerUrl = previousBanner;
  }
});

test("role assignment failure sends no permanent success card and restores previous nickname", async (t) => {
  const previousBanner = config.verifyBannerUrl;
  config.verifyBannerUrl = "https://cdn.example/banner.png";
  await saveVerificationSettings("guild-1", {
    channelId: "channel-verify",
    roleId: "role-1",
  });
  let sentCount = 0;
  let response;
  const restoredNicknames = [];
  const oldConsoleError = console.error;
  console.error = () => {};
  t.after(() => { console.error = oldConsoleError; });
  const role = { id: "role-1", editable: true };
  const member = {
    id: "user-1",
    nickname: "Old name",
    roles: {
      cache: { has: () => false },
      add: async () => { throw new Error("Discord role assignment error"); },
    },
    setNickname: async (value) => { restoredNicknames.push(value); },
  };
  const interaction = {
    customId: "verify-submit:role-1",
    guildId: "guild-1",
    channelId: "channel-verify",
    channel: { send: async () => { sentCount += 1; } },
    guild: {
      id: "guild-1",
      roles: { fetch: async () => role },
      members: {
        me: { permissions: { has: () => true } },
        fetch: async () => member,
      },
    },
    user: { id: "user-1" },
    fields: { getTextInputValue: () => "Aria" },
    deferReply: async () => {},
    editReply: async (value) => { response = value; },
  };

  try {
    await handleModal(interaction);
    assert.deepEqual(restoredNicknames, ["Aria", "Old name"]);
    assert.equal(sentCount, 0);
    assert.match(response, /Role verifikasi gagal diberikan/);
  } finally {
    config.verifyBannerUrl = previousBanner;
  }
});

test("nickname hierarchy failure identifies the member role that blocks verification", async (t) => {
  const previousBanner = config.verifyBannerUrl;
  config.verifyBannerUrl = "https://cdn.example/banner.png";
  await saveVerificationSettings("nickname-permission-guild", {
    channelId: "channel-verify",
    roleId: "role-1",
  });
  const oldConsoleError = console.error;
  console.error = () => {};
  t.after(() => { console.error = oldConsoleError; });

  const role = { id: "role-1", editable: true };
  const member = {
    id: "user-1",
    nickname: null,
    roles: {
      highest: { comparePositionTo: () => 0 },
      cache: { has: () => false },
      add: async () => assert.fail("role must not be assigned"),
    },
    setNickname: async () => {
      const error = new Error("Missing Permissions");
      error.code = 50013;
      throw error;
    },
  };
  let response;
  const interaction = {
    customId: "verify-submit:role-1",
    guildId: "nickname-permission-guild",
    channelId: "channel-verify",
    guild: {
      id: "nickname-permission-guild",
      roles: { fetch: async () => role },
      members: {
        me: {
          permissions: { has: () => true },
          roles: { highest: { comparePositionTo: () => 0 } },
        },
        fetch: async () => member,
      },
    },
    user: { id: member.id },
    fields: { getTextInputValue: () => "Nama Baru" },
    deferReply: async () => {},
    editReply: async (value) => { response = value; },
  };

  try {
    await handleModal(interaction);
    assert.match(response, /setara atau lebih tinggi/);
    assert.match(response, /ID role di \.env tidak mengatur izin/);
  } finally {
    config.verifyBannerUrl = previousBanner;
  }
});

test("verification card uses Discord Components V2 image, section, and action row builders", () => {
  const role = { id: "role-1", toString: () => "<@&role-1>" };
  const member = {
    id: "user-1",
    user: { username: "ViennaUser" },
    toString: () => "<@user-1>",
  };
  const card = buildVerificationCard({
    bannerUrl: "https://cdn.example/banner.png",
    avatarUrl: "https://cdn.example/avatar.png",
    role,
    member,
    isSuccess: true,
  }).toJSON();
  assert.equal(card.type, 17);
  assert.equal(card.accent_color, undefined);
  assert.equal(card.components[0].type, 9);
  assert.equal(card.components[1].type, 12);
  assert.equal(card.components[0].accessory.media.url, "https://cdn.example/avatar.png");
  assert.equal(card.components.some((component) => component.type === 1), true);
  assert.equal(card.components.filter((component) => component.type === 14).length, 2);

  const panel = buildVerificationCard({
    bannerUrl: "https://cdn.example/banner.png",
    avatarUrl: "https://cdn.example/server.png",
    role,
    isSuccess: false,
  }).toJSON();
  assert.match(panel.components[0].components[0].content, /Verifikasi Identitas/);
  assert.match(panel.components[0].components[0].content, /Belum terverifikasi/);
  assert.equal(panel.components[1].type, 12);
  assert.equal(panel.components[2].type, 14);
  assert.equal(panel.components.at(-1).type, 1);
});

test("announcement rejects an invalid image URL without sending", async () => {
  let response;
  const channel = {
    ...makeTextChannel(),
  };
  const interaction = {
    customId: "announcement:channel-1",
    guild: { channels: { fetch: async () => channel } },
    fields: {
      getTextInputValue: (id) => ({
        title: "",
        description: "",
        image: "javascript:alert(1)",
        color: "",
        footer: "",
      })[id],
    },
  };
  interaction.deferReply = async (options) => {
    assert.equal(options.flags, MessageFlags.Ephemeral | MessageFlags.IsComponentsV2);
  };
  interaction.editReply = async (value) => { response = value; };

  await handleModal(interaction);

  assert.equal(response.flags, MessageFlags.IsComponentsV2);
  assert.match(response.components[0].toJSON().components[0].content, /HTTPS/);
});

test("announcement rejects invalid hex color before opening selection menu", async () => {
  let response;
  const interaction = {
    customId: "announcement:channel-1",
    guild: {
      channels: { fetch: async () => ({
        ...makeTextChannel(),
      }) },
    },
    fields: {
      getTextInputValue: (id) => ({
        title: "",
        description: "Pengumuman",
        image: "",
        color: "gold",
        footer: "",
      })[id],
    },
    deferReply: async (options) => {
      assert.equal(options.flags, MessageFlags.Ephemeral | MessageFlags.IsComponentsV2);
    },
    editReply: async (value) => { response = value; },
  };

  await handleModal(interaction);

  assert.match(response.components[0].toJSON().components[0].content, /Kode warna tidak valid/);
  assert.equal(response.flags, MessageFlags.IsComponentsV2);
});

test("welcome templates replace supported placeholders", () => {
  const member = {
    id: "123",
    user: { username: "ViennaUser" },
    guild: { name: "Vienna Server" },
  };
  assert.equal(
    renderWelcome("Welcome {user} ({username}) to {server}", member),
    "Welcome <@123> (ViennaUser) to Vienna Server",
  );
});

test("welcome banner renders at the sample dimensions", async (t) => {
  const previousFetch = global.fetch;
  const previousDataPath = config.dataPath;
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "vienna-avatar-no-cache-test-"));
  config.dataPath = path.join(directory, "guilds.json");
  const pixel = createCanvas(1, 1).toBuffer("image/png");
  global.fetch = async () => new Response(pixel, {
    headers: { "content-type": "image/png" },
  });
  const avatarUrl = `https://cdn.example/avatar-${Date.now()}.png`;
  t.after(async () => {
    global.fetch = previousFetch;
    config.dataPath = previousDataPath;
    await fs.rm(directory, { recursive: true, force: true });
  });

  const member = {
    displayName: "ViennaUser",
    user: {
      username: "ViennaUser",
      displayAvatarURL: () => avatarUrl,
    },
  };
  const banner = await createWelcomeBanner(member);
  const image = await require("@napi-rs/canvas").loadImage(banner);
  assert.equal(image.width, 735);
  assert.equal(image.height, 250);
  const avatarCachePath = path.join(
    directory,
    "image-cache",
    `${createHash("sha256").update(avatarUrl).digest("hex")}.png`,
  );
  await assert.rejects(fs.access(avatarCachePath), { code: "ENOENT" });
});

test("welcome banner does not reuse a previously cached user avatar", async (t) => {
  const previousFetch = global.fetch;
  const previousDataPath = config.dataPath;
  const previousBackgroundUrl = config.welcomeBackgroundUrl;
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "vienna-avatar-cache-bypass-test-"));
  config.dataPath = path.join(directory, "guilds.json");
  config.welcomeBackgroundUrl = "";
  const avatarUrl = "https://cdn.example/avatar-stale.png";
  const avatarCachePath = path.join(
    directory,
    "image-cache",
    `${createHash("sha256").update(avatarUrl).digest("hex")}.png`,
  );
  await fs.mkdir(path.dirname(avatarCachePath), { recursive: true });
  await fs.writeFile(avatarCachePath, createCanvas(1, 1).toBuffer("image/png"));
  global.fetch = async () => { throw new Error("avatar unavailable"); };
  t.after(async () => {
    global.fetch = previousFetch;
    config.dataPath = previousDataPath;
    config.welcomeBackgroundUrl = previousBackgroundUrl;
    await fs.rm(directory, { recursive: true, force: true });
  });

  await assert.rejects(createWelcomeBanner({
    displayName: "ViennaUser",
    user: {
      username: "ViennaUser",
      displayAvatarURL: () => avatarUrl,
    },
  }), /avatar unavailable/);
});

test("welcome banner falls back to a generated background when the configured image is unavailable", async (t) => {
  const previousFetch = global.fetch;
  const previousBackgroundUrl = config.welcomeBackgroundUrl;
  const previousConsoleError = console.error;
  const pixel = createCanvas(1, 1).toBuffer("image/png");
  let requestCount = 0;
  global.fetch = async () => {
    requestCount += 1;
    if (requestCount === 1) return new Response("", { status: 404 });
    return new Response(pixel, { headers: { "content-type": "image/png" } });
  };
  config.welcomeBackgroundUrl = "https://cdn.example/missing-image.png";
  console.error = () => {};
  t.after(() => {
    global.fetch = previousFetch;
    config.welcomeBackgroundUrl = previousBackgroundUrl;
    console.error = previousConsoleError;
  });

  const banner = await createWelcomeBanner({
    displayName: "ViennaUser",
    user: {
      username: "ViennaUser",
      displayAvatarURL: () => "https://cdn.example/avatar.png",
    },
  });
  const image = await require("@napi-rs/canvas").loadImage(banner);
  assert.equal(image.width, 735);
  assert.equal(image.height, 250);
  assert.equal(requestCount, 2);
});

test("guild settings persist between store instances", async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "vienna-store-test-"));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const filePath = path.join(directory, "guilds.json");
  const firstStore = createStore(filePath);
  await firstStore.load();
  await firstStore.updateGuild("guild-1", {
    welcomeChannelId: "channel-1",
    verificationRoleId: "role-1",
  });

  const secondStore = createStore(filePath);
  await secondStore.load();
  assert.equal(secondStore.getGuild("guild-1").welcomeChannelId, "channel-1");
  assert.equal(secondStore.getGuild("guild-1").verificationRoleId, "role-1");
});

test("guild store rejects a null guild map instead of accepting invalid data", async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "vienna-store-invalid-test-"));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const filePath = path.join(directory, "guilds.json");
  await fs.writeFile(filePath, JSON.stringify({ guilds: null }));

  const store = createStore(filePath);
  await assert.rejects(store.load(), /Bentuk data penyimpanan guild tidak valid/);
});
