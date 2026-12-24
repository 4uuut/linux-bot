const path = require("node:path");
const fs = require("node:fs/promises");
const { createHash, randomInt, randomUUID } = require("node:crypto");
const { isIP } = require("node:net");
const { createCanvas, loadImage } = require("@napi-rs/canvas");
const { deployCommands } = require("./deploy-commands");
const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelSelectMenuBuilder,
  ChannelType,
  Client,
  ContainerBuilder,
  EmbedBuilder,
  Events,
  GatewayIntentBits,
  LabelBuilder,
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
  ThumbnailBuilder,
  TextInputBuilder,
  TextInputStyle,
} = require("discord.js");
const config = require("./config");
const { createStore } = require("./storage");

const store = createStore(config.dataPath || path.resolve(process.cwd(), "data", "guilds.json"));
const inviteSnapshots = new Map();
const announcementFlows = new Map();
const pricelistFlows = new Map();
const ticketSetupFlows = new Map();
const ticketCreationLocks = new Set();
const ticketCloseLocks = new Set();
const paymentCreationLocks = new Set();
const paymentTransactionLocks = new Map();
const moderationMessageBuckets = new Map();
const moderationSpamEvents = new Map();
const moderationCaseLocks = new Map();
const inviteProcessingLocks = new Map();
let moderationBucketCleanupAt = 0;
const MODERATION_RULES = ["spam", "link", "mention", "invite"];
const MODERATION_DEFAULTS = {
  antiSpam: true,
  antiLink: true,
  antiMention: true,
  antiInvite: true,
};
const MODERATION_RULE_LABELS = {
  spam: "Anti-spam",
  link: "Anti-link",
  mention: "Anti-mention spam",
  invite: "Anti-invite",
};
const WELCOME_BANNER_WIDTH = 735;
const WELCOME_BANNER_HEIGHT = 250;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const IMAGE_FORMATS = {
  "image/png": { extension: "png", filenameExtension: "png" },
  "image/jpeg": { extension: "jpg", filenameExtension: "jpg" },
  "image/jpg": { extension: "jpg", filenameExtension: "jpg" },
  "image/gif": { extension: "gif", filenameExtension: "gif" },
  "image/webp": { extension: "webp", filenameExtension: "webp" },
  "image/avif": { extension: "avif", filenameExtension: "avif" },
};
const IMAGE_CACHE_EXTENSIONS = ["png", "jpg", "gif", "webp", "avif"];
const PINTEREST_HOSTS = new Set(["pin.it", "pinterest.com", "www.pinterest.com"]);
const DIRECT_IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif"]);
const VERIFICATION_COOLDOWN_MS = 30 * 24 * 60 * 60 * 1000;
const VERIFICATION_RETURN_WINDOW_MS = 20 * 24 * 60 * 60 * 1000;
const DEFAULT_INVITER_TEMPLATE = "{user} bergabung, diundang oleh {userinvite}. Total undangan berhasil: {total}.";
const TICKET_TYPES = {
  order: { label: "Purchase", channelPrefix: "purchase", categoryKey: "ticketPurchaseCategoryId", emoji: "🛒" },
  report: { label: "Report", channelPrefix: "report", categoryKey: "ticketReportCategoryId", emoji: "❗️" },
  ask: { label: "Question", channelPrefix: "question", categoryKey: "ticketQuestionCategoryId", emoji: "❔" },
};
function ticketPanelButtonLabels(settings) {
  const savedPurchaseLabel = settings.ticketOrderButtonLabel?.trim();
  const defaultButtonLabels = {
    order: ["Purchase", "Order", "🛒 Purchase", "🛒 Order", "🛒️ Order"],
    report: ["Report", "❗ Report", "❗️ Report"],
    question: ["Question", "❔ Question"],
  };
  return {
    orderLabel: !savedPurchaseLabel || defaultButtonLabels.order.includes(savedPurchaseLabel)
      ? "Buy"
      : savedPurchaseLabel,
    reportLabel: !settings.ticketReportButtonLabel
      || defaultButtonLabels.report.includes(settings.ticketReportButtonLabel.trim())
      ? "Report"
      : settings.ticketReportButtonLabel,
    questionLabel: !settings.ticketAskButtonLabel
      || defaultButtonLabels.question.includes(settings.ticketAskButtonLabel.trim())
      ? "Ask"
      : settings.ticketAskButtonLabel,
  };
}

async function resolveTicketPanelButtonLabels(settings, guild) {
  const labels = ticketPanelButtonLabels(settings);
  const entries = await Promise.all(Object.entries(labels).map(async ([key, label]) => {
    const result = await resolveEmojiShortcodes(label, guild);
    return [key, result];
  }));
  const unresolved = [...new Set(entries.flatMap(([, result]) => result.unresolved))];
  if (unresolved.length) {
    console.warn(`Shortcode emoji tombol panel ticket guild ${guild.id} tidak dapat dipetakan: ${unresolved.join(", ")}.`);
  }
  return Object.fromEntries(entries.map(([key, result]) => [key, result.text]));
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildInvites,
    GatewayIntentBits.GuildEmojisAndStickers,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
  ],
});

function canSend(channel, permission) {
  const botMember = channel.guild.members.me;
  return Boolean(botMember?.permissionsIn(channel).has(permission));
}

function textInput({
  id,
  label,
  required,
  value,
  maxLength,
  placeholder,
  style = TextInputStyle.Short,
}) {
  const input = new TextInputBuilder()
    .setCustomId(id)
    .setLabel(label)
    .setStyle(style)
    .setRequired(required)
    .setMaxLength(maxLength);
  if (value) input.setValue(value);
  if (placeholder) input.setPlaceholder(placeholder);
  return new ActionRowBuilder().addComponents(input);
}

function normalizeIdentityName(value) {
  return value.trim().replaceAll("@", "@\u200b");
}

function renderWelcome(template, member) {
  return template
    .replaceAll("{user}", `<@${member.id}>`)
    .replaceAll("{username}", member.user.username)
    .replaceAll("{server}", member.guild.name);
}

function hasEmojiShortcodes(text) {
  return /(?<!<a)(?<!<):[A-Za-z0-9_]{2,32}:(?!\d)/.test(text);
}

async function resolveEmojiShortcodes(text, guild) {
  const names = [...new Set([...text.matchAll(/(?<!<a)(?<!<):([A-Za-z0-9_]{2,32}):(?!\d)/g)]
    .map((match) => match[1].toLowerCase()))];
  let localEmojis = [...(guild?.emojis?.cache?.values?.() || [])];
  const accessibleGuilds = [...client.guilds.cache.values()];
  const refreshedEmojis = new Map();
  const refreshGuildEmojis = async (emojiGuild) => {
    if (!emojiGuild.emojis?.fetch) return [];
    try {
      const emojis = [...(await emojiGuild.emojis.fetch()).values()];
      refreshedEmojis.set(emojiGuild.id, emojis);
      return emojis;
    } catch (error) {
      console.warn(`Gagal memuat daftar emoji guild ${emojiGuild.id} dari Discord:`, error.message);
      return [...(emojiGuild.emojis?.cache?.values?.() || [])];
    }
  };
  const cachedEmojis = () => accessibleGuilds.flatMap((cachedGuild) => [
    ...(cachedGuild.emojis?.cache?.values?.() || []),
    ...(refreshedEmojis.get(cachedGuild.id) || []),
  ]);
  let allEmojis = cachedEmojis();
  const missingNames = names.filter((name) => (
    !localEmojis.some((emoji) => emoji.name?.toLowerCase() === name)
    && !allEmojis.some((emoji) => emoji.name?.toLowerCase() === name)
  ));
  if (missingNames.length) {
    await Promise.all(accessibleGuilds.map(async (emojiGuild) => {
      if (emojiGuild.id === guild?.id || emojiGuild.emojis?.cache?.size) return;
      await refreshGuildEmojis(emojiGuild);
    }));
    if (guild?.emojis?.fetch) {
      localEmojis = await refreshGuildEmojis(guild);
    }
    allEmojis = cachedEmojis();
  }
  const unresolved = new Set();
  const resolved = text.replace(/(?<!<a)(?<!<):([A-Za-z0-9_]{2,32}):(?!\d)/g, (shortcode, name) => {
    const localMatches = localEmojis.filter((emoji) => (
      emoji.available !== false && emoji.name?.toLowerCase() === name.toLowerCase()
    ));
    const matches = localMatches.length
      ? localMatches
      : [...new Map(allEmojis
        .filter((emoji) => emoji.available !== false && emoji.name?.toLowerCase() === name.toLowerCase())
        .map((emoji) => [emoji.id, emoji])).values()];
    if (matches.length !== 1) {
      unresolved.add(shortcode);
      return shortcode;
    }
    const [emoji] = matches;
    return `<${emoji.animated ? "a" : ""}:${emoji.name}:${emoji.id}>`;
  });
  return { text: resolved, unresolved: [...unresolved] };
}

async function deferForEmojiResolution(interaction, texts) {
  if (!texts.some(hasEmojiShortcodes)) return false;
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  return true;
}

function replyAfterEmojiResolution(interaction, deferred, payload) {
  return deferred ? interaction.editReply(payload) : interaction.reply(payload);
}

function unresolvedEmojiReply(unresolved) {
  return `Emoji ${unresolved.join(", ")} tidak ditemukan atau namanya ambigu. Gunakan kode emoji lengkap <:nama:id> / <a:nama:id>, atau pastikan bot berada di server emoji dan memiliki izin Use External Emojis di channel tujuan.`;
}

function renderInviter(template, member, inviterId, total) {
  return template
    .replaceAll("{user}", `<@${member.id}>`)
    .replaceAll("{userinvite}", inviterId ? `<@${inviterId}>` : "tidak diketahui")
    .replaceAll("{total}", String(total));
}

function imageCachePath(url, extension) {
  const dataPath = config.dataPath || path.resolve(process.cwd(), "data", "guilds.json");
  const urlHash = createHash("sha256").update(url).digest("hex");
  return path.join(path.dirname(dataPath), "image-cache", `${urlHash}.${extension}`);
}

async function readCachedImage(url) {
  for (const extension of IMAGE_CACHE_EXTENSIONS) {
    const cachePath = imageCachePath(url, extension);
    try {
      const buffer = await fs.readFile(cachePath);
      if (buffer.length > 0 && buffer.length <= MAX_IMAGE_BYTES) {
        return {
          buffer,
          contentType: Object.keys(IMAGE_FORMATS).find((type) => IMAGE_FORMATS[type].extension === extension),
          filename: `vienna-${path.basename(cachePath)}`,
        };
      }
    } catch (error) {
      if (error.code !== "ENOENT") {
        console.warn(`Cache gambar ${cachePath} tidak dapat dibaca:`, error.message);
      }
    }
  }
  return null;
}

function configuredImageCachePath(configKey, extension, sourceHash = null) {
  const dataPath = config.dataPath || path.resolve(process.cwd(), "data", "guilds.json");
  const version = sourceHash ? `.${sourceHash}` : "";
  return path.join(path.dirname(dataPath), "image-cache", "configured", `${configKey}${version}.${extension}`);
}

async function readConfiguredImageCache(configKey) {
  const metadataPath = configuredImageCachePath(configKey, "json");
  try {
    const metadata = JSON.parse(await fs.readFile(metadataPath, "utf8"));
    if (!IMAGE_CACHE_EXTENSIONS.includes(metadata.extension) || typeof metadata.sourceHash !== "string") return null;
    const cacheVersion = typeof metadata.cacheId === "string"
      && /^[a-f0-9-]{36}$/i.test(metadata.cacheId)
      ? metadata.cacheId
      : metadata.sourceHash;
    let buffer;
    try {
      buffer = await fs.readFile(configuredImageCachePath(configKey, metadata.extension, cacheVersion));
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      buffer = await fs.readFile(configuredImageCachePath(configKey, metadata.extension));
    }
    if (buffer.length === 0 || buffer.length > MAX_IMAGE_BYTES) return null;
    const contentType = Object.keys(IMAGE_FORMATS)
      .find((type) => IMAGE_FORMATS[type].extension === metadata.extension);
    if (!contentType) return null;
    return {
      buffer,
      contentType,
      filename: `vienna-${configKey}.${metadata.extension}`,
      sourceHash: metadata.sourceHash,
    };
  } catch (error) {
    if (error.code !== "ENOENT") {
      console.warn(`Cache konfigurasi gambar ${configKey} tidak dapat dibaca:`, error.message);
    }
    return null;
  }
}

async function writeConfiguredImageCache(configKey, sourceUrl, asset) {
  const extension = IMAGE_FORMATS[asset.contentType]?.extension;
  if (!extension) throw new Error(`Format cache gambar ${configKey} tidak didukung.`);
  const sourceHash = createHash("sha256").update(sourceUrl).digest("hex");
  const cacheId = randomUUID();
  const imagePath = configuredImageCachePath(configKey, extension, cacheId);
  const metadataPath = configuredImageCachePath(configKey, "json");
  const imageTemporaryPath = `${imagePath}.${process.pid}.${randomUUID()}.tmp`;
  const metadataTemporaryPath = `${metadataPath}.${process.pid}.${randomUUID()}.tmp`;
  await fs.mkdir(path.dirname(imagePath), { recursive: true });
  try {
    await fs.writeFile(imageTemporaryPath, asset.buffer, { flag: "wx" });
    await fs.writeFile(metadataTemporaryPath, JSON.stringify({ sourceHash, extension, cacheId }), { flag: "wx" });
    await fs.rename(imageTemporaryPath, imagePath);
    await fs.rename(metadataTemporaryPath, metadataPath);
  } finally {
    await Promise.all([imageTemporaryPath, metadataTemporaryPath].map(async (temporaryPath) => {
      try {
        await fs.unlink(temporaryPath);
      } catch (error) {
        if (error.code !== "ENOENT") console.warn(`File sementara cache gambar ${temporaryPath} tidak dapat dibersihkan:`, error.message);
      }
    }));
  }
}

async function fetchConfiguredImageAsset(configKey, label, url = config[configKey]) {
  if (!url) throw new Error(`${label} belum dikonfigurasi.`);
  const cachedAsset = await readConfiguredImageCache(configKey);
  const sourceHash = createHash("sha256").update(url).digest("hex");
  if (cachedAsset?.sourceHash === sourceHash) return cachedAsset;
  try {
    const asset = await fetchImageAsset(url, label, { fallbackToUrlCache: false });
    try {
      await writeConfiguredImageCache(configKey, url, asset);
    } catch (error) {
      console.warn(`Gambar ${label} tersedia, tetapi cache persisten gagal diperbarui:`, error.message);
    }
    return asset;
  } catch (error) {
    if (cachedAsset) {
      console.warn(`${label}: URL tidak dapat diunduh; gambar dari cache persisten tetap digunakan.`, error.message);
      try {
        await writeConfiguredImageCache(configKey, url, cachedAsset);
      } catch (cacheError) {
        console.warn(`Cache gambar ${label} gagal diperbarui:`, cacheError.message);
      }
      return cachedAsset;
    }
    const legacyCachedAsset = await readCachedImage(url);
    if (legacyCachedAsset) {
      console.warn(`${label}: URL tidak dapat diunduh; gambar dari cache lama dipindahkan ke cache persisten dan digunakan.`, error.message);
      try {
        await writeConfiguredImageCache(configKey, url, legacyCachedAsset);
      } catch (cacheError) {
        console.warn(`Cache gambar ${label} gagal diperbarui:`, cacheError.message);
      }
      return legacyCachedAsset;
    }
    throw error;
  }
}

async function fetchImageAsset(url, label, { fallbackToUrlCache = true, cacheToDisk = true } = {}) {
  let parsedUrl;
  try {
    parsedUrl = new URL(url);
  } catch {
    throw new Error(`${label} bukan URL yang valid.`);
  }
  if (!["http:", "https:"].includes(parsedUrl.protocol)) {
    throw new Error(`${label} harus menggunakan URL HTTP atau HTTPS.`);
  }

  try {
    const response = await fetch(parsedUrl, {
      redirect: "follow",
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) {
      throw new Error(`${label} gagal diunduh (HTTP ${response.status}).`);
    }
    const contentType = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
    const imageFormat = IMAGE_FORMATS[contentType];
    if (!imageFormat) {
      throw new Error(`${label} bukan format gambar yang didukung (${contentType || "content type tidak tersedia"}).`);
    }
    const contentLength = Number(response.headers.get("content-length"));
    if (contentLength > MAX_IMAGE_BYTES) {
      throw new Error(`${label} melebihi batas ukuran 8 MB.`);
    }
    const buffer = await readLimitedResponseBuffer(response, MAX_IMAGE_BYTES, label);
    if (buffer.length === 0 || buffer.length > MAX_IMAGE_BYTES) {
      throw new Error(`${label} kosong atau melebihi batas ukuran 8 MB.`);
    }
    const cachePath = cacheToDisk ? imageCachePath(url, imageFormat.extension) : null;
    if (cachePath) {
      try {
        await fs.mkdir(path.dirname(cachePath), { recursive: true });
        await fs.writeFile(cachePath, buffer);
      } catch (error) {
        console.warn(`Gambar ${label} berhasil diunduh tetapi cache lokal gagal disimpan:`, error.message);
      }
    }
    return {
      buffer,
      contentType,
      filename: `vienna-${cachePath ? path.basename(cachePath) : `${createHash("sha256").update(url).digest("hex")}.${imageFormat.extension}`}`,
    };
  } catch (error) {
    if (!fallbackToUrlCache) throw error;
    const cachedImage = await readCachedImage(url);
    if (cachedImage) {
      console.warn(`${label} tidak dapat diunduh; memakai cache gambar yang tersimpan:`, error.message);
      return cachedImage;
    }
    throw error;
  }
}

async function fetchImage(url, label, options) {
  const image = await fetchImageAsset(url, label, options);
  return image.buffer;
}

function drawCover(context, image, width, height) {
  const scale = Math.max(width / image.width, height / image.height);
  const scaledWidth = image.width * scale;
  const scaledHeight = image.height * scale;
  context.drawImage(
    image,
    (width - scaledWidth) / 2,
    (height - scaledHeight) / 2,
    scaledWidth,
    scaledHeight,
  );
}

function drawFallbackBackground(context) {
  const gradient = context.createLinearGradient(0, 0, WELCOME_BANNER_WIDTH, WELCOME_BANNER_HEIGHT);
  gradient.addColorStop(0, "#101b2a");
  gradient.addColorStop(1, "#34495b");
  context.fillStyle = gradient;
  context.fillRect(0, 0, WELCOME_BANNER_WIDTH, WELCOME_BANNER_HEIGHT);
}

async function createWelcomeBanner(member) {
  const canvas = createCanvas(WELCOME_BANNER_WIDTH, WELCOME_BANNER_HEIGHT);
  const context = canvas.getContext("2d");
  if (config.welcomeBackgroundUrl) {
    try {
      const backgroundAsset = await fetchConfiguredImageAsset(
        "welcomeBackgroundUrl",
        "Gambar latar welcome",
      );
      const background = await loadImage(backgroundAsset.buffer);
      drawCover(context, background, WELCOME_BANNER_WIDTH, WELCOME_BANNER_HEIGHT);
      context.fillStyle = "rgba(5, 13, 24, 0.22)";
      context.fillRect(0, 0, WELCOME_BANNER_WIDTH, WELCOME_BANNER_HEIGHT);
    } catch (error) {
      console.error("Gagal memuat WELCOME_BACKGROUND_URL; banner memakai latar cadangan:", error);
      drawFallbackBackground(context);
    }
  } else {
    drawFallbackBackground(context);
  }

  const avatar = await loadImage(
    await fetchImage(member.user.displayAvatarURL({ extension: "png", size: 256 }), "Avatar member", {
      fallbackToUrlCache: false,
      cacheToDisk: false,
    }),
  );
  const centerX = WELCOME_BANNER_WIDTH / 2;
  const centerY = 84;
  const avatarRadius = 60;
  context.save();
  context.beginPath();
  context.arc(centerX, centerY, avatarRadius, 0, Math.PI * 2);
  context.clip();
  context.drawImage(avatar, centerX - avatarRadius, centerY - avatarRadius, avatarRadius * 2, avatarRadius * 2);
  context.restore();

  context.beginPath();
  context.arc(centerX, centerY, avatarRadius + 3, 0, Math.PI * 2);
  context.strokeStyle = "#ffc400";
  context.lineWidth = 4;
  context.stroke();

  context.textAlign = "center";
  context.textBaseline = "alphabetic";
  context.fillStyle = "#ffffff";
  context.font = "900 42px 'Arial Narrow', sans-serif";
  context.fillText("WELCOME", centerX, 184, 430);
  context.fillStyle = "#ffc400";
  context.font = "bold 18px sans-serif";
  context.fillText(member.displayName || member.user.username, centerX, 207, 600);
  return canvas.toBuffer("image/png");
}

function isGuildText(channel) {
  return channel && [ChannelType.GuildText, ChannelType.GuildAnnouncement].includes(channel.type);
}

function isHttpsUrl(value) {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

function getImageExtension(url) {
  const pathExtension = path.extname(url.pathname).toLowerCase();
  if (DIRECT_IMAGE_EXTENSIONS.has(pathExtension)) return pathExtension;
  const format = (url.searchParams.get("format") || url.searchParams.get("fm") || "").toLowerCase();
  return DIRECT_IMAGE_EXTENSIONS.has(`.${format}`) ? `.${format}` : "";
}

function isPinterestUrl(url) {
  return PINTEREST_HOSTS.has(url.hostname.toLowerCase());
}

function validatePublicPinterestUrl(url) {
  if (
    url.protocol !== "https:"
    || !PINTEREST_HOSTS.has(url.hostname.toLowerCase())
    || url.username
    || url.password
    || (url.port && url.port !== "443")
    || isIP(url.hostname)
  ) {
    throw new Error("Pinterest hanya menerima tautan HTTPS pin.it atau pinterest.com yang valid.");
  }
}

async function readLimitedResponseText(response, maxBytes) {
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Pinterest tidak mengembalikan data pratinjau.");
  const chunks = [];
  let byteLength = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    byteLength += value.byteLength;
    if (byteLength > maxBytes) {
      await reader.cancel();
      throw new Error("Data pratinjau Pinterest terlalu besar.");
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks, byteLength).toString("utf8");
}

async function readLimitedResponseBuffer(response, maxBytes, label) {
  const reader = response.body?.getReader();
  if (!reader) throw new Error(`${label} tidak mengembalikan data.`);
  const chunks = [];
  let byteLength = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    byteLength += value.byteLength;
    if (byteLength > maxBytes) {
      await reader.cancel();
      throw new Error(`${label} melebihi batas ukuran ${maxBytes / (1024 * 1024)} MB.`);
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks, byteLength);
}

async function resolvePinterestPin(inputUrl) {
  let pinUrl = inputUrl;
  for (let redirectCount = 0; redirectCount < 6; redirectCount += 1) {
    validatePublicPinterestUrl(pinUrl);
    if (pinUrl.hostname.toLowerCase() !== "pin.it") break;

    let redirectResponse;
    try {
      redirectResponse = await fetch(pinUrl, {
        redirect: "manual",
        signal: AbortSignal.timeout(8000),
        headers: { Accept: "text/html" },
      });
    } catch (error) {
      throw new Error(`Link pendek Pinterest tidak dapat dibuka: ${error.message}`);
    }
    if (![301, 302, 303, 307, 308].includes(redirectResponse.status)) {
      throw new Error("Pinterest tidak mengarahkan link pin.it ke pin yang dapat diproses.");
    }
    const location = redirectResponse.headers.get("location");
    await redirectResponse.body?.cancel();
    if (!location) throw new Error("Pinterest mengembalikan pengalihan tanpa alamat pin.");
    try {
      pinUrl = new URL(location, pinUrl);
    } catch {
      throw new Error("Pinterest mengembalikan alamat pin yang tidak valid.");
    }
  }

  validatePublicPinterestUrl(pinUrl);
  const pinMatch = pinUrl.pathname.match(/^\/pin\/(\d+)(?:\/|$)/);
  if (!pinMatch) {
    throw new Error("Link Pinterest tidak menunjuk ke pin publik yang didukung.");
  }
  const canonicalPinUrl = `https://www.pinterest.com/pin/${pinMatch[1]}/`;
  const oembedUrl = new URL("https://www.pinterest.com/oembed.json/");
  oembedUrl.searchParams.set("url", canonicalPinUrl);

  let response;
  try {
    response = await fetch(oembedUrl, {
      redirect: "error",
      signal: AbortSignal.timeout(8000),
      headers: { Accept: "application/json" },
    });
  } catch (error) {
    throw new Error(`Pratinjau resmi Pinterest tidak dapat diakses: ${error.message}`);
  }
  if (!response.ok) {
    if (response.status >= 300 && response.status < 400) {
      throw new Error("Pinterest mengalihkan permintaan pratinjau ke alamat yang tidak diizinkan.");
    }
    throw new Error(`Pinterest tidak dapat menyediakan pratinjau pin ini (HTTP ${response.status}).`);
  }
  const contentType = response.headers.get("content-type") || "";
  if (!contentType.toLowerCase().includes("application/json")) {
    throw new Error("Pinterest mengembalikan pratinjau dengan format yang tidak didukung.");
  }
  const contentLength = Number(response.headers.get("content-length"));
  if (contentLength > 1024 * 1024) {
    throw new Error("Data pratinjau Pinterest terlalu besar.");
  }
  const body = await readLimitedResponseText(response, 1024 * 1024);
  let metadata;
  try {
    metadata = JSON.parse(body);
  } catch {
    throw new Error("Pinterest mengembalikan data pratinjau yang tidak valid.");
  }
  if (metadata.provider_name !== "Pinterest" || metadata.type !== "rich" || typeof metadata.thumbnail_url !== "string") {
    throw new Error("Pinterest tidak menyediakan thumbnail publik untuk pin ini.");
  }

  let thumbnailUrl;
  try {
    thumbnailUrl = new URL(metadata.thumbnail_url);
  } catch {
    throw new Error("URL thumbnail Pinterest tidak valid.");
  }
  if (
    thumbnailUrl.protocol !== "https:"
    || thumbnailUrl.hostname.toLowerCase() !== "i.pinimg.com"
    || !getImageExtension(thumbnailUrl)
  ) {
    throw new Error("Thumbnail Pinterest bukan file gambar HTTPS yang didukung.");
  }
  return {
    imageUrl: thumbnailUrl.toString(),
    sourceUrl: canonicalPinUrl,
    sourceType: "pinterest",
    animated: false,
  };
}

async function resolveAnnouncementImage(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error("URL gambar tidak valid. Tempel URL gambar langsung atau tautan pin Pinterest.");
  }
  if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443")) {
    throw new Error("URL gambar harus HTTPS publik tanpa nama pengguna, kata sandi, atau port khusus.");
  }
  if (isPinterestUrl(url)) return resolvePinterestPin(url);
  if (getImageExtension(url) === ".gif") {
    return { imageUrl: url.toString(), sourceUrl: url.toString(), sourceType: "direct", animated: true };
  }
  if (getImageExtension(url)) {
    return { imageUrl: url.toString(), sourceUrl: url.toString(), sourceType: "direct", animated: false };
  }
  throw new Error(
    "URL bukan file gambar langsung yang dikenali. Gunakan URL HTTPS berakhiran .jpg, .png, .webp, .avif, atau .gif, atau tempel link Pinterest.",
  );
}

function isOfficialDiscordImageUrl(value) {
  let url;
  try {
    url = value instanceof URL ? value : new URL(value);
  } catch {
    return false;
  }
  return url.protocol === "https:"
    && !url.username
    && !url.password
    && !url.port
    && ["cdn.discordapp.com", "media.discordapp.net"].includes(url.hostname.toLowerCase());
}

