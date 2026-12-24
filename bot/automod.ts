import type { AutoModConfig, AutoModRuleKey, PunishmentType } from '../src/types.ts';

export interface AutoModAttachmentLike {
  name?: string | null;
  url?: string | null;
  proxyURL?: string | null;
  contentType?: string | null;
  description?: string | null;
  spoiler?: boolean;
}

export interface AutoModEmbedLike {
  title?: string | null;
  description?: string | null;
  url?: string | null;
  footer?: { text?: string | null } | null;
  image?: { url?: string | null } | null;
  thumbnail?: { url?: string | null } | null;
}

export interface AutoModInspectionInput {
  guildId: string;
  authorId: string;
  content: string;
  mentionCount: number;
  isNsfwChannel?: boolean;
  attachments?: AutoModAttachmentLike[];
  embeds?: AutoModEmbedLike[];
  autoMod: AutoModConfig;
  now?: number;
}

export interface AutoModDetectionResult {
  rule: AutoModRuleKey;
  reason: string;
  detail: string;
  matchedSample?: string;
}

export interface EscalatedAction {
  punishment: PunishmentType;
  timeoutMs: number;
  deleteMessageSeconds: number;
  strikeCount: number;
  escalated: boolean;
}

// Homoglyph folding for common Latin/Cyrillic lookalikes used in Discord/Steam phishing
const HOMOGLYPH_MAP: Record<string, string> = {
  '\u0430': 'a', // Cyrillic а
  '\u0435': 'e', // Cyrillic е
  '\u043e': 'o', // Cyrillic о
  '\u0440': 'p', // Cyrillic р
  '\u0441': 'c', // Cyrillic с
  '\u0443': 'y', // Cyrillic у
  '\u0445': 'x', // Cyrillic х
  '\u0456': 'i', // Cyrillic і
  '\u0455': 's', // Cyrillic ѕ
  '\u04cf': 'l',
  '\u03bf': 'o', // Greek ο
  '\u03b1': 'a', // Greek α
  '\u03b5': 'e', // Greek ε
  '\u03c1': 'p', // Greek ρ
  '\u03ba': 'k',
  '\u03bd': 'v',
  '\u0131': 'i', // Turkish dotless ı
};

const OFFICIAL_BRAND_DOMAINS = new Set<string>([
  'discord.com',
  'discordapp.com',
  'discordapp.net',
  'discord.gg',
  'discord.gift',
  'discord.media',
  'discord.new',
  'discord.status',
  'discordstatus.com',
  'cdn.discordapp.com',
  'media.discordapp.net',
  'steampowered.com',
  'steamcommunity.com',
  'steamstatic.com',
  'store.steampowered.com',
  'roblox.com',
  'web.roblox.com',
  'epicgames.com',
  'store.epicgames.com',
  'paypal.com',
  'google.com',
  'youtube.com',
  'youtu.be',
  'spotify.com',
  'open.spotify.com',
  'soundcloud.com',
]);

const BRAND_TARGETS = [
  'discord',
  'discordapp',
  'steamcommunity',
  'steampowered',
  'roblox',
  'epicgames',
  'paypal',
];

const KNOWN_PHISHING_DOMAINS = new Set<string>([
  'grabify.link',
  'iplogger.org',
  'iplogger.com',
  'iplogger.ru',
  '2no.co',
  'yip.su',
  'blasze.com',
  'ps3cfw.com',
  'bmwforum.co',
  'lovebird.guru',
  'trulove.guru',
  'dateing.club',
  'shrekis.life',
  'headshot.monster',
  'gaming-at-my.best',
  'progaming.monster',
  'yourmy.monster',
  'screenshare.host',
  'imageshare.best',
  'screenshot.best',
  'gamingfun.me',
  'catsnthing.com',
  'catsnthings.fun',
  'curiouscat.club',
  'joinmy.site',
  'fortnitechat.site',
  'fortnight.space',
  'freegiftcards.co',
  'stopify.co',
  'leancoding.co',
  'discorcl.com',
  'dlscord.com',
  'dlscord.org',
  'dlscord-app.com',
  'dlscord-nitro.com',
  'discord-nitro.com',
  'discord-nitro.org',
  'discord-nitro.ru',
  'discord-nitro.xyz',
  'discord-gift.com',
  'discord-gift.org',
  'discord-gift.ru',
  'discord-gifts.com',
  'discord-app.net',
  'discord-app.com',
  'discord-airdrop.com',
  'discord-drop.com',
  'discord-free.com',
  'free-nitro.com',
  'free-nitro.org',
  'nitro-discord.com',
  'nitro-gift.com',
  'gift-discord.com',
  'steamcommunlty.com',
  'steamcommunitiy.com',
  'steamcommunity.ru',
  'steam-gift.com',
  'steamnitro.com',
  'dicsord.com',
  'discrod.com',
  'discrod.gift',
  'discordc.gift',
  'discordl.com',
  'discort.com',
  'discoord.com',
]);

