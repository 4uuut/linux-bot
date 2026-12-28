import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createCanvas, GlobalFonts, loadImage } from '@napi-rs/canvas';
import { AttachmentBuilder, PermissionFlagsBits } from 'discord.js';
import type { Client, Guild, GuildMember } from 'discord.js';
import { getImageCacheDir, getUploadedAssetsDir } from './store.ts';
import type { GuildViennaData } from '../src/types.ts';

const PRIVATE_HOST_PATTERNS = [
  /^localhost$/i,
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^169\.254\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^0\.0\.0\.0$/,
  /^::1$/,
  /^fc00:/i,
  /^fe80:/i,
  /\.local$/i,
  /\.internal$/i,
];

export function isSafeHttpsUrl(raw: string): URL | null {
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    if (!host || PRIVATE_HOST_PATTERNS.some((rx) => rx.test(host))) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function isLocalUploadedAssetPath(raw: string): string | null {
  const trimmed = raw.trim();
  const match = trimmed.match(/^\/api\/bot\/assets\/([a-zA-Z0-9._-]{3,120})$/);
  return match ? match[1] : null;
}

export function extractGoogleDriveFileId(rawUrl: string): string | null {
  const parsed = isSafeHttpsUrl(rawUrl);
  if (!parsed) return null;
  const host = parsed.hostname.toLowerCase();
  if (
    host !== 'drive.google.com' &&
    host !== 'docs.google.com' &&
    host !== 'lh3.googleusercontent.com' &&
    host !== 'drive.usercontent.google.com'
  ) {
    return null;
  }
  const pathMatch =
    parsed.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]{10,})/) ??
    parsed.pathname.match(/^\/d\/([a-zA-Z0-9_-]{10,})/);
  if (pathMatch?.[1]) return pathMatch[1];
  const queryId = parsed.searchParams.get('id');
  if (queryId && /^[a-zA-Z0-9_-]{10,}$/.test(queryId)) return queryId;
  return null;
}

export function isAllowedDiscordCdnUrl(raw: string): boolean {
  const parsed = isSafeHttpsUrl(raw);
  if (!parsed) return false;
  const host = parsed.hostname.toLowerCase();
  return host === 'cdn.discordapp.com' || host === 'media.discordapp.net';
}

const TRUSTED_PINTEREST_HOSTS = new Set([
  'pin.it',
  'pinterest.com',
  'www.pinterest.com',
  'id.pinterest.com',
]);

async function readResponseBufferWithLimit(res: Response, maxBytes: number): Promise<Buffer> {
  const lenHeader = res.headers.get('content-length');
  if (lenHeader && Number(lenHeader) > maxBytes) {
    throw new Error('Ukuran gambar melebihi batas ukuran 8 MB.');
  }
  if (!res.body) {
    const ab = await res.arrayBuffer();
    if (ab.byteLength > maxBytes) {
      throw new Error('Ukuran gambar melebihi batas ukuran 8 MB.');
    }
    return Buffer.from(ab);
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new Error('Ukuran gambar melebihi batas ukuran 8 MB.');
      }
      chunks.push(value);
    }
  }
  return Buffer.concat(chunks, total);
}