async function resolveConfiguredImageUrls() {
  const imageSettings = [
    ["welcomeBackgroundUrl", "WELCOME_BACKGROUND_URL"],
    ["verifyBannerUrl", "VERIFY_BANNER_URL"],
    ["ticketBannerUrl", "TICKET_BANNER_URL"],
    ["qrisImageUrl", "QRIS_IMAGE_URL"],
    ["paymentLogImageUrl", "PAYMENT_LOG_IMAGE_URL"],
  ];
  for (const [configKey, variableName] of imageSettings) {
    const value = config[configKey];
    if (!value) continue;
    let url;
    try {
      url = new URL(value);
      if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443")) {
        throw new Error("gunakan URL HTTPS publik tanpa kredensial atau port khusus.");
      }
      if (configKey === "paymentLogImageUrl" && !isOfficialDiscordImageUrl(url)) {
        throw new Error("PAYMENT_LOG_IMAGE_URL harus berasal dari CDN resmi Discord (cdn.discordapp.com atau media.discordapp.net).");
      }
      if (isPinterestUrl(url)) {
        const resolved = await resolvePinterestPin(url);
        config[configKey] = resolved.imageUrl;
        console.log(`${variableName} diproses sebagai thumbnail publik Pinterest.`);
      }
      await fetchConfiguredImageAsset(configKey, variableName);
    } catch (error) {
      console.error(`${variableName} gagal dimuat; URL konfigurasi dipertahankan dan panel lama tidak akan ditimpa:`, error.message);
    }
  }
}

function buildTextContainer({
  title,
  description,
  accentColor,
  imageUrl,
  imageDescription,
  imageFirst = false,
  footer,
  actionRows = [],
}) {
  const container = new ContainerBuilder();
  if (accentColor !== null && accentColor !== undefined) container.setAccentColor(accentColor);
  if (imageUrl && imageFirst) {
    container.addMediaGalleryComponents(
      new MediaGalleryBuilder().addItems({
        media: { url: imageUrl },
        ...(imageDescription ? { description: imageDescription } : {}),
      }),
    );
  }
  if (title) {
    container.addTextDisplayComponents(new TextDisplayBuilder().setContent(`## ${title}`));
    container.addSeparatorComponents(
      new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small),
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
      }),
    );
  }
  if (actionRows.length > 0) {
    container.addSeparatorComponents(
      new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small),
    );
    container.addActionRowComponents(...actionRows);
  }
  if (footer) {
    container.addSeparatorComponents(
      new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small),
    );
    container.addTextDisplayComponents(new TextDisplayBuilder().setContent(`-# ${footer}`));
  }
  return container;
}

function ticketPanelComponents(panelId, orderLabel, reportLabel, questionLabel) {
  const makeTicketButton = (customId, label, defaultEmoji) => {
    const customEmojiMatch = label.match(/<a?:[A-Za-z0-9_]{2,32}:\d{17,20}>/);
    const unicodeDefaultEmoji = defaultEmoji.replace(/\uFE0F/g, "");
    const hasDefaultEmoji = label.startsWith(defaultEmoji) || label.startsWith(unicodeDefaultEmoji);
    const defaultEmojiLength = label.startsWith(defaultEmoji)
      ? defaultEmoji.length
      : unicodeDefaultEmoji.length;
    const buttonLabel = customEmojiMatch
      ? label.replace(customEmojiMatch[0], "").trim()
      : hasDefaultEmoji
        ? label.slice(defaultEmojiLength).replace(/^\uFE0F/, "").trim()
        : label;
    const button = new ButtonBuilder()
      .setCustomId(customId)
      .setStyle(ButtonStyle.Secondary);
    if (buttonLabel) button.setLabel(buttonLabel);
    if (customEmojiMatch) {
      const [, animated, emojiName, emojiId] = customEmojiMatch[0].match(/^<(a?):([A-Za-z0-9_]{2,32}):(\d{17,20})>$/);
      button.setEmoji({ id: emojiId, name: emojiName, animated: Boolean(animated) });
    } else {
      button.setEmoji(unicodeDefaultEmoji);
    }
    return button;
  };
  return new ActionRowBuilder().addComponents(
    makeTicketButton(`ticket:create:${panelId}:order`, orderLabel, "🛒"),
    makeTicketButton(`ticket:create:${panelId}:report`, reportLabel, "❗️"),
    makeTicketButton(`ticket:create:${panelId}:ask`, questionLabel, "❔"),
  );
}

function buildTicketPanelCard({ panelId, title, description, bannerUrl, bannerFilename, orderLabel, reportLabel, questionLabel }) {
  return buildTextContainer({
    title,
    description,
    imageUrl: bannerUrl ? `attachment://${bannerFilename}` : null,
    imageDescription: "Banner panel ticket Vienna",
    imageFirst: true,
    footer: "© Vienna — We Appreciate Your Support!",
    actionRows: [ticketPanelComponents(panelId, orderLabel, reportLabel, questionLabel)],
  });
}

function buildTicketWelcomeCard({ ticketId, ticketType, description, userId }) {
  const closeRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`ticket:close:${ticketId}`)
      .setLabel("Close Ticket (Admin)")
      .setEmoji("🔒")
      .setStyle(ButtonStyle.Danger),
  );
  return buildTextContainer({
    title: `${ticketType.emoji} Ticket ${ticketType.label}`,
    description,
    footer: "Channel ini hanya dapat dilihat oleh pembuat ticket, Admin ticket, dan bot.",
    actionRows: [closeRow],
  });
}

function parseTicketTopic(topic) {
  const prefix = "vienna-ticket:";
  if (!topic?.startsWith(prefix)) return null;
  try {
    const data = JSON.parse(topic.slice(prefix.length));
    if (
      data.version !== 1
      || !Object.hasOwn(TICKET_TYPES, data.type)
      || !data.creatorId
      || (!data.adminRoleId && !data.staffRoleId)
      || !data.ticketId
    ) return null;
    return data;
  } catch {
    return null;
  }
}

async function memberHasRole(interaction, roleId) {
  if (!roleId) return false;
  let member = interaction.member;
  if (hasGuildRole(member, roleId) === null) {
    try {
      member = await interaction.guild.members.fetch(interaction.user.id);
    } catch (error) {
      console.error(`Gagal memeriksa role ${roleId} untuk anggota ${interaction.user.id}:`, error);
      return false;
    }
  }
  return hasGuildRole(member, roleId) === true;
}

async function hasAdminAccess(interaction) {
  const inGuild = typeof interaction.inGuild === "function"
    ? interaction.inGuild()
    : Boolean(interaction.guildId);
  if (!inGuild) return false;
  if (interaction.user?.id && interaction.user.id === interaction.guild?.ownerId) return true;
  const permissions = interaction.memberPermissions || interaction.member?.permissions;
  if (permissions?.has(PermissionFlagsBits.ManageGuild)) return true;
  return memberHasRole(interaction, config.adminRoleId);
}

async function canManageTicket(interaction, ticket) {
  return hasAdminAccess(interaction);
}

function ticketChannelName(type, username, ticketNumber) {
  const slug = username
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 70) || "anggota";
  return `${type}-${slug}-${ticketNumber.toLowerCase()}`;
}

async function reserveTicketCode(guildId, channels) {
  const settings = store.getGuild(guildId);
  const usedCodes = new Set(
    (Array.isArray(settings.usedTicketCodes) ? settings.usedTicketCodes : [])
      .filter((code) => /^[A-Z0-9]{5}$/i.test(code))
      .map((code) => code.toUpperCase()),
  );
  for (const channel of channels.values()) {
    const ticket = parseTicketTopic(channel.topic);
    if (/^[A-Z0-9]{5}$/i.test(ticket?.ticketNumber || "")) usedCodes.add(ticket.ticketNumber.toUpperCase());
    const channelCode = channel.name?.match(/-([A-Z0-9]{5})$/i)?.[1];
    if (channelCode) usedCodes.add(channelCode.toUpperCase());
  }
  const alphabet = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const code = Array.from({ length: 5 }, () => alphabet[randomInt(alphabet.length)]).join("");
    if (usedCodes.has(code)) continue;
    await store.updateGuild(guildId, { usedTicketCodes: [...usedCodes, code] });
    return code;
  }
  throw new Error("Gagal membuat kode ticket unik setelah beberapa percobaan.");
}

function getTicketNumber(channel, ticket) {
  const channelNumber = channel.name?.match(/-([A-Z0-9]{4,})$/i)?.[1];
  return channelNumber && channelNumber.toUpperCase() === String(ticket.ticketNumber || "").toUpperCase()
    ? channelNumber.toUpperCase()
    : null;
}

function formatTicketNumber(ticketNumber) {
  if (!/^(?:[A-Z0-9]{5}|\d{4,})$/i.test(String(ticketNumber || ""))) return "Tidak tersedia";
  return `\`\`\`ansi\n\u001b[33m${ticketNumber}\u001b[0m\n\`\`\``;
}