const URL_SHORTENERS = new Set<string>([
  'bit.ly',
  'tinyurl.com',
  'is.gd',
  'v.gd',
  'cutt.ly',
  'rb.gy',
  'shorturl.at',
  's.id',
  't.ly',
  'tiny.cc',
  'rebrand.ly',
  'soo.gd',
]);

const PHISHING_DOMAIN_REGEX =
  /(free[-_.]?nitro|nitro[-_.]?(free|gift|drop|claim|airdrop)|discord[-_.]?(gift|nitro|airdrop|drop|claim|promo|verify|login|bonus|free|app|bot[-_.]?verify)|steam[-_.]?(gift|nitro|trade|free|community[-_.]?(ru|xyz|top|click|shop|vip))|robux[-_.]?(free|gratis|gen|claim|hack)|wallet[-_.]?(verify|connect|drainer|sync|restore)|airdrop[-_.]?(claim|free|crypto|eth|sol))/i;

const PHISHING_LURE_REGEX =
  /(free\s+nitro|nitro\s+gratis|discord\s+nitro\s+free|claim\s+(your\s+)?(free\s+)?(nitro|gift|reward|airdrop|robux)|robux\s+gratis|steam\s+gift\s+card\s+free|scan\s+(this\s+)?qr\s+(to|untuk)\s+(verify|verifikasi|login|claim)|seed\s+phrase|recovery\s+phrase|private\s+key|verify\s+your\s+(wallet|account)\s+here|click\s+here\s+to\s+(claim|get)\s+(free|nitro|robux))/i;

const DANGEROUS_ATTACHMENT_EXT_REGEX = /\.(exe|scr|bat|cmd|msi|vbs|vbe|ps1|hta|jar|lnk|pif|com|reg|apk)$/i;

const PORN_TLDS = new Set<string>(['xxx', 'porn', 'sex', 'adult', 'cams', 'tube', 'nsfw']);

const KNOWN_PORN_DOMAINS = new Set<string>([
  'pornhub.com',
  'xvideos.com',
  'xvideos2.com',
  'xvideos3.com',
  'xnxx.com',
  'xnxx2.com',
  'xhamster.com',
  'xhamster.desi',
  'redtube.com',
  'youporn.com',
  'tube8.com',
  'spankbang.com',
  'beeg.com',
  'eporner.com',
  'txxx.com',
  'hqporner.com',
  'daftsex.com',
  'motherless.com',
  'erome.com',
  'bunkr.sk',
  'bunkr.si',
  'coomer.su',
  'coomer.party',
  'rule34.xxx',
  'rule34.paheal.net',
  'nhentai.net',
  'nhentai.to',
  'hanime.tv',
  'hentaihaven.xxx',
  'hentaihaven.red',
  'hitomi.la',
  'e-hentai.org',
  'exhentai.org',
  'danbooru.donmai.us',
  'gelbooru.com',
  'sankakucomplex.com',
  'onlyfans.com',
  'fansly.com',
  'chaturbate.com',
  'stripchat.com',
  'bongacams.com',
  'cam4.com',
  'myfreecams.com',
  'livejasmin.com',
  'fapello.com',
  'simpcity.su',
  'kemono.su',
  'nekopoi.care',
  'nekopoi.lol',
  'doujindesu.tv',
  'doujindesu.xxx',
  'bokepindo.com',
  'bokephub.com',
  'bokeptoket.com',
  'bokepviral.com',
  'rajasex.com',
  'drbokep.com',
  'situsbokep.com',
  'javhd.com',
  'jable.tv',
  'missav.com',
  'missav.ai',
  'supjav.com',
  'javmost.com',
  'avgle.com',
  'thisav.com',
  'tnaflix.com',
  'porntrex.com',
  'sxyprn.com',
  '4tube.com',
  'fuq.com',
  'drtuber.com',
  'gotporn.com',
  'sunporno.com',
  'pornone.com',
  'youjizz.com',
  'nuvid.com',
  'empflix.com',
]);