export async function resolveImageOrPinterestUrl(raw: string): Promise<{
  ok: boolean;
  imageUrl: string | null;
  sourceUrl: string | null;
  isPinterest: boolean;
  error?: string;
}> {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: true, imageUrl: null, sourceUrl: null, isPinterest: false };
  }

  const localAssetName = isLocalUploadedAssetPath(trimmed);
  if (localAssetName) {
    return { ok: true, imageUrl: trimmed, sourceUrl: trimmed, isPinterest: false };
  }

  const parsed = isSafeHttpsUrl(trimmed);
  if (!parsed) {
    return {
      ok: false,
      imageUrl: null,
      sourceUrl: null,
      isPinterest: false,
      error: 'URL gambar harus menggunakan HTTPS publik yang valid.',
    };
  }

  const driveId = extractGoogleDriveFileId(trimmed);
  if (driveId) {
    const candidates = [
      `https://lh3.googleusercontent.com/d/${driveId}=w1600`,
      `https://drive.google.com/thumbnail?id=${driveId}&sz=w1600`,
      `https://drive.usercontent.google.com/download?id=${driveId}&export=view`,
    ];
    for (const candidateUrl of candidates) {
      try {
        const res = await fetch(candidateUrl, {
          redirect: 'follow',
          signal: AbortSignal.timeout(5000),
        });
        const ct = (res.headers.get('content-type') ?? '').toLowerCase();
        await res.body?.cancel().catch(() => undefined);
        if (res.ok && ct.startsWith('image/')) {
          return {
            ok: true,
            imageUrl: candidateUrl,
            sourceUrl: trimmed,
            isPinterest: false,
          };
        }
      } catch {
        // Try next candidate
      }
    }
    return {
      ok: false,
      imageUrl: null,
      sourceUrl: trimmed,
      isPinterest: false,
      error:
        'Link Google Drive tidak dapat dimuat sebagai gambar. Pastikan akses Google Drive diubah ke "Siapa saja yang memiliki link" (Anyone with the link) atau upload file gambar langsung di dashboard.',
    };
  }

  let targetUrl = parsed;
  let host = targetUrl.hostname.toLowerCase();
  const isPinterest = TRUSTED_PINTEREST_HOSTS.has(host);

  if (isPinterest) {
    try {
      if (host === 'pin.it') {
        const redirectRes = await fetch(targetUrl.toString(), {
          redirect: 'manual',
          signal: AbortSignal.timeout(5000),
        });
        const location = redirectRes.headers.get('location');
        if (location) {
          const nextUrl = isSafeHttpsUrl(location);
          if (!nextUrl || !TRUSTED_PINTEREST_HOSTS.has(nextUrl.hostname.toLowerCase())) {
            return {
              ok: false,
              imageUrl: null,
              sourceUrl: null,
              isPinterest: true,
              error: 'Link Pinterest mengalihkan permintaan pratinjau ke host tidak tepercaya.',
            };
          }
          targetUrl = nextUrl;
          host = nextUrl.hostname.toLowerCase();
        }
      }

      const oembedEndpoint = `https://www.pinterest.com/oembed.json/?url=${encodeURIComponent(targetUrl.toString())}`;
      const res = await fetch(oembedEndpoint, {
        redirect: 'manual',
        signal: AbortSignal.timeout(5000),
        headers: { Accept: 'application/json' },
      });
      if (res.status >= 300 && res.status < 400) {
        return {
          ok: false,
          imageUrl: null,
          sourceUrl: null,
          isPinterest: true,
          error: 'Pinterest mengalihkan permintaan pratinjau ke host tidak dikenal.',
        };
      }
      if (!res.ok) {
        return {
          ok: false,
          imageUrl: null,
          sourceUrl: null,
          isPinterest: true,
          error: 'Link Pinterest tidak dapat diambil melalui oEmbed publik.',
        };
      }
      const data = (await res.json()) as { thumbnail_url?: string };
      if (!data.thumbnail_url || !isSafeHttpsUrl(data.thumbnail_url)) {
        return {
          ok: false,
          imageUrl: null,
          sourceUrl: null,
          isPinterest: true,
          error: 'Pinterest tidak mengembalikan thumbnail gambar yang valid.',
        };
      }
      return {
        ok: true,
        imageUrl: data.thumbnail_url,
        sourceUrl: targetUrl.toString(),
        isPinterest: true,
      };
    } catch {
      return {
        ok: false,
        imageUrl: null,
        sourceUrl: null,
        isPinterest: true,
        error: 'Gagal menghubungi endpoint oEmbed Pinterest.',
      };
    }
  }

  const cleanPath = parsed.pathname.toLowerCase();
  const looksLikeImage = /\.(png|jpe?g|gif|webp|avif)$/.test(cleanPath);
  if (!looksLikeImage && !isAllowedDiscordCdnUrl(parsed.toString())) {
    return {
      ok: false,
      imageUrl: null,
      sourceUrl: null,
      isPinterest: false,
      error: 'URL langsung harus berakhiran .png, .jpg, .webp, .avif, atau .gif (atau link Pinterest / Google Drive publik).',
    };
  }

  return {
    ok: true,
    imageUrl: parsed.toString(),
    sourceUrl: null,
    isPinterest: false,
  };
}