async function handleTicketCreate(interaction, panelId, type) {
  const ticketType = TICKET_TYPES[type];
  const settings = store.getGuild(interaction.guildId);
  if (
    !ticketType
    || settings.ticketPanelId !== panelId
    || settings.ticketPanelChannelId !== interaction.channelId
  ) {
    await interaction.reply({
      content: "Panel ticket ini sudah tidak aktif. Minta administrator mengirim panel ticket terbaru.",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }
  if (interaction.user.bot) {
    await interaction.reply({ content: "Akun bot tidak dapat membuka ticket.", flags: MessageFlags.Ephemeral });
    return true;
  }

  const lockKey = `${interaction.guildId}:${interaction.user.id}`;
  if (ticketCreationLocks.has(lockKey)) {
    await interaction.reply({ content: "Ticket sedang dibuat. Tunggu sebentar.", flags: MessageFlags.Ephemeral });
    return true;
  }
  ticketCreationLocks.add(lockKey);

  let ticketChannel;
  try {
    await interaction.deferUpdate();

    const categoryId = settings[ticketType.categoryKey]
      || (type === "order" ? settings.ticketOrderCategoryId : type === "ask" ? settings.ticketAskCategoryId : null);
    const adminRoleId = config.adminRoleId || settings.ticketAdminRoleId;
    const memberRoleId = settings.ticketMemberRoleId;
    if (!categoryId || !adminRoleId || !memberRoleId) {
      return interaction.followUp({
        content: "Konfigurasi ticket belum lengkap. Administrator perlu menjalankan `/set ticket` dan mengisi kategori serta role.",
        flags: MessageFlags.Ephemeral,
      });
    }

    const isAdmin = await hasAdminAccess(interaction);
    const isMember = isAdmin || await memberHasRole(interaction, memberRoleId);
    if (!isMember) {
      return interaction.followUp({
        content: "Kamu memerlukan role Member ticket atau Admin ticket untuk membuka ticket.",
        flags: MessageFlags.Ephemeral,
      });
    }

    let category;
    let adminRole;
    let memberRole;
    try {
      [category, adminRole, memberRole] = await Promise.all([
        interaction.guild.channels.fetch(categoryId),
        interaction.guild.roles.fetch(adminRoleId),
        interaction.guild.roles.fetch(memberRoleId),
      ]);
    } catch (error) {
      if (error.code === 10003) {
        return interaction.followUp({
          content: `Kategori ticket ${ticketType.label} tidak ditemukan. Administrator perlu memperbarui pengaturan ticket.`,
          flags: MessageFlags.Ephemeral,
        });
      }
      if (error.code === 10011) {
        return interaction.followUp({
          content: "Role Admin atau Member ticket tidak ditemukan. Administrator perlu memperbarui pengaturan ticket.",
          flags: MessageFlags.Ephemeral,
        });
      }
      throw error;
    }
    const botMember = interaction.guild.members.me;
    if (!category || category.type !== ChannelType.GuildCategory) {
      return interaction.followUp({
        content: `Kategori ticket ${ticketType.label} tidak valid. Periksa pengaturan kategori di /set ticket.`,
        flags: MessageFlags.Ephemeral,
      });
    }
    if (!adminRole || !memberRole) {
      return interaction.followUp({
        content: "Role Admin atau Member ticket tidak ditemukan. Periksa kembali pengaturan `/set ticket`.",
        flags: MessageFlags.Ephemeral,
      });
    }
    if (!botMember?.permissions.has(PermissionFlagsBits.ManageChannels)) {
      return interaction.followUp({
        content: "Bot memerlukan izin Manage Channels untuk membuat ticket.",
        flags: MessageFlags.Ephemeral,
      });
    }

    const channels = await interaction.guild.channels.fetch();
    const existing = [...channels.values()].find((channel) => {
      const ticket = parseTicketTopic(channel.topic);
      return ticket
        && ticket.creatorId === interaction.user.id
        && (!isAdmin || ticket.type === type);
    });
    if (existing && !isAdmin) {
      return interaction.followUp({
        content: `Kamu masih memiliki ticket aktif: ${existing}. Tutup ticket tersebut dengan bantuan Admin sebelum membuat ticket lain.`,
        flags: MessageFlags.Ephemeral,
      });
    }

    const ticketWelcomeDescription = settings.ticketWelcomeDescription
      || "Halo {user}, silakan jelaskan kebutuhanmu. Staff kami akan segera membantu.";
    const welcomeDescriptionResult = await resolveEmojiShortcodes(ticketWelcomeDescription, interaction.guild);
    if (welcomeDescriptionResult.unresolved.length) {
      return interaction.followUp({
        content: unresolvedEmojiReply(welcomeDescriptionResult.unresolved),
        flags: MessageFlags.Ephemeral,
      });
    }

    const ticketId = randomUUID();
    const ticketNumber = await reserveTicketCode(interaction.guildId, channels);
    const botId = interaction.client.user.id || botMember.id;
    ticketChannel = await interaction.guild.channels.create({
      name: ticketChannelName(ticketType.channelPrefix, interaction.user.username, ticketNumber),
      type: ChannelType.GuildText,
      parent: category.id,
      topic: `vienna-ticket:${JSON.stringify({
        version: 1,
        type,
        creatorId: interaction.user.id,
        adminRoleId: adminRole.id,
        ticketId,
        ticketNumber,
      })}`,
      permissionOverwrites: [
        {
          id: interaction.guild.id,
          deny: [PermissionFlagsBits.ViewChannel],
        },
        {
          id: interaction.user.id,
          allow: [
            PermissionFlagsBits.ViewChannel,
            PermissionFlagsBits.SendMessages,
            PermissionFlagsBits.ReadMessageHistory,
            PermissionFlagsBits.AttachFiles,
            PermissionFlagsBits.EmbedLinks,
          ],
        },
        {
          id: adminRole.id,
          allow: [
            PermissionFlagsBits.ViewChannel,
            PermissionFlagsBits.SendMessages,
            PermissionFlagsBits.ReadMessageHistory,
            PermissionFlagsBits.AttachFiles,
            PermissionFlagsBits.EmbedLinks,
          ],
        },
        {
          id: botId,
          allow: [
            PermissionFlagsBits.ViewChannel,
            PermissionFlagsBits.SendMessages,
            PermissionFlagsBits.ReadMessageHistory,
            PermissionFlagsBits.ManageChannels,
            PermissionFlagsBits.EmbedLinks,
          ],
        },
      ],
      reason: `Ticket ${ticketType.label} dibuka oleh ${interaction.user.tag || interaction.user.id}`,
    });

    const welcomeCard = buildTicketWelcomeCard({
      ticketId,
      ticketType,
      description: welcomeDescriptionResult.text
        .replaceAll("{user}", `<@${interaction.user.id}>`),
    });
    await ticketChannel.send({
      components: [welcomeCard],
      flags: MessageFlags.IsComponentsV2,
      allowedMentions: { users: [interaction.user.id], parse: [] },
    });
    try {
      const notice = await interaction.channel.send({
        content: `<@${interaction.user.id}> ticket ${ticketType.label} berhasil dibuka: ${ticketChannel}.`,
        allowedMentions: { users: [interaction.user.id], parse: [] },
      });
      const deletionTimer = setTimeout(() => {
        notice.delete().catch((error) => {
          console.warn(`Notifikasi ticket ${notice.id} gagal dihapus otomatis:`, error);
        });
      }, 5000);
      deletionTimer.unref?.();
    } catch (error) {
      console.error(`Ticket ${ticketChannel.id} berhasil dibuat tetapi notifikasi di panel gagal dikirim:`, error);
    }
    try {
      await interaction.user.send({
        content: `Ticket ${ticketType.label} kamu berhasil dibuka: ${ticketChannel}.\nAdmin akan membantu melalui channel ticket tersebut.`,
        allowedMentions: { parse: [] },
      });
    } catch (error) {
      console.warn(`Ticket ${ticketChannel.id} berhasil dibuat, tetapi DM konfirmasi gagal dikirim ke ${interaction.user.id}:`, error.message);
    }
    return;
  } catch (error) {
    console.error(`Gagal membuat ticket ${type} untuk ${interaction.user.id} di guild ${interaction.guildId}:`, error);
    if (ticketChannel) {
      try {
        await ticketChannel.delete("Pembersihan setelah ticket gagal disiapkan");
      } catch (cleanupError) {
        console.error(`Gagal membersihkan channel ticket ${ticketChannel.id}:`, cleanupError);
      }
    }
    if (interaction.deferred || interaction.replied) {
      await interaction.followUp({
        content: "Ticket gagal dibuat. Periksa izin bot dan coba lagi.",
        flags: MessageFlags.Ephemeral,
      });
    } else {
      await interaction.reply({
        content: "Ticket gagal dibuat. Periksa izin bot dan coba lagi.",
        flags: MessageFlags.Ephemeral,
      });
    }
  } finally {
    ticketCreationLocks.delete(lockKey);
  }
  return true;
}

async function handleTicketInteraction(interaction) {
  if (interaction.customId.startsWith("ticket-setup-continue:")) {
    await handleTicketSetupContinue(interaction);
    return true;
  }
  if (interaction.customId.startsWith("ticket-setup-payment-log-continue:")) {
    await handleTicketSetupPaymentLogContinue(interaction);
    return true;
  }
  if (!interaction.customId.startsWith("ticket:")) return false;
  const [namespace, action, value, subtype] = interaction.customId.split(":");
  if (namespace !== "ticket") return false;

  if (action === "create") {
    await handleTicketCreate(interaction, value, subtype);
    return true;
  }

  const ticket = parseTicketTopic(interaction.channel?.topic);
  if (!ticket || ticket.ticketId !== value) {
    await interaction.reply({
      content: "Ticket ini sudah tidak aktif atau tombolnya tidak valid.",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }
  if (!await canManageTicket(interaction, ticket)) {
    await interaction.reply({
      content: "Hanya role Admin ticket yang dapat menutup ticket.",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  if (action === "close") {
    await interaction.reply({
      content: "Yakin ingin menghapus channel ticket ini? Tindakan ini tidak dapat dibatalkan.",
      components: [
        new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setCustomId(`ticket:confirm:${ticket.ticketId}`)
            .setLabel("Ya, tutup ticket")
            .setStyle(ButtonStyle.Danger),
          new ButtonBuilder()
            .setCustomId(`ticket:cancel:${ticket.ticketId}`)
            .setLabel("Batal")
            .setStyle(ButtonStyle.Secondary),
        ),
      ],
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  if (action === "cancel") {
    await interaction.update({ content: "Penutupan ticket dibatalkan.", components: [] });
    return true;
  }

  if (action === "confirm") {
    if (ticketCloseLocks.has(ticket.ticketId)) {
      await interaction.reply({ content: "Ticket sedang ditutup.", flags: MessageFlags.Ephemeral });
      return true;
    }
    ticketCloseLocks.add(ticket.ticketId);
    try {
      await interaction.deferUpdate();
      await interaction.channel.delete(`Ticket ditutup oleh ${interaction.user.tag || interaction.user.id}`);
    } catch (error) {
      console.error(`Gagal menutup ticket ${interaction.channelId}:`, error);
      if (interaction.deferred || interaction.replied) {
        await interaction.followUp({
          content: "Ticket gagal ditutup. Periksa izin Manage Channels bot.",
          flags: MessageFlags.Ephemeral,
        });
      }
    } finally {
      ticketCloseLocks.delete(ticket.ticketId);
    }
    return true;
  }

  await interaction.reply({ content: "Aksi ticket tidak dikenal.", flags: MessageFlags.Ephemeral });
  return true;
}

function parseHexColor(value) {
  if (!/^#?[0-9a-fA-F]{6}$/.test(value)) return null;
  return Number.parseInt(value.replace(/^#/, ""), 16);
}

function clearTicketSetupFlow(flowId) {
  const flow = ticketSetupFlows.get(flowId);
  if (flow?.timeout) clearTimeout(flow.timeout);
  ticketSetupFlows.delete(flowId);
}

function refreshTicketSetupTimeout(flowId, flow) {
  if (flow.timeout) clearTimeout(flow.timeout);
  flow.timeout = setTimeout(() => clearTicketSetupFlow(flowId), 10 * 60 * 1000);
  flow.timeout.unref?.();
}

async function handleTicketSetup(interaction) {
  const panelChannel = interaction.options.getChannel("channel", true);
  if (!isGuildText(panelChannel)) {
    return interaction.reply({
      content: "Pilih channel teks dari server ini untuk panel ticket.",
      flags: MessageFlags.Ephemeral,
    });
  }
  const bannerUrl = config.ticketBannerUrl || "";
  if (bannerUrl && !isHttpsUrl(bannerUrl)) {
    return interaction.reply({
      content: "TICKET_BANNER_URL di .env tidak valid. Gunakan URL gambar HTTPS atau kosongkan variabelnya.",
      flags: MessageFlags.Ephemeral,
    });
  }

  const settings = store.getGuild(interaction.guildId);
  if (!config.adminRoleId) {
    return interaction.reply({
      content: "Atur DISCORD_ADMIN_ROLE_ID di file .env sebelum menyiapkan panel ticket.",
      flags: MessageFlags.Ephemeral,
    });
  }
  const flowId = randomUUID();
  const flow = {
    guildId: interaction.guildId,
    userId: interaction.user.id,
    channelId: panelChannel.id,
    bannerUrl,
    adminRoleId: config.adminRoleId,
  };
  ticketSetupFlows.set(flowId, flow);
  refreshTicketSetupTimeout(flowId, flow);

  return interaction.showModal(
    new ModalBuilder()
      .setCustomId(`ticket-setup-content:${flowId}`)
      .setTitle("Judul dan Deskripsi Panel")
      .addComponents(
        textInput({
          id: "ticket-title",
          label: "Judul + emoji :nama: / <:nama:id>",
          required: true,
          value: settings.ticketTitle || "🎫 Ticket Center",
          maxLength: 256,
        }),
        textInput({
          id: "ticket-description",
          label: "Deskripsi + emoji :nama: / <:nama:id>",
          required: true,
          value: settings.ticketDescription || "Pilih jenis ticket di bawah ini untuk menghubungi tim kami secara pribadi.",
          maxLength: 1000,
          style: TextInputStyle.Paragraph,
        }),
      ),
  );
}

async function handleTicketSetupContentModal(interaction) {
  const flowId = interaction.customId.slice("ticket-setup-content:".length);
  const flow = ticketSetupFlows.get(flowId);
  if (!flow || flow.guildId !== interaction.guildId || flow.userId !== interaction.user.id) {
    return interaction.reply({
      content: "Form pengaturan ticket sudah kedaluwarsa atau bukan milikmu. Jalankan kembali `/set ticket`.",
      flags: MessageFlags.Ephemeral,
    });
  }
  refreshTicketSetupTimeout(flowId, flow);
  const titleInput = interaction.fields.getTextInputValue("ticket-title").trim();
  const descriptionInput = interaction.fields.getTextInputValue("ticket-description").trim();
  const deferred = await deferForEmojiResolution(interaction, [titleInput, descriptionInput]);
  const titleResult = await resolveEmojiShortcodes(titleInput, interaction.guild);
  const descriptionResult = await resolveEmojiShortcodes(descriptionInput, interaction.guild);
  const unresolved = [...new Set([...titleResult.unresolved, ...descriptionResult.unresolved])];
  if (unresolved.length) {
    return replyAfterEmojiResolution(interaction, deferred, {
      content: unresolvedEmojiReply(unresolved),
      flags: MessageFlags.Ephemeral,
    });
  }
  const { text: title } = titleResult;
  const { text: description } = descriptionResult;
  if (!title || !description) {
    return replyAfterEmojiResolution(interaction, deferred, {
      content: "Judul dan deskripsi panel tidak boleh kosong.",
      flags: MessageFlags.Ephemeral,
    });
  }
  Object.assign(flow, { title, description });
  return replyAfterEmojiResolution(interaction, deferred, {
    content: "Judul dan deskripsi tersimpan sementara. Lanjutkan memilih kategori dan role Member ticket.",
    components: [new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`ticket-setup-continue:${flowId}`)
        .setLabel("Pilih Kategori dan Role")
        .setStyle(ButtonStyle.Primary),
    )],
    flags: MessageFlags.Ephemeral,
  });
}

function buildTicketRoleSetupModal(flowId) {
  return new ModalBuilder()
    .setCustomId(`ticket-setup-roles:${flowId}`)
    .setTitle("Kategori dan Role Ticket")
    .addLabelComponents(
      new LabelBuilder()
        .setLabel("Kategori Purchase")
        .setChannelSelectMenuComponent(new ChannelSelectMenuBuilder()
          .setCustomId("purchase-category")
          .setChannelTypes(ChannelType.GuildCategory)
          .setMinValues(1)
          .setMaxValues(1)),
      new LabelBuilder()
        .setLabel("Kategori Report")
        .setChannelSelectMenuComponent(new ChannelSelectMenuBuilder()
          .setCustomId("report-category")
          .setChannelTypes(ChannelType.GuildCategory)
          .setMinValues(1)
          .setMaxValues(1)),
      new LabelBuilder()
        .setLabel("Kategori Question")
        .setChannelSelectMenuComponent(new ChannelSelectMenuBuilder()
          .setCustomId("question-category")
          .setChannelTypes(ChannelType.GuildCategory)
          .setMinValues(1)
          .setMaxValues(1)),
      new LabelBuilder()
        .setLabel("Role Member ticket")
        .setRoleSelectMenuComponent(new RoleSelectMenuBuilder()
          .setCustomId("member-role")
          .setMinValues(1)
          .setMaxValues(1)),
    );
}

function buildTicketPaymentLogModal(flowId) {
  return new ModalBuilder()
    .setCustomId(`ticket-setup-payment-log:${flowId}`)
    .setTitle("Channel Log Pembayaran")
    .addLabelComponents(
      new LabelBuilder()
        .setLabel("Channel Purchase Log")
        .setChannelSelectMenuComponent(new ChannelSelectMenuBuilder()
          .setCustomId("payment-log-channel")
          .setChannelTypes(ChannelType.GuildText)
          .setMinValues(1)
          .setMaxValues(1)),
    );
}

async function handleTicketSetupContinue(interaction) {
  const flowId = interaction.customId.slice("ticket-setup-continue:".length);
  const flow = ticketSetupFlows.get(flowId);
  if (!flow || flow.guildId !== interaction.guildId || flow.userId !== interaction.user.id) {
    return interaction.reply({
      content: "Pengaturan ticket sudah kedaluwarsa atau bukan milikmu. Jalankan kembali `/set ticket`.",
      flags: MessageFlags.Ephemeral,
    });
  }
  refreshTicketSetupTimeout(flowId, flow);
  return interaction.showModal(buildTicketRoleSetupModal(flowId));
}

async function handleTicketSetupPaymentLogContinue(interaction) {
  const flowId = interaction.customId.slice("ticket-setup-payment-log-continue:".length);
  const flow = ticketSetupFlows.get(flowId);
  if (!flow || flow.guildId !== interaction.guildId || flow.userId !== interaction.user.id
    || !flow.categoryIds || !flow.adminRoleId || !flow.memberRoleId) {
    return interaction.reply({
      content: "Pengaturan ticket sudah kedaluwarsa atau belum lengkap. Jalankan kembali `/set ticket`.",
      flags: MessageFlags.Ephemeral,
    });
  }
  refreshTicketSetupTimeout(flowId, flow);
  return interaction.showModal(buildTicketPaymentLogModal(flowId));
}

async function handleTicketSetupRolesModal(interaction) {
  const flowId = interaction.customId.slice("ticket-setup-roles:".length);
  const flow = ticketSetupFlows.get(flowId);
  if (!flow || flow.guildId !== interaction.guildId || flow.userId !== interaction.user.id) {
    return interaction.reply({
      content: "Pengaturan ticket sudah kedaluwarsa atau bukan milikmu. Jalankan kembali `/set ticket`.",
      flags: MessageFlags.Ephemeral,
    });
  }
  refreshTicketSetupTimeout(flowId, flow);
  const getSelectedId = (collection) => collection?.first()?.id;
  const categoryIds = {
    purchase: getSelectedId(interaction.fields.getSelectedChannels("purchase-category", true, [ChannelType.GuildCategory])),
    report: getSelectedId(interaction.fields.getSelectedChannels("report-category", true, [ChannelType.GuildCategory])),
    question: getSelectedId(interaction.fields.getSelectedChannels("question-category", true, [ChannelType.GuildCategory])),
  };
  const memberRoleId = getSelectedId(interaction.fields.getSelectedRoles("member-role", true));
  if (flow.adminRoleId === memberRoleId || memberRoleId === interaction.guildId) {
    return interaction.reply({
      content: "Role Member ticket harus berbeda dari role Admin di .env; @everyone tidak dapat digunakan.",
      flags: MessageFlags.Ephemeral,
    });
  }
  Object.assign(flow, { categoryIds, memberRoleId });
  return interaction.reply({
    content: "Kategori dan role Member ticket tersimpan sementara. Lanjutkan memilih channel Purchase Log.",
    components: [new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`ticket-setup-payment-log-continue:${flowId}`)
        .setLabel("Pilih Channel Purchase Log")
        .setStyle(ButtonStyle.Primary),
    )],
    flags: MessageFlags.Ephemeral,
  });
}

async function handleTicketSetupPaymentLogModal(interaction) {
  const flowId = interaction.customId.slice("ticket-setup-payment-log:".length);
  const flow = ticketSetupFlows.get(flowId);
  if (!flow || flow.guildId !== interaction.guildId || flow.userId !== interaction.user.id
    || !flow.categoryIds || !flow.adminRoleId || !flow.memberRoleId) {
    return interaction.reply({
      content: "Pengaturan ticket sudah kedaluwarsa atau belum lengkap. Jalankan kembali `/set ticket`.",
      flags: MessageFlags.Ephemeral,
    });
  }
  refreshTicketSetupTimeout(flowId, flow);
  const paymentLogChannelId = interaction.fields
    .getSelectedChannels("payment-log-channel", true, [ChannelType.GuildText])
    .first()?.id;
  if (!paymentLogChannelId) {
    return interaction.reply({
      content: "Pilih channel teks untuk Purchase Log.",
      flags: MessageFlags.Ephemeral,
    });
  }
  flow.paymentLogChannelId = paymentLogChannelId;
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  let newPanelMessage;
  let previousSettings;
  let settingsSaved = false;
  let successReply;
  try {
    const [channel, purchaseCategory, reportCategory, questionCategory, adminRole, memberRole, paymentLogChannel] = await Promise.all([
      interaction.guild.channels.fetch(flow.channelId),
      interaction.guild.channels.fetch(flow.categoryIds.purchase),
      interaction.guild.channels.fetch(flow.categoryIds.report),
      interaction.guild.channels.fetch(flow.categoryIds.question),
      interaction.guild.roles.fetch(flow.adminRoleId),
      interaction.guild.roles.fetch(flow.memberRoleId),
      interaction.guild.channels.fetch(paymentLogChannelId),
    ]);
    if (!isGuildText(channel)) return interaction.editReply("Channel panel harus berupa channel teks di server ini.");
    if (
      !purchaseCategory || purchaseCategory.type !== ChannelType.GuildCategory
      || !reportCategory || reportCategory.type !== ChannelType.GuildCategory
      || !questionCategory || questionCategory.type !== ChannelType.GuildCategory
    ) return interaction.editReply("Salah satu kategori ticket tidak valid. Ulangi `/set ticket` dan periksa ID kategori.");
    if (!adminRole || !memberRole) return interaction.editReply("Role Admin atau Member ticket tidak ditemukan. Ulangi `/set ticket`.");
    if (!isGuildText(paymentLogChannel)) return interaction.editReply("Channel Purchase Log harus berupa channel teks di server ini.");

    const botMember = interaction.guild.members.me;
    if (!botMember?.permissions.has(PermissionFlagsBits.ManageChannels)) {
      return interaction.editReply("Bot memerlukan izin Manage Channels untuk membuat dan menutup ticket.");
    }
    const panelPermissions = channel.permissionsFor(botMember);
    if (!panelPermissions?.has(PermissionFlagsBits.ViewChannel)
      || !panelPermissions.has(PermissionFlagsBits.SendMessages)
      || (flow.bannerUrl && !panelPermissions.has(PermissionFlagsBits.AttachFiles))) {
      return interaction.editReply("Bot memerlukan izin View Channel dan Send Messages di channel panel, serta Attach Files jika memakai banner.");
    }
    const logPermissions = paymentLogChannel.permissionsFor(botMember);
    if (!logPermissions?.has(PermissionFlagsBits.ViewChannel)
      || !logPermissions.has(PermissionFlagsBits.SendMessages)
      || !logPermissions.has(PermissionFlagsBits.ReadMessageHistory)) {
      return interaction.editReply("Bot memerlukan izin View Channel, Send Messages, dan Read Message History di channel Purchase Log.");
    }

    previousSettings = store.getGuild(interaction.guildId);
    let existingPanel = null;
    if (
      previousSettings.ticketPanelChannelId === channel.id
      && previousSettings.ticketPanelId
      && previousSettings.ticketPanelMessageId
    ) {
      try {
        const savedPanel = await channel.messages.fetch(previousSettings.ticketPanelMessageId);
        if (messageComponentsContainCustomId(
          savedPanel,
          `ticket:create:${previousSettings.ticketPanelId}:order`,
        )) {
          existingPanel = savedPanel;
        }
      } catch (error) {
        if (error.code !== 10008 && error.message !== "Unknown Message") throw error;
      }
    }

    const isLegacyPanel = Boolean(existingPanel?.embeds?.length || existingPanel?.content);
    const panelId = existingPanel && !isLegacyPanel
      ? previousSettings.ticketPanelId
      : randomUUID();
    const bannerAsset = flow.bannerUrl
      ? await fetchConfiguredImageAsset("ticketBannerUrl", "Banner panel ticket", flow.bannerUrl)
      : null;
    const panelPayload = {
      components: [buildTicketPanelCard({
        panelId,
        title: flow.title,
        description: flow.description,
        bannerUrl: bannerAsset ? `attachment://${bannerAsset.filename}` : null,
        bannerFilename: bannerAsset?.filename,
        orderLabel: "Buy",
        reportLabel: "Report",
        questionLabel: "Ask",
      })],
      flags: MessageFlags.IsComponentsV2,
      files: bannerAsset ? [{ attachment: bannerAsset.buffer, name: bannerAsset.filename }] : [],
      allowedMentions: { parse: [] },
    };
    const panelSettings = {
      ticketPanelId: panelId,
      ticketPanelMessageId: existingPanel && !isLegacyPanel ? existingPanel.id : null,
      ticketPanelChannelId: channel.id,
      ticketPurchaseCategoryId: purchaseCategory.id,
      ticketReportCategoryId: reportCategory.id,
      ticketQuestionCategoryId: questionCategory.id,
      ticketAdminRoleId: adminRole.id,
      ticketMemberRoleId: memberRole.id,
      purchaseLogChannelId: paymentLogChannel.id,
      ticketBannerUrl: flow.bannerUrl,
      ticketTitle: flow.title,
      ticketDescription: flow.description,
      ticketOrderButtonLabel: "Buy",
      ticketReportButtonLabel: "Report",
      ticketAskButtonLabel: "Ask",
    };
    settingsSaved = true;
    await store.updateGuild(interaction.guildId, panelSettings);

    if (existingPanel && !isLegacyPanel) {
      await existingPanel.edit({ ...panelPayload, attachments: [] });
    } else {
      newPanelMessage = await channel.send(panelPayload);
      await store.updateGuild(interaction.guildId, {
        ticketPanelMessageId: newPanelMessage.id,
      });
      if (existingPanel) {
        try {
          await existingPanel.delete();
        } catch (error) {
          console.warn(`Panel ticket lama ${existingPanel.id} berhasil diganti, tetapi gagal dihapus:`, error.message);
        }
      }
    }
    clearTicketSetupFlow(flowId);
    successReply =
      existingPanel && !isLegacyPanel
        ? `Panel ticket di ${channel} berhasil diperbarui tanpa membuat pesan baru.`
        : `Panel ticket berhasil dikirim ke ${channel}. Bot akan mengirim konfirmasi pembukaan ticket melalui DM.`;
  } catch (error) {
    console.error(`Gagal mengirim atau menyimpan panel ticket pada guild ${interaction.guildId}:`, error);
    if (newPanelMessage) {
      try {
        await newPanelMessage.delete();
      } catch (cleanupError) {
        console.error(`Gagal menghapus panel ticket yang konfigurasinya tidak tersimpan (${newPanelMessage.id}):`, cleanupError);
      }
    }
    if (settingsSaved && previousSettings) {
      const currentKeys = [
        "ticketPanelId",
        "ticketPanelMessageId",
        "ticketPanelChannelId",
        "ticketPurchaseCategoryId",
        "ticketReportCategoryId",
        "ticketQuestionCategoryId",
        "ticketAdminRoleId",
        "ticketMemberRoleId",
        "purchaseLogChannelId",
        "ticketBannerUrl",
        "ticketTitle",
        "ticketDescription",
        "ticketOrderButtonLabel",
        "ticketReportButtonLabel",
        "ticketAskButtonLabel",
      ];
      try {
        await store.updateGuild(interaction.guildId, Object.fromEntries(
          currentKeys.map((key) => [key, previousSettings[key]]),
        ));
      } catch (rollbackError) {
        console.error(`Gagal memulihkan konfigurasi ticket guild ${interaction.guildId}:`, rollbackError);
      }
    }
    return interaction.editReply("Panel ticket gagal disiapkan. Periksa izin bot, ID kategori/role/channel, lalu coba lagi.");
  }
  return interaction.editReply(successReply);
}

async function handleWelcome(interaction) {
  const channel = interaction.options.getChannel("channel", true);
  if (!canSend(channel, PermissionFlagsBits.SendMessages)) {
    return interaction.reply({ content: "Bot tidak memiliki izin mengirim pesan di channel itu.", flags: MessageFlags.Ephemeral });
  }
  const titleInput = interaction.options.getString("judul")?.trim() || "";
  const descriptionInput = interaction.options.getString("deskripsi")?.trim() || "";
  const deferred = await deferForEmojiResolution(interaction, [titleInput, descriptionInput]);
  const titleResult = await resolveEmojiShortcodes(titleInput, interaction.guild);
  const descriptionResult = await resolveEmojiShortcodes(descriptionInput, interaction.guild);
  const unresolved = [...new Set([...titleResult.unresolved, ...descriptionResult.unresolved])];
  if (unresolved.length) {
    return replyAfterEmojiResolution(interaction, deferred, {
      content: unresolvedEmojiReply(unresolved),
      flags: MessageFlags.Ephemeral,
    });
  }
  const title = titleResult.text;
  const description = descriptionResult.text;
  await store.updateGuild(interaction.guildId, {
    welcomeChannelId: channel.id,
    welcomeTitle: title,
    welcomeDescription: description,
  });
  return replyAfterEmojiResolution(interaction, deferred, {
    content: `Pengaturan welcome disimpan untuk ${channel}.`,
    flags: MessageFlags.Ephemeral,
  });
}

async function handleOrderChannelSetup(interaction) {
  const channel = interaction.options.getChannel("channel", true);
  if (!isGuildText(channel)) {
    return interaction.reply({
      content: "Pilih channel teks dari server ini sebagai tujuan tombol ORDER.",
      flags: MessageFlags.Ephemeral,
    });
  }
  await store.updateGuild(interaction.guildId, { orderChannelId: channel.id });
  return interaction.reply({
    content: `Channel tujuan tombol ORDER disimpan: ${channel}.`,
    flags: MessageFlags.Ephemeral,
  });
}

async function handleVerificationPanel(interaction, selectedSettings = null) {
  const currentSettings = store.getGuild(interaction.guildId);
  const verificationChannelId = selectedSettings?.channelId || currentSettings.verificationChannelId;
  const verificationRoleId = selectedSettings?.roleId || currentSettings.verificationRoleId;
  const resetRoleId = selectedSettings?.resetRoleId || currentSettings.verificationResetRoleId;
  if (!verificationChannelId || !verificationRoleId || !resetRoleId) {
    return interaction.reply({
      content: "Konfigurasi verifikasi belum lengkap. Jalankan `/set verify` untuk memilih channel panel dan role.",
      flags: MessageFlags.Ephemeral,
    });
  }
  if (verificationRoleId === resetRoleId || verificationRoleId === interaction.guildId
    || resetRoleId === interaction.guildId) {
    return interaction.reply({
      content: "Role verifikasi dan role izin reset harus berbeda; @everyone tidak dapat digunakan.",
      flags: MessageFlags.Ephemeral,
    });
  }
  if (!isHttpsUrl(config.verifyBannerUrl)) {
    return interaction.reply({
      content: "VERIFY_BANNER_URL harus berupa URL gambar HTTPS yang valid di environment hosting.",
      flags: MessageFlags.Ephemeral,
    });
  }
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  let panelMessage;
  try {
    const [channel, role, resetRole] = await Promise.all([
      interaction.guild.channels.fetch(verificationChannelId),
      interaction.guild.roles.fetch(verificationRoleId),
      interaction.guild.roles.fetch(resetRoleId),
    ]);
    if (!isGuildText(channel)) {
      return interaction.editReply("Channel panel verifikasi harus berupa channel teks di server ini.");
    }
    if (!role || !resetRole) {
      return interaction.editReply("Role verifikasi atau role izin reset tidak ditemukan di server ini.");
    }
    if (!canSend(channel, PermissionFlagsBits.SendMessages)
      || !canSend(channel, PermissionFlagsBits.AttachFiles)) {
      return interaction.editReply("Bot memerlukan izin Send Messages dan Attach Files di channel panel verifikasi.");
    }
    const botMember = interaction.guild.members.me;
    if (!botMember?.permissions.has(PermissionFlagsBits.ManageRoles) || !role.editable) {
      return interaction.editReply("Bot tidak dapat mengelola role verifikasi tersebut. Periksa izin dan hierarki role bot.");
    }

    const bannerAsset = await fetchConfiguredImageAsset("verifyBannerUrl", "Banner panel verifikasi");
    panelMessage = await channel.send({
      components: [buildVerificationCard({
        bannerUrl: `attachment://${bannerAsset.filename}`,
        avatarUrl: interaction.guild.iconURL({ extension: "png", size: 256 })
          || interaction.client.user.displayAvatarURL({ extension: "png", size: 256 }),
        role,
        isSuccess: false,
      })],
      flags: MessageFlags.IsComponentsV2,
      files: [{ attachment: bannerAsset.buffer, name: bannerAsset.filename }],
    });
    await store.updateGuild(interaction.guildId, {
      verificationChannelId,
      verificationRoleId,
      verificationResetRoleId: resetRoleId,
      verificationPanelMessageId: panelMessage.id,
    });
    return interaction.editReply(`Panel verifikasi dikirim ke ${channel}. Pengaturan role verifikasi dan izin reset juga disimpan.`);
  } catch (error) {
    console.error(`Gagal mengatur panel verifikasi pada guild ${interaction.guildId}:`, error);
    if (panelMessage) {
      try {
        await panelMessage.delete();
      } catch (cleanupError) {
        console.error(`Gagal menghapus panel verifikasi yang konfigurasinya tidak tersimpan (${panelMessage.id}):`, cleanupError);
      }
    }
    return interaction.editReply("Panel verifikasi gagal disiapkan. Periksa channel, role, izin bot, dan URL banner.");
  }
}

function buildVerificationCard({
  bannerUrl,
  avatarUrl,
  role,
  member,
  serverNickname,
  isSuccess,
}) {
  const statusText = isSuccess
    ? `## Identitas Terverifikasi\n${member} berhasil menyelesaikan verifikasi dan mendapatkan ${role}.\n\n**Nama server**\n${serverNickname}`
    : "## Verifikasi Identitas\nStatus: **Belum terverifikasi**\n\nLakukan verifikasi untuk mendapatkan akses ke server.";
  const statusLabel = isSuccess ? "VERIFIKASI BERHASIL" : "VERIFIKASI ANGGOTA";
  const content = `### ${statusLabel}\n${statusText}`;
  const card = new ContainerBuilder()
    .addSectionComponents(
      new SectionBuilder()
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(content))
        .setThumbnailAccessory(
          new ThumbnailBuilder()
            .setURL(avatarUrl)
            .setDescription(isSuccess ? `Foto profil ${member.user.username}` : "Ikon server Vienna"),
        ),
    )
    .addMediaGalleryComponents(
      new MediaGalleryBuilder().addItems({
        media: { url: bannerUrl },
        description: "Banner verifikasi Vienna",
      }),
    );

  if (isSuccess) {
    card.addSeparatorComponents(
      new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small),
    );
    card.addTextDisplayComponents(
      new TextDisplayBuilder().setContent("Status: **Terverifikasi**"),
    );
  }
  card.addSeparatorComponents(
    new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small),
  );
  card.addActionRowComponents(
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`verify:${role.id}`)
        .setLabel("✦ Verifikasi Sekarang")
        .setStyle(ButtonStyle.Secondary),
    ),
  );
  return card;
}

async function findPanelMessage(channel, savedMessageId, matches, label, validateSavedMessage = false) {
  if (savedMessageId) {
    try {
      const savedMessage = await channel.messages.fetch(savedMessageId);
      if (!validateSavedMessage || matches(savedMessage)) return savedMessage;
    } catch (error) {
      if (error.code !== 10008 && error.message !== "Unknown Message") {
        console.warn(`${label} tersimpan tidak dapat diambil di channel ${channel.id}; mencari panel di pesan terbaru:`, error.message);
      }
    }
  }
  const messages = await channel.messages.fetch({ limit: 100 });
  return messages.find((message) => message.author.id === client.user.id && matches(message)) || null;
}

function messageComponentsContainCustomId(message, customId) {
  const hasCustomId = (value) => {
    if (!value) return false;
    if (Array.isArray(value)) return value.some(hasCustomId);
    if (typeof value !== "object") return false;
    if (value.customId === customId || value.custom_id === customId) return true;
    if (typeof value.toJSON === "function" && hasCustomId(value.toJSON())) return true;
    return Object.values(value).some(hasCustomId);
  };
  return hasCustomId(message.components);
}

async function syncTicketPanel(guild, settings) {
  const panelChannelId = settings.ticketPanelChannelId;
  if (!settings.ticketPanelId || !panelChannelId) return;
  let channel;
  try {
    channel = await guild.channels.fetch(panelChannelId);
    if (!isGuildText(channel)) throw new Error("Channel panel tersimpan bukan channel teks.");
    const orderCustomId = `ticket:create:${settings.ticketPanelId}:order`;
    const panelMessage = await findPanelMessage(
      channel,
      settings.ticketPanelMessageId,
      (message) => messageComponentsContainCustomId(message, orderCustomId),
      "Pesan panel ticket",
    );
    if (!panelMessage) return;
    const bannerAsset = config.ticketBannerUrl
      ? await fetchConfiguredImageAsset("ticketBannerUrl", "Banner panel ticket")
      : null;
    const buttonLabels = await resolveTicketPanelButtonLabels(settings, guild);
    const titleResult = await resolveEmojiShortcodes(
      settings.ticketTitle || "🎫 Ticket Center",
      guild,
    );
    const descriptionResult = await resolveEmojiShortcodes(
      settings.ticketDescription || "Pilih jenis ticket di bawah ini untuk menghubungi tim kami secara pribadi.",
      guild,
    );
    const unresolvedEmojiCodes = [...new Set([
      ...titleResult.unresolved,
      ...descriptionResult.unresolved,
    ])];
    if (unresolvedEmojiCodes.length) {
      console.warn(`Shortcode emoji panel ticket guild ${guild.id} tidak dapat dipetakan: ${unresolvedEmojiCodes.join(", ")}.`);
      return;
    }
    const panelPayload = {
      components: [buildTicketPanelCard({
        panelId: settings.ticketPanelId,
        title: titleResult.text,
        description: descriptionResult.text,
        bannerUrl: bannerAsset ? `attachment://${bannerAsset.filename}` : null,
        bannerFilename: bannerAsset?.filename,
        ...buttonLabels,
      })],
      flags: MessageFlags.IsComponentsV2,
      files: bannerAsset ? [{ attachment: bannerAsset.buffer, name: bannerAsset.filename }] : [],
      attachments: [],
      allowedMentions: { parse: [] },
    };
    const persistSyncedSettings = (messageId) => store.updateGuild(guild.id, {
      ticketPanelMessageId: messageId,
      ticketPanelChannelId: panelChannelId,
      ticketPurchaseCategoryId: settings.ticketPurchaseCategoryId || settings.ticketOrderCategoryId,
      ticketReportCategoryId: settings.ticketReportCategoryId,
      ticketQuestionCategoryId: settings.ticketQuestionCategoryId || settings.ticketAskCategoryId,
      ticketOrderButtonLabel: buttonLabels.orderLabel,
      ticketReportButtonLabel: buttonLabels.reportLabel,
      ticketAskButtonLabel: buttonLabels.questionLabel,
      ticketBannerUrl: config.ticketBannerUrl || "",
      ticketTitle: titleResult.text,
      ticketDescription: descriptionResult.text,
    });
    const activePanelMessage = panelMessage;
    if (activePanelMessage.embeds?.length || activePanelMessage.content) {
      const replacementMessage = await channel.send(panelPayload);
      await persistSyncedSettings(replacementMessage.id);
      try {
        await activePanelMessage.delete();
      } catch (error) {
        console.warn(
          `Panel ticket lama ${activePanelMessage.id} berhasil diganti, tetapi gagal dihapus dari channel ${channel.id}:`,
          error.message,
        );
      }
      console.log(`Panel ticket lama guild ${guild.id} diganti dengan Components V2.`);
      return;
    }
    await activePanelMessage.edit(panelPayload);
    await persistSyncedSettings(activePanelMessage.id);
    console.log(`Panel ticket guild ${guild.id} disinkronkan dengan konfigurasi terbaru.`);
  } catch (error) {
    console.error(`Gagal memperbarui panel ticket guild ${guild.id}:`, error);
  }
}

async function syncVerificationPanel(guild, settings) {
  if (!settings.verificationChannelId || !settings.verificationRoleId || !isHttpsUrl(config.verifyBannerUrl)) {
    console.warn(`Panel verifikasi guild ${guild.id} tidak disinkronkan; jalankan /set verify dan pastikan VERIFY_BANNER_URL valid.`);
    return;
  }
  try {
    const [channel, role] = await Promise.all([
      guild.channels.fetch(settings.verificationChannelId),
      guild.roles.fetch(settings.verificationRoleId),
    ]);
    if (!isGuildText(channel) || !role) {
      throw new Error("Channel atau role verifikasi tidak valid di server ini.");
    }
    const panelMessage = await findPanelMessage(
      channel,
      settings.verificationPanelMessageId,
      (message) => messageComponentsContainCustomId(message, `verify:${role.id}`),
      "Pesan panel verifikasi",
    );
    if (!panelMessage) {
      console.warn(`Panel verifikasi guild ${guild.id} tidak ditemukan; tidak membuat duplikat otomatis. Jika panel benar-benar terhapus, jalankan /panel verif sekali.`);
      return;
    }
    const bannerAsset = await fetchConfiguredImageAsset("verifyBannerUrl", "Banner panel verifikasi");
    const panelPayload = {
      components: [buildVerificationCard({
        bannerUrl: `attachment://${bannerAsset.filename}`,
        avatarUrl: guild.iconURL({ extension: "png", size: 256 })
          || client.user.displayAvatarURL({ extension: "png", size: 256 }),
        role,
        isSuccess: false,
      })],
      flags: MessageFlags.IsComponentsV2,
      files: [{ attachment: bannerAsset.buffer, name: bannerAsset.filename }],
      attachments: [],
    };
    const activePanelMessage = panelMessage;
    await activePanelMessage.edit(panelPayload);
    if (settings.verificationPanelMessageId !== activePanelMessage.id) {
      await store.updateGuild(guild.id, { verificationPanelMessageId: activePanelMessage.id });
    }
  } catch (error) {
    console.error(`Gagal memperbarui panel verifikasi guild ${guild.id}:`, error);
  }
}

function buildPricelistModal(flowId, flow = {}) {
  return new ModalBuilder()
    .setCustomId(`pricelist-submit:${flowId}`)
    .setTitle("Buat Pricelist")
    .addComponents(
      textInput({
        id: "image",
        label: "Image URL (Optional)",
        required: false,
        value: flow.imageSourceUrl || "",
        maxLength: 1000,
      }),
      textInput({
        id: "description",
        label: "Description + emoji :name: / <:name:id>",
        required: true,
        value: flow.description || "",
        maxLength: 4000,
        style: TextInputStyle.Paragraph,
      }),
    );
}

function buildPricelistCard(flow, { preview = false } = {}) {
  const orderButton = new ButtonBuilder()
    .setLabel("ORDER")
    .setEmoji("🛒")
    .setStyle(ButtonStyle.Link)
    .setURL(`https://discord.com/channels/${flow.guildId}/${flow.orderChannelId}`);
  const container = new ContainerBuilder();

  if (flow.imageUrl) {
    container.addMediaGalleryComponents(
      new MediaGalleryBuilder().addItems({
        media: { url: flow.imageUrl },
        description: "Banner pricelist",
      }),
    );
  }
  container.addTextDisplayComponents(new TextDisplayBuilder().setContent(flow.description));
  if (flow.imageSourceType === "pinterest" && flow.imageSourceUrl) {
    container.addTextDisplayComponents(
      new TextDisplayBuilder().setContent(`[Sumber gambar Pinterest](${flow.imageSourceUrl})`),
    );
  }

  if (preview) {
    const flowId = flow.id;
    container.addSeparatorComponents(
      new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small),
    );
    container.addActionRowComponents(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`pricelist-action:${flowId}:edit`)
          .setLabel("Edit")
          .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
          .setCustomId(`pricelist-action:${flowId}:send`)
          .setLabel("Kirim")
          .setStyle(ButtonStyle.Success),
        new ButtonBuilder()
          .setCustomId(`pricelist-action:${flowId}:cancel`)
          .setLabel("Batal")
          .setStyle(ButtonStyle.Danger),
      ),
    );
  }
  container.addSeparatorComponents(
    new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small),
  );
  container.addActionRowComponents(new ActionRowBuilder().addComponents(orderButton));
  container.addSeparatorComponents(
    new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small),
  );
  container.addTextDisplayComponents(
    new TextDisplayBuilder().setContent("-# Powered by Vienna • Support Server"),
  );
  return container;
}