const PORN_DOMAIN_KEYWORD_REGEX =
  /(pornhub|xvideos|xnxx|xhamster|redtube|youporn|spankbang|bokep|hentai|nhentai|nekopoi|rule34|chaturbate|stripchat|onlyfans|doujindesu|fapello|erome|bunkr|missav|jable\.tv|javhd|supjav)/i;

const PORN_URL_PATH_REGEX =
  /(\/|\?|-|_|\b)(porn|porno|bokep|hentai|nsfw|xxx|rule34|nhentai|nekopoi|blowjob|handjob|creampie|gangbang|onlyfans[-_]?leak|nude[-_]?leak|video[-_]?bokep|link[-_]?bokep|asupan[-_]?18|colmek|ngentot|memek|kontol|bugil|telanjang)(\/|\?|-|_|\b|$)/i;

const PORN_FILENAME_REGEX =
  /(^|[_\-\s./])(porn|porno|bokep|hentai|nsfw|xxx|nude|nudes|naked|bugil|telanjang|colmek|ngentot|memek|kontol|boobs|pussy|dick|cock|penis|vagina|blowjob|handjob|sex[-_]?tape|onlyfans|leaked[-_]?nude|rule34)([_\-\s./]|$)/i;

const PORN_MESSAGE_PROMO_REGEX =
  /(link\s+bokep|video\s+bokep|bokep\s+(viral|indo|terbaru|abg|sma|smp|hijab)|nonton\s+bokep|free\s+onlyfans|onlyfans\s+leak|leaked\s+nudes?|asupan\s+(18\+|dewasa|viral\s+18)|open\s+vcs|vcs\s+ready|open\s+bo\s+|xxx\s+videos?|pornhub\s+free|hentai\s+video|link\s+pemersatu\s+bangsa)/i;

const IMAGE_MEDIA_EXT_REGEX = /\.(png|jpe?g|gif|webp|bmp|avif|mp4|webm|mov|mkv)$/i;

const MAX_CACHE_ENTRIES = 5000;
const imageSpamWindow = new Map<string, number[]>();
const strikeWindow = new Map<string, number[]>();

function pruneMapIfLarge<T>(map: Map<string, T>): void {
  if (map.size <= MAX_CACHE_ENTRIES) return;
  const excess = map.size - MAX_CACHE_ENTRIES + 500;
  let removed = 0;
  for (const key of map.keys()) {
    map.delete(key);
    removed += 1;
    if (removed >= excess) break;
  }
}

export function clearAutoModTransientState(): void {
  imageSpamWindow.clear();
  strikeWindow.clear();
}

export function normalizeTextForScan(input: string): string {
  const withoutInvisible = input.replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, '');
  let folded = '';
  for (const ch of withoutInvisible.normalize('NFKC')) {
    folded += HOMOGLYPH_MAP[ch] ?? ch;
  }
  return folded
    .replace(/\[\.\]/g, '.')
    .replace(/\(\.\)/g, '.')
    .replace(/\s*\[\s*dot\s*\]\s*/gi, '.')
    .replace(/\s*\(\s*dot\s*\)\s*/gi, '.');
}