export async function refreshDiscordCdnUrl(rawUrl: string): Promise<string | null> {
  if (!isAllowedDiscordCdnUrl(rawUrl)) return null;
  const token = (process.env.DISCORD_BOT_TOKEN || '').trim();
  if (!token) return null;

  try {
    const res = await fetch('https://discord.com/api/v10/attachments/refresh-urls', {
      method: 'POST',
      headers: {
        Authorization: `Bot ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ attachment_urls: [rawUrl.trim()] }),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      refreshed_urls?: Array<{ original?: string; refreshed?: string }>;
    };
    const refreshed = data.refreshed_urls?.[0]?.refreshed?.trim();
    if (!refreshed || !isAllowedDiscordCdnUrl(refreshed)) return null;
    return refreshed;
  } catch {
    return null;
  }
}

export function clearCachedImagePrefix(cachePrefix: string): void {
  const cacheDir = getImageCacheDir();
  if (!fs.existsSync(cacheDir)) return;
  const safePrefix = cachePrefix.replace(/[^a-z0-9_-]/gi, '_');
  try {
    const files = fs.readdirSync(cacheDir).filter((f) => f.startsWith(`${safePrefix}-`));
    for (const file of files) {
      const filePath = path.resolve(cacheDir, file);
      if (filePath.startsWith(cacheDir + path.sep)) {
        fs.rmSync(filePath, { force: true });
      }
    }
  } catch {
    // Ignore cache cleanup errors
  }
}

export async function fetchCachedImageAttachment(
  rawUrl: string,
  cachePrefix: string,
  fallbackBaseName: string,
  options?: { strictSizeError?: boolean }
): Promise<AttachmentBuilder | null> {
  const localAssetName = isLocalUploadedAssetPath(rawUrl);
  if (localAssetName) {
    const uploadsDir = getUploadedAssetsDir();
    const resolvedUploadPath = path.resolve(uploadsDir, localAssetName);
    if (resolvedUploadPath.startsWith(uploadsDir + path.sep) && fs.existsSync(resolvedUploadPath)) {
      const ext = path.extname(localAssetName).replace('.', '') || 'png';
      const buf = fs.readFileSync(resolvedUploadPath);
      if (buf.byteLength > 0) {
        return new AttachmentBuilder(buf, { name: `${fallbackBaseName}.${ext}` });
      }
    }
  }

  const resolved = await resolveImageOrPinterestUrl(rawUrl);
  const urlToFetch = resolved.ok ? resolved.imageUrl : null;
  const cacheDir = getImageCacheDir();
  if (!fs.existsSync(cacheDir)) {
    fs.mkdirSync(cacheDir, { recursive: true });
  }

  const safePrefix = cachePrefix.replace(/[^a-z0-9_-]/gi, '_');
  const targetHash = urlToFetch
    ? crypto.createHash('sha1').update(urlToFetch).digest('hex').slice(0, 10)
    : null;

  const tryDownloadAndCache = async (fetchTarget: string): Promise<AttachmentBuilder | null> => {
    const res = await fetch(fetchTarget, { signal: AbortSignal.timeout(7000) });
    const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
    if (!res.ok || !(contentType.startsWith('image/') || contentType === '' || contentType.includes('octet-stream'))) {
      return null;
    }
    const ext = contentType.includes('gif')
      ? 'gif'
      : contentType.includes('webp')
        ? 'webp'
        : contentType.includes('jpeg') || contentType.includes('jpg')
          ? 'jpg'
          : 'png';
    const buf = await readResponseBufferWithLimit(res, 8 * 1024 * 1024);
    if (buf.byteLength <= 0) return null;

    const hash = targetHash ?? crypto.createHash('sha1').update(fetchTarget).digest('hex').slice(0, 10);
    const fileName = `${safePrefix}-${hash}.${ext}`;
    const filePath = path.resolve(cacheDir, fileName);
    if (filePath.startsWith(cacheDir + path.sep)) {
      fs.writeFileSync(filePath, buf);
    }
    return new AttachmentBuilder(buf, { name: `${fallbackBaseName}.${ext}` });
  };

  if (urlToFetch) {
    try {
      const direct = await tryDownloadAndCache(urlToFetch);
      if (direct) return direct;

      if (isAllowedDiscordCdnUrl(urlToFetch)) {
        const refreshedUrl = await refreshDiscordCdnUrl(urlToFetch);
        if (refreshedUrl) {
          const refreshedAtt = await tryDownloadAndCache(refreshedUrl);
          if (refreshedAtt) return refreshedAtt;
        }
      }
    } catch (err) {
      if (options?.strictSizeError && err instanceof Error && err.message.includes('8 MB')) {
        throw err;
      }
      // Fallback only to exact URL hash cache if source expired
    }
  }

  try {
    const files = fs.readdirSync(cacheDir).filter((f) => f.startsWith(`${safePrefix}-`));
    if (files.length > 0) {
      const chosen = targetHash
        ? files.find((f) => f.startsWith(`${safePrefix}-${targetHash}.`))
        : files[files.length - 1];
      if (chosen) {
        const filePath = path.resolve(cacheDir, chosen);
        if (filePath.startsWith(cacheDir + path.sep)) {
          const ext = path.extname(chosen).replace('.', '') || 'png';
          const buf = fs.readFileSync(filePath);
          return new AttachmentBuilder(buf, { name: `${fallbackBaseName}.${ext}` });
        }
      }
    }
  } catch {
    // Ignore cache read error
  }

  return null;
}

function drawScenicWelcomeBackground(
  ctx: ReturnType<ReturnType<typeof createCanvas>['getContext']>,
  width: number,
  height: number
): void {
  // Golden-hour forest meadow & sunlit garden pond aesthetic (permanent non-expiring fallback)
  const skyGrad = ctx.createLinearGradient(0, 0, 0, height);
  skyGrad.addColorStop(0, '#5a8f3b');
  skyGrad.addColorStop(0.45, '#3b7a2a');
  skyGrad.addColorStop(1, '#1e4a1f');
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, width, height);

  // Soft golden sunbeam glow on top right
  const sunGlow = ctx.createRadialGradient(width * 0.78, 22, 10, width * 0.78, 22, 260);
  sunGlow.addColorStop(0, 'rgba(255, 224, 130, 0.45)');
  sunGlow.addColorStop(0.5, 'rgba(255, 193, 7, 0.14)');
  sunGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = sunGlow;
  ctx.fillRect(0, 0, width, height);

  // Rolling meadow hills
  ctx.fillStyle = '#2e6b27';
  ctx.beginPath();
  ctx.moveTo(0, 140);
  ctx.quadraticCurveTo(width * 0.25, 95, width * 0.55, 132);
  ctx.quadraticCurveTo(width * 0.82, 165, width, 118);
  ctx.lineTo(width, height);
  ctx.lineTo(0, height);
  ctx.closePath();
  ctx.fill();

  // Foreground lush grass bank
  const grassGrad = ctx.createLinearGradient(0, 145, 0, height);
  grassGrad.addColorStop(0, '#3e842c');
  grassGrad.addColorStop(1, '#1f4e1a');
  ctx.fillStyle = grassGrad;
  ctx.fillRect(0, 152, width, height - 152);

  // Shimmering reflective garden pond in center-right
  const pondGrad = ctx.createLinearGradient(width * 0.28, 165, width * 0.72, height);
  pondGrad.addColorStop(0, '#2a6f8c');
  pondGrad.addColorStop(0.6, '#3988a8');
  pondGrad.addColorStop(1, '#1c4d66');
  ctx.fillStyle = pondGrad;
  ctx.beginPath();
  ctx.ellipse(width * 0.52, 218, 210, 48, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = 'rgba(186, 230, 253, 0.35)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(width * 0.52, 214, 150, 24, 0, 0, Math.PI);
  ctx.stroke();

  // Colorful meadow blossoms scattered around the pond and hills
  const flowerColors = ['#ef4444', '#facc15', '#f97316', '#e879f9', '#f8fafc', '#fb7185'];
  for (let i = 0; i < 64; i++) {
    const px = ((i * 97 + 31) % (width - 24)) + 12;
    const py = 128 + ((i * 53 + 17) % 112);
    const insidePond = Math.pow((px - width * 0.52) / 195, 2) + Math.pow((py - 218) / 42, 2) < 1;
    if (insidePond) continue;
    const color = flowerColors[i % flowerColors.length];
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(px, py, (i % 3) + 2.2, 0, Math.PI * 2);
    ctx.fill();
  }
}

function resolveWelcomeFontFamily(): string {
  const preferred = ['Noto Sans', 'Liberation Sans', 'DejaVu Sans', 'Arial', 'sans-serif'];
  const available = new Set(GlobalFonts.families.map((f) => f.family));
  for (const name of preferred) {
    if (available.has(name)) return name;
  }
  return 'sans-serif';
}

export async function renderWelcomeBannerBuffer(
  member: GuildMember,
  backgroundUrl: string
): Promise<Buffer> {
  const width = 735;
  const height = 250;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');
  const fontFamily = resolveWelcomeFontFamily();

  let bgLoaded = false;
  if (backgroundUrl.trim()) {
    const attachment = await fetchCachedImageAttachment(backgroundUrl, 'welcome-bg', 'welcome-bg');
    if (attachment && attachment.attachment instanceof Buffer) {
      try {
        const img = await loadImage(attachment.attachment);
        const scale = Math.max(width / img.width, height / img.height);
        const drawW = img.width * scale;
        const drawH = img.height * scale;
        ctx.drawImage(img, (width - drawW) / 2, (height - drawH) / 2, drawW, drawH);
        bgLoaded = true;
      } catch {
        bgLoaded = false;
      }
    }
  }

  if (!bgLoaded) {
    drawScenicWelcomeBackground(ctx, width, height);
  }

  ctx.fillStyle = 'rgba(5, 13, 24, 0.22)';
  ctx.fillRect(0, 0, width, height);

  const avatarX = width / 2;
  const avatarY = 84;
  const avatarR = 60;

  let avatarDrawn = false;
  const candidateUrls: string[] = [];
  if (typeof member.user?.displayAvatarURL === 'function') {
    candidateUrls.push(member.user.displayAvatarURL({ extension: 'png', size: 256, forceStatic: true }));
  }
  const guildAvatarFn = (member as { displayAvatarURL?: (opts: { extension: 'png'; size: 256; forceStatic: true }) => string }).displayAvatarURL;
  if (typeof guildAvatarFn === 'function') {
    const guildUrl = guildAvatarFn.call(member, { extension: 'png', size: 256, forceStatic: true });
    if (guildUrl && !candidateUrls.includes(guildUrl)) candidateUrls.push(guildUrl);
  }

  for (const url of candidateUrls) {
    if (avatarDrawn) break;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
        if (!res.ok) continue;
        const avatarBuf = Buffer.from(await res.arrayBuffer());
        const avatarImg = await loadImage(avatarBuf);
        ctx.save();
        ctx.beginPath();
        ctx.arc(avatarX, avatarY, avatarR, 0, Math.PI * 2);
        ctx.closePath();
        ctx.clip();
        ctx.drawImage(avatarImg, avatarX - avatarR, avatarY - avatarR, avatarR * 2, avatarR * 2);
        ctx.restore();
        avatarDrawn = true;
        break;
      } catch {
        // Retry once on transient timeout/network blip
      }
    }
  }

  if (!avatarDrawn) {
    const discGrad = ctx.createRadialGradient(avatarX, avatarY - 18, 6, avatarX, avatarY, avatarR);
    discGrad.addColorStop(0, '#0E3A6E');
    discGrad.addColorStop(1, '#061529');
    ctx.fillStyle = discGrad;
    ctx.beginPath();
    ctx.arc(avatarX, avatarY, avatarR, 0, Math.PI * 2);
    ctx.fill();
    const initial = (member.displayName || member.user.username || 'L').trim().charAt(0).toUpperCase() || 'L';
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#FFC400';
    ctx.font = `bold 44px "${fontFamily}", sans-serif`;
    ctx.fillText(initial, avatarX, avatarY + 2);
    ctx.restore();
  }

  ctx.strokeStyle = '#FFC400';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(avatarX, avatarY, avatarR + 3, 0, Math.PI * 2);
  ctx.stroke();

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.72)';
  ctx.shadowBlur = 8;
  ctx.shadowOffsetY = 2;
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `bold 42px "${fontFamily}", sans-serif`;
  ctx.fillText('WELCOME', avatarX, 184, 430);

  ctx.fillStyle = '#FFC400';
  ctx.font = `bold 18px "${fontFamily}", sans-serif`;
  const displayName = (member.displayName || member.user.username).slice(0, 32);
  ctx.fillText(displayName, avatarX, 207, 600);
  ctx.restore();

  return canvas.toBuffer('image/png');
}

export function resolveCustomEmojiShortcodes(
  input: string,
  client: Client,
  guild: Guild | null
): { text: string; unresolved: string[] } {
  const unresolved: string[] = [];
  const replaced = input.replace(/(?:<a?:([a-zA-Z0-9_]{2,32}):>|(?<!<a?:):([a-zA-Z0-9_]{2,32}):(?!\d+>))/g, (full, bracketName?: string, plainName?: string) => {
    const name = bracketName ?? plainName ?? '';
    const lower = name.toLowerCase();
    const guildMatches = guild
      ? guild.emojis.cache.filter((e) => e.name?.toLowerCase() === lower)
      : null;

    if (guildMatches && guildMatches.size === 1) {
      const emoji = guildMatches.first();
      if (emoji) return emoji.toString();
    }

    const globalMatches = client.emojis.cache.filter((e) => e.name?.toLowerCase() === lower);
    if (globalMatches.size === 1) {
      const emoji = globalMatches.first();
      if (emoji) return emoji.toString();
    }

    unresolved.push(name);
    return full;
  });

  return { text: replaced, unresolved };
}

export function formatRupiah(amount: number): string {
  return `Rp ${Math.max(0, Math.round(amount)).toLocaleString('id-ID')}`;
}

export function formatWibDate(ts: number): string {
  return (
    new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ts)) + ' WIB'
  );
}

export function generateTicketCode(usedCodes: string[]): string {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const used = new Set(usedCodes);
  for (let attempt = 0; attempt < 50; attempt++) {
    let code = '';
    for (let i = 0; i < 5; i++) {
      code += chars[crypto.randomInt(0, chars.length)];
    }
    if (!used.has(code)) return code;
  }
  return crypto.randomBytes(3).toString('hex').slice(0, 5);
}

export function memberHasRole(
  member: GuildMember | { roles?: unknown } | null | undefined,
  roleId: string
): boolean {
  if (!member || !roleId) return false;
  const roles = (member as { roles?: unknown }).roles;
  if (!roles) return false;
  if (Array.isArray(roles)) {
    return roles.includes(roleId);
  }
  const cache = (roles as { cache?: { has?: (id: string) => boolean } }).cache;
  if (cache && typeof cache.has === 'function') {
    return cache.has(roleId);
  }
  return false;
}

function memberHasPermission(
  member: GuildMember | { permissions?: unknown } | null | undefined,
  permission: bigint
): boolean {
  if (!member) return false;
  const perms = (member as { permissions?: unknown }).permissions;
  if (!perms) return false;
  if (typeof perms === 'object' && typeof (perms as { has?: (p: bigint) => boolean }).has === 'function') {
    return (perms as { has: (p: bigint) => boolean }).has(permission);
  }
  if (typeof perms === 'string' || typeof perms === 'bigint') {
    try {
      return (BigInt(perms) & permission) === permission;
    } catch {
      return false;
    }
  }
  return false;
}

export function isBotAdmin(member: GuildMember | null, guildData: GuildViennaData): boolean {
  if (!member) return false;
  if (member.guild?.ownerId && member.guild.ownerId === member.id) return true;
  if (memberHasPermission(member, PermissionFlagsBits.ManageGuild)) return true;
  if (memberHasPermission(member, PermissionFlagsBits.Administrator)) return true;
  const adminRoleId = guildData.adminRoleId || (process.env.DISCORD_ADMIN_ROLE_ID ?? '').trim();
  if (adminRoleId && memberHasRole(member, adminRoleId)) return true;
  return false;
}

export function isBotModerator(member: GuildMember | null, guildData: GuildViennaData): boolean {
  if (!member) return false;
  if (isBotAdmin(member, guildData)) return true;
  if (guildData.modRoleId && memberHasRole(member, guildData.modRoleId)) return true;
  return false;
}