function clearPricelistFlow(flowId) {
  const flow = pricelistFlows.get(flowId);
  if (flow?.timeout) clearTimeout(flow.timeout);
  pricelistFlows.delete(flowId);
}

async function handlePricelist(interaction) {
  if (!await hasAdminAccess(interaction)) {
    return interaction.reply({
      content: "Perintah `/pricelist` hanya dapat digunakan administrator server.",
      flags: MessageFlags.Ephemeral,
    });
  }
  const orderChannelId = store.getGuild(interaction.guildId).orderChannelId;
  if (!orderChannelId) {
    return interaction.reply({
      content: "Channel tujuan ORDER belum diatur. Jalankan `/set order` terlebih dahulu.",
      flags: MessageFlags.Ephemeral,
    });
  }
  const destination = interaction.channel;
  if (!isGuildText(destination) || !canSend(destination, PermissionFlagsBits.SendMessages)) {
    return interaction.reply({
      content: "Jalankan `/pricelist` di channel teks tempat pricelist akan dikirim; bot juga harus memiliki izin Send Messages.",
      flags: MessageFlags.Ephemeral,
    });
  }
  let orderChannel;
  try {
    orderChannel = await interaction.guild.channels.fetch(orderChannelId);
  } catch (error) {
    console.error(`Gagal mengambil channel tujuan ORDER ${orderChannelId} pada guild ${interaction.guildId}:`, error);
    return interaction.reply({
      content: "Channel tujuan ORDER tidak dapat ditemukan di server ini. Atur ulang dengan `/set order`.",
      flags: MessageFlags.Ephemeral,
    });
  }
  if (!isGuildText(orderChannel)) {
    return interaction.reply({
      content: "Channel tujuan ORDER tersimpan bukan channel teks yang valid. Atur ulang dengan `/set order`.",
      flags: MessageFlags.Ephemeral,
    });
  }

  const flowId = randomUUID();
  const flow = {
    id: flowId,
    guildId: interaction.guildId,
    userId: interaction.user.id,
    channelId: destination.id,
    orderChannelId: orderChannel.id,
    description: "",
    imageSourceUrl: "",
    imageSourceType: "none",
    imageUrl: "",
  };
  flow.timeout = setTimeout(() => clearPricelistFlow(flowId), 10 * 60 * 1000);
  flow.timeout.unref?.();
  pricelistFlows.set(flowId, flow);
  return interaction.showModal(buildPricelistModal(flowId, flow));
}

async function handlePricelistModal(interaction) {
  const flowId = interaction.customId.slice("pricelist-submit:".length);
  const flow = pricelistFlows.get(flowId);
  if (!flow || flow.guildId !== interaction.guildId || flow.userId !== interaction.user.id) {
    return interaction.reply({
      content: "Form pricelist sudah kedaluwarsa atau bukan milikmu. Jalankan kembali `/pricelist`.",
      flags: MessageFlags.Ephemeral,
    });
  }

  const imageUrl = interaction.fields.getTextInputValue("image").trim();
  const descriptionInput = interaction.fields.getTextInputValue("description").trim();
  if (!descriptionInput) {
    return interaction.reply({
      content: "Description pricelist tidak boleh kosong.",
      flags: MessageFlags.Ephemeral,
    });
  }
  await interaction.deferReply({
    flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2,
  });
  const descriptionResult = await resolveEmojiShortcodes(
    descriptionInput,
    interaction.guild,
  );
  if (descriptionResult.unresolved.length) {
    return interaction.editReply({
      components: [buildTextContainer({ description: unresolvedEmojiReply(descriptionResult.unresolved) })],
      flags: MessageFlags.IsComponentsV2,
    });
  }
  const description = descriptionResult.text;
  let resolvedImage = { imageUrl: "", sourceUrl: "", sourceType: "none", animated: false };
  if (imageUrl) {
    try {
      resolvedImage = await resolveAnnouncementImage(imageUrl);
    } catch (error) {
      return interaction.editReply({
        components: [buildTextContainer({
          description: `Image URL tidak dapat digunakan: ${error.message}`,
        })],
        flags: MessageFlags.IsComponentsV2,
      });
    }
  }

  flow.description = description;
  flow.imageUrl = resolvedImage.imageUrl;
  flow.imageSourceUrl = resolvedImage.sourceUrl;
  flow.imageSourceType = resolvedImage.sourceType;
  return interaction.editReply({
    components: [buildPricelistCard(flow, { preview: true })],
    flags: MessageFlags.IsComponentsV2,
  });
}