export function normalizeDomainEntry(raw: string): string | null {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .split(/[/?#]/)[0]
    ?.replace(/:\d+$/, '')
    .replace(/\.+$/, '');
  if (!cleaned || cleaned.length > 253) return null;
  if (!/^[a-z0-9.-]+\.[a-z]{2,24}$/.test(cleaned)) return null;
  if (cleaned.includes('..') || cleaned.startsWith('.') || cleaned.startsWith('-')) return null;
  return cleaned;
}

export function normalizeDomainList(raw: unknown): string[] {
  const items = Array.isArray(raw)
    ? raw.filter((v): v is string => typeof v === 'string')
    : typeof raw === 'string'
      ? raw.split(/[\n,;]+/)
      : [];
  const out = new Set<string>();
  for (const item of items) {
    const norm = normalizeDomainEntry(item);
    if (norm) out.add(norm);
    if (out.size >= 100) break;
  }
  return [...out];
}

function domainMatches(hostname: string, target: string): boolean {
  return hostname === target || hostname.endsWith(`.${target}`);
}

export function extractUrlsAndDomains(rawText: string): Array<{ raw: string; hostname: string; pathAndQuery: string }> {
  const normalized = normalizeTextForScan(rawText);
  const results: Array<{ raw: string; hostname: string; pathAndQuery: string }> = [];
  const seen = new Set<string>();

  const fullUrlRegex = /(https?:\/\/[^\s<>()[\]"']+)/gi;
  for (const match of normalized.matchAll(fullUrlRegex)) {
    const raw = match[1].replace(/[),.;!?]+$/, '');
    try {
      const parsed = new URL(raw);
      const hostname = parsed.hostname.toLowerCase().replace(/^www\./, '');
      const key = `${hostname}${parsed.pathname}${parsed.search}`.toLowerCase();
      if (hostname && !seen.has(key)) {
        seen.add(key);
        results.push({ raw, hostname, pathAndQuery: `${parsed.pathname}${parsed.search}` });
      }
    } catch {
      // Ignore malformed URLs
    }
  }

  const wwwOrBareRegex =
    /(?:^|[\s(<\[])((?:www\.)?(?:[a-z0-9-]+\.)+(?:com|net|org|gg|gift|ru|xyz|top|click|site|club|link|co|me|io|info|shop|vip|online|space|life|fun|best|host|monster|guru|tv|su|ai|to|la|care|lol|sk|si|party|desi|xxx|porn|sex|adult|cams|tube|nsfw|cc|ly|gd|id|at|us|uk|de|fr|jp|kr|cn|br|in|tk|ml|ga|cf|gq|pw|ws)(?:\/[^\s<>()[\]"']*)?)/gi;
  for (const match of normalized.matchAll(wwwOrBareRegex)) {
    const candidate = (match[1] ?? '').replace(/[),.;!?]+$/, '');
    if (!candidate) continue;
    try {
      const parsed = new URL(`https://${candidate}`);
      const hostname = parsed.hostname.toLowerCase().replace(/^www\./, '');
      const key = `${hostname}${parsed.pathname}${parsed.search}`.toLowerCase();
      if (hostname && !seen.has(key)) {
        seen.add(key);
        results.push({ raw: candidate, hostname, pathAndQuery: `${parsed.pathname}${parsed.search}` });
      }
    } catch {
      // Ignore invalid candidates
    }
  }

  return results;
}

function getBaseLabel(hostname: string): string {
  const parts = hostname.split('.');
  if (parts.length <= 2) return parts[0] ?? hostname;
  return parts[parts.length - 2] ?? hostname;
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > 2) return 99;
  const dp: number[] = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = tmp;
    }
  }
  return dp[b.length];
}

function isOfficialDomain(hostname: string): boolean {
  for (const safe of OFFICIAL_BRAND_DOMAINS) {
    if (domainMatches(hostname, safe)) return true;
  }
  return false;
}

function isSpoofedBrandDomain(hostname: string): boolean {
  if (isOfficialDomain(hostname)) return false;
  const base = getBaseLabel(hostname);
  const deobfuscated = base
    .replace(/rn/g, 'm')
    .replace(/vv/g, 'w')
    .replace(/0/g, 'o')
    .replace(/1/g, 'i')
    .replace(/3/g, 'e')
    .replace(/4/g, 'a')
    .replace(/5/g, 's')
    .replace(/cl/g, 'd');

  for (const brand of BRAND_TARGETS) {
    if (base === brand) continue;
    const d1 = levenshtein(base, brand);
    const d2 = levenshtein(deobfuscated, brand);
    if (brand.length >= 6 && (d1 > 0 && d1 <= 2 || d2 <= 1)) {
      return true;
    }
    if (base.replace(/l/g, 'i') === brand.replace(/l/g, 'i')) {
      return true;
    }
    if (deobfuscated === brand) {
      return true;
    }
  }
  return false;
}

export function defangUrlsForLog(text: string): string {
  return text
    .replace(/https?:\/\//gi, 'hxxp://')
    .replace(/\./g, '[.]')
    .slice(0, 120);
}

function isAllowedByConfig(hostname: string, allowlist: string[]): boolean {
  for (const entry of allowlist) {
    if (domainMatches(hostname, entry)) return true;
  }
  return false;
}

function isBlockedByConfig(hostname: string, blocklist: string[]): boolean {
  for (const entry of blocklist) {
    if (domainMatches(hostname, entry)) return true;
  }
  return false;
}

function collectInspectableText(input: AutoModInspectionInput): string {
  const parts: string[] = [input.content ?? ''];
  for (const embed of input.embeds ?? []) {
    if (embed.title) parts.push(embed.title);
    if (embed.description) parts.push(embed.description);
    if (embed.url) parts.push(embed.url);
    if (embed.footer?.text) parts.push(embed.footer.text);
    if (embed.image?.url) parts.push(embed.image.url);
    if (embed.thumbnail?.url) parts.push(embed.thumbnail.url);
  }
  return parts.join('\n');
}

function isMediaAttachment(att: AutoModAttachmentLike): boolean {
  const ct = (att.contentType ?? '').toLowerCase();
  if (ct.startsWith('image/') || ct.startsWith('video/')) return true;
  const name = (att.name ?? '').toLowerCase();
  return IMAGE_MEDIA_EXT_REGEX.test(name);
}

export function evaluateAutoModMessage(input: AutoModInspectionInput): AutoModDetectionResult | null {
  const { autoMod } = input;
  const allowlist = normalizeDomainList(autoMod.allowedDomains);
  const blocklist = normalizeDomainList(autoMod.blockedDomains);
  const combinedText = collectInspectableText(input);
  const normalizedText = normalizeTextForScan(combinedText);
  const extracted = extractUrlsAndDomains(combinedText);
  const activeUrls = extracted.filter((u) => !isAllowedByConfig(u.hostname, allowlist));
  const attachments = input.attachments ?? [];

  // 1. Custom blocked domains (checked as phishing/blocked link)
  for (const u of activeUrls) {
    if (isBlockedByConfig(u.hostname, blocklist)) {
      return {
        rule: autoMod.antiPhishing !== false ? 'antiPhishing' : 'antiLink',
        reason: 'Domain berada dalam daftar blokir server',
        detail: defangUrlsForLog(u.hostname),
        matchedSample: defangUrlsForLog(u.hostname),
      };
    }
  }

  // 2. Anti-Phishing & Scam links / executables
  if (autoMod.antiPhishing) {
    for (const u of activeUrls) {
      if (isOfficialDomain(u.hostname)) continue;
      if (KNOWN_PHISHING_DOMAINS.has(u.hostname) || [...KNOWN_PHISHING_DOMAINS].some((d) => domainMatches(u.hostname, d))) {
        return {
          rule: 'antiPhishing',
          reason: 'Mengirim link phishing / scam / IP logger',
          detail: defangUrlsForLog(u.hostname),
          matchedSample: defangUrlsForLog(u.hostname),
        };
      }
      if (isSpoofedBrandDomain(u.hostname)) {
        return {
          rule: 'antiPhishing',
          reason: 'Mengirim domain palsu (typosquat / phishing)',
          detail: defangUrlsForLog(u.hostname),
          matchedSample: defangUrlsForLog(u.hostname),
        };
      }
      if (PHISHING_DOMAIN_REGEX.test(u.hostname) || PHISHING_DOMAIN_REGEX.test(`${u.hostname}${u.pathAndQuery}`)) {
        return {
          rule: 'antiPhishing',
          reason: 'Mengirim link phishing / free-nitro / scam',
          detail: defangUrlsForLog(u.hostname),
          matchedSample: defangUrlsForLog(u.hostname),
        };
      }
      if (URL_SHORTENERS.has(u.hostname) && PHISHING_LURE_REGEX.test(normalizedText)) {
        return {
          rule: 'antiPhishing',
          reason: 'Mengirim shortlink mencurigakan dengan teks phishing',
          detail: defangUrlsForLog(u.hostname),
          matchedSample: defangUrlsForLog(u.hostname),
        };
      }
    }

    if (PHISHING_LURE_REGEX.test(normalizedText) && activeUrls.length > 0) {
      return {
        rule: 'antiPhishing',
        reason: 'Pesan phishing dengan tautan mencurigakan',
        detail: defangUrlsForLog(activeUrls[0].hostname),
        matchedSample: defangUrlsForLog(activeUrls[0].hostname),
      };
    }

    for (const att of attachments) {
      const name = (att.name ?? '').trim();
      if (name && DANGEROUS_ATTACHMENT_EXT_REGEX.test(name)) {
        return {
          rule: 'antiPhishing',
          reason: `Mengirim file berisiko / malware (${name.slice(0, 48)})`,
          detail: name.slice(0, 64),
          matchedSample: name.slice(0, 64),
        };
      }
    }
  }

  // 3. Anti-Porn / NSFW links & media (skip inside age-gated NSFW channels)
  if (autoMod.antiPorn && !input.isNsfwChannel) {
    for (const u of activeUrls) {
      const tld = u.hostname.split('.').pop() ?? '';
      if (PORN_TLDS.has(tld)) {
        return {
          rule: 'antiPorn',
          reason: 'Mengirim link konten dewasa / pornografi',
          detail: defangUrlsForLog(u.hostname),
          matchedSample: defangUrlsForLog(u.hostname),
        };
      }
      if ([...KNOWN_PORN_DOMAINS].some((d) => domainMatches(u.hostname, d))) {
        return {
          rule: 'antiPorn',
          reason: 'Mengirim link situs pornografi / NSFW',
          detail: defangUrlsForLog(u.hostname),
          matchedSample: defangUrlsForLog(u.hostname),
        };
      }
      if (PORN_DOMAIN_KEYWORD_REGEX.test(u.hostname)) {
        return {
          rule: 'antiPorn',
          reason: 'Mengirim domain pornografi / NSFW',
          detail: defangUrlsForLog(u.hostname),
          matchedSample: defangUrlsForLog(u.hostname),
        };
      }
      if (PORN_URL_PATH_REGEX.test(`${u.hostname}${u.pathAndQuery}`) && !isOfficialDomain(u.hostname)) {
        return {
          rule: 'antiPorn',
          reason: 'Mengirim tautan berkonten pornografi / NSFW',
          detail: defangUrlsForLog(u.hostname),
          matchedSample: defangUrlsForLog(u.hostname),
        };
      }
    }

    for (const att of attachments) {
      const fileName = normalizeTextForScan(att.name ?? '');
      const desc = normalizeTextForScan(att.description ?? '');
      const isSpoiler = Boolean(att.spoiler) || fileName.toUpperCase().startsWith('SPOILER_');
      if (PORN_FILENAME_REGEX.test(fileName) || PORN_FILENAME_REGEX.test(desc)) {
        return {
          rule: 'antiPorn',
          reason: 'Mengirim gambar/video bermuatan pornografi atau NSFW',
          detail: isSpoiler ? 'media spoiler NSFW' : 'nama/deskripsi media NSFW',
          matchedSample: fileName.slice(0, 64),
        };
      }
    }

    if (PORN_MESSAGE_PROMO_REGEX.test(normalizedText) && (activeUrls.length > 0 || attachments.length > 0)) {
      return {
        rule: 'antiPorn',
        reason: 'Promosi atau penyebaran link/media pornografi',
        detail: activeUrls[0] ? defangUrlsForLog(activeUrls[0].hostname) : 'lampiran media',
      };
    }
  }

  // 4. Discord Invite Filter
  if (autoMod.inviteFilter && /(discord\.gg|discord\.com\/invite|discordapp\.com\/invite)\/[a-zA-Z0-9-]+/i.test(normalizedText)) {
    return {
      rule: 'inviteFilter',
      reason: 'Mengirim link invite Discord',
      detail: 'discord invite link',
    };
  }

  // 5. Anti-Image Spam (burst attachments in one message or rapid multi-message media flood)
  if (autoMod.antiImageSpam) {
    const mediaAttachments = attachments.filter(isMediaAttachment);
    if (mediaAttachments.length >= 4) {
      return {
        rule: 'antiImageSpam',
        reason: `Spam gambar/media (${mediaAttachments.length} file sekaligus)`,
        detail: `${mediaAttachments.length} media`,
      };
    }
    if (mediaAttachments.length > 0) {
      const now = input.now ?? Date.now();
      const key = `${input.guildId}:${input.authorId}`;
      const timestamps = (imageSpamWindow.get(key) ?? []).filter((t) => now - t < 10_000);
      timestamps.push(now);
      imageSpamWindow.set(key, timestamps);
      pruneMapIfLarge(imageSpamWindow);
      if (timestamps.length > 3) {
        return {
          rule: 'antiImageSpam',
          reason: 'Spam gambar/media berulang (>3 kiriman dalam 10 detik)',
          detail: `${timestamps.length} media/10s`,
        };
      }
    }
  }

  // 6. Generic Anti-Link (respects allowedDomains allowlist)
  if (autoMod.antiLink && /(https?:\/\/|www\.)\S+/i.test(normalizedText)) {
    const nonAllowed = activeUrls.find((u) => !isAllowedByConfig(u.hostname, allowlist));
    if (nonAllowed || extracted.length === 0) {
      return {
        rule: 'antiLink',
        reason: 'Mengirim link eksternal',
        detail: nonAllowed ? defangUrlsForLog(nonAllowed.hostname) : 'external url',
      };
    }
  }

  // 7. Mention Spam
  if (autoMod.mentionSpam && input.mentionCount >= 5) {
    return {
      rule: 'mentionSpam',
      reason: 'Mention spam (5+ mention)',
      detail: `${input.mentionCount} mentions`,
    };
  }

  return null;
}

export function resolveEscalatedPunishment(params: {
  guildId: string;
  userId: string;
  basePunishment: PunishmentType;
  autoEscalate: boolean;
  existingWarningCount?: number;
  now?: number;
}): EscalatedAction {
  const { guildId, userId, basePunishment, autoEscalate, existingWarningCount = 0 } = params;
  const now = params.now ?? Date.now();
  const key = `${guildId}:${userId}`;
  const dayMs = 24 * 60 * 60 * 1000;
  const recent = (strikeWindow.get(key) ?? []).filter((t) => now - t < dayMs);
  recent.push(now);
  strikeWindow.set(key, recent);
  pruneMapIfLarge(strikeWindow);

  const strikeCount = Math.max(recent.length, autoEscalate ? existingWarningCount + 1 : 1);

  if (basePunishment === 'ban') {
    return {
      punishment: 'ban',
      timeoutMs: 0,
      deleteMessageSeconds: 86_400,
      strikeCount,
      escalated: false,
    };
  }

  if (!autoEscalate) {
    return {
      punishment: basePunishment,
      timeoutMs: basePunishment === 'timeout' ? 10 * 60 * 1000 : 0,
      deleteMessageSeconds: 0,
      strikeCount,
      escalated: false,
    };
  }

  if (basePunishment === 'kick') {
    const escalated = strikeCount >= 2;
    return {
      punishment: escalated ? 'ban' : 'kick',
      timeoutMs: 0,
      deleteMessageSeconds: escalated ? 86_400 : 0,
      strikeCount,
      escalated,
    };
  }

  if (basePunishment === 'timeout') {
    if (strikeCount >= 4) {
      return { punishment: 'ban', timeoutMs: 0, deleteMessageSeconds: 86_400, strikeCount, escalated: true };
    }
    if (strikeCount === 3) {
      return { punishment: 'kick', timeoutMs: 0, deleteMessageSeconds: 0, strikeCount, escalated: true };
    }
    if (strikeCount === 2) {
      return { punishment: 'timeout', timeoutMs: 60 * 60 * 1000, deleteMessageSeconds: 0, strikeCount, escalated: true };
    }
    return { punishment: 'timeout', timeoutMs: 10 * 60 * 1000, deleteMessageSeconds: 0, strikeCount, escalated: false };
  }

  // Base punishment: 'warn'
  if (strikeCount >= 4) {
    return { punishment: 'ban', timeoutMs: 0, deleteMessageSeconds: 86_400, strikeCount, escalated: true };
  }
  if (strikeCount === 3) {
    return { punishment: 'kick', timeoutMs: 0, deleteMessageSeconds: 0, strikeCount, escalated: true };
  }
  if (strikeCount === 2) {
    return { punishment: 'timeout', timeoutMs: 10 * 60 * 1000, deleteMessageSeconds: 0, strikeCount, escalated: true };
  }
  return { punishment: 'warn', timeoutMs: 0, deleteMessageSeconds: 0, strikeCount, escalated: false };
}