async function handlePricelistComponents(interaction) {
  if (!interaction.isButton?.() || !interaction.customId.startsWith("pricelist-action:")) return false;
  const [, flowId, action] = interaction.customId.split(":");
  const flow = pricelistFlows.get(flowId);
  if (!flow) {
    await interaction.reply({
      content: "Preview pricelist sudah kedaluwarsa. Jalankan kembali `/pricelist`.",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }
  if (interaction.user.id !== flow.userId || interaction.guildId !== flow.guildId) {
    await interaction.reply({
      content: "Tombol preview ini hanya dapat digunakan oleh administrator yang membuat pricelist.",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }
  if (action === "edit") {
    await interaction.showModal(buildPricelistModal(flowId, flow));
    return true;
  }
  if (action === "cancel") {
    clearPricelistFlow(flowId);
    await interaction.update({
      components: [buildTextContainer({ description: "Pembuatan pricelist dibatalkan." })],
      flags: MessageFlags.IsComponentsV2,
    });
    return true;
  }
  if (action !== "send") {
    await interaction.reply({ content: "Aksi pricelist tidak dikenal.", flags: MessageFlags.Ephemeral });
    return true;
  }

  await interaction.deferUpdate();
  let destination;
  let orderChannel;
  try {
    [destination, orderChannel] = await Promise.all([
      interaction.guild.channels.fetch(flow.channelId),
      interaction.guild.channels.fetch(flow.orderChannelId),
    ]);
  } catch (error) {
    console.error(`Gagal memeriksa channel pricelist atau order pada guild ${flow.guildId}:`, error);
  }
  if (
    !isGuildText(destination)
    || !canSend(destination, PermissionFlagsBits.SendMessages)
    || !isGuildText(orderChannel)
  ) {
    await interaction.editReply({
      components: [buildTextContainer({
        description: "Channel tujuan atau channel ORDER tidak tersedia, atau bot tidak dapat mengirim pesan ke channel pricelist.",
      })],
      flags: MessageFlags.IsComponentsV2,
    });
    return true;
  }

  try {
    await destination.send({
      components: [buildPricelistCard(flow)],
      flags: MessageFlags.IsComponentsV2,
      allowedMentions: { parse: [] },
    });
  } catch (error) {
    console.error(`Gagal mengirim pricelist ke channel ${destination.id}:`, error);
    await interaction.editReply({
      components: [buildTextContainer({ description: "Pricelist gagal dikirim. Periksa izin bot dan coba lagi." })],
      flags: MessageFlags.IsComponentsV2,
    });
    return true;
  }
  clearPricelistFlow(flowId);
  await interaction.editReply({
    components: [buildTextContainer({ description: `Pricelist berhasil dikirim ke ${destination}.` })],
    flags: MessageFlags.IsComponentsV2,
  });
  return true;
}

async function handleAnnouncement(interaction) {
  const channel = interaction.options.getChannel("channel", true);
  if (!isGuildText(channel)) {
    return interaction.reply({
      content: "Pilih channel teks yang valid untuk mengirim pengumuman.",
      flags: MessageFlags.Ephemeral,
    });
  }
  if (!canSend(channel, PermissionFlagsBits.SendMessages)) {
    return interaction.reply({
      content: "Bot tidak memiliki izin mengirim pesan di channel itu.",
      flags: MessageFlags.Ephemeral,
    });
  }
  const modal = new ModalBuilder()
    .setCustomId(`announcement:${channel.id}`)
    .setTitle("Isi pengumuman")
    .addComponents(
      textInput({
        id: "title",
        label: "Judul + emoji :nama: / <:nama:id>",
        required: false,
        maxLength: 256,
      }),
      textInput({
        id: "description",
        label: "Deskripsi + emoji :nama: / <:nama:id>",
        required: false,
        maxLength: 4000,
        style: TextInputStyle.Paragraph,
      }),
      textInput({
        id: "image",
        label: "URL gambar/GIF atau Pinterest",
        required: false,
        maxLength: 1000,
      }),
      textInput({
        id: "color",
        label: "Warna HEX, contoh #C9A45C (opsional)",
        required: false,
        maxLength: 7,
      }),
    ).addComponents(
      textInput({
        id: "footer",
        label: "Footer + emoji :nama: / <:nama:id>",
        required: false,
        maxLength: 200,
      }),
    );
  return interaction.showModal(modal);
}

function buildAnnouncementChoices(flowId) {
  const sendButton = new ButtonBuilder()
    .setCustomId(`announcement-action:${flowId}:send`)
    .setLabel("Kirim pengumuman")
    .setStyle(ButtonStyle.Success);
  const cancelButton = new ButtonBuilder()
    .setCustomId(`announcement-action:${flowId}:cancel`)
    .setLabel("Batal")
    .setStyle(ButtonStyle.Secondary);
  return [
    new ActionRowBuilder().addComponents(sendButton, cancelButton),
  ];
}

function buildAnnouncementCard(flow, { actionRows = [], footer } = {}) {
  const description = [
    flow.description || "",
    flow.imageSourceType === "pinterest"
      ? "\n\n*Pratinjau Pinterest memakai thumbnail publik. GIF atau video asli tidak tersedia dari oEmbed; video tidak dikirim sebagai GIF.*"
      : flow.imageAnimated
        ? "\n\n*GIF langsung terdeteksi; Discord menerima URL GIF aslinya.*"
        : "",
    flow.imageSourceType === "pinterest" && flow.imageSourceUrl
      ? `\n\n[Sumber Pinterest](${flow.imageSourceUrl})`
      : "",
  ].join("");
  return buildTextContainer({
    title: flow.title,
    description,
    accentColor: flow.color,
    imageUrl: flow.imageUrl || null,
    imageDescription: "Gambar pengumuman",
    footer,
    actionRows,
  });
}

function clearAnnouncementFlow(flowId) {
  const flow = announcementFlows.get(flowId);
  if (flow?.timeout) clearTimeout(flow.timeout);
  announcementFlows.delete(flowId);
}

async function handleAnnouncementComponents(interaction) {
  const isAction = interaction.isButton?.()
    && interaction.customId.startsWith("announcement-action:");
  if (!isAction) return false;

  const parts = interaction.customId.split(":");
  const flowId = parts[1];
  const flow = announcementFlows.get(flowId);
  if (!flow) {
    await interaction.reply({
      content: "Form pengumuman ini sudah kedaluwarsa. Jalankan kembali `/announcement`.",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }
  if (interaction.user.id !== flow.userId || interaction.guildId !== flow.guildId) {
    await interaction.reply({
      content: "Menu ini hanya dapat digunakan oleh admin yang memulai pengumuman.",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  if (parts[2] === "cancel") {
    clearAnnouncementFlow(flowId);
    await interaction.update({
      components: [buildTextContainer({
        description: "Pembuatan pengumuman dibatalkan.",
        accentColor: flow.color,
      })],
      flags: MessageFlags.IsComponentsV2,
    });
    return true;
  }
  if (parts[2] !== "send") {
    await interaction.reply({ content: "Aksi pengumuman tidak dikenal.", flags: MessageFlags.Ephemeral });
    return true;
  }
  await interaction.deferUpdate();
  let channel;
  try {
    channel = await interaction.guild.channels.fetch(flow.channelId);
  } catch (error) {
    console.error(`Gagal mengambil channel pengumuman ${flow.channelId}:`, error);
  }
  if (!isGuildText(channel) || !canSend(channel, PermissionFlagsBits.SendMessages)) {
    clearAnnouncementFlow(flowId);
    await interaction.editReply({
      components: [buildTextContainer({
        description: "Channel tidak tersedia atau bot tidak memiliki izin mengirim pesan di sana.",
        accentColor: flow.color,
      })],
      flags: MessageFlags.IsComponentsV2,
    });
    return true;
  }

  const payload = {
    components: [buildAnnouncementCard(flow, { footer: flow.footer || null })],
    flags: MessageFlags.IsComponentsV2,
    allowedMentions: { parse: [] },
  };

  try {
    await channel.send(payload);
    clearAnnouncementFlow(flowId);
    await interaction.editReply({
      components: [buildTextContainer({
        description: `Pengumuman berhasil dikirim ke ${channel}.`,
        accentColor: flow.color,
      })],
      flags: MessageFlags.IsComponentsV2,
    });
  } catch (error) {
    console.error(`Gagal mengirim pengumuman ke channel ${channel.id}:`, error);
    clearAnnouncementFlow(flowId);
    await interaction.editReply({
      components: [buildTextContainer({
        description: "Pengumuman gagal dikirim. Periksa izin bot dan format konten, lalu coba lagi.",
        accentColor: flow.color,
      })],
      flags: MessageFlags.IsComponentsV2,
    });
  }
  return true;
}

async function handleAnnouncementModal(interaction) {
  const channelId = interaction.customId.slice("announcement:".length);
  const channel = await interaction.guild?.channels.fetch(channelId);
  if (!isGuildText(channel)) {
    return interaction.reply({
      content: "Channel pengumuman tidak ditemukan atau bukan channel teks.",
      flags: MessageFlags.Ephemeral,
    });
  }
  if (!canSend(channel, PermissionFlagsBits.SendMessages)) {
    return interaction.reply({
      content: "Bot tidak memiliki izin mengirim pesan di channel itu.",
      flags: MessageFlags.Ephemeral,
    });
  }

  await interaction.deferReply({
    flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2,
  });
  const fail = (description) => interaction.editReply({
    components: [buildTextContainer({ description })],
    flags: MessageFlags.IsComponentsV2,
  });
  const titleInput = interaction.fields.getTextInputValue("title").trim();
  const descriptionInput = interaction.fields.getTextInputValue("description").trim();
  const imageUrl = interaction.fields.getTextInputValue("image").trim();
  const colorInput = interaction.fields.getTextInputValue("color").trim();
  const footerInput = interaction.fields.getTextInputValue("footer").trim();
  const titleResult = await resolveEmojiShortcodes(titleInput, interaction.guild);
  const descriptionResult = await resolveEmojiShortcodes(descriptionInput, interaction.guild);
  const footerResult = await resolveEmojiShortcodes(footerInput, interaction.guild);
  const unresolved = [...new Set([
    ...titleResult.unresolved,
    ...descriptionResult.unresolved,
    ...footerResult.unresolved,
  ])];
  if (unresolved.length) {
    return fail(unresolvedEmojiReply(unresolved));
  }
  const title = titleResult.text;
  const description = descriptionResult.text;
  const footer = footerResult.text;
  if (!title && !description && !imageUrl) {
    return fail("Isi minimal salah satu: judul, deskripsi, atau URL gambar.");
  }

  let color = null;
  if (colorInput) {
    if (!/^#?[0-9a-fA-F]{6}$/.test(colorInput)) {
      return fail("Kode warna tidak valid. Gunakan format HEX 6 digit, contoh #C9A45C.");
    }
    color = Number.parseInt(colorInput.replace(/^#/, ""), 16);
  }

  let resolvedImage = { imageUrl: "", sourceUrl: "", sourceType: "none", animated: false };
  if (imageUrl) {
    let submittedUrl;
    try {
      submittedUrl = new URL(imageUrl);
    } catch {
      return fail("URL gambar tidak valid. Tempel URL gambar langsung atau tautan pin Pinterest.");
    }
    if (submittedUrl.protocol !== "https:" || submittedUrl.username || submittedUrl.password) {
      return fail("URL gambar harus menggunakan HTTPS publik.");
    }
    if (!isPinterestUrl(submittedUrl) && !getImageExtension(submittedUrl)) {
      return fail("URL bukan file gambar langsung yang dikenali. Gunakan URL HTTPS berakhiran .jpg, .png, .webp, .avif, atau .gif, atau tempel link Pinterest.");
    }
  }

  const flowId = randomUUID();
  if (imageUrl && isPinterestUrl(new URL(imageUrl))) {
    try {
      resolvedImage = await resolveAnnouncementImage(imageUrl);
    } catch (error) {
      console.warn("Pratinjau Pinterest gagal diproses:", error.message);
      return interaction.editReply({
        components: [buildTextContainer({
          description: `Gambar Pinterest tidak dapat diproses: ${error.message}`,
          accentColor: color,
        })],
        flags: MessageFlags.IsComponentsV2,
      });
    }
  } else if (imageUrl) {
    try {
      resolvedImage = await resolveAnnouncementImage(imageUrl);
    } catch (error) {
      return fail(error.message);
    }
  }

  const flow = {
    guildId: interaction.guildId,
    userId: interaction.user.id,
    channelId,
    title,
    description,
    imageUrl: resolvedImage.imageUrl,
    imageSourceUrl: resolvedImage.sourceUrl,
    imageSourceType: resolvedImage.sourceType,
    imageAnimated: resolvedImage.animated,
    color,
    footer,
  };
  flow.timeout = setTimeout(() => clearAnnouncementFlow(flowId), 10 * 60 * 1000);
  flow.timeout.unref?.();
  announcementFlows.set(flowId, flow);
  const reply = {
    components: [buildAnnouncementCard(flow, {
      actionRows: buildAnnouncementChoices(flowId),
      footer: flow.footer || null,
    })],
    flags: MessageFlags.IsComponentsV2,
  };
  return interaction.editReply(reply);
}

async function handlePurge(interaction) {
  if (!await hasAdminAccess(interaction)) {
    return interaction.reply({
      content: "Perintah hapus chat hanya dapat digunakan administrator atau pemilik server.",
      flags: MessageFlags.Ephemeral,
    });
  }
  const amount = interaction.options.getInteger("jumlah");
  const channel = interaction.channel;
  if (!channel?.messages?.fetch || !canSend(channel, PermissionFlagsBits.ManageMessages)) {
    return interaction.reply({
      content: "Bot membutuhkan izin Manage Messages dan akses membaca riwayat di channel ini.",
      flags: MessageFlags.Ephemeral,
    });
  }
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const result = await purgeChannelMessages(channel, { amount });
  const summary = `Penghapusan selesai: ${result.deleted} pesan dihapus${result.failed ? `, ${result.failed} gagal` : ""}.`;
  const retryMessage = result.failed
    ? " Jalankan perintah lagi untuk mencoba menghapus pesan yang gagal."
    : "";
  const fetchMessage = result.fetchError
    ? " Pembacaan riwayat berhenti karena Discord mengembalikan error; jalankan lagi untuk melanjutkan."
    : "";
  return interaction.editReply(`${summary}${retryMessage}${fetchMessage}`);
}

async function purgeChannelMessages(channel, { amount = null, beforeId = null } = {}) {
  const result = { deleted: 0, failed: 0, scanned: 0, fetchError: null };
  let cursor = beforeId;
  const fourteenDaysAgo = Date.now() - 14 * 24 * 60 * 60 * 1000;

  while (amount === null || result.scanned < amount) {
    let fetched;
    try {
      fetched = await channel.messages.fetch({ limit: 100, ...(cursor ? { before: cursor } : {}) });
    } catch (error) {
      result.fetchError = error;
      console.error(`Gagal membaca riwayat channel ${channel.id} saat purge:`, error);
      break;
    }
    if (!fetched?.size) break;

    const messages = [...fetched.values()];
    const oldestMessage = messages[messages.length - 1];
    if (!oldestMessage || oldestMessage.id === cursor) {
      result.fetchError = new Error("Discord returned the same page while paging message history.");
      console.error(`Purge dihentikan karena cursor riwayat channel ${channel.id} tidak bergerak.`);
      break;
    }
    cursor = oldestMessage.id;

    const remaining = amount === null ? messages.length : amount - result.scanned;
    const batch = messages
      .filter((message) => message.id !== beforeId)
      .slice(0, remaining);
    if (!batch.length) break;
    result.scanned += batch.length;

    const recent = batch.filter((message) => message.createdTimestamp >= fourteenDaysAgo);
    const old = batch.filter((message) => message.createdTimestamp < fourteenDaysAgo);

    if (recent.length && typeof channel.bulkDelete === "function") {
      let bulkDeleted = new Set();
      try {
        const deletedMessages = await channel.bulkDelete(recent.map((message) => message.id), true);
        bulkDeleted = new Set(deletedMessages.keys());
        result.deleted += bulkDeleted.size;
      } catch (error) {
        console.warn(`Bulk delete gagal di channel ${channel.id}; mencoba hapus pesan satu per satu:`, error.message);
      }

      for (const message of recent) {
        if (bulkDeleted.has(message.id)) continue;
        try {
          await message.delete();
          result.deleted += 1;
        } catch (error) {
          result.failed += 1;
          console.warn(`Gagal menghapus pesan ${message.id} di channel ${channel.id}:`, error.message);
        }
      }
    } else {
      old.push(...recent);
    }

    for (const message of old) {
      try {
        await message.delete();
        result.deleted += 1;
      } catch (error) {
        result.failed += 1;
        console.warn(`Gagal menghapus pesan lama ${message.id} di channel ${channel.id}:`, error.message);
      }
    }

    if (fetched.size < 100) break;
  }
  return result;
}

async function handlePurgeMessage(message) {
  const command = message.content.trim().match(/^!hapus(?::(\d+))?$/i);
  if (!command) {
    return message.reply("Format: `!hapus` untuk seluruh riwayat atau `!hapus:100` untuk sejumlah pesan.");
  }
  const amount = command[1] === undefined ? null : Number(command[1]);
  if (amount !== null && (!Number.isSafeInteger(amount) || amount < 1)) {
    return message.reply("Jumlah tidak valid. Gunakan angka bulat positif, misalnya `!hapus:100`.");
  }

  const hasAccess = message.author.id === message.guild.ownerId
    || message.member?.permissions?.has(PermissionFlagsBits.ManageGuild)
    || hasGuildRole(message.member, config.adminRoleId) === true;
  if (!hasAccess) {
    return message.reply("Perintah hapus chat hanya dapat digunakan administrator atau pemilik server.");
  }
  if (!message.channel?.messages?.fetch || !canSend(message.channel, PermissionFlagsBits.ManageMessages)) {
    return message.reply("Bot membutuhkan izin Manage Messages dan akses membaca riwayat di channel ini.");
  }

  const status = await message.reply("Penghapusan dimulai. Pesan lama akan dihapus satu per satu.");
  const result = await purgeChannelMessages(message.channel, {
    amount,
    beforeId: message.id,
  });
  const summary = `Penghapusan selesai: ${result.deleted} pesan dihapus${result.failed ? `, ${result.failed} gagal` : ""}.`;
  const retryMessage = result.failed
    ? " Jalankan perintah lagi untuk mencoba menghapus pesan yang gagal."
    : "";
  const fetchMessage = result.fetchError
    ? " Pembacaan riwayat berhenti karena Discord mengembalikan error; jalankan lagi untuk melanjutkan."
    : "";
  await status.edit(`${summary}${retryMessage}${fetchMessage}`);
  return result;
}

function getModerationSettings(guildId) {
  const settings = store.getGuild(guildId);
  return {
    ...settings,
    moderationConfig: { ...MODERATION_DEFAULTS, ...(settings.moderationConfig || {}) },
    moderationPunishments: settings.moderationPunishments || {},
    moderationCases: Array.isArray(settings.moderationCases) ? settings.moderationCases : [],
  };
}

function createModerationCase(settings, details) {
  const nextCaseId = Number.isSafeInteger(settings.moderationNextCaseId)
    ? settings.moderationNextCaseId
    : settings.moderationCases.reduce((highest, entry) => Math.max(highest, entry.caseId || 0), 0) + 1;
  const record = {
    caseId: nextCaseId,
    action: details.action,
    targetId: details.targetId,
    moderatorId: details.moderatorId,
    reason: details.reason,
    createdAt: new Date().toISOString(),
    source: details.source || "command",
    ...(details.rule ? { rule: details.rule } : {}),
    ...(details.durationMinutes ? { durationMinutes: details.durationMinutes } : {}),
    ...(details.outcome ? { outcome: details.outcome } : {}),
    ...(details.warningActive ? { warningActive: true } : {}),
    ...(details.activity ? { activity: details.activity } : {}),
  };
  return { record, nextCaseId: nextCaseId + 1 };
}

async function withModerationCaseLock(guildId, operation) {
  const previous = moderationCaseLocks.get(guildId) || Promise.resolve();
  let release;
  const current = new Promise((resolve) => { release = resolve; });
  moderationCaseLocks.set(guildId, current);
  await previous;
  try {
    return await operation();
  } finally {
    release();
    if (moderationCaseLocks.get(guildId) === current) moderationCaseLocks.delete(guildId);
  }
}

async function saveModerationCase(guildId, details) {
  return withModerationCaseLock(guildId, async () => {
    const settings = getModerationSettings(guildId);
    const { record, nextCaseId } = createModerationCase(settings, details);
    await store.updateGuild(guildId, {
      moderationCases: [...settings.moderationCases, record],
      moderationNextCaseId: nextCaseId,
    });
    return record;
  });
}

async function sendModerationLog(guild, record) {
  const channelId = getModerationSettings(guild.id).moderationLogChannelId;
  if (!channelId) return;
  try {
    const channel = await guild.channels.fetch(channelId);
    if (!isGuildText(channel)) {
      console.warn(`Channel log moderasi ${channelId} tidak ditemukan atau bukan channel teks.`);
      return;
    }
    const permissions = channel.permissionsFor(guild.members.me);
    if (
      !permissions?.has(PermissionFlagsBits.ViewChannel)
      || !permissions.has(PermissionFlagsBits.SendMessages)
      || !permissions.has(PermissionFlagsBits.EmbedLinks)
    ) {
      console.warn(`Bot tidak memiliki izin untuk mengirim embed log moderasi ke channel ${channelId}.`);
      return;
    }
    const embed = new EmbedBuilder()
      .setColor(0x6f42c1)
      .setTitle(`Moderation Case #${record.caseId}`)
      .addFields(
        { name: "Aksi", value: record.action, inline: true },
        { name: "Target", value: `<@${record.targetId}> (\`${record.targetId}\`)`, inline: true },
        { name: "Moderator", value: record.source === "automod" ? "Auto Moderation" : `<@${record.moderatorId}>`, inline: true },
        { name: "Alasan", value: record.reason.slice(0, 1024) },
      )
      .setFooter({ text: `Vienna Moderation${record.rule ? ` • ${MODERATION_RULE_LABELS[record.rule] || record.rule}` : ""}` })
      .setTimestamp(new Date(record.createdAt));
    if (record.durationMinutes) {
      embed.addFields({ name: "Durasi", value: `${record.durationMinutes} menit`, inline: true });
    }
    if (record.activity) {
      embed.addFields(
        { name: "Channel asal", value: `<#${record.activity.channelId}>`, inline: true },
        { name: "Jumlah pesan", value: String(record.activity.messageCount), inline: true },
        { name: "Rentang deteksi", value: `${record.activity.windowMs / 1000} detik`, inline: true },
        { name: "Waktu kejadian", value: `<t:${Math.floor(new Date(record.activity.occurredAt).getTime() / 1000)}:F>` },
      );
    }
    if (record.outcome === "failed") {
      embed.addFields({ name: "Status", value: "Gagal dijalankan oleh bot", inline: true });
    }
    await channel.send({ embeds: [embed], allowedMentions: { parse: [] } });
  } catch (error) {
    console.error(`Gagal mengirim moderation case #${record.caseId} ke log guild ${guild.id}:`, error);
  }
}

async function hasModerationAccess(interaction, permission) {
  return hasAdminAccess(interaction);
}

async function fetchModerationTarget(interaction, targetUser) {
  try {
    return await interaction.guild.members.fetch(targetUser.id);
  } catch (error) {
    if (error.code === 10007 || error.code === 10013) return null;
    throw error;
  }
}

async function moderationTargetProblem(guild, actorId, targetMember, permission) {
  if (targetMember.id === guild.ownerId) return "Pemilik server tidak dapat dimoderasi oleh bot.";
  const actor = await guild.members.fetch(actorId);
  if (actorId !== guild.ownerId
    && actor.roles?.highest?.comparePositionTo(targetMember.roles?.highest) <= 0) {
    return "Role target harus lebih rendah daripada role kamu.";
  }
  const botMember = guild.members.me;
  if (!botMember?.permissions.has(permission)) {
    return `Bot membutuhkan izin ${permission === PermissionFlagsBits.ModerateMembers ? "Moderate Members" : permission === PermissionFlagsBits.KickMembers ? "Kick Members" : "Ban Members"}.`;
  }
  if (targetMember.roles?.highest?.comparePositionTo(botMember.roles?.highest) >= 0) {
    return "Role target harus berada di bawah role tertinggi bot.";
  }
  if (
    (permission === PermissionFlagsBits.ModerateMembers && targetMember.moderatable === false)
    || (permission === PermissionFlagsBits.KickMembers && targetMember.kickable === false)
    || (permission === PermissionFlagsBits.BanMembers && targetMember.bannable === false)
  ) {
    return "Bot tidak dapat memoderasi target karena izin atau hierarki role.";
  }
  return null;
}

async function handleManualModerationAction(interaction, action) {
  const permissionByAction = {
    warn: PermissionFlagsBits.ManageMessages,
    timeout: PermissionFlagsBits.ModerateMembers,
    untimeout: PermissionFlagsBits.ModerateMembers,
    kick: PermissionFlagsBits.KickMembers,
    ban: PermissionFlagsBits.BanMembers,
    unban: PermissionFlagsBits.BanMembers,
  };
  if (!await hasModerationAccess(interaction, permissionByAction[action])) {
    return interaction.reply({
      content: "Kamu tidak memiliki permission Discord atau role moderator yang diperlukan.",
      flags: MessageFlags.Ephemeral,
    });
  }

  const targetUser = action === "unban"
    ? null
    : interaction.options.getUser("anggota", true);
  const reasonInput = action === "warn" || action === "timeout" || action === "kick" || action === "ban"
    ? interaction.options.getString("alasan", true).trim()
    : interaction.options.getString("alasan")?.trim() || "Tidak ada alasan diberikan.";
  if (!reasonInput) {
    return interaction.reply({ content: "Alasan wajib diisi dan tidak boleh hanya spasi.", flags: MessageFlags.Ephemeral });
  }
  if (reasonInput.length > 500) {
    return interaction.reply({ content: "Alasan maksimal 500 karakter.", flags: MessageFlags.Ephemeral });
  }
  if (targetUser && targetUser.id === interaction.user.id) {
    return interaction.reply({ content: "Kamu tidak dapat menerapkan aksi moderasi kepada diri sendiri.", flags: MessageFlags.Ephemeral });
  }
  if (targetUser && targetUser.id === interaction.guild.ownerId) {
    return interaction.reply({ content: "Pemilik server tidak dapat dimoderasi oleh bot.", flags: MessageFlags.Ephemeral });
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const reasonResult = await resolveEmojiShortcodes(reasonInput, interaction.guild);
  if (reasonResult.unresolved.length) {
    return interaction.editReply(unresolvedEmojiReply(reasonResult.unresolved));
  }
  const reason = reasonResult.text;
  if (reason.length > 500) {
    return interaction.editReply("Alasan maksimal 500 karakter setelah emoji diproses.");
  }
  let actionApplied = false;
  try {
    if (action === "unban") {
      const targetId = interaction.options.getString("user_id", true).trim();
      if (!/^\d{17,20}$/.test(targetId)) {
        return interaction.editReply("Discord User ID tidak valid.");
      }
      if (!interaction.guild.members.me?.permissions.has(PermissionFlagsBits.BanMembers)) {
        return interaction.editReply("Bot membutuhkan izin Ban Members untuk melakukan unban.");
      }
      await interaction.guild.members.unban(targetId, reason);
      actionApplied = true;
      const record = await saveModerationCase(interaction.guildId, {
        action,
        targetId,
        moderatorId: interaction.user.id,
        reason,
      });
      await sendModerationLog(interaction.guild, record);
      return interaction.editReply(`Pengguna dengan ID \`${targetId}\` berhasil di-unban. Case #${record.caseId}.`);
    }

    if (targetUser.bot && action !== "ban") {
      return interaction.editReply("Pilih anggota manusia untuk aksi ini.");
    }
    const targetMember = await fetchModerationTarget(interaction, targetUser);
    if (!targetMember && action !== "ban") {
      return interaction.editReply("Anggota tidak ditemukan di server.");
    }
    if (targetMember && action !== "warn") {
      const permission = permissionByAction[action];
      const problem = await moderationTargetProblem(interaction.guild, interaction.user.id, targetMember, permission);
      if (problem) return interaction.editReply(problem);
    }
    if (action === "ban" && !interaction.guild.members.me?.permissions.has(PermissionFlagsBits.BanMembers)) {
      return interaction.editReply("Bot membutuhkan izin Ban Members.");
    }
    if (action === "timeout") {
      const durationMinutes = interaction.options.getInteger("durasi", true);
      if (!Number.isInteger(durationMinutes) || durationMinutes < 1 || durationMinutes > 40320) {
        return interaction.editReply("Durasi timeout harus 1 hingga 40320 menit.");
      }
      await targetMember.timeout(durationMinutes * 60 * 1000, reason);
      actionApplied = true;
    } else if (action === "untimeout") {
      if (!targetMember.moderatable) return interaction.editReply("Bot tidak dapat menghapus timeout target karena izin atau hierarki role.");
      await targetMember.timeout(null, reason);
      actionApplied = true;
    } else if (action === "kick") {
      await targetMember.kick(reason);
      actionApplied = true;
    } else if (action === "ban") {
      await interaction.guild.members.ban(targetUser.id, { reason });
      actionApplied = true;
    }

    const record = await saveModerationCase(interaction.guildId, {
      action,
      targetId: targetUser.id,
      moderatorId: interaction.user.id,
      reason,
      durationMinutes: action === "timeout" ? interaction.options.getInteger("durasi", true) : undefined,
      warningActive: action === "warn",
    });
    if (action === "warn") actionApplied = true;
    await sendModerationLog(interaction.guild, record);
    if (action === "warn") {
      try {
        await targetUser.send(`Kamu menerima warning di **${interaction.guild.name}**. Alasan: ${reason}`);
      } catch (error) {
        console.warn(`Warning case #${record.caseId} tersimpan, tetapi DM ke ${targetUser.id} gagal:`, error.message);
      }
    }
    return interaction.editReply(`${action.toUpperCase()} berhasil untuk ${targetUser}. Case #${record.caseId}.`);
  } catch (error) {
    console.error(`Aksi moderasi ${action} gagal di guild ${interaction.guildId}:`, error);
    return interaction.editReply(actionApplied
      ? `Aksi ${action} berhasil, tetapi case gagal disimpan. Hubungi administrator dan periksa log bot.`
      : `Aksi ${action} gagal. Periksa izin bot, hierarki role, dan log server.`);
  }
}

async function handleWarnings(interaction, clear = false) {
  if (!await hasModerationAccess(interaction, PermissionFlagsBits.ManageMessages)) {
    return interaction.reply({
      content: "Kamu tidak memiliki permission Discord atau role moderator yang diperlukan.",
      flags: MessageFlags.Ephemeral,
    });
  }
  const target = interaction.options.getUser("anggota", true);
  const settings = getModerationSettings(interaction.guildId);
  const activeWarnings = settings.moderationCases.filter((entry) => (
    entry.targetId === target.id
    && entry.action === "warn"
    && entry.warningActive
  ));
  if (!clear) {
    if (activeWarnings.length === 0) {
      return interaction.reply({ content: `${target} tidak memiliki warning aktif.`, flags: MessageFlags.Ephemeral });
    }
    const lines = activeWarnings.slice(-15).reverse().map((entry) => (
      `**#${entry.caseId}** • <t:${Math.floor(new Date(entry.createdAt).getTime() / 1000)}:R> • ${entry.reason}`
    ));
    return interaction.reply({
      content: `Warning aktif untuk ${target} (${activeWarnings.length}):\n${lines.join("\n")}`.slice(0, 1900),
      flags: MessageFlags.Ephemeral,
      allowedMentions: { parse: [] },
    });
  }
  if (activeWarnings.length === 0) {
    return interaction.reply({ content: `${target} tidak memiliki warning aktif untuk dihapus.`, flags: MessageFlags.Ephemeral });
  }

  const reasonInput = interaction.options.getString("alasan")?.trim()
    || "Warning aktif dihapus oleh moderator.";
  if (reasonInput.length > 500) {
    return interaction.reply({
      content: "Alasan maksimal 500 karakter.",
      flags: MessageFlags.Ephemeral,
    });
  }
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const reasonResult = await resolveEmojiShortcodes(reasonInput, interaction.guild);
  if (reasonResult.unresolved.length) {
    return interaction.editReply(unresolvedEmojiReply(reasonResult.unresolved));
  }
  const reason = reasonResult.text;
  if (reason.length > 500) {
    return interaction.editReply("Alasan maksimal 500 karakter setelah emoji diproses.");
  }
  try {
    const { clearedCount, record } = await withModerationCaseLock(interaction.guildId, async () => {
      const currentSettings = getModerationSettings(interaction.guildId);
      const warnings = currentSettings.moderationCases.filter((entry) => (
        entry.targetId === target.id && entry.action === "warn" && entry.warningActive
      ));
      if (warnings.length === 0) return { clearedCount: 0, record: null };
      const clearAt = new Date().toISOString();
      const warningIds = new Set(warnings.map((entry) => entry.caseId));
      const updatedCases = currentSettings.moderationCases.map((entry) => (
        warningIds.has(entry.caseId)
          ? { ...entry, warningActive: false, warningClearedAt: clearAt, warningClearedBy: interaction.user.id }
          : entry
      ));
      const { record: clearRecord, nextCaseId } = createModerationCase(currentSettings, {
        action: "clear-warnings",
        targetId: target.id,
        moderatorId: interaction.user.id,
        reason,
      });
      await store.updateGuild(interaction.guildId, {
        moderationCases: [...updatedCases, clearRecord],
        moderationNextCaseId: nextCaseId,
      });
      return { clearedCount: warnings.length, record: clearRecord };
    });
    if (!record) {
      return interaction.editReply(`${target} tidak memiliki warning aktif untuk dihapus.`);
    }
    await sendModerationLog(interaction.guild, record);
    return interaction.editReply(`${clearedCount} warning aktif milik ${target} dihapus. Case #${record.caseId}.`);
  } catch (error) {
    console.error(`Gagal membersihkan warning untuk ${target.id} di guild ${interaction.guildId}:`, error);
    return interaction.editReply("Warning belum dapat dihapus karena penyimpanan data gagal.");
  }
}

async function handleModerationConfiguration(interaction) {
  if (!await hasAdminAccess(interaction)) {
    return interaction.reply({ content: "Perintah konfigurasi moderasi hanya dapat digunakan oleh administrator server.", flags: MessageFlags.Ephemeral });
  }
  const settings = getModerationSettings(interaction.guildId);
  if (interaction.commandName === "set-modlog") {
    const channel = interaction.options.getChannel("channel");
    if (!channel) {
      await store.updateGuild(interaction.guildId, { moderationLogChannelId: null });
      return interaction.reply({ content: "Channel log moderasi dinonaktifkan.", flags: MessageFlags.Ephemeral });
    }
    if (!isGuildText(channel)) {
      return interaction.reply({ content: "Pilih channel teks server untuk log moderasi.", flags: MessageFlags.Ephemeral });
    }
    const permissions = channel.permissionsFor(interaction.guild.members.me);
    if (
      !permissions?.has(PermissionFlagsBits.ViewChannel)
      || !permissions.has(PermissionFlagsBits.SendMessages)
      || !permissions.has(PermissionFlagsBits.EmbedLinks)
    ) {
      return interaction.reply({ content: "Bot membutuhkan izin View Channel, Send Messages, dan Embed Links di channel log.", flags: MessageFlags.Ephemeral });
    }
    await store.updateGuild(interaction.guildId, { moderationLogChannelId: channel.id });
    return interaction.reply({ content: `Log moderasi disimpan ke ${channel}.`, flags: MessageFlags.Ephemeral });
  }
  if (interaction.commandName === "set-modrole") {
    const role = interaction.options.getRole("role");
    if (role?.id === interaction.guildId || role?.managed) {
      return interaction.reply({ content: "Pilih role moderator biasa yang tidak dikelola integrasi.", flags: MessageFlags.Ephemeral });
    }
    await store.updateGuild(interaction.guildId, { moderationRoleId: role?.id || null });
    return interaction.reply({
      content: role ? `Role moderator ditetapkan ke ${role}.` : "Role moderator dihapus.",
      flags: MessageFlags.Ephemeral,
    });
  }
  if (interaction.commandName === "mod-config") {
    const optionMapping = {
      anti_spam: "antiSpam",
      anti_link: "antiLink",
      anti_mention: "antiMention",
      anti_invite: "antiInvite",
    };
    const patch = {};
    for (const [optionName, settingName] of Object.entries(optionMapping)) {
      const value = interaction.options.getBoolean(optionName);
      if (value !== null) patch[settingName] = value;
    }
    if (Object.keys(patch).length > 0) {
      await store.updateGuild(interaction.guildId, {
        moderationConfig: { ...settings.moderationConfig, ...patch },
      });
    }
    const latest = { ...settings.moderationConfig, ...patch };
    return interaction.reply({
      content: [
        "**AutoMod • Royal Purple**",
        `Anti-spam (4 pesan/5 detik): **${latest.antiSpam ? "Aktif" : "Nonaktif"}**`,
        `Anti-link: **${latest.antiLink ? "Aktif" : "Nonaktif"}**`,
        `Anti-mention (5 mention/pesan): **${latest.antiMention ? "Aktif" : "Nonaktif"}**`,
        `Anti-invite: **${latest.antiInvite ? "Aktif" : "Nonaktif"}**`,
      ].join("\n"),
      flags: MessageFlags.Ephemeral,
    });
  }
  const rule = interaction.options.getString("aturan", true);
  const action = interaction.options.getString("hukuman", true);
  const durationMinutes = interaction.options.getInteger("durasi");
  if (!MODERATION_RULES.includes(rule)) {
    return interaction.reply({ content: "Jenis AutoMod tidak valid.", flags: MessageFlags.Ephemeral });
  }
  if (action === "timeout" && durationMinutes !== null && (durationMinutes < 1 || durationMinutes > 40320)) {
    return interaction.reply({ content: "Durasi timeout harus 1 hingga 40320 menit.", flags: MessageFlags.Ephemeral });
  }
  if (action !== "timeout" && durationMinutes !== null) {
    return interaction.reply({ content: "Opsi durasi hanya digunakan untuk hukuman timeout.", flags: MessageFlags.Ephemeral });
  }
  await store.updateGuild(interaction.guildId, {
    moderationPunishments: {
      ...settings.moderationPunishments,
      [rule]: {
        action,
        ...(action === "timeout" ? { durationMinutes: durationMinutes || 10 } : {}),
      },
    },
  });
  return interaction.reply({
    content: `Hukuman ${MODERATION_RULE_LABELS[rule]} disimpan: **${action}**${action === "timeout" ? ` selama ${durationMinutes || 10} menit` : ""}.`,
    flags: MessageFlags.Ephemeral,
  });
}

async function handleModerationLogs(interaction) {
  if (!await hasModerationAccess(interaction, PermissionFlagsBits.ManageMessages)) {
    return interaction.reply({
      content: "Kamu tidak memiliki permission Discord atau role moderator yang diperlukan.",
      flags: MessageFlags.Ephemeral,
    });
  }
  const settings = getModerationSettings(interaction.guildId);
  if (interaction.commandName === "case") {
    const caseId = interaction.options.getInteger("id", true);
    const record = settings.moderationCases.find((entry) => entry.caseId === caseId);
    if (!record) return interaction.reply({ content: `Case #${caseId} tidak ditemukan.`, flags: MessageFlags.Ephemeral });
    return interaction.reply({
      content: [
        `**Case #${record.caseId} • ${record.action.toUpperCase()}**`,
        `Target: <@${record.targetId}> (\`${record.targetId}\`)`,
        `Moderator: ${record.source === "automod" ? "AutoMod" : `<@${record.moderatorId}>`}`,
        `Alasan: ${record.reason}`,
        `Waktu: <t:${Math.floor(new Date(record.createdAt).getTime() / 1000)}:F>`,
        record.rule ? `Aturan: ${MODERATION_RULE_LABELS[record.rule] || record.rule}` : null,
        record.durationMinutes ? `Durasi: ${record.durationMinutes} menit` : null,
        record.outcome === "failed" ? "Status: aksi gagal dijalankan." : null,
        record.warningActive ? "Warning: aktif" : record.action === "warn" ? "Warning: sudah dihapus" : null,
      ].filter(Boolean).join("\n").slice(0, 1900),
      flags: MessageFlags.Ephemeral,
      allowedMentions: { parse: [] },
    });
  }
  const target = interaction.options.getUser("anggota");
  const count = interaction.options.getInteger("jumlah") || 10;
  const records = settings.moderationCases
    .filter((entry) => !target || entry.targetId === target.id)
    .slice(-count)
    .reverse();
  if (records.length === 0) {
    return interaction.reply({ content: "Belum ada case moderasi yang cocok.", flags: MessageFlags.Ephemeral });
  }
  const header = target ? `Case terbaru untuk ${target}:` : "Case moderasi terbaru:";
  const lines = records.map((entry) => (
    `**#${entry.caseId} ${entry.action.toUpperCase()}** • <@${entry.targetId}> • ${entry.reason}`
  ));
  return interaction.reply({
    content: `${header}\n${lines.join("\n")}`.slice(0, 1900),
    flags: MessageFlags.Ephemeral,
    allowedMentions: { parse: [] },
  });
}

async function handleModerationCommand(interaction) {
  if (!interaction.inGuild()) {
    return interaction.reply({ content: "Perintah moderasi hanya tersedia di server.", flags: MessageFlags.Ephemeral });
  }
  if (["set-modlog", "mod-config", "set-modrole", "set-punishment"].includes(interaction.commandName)) {
    return handleModerationConfiguration(interaction);
  }
  if (interaction.commandName === "warnings") return handleWarnings(interaction);
  if (interaction.commandName === "clear-warnings") return handleWarnings(interaction, true);
  if (["modlogs", "case"].includes(interaction.commandName)) return handleModerationLogs(interaction);
  return handleManualModerationAction(interaction, interaction.commandName);
}

async function handleAutoModerationMessage(message) {
  if (
    !message.guild
    || !message.author
    || message.author.bot
    || message.webhookId
  ) return;

  const settings = getModerationSettings(message.guild.id);
  const member = message.member || await message.guild.members.fetch(message.author.id).catch((error) => {
    console.warn(`AutoMod tidak dapat mengambil anggota ${message.author.id}:`, error.message);
    return null;
  });
  if (!member) return;
  if (
    member.permissions?.has(PermissionFlagsBits.Administrator)
    || member.permissions?.has(PermissionFlagsBits.ManageMessages)
    || (settings.moderationRoleId && member.roles?.cache?.has(settings.moderationRoleId))
  ) return;

  const content = message.content || "";
  let matchedRule = null;
  let spamActivity = null;
  const now = Date.now();
  const spamKey = `${message.guild.id}:${message.channelId || message.channel?.id}:${message.author.id}`;
  if (settings.moderationConfig.antiSpam) {
    if (now >= moderationBucketCleanupAt) {
      moderationBucketCleanupAt = now + 60_000;
      for (const [key, timestamps] of moderationMessageBuckets) {
        if (timestamps.at(-1) < now - 10_000) moderationMessageBuckets.delete(key);
      }
      for (const [key, event] of moderationSpamEvents) {
        if (event.lastDetectedAt < now - 10_000) moderationSpamEvents.delete(key);
      }
    }
    const recent = (moderationMessageBuckets.get(spamKey) || [])
      .filter((timestamp) => now - timestamp < 5_000);
    recent.push(now);
    moderationMessageBuckets.set(spamKey, recent);
    if (recent.length >= 4) {
      const previousEvent = moderationSpamEvents.get(spamKey);
      if (previousEvent && now - previousEvent.lastDetectedAt < 5_000) {
        previousEvent.lastDetectedAt = now;
        previousEvent.messageCount += 1;
        try {
          await message.delete();
        } catch (error) {
          console.error(`Auto-spam mendeteksi pesan ${message.id} dari ${message.author.id}, tetapi gagal menghapusnya:`, error);
        }
        return;
      }
      spamActivity = {
        channelId: message.channelId || message.channel?.id,
        messageCount: recent.length,
        windowMs: 5_000,
        occurredAt: new Date(now).toISOString(),
      };
      moderationSpamEvents.set(spamKey, {
        lastDetectedAt: now,
        messageCount: recent.length,
      });
      matchedRule = "spam";
    }
  }

  if (!matchedRule && (
    settings.moderationConfig.antiInvite
    && /(?:discord\.gg|discord(?:app)?\.com\/invite)\/[a-z0-9-]+/i.test(content)
  )) {
    matchedRule = "invite";
  } else if (!matchedRule && (
    settings.moderationConfig.antiMention
    && (content.match(/<@!?[0-9]+>|<@&[0-9]+>|@(?:everyone|here)\b/gi) || []).length >= 5
  )) {
    matchedRule = "mention";
  } else if (!matchedRule && settings.moderationConfig.antiLink && /(?:https?:\/\/|www\.)\S+/i.test(content)) {
    matchedRule = "link";
  }
  if (!matchedRule) return;

  try {
    await message.delete();
  } catch (error) {
    console.error(`AutoMod mendeteksi ${matchedRule} dari ${message.author.id}, tetapi pesan gagal dihapus:`, error);
    try {
      const record = await saveModerationCase(message.guild.id, {
        action: "delete-failed",
        targetId: member.id,
        moderatorId: client.user?.id || "automod",
        reason: `AutoMod: pesan melanggar ${MODERATION_RULE_LABELS[matchedRule]}, tetapi gagal dihapus.`,
        source: "automod",
        rule: matchedRule,
        outcome: "failed",
        activity: spamActivity,
      });
      await sendModerationLog(message.guild, record);
    } catch (loggingError) {
      console.error(`AutoMod gagal menyimpan kegagalan penghapusan pesan di guild ${message.guild.id}:`, loggingError);
    }
    return;
  }

  if (matchedRule === "spam") {
    const notice = `<@${message.author.id}> Jangan spam chat ya sayang🥰`;
    try {
      const notification = await message.channel.send({
        content: notice,
        allowedMentions: { users: [message.author.id], parse: [] },
      });
      const removalTimer = setTimeout(async () => {
        try {
          await notification.delete();
        } catch (error) {
          console.error(`Gagal menghapus notifikasi anti-spam ${notification.id} di channel ${spamActivity.channelId}:`, error);
        }
      }, 5_000);
      removalTimer.unref?.();
    } catch (error) {
      console.error(`Gagal mengirim notifikasi anti-spam di channel ${spamActivity.channelId}:`, error);
    }
  }

  const punishment = settings.moderationPunishments[matchedRule] || { action: "warn" };
  let outcome = "success";
  let action = punishment.action || "warn";
  let reason = `AutoMod: ${MODERATION_RULE_LABELS[matchedRule]} terdeteksi.`;
  try {
    const botMember = message.guild.members.me;
    if (action === "timeout") {
      const durationMinutes = punishment.durationMinutes || 10;
      if (!botMember?.permissions.has(PermissionFlagsBits.ModerateMembers) || member.moderatable === false) {
        throw new Error("izin Moderate Members atau hierarki role tidak mencukupi.");
      }
      await member.timeout(durationMinutes * 60 * 1000, reason);
    } else if (action === "kick") {
      if (!botMember?.permissions.has(PermissionFlagsBits.KickMembers) || member.kickable === false) {
        throw new Error("izin Kick Members atau hierarki role tidak mencukupi.");
      }
      await member.kick(reason);
    } else if (action === "ban") {
      if (!botMember?.permissions.has(PermissionFlagsBits.BanMembers) || member.bannable === false) {
        throw new Error("izin Ban Members atau hierarki role tidak mencukupi.");
      }
      await message.guild.members.ban(member.id, { reason });
    } else if (action !== "warn") {
      throw new Error(`jenis hukuman ${action} tidak valid.`);
    }
  } catch (error) {
    outcome = "failed";
    action = `${action}-failed`;
    reason += ` ${error.message}`;
    console.error(`AutoMod ${matchedRule} gagal menghukum ${member.id} di guild ${message.guild.id}:`, error);
  }

  try {
    const record = await saveModerationCase(message.guild.id, {
      action,
      targetId: member.id,
      moderatorId: client.user?.id || "automod",
      reason,
      source: "automod",
      rule: matchedRule,
      durationMinutes: punishment.action === "timeout" ? punishment.durationMinutes || 10 : undefined,
      outcome,
      warningActive: outcome === "success" && punishment.action === "warn",
      activity: spamActivity,
    });
    await sendModerationLog(message.guild, record);
    if (outcome === "success" && punishment.action === "warn" && typeof message.author.send === "function") {
      try {
        await message.author.send(
          `AutoMod memberi warning di **${message.guild.name}** karena **${MODERATION_RULE_LABELS[matchedRule]}**. Case #${record.caseId}.`,
        );
      } catch (error) {
        console.warn(`AutoMod case #${record.caseId} tersimpan, tetapi DM warning ke ${member.id} gagal:`, error.message);
      }
    }
  } catch (error) {
    console.error(`AutoMod ${matchedRule} sudah memproses pesan, tetapi case gagal disimpan di guild ${message.guild.id}:`, error);
  }
}

async function handleVerificationReset(interaction) {
  const settings = store.getGuild(interaction.guildId);
  const isAdmin = await hasAdminAccess(interaction);
  if (!settings.verificationResetRoleId && !isAdmin) {
    return interaction.reply({
      content: "Role izin reset belum diatur. Minta administrator menjalankan `/set verify`.",
      flags: MessageFlags.Ephemeral,
    });
  }
  const targetUser = interaction.options.getUser("anggota", true);
  if (targetUser.bot) {
    return interaction.reply({
      content: "Pilih anggota manusia; akun bot tidak dapat di-reset dengan perintah ini.",
      flags: MessageFlags.Ephemeral,
    });
  }
  if (!settings.verificationRoleId) {
    return interaction.reply({
      content: "Role verifikasi belum diatur. Minta administrator menjalankan `/set verify`.",
      flags: MessageFlags.Ephemeral,
    });
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  let role;
  let member;
  let accessRole;
  try {
    [role, member, accessRole] = await Promise.all([
      interaction.guild.roles.fetch(settings.verificationRoleId),
      interaction.guild.members.fetch(targetUser.id),
      settings.verificationResetRoleId
        ? interaction.guild.roles.fetch(settings.verificationResetRoleId)
        : Promise.resolve(null),
    ]);
  } catch (error) {
    console.error(`Gagal mengambil data akses atau anggota untuk reset verifikasi pada guild ${interaction.guildId}:`, error);
    return interaction.editReply("Data role atau anggota tidak dapat diambil. Tidak ada perubahan yang dilakukan; periksa pengaturan `/set verify`.");
  }
  if (!isAdmin) {
    if (!accessRole) {
      return interaction.editReply("Role izin reset yang tersimpan tidak ditemukan di server ini. Tidak ada perubahan yang dilakukan.");
    }
    let executorHasAccessRole = hasGuildRole(interaction.member, accessRole.id);
    if (executorHasAccessRole === null) {
      try {
        const executor = await interaction.guild.members.fetch(interaction.user.id);
        executorHasAccessRole = hasGuildRole(executor, accessRole.id);
      } catch (error) {
        console.error(`Gagal memeriksa role akses reset verifikasi untuk anggota ${interaction.user.id}:`, error);
        return interaction.editReply("Role akses akunmu tidak dapat diperiksa. Coba lagi atau hubungi administrator server.");
      }
    }
    if (!executorHasAccessRole) {
      return interaction.editReply(`Kamu tidak memiliki role yang diizinkan (<@&${accessRole.id}>) untuk menjalankan reset verifikasi. Role ini dipilih pada perintah set verify.`);
    }
  }
  if (!role) {
    return interaction.editReply("Role verifikasi yang tersimpan tidak ditemukan di server ini. Data verifikasi tidak diubah.");
  }

  const recordsBefore = getVerificationRecords(interaction.guildId);
  const hadRole = member.roles.cache.has(role.id);
  const hadRecord = Object.hasOwn(recordsBefore, member.id);
  const botPermissions = interaction.guild.members.me?.permissions;
  if (hadRole && (!botPermissions?.has(PermissionFlagsBits.ManageRoles) || !role.editable)) {
    return interaction.editReply("Bot tidak dapat mencabut role verifikasi. Periksa izin Kelola Role dan hierarki role bot; data tidak diubah.");
  }
  if (!hadRole && !hadRecord) {
    return interaction.editReply({
      content: `${targetUser} tidak memiliki role atau data verifikasi untuk di-reset.`,
      allowedMentions: { parse: [] },
    });
  }

  try {
    if (hadRole) {
      await member.roles.remove(role, "Administrator mereset verifikasi anggota");
    }
  } catch (error) {
    console.error(`Gagal mencabut role verifikasi anggota ${member.id}:`, error);
    return interaction.editReply("Role verifikasi gagal dicabut. Data verifikasi tetap dipertahankan.");
  }

  const { [member.id]: removedRecord, ...recordsAfter } = recordsBefore;
  try {
    await store.updateGuild(interaction.guildId, { verificationMembers: recordsAfter });
  } catch (error) {
    console.error(`Gagal menghapus data verifikasi anggota ${member.id}:`, error);
    try {
      await store.updateGuild(interaction.guildId, { verificationMembers: recordsBefore });
    } catch (rollbackError) {
      console.error(`Gagal memulihkan data verifikasi anggota ${member.id} di penyimpanan:`, rollbackError);
    }
    if (hadRole) {
      try {
        await member.roles.add(role, "Pemulihan setelah reset verifikasi gagal");
      } catch (rollbackError) {
        console.error(`Gagal memulihkan role verifikasi anggota ${member.id}:`, rollbackError);
        return interaction.editReply("Data gagal di-reset dan role tidak dapat dipulihkan sepenuhnya. Hubungi administrator server.");
      }
    }
    return interaction.editReply("Data gagal di-reset; perubahan role telah dipulihkan.");
  }

  const effects = [
    hadRole ? "role verifikasi dicabut" : null,
    hadRecord ? "data dan cooldown verifikasi dihapus" : null,
  ].filter(Boolean).join(" serta ");
  return interaction.editReply(`Reset verifikasi ${targetUser} berhasil: ${effects}. Nickname server tidak diubah.`);
}

async function handleQrisCommand(interaction) {
  if (!await hasQrisAccess(interaction)) {
    return interaction.reply({
      content: "Hanya administrator server atau role Admin ticket yang dapat membuat tagihan QRIS.",
      flags: MessageFlags.Ephemeral,
    });
  }
  if (!isGuildText(interaction.channel)) {
    return interaction.reply({
      content: "/qrist hanya dapat digunakan di channel teks server.",
      flags: MessageFlags.Ephemeral,
    });
  }
  const permissions = interaction.channel.permissionsFor(interaction.guild.members.me);
  if (!permissions?.has(PermissionFlagsBits.ViewChannel)
    || !permissions.has(PermissionFlagsBits.SendMessages)
    || !permissions.has(PermissionFlagsBits.AttachFiles)
    || !permissions.has(PermissionFlagsBits.ReadMessageHistory)) {
    return interaction.reply({
      content: "Bot memerlukan View Channel, Send Messages, Attach Files, dan Read Message History di channel ini untuk membuat tagihan QRIS dan meninjau bukti.",
      flags: MessageFlags.Ephemeral,
    });
  }
  if (!config.qrisImageUrl) {
    return interaction.reply({
      content: "QRIS_IMAGE_URL belum dikonfigurasi.",
      flags: MessageFlags.Ephemeral,
    });
  }
  return interaction.showModal(new ModalBuilder()
    .setCustomId(`qrist-submit:${interaction.channel.id}`)
    .setTitle("Buat Tagihan QRIS")
    .addComponents(
      textInput({ id: "product", label: "Nama barang", required: true, maxLength: 100 }),
      textInput({ id: "price", label: "Harga (angka saja, tanpa Rp/titik)", required: true, maxLength: 16 }),
    ));
}

function parseRupiahAmount(input) {
  const normalized = input.trim();
  if (!/^\d+$/.test(normalized)) {
    throw new Error("Harga harus diisi dengan angka saja, tanpa Rp, titik, atau pemisah lainnya.");
  }
  const amount = Number(normalized);
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    throw new Error("Harga harus lebih besar dari nol dan masih dalam batas angka yang valid.");
  }
  return amount;
}

function formatRupiah(amount) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(amount);
}

function buildQrisPaymentCard(transaction, imageUrl, status = "Pending") {
  const card = new ContainerBuilder().setAccentColor(0x6f42c1);
  card.addTextDisplayComponents(new TextDisplayBuilder().setContent("## ୨୧ QRIS PAYMENT"));
  card.addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small));
  card.addTextDisplayComponents(new TextDisplayBuilder().setContent([
    `**Barang:** ${transaction.productName}`,
    `**Ticket:**\n${formatTicketNumber(transaction.ticketNumber)}`,
    `**Harga:** ${formatRupiah(transaction.amount)}`,
    `**Status:** ${status}`,
    `**Referensi:** \`${transaction.transactionId}\``,
  ].join("\n")));
  card.addMediaGalleryComponents(new MediaGalleryBuilder().addItems({
    media: { url: imageUrl },
    description: "QRIS pembayaran BloomStore",
  }));
  if (transaction.paymentStatus === "PENDING") {
    card.addActionRowComponents(new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`payment:proof:${transaction.transactionId}`)
        .setLabel("Submit Payment Proof")
        .setEmoji("📤")
        .setStyle(ButtonStyle.Primary),
    ));
  }
  card.addTextDisplayComponents(new TextDisplayBuilder().setContent("-# BloomStore • Secure Payment"));
  return card;
}

function buildPaidPaymentCard(transaction) {
  const card = new ContainerBuilder().setAccentColor(0x6f42c1);
  card.addTextDisplayComponents(new TextDisplayBuilder().setContent("## ୨୧ PAYMENT CONFIRMED"));
  card.addTextDisplayComponents(new TextDisplayBuilder().setContent([
    `**Barang:** ${transaction.productName}`,
    `**Harga:** ${formatRupiah(transaction.amount)}`,
    "**Status:** Berhasil",
    `**Referensi:** \`${transaction.transactionId}\``,
  ].join("\n")));
  card.addTextDisplayComponents(new TextDisplayBuilder().setContent("-# BloomStore • Transaction Verified"));
  return card;
}

function buildPaymentReviewCard(transaction, status = "PENDING VERIFICATION") {
  const card = new ContainerBuilder().setAccentColor(0x6f42c1);
  card.addTextDisplayComponents(new TextDisplayBuilder().setContent(`## ୨୧ Payment Review • ${status}`));
  card.addTextDisplayComponents(new TextDisplayBuilder().setContent([
    `**Buyer:** ${transaction.buyerUserId ? `<@${transaction.buyerUserId}> (\`${transaction.buyerUserId}\`)` : "Belum mengirim bukti"}`,
    `**Transaction ID:** \`${transaction.transactionId}\``,
    `**Ticket/Order ID:** ${formatTicketNumber(transaction.ticketNumber)}`,
    `**Product:** ${transaction.productName}`,
    `**Amount:** ${formatRupiah(transaction.amount)}`,
    "**Payment Method:** QRIS • Manual Review",
    `**Proof submitted:** <t:${Math.floor(new Date(transaction.paymentProof.submittedAt).getTime() / 1000)}:F>`,
    ...(transaction.approvedBy ? [`**Approved by:** <@${transaction.approvedBy}>`] : []),
    ...(transaction.deniedBy ? [`**Denied by:** <@${transaction.deniedBy}>`] : []),
    ...(transaction.denialReason ? [`**Reason:** ${transaction.denialReason}`] : []),
  ].join("\n")));
  card.addMediaGalleryComponents(new MediaGalleryBuilder().addItems({
    media: { url: `attachment://${transaction.paymentProof.filename}` },
    description: `Payment proof for ${transaction.transactionId}`,
  }));
  if (transaction.paymentStatus === "PENDING VERIFICATION") {
    card.addActionRowComponents(new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`payment:deny:${transaction.transactionId}`)
        .setLabel("Deny Payment").setEmoji("❌").setStyle(ButtonStyle.Danger),
    ));
  }
  return card;
}

function getPurchaseLogTicketCode(channelName, ticketNumber) {
  if (!ticketNumber) return null;
  const channelCode = String(channelName || "").match(/-([A-Z0-9]{4,})$/i)?.[1];
  return channelCode && channelCode.toUpperCase() === String(ticketNumber).toUpperCase()
    ? channelCode.toUpperCase()
    : null;
}

const DEFAULT_PAYMENT_LOG_TEMPLATES = {
  title: "{store} — {ticket}",
  body: "**User**\n└ » {user}\n\n**Item**\n└ » {product}\n\n**Total**\n└ » {amount}",
  footer: "Pierre Store • Purchase Log • ✅ VERIFIED",
};
const PAYMENT_LOG_TEMPLATE_TAGS = new Set(["store", "ticket", "user", "product", "amount", "date"]);

function renderPaymentLogTemplate(template, transaction, ticketCode, storeName) {
  const approvedAt = transaction.approvedAt || transaction.createdAt;
  const parsedDate = approvedAt ? new Date(approvedAt) : null;
  const values = {
    store: storeName,
    ticket: ticketCode || "kode tidak tersedia",
    user: transaction.buyerUserId ? `<@${transaction.buyerUserId}>` : "tidak tersedia",
    product: transaction.productName || "tidak tersedia",
    amount: formatRupiah(transaction.amount),
    date: parsedDate && Number.isFinite(parsedDate.getTime())
      ? parsedDate.toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })
      : "tidak tersedia",
  };
  return template.replace(/\{([a-z]+)\}/gi, (tag, name) => (
    Object.hasOwn(values, name.toLowerCase()) ? values[name.toLowerCase()] : tag
  ));
}

function paymentLogTemplates(settings = {}) {
  return Object.fromEntries(Object.entries(DEFAULT_PAYMENT_LOG_TEMPLATES).map(([key, fallback]) => [
    key,
    typeof settings.paymentLogTemplates?.[key] === "string"
      ? settings.paymentLogTemplates[key]
      : fallback,
  ]));
}

function buildPurchaseLogCard(
  transaction,
  ticketCode,
  storeName = config.paymentLogStoreName,
  templates = DEFAULT_PAYMENT_LOG_TEMPLATES,
) {
  const card = new ContainerBuilder();
  card.addTextDisplayComponents(new TextDisplayBuilder().setContent(
    `## ${renderPaymentLogTemplate(templates.title, transaction, ticketCode, storeName)}`,
  ));
  card.addSeparatorComponents(
    new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small),
  );
  card.addTextDisplayComponents(new TextDisplayBuilder().setContent(
    renderPaymentLogTemplate(templates.body, transaction, ticketCode, storeName),
  ));
  if (transaction.purchaseLogImageUrl) {
    card.addMediaGalleryComponents(new MediaGalleryBuilder().addItems({
      media: { url: transaction.purchaseLogImageUrl },
      description: "Pierre Store Purchase Log",
    }));
  }
  const footer = renderPaymentLogTemplate(templates.footer, transaction, ticketCode, storeName);
  if (footer) {
    card.addSeparatorComponents(
      new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small),
    );
    card.addTextDisplayComponents(new TextDisplayBuilder().setContent(`-# ${footer}`));
  }
  return card;
}

function buildPaymentLogTemplateModal(settings) {
  const templates = paymentLogTemplates(settings);
  return new ModalBuilder()
    .setCustomId("message-editor:payment-log")
    .setTitle("Edit template Payment Log")
    .addComponents(
      textInput({
        id: "title",
        label: "Judul ({store}, {ticket})",
        required: true,
        value: templates.title,
        maxLength: 256,
        placeholder: "Contoh: {store} — {ticket}",
      }),
      textInput({
        id: "body",
        label: "Isi ({user}, {product}, {amount})",
        required: true,
        value: templates.body,
        maxLength: 4000,
        style: TextInputStyle.Paragraph,
        placeholder: "{user}=mention buyer | {product}=produk | {amount}=total",
      }),
      textInput({
        id: "footer",
        label: "Footer ({date})",
        required: false,
        value: templates.footer,
        maxLength: 200,
        placeholder: "{date}=waktu persetujuan (WIB)",
      }),
    );
}

async function handleMessageEditorCommand(interaction) {
  if (!await hasAdminAccess(interaction)) {
    return interaction.reply({
      content: "Hanya administrator server yang dapat mengedit template pesan bot.",
      flags: MessageFlags.Ephemeral,
    });
  }
  const menu = new StringSelectMenuBuilder()
    .setCustomId("message-editor:select")
    .setPlaceholder("Pilih fitur yang ingin diedit")
    .addOptions({
      label: "Payment Log",
      description: "Edit judul, isi, dan footer log pembayaran berikutnya",
      value: "payment-log",
    });
  const panel = new ContainerBuilder()
    .addTextDisplayComponents(new TextDisplayBuilder().setContent([
      "## Editor pesan bot",
      "Pilih fitur untuk membuka modal edit. Pengaturan Payment Log berlaku untuk transaksi berikutnya; pesan lama tidak diubah.",
      "",
      "Placeholder Payment Log:",
      "`{store}` nama toko • `{ticket}` kode ticket • `{user}` mention buyer",
      "`{product}` nama produk • `{amount}` total rupiah • `{date}` waktu persetujuan WIB",
    ].join("\n")))
    .addActionRowComponents(new ActionRowBuilder().addComponents(menu));
  return interaction.reply({
    components: [panel],
    flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2,
  });
}

async function handleMessageEditorSelect(interaction) {
  if (interaction.customId !== "message-editor:select") return false;
  if (!await hasAdminAccess(interaction)) {
    await interaction.reply({
      content: "Hanya administrator server yang dapat mengedit template pesan bot.",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }
  if (interaction.values?.[0] !== "payment-log") {
    await interaction.reply({
      content: "Fitur editor yang dipilih tidak dikenal.",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }
  await interaction.showModal(buildPaymentLogTemplateModal(store.getGuild(interaction.guildId)));
  return true;
}

async function handlePaymentLogTemplateModal(interaction) {
  if (!await hasAdminAccess(interaction)) {
    return interaction.reply({
      content: "Hanya administrator server yang dapat mengedit template pesan bot.",
      flags: MessageFlags.Ephemeral,
    });
  }
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const templates = {
    title: interaction.fields.getTextInputValue("title").trim(),
    body: interaction.fields.getTextInputValue("body").trim(),
    footer: interaction.fields.getTextInputValue("footer").trim(),
  };
  const invalidTags = [...new Set(Object.values(templates).flatMap((template) => (
    [...template.matchAll(/\{([^{}]+)\}/g)]
      .map((match) => match[1])
      .filter((tag) => !PAYMENT_LOG_TEMPLATE_TAGS.has(tag.toLowerCase()))
  )))];
  if (invalidTags.length) {
    return interaction.editReply(
      `Placeholder tidak dikenal: ${invalidTags.map((tag) => `{${tag}}`).join(", ")}. Gunakan {store}, {ticket}, {user}, {product}, {amount}, atau {date}.`,
    );
  }
  const results = await Promise.all(Object.entries(templates).map(async ([key, value]) => (
    [key, await resolveEmojiShortcodes(value, interaction.guild)]
  )));
  const unresolved = [...new Set(results.flatMap(([, result]) => result.unresolved))];
  if (unresolved.length) {
    return interaction.editReply(unresolvedEmojiReply(unresolved));
  }
  const resolvedTemplates = Object.fromEntries(results.map(([key, result]) => [key, result.text]));
  await store.updateGuild(interaction.guildId, { paymentLogTemplates: resolvedTemplates });
  return interaction.editReply([
    "Template Payment Log berhasil disimpan untuk transaksi berikutnya.",
    "Placeholder {user} otomatis menjadi mention buyer dan dapat mengirim notifikasi sesuai izin mention Discord.",
    "Pesan Payment Log yang sudah terkirim tidak berubah.",
  ].join("\n"));
}

async function withPaymentTransactionLock(guildId, operation) {
  const previous = paymentTransactionLocks.get(guildId) || Promise.resolve();
  let release;
  const current = new Promise((resolve) => { release = resolve; });
  paymentTransactionLocks.set(guildId, current);
  await previous;
  try {
    return await operation();
  } finally {
    release();
    if (paymentTransactionLocks.get(guildId) === current) paymentTransactionLocks.delete(guildId);
  }
}

async function mutatePaymentTransaction(guildId, transactionId, update) {
  return withPaymentTransactionLock(guildId, async () => {
    const transactions = store.getGuild(guildId).paymentTransactions || {};
    const existing = transactions[transactionId];
    if (!existing) return null;
    const changed = update({ ...existing });
    if (!changed) return null;
    await store.updateGuild(guildId, {
      paymentTransactions: { ...transactions, [transactionId]: changed },
    });
    return changed;
  });
}

function paymentProofDirectory() {
  const dataPath = config.dataPath || path.resolve(process.cwd(), "data", "guilds.json");
  return path.resolve(path.dirname(dataPath), "payment-proofs");
}

async function downloadPaymentProof(attachment, transactionId) {
  if (!IMAGE_FORMATS[attachment?.contentType] || !Number.isSafeInteger(attachment.size)
    || attachment.size <= 0 || attachment.size > MAX_IMAGE_BYTES) {
    throw new Error("Bukti harus berupa file gambar yang didukung dan maksimal 8 MB.");
  }
  const url = new URL(attachment.url);
  if (url.protocol !== "https:" || !["cdn.discordapp.com", "media.discordapp.net", "cdn.discordapp.net"].includes(url.hostname)) {
    throw new Error("Sumber attachment bukti tidak valid.");
  }
  const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error(`Gambar bukti gagal diunduh (HTTP ${response.status}).`);
  const contentType = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (!IMAGE_FORMATS[contentType] || contentType !== attachment.contentType) {
    throw new Error("Format gambar bukti tidak cocok dengan attachment Discord.");
  }
  const buffer = await readLimitedResponseBuffer(response, MAX_IMAGE_BYTES, "Bukti pembayaran");
  if (!buffer.length) throw new Error("Bukti pembayaran kosong.");
  const filename = `payment-proof-${transactionId}.${IMAGE_FORMATS[contentType].filenameExtension}`;
  const directory = paymentProofDirectory();
  await fs.mkdir(directory, { recursive: true });
  await fs.writeFile(path.join(directory, filename), buffer);
  return {
    filename,
    storagePath: filename,
    contentType,
    size: buffer.length,
    submittedAt: new Date().toISOString(),
  };
}

async function readStoredPaymentProof(proof) {
  const filename = path.basename(proof?.storagePath || "");
  if (!filename || filename !== proof.storagePath) throw new Error("Path bukti pembayaran tersimpan tidak valid.");
  return fs.readFile(path.join(paymentProofDirectory(), filename));
}

function paymentMessageContains(message, transactionId) {
  try {
    return JSON.stringify((message.components || []).map((component) => component.toJSON?.() || component))
      .includes(transactionId) || String(message.content || "").includes(transactionId);
  } catch {
    return String(message.content || "").includes(transactionId);
  }
}

async function findRecentPaymentMessage(channel, predicate) {
  if (!channel.messages?.fetch) return null;
  const messages = await channel.messages.fetch({ limit: 100 });
  return [...messages.values()].find(predicate) || null;
}

async function fetchTransactionReviewChannel(guild, transaction) {
  const channel = await guild.channels.fetch(transaction.ticketChannelId);
  if (!isGuildText(channel)) throw new Error("Channel transaksi pembayaran bukan channel teks yang valid.");
  const permissions = channel.permissionsFor(guild.members.me);
  if (!permissions?.has(PermissionFlagsBits.ViewChannel) || !permissions.has(PermissionFlagsBits.SendMessages)
    || !permissions.has(PermissionFlagsBits.AttachFiles) || !permissions.has(PermissionFlagsBits.ReadMessageHistory)) {
    throw new Error("Bot memerlukan View Channel, Send Messages, Attach Files, dan Read Message History di channel transaksi untuk review bukti.");
  }
  return channel;
}

async function fetchPurchaseLogChannel(guild) {
  const paymentLogChannelId = store.getGuild(guild.id).purchaseLogChannelId;
  if (!paymentLogChannelId) throw new Error("Channel Purchase Log belum dikonfigurasi. Jalankan `/set ticket`.");
  const channel = await guild.channels.fetch(paymentLogChannelId);
  if (!isGuildText(channel)) throw new Error("Channel Purchase Log tersimpan bukan channel teks.");
  const permissions = channel.permissionsFor(guild.members.me);
  if (!permissions?.has(PermissionFlagsBits.ViewChannel) || !permissions.has(PermissionFlagsBits.SendMessages)
    || !permissions.has(PermissionFlagsBits.ReadMessageHistory)) {
    throw new Error("Bot memerlukan View Channel, Send Messages, dan Read Message History di purchase log.");
  }
  return channel;
}

async function ensurePaymentReviewMessage(guild, transaction) {
  const channel = await fetchTransactionReviewChannel(guild, transaction);
  if (transaction.reviewMessageId) {
    try {
      return await channel.messages.fetch(transaction.reviewMessageId);
    } catch (error) {
      if (error.code !== 10008) throw error;
    }
  }
  const existing = await findRecentPaymentMessage(channel, (message) => (
    message.author?.id === client.user?.id && paymentMessageContains(message, transaction.transactionId)
  ));
  if (existing) {
    await mutatePaymentTransaction(guild.id, transaction.transactionId, (current) => ({
      ...current, reviewMessageId: existing.id,
    }));
    return existing;
  }
  const proof = await readStoredPaymentProof(transaction.paymentProof);
  const message = await channel.send({
    components: [buildPaymentReviewCard(transaction)],
    files: [{ attachment: proof, name: transaction.paymentProof.filename }],
    flags: MessageFlags.IsComponentsV2,
    allowedMentions: { users: transaction.buyerUserId ? [transaction.buyerUserId] : [], parse: [] },
  });
  await mutatePaymentTransaction(guild.id, transaction.transactionId, (current) => ({
    ...current, reviewMessageId: message.id,
  }));
  return message;
}

async function editPaymentReviewMessage(guild, transaction, status) {
  const channel = await fetchTransactionReviewChannel(guild, transaction);
  const review = await channel.messages.fetch(transaction.reviewMessageId);
  const proof = await readStoredPaymentProof(transaction.paymentProof);
  await review.edit({
    components: [buildPaymentReviewCard(transaction, status)],
    files: [{ attachment: proof, name: transaction.paymentProof.filename }],
    flags: MessageFlags.IsComponentsV2,
    allowedMentions: { parse: [] },
  });
}

async function updatePaidPaymentPanel(guild, transaction) {
  const channel = await guild.channels.fetch(transaction.ticketChannelId);
  if (!isGuildText(channel)) throw new Error("Ticket transaksi tidak ditemukan.");
  const message = await channel.messages.fetch(transaction.discordPaymentMessageId);
  await message.edit({
    components: [buildPaidPaymentCard(transaction)],
    attachments: [],
    flags: MessageFlags.IsComponentsV2,
    allowedMentions: { parse: [] },
  });
  await mutatePaymentTransaction(guild.id, transaction.transactionId, (current) => ({ ...current, panelUpdated: true }));
}

function isUnknownChannelError(error) {
  return error?.code === 10003 || error?.rawError?.code === 10003;
}

async function markPaymentTicketUnavailable(guild, transactionId, error) {
  if (!isUnknownChannelError(error)) return false;
  await mutatePaymentTransaction(guild.id, transactionId, (current) => ({
    ...current,
    ticketChannelUnavailable: true,
  }));
  console.warn(`Channel ticket transaksi ${transactionId} tidak ditemukan; proses dilanjutkan tanpa pembaruan ticket.`);
  return true;
}

async function processPaidPayment(guild, transactionId) {
  let transaction = store.getGuild(guild.id).paymentTransactions?.[transactionId];
  if (!transaction || transaction.paymentStatus !== "PAID") return;
  if (!transaction.ticketChannelUnavailable && !transaction.reviewMessageUpdated) {
    try {
      await editPaymentReviewMessage(guild, transaction, "APPROVED");
      await mutatePaymentTransaction(guild.id, transactionId, (current) => ({ ...current, reviewMessageUpdated: true }));
    } catch (error) {
      if (!await markPaymentTicketUnavailable(guild, transactionId, error)) {
        console.error(`Pesan review transaksi ${transactionId} belum diperbarui:`, error);
      }
    }
  }
  transaction = store.getGuild(guild.id).paymentTransactions[transactionId];
  try {
    if (!transaction.ticketChannelUnavailable && !transaction.panelUpdated) {
      await updatePaidPaymentPanel(guild, transaction);
    }
  } catch (error) {
    if (!await markPaymentTicketUnavailable(guild, transactionId, error)) {
      console.error(`Panel pembayaran transaksi ${transactionId} belum diperbarui:`, error);
    }
  }
  transaction = store.getGuild(guild.id).paymentTransactions[transactionId];
  try {
    if (!transaction.ticketChannelUnavailable && !transaction.replySent) {
      const channel = await guild.channels.fetch(transaction.ticketChannelId);
      const paymentMessage = await channel.messages.fetch(transaction.discordPaymentMessageId);
      const existingReply = await findRecentPaymentMessage(channel, (message) => (
        message.reference?.messageId === transaction.discordPaymentMessageId
        && String(message.content || "").includes("Pembayaran Berhasil!")
      ));
      const reply = existingReply || await paymentMessage.reply({
        content: "✅ Pembayaran Berhasil!\n\nTerima kasih telah berbelanja di Aurevien Empire ♡\n\nPembayaran kamu telah berhasil dikonfirmasi oleh admin. Pesananmu akan segera diproses. Silakan tunggu informasi selanjutnya di ticket ini.",
        allowedMentions: { parse: [] },
      });
      await mutatePaymentTransaction(guild.id, transactionId, (current) => ({
        ...current, replySent: true, paymentReplyMessageId: reply.id,
      }));
    }
  } catch (error) {
    if (!await markPaymentTicketUnavailable(guild, transactionId, error)) {
      console.error(`Reply buyer transaksi ${transactionId} belum terkirim:`, error);
    }
  }
  transaction = store.getGuild(guild.id).paymentTransactions[transactionId];
  try {
    if (!transaction.purchaseLogSent) {
      const channel = await fetchPurchaseLogChannel(guild);
      const existingLog = await findRecentPaymentMessage(channel, (message) => (
        message.author?.id === client.user?.id && paymentMessageContains(message, transaction.transactionId)
      ));
      let bannerAsset = null;
      if (!existingLog && config.paymentLogImageUrl) {
        try {
          const imageUrl = new URL(config.paymentLogImageUrl);
          if (!isOfficialDiscordImageUrl(imageUrl)) {
            throw new Error("PAYMENT_LOG_IMAGE_URL harus berasal dari CDN resmi Discord.");
          }
          bannerAsset = await fetchConfiguredImageAsset("paymentLogImageUrl", "PAYMENT_LOG_IMAGE_URL");
        } catch (error) {
          console.warn(`Gambar Payment Log tidak tersedia untuk guild ${guild.id}; log dikirim tanpa banner:`, error.message);
        }
      }
      let ticketCode = null;
      if (!transaction.ticketChannelUnavailable) {
        try {
          const ticketChannel = await guild.channels.fetch(transaction.ticketChannelId);
          ticketCode = isGuildText(ticketChannel)
            ? getPurchaseLogTicketCode(ticketChannel.name, transaction.ticketNumber)
            : null;
        } catch (error) {
          if (!isUnknownChannelError(error)) throw error;
        }
      }
      let storeName = config.paymentLogStoreName;
      if (!existingLog) {
        const storeNameResult = await resolveEmojiShortcodes(storeName, guild);
        if (storeNameResult.unresolved.length) {
          console.warn(`Shortcode emoji nama toko tidak dapat dipetakan untuk guild ${guild.id}: ${storeNameResult.unresolved.join(", ")}.`);
        }
        storeName = storeNameResult.text;
      }
      const log = existingLog || await channel.send({
        components: [buildPurchaseLogCard({
          ...transaction,
          purchaseLogImageUrl: bannerAsset ? `attachment://${bannerAsset.filename}` : "",
        }, ticketCode, storeName, paymentLogTemplates(store.getGuild(guild.id)))],
        ...(bannerAsset ? { files: [{ attachment: bannerAsset.buffer, name: bannerAsset.filename }] } : {}),
        flags: MessageFlags.IsComponentsV2,
        allowedMentions: { users: [transaction.buyerUserId], parse: [] },
      });
      await mutatePaymentTransaction(guild.id, transactionId, (current) => ({
        ...current, purchaseLogSent: true, purchaseLogMessageId: log.id,
      }));
    }
  } catch (error) {
    console.error(`Purchase log transaksi ${transactionId} belum terkirim:`, error);
  }
}

async function processDeniedPayment(guild, transactionId) {
  const transaction = store.getGuild(guild.id).paymentTransactions?.[transactionId];
  if (!transaction || transaction.paymentStatus !== "DENIED") return;
  if (!transaction.ticketChannelUnavailable && !transaction.reviewMessageUpdated) {
    try {
      await editPaymentReviewMessage(guild, transaction, "DENIED");
      await mutatePaymentTransaction(guild.id, transactionId, (current) => ({ ...current, reviewMessageUpdated: true }));
    } catch (error) {
      if (!await markPaymentTicketUnavailable(guild, transactionId, error)) {
        console.error(`Pesan review transaksi ditolak ${transactionId} belum diperbarui:`, error);
      }
    }
  }
  if (!transaction.denialNoticeSent) {
    try {
      const buyer = await client.users.fetch(transaction.buyerUserId);
      await buyer.send(`Pembayaran untuk transaksi \`${transaction.transactionId}\` ditolak oleh admin.${transaction.denialReason ? ` Alasan: ${transaction.denialReason}` : ""}`);
      await mutatePaymentTransaction(guild.id, transactionId, (current) => ({ ...current, denialNoticeSent: true }));
    } catch (error) {
      console.error(`Notifikasi penolakan transaksi ${transactionId} belum terkirim:`, error);
    }
  }
}

async function recoverPaymentTransactions(guild) {
  const transactions = Object.values(store.getGuild(guild.id).paymentTransactions || {});
  for (const transaction of transactions) {
    if (transaction.paymentStatus === "PENDING VERIFICATION" && transaction.paymentProof && !transaction.reviewMessageId) {
      try {
        await ensurePaymentReviewMessage(guild, transaction);
      } catch (error) {
        console.error(`Review transaksi ${transaction.transactionId} menunggu pengiriman ulang:`, error);
      }
    } else if (transaction.paymentStatus === "PAID") {
      await processPaidPayment(guild, transaction.transactionId);
    } else if (transaction.paymentStatus === "DENIED") {
      await processDeniedPayment(guild, transaction.transactionId);
    }
  }
}

async function hasQrisAccess(interaction) {
  return hasAdminAccess(interaction);
}

async function handlePaymentComponents(interaction) {
  if (!interaction.customId.startsWith("payment:")) return false;
  const [, action, transactionId] = interaction.customId.split(":");
  const transaction = store.getGuild(interaction.guildId).paymentTransactions?.[transactionId];
  if (!transaction) {
    await interaction.reply({ content: "Transaksi pembayaran tidak ditemukan.", flags: MessageFlags.Ephemeral });
    return true;
  }
  if (action === "proof") {
    const settings = store.getGuild(interaction.guildId);
    const hasMemberRole = settings.ticketMemberRoleId
      ? await memberHasRole(interaction, settings.ticketMemberRoleId)
      : false;
    const hasTicketAdminRole = settings.ticketAdminRoleId
      ? await memberHasRole(interaction, settings.ticketAdminRoleId)
      : false;
    const isAdmin = await hasAdminAccess(interaction);
    if (interaction.message.id !== transaction.discordPaymentMessageId || interaction.user.bot
      || !hasMemberRole
      || hasTicketAdminRole
      || isAdmin
      || (transaction.buyerUserId && interaction.user.id !== transaction.buyerUserId)
      || transaction.paymentStatus !== "PENDING") {
      await interaction.reply({
        content: "Tombol upload bukti hanya dapat digunakan oleh buyer yang memiliki role Member ticket.",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    const updated = await mutatePaymentTransaction(interaction.guildId, transactionId, (current) => ({
      ...current,
      buyerUserId: current.buyerUserId || interaction.user.id,
    }));
    if (!updated) {
      await interaction.reply({ content: "Status transaksi berubah. Coba lagi.", flags: MessageFlags.Ephemeral });
      return true;
    }
    await interaction.reply({
      content: "Silahkan upload bukti pembayaran anda di sini.",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }
  if (!["approve", "deny"].includes(action) || !await hasQrisAccess(interaction)) {
    await interaction.reply({ content: "Hanya admin yang berwenang dapat meninjau pembayaran.", flags: MessageFlags.Ephemeral });
    return true;
  }
  if (action === "approve") {
    await interaction.reply({
      content: "Persetujuan pembayaran sekarang dilakukan dengan `/acc payment` di channel transaksi.",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }
  if (interaction.channelId !== transaction.ticketChannelId || interaction.message.id !== transaction.reviewMessageId
    || transaction.paymentStatus !== "PENDING VERIFICATION" || !transaction.paymentProof) {
    await interaction.reply({ content: "Transaksi tidak lagi menunggu verifikasi.", flags: MessageFlags.Ephemeral });
    return true;
  }
  if (action === "deny") {
    await interaction.showModal(new ModalBuilder()
      .setCustomId(`payment-deny-reason:${transactionId}`)
      .setTitle("Alasan Penolakan")
      .addComponents(textInput({ id: "reason", label: "Alasan untuk buyer", required: true, maxLength: 250 })));
    return true;
  }
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const approvedAt = new Date().toISOString();
  const approved = await mutatePaymentTransaction(interaction.guildId, transactionId, (current) => (
    current.paymentStatus === "PENDING VERIFICATION" && current.paymentProof
      ? { ...current, paymentStatus: "PAID", approvedBy: interaction.user.id, approvedAt,
        panelUpdated: false, replySent: false, purchaseLogSent: false, reviewMessageUpdated: false,
        ticketChannelUnavailable: false }
      : null
  ));
  if (!approved) return interaction.editReply("Transaksi sudah diproses; tidak ada perubahan dilakukan.");
  await processPaidPayment(interaction.guild, transactionId);
  const latest = store.getGuild(interaction.guildId).paymentTransactions[transactionId];
  const pending = [
    latest.panelUpdated ? null : "panel pembayaran",
    latest.replySent ? null : "reply buyer",
    latest.purchaseLogSent ? null : "purchase log",
  ].filter(Boolean);
  await interaction.editReply(pending.length
    ? `Pembayaran disetujui manual dan status PAID tersimpan. Pengiriman tertunda: ${pending.join(", ")}.`
    : "Pembayaran disetujui manual; panel, reply buyer, dan purchase log diperbarui.");
  return true;
}

async function handlePaymentDenialModal(interaction) {
  const transactionId = interaction.customId.slice("payment-deny-reason:".length);
  const current = store.getGuild(interaction.guildId).paymentTransactions?.[transactionId];
  if (!await hasQrisAccess(interaction) || interaction.channelId !== current?.ticketChannelId || !current
    || interaction.message?.id !== current.reviewMessageId || current.paymentStatus !== "PENDING VERIFICATION") {
    return interaction.reply({ content: "Transaksi tidak lagi menunggu verifikasi.", flags: MessageFlags.Ephemeral });
  }
  const reason = interaction.fields.getTextInputValue("reason").trim();
  if (!reason) return interaction.reply({ content: "Alasan penolakan wajib diisi.", flags: MessageFlags.Ephemeral });
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const reasonResult = await resolveEmojiShortcodes(reason, interaction.guild);
  if (reasonResult.unresolved.length) {
    return interaction.editReply(unresolvedEmojiReply(reasonResult.unresolved));
  }
  const denied = await mutatePaymentTransaction(interaction.guildId, transactionId, (transaction) => (
    transaction.paymentStatus === "PENDING VERIFICATION"
      ? { ...transaction, paymentStatus: "DENIED", deniedBy: interaction.user.id,
        deniedAt: new Date().toISOString(), denialReason: reasonResult.text, denialNoticeSent: false, reviewMessageUpdated: false }
      : null
  ));
  if (!denied) return interaction.editReply("Transaksi sudah diproses.");
  await processDeniedPayment(interaction.guild, transactionId);
  await interaction.editReply("Pembayaran ditolak. Bot akan mencoba ulang notifikasi buyer jika DM gagal.");
}

async function handlePaymentProofMessage(message) {
  if (!message.guild || !message.author || message.author.bot || message.webhookId || !message.attachments?.size) return false;
  const memberRoleId = store.getGuild(message.guild.id).ticketMemberRoleId;
  if (!memberRoleId || hasGuildRole(message.member, memberRoleId) !== true) return false;
  const transaction = Object.values(store.getGuild(message.guild.id).paymentTransactions || {}).find((entry) => (
    entry.ticketChannelId === message.channelId && entry.buyerUserId === message.author.id
    && entry.paymentStatus === "PENDING"
  ));
  if (!transaction) return false;
  const attachment = [...message.attachments.values()].find((file) => IMAGE_FORMATS[file.contentType]);
  if (!attachment || attachment.size > MAX_IMAGE_BYTES) {
    await message.channel.send("Bukti harus berupa gambar yang didukung dan berukuran maksimal 8 MB. Tekan tombol Submit Payment Proof untuk mencoba lagi.");
    return true;
  }
  const proof = await downloadPaymentProof(attachment, transaction.transactionId);
  const updated = await mutatePaymentTransaction(message.guild.id, transaction.transactionId, (current) => (
    current.paymentStatus === "PENDING" && current.buyerUserId === message.author.id
      ? { ...current, paymentStatus: "PENDING VERIFICATION", paymentProof: { ...proof, sourceMessageId: message.id },
        proofSubmittedAt: proof.submittedAt, reviewMessageId: null, reviewMessageUpdated: false }
      : null
  ));
  if (!updated) return true;
  await ensurePaymentReviewMessage(message.guild, updated);
  await message.channel.send("Bukti pembayaran diteruskan kepada admin. Status tetap menunggu verifikasi manual.");
  return true;
}

async function handleQrisModal(interaction) {
  if (paymentCreationLocks.has(interaction.guildId)) {
    return interaction.reply({ content: "Tagihan lain sedang dibuat. Tunggu sebentar.", flags: MessageFlags.Ephemeral });
  }
  paymentCreationLocks.add(interaction.guildId);
  let transactionId;
  let paymentMessage;
  let transactionCreated = false;
  let invoiceReady = false;
  let deferred = false;
  const reply = (payload) => deferred ? interaction.editReply(payload) : interaction.reply(payload);
  try {
    const channel = interaction.channel;
    const ticket = parseTicketTopic(channel?.topic);
    if (!isGuildText(channel) || interaction.customId !== `qrist-submit:${channel.id}`
      || !await hasQrisAccess(interaction)) {
      return reply({ content: "Formulir /qrist tidak valid atau akses kamu sudah berubah.", flags: MessageFlags.Ephemeral });
    }
    const isPurchaseTicket = ticket?.type === "order";
    const ticketNumber = isPurchaseTicket ? getTicketNumber(channel, ticket) : null;
    const productName = interaction.fields.getTextInputValue("product").trim();
    const amount = parseRupiahAmount(interaction.fields.getTextInputValue("price"));
    if (!productName || productName.length > 100) {
      return reply({ content: "Nama produk tidak valid.", flags: MessageFlags.Ephemeral });
    }
    const botPermissions = channel.permissionsFor(interaction.guild.members.me);
    if (!botPermissions?.has(PermissionFlagsBits.ViewChannel)
      || !botPermissions.has(PermissionFlagsBits.SendMessages)
      || !botPermissions.has(PermissionFlagsBits.AttachFiles)
      || !botPermissions.has(PermissionFlagsBits.ReadMessageHistory)) {
      return reply({ content: "Bot memerlukan View Channel, Send Messages, Attach Files, dan Read Message History di channel ini untuk membuat tagihan dan meninjau bukti.", flags: MessageFlags.Ephemeral });
    }
    const transactions = store.getGuild(interaction.guildId).paymentTransactions || {};
    const orderTicketId = isPurchaseTicket ? ticket.ticketId : channel.id;
    const duplicate = Object.values(transactions).find((item) => (
      item.orderTicketId === orderTicketId
      && (
        ["PENDING", "PENDING VERIFICATION"].includes(item.paymentStatus)
        || (isPurchaseTicket && item.paymentStatus === "PAID")
      )
    ));
    if (duplicate) {
      return reply({ content: `Ticket ini sudah memiliki transaksi \`${duplicate.transactionId}\` berstatus ${duplicate.paymentStatus}.`, flags: MessageFlags.Ephemeral });
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    deferred = true;
    const productNameResult = await resolveEmojiShortcodes(productName, interaction.guild);
    if (productNameResult.unresolved.length) {
      return reply({
        content: unresolvedEmojiReply(productNameResult.unresolved),
        flags: MessageFlags.Ephemeral,
      });
    }
    const asset = await fetchConfiguredImageAsset("qrisImageUrl", "QRIS_IMAGE_URL");
    transactionId = randomUUID();
    const transaction = {
      transactionId,
      orderTicketId,
      ticketChannelId: channel.id,
      ticketNumber,
      buyerUserId: isPurchaseTicket ? ticket.creatorId : null,
      productName: productNameResult.text, amount, paymentStatus: "PENDING",
      createdAt: new Date().toISOString(), discordPaymentMessageId: null,
      panelUpdated: false, replySent: false, purchaseLogSent: false,
    };
    transactionCreated = true;
    await store.updateGuild(interaction.guildId, {
      paymentTransactions: { ...transactions, [transactionId]: transaction },
    });
    paymentMessage = await channel.send({
      components: [buildQrisPaymentCard(transaction, `attachment://${asset.filename}`)],
      files: [{ attachment: asset.buffer, name: asset.filename }],
      flags: MessageFlags.IsComponentsV2,
      allowedMentions: { parse: [] },
    });
    await mutatePaymentTransaction(interaction.guildId, transactionId, (current) => ({
      ...current, discordPaymentMessageId: paymentMessage.id, panelUpdated: true,
    }));
    invoiceReady = true;
    await reply({
      content: `Tagihan QRIS dibuat dengan status **Pending** di ${channel}. Buyer dengan role Member ticket dapat menekan tombol bukti pada panel ini; admin tidak dapat mengirim bukti untuk transaksi ini. Bukti dan tombol review admin akan tetap berada di channel transaksi. Setelah disetujui, ringkasan pembelian dikirim ke channel purchase log.`,
      flags: MessageFlags.Ephemeral,
    });
  } catch (error) {
    console.error("Gagal membuat tagihan QRIS:", error);
    if (transactionCreated && !invoiceReady) {
      let messageRemoved = !paymentMessage;
      if (paymentMessage) {
        try {
          await paymentMessage.delete();
          messageRemoved = true;
        } catch (cleanupError) {
          console.error(`Gagal menghapus panel tagihan QRIS yang belum tersimpan (${paymentMessage.id}):`, cleanupError);
        }
      }
      if (messageRemoved) {
        try {
          const currentTransactions = store.getGuild(interaction.guildId).paymentTransactions || {};
          const current = currentTransactions[transactionId];
          if (current?.paymentStatus === "PENDING") {
            const { [transactionId]: removed, ...remainingTransactions } = currentTransactions;
            await store.updateGuild(interaction.guildId, { paymentTransactions: remainingTransactions });
          }
        } catch (cleanupError) {
          console.error(`Gagal membersihkan transaksi QRIS yang tidak berhasil dibuat (${transactionId}):`, cleanupError);
        }
      } else {
        try {
          await mutatePaymentTransaction(interaction.guildId, transactionId, (current) => ({
            ...current,
            discordPaymentMessageId: paymentMessage.id,
            panelUpdated: true,
          }));
        } catch (cleanupError) {
          console.error(`Gagal menyimpan ulang ID panel tagihan QRIS (${transactionId}):`, cleanupError);
        }
      }
    }
    if (error instanceof Error && /Harga harus/.test(error.message)) {
      return reply({ content: error.message, flags: MessageFlags.Ephemeral });
    }
    return reply({
      content: error instanceof Error
        ? `Tagihan QRIS gagal dibuat: ${error.message}`
        : "Tagihan QRIS gagal dibuat karena terjadi kesalahan yang tidak diketahui.",
      flags: MessageFlags.Ephemeral,
    });
  } finally {
    paymentCreationLocks.delete(interaction.guildId);
  }
}

async function handlePaymentApprovalCommand(interaction) {
  if (!await hasQrisAccess(interaction)) {
    return interaction.reply({
      content: "Hanya administrator server atau role Admin ticket yang dapat menyetujui pembayaran.",
      flags: MessageFlags.Ephemeral,
    });
  }
  if (!isGuildText(interaction.channel)) {
    return interaction.reply({ content: "Jalankan `/acc payment` di channel tempat bukti pembayaran dikirim.", flags: MessageFlags.Ephemeral });
  }
  const pendingTransactions = Object.values(store.getGuild(interaction.guildId).paymentTransactions || {}).filter((transaction) => (
    transaction.ticketChannelId === interaction.channelId
    && transaction.paymentStatus === "PENDING VERIFICATION"
    && transaction.paymentProof
  ));
  if (pendingTransactions.length === 0) {
    return interaction.reply({
      content: "Tidak ada bukti pembayaran yang menunggu persetujuan di channel ini.",
      flags: MessageFlags.Ephemeral,
    });
  }
  if (pendingTransactions.length > 1) {
    return interaction.reply({
      content: "Ada lebih dari satu pembayaran yang menunggu persetujuan di channel ini. Proses satu transaksi terlebih dahulu agar tidak salah menyetujui.",
      flags: MessageFlags.Ephemeral,
    });
  }
  const [pendingTransaction] = pendingTransactions;
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const approvedAt = new Date().toISOString();
  const approved = await mutatePaymentTransaction(interaction.guildId, pendingTransaction.transactionId, (current) => (
    current.paymentStatus === "PENDING VERIFICATION" && current.paymentProof
      ? { ...current, paymentStatus: "PAID", approvedBy: interaction.user.id, approvedAt,
        panelUpdated: false, replySent: false, purchaseLogSent: false, reviewMessageUpdated: false }
      : null
  ));
  if (!approved) return interaction.editReply("Transaksi sudah diproses; tidak ada perubahan dilakukan.");
  await processPaidPayment(interaction.guild, pendingTransaction.transactionId);
  const latest = store.getGuild(interaction.guildId).paymentTransactions[pendingTransaction.transactionId];
  const pending = [
    latest.ticketChannelUnavailable || latest.panelUpdated ? null : "panel pembayaran",
    latest.ticketChannelUnavailable || latest.replySent ? null : "reply buyer",
    latest.purchaseLogSent ? null : "purchase log",
  ].filter(Boolean);
  if (latest.ticketChannelUnavailable) {
    return interaction.editReply(pending.length
      ? `Pembayaran disetujui. Channel ticket sudah tidak tersedia, jadi review, panel, dan reply tidak dapat diperbarui. Pengiriman tertunda: ${pending.join(", ")}. Bot akan mencoba ulang setelah restart.`
      : "Pembayaran disetujui dan dikirim ke purchase log. Channel ticket sudah tidak tersedia, jadi review, panel, dan reply tidak dapat diperbarui.");
  }
  return interaction.editReply(pending.length
    ? `Pembayaran disetujui manual dan status PAID tersimpan. Pengiriman tertunda: ${pending.join(", ")}. Bot akan mencoba ulang setelah restart.`
    : "Pembayaran disetujui; panel diperbarui dan ringkasan berhasil dikirim ke purchase log.");
}

async function handleSlashCommand(interaction) {
  if (!interaction.inGuild()) {
    return interaction.reply({ content: "Perintah ini hanya tersedia di server.", flags: MessageFlags.Ephemeral });
  }

  const privilegedCommands = new Set([
    "warn", "warnings", "clear-warnings", "timeout", "untimeout", "kick", "ban", "unban",
    "set-modlog", "modlogs", "case", "mod-config", "set-modrole", "set-punishment",
    "set", "inviter", "panel", "announcement", "pricelist", "qrist", "acc",
    "hapus", "edit-pesan",
  ]);
  if (privilegedCommands.has(interaction.commandName) && !await hasAdminAccess(interaction)) {
    return interaction.reply({
      content: "Perintah ini hanya dapat digunakan administrator atau pemilik server.",
      flags: MessageFlags.Ephemeral,
    });
  }

  if ([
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
  ].includes(interaction.commandName)) {
    return handleModerationCommand(interaction);
  }

  if (interaction.commandName === "edit-pesan") return handleMessageEditorCommand(interaction);

  if (interaction.commandName === "set") {
    const subcommand = interaction.options.getSubcommand();
    if (subcommand === "welcome") {
      return handleWelcome(interaction);
    }
    if (subcommand === "ticket") {
      return handleTicketSetup(interaction);
    }
    if (subcommand === "verify") {
      const channel = interaction.options.getChannel("channel", true);
      const role = interaction.options.getRole("role", true);
      const resetRole = interaction.options.getRole("reset_role", true);
      return handleVerificationPanel(interaction, {
        channelId: channel.id,
        roleId: role.id,
        resetRoleId: resetRole.id,
      });
    }
    if (subcommand === "order") {
      return handleOrderChannelSetup(interaction);
    }
  }
  if (interaction.commandName === "inviter") {
    const channel = interaction.options.getChannel("channel", true);
    if (!canSend(channel, PermissionFlagsBits.SendMessages)) {
      return interaction.reply({ content: "Bot tidak memiliki izin mengirim pesan di channel itu.", flags: MessageFlags.Ephemeral });
    }
    const currentTemplate = store.getGuild(interaction.guildId).inviterMessageTemplate;
    const modal = new ModalBuilder()
      .setCustomId(`inviter:${channel.id}`)
      .setTitle("Atur pesan inviter")
      .addComponents(textInput({
        id: "template",
        label: "Pesan + emoji :nama: / <:nama:id>",
        required: true,
        value: currentTemplate || DEFAULT_INVITER_TEMPLATE,
        maxLength: 4000,
        style: TextInputStyle.Paragraph,
      }));
    return interaction.showModal(modal);
  }
  if (interaction.commandName === "panel") return handleVerificationPanel(interaction);
  if (interaction.commandName === "reset" && interaction.options.getSubcommand() === "verif") {
    return handleVerificationReset(interaction);
  }
  if (interaction.commandName === "announcement") return handleAnnouncement(interaction);
  if (interaction.commandName === "pricelist") return handlePricelist(interaction);
  if (interaction.commandName === "qrist") return handleQrisCommand(interaction);
  if (interaction.commandName === "acc" && interaction.options.getSubcommand() === "payment") {
    return handlePaymentApprovalCommand(interaction);
  }
  if (interaction.commandName === "hapus") return handlePurge(interaction);
  return interaction.reply({ content: "Perintah tidak dikenal.", flags: MessageFlags.Ephemeral });
}

async function handleModal(interaction) {
  if (interaction.customId.startsWith("qrist-submit:")) {
    return handleQrisModal(interaction);
  }
  if (interaction.customId === "message-editor:payment-log") {
    return handlePaymentLogTemplateModal(interaction);
  }
  if (interaction.customId.startsWith("payment-deny-reason:")) {
    return handlePaymentDenialModal(interaction);
  }

  if (interaction.customId.startsWith("pricelist-submit:")) {
    return handlePricelistModal(interaction);
  }

  if (interaction.customId.startsWith("ticket-setup-content:")) {
    return handleTicketSetupContentModal(interaction);
  }

  if (interaction.customId.startsWith("ticket-setup-roles:")) {
    return handleTicketSetupRolesModal(interaction);
  }

  if (interaction.customId.startsWith("ticket-setup-payment-log:")) {
    return handleTicketSetupPaymentLogModal(interaction);
  }

  if (interaction.customId.startsWith("verify-submit:")) {
    return handleVerificationModal(interaction);
  }

  if (interaction.customId.startsWith("inviter:")) {
    const channelId = interaction.customId.slice("inviter:".length);
    const channel = interaction.guild?.channels.cache.get(channelId);
    const messageTemplateInput = interaction.fields.getTextInputValue("template");
    if (!isGuildText(channel)) {
      return interaction.reply({ content: "Channel inviter tidak ditemukan atau bukan channel teks.", flags: MessageFlags.Ephemeral });
    }
    if (!canSend(channel, PermissionFlagsBits.SendMessages)) {
      return interaction.reply({ content: "Bot tidak memiliki izin mengirim pesan di channel itu.", flags: MessageFlags.Ephemeral });
    }
    const deferred = await deferForEmojiResolution(interaction, [messageTemplateInput]);
    const templateResult = await resolveEmojiShortcodes(messageTemplateInput, interaction.guild);
    if (templateResult.unresolved.length) {
      return replyAfterEmojiResolution(interaction, deferred, {
        content: unresolvedEmojiReply(templateResult.unresolved),
        flags: MessageFlags.Ephemeral,
      });
    }
    const messageTemplate = templateResult.text;
    if (!messageTemplate.trim()) {
      return replyAfterEmojiResolution(interaction, deferred, {
        content: "Template pesan inviter tidak boleh kosong.",
        flags: MessageFlags.Ephemeral,
      });
    }
    await store.updateGuild(interaction.guildId, {
      inviterChannelId: channel.id,
      inviterMessageTemplate: messageTemplate,
    });
    try {
      await snapshotInvites(interaction.guild);
    } catch (error) {
      console.warn(`Invite attribution tidak tersedia untuk guild ${interaction.guildId}:`, error.message);
    }
    return replyAfterEmojiResolution(interaction, deferred, {
      content: `Pesan inviter disimpan untuk ${channel}.`,
      flags: MessageFlags.Ephemeral,
    });
  }

  if (interaction.customId.startsWith("announcement:")) {
    return handleAnnouncementModal(interaction);
  }
}

function getVerificationRecords(guildId) {
  return store.getGuild(guildId).verificationMembers || {};
}

function hasGuildRole(member, roleId) {
  const roles = member?.roles;
  if (roles?.cache?.has) return roles.cache.has(roleId);
  if (Array.isArray(roles)) return roles.includes(roleId);
  return null;
}

function cooldownRemaining(verifiedAt, now = Date.now()) {
  if (!verifiedAt) return 0;
  const timestamp = new Date(verifiedAt).getTime();
  if (!Number.isFinite(timestamp)) return 0;
  return Math.max(0, VERIFICATION_COOLDOWN_MS - (now - timestamp));
}

function formatCooldown(milliseconds) {
  const days = Math.ceil(milliseconds / (24 * 60 * 60 * 1000));
  return `${days} hari`;
}

function hasVerificationPermissions(guild, role, { needsRole, needsNickname }) {
  const permissions = guild.members.me?.permissions;
  return Boolean(
    permissions
    && (!needsRole || (permissions.has(PermissionFlagsBits.ManageRoles) && role.editable))
    && (!needsNickname || permissions.has(PermissionFlagsBits.ManageNicknames))
  );
}

function getNicknamePermissionProblem(guild, member) {
  const botMember = guild.members.me;
  if (!botMember?.permissions.has(PermissionFlagsBits.ManageNicknames)) {
    return "Role akun bot Vienna belum memiliki izin Kelola Nama Panggilan.";
  }
  if (member.id === guild.ownerId) {
    return "Discord tidak mengizinkan bot mengubah nickname pemilik server.";
  }

  const botHighestRole = botMember.roles?.highest;
  const memberHighestRole = member.roles?.highest;
  if (
    botHighestRole
    && memberHighestRole
    && botHighestRole.comparePositionTo(memberHighestRole) <= 0
  ) {
    return "Role tertinggi anggota ini setara atau lebih tinggi daripada role tertinggi bot Vienna.";
  }
  return null;
}

function buildVerificationModal(role) {
  return new ModalBuilder()
    .setCustomId(`verify-submit:${role.id}`)
    .setTitle("Atur Identitas Vienna")
    .addComponents(
      textInput({
        id: "new-name",
        label: "Nama baru di server",
        required: true,
        maxLength: 32,
      }),
    );
}

async function sendVerificationAnnouncement(interaction, role, member, serverNickname) {
  const bannerAsset = await fetchConfiguredImageAsset("verifyBannerUrl", "Banner kartu verifikasi");
  return interaction.channel.send({
    components: [buildVerificationCard({
      bannerUrl: `attachment://${bannerAsset.filename}`,
      avatarUrl: interaction.user.displayAvatarURL({ extension: "png", size: 256 }),
      role,
      member,
      serverNickname: normalizeIdentityName(serverNickname),
      isSuccess: true,
    })],
    flags: MessageFlags.IsComponentsV2,
    files: [{ attachment: bannerAsset.buffer, name: bannerAsset.filename }],
    allowedMentions: { parse: [], users: [member.id], roles: [role.id] },
  });
}

async function restoreRecentMemberRole(interaction, role, member, record) {
  const recordsBefore = getVerificationRecords(interaction.guildId);
  const recordsAfter = {
    ...recordsBefore,
    [member.id]: { ...record, leftAt: null },
  };

  try {
    await member.roles.add(role, "Memulihkan role verifikasi setelah anggota kembali");
    await store.updateGuild(interaction.guildId, { verificationMembers: recordsAfter });
    await sendVerificationAnnouncement(
      interaction,
      role,
      member,
      record.name || member.nickname || member.user.username,
    );
  } catch (error) {
    console.error(`Gagal memulihkan verifikasi untuk anggota ${member.id}:`, error);
    let roleRestored = false;
    let recordRestored = false;
    try {
      await member.roles.remove(role, "Pemulihan setelah proses verifikasi gagal");
      roleRestored = true;
    } catch (rollbackError) {
      console.error(`Gagal membatalkan role anggota ${member.id}:`, rollbackError);
    }
    try {
      await store.updateGuild(interaction.guildId, { verificationMembers: recordsBefore });
      recordRestored = true;
    } catch (rollbackError) {
      console.error(`Gagal memulihkan catatan verifikasi anggota ${member.id}:`, rollbackError);
    }
    return interaction.editReply(
      roleRestored && recordRestored
        ? "Pemulihan role gagal diselesaikan. Silakan coba lagi."
        : "Pemulihan verifikasi gagal sebagian. Hubungi administrator server.",
    );
  }
  return interaction.editReply("Role verifikasi dipulihkan menggunakan identitas tersimpan. Nama server tidak diubah.");
}

async function handleButton(interaction) {
  if (!interaction.customId.startsWith("verify:")) return;
  if (!interaction.guild || !interaction.user) {
    return interaction.reply({ content: "Verifikasi hanya dapat digunakan di dalam server.", flags: MessageFlags.Ephemeral });
  }
  const buttonRoleId = interaction.customId.slice("verify:".length);
  const verificationSettings = store.getGuild(interaction.guildId);
  const verificationChannelId = verificationSettings.verificationChannelId;
  const verificationRoleId = verificationSettings.verificationRoleId;
  const isSavedVerificationPanel = Boolean(
    interaction.channelId === verificationChannelId
    && interaction.message?.id
    && interaction.message.id === verificationSettings.verificationPanelMessageId
    && interaction.message.author?.id === interaction.client?.user?.id,
  );
  if (
    !verificationChannelId
    || !verificationRoleId
    || !isHttpsUrl(config.verifyBannerUrl)
    || interaction.channelId !== verificationChannelId
    || (buttonRoleId !== verificationRoleId && !isSavedVerificationPanel)
  ) {
    let reason = "Panel ini bukan panel verifikasi aktif.";
    if (!verificationChannelId || !verificationRoleId || !isHttpsUrl(config.verifyBannerUrl)) {
      reason = "Konfigurasi verifikasi belum lengkap atau URL banner tidak valid.";
    } else if (interaction.channelId !== verificationChannelId) {
      reason = "Panel ini berada di channel lama. Gunakan panel terbaru di channel verifikasi yang dikonfigurasi.";
    } else if (buttonRoleId !== verificationRoleId && !isSavedVerificationPanel) {
      reason = "Role pada tombol panel lama berbeda dari pengaturan aktif. Minta administrator menyinkronkan panel terbaru.";
    }
    return interaction.reply({ content: reason, flags: MessageFlags.Ephemeral });
  }

  let role;
  let member;
  try {
    role = await interaction.guild.roles.fetch(verificationRoleId);
    member = await interaction.guild.members.fetch(interaction.user.id);
  } catch (error) {
    console.error(`Gagal mengambil data verifikasi pada guild ${interaction.guild.id}:`, error);
    return interaction.reply({
      content: "Data verifikasi tidak dapat diambil. Silakan coba lagi.",
      flags: MessageFlags.Ephemeral,
    });
  }
  if (!role) {
    return interaction.reply({ content: "Role verifikasi tidak ditemukan. Hubungi administrator server.", flags: MessageFlags.Ephemeral });
  }

  const now = Date.now();
  let verificationRecords = getVerificationRecords(interaction.guildId);
  let record = verificationRecords[member.id];
  const hasRole = member.roles.cache.has(role.id);
  const remaining = cooldownRemaining(record?.verifiedAt, now);

  if (hasRole) {
    if (remaining > 0) {
      return interaction.reply({
        content: `Nama verifikasi masih terkunci. Kamu dapat mengubah nama lagi setelah ${formatCooldown(remaining)}.`,
        flags: MessageFlags.Ephemeral,
      });
    }
    if (!hasVerificationPermissions(interaction.guild, role, { needsRole: false, needsNickname: true })) {
      return interaction.reply({
        content: "Bot memerlukan izin Kelola Nama Panggilan untuk memperbarui identitas.",
        flags: MessageFlags.Ephemeral,
      });
    }
    return interaction.showModal(buildVerificationModal(role));
  }

  if (record?.leftAt) {
    const leftAt = new Date(record.leftAt).getTime();
    const awayFor = Number.isFinite(leftAt) ? now - leftAt : Number.POSITIVE_INFINITY;
    if (awayFor <= VERIFICATION_RETURN_WINDOW_MS) {
      if (!hasVerificationPermissions(interaction.guild, role, { needsRole: true, needsNickname: false })) {
        return interaction.reply({
          content: "Bot tidak dapat memberikan role. Periksa izin Kelola Role dan hierarki role bot.",
          flags: MessageFlags.Ephemeral,
        });
      }
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      return restoreRecentMemberRole(interaction, role, member, record);
    }
    const { [member.id]: expiredRecord, ...activeRecords } = verificationRecords;
    if (expiredRecord) {
      try {
        await store.updateGuild(interaction.guildId, { verificationMembers: activeRecords });
      } catch (error) {
        console.error(`Gagal menghapus catatan verifikasi kedaluwarsa anggota ${member.id}:`, error);
        return interaction.reply({
          content: "Data verifikasi lama belum dapat dibersihkan. Silakan coba lagi.",
          flags: MessageFlags.Ephemeral,
        });
      }
      verificationRecords = activeRecords;
      record = undefined;
    }
  }

  if (!hasVerificationPermissions(interaction.guild, role, { needsRole: true, needsNickname: true })) {
    return interaction.reply({
      content: "Bot memerlukan izin Kelola Role dan Kelola Nama Panggilan, serta posisi role bot harus lebih tinggi dari role verifikasi.",
      flags: MessageFlags.Ephemeral,
    });
  }
  return interaction.showModal(buildVerificationModal(role));
}

async function handleVerificationModal(interaction) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const buttonRoleId = interaction.customId.slice("verify-submit:".length);
  const verificationSettings = store.getGuild(interaction.guildId);
  const verificationChannelId = verificationSettings.verificationChannelId;
  const verificationRoleId = verificationSettings.verificationRoleId;
  if (
    !interaction.guild
    || !interaction.user
    || !verificationChannelId
    || !verificationRoleId
    || !isHttpsUrl(config.verifyBannerUrl)
    || interaction.channelId !== verificationChannelId
    || buttonRoleId !== verificationRoleId
  ) {
    return interaction.editReply("Formulir verifikasi ini sudah tidak berlaku. Gunakan tombol pada panel verifikasi terbaru.");
  }

  const serverNickname = interaction.fields.getTextInputValue("new-name").trim();
  if (!serverNickname) {
    return interaction.editReply("Nama baru wajib diisi.");
  }
  if ([...serverNickname].length > 32) {
    return interaction.editReply("Nama server maksimal 32 karakter. Persingkat nama baru, lalu coba lagi.");
  }

  const role = await interaction.guild.roles.fetch(verificationRoleId);
  if (!role) {
    return interaction.editReply("Role verifikasi tidak ditemukan. Hubungi administrator server.");
  }

  let member;
  try {
    member = await interaction.guild.members.fetch(interaction.user.id);
  } catch (error) {
    console.error(`Gagal mengambil anggota untuk verifikasi pada guild ${interaction.guild.id}:`, error);
    return interaction.editReply("Data akunmu tidak dapat diperiksa. Silakan coba lagi atau hubungi administrator.");
  }

  const recordsBefore = getVerificationRecords(interaction.guildId);
  const recordBefore = recordsBefore[member.id];
  const now = Date.now();
  const remaining = cooldownRemaining(recordBefore?.verifiedAt, now);
  if (remaining > 0) {
    return interaction.editReply(`Nama verifikasi masih terkunci. Kamu dapat mengubah nama lagi setelah ${formatCooldown(remaining)}.`);
  }

  const hasRole = member.roles.cache.has(role.id);
  const botMember = interaction.guild.members.me;
  const nicknameProblem = getNicknamePermissionProblem(interaction.guild, member);
  if (
    nicknameProblem
    || (!hasRole && !botMember.permissions.has(PermissionFlagsBits.ManageRoles))
    || (!hasRole && !role.editable)
  ) {
    return interaction.editReply(
      nicknameProblem
        ? `${nicknameProblem} Periksa role bot Vienna yang terpasang pada akun bot; ID role di .env tidak mengatur izin atau hierarki Discord.`
        : "Bot memerlukan izin Kelola Role dan posisi role bot harus lebih tinggi daripada role verifikasi.",
    );
  }

  const previousNickname = member.nickname;
  try {
    await member.setNickname(serverNickname, "Anggota menetapkan identitas Vienna");
  } catch (error) {
    console.error(`Gagal mengatur nama server untuk anggota ${member.id} (kode Discord ${error.code || "tidak tersedia"}):`, error);
    if (error.code === 50013 || error.code === "50013") {
      const permissionProblem = getNicknamePermissionProblem(interaction.guild, member);
      return interaction.editReply(
        permissionProblem
          ? `${permissionProblem} Role ID di .env tidak dapat memberikan izin Discord.`
          : "Discord menolak perubahan nama meskipun izin dan posisi role terlihat cukup. Pastikan perubahan role sudah diterapkan dan coba lagi; detail kode dicatat di terminal bot.",
      );
    }
    return interaction.editReply("Nama server gagal diatur. Periksa izin Kelola Nama Panggilan dan hierarki role bot.");
  }

  if (!hasRole) {
    try {
      await member.roles.add(role, "Anggota menyelesaikan verifikasi Vienna");
    } catch (error) {
      console.error(`Gagal memberikan role verifikasi pada guild ${interaction.guild.id}:`, error);
      try {
        await member.setNickname(previousNickname, "Pemulihan setelah verifikasi gagal");
      } catch (rollbackError) {
        console.error(`Gagal memulihkan nama anggota ${member.id} setelah verifikasi gagal:`, rollbackError);
      }
      return interaction.editReply("Role verifikasi gagal diberikan. Nama server telah dicoba dikembalikan; silakan hubungi administrator jika namanya tidak kembali.");
    }
  }

  const recordAfter = {
    name: serverNickname,
    verifiedAt: new Date(now).toISOString(),
    leftAt: null,
  };
  const recordsAfter = { ...recordsBefore, [member.id]: recordAfter };
  let saved = false;
  try {
    await store.updateGuild(interaction.guildId, { verificationMembers: recordsAfter });
    saved = true;
    await sendVerificationAnnouncement(interaction, role, member, serverNickname);
  } catch (error) {
    console.error(`Gagal menyimpan atau mengumumkan verifikasi anggota ${member.id}:`, error);
    let roleRolledBack = hasRole;
    let nicknameRolledBack = false;
    if (!hasRole) {
      try {
        await member.roles.remove(role, "Pemulihan setelah pengumuman verifikasi gagal");
        roleRolledBack = true;
      } catch (rollbackError) {
        console.error(`Gagal membatalkan role verifikasi anggota ${member.id}:`, rollbackError);
      }
    }
    try {
      await member.setNickname(previousNickname, "Pemulihan setelah pengumuman verifikasi gagal");
      nicknameRolledBack = true;
    } catch (rollbackError) {
      console.error(`Gagal memulihkan nama anggota ${member.id}:`, rollbackError);
    }
    if (saved) {
      try {
        await store.updateGuild(interaction.guildId, { verificationMembers: recordsBefore });
      } catch (rollbackError) {
        console.error(`Gagal memulihkan catatan verifikasi anggota ${member.id}:`, rollbackError);
      }
    }
    return interaction.editReply(
      roleRolledBack && nicknameRolledBack
        ? "Kartu verifikasi gagal dikirim. Perubahan role dan nama telah dipulihkan; silakan coba lagi."
        : "Kartu verifikasi gagal dikirim dan pemulihan tidak berhasil sepenuhnya. Hubungi administrator.",
    );
  }

  return interaction.editReply(
    hasRole
      ? "Nama identitas berhasil diperbarui. Cooldown 30 hari dimulai kembali."
      : "Verifikasi berhasil. Nama server dan role telah diperbarui.",
  );
}

async function snapshotInvites(guild) {
  const invites = await guild.invites.fetch();
  inviteSnapshots.set(guild.id, new Map(invites.map((invite) => [invite.code, invite.uses || 0])));
}

async function identifyInvite(member) {
  const previous = inviteSnapshots.get(member.guild.id);
  if (!previous) {
    await snapshotInvites(member.guild);
    return null;
  }

  const currentInvites = await member.guild.invites.fetch();
  let usedInvite = null;
  for (const invite of currentInvites.values()) {
    const previousUses = previous.get(invite.code) || 0;
    const currentUses = invite.uses || 0;
    if (!usedInvite && currentUses > previousUses) usedInvite = invite;
  }
  inviteSnapshots.set(
    member.guild.id,
    new Map(currentInvites.map((invite) => [invite.code, invite.uses || 0])),
  );
  return usedInvite?.inviter || null;
}

async function recordInvite(guildId, memberId, inviterId) {
  const settings = store.getGuild(guildId);
  const inviteTotals = { ...(settings.inviteTotals || {}) };
  inviteTotals[inviterId] = (inviteTotals[inviterId] || 0) + 1;
  await store.updateGuild(guildId, { inviteTotals });
  return inviteTotals[inviterId];
}

async function withInviteProcessingLock(guildId, operation) {
  const previous = inviteProcessingLocks.get(guildId) || Promise.resolve();
  let release;
  const current = new Promise((resolve) => { release = resolve; });
  inviteProcessingLocks.set(guildId, current);
  await previous;
  try {
    return await operation();
  } finally {
    release();
    if (inviteProcessingLocks.get(guildId) === current) inviteProcessingLocks.delete(guildId);
  }
}

async function handleMemberJoin(member) {
  const settings = store.getGuild(member.guild.id);
  const verificationMembers = settings.verificationMembers || {};
  const previousRecord = verificationMembers[member.id];
  if (previousRecord?.leftAt) {
    const leftAt = new Date(previousRecord.leftAt).getTime();
    if (!Number.isFinite(leftAt) || Date.now() - leftAt > VERIFICATION_RETURN_WINDOW_MS) {
      const { [member.id]: expiredRecord, ...activeRecords } = verificationMembers;
      if (expiredRecord) {
        await store.updateGuild(member.guild.id, { verificationMembers: activeRecords });
      }
    }
  }

  let inviter = null;
  let inviterTotal = 0;
  if (settings.inviterChannelId) {
    try {
      ({ inviter, inviterTotal } = await withInviteProcessingLock(member.guild.id, async () => {
        const identifiedInviter = await identifyInvite(member);
        const total = identifiedInviter?.id
          ? await recordInvite(member.guild.id, member.id, identifiedInviter.id)
          : 0;
        return { inviter: identifiedInviter, inviterTotal: total };
      }));
    } catch (error) {
      console.warn(`Tidak dapat memeriksa invite untuk guild ${member.guild.id}:`, error.message);
    }
  }

  if (settings.welcomeChannelId) {
    const channel = member.guild.channels.cache.get(settings.welcomeChannelId);
    if (isGuildText(channel)) {
      const titleResult = await resolveEmojiShortcodes(settings.welcomeTitle || "", member.guild);
      const descriptionResult = await resolveEmojiShortcodes(settings.welcomeDescription || "", member.guild);
      const unresolved = [...new Set([...titleResult.unresolved, ...descriptionResult.unresolved])];
      if (unresolved.length) {
        console.warn(`Shortcode emoji welcome guild ${member.guild.id} tidak dapat dipetakan: ${unresolved.join(", ")}.`);
      }
      const titleText = titleResult.unresolved.reduce(
        (text, shortcode) => text.replaceAll(shortcode, ""),
        titleResult.text,
      );
      const descriptionText = descriptionResult.unresolved.reduce(
        (text, shortcode) => text.replaceAll(shortcode, ""),
        descriptionResult.text,
      );
      const title = titleText ? `**${renderWelcome(titleText, member)}**` : "";
      const description = descriptionText
        ? renderWelcome(descriptionText, member)
        : "";
      const content = [title, description].filter(Boolean).join("\n");
      try {
        let banner;
        try {
          banner = await createWelcomeBanner(member);
        } catch (error) {
          console.error(`Gagal membuat banner welcome pada guild ${member.guild.id}:`, error);
        }
        const message = {
          allowedMentions: { users: [member.id], parse: [] },
          files: banner ? [{ attachment: banner, name: "welcome.png" }] : [],
        };
        if (content) message.content = content;
        await channel.send(message);
      } catch (error) {
        console.error(`Gagal mengirim welcome pada guild ${member.guild.id}:`, error);
      }
    }
  }

  if (settings.inviterChannelId) {
    const channel = member.guild.channels.cache.get(settings.inviterChannelId);
    if (isGuildText(channel)) {
      try {
        const template = settings.inviterMessageTemplate || DEFAULT_INVITER_TEMPLATE;
        const templateResult = await resolveEmojiShortcodes(template, member.guild);
        if (templateResult.unresolved.length) {
          console.warn(`Shortcode emoji inviter guild ${member.guild.id} tidak dapat dipetakan: ${templateResult.unresolved.join(", ")}.`);
        }
        await channel.send({
          content: renderInviter(
            templateResult.unresolved.reduce(
              (text, shortcode) => text.replaceAll(shortcode, ""),
              templateResult.text,
            ),
            member,
            inviter?.id,
            inviterTotal,
          ),
          allowedMentions: {
            users: [member.id, ...(inviter?.id ? [inviter.id] : [])],
            parse: [],
          },
        });
      } catch (error) {
        console.error(`Gagal mengirim informasi inviter pada guild ${member.guild.id}:`, error);
      }
    }
  }
}

async function handleMemberRemove(member) {
  const verificationMembers = getVerificationRecords(member.guild.id);
  const record = verificationMembers[member.id];
  if (!record || record.leftAt) return;
  await store.updateGuild(member.guild.id, {
    verificationMembers: {
      ...verificationMembers,
      [member.id]: { ...record, leftAt: new Date().toISOString() },
    },
  });
}

client.once(Events.ClientReady, async (readyClient) => {
  console.log(`Discord online sebagai ${readyClient.user.tag}.`);
  for (const guild of readyClient.guilds.cache.values()) {
    const settings = store.getGuild(guild.id);
    await syncTicketPanel(guild, settings);
    await syncVerificationPanel(guild, settings);
    try {
      await recoverPaymentTransactions(guild);
    } catch (error) {
      console.error(`Pemulihan transaksi pembayaran guild ${guild.id} gagal:`, error);
    }
    if (settings.inviterChannelId) {
      try {
        await snapshotInvites(guild);
      } catch (error) {
        console.warn(`Invite attribution tidak tersedia untuk guild ${guild.id}:`, error.message);
      }
    }
  }
});

client.on(Events.InteractionCreate, async (interaction) => {
  try {
    if (interaction.isChatInputCommand()) await handleSlashCommand(interaction);
    else if (interaction.isModalSubmit()) await handleModal(interaction);
    else if (interaction.isStringSelectMenu?.() || interaction.isButton()) {
      let handled = interaction.isStringSelectMenu?.()
        ? await handleMessageEditorSelect(interaction)
        : false;
      if (interaction.isButton() && interaction.customId.startsWith("payment:")) {
        handled = await handlePaymentComponents(interaction);
      }
      if (!handled && interaction.isButton()) handled = await handleTicketInteraction(interaction);
      if (!handled) handled = await handlePricelistComponents(interaction);
      if (!handled) handled = await handleAnnouncementComponents(interaction);
      if (!handled && interaction.isButton()) await handleButton(interaction);
    }
  } catch (error) {
    if (error.code === 10062) {
      console.warn("Interaksi Discord kedaluwarsa sebelum bot sempat merespons (Unknown interaction).");
      return;
    }
    console.error("Interaksi Discord gagal:", error);
    const response = { content: "Terjadi kesalahan saat menjalankan fitur. Periksa log bot.", flags: MessageFlags.Ephemeral };
    try {
      if (interaction.deferred || interaction.replied) {
        await interaction.followUp(response);
      } else {
        await interaction.reply(response);
      }
    } catch (responseError) {
      if (responseError.code === 10062 || responseError.code === 40060) {
        console.warn("Respons interaksi tidak dapat dikirim karena interaksi sudah kedaluwarsa atau sudah dijawab.");
      } else {
        console.error("Gagal mengirim respons error untuk interaksi Discord:", responseError);
      }
    }
  }
});

client.on(Events.GuildMemberAdd, async (member) => {
  try {
    await handleMemberJoin(member);
  } catch (error) {
    console.error(`Gagal memproses member baru pada guild ${member.guild.id}:`, error);
  }
});

client.on(Events.GuildMemberRemove, async (member) => {
  try {
    await handleMemberRemove(member);
  } catch (error) {
    console.error(`Gagal menyimpan waktu keluar anggota ${member.id} dari guild ${member.guild.id}:`, error);
  }
});

client.on(Events.MessageCreate, async (message) => {
  if (message.author?.bot || message.webhookId || !message.guild) return;
  if (message.content.trim().toLowerCase().startsWith("!hapus")) {
    try {
      await handlePurgeMessage(message);
    } catch (error) {
      console.error(`Perintah !hapus gagal diproses di channel ${message.channelId}:`, error);
      if (typeof message.reply === "function") {
        await message.reply("Perintah hapus chat gagal diproses. Periksa izin bot dan coba lagi.");
      }
    }
    return;
  }
  try {
    await handlePaymentProofMessage(message);
  } catch (error) {
    console.error(`Bukti pembayaran gagal diproses pada guild ${message.guild?.id || "unknown"}:`, error);
  }
  try {
    await handleAutoModerationMessage(message);
  } catch (error) {
    console.error(`AutoMod gagal memproses pesan pada guild ${message.guild?.id || "unknown"}:`, error);
  }
});

client.on(Events.InviteCreate, (invite) => {
  const snapshot = inviteSnapshots.get(invite.guild.id);
  if (snapshot) snapshot.set(invite.code, invite.uses || 0);
});

client.on(Events.InviteDelete, (invite) => {
  inviteSnapshots.get(invite.guild.id)?.delete(invite.code);
});

client.on(Events.Error, (error) => {
  console.error("Discord client mengalami error:", error);
});

async function startBot() {
  await store.load();
  if (config.applicationId && config.guildId) {
    await deployCommands();
  } else {
    console.warn("Slash command tidak disinkronkan: DISCORD_APPLICATION_ID atau DISCORD_GUILD_ID belum diatur.");
  }
  await resolveConfiguredImageUrls();
  await client.login(config.token);
  return client;
}

if (require.main === module) {
  const shutdown = () => {
    console.log("Menutup bot...");
    client.destroy();
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
  startBot().catch((error) => {
    console.error("Startup bot gagal:", error.message);
    process.exitCode = 1;
  });
}

module.exports = {
  handleButton,
  handleModal,
  handleMessageEditorSelect,
  handleAnnouncementComponents,
  handlePricelistComponents,
  handleTicketInteraction,
  handlePaymentComponents,
  handlePaymentDenialModal,
  handlePaymentProofMessage,
  handlePurgeMessage,
  purgeChannelMessages,
  recoverPaymentTransactions,
  handleSlashCommand,
  handleMemberJoin,
  handleMemberRemove,
  handleAutoModerationMessage,
  resolveAnnouncementImage,
  resolveConfiguredImageUrls,
  fetchImageAsset,
  fetchConfiguredImageAsset,
  isOfficialDiscordImageUrl,
  client,
  store,
  buildVerificationCard,
  buildPurchaseLogCard,
  resolveEmojiShortcodes,
  syncTicketPanel,
  syncVerificationPanel,
  createWelcomeBanner,
  renderInviter,
  renderWelcome,
  startBot,
};
