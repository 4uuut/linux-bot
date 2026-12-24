import crypto from 'node:crypto';
import { ensureGuildData, saveStore } from './store.ts';
import type { PersistedStore } from './store.ts';
import { isLocalUploadedAssetPath, isSafeHttpsUrl } from './utils.ts';
import type {
  ActivityKind,
  AutoModRuleKey,
  AutoResponderRule,
  CustomCommand,
  ManualProduct,
  MatchType,
  PresenceStatus,
  PunishmentType,
} from '../src/types.ts';

export interface ImportSummary {
  format: 'env' | 'json' | 'command_script';
  updatedSettingsCount: number;
  updatedGuildFieldsCount: number;
  upsertedCommandsCount: number;
  upsertedRespondersCount: number;
  skippedSecretKeys: string[];
  warnings: string[];
}

const VALID_PRESENCE: PresenceStatus[] = ['online', 'idle', 'dnd'];
const VALID_ACTIVITY: ActivityKind[] = ['Watching', 'Playing', 'Listening', 'Competing'];
const VALID_MATCH_TYPES: MatchType[] = ['contains', 'exact', 'startsWith'];
const VALID_PUNISHMENTS: PunishmentType[] = ['warn', 'timeout', 'kick', 'ban'];
const VALID_AUTOMOD_KEYS: AutoModRuleKey[] = ['antiSpam', 'antiLink', 'mentionSpam', 'inviteFilter'];

const SECRET_KEY_PATTERN = /(TOKEN|SECRET|PASSWORD|PASSCODE|API_KEY|PRIVATE_KEY|AUTH)/i;

function isSnowflake(val: string): boolean {
  return /^\d{17,22}$/.test(val.trim());
}

function isValidHex(val: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(val.trim());
}

function decodeMultiline(val: string): string {
  return val.replace(/\\n/g, '\n').trim();
}

function applyNonSecretEnvPairs(
  pairs: Record<string, string>,
  store: PersistedStore,
  guildId: string,
  summary: ImportSummary
): void {
  const targetGuildId =
    pairs.DISCORD_GUILD_ID && isSnowflake(pairs.DISCORD_GUILD_ID)
      ? pairs.DISCORD_GUILD_ID.trim()
      : guildId;
  const gData = ensureGuildData(store, targetGuildId);

  const setSnowflake = (key: string, setter: (v: string) => void) => {
    if (pairs[key] === undefined) return;
    const val = pairs[key].trim();
    if (!val) {
      setter('');
      summary.updatedGuildFieldsCount += 1;
      return;
    }
    if (!isSnowflake(val)) {
      summary.warnings.push(`${key} dilewati (bukan angka Discord ID 17–22 digit).`);
      return;
    }
    setter(val);
    summary.updatedGuildFieldsCount += 1;
  };

  const setSafeUrl = (key: string, setter: (v: string) => void) => {
    if (pairs[key] === undefined) return;
    const val = pairs[key].trim();
    if (!val) {
      setter('');
      summary.updatedGuildFieldsCount += 1;
      return;
    }
    if (!isLocalUploadedAssetPath(val) && !isSafeHttpsUrl(val)) {
      summary.warnings.push(`${key} dilewati (URL harus HTTPS publik yang valid).`);
      return;
    }
    setter(val);
    summary.updatedGuildFieldsCount += 1;
  };

  setSnowflake('DISCORD_APPLICATION_ID', (v) => { gData.applicationId = v; });
  setSnowflake('DISCORD_ADMIN_ROLE_ID', (v) => { gData.adminRoleId = v; });
  setSnowflake('ORDER_CHANNEL_ID', (v) => { gData.orderChannelId = v; });
  setSnowflake('VERIFY_CHANNEL_ID', (v) => { gData.verify.channelId = v; });
  setSnowflake('VERIFY_ROLE_ID', (v) => {
    gData.verify.verifyRoleId = v;
    if (v && !gData.ticket.memberRoleId) gData.ticket.memberRoleId = v;
  });
  setSnowflake('RESET_VERIFY_ROLE_ID', (v) => { gData.verify.resetRoleId = v; });
  setSnowflake('TICKET_PANEL_CHANNEL_ID', (v) => { gData.ticket.panelChannelId = v; });
  setSnowflake('PURCHASE_LOG_CHANNEL_ID', (v) => { gData.ticket.purchaseLogChannelId = v; });

  setSafeUrl('WELCOME_BACKGROUND_URL', (v) => { gData.welcomeBackgroundUrl = v; });
  setSafeUrl('VERIFY_BANNER_URL', (v) => { gData.verifyBannerUrl = v; });
  setSafeUrl('TICKET_BANNER_URL', (v) => { gData.ticketBannerUrl = v; });
  setSafeUrl('QRIS_IMAGE_URL', (v) => { gData.qrisImageUrl = v; });
  setSafeUrl('PAYMENT_LOG_IMAGE_URL', (v) => { gData.paymentLogImageUrl = v; });

  if (typeof pairs.PAYMENT_LOG_STORE_NAME === 'string' && pairs.PAYMENT_LOG_STORE_NAME.trim()) {
    store.settings.storeName = pairs.PAYMENT_LOG_STORE_NAME.trim().slice(0, 80);
    summary.updatedSettingsCount += 1;
  }
}

function upsertCommand(
  store: PersistedStore,
  raw: Partial<CustomCommand>,
  summary: ImportSummary
): void {
  const trigger = typeof raw.trigger === 'string' ? raw.trigger.trim().toLowerCase().replace(/^[!./]+/, '') : '';
  if (!/^[a-z0-9_-]{1,32}$/.test(trigger) || trigger === 'ping' || trigger === 'help' || trigger === 'hapus') {
    summary.warnings.push(`Command "${trigger || '?'}" tidak valid atau bentrok dengan perintah bawaan.`);
    return;
  }
  const response = typeof raw.response === 'string' ? decodeMultiline(raw.response).slice(0, 1800) : '';
  if (!response) {
    summary.warnings.push(`Command "${trigger}" dilewati karena balasan kosong.`);
    return;
  }
  const description =
    typeof raw.description === 'string' && raw.description.trim()
      ? raw.description.trim().slice(0, 120)
      : 'Custom command';
  const embedColor =
    typeof raw.embedColor === 'string' && isValidHex(raw.embedColor) ? raw.embedColor.trim() : '#4F46E5';

  const existingIdx = store.commands.findIndex((c) => c.trigger.toLowerCase() === trigger);
  if (existingIdx >= 0) {
    const prev = store.commands[existingIdx];
    store.commands[existingIdx] = {
      ...prev,
      description,
      response,
      isEmbed: typeof raw.isEmbed === 'boolean' ? raw.isEmbed : prev.isEmbed,
      embedColor,
      enabled: typeof raw.enabled === 'boolean' ? raw.enabled : prev.enabled,
    };
  } else {
    store.commands.unshift({
      id: `cmd-${crypto.randomUUID().slice(0, 8)}`,
      trigger,
      description,
      response,
      isEmbed: raw.isEmbed !== false,
      embedColor,
      enabled: raw.enabled !== false,
      usageCount: 0,
    });
  }
  summary.upsertedCommandsCount += 1;
}

function upsertResponder(
  store: PersistedStore,
  raw: Partial<AutoResponderRule>,
  summary: ImportSummary
): void {
  const keyword = typeof raw.keyword === 'string' ? raw.keyword.trim().slice(0, 80) : '';
  const reply = typeof raw.reply === 'string' ? decodeMultiline(raw.reply).slice(0, 1500) : '';
  if (!keyword || !reply) {
    summary.warnings.push('Aturan auto-reply dengan kata kunci atau balasan kosong dilewati.');
    return;
  }
  const matchType: MatchType =
    raw.matchType && VALID_MATCH_TYPES.includes(raw.matchType) ? raw.matchType : 'contains';

  const existingIdx = store.autoResponders.findIndex(
    (r) => r.keyword.toLowerCase() === keyword.toLowerCase()
  );
  if (existingIdx >= 0) {
    const prev = store.autoResponders[existingIdx];
    store.autoResponders[existingIdx] = {
      ...prev,
      keyword,
      matchType,
      reply,
      enabled: typeof raw.enabled === 'boolean' ? raw.enabled : prev.enabled,
    };
  } else {
    store.autoResponders.unshift({
      id: `ar-${crypto.randomUUID().slice(0, 8)}`,
      keyword,
      matchType,
      reply,
      enabled: raw.enabled !== false,
      hitCount: 0,
    });
  }
  summary.upsertedRespondersCount += 1;
}

function applyScriptSettingDirective(
  keyRaw: string,
  valRaw: string,
  store: PersistedStore,
  primaryGuildId: string,
  summary: ImportSummary
): void {
  const key = keyRaw.trim();
  const val = decodeMultiline(valRaw);
  const gData = ensureGuildData(store, primaryGuildId);

  if (SECRET_KEY_PATTERN.test(key)) {
    summary.skippedSecretKeys.push(key);
    return;
  }

  switch (key) {
    case 'storeName':
      if (val) {
        store.settings.storeName = val.slice(0, 80);
        summary.updatedSettingsCount += 1;
      }
      break;
    case 'prefix':
      if (val && val.length <= 5 && !/\s/.test(val)) {
        store.settings.prefix = val;
        summary.updatedSettingsCount += 1;
      }
      break;
    case 'presenceStatus':
      if (VALID_PRESENCE.includes(val as PresenceStatus)) {
        store.settings.presenceStatus = val as PresenceStatus;
        summary.updatedSettingsCount += 1;
      }
      break;
    case 'activity': {
      const parts = val.split('|').map((p) => p.trim());
      if (parts.length >= 2 && VALID_ACTIVITY.includes(parts[0] as ActivityKind)) {
        store.settings.activityType = parts[0] as ActivityKind;
        store.settings.activityText = parts.slice(1).join(' ').slice(0, 80);
        summary.updatedSettingsCount += 1;
      } else if (val) {
        store.settings.activityText = val.slice(0, 80);
        summary.updatedSettingsCount += 1;
      }
      break;
    }
    case 'paymentLogTitle':
      if (val) {
        store.settings.paymentLogTitleTemplate = val.slice(0, 150);
        summary.updatedSettingsCount += 1;
      }
      break;
    case 'paymentLogBody':
      if (val) {
        store.settings.paymentLogBodyTemplate = val.slice(0, 1200);
        summary.updatedSettingsCount += 1;
      }
      break;
    case 'paymentLogFooter':
      store.settings.paymentLogFooterTemplate = val.slice(0, 150);
      summary.updatedSettingsCount += 1;
      break;
    case 'paymentLogImageUrl':
      if (isSafeHttpsUrl(val)) {
        gData.paymentLogImageUrl = val;
        summary.updatedGuildFieldsCount += 1;
      } else if (val) {
        summary.warnings.push('URL paymentLogImageUrl tidak valid (harus HTTPS publik).');
      }
      break;
    case 'welcomeTitle':
      if (val) {
        store.settings.welcomeTitle = val.slice(0, 120);
        gData.welcomeTitle = val.slice(0, 120);
        summary.updatedSettingsCount += 1;
        summary.updatedGuildFieldsCount += 1;
      }
      break;
    case 'welcomeMessage':
      store.settings.welcomeMessage = val.slice(0, 1000);
      gData.welcomeDescription = val.slice(0, 1000);
      summary.updatedSettingsCount += 1;
      summary.updatedGuildFieldsCount += 1;
      break;
    case 'welcomeEnabled':
      store.settings.welcomeEnabled = /^(true|1|on|aktif|yes)$/i.test(val);
      summary.updatedSettingsCount += 1;
      break;
    case 'welcomeChannelId':
      if (!val || isSnowflake(val)) {
        store.settings.welcomeChannelId = val;
        gData.welcomeChannelId = val;
        summary.updatedSettingsCount += 1;
        summary.updatedGuildFieldsCount += 1;
      } else {
        summary.warnings.push('welcomeChannelId harus berupa Discord Channel ID (17–22 digit).');
      }
      break;
    case 'welcomeBackgroundUrl':
      if (isSafeHttpsUrl(val)) {
        gData.welcomeBackgroundUrl = val;
        summary.updatedGuildFieldsCount += 1;
      } else if (val) {
        summary.warnings.push('URL welcomeBackgroundUrl tidak valid (harus HTTPS publik).');
      }
      break;
    case 'inviterChannelId':
      if (!val || isSnowflake(val)) {
        gData.inviterChannelId = val;
        summary.updatedGuildFieldsCount += 1;
      } else {
        summary.warnings.push('inviterChannelId harus berupa Discord Channel ID (17–22 digit).');
      }
      break;
    case 'ticketTitle':
      if (val) {
        gData.ticket.panelTitle = val.slice(0, 120);
        summary.updatedGuildFieldsCount += 1;
      }
      break;
    case 'ticketDescription':
      if (val) {
        gData.ticket.panelDescription = val.slice(0, 1800);
        summary.updatedGuildFieldsCount += 1;
      }
      break;
    case 'ticketFooter':
      gData.ticket.panelFooter = val.slice(0, 150);
      summary.updatedGuildFieldsCount += 1;
      break;
    case 'inviterTemplate':
      if (val) {
        gData.inviterTemplate = val.slice(0, 1500);
        summary.updatedGuildFieldsCount += 1;
      }
      break;
    case 'autoMod': {
      const pairs = val.split(',').map((s) => s.trim()).filter(Boolean);
      for (const item of pairs) {
        const [ruleStr, actionStr] = item.split(':').map((s) => s.trim());
        if (VALID_AUTOMOD_KEYS.includes(ruleStr as AutoModRuleKey)) {
          const ruleKey = ruleStr as AutoModRuleKey;
          if (actionStr === 'off') {
            gData.autoMod[ruleKey] = false;
            summary.updatedGuildFieldsCount += 1;
          } else if (VALID_PUNISHMENTS.includes(actionStr as PunishmentType)) {
            gData.autoMod[ruleKey] = true;
            gData.autoMod.punishments[ruleKey] = actionStr as PunishmentType;
            summary.updatedGuildFieldsCount += 1;
          }
        }
      }
      break;
    }
    default:
      summary.warnings.push(`Directive "set: ${key}" tidak dikenali.`);
      break;
  }
}

export function applyDeclarativeUpdate(
  fileName: string,
  content: string,
  store: PersistedStore,
  primaryGuildId: string
): ImportSummary {
  const lowerName = fileName.trim().toLowerCase();
  const trimmed = content.trim();

  if (/\.(js|cjs|mjs|ts|tsx|sh|bat|exe|bin)$/i.test(lowerName)) {
    throw new Error(
      'Demi keamanan, file kode eksekusi (.js/.ts/.sh) tidak dapat dijalankan langsung. Gunakan format .json, .env, atau .txt deklaratif.'
    );
  }

  // 1. JSON Bundle Format
  if (lowerName.endsWith('.json') || trimmed.startsWith('{') || trimmed.startsWith('[')) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      throw new Error('Format JSON tidak valid.');
    }

    const summary: ImportSummary = {
      format: 'json',
      updatedSettingsCount: 0,
      updatedGuildFieldsCount: 0,
      upsertedCommandsCount: 0,
      upsertedRespondersCount: 0,
      skippedSecretKeys: [],
      warnings: [],
    };

    if (Array.isArray(parsed)) {
      for (const item of parsed.slice(0, 100)) {
        if (item && typeof item === 'object') {
          upsertCommand(store, item as Partial<CustomCommand>, summary);
        }
      }
      saveStore(store);
      return summary;
    }

    if (!parsed || typeof parsed !== 'object') {
      throw new Error('Struktur JSON harus berupa objek konfigurasi atau daftar command.');
    }

    const obj = parsed as Record<string, unknown>;
    for (const key of Object.keys(obj)) {
      if (SECRET_KEY_PATTERN.test(key)) {
        summary.skippedSecretKeys.push(key);
      }
    }

    if (obj.settings && typeof obj.settings === 'object') {
      const s = obj.settings as Record<string, unknown>;
      if (typeof s.prefix === 'string' && s.prefix.trim() && s.prefix.trim().length <= 5 && !/\s/.test(s.prefix.trim())) {
        store.settings.prefix = s.prefix.trim();
        summary.updatedSettingsCount += 1;
      }
      if (typeof s.presenceStatus === 'string' && VALID_PRESENCE.includes(s.presenceStatus as PresenceStatus)) {
        store.settings.presenceStatus = s.presenceStatus as PresenceStatus;
        summary.updatedSettingsCount += 1;
      }
      if (typeof s.activityType === 'string' && VALID_ACTIVITY.includes(s.activityType as ActivityKind)) {
        store.settings.activityType = s.activityType as ActivityKind;
        summary.updatedSettingsCount += 1;
      }
      if (typeof s.activityText === 'string') {
        store.settings.activityText = s.activityText.trim().slice(0, 80);
        summary.updatedSettingsCount += 1;
      }
      if (typeof s.welcomeEnabled === 'boolean') {
        store.settings.welcomeEnabled = s.welcomeEnabled;
        summary.updatedSettingsCount += 1;
      }
      if (typeof s.welcomeTitle === 'string' && s.welcomeTitle.trim()) {
        store.settings.welcomeTitle = s.welcomeTitle.trim().slice(0, 120);
        summary.updatedSettingsCount += 1;
      }
      if (typeof s.welcomeMessage === 'string' && s.welcomeMessage.trim()) {
        store.settings.welcomeMessage = s.welcomeMessage.trim().slice(0, 1000);
        summary.updatedSettingsCount += 1;
      }
      if (typeof s.storeName === 'string' && s.storeName.trim()) {
        store.settings.storeName = s.storeName.trim().slice(0, 80);
        summary.updatedSettingsCount += 1;
      }
      if (typeof s.paymentLogTitleTemplate === 'string' && s.paymentLogTitleTemplate.trim()) {
        store.settings.paymentLogTitleTemplate = s.paymentLogTitleTemplate.trim().slice(0, 150);
        summary.updatedSettingsCount += 1;
      }
      if (typeof s.paymentLogBodyTemplate === 'string' && s.paymentLogBodyTemplate.trim()) {
        store.settings.paymentLogBodyTemplate = s.paymentLogBodyTemplate.trim().slice(0, 1200);
        summary.updatedSettingsCount += 1;
      }
      if (typeof s.paymentLogFooterTemplate === 'string') {
        store.settings.paymentLogFooterTemplate = s.paymentLogFooterTemplate.trim().slice(0, 150);
        summary.updatedSettingsCount += 1;
      }
    }

    if (Array.isArray(obj.commands)) {
      for (const cmd of obj.commands.slice(0, 100)) {
        if (cmd && typeof cmd === 'object') {
          upsertCommand(store, cmd as Partial<CustomCommand>, summary);
        }
      }
    }

    if (Array.isArray(obj.autoResponders)) {
      for (const rule of obj.autoResponders.slice(0, 100)) {
        if (rule && typeof rule === 'object') {
          upsertResponder(store, rule as Partial<AutoResponderRule>, summary);
        }
      }
    }

    if (obj.guildConfig && typeof obj.guildConfig === 'object') {
      const gc = obj.guildConfig as Record<string, unknown>;
      const envLike: Record<string, string> = {};
      const mapKey = (from: string, to: string) => {
        if (typeof gc[from] === 'string') envLike[to] = gc[from] as string;
      };
      mapKey('guildId', 'DISCORD_GUILD_ID');
      mapKey('applicationId', 'DISCORD_APPLICATION_ID');
      mapKey('adminRoleId', 'DISCORD_ADMIN_ROLE_ID');
      mapKey('orderChannelId', 'ORDER_CHANNEL_ID');
      mapKey('verifyChannelId', 'VERIFY_CHANNEL_ID');
      mapKey('verifyRoleId', 'VERIFY_ROLE_ID');
      mapKey('resetRoleId', 'RESET_VERIFY_ROLE_ID');
      mapKey('ticketPanelChannelId', 'TICKET_PANEL_CHANNEL_ID');
      mapKey('purchaseLogChannelId', 'PURCHASE_LOG_CHANNEL_ID');
      mapKey('welcomeBackgroundUrl', 'WELCOME_BACKGROUND_URL');
      mapKey('verifyBannerUrl', 'VERIFY_BANNER_URL');
      mapKey('ticketBannerUrl', 'TICKET_BANNER_URL');
      mapKey('qrisImageUrl', 'QRIS_IMAGE_URL');
      mapKey('paymentLogImageUrl', 'PAYMENT_LOG_IMAGE_URL');
      applyNonSecretEnvPairs(envLike, store, primaryGuildId, summary);

      const targetId =
        typeof gc.guildId === 'string' && isSnowflake(gc.guildId) ? gc.guildId.trim() : primaryGuildId;
      const gData = ensureGuildData(store, targetId);
      if (typeof gc.welcomeChannelId === 'string' && isSnowflake(gc.welcomeChannelId)) {
        gData.welcomeChannelId = gc.welcomeChannelId.trim();
        summary.updatedGuildFieldsCount += 1;
      }
      if (typeof gc.modLogChannelId === 'string' && isSnowflake(gc.modLogChannelId)) {
        gData.modLogChannelId = gc.modLogChannelId.trim();
        summary.updatedGuildFieldsCount += 1;
      }
      if (typeof gc.welcomeTitle === 'string' && gc.welcomeTitle.trim()) {
        gData.welcomeTitle = gc.welcomeTitle.trim().slice(0, 200);
        summary.updatedGuildFieldsCount += 1;
      }
      if (typeof gc.welcomeDescription === 'string') {
        gData.welcomeDescription = gc.welcomeDescription.trim().slice(0, 1000);
        summary.updatedGuildFieldsCount += 1;
      }
      if (typeof gc.inviterTemplate === 'string' && gc.inviterTemplate.trim()) {
        gData.inviterTemplate = gc.inviterTemplate.trim().slice(0, 1500);
        summary.updatedGuildFieldsCount += 1;
      }
      if (typeof gc.ticketPanelTitle === 'string' && gc.ticketPanelTitle.trim()) {
        gData.ticket.panelTitle = gc.ticketPanelTitle.trim().slice(0, 120);
        summary.updatedGuildFieldsCount += 1;
      }
      if (typeof gc.ticketPanelDescription === 'string' && gc.ticketPanelDescription.trim()) {
        gData.ticket.panelDescription = gc.ticketPanelDescription.trim().slice(0, 1800);
        summary.updatedGuildFieldsCount += 1;
      }
      if (typeof gc.ticketPanelFooter === 'string') {
        gData.ticket.panelFooter = gc.ticketPanelFooter.trim().slice(0, 150);
        summary.updatedGuildFieldsCount += 1;
      }
      if (gc.autoMod && typeof gc.autoMod === 'object') {
        const am = gc.autoMod as Record<string, unknown>;
        for (const k of VALID_AUTOMOD_KEYS) {
          if (typeof am[k] === 'boolean') {
            gData.autoMod[k] = am[k] as boolean;
            summary.updatedGuildFieldsCount += 1;
          }
        }
        if (am.punishments && typeof am.punishments === 'object') {
          const p = am.punishments as Record<string, unknown>;
          for (const k of VALID_AUTOMOD_KEYS) {
            if (typeof p[k] === 'string' && VALID_PUNISHMENTS.includes(p[k] as PunishmentType)) {
              gData.autoMod.punishments[k] = p[k] as PunishmentType;
              summary.updatedGuildFieldsCount += 1;
            }
          }
        }
      }
    }

    if (Array.isArray(obj.products)) {
      const gData = ensureGuildData(store, primaryGuildId);
      for (const rawProd of obj.products.slice(0, 100)) {
        if (!rawProd || typeof rawProd !== 'object') continue;
        const p = rawProd as Partial<ManualProduct>;
        const name = typeof p.name === 'string' ? p.name.trim().slice(0, 100) : '';
        const code = typeof p.code === 'string' ? p.code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 20) : '';
        const description = typeof p.description === 'string' ? p.description.trim().slice(0, 1800) : '';
        const price = typeof p.price === 'number' && Number.isFinite(p.price) && p.price >= 0 ? Math.round(p.price) : -1;
        if (!name || !code || !description || price < 0) continue;
        const rawImg = typeof p.imageUrl === 'string' ? p.imageUrl.trim() : '';
        const safeImg = !rawImg || isLocalUploadedAssetPath(rawImg) || isSafeHttpsUrl(rawImg) ? rawImg : '';
        const safeCh = typeof p.channelId === 'string' && isSnowflake(p.channelId) ? p.channelId.trim() : '';
        const footer = typeof p.footer === 'string' && p.footer.trim() ? p.footer.trim().slice(0, 120) : 'Powered by Guard Sistem Linux Store • Support Server';
        const existingIdx = gData.products.findIndex((item) => item.code.toUpperCase() === code || (p.id && item.id === p.id));
        const now = Date.now();
        if (existingIdx >= 0) {
          gData.products[existingIdx] = {
            ...gData.products[existingIdx],
            name,
            code,
            price,
            description,
            imageUrl: safeImg || gData.products[existingIdx].imageUrl,
            channelId: safeCh || gData.products[existingIdx].channelId,
            footer,
            updatedAt: now,
          };
        } else {
          gData.products.unshift({
            id: typeof p.id === 'string' && p.id.trim() ? p.id.trim().slice(0, 40) : `prod-${crypto.randomUUID().slice(0, 8)}`,
            code,
            name,
            price,
            description,
            imageUrl: safeImg,
            channelId: safeCh,
            footer,
            messageId: null,
            createdAt: now,
            updatedAt: now,
          });
        }
        summary.updatedGuildFieldsCount += 1;
      }
    }

    // Native Vienna guilds.json / full store guilds map
    if (obj.guilds && typeof obj.guilds === 'object' && !Array.isArray(obj.guilds)) {
      const guildsObj = obj.guilds as Record<string, unknown>;
      for (const [rawGuildId, rawGuildVal] of Object.entries(guildsObj).slice(0, 20)) {
        if (!rawGuildVal || typeof rawGuildVal !== 'object') continue;
        const targetId = isSnowflake(rawGuildId) ? rawGuildId.trim() : primaryGuildId;
        if (!isSnowflake(targetId)) continue;
        const g = rawGuildVal as Record<string, unknown>;
        const gData = ensureGuildData(store, targetId);

        const setId = (rawVal: unknown, setter: (v: string) => void) => {
          if (typeof rawVal !== 'string') return;
          const v = rawVal.trim();
          if (!v || !isSnowflake(v)) return;
          setter(v);
          summary.updatedGuildFieldsCount += 1;
        };

        const setUrl = (rawVal: unknown, setter: (v: string) => void) => {
          if (typeof rawVal !== 'string') return;
          const v = rawVal.trim();
          if (!v || !isSafeHttpsUrl(v)) return;
          setter(v);
          summary.updatedGuildFieldsCount += 1;
        };

        setId(g.applicationId, (v) => { gData.applicationId = v; });
        setId(g.adminRoleId ?? g.ticketAdminRoleId ?? g.ticketStaffRoleId, (v) => { gData.adminRoleId = v; });
        setId(g.modRoleId, (v) => { gData.modRoleId = v; });
        setId(g.modLogChannelId ?? g.moderationLogChannelId, (v) => { gData.modLogChannelId = v; });
        setId(g.orderChannelId ?? g.ticketPanelChannelId, (v) => { gData.orderChannelId = v; });
        setId(g.welcomeChannelId, (v) => {
          gData.welcomeChannelId = v;
          if (targetId === primaryGuildId) store.settings.welcomeChannelId = v;
        });
        setId(g.inviterChannelId, (v) => { gData.inviterChannelId = v; });

        if (typeof g.welcomeTitle === 'string' && g.welcomeTitle.trim()) {
          const val = g.welcomeTitle.trim().slice(0, 200);
          gData.welcomeTitle = val;
          if (targetId === primaryGuildId) store.settings.welcomeTitle = val;
          summary.updatedGuildFieldsCount += 1;
        }
        if (typeof g.welcomeDescription === 'string') {
          const val = g.welcomeDescription.trim().slice(0, 1000);
          gData.welcomeDescription = val;
          if (targetId === primaryGuildId) store.settings.welcomeMessage = val;
          summary.updatedGuildFieldsCount += 1;
        }
        if (typeof g.inviterTemplate === 'string' && g.inviterTemplate.trim()) {
          gData.inviterTemplate = g.inviterTemplate.trim().slice(0, 1500);
          summary.updatedGuildFieldsCount += 1;
        }

        setUrl(g.welcomeBackgroundUrl, (v) => { gData.welcomeBackgroundUrl = v; });
        setUrl(g.verifyBannerUrl, (v) => { gData.verifyBannerUrl = v; });
        setUrl(g.ticketBannerUrl, (v) => { gData.ticketBannerUrl = v; });
        setUrl(g.qrisImageUrl, (v) => { gData.qrisImageUrl = v; });
        setUrl(g.paymentLogImageUrl, (v) => { gData.paymentLogImageUrl = v; });

        // Flat Vienna verification fields
        setId(g.verificationChannelId, (v) => { gData.verify.channelId = v; });
        setId(g.verificationPanelMessageId, (v) => { gData.verify.panelMessageId = v; });
        setId(g.verificationRoleId, (v) => { gData.verify.verifyRoleId = v; });
        setId(g.verificationResetRoleId, (v) => { gData.verify.resetRoleId = v; });

        // Nested verify object if present
        if (g.verify && typeof g.verify === 'object') {
          const vObj = g.verify as Record<string, unknown>;
          setId(vObj.channelId, (v) => { gData.verify.channelId = v; });
          setId(vObj.panelMessageId, (v) => { gData.verify.panelMessageId = v; });
          setId(vObj.verifyRoleId, (v) => { gData.verify.verifyRoleId = v; });
          setId(vObj.resetRoleId, (v) => { gData.verify.resetRoleId = v; });
        }

        // Flat Vienna ticket fields
        setId(g.ticketPanelChannelId, (v) => { gData.ticket.panelChannelId = v; });
        setId(g.ticketPanelMessageId, (v) => { gData.ticket.panelMessageId = v; });
        setId(g.ticketPurchaseCategoryId ?? g.ticketOrderCategoryId, (v) => { gData.ticket.purchaseCategoryId = v; });
        setId(g.ticketReportCategoryId, (v) => { gData.ticket.reportCategoryId = v; });
        setId(g.ticketQuestionCategoryId ?? g.ticketAskCategoryId, (v) => { gData.ticket.questionCategoryId = v; });
        setId(g.ticketMemberRoleId, (v) => { gData.ticket.memberRoleId = v; });
        setId(g.purchaseLogChannelId, (v) => { gData.ticket.purchaseLogChannelId = v; });

        if (typeof g.ticketTitle === 'string' && g.ticketTitle.trim()) {
          gData.ticket.panelTitle = g.ticketTitle.trim().slice(0, 120);
          summary.updatedGuildFieldsCount += 1;
        }
        if (typeof g.ticketDescription === 'string' && g.ticketDescription.trim()) {
          let desc = g.ticketDescription.trim();
          const footerMarker = '\n-# ';
          const markerIdx = desc.lastIndexOf(footerMarker);
          if (markerIdx >= 0) {
            const extractedFooter = desc.slice(markerIdx + footerMarker.length).trim().slice(0, 150);
            desc = desc.slice(0, markerIdx).trim();
            if (extractedFooter) gData.ticket.panelFooter = extractedFooter;
          }
          gData.ticket.panelDescription = desc.slice(0, 1800);
          summary.updatedGuildFieldsCount += 1;
        }
        if (typeof g.ticketFooter === 'string') {
          gData.ticket.panelFooter = g.ticketFooter.trim().slice(0, 150);
          summary.updatedGuildFieldsCount += 1;
        }

        // Nested ticket object if present
        if (g.ticket && typeof g.ticket === 'object') {
          const tObj = g.ticket as Record<string, unknown>;
          setId(tObj.panelChannelId, (v) => { gData.ticket.panelChannelId = v; });
          setId(tObj.panelMessageId, (v) => { gData.ticket.panelMessageId = v; });
          setId(tObj.purchaseCategoryId, (v) => { gData.ticket.purchaseCategoryId = v; });
          setId(tObj.reportCategoryId, (v) => { gData.ticket.reportCategoryId = v; });
          setId(tObj.questionCategoryId, (v) => { gData.ticket.questionCategoryId = v; });
          setId(tObj.memberRoleId, (v) => { gData.ticket.memberRoleId = v; });
          setId(tObj.purchaseLogChannelId, (v) => { gData.ticket.purchaseLogChannelId = v; });
          if (typeof tObj.panelTitle === 'string' && tObj.panelTitle.trim()) {
            gData.ticket.panelTitle = tObj.panelTitle.trim().slice(0, 120);
          }
          if (typeof tObj.panelDescription === 'string' && tObj.panelDescription.trim()) {
            gData.ticket.panelDescription = tObj.panelDescription.trim().slice(0, 1800);
          }
          if (typeof tObj.panelFooter === 'string') {
            gData.ticket.panelFooter = tObj.panelFooter.trim().slice(0, 150);
          }
        }

        // Moderation config
        if (g.moderationConfig && typeof g.moderationConfig === 'object') {
          const mc = g.moderationConfig as Record<string, unknown>;
          if (typeof mc.antiSpam === 'boolean') gData.autoMod.antiSpam = mc.antiSpam;
          if (typeof mc.antiLink === 'boolean') gData.autoMod.antiLink = mc.antiLink;
          if (typeof mc.antiMention === 'boolean') gData.autoMod.mentionSpam = mc.antiMention;
          if (typeof mc.antiInvite === 'boolean') gData.autoMod.inviteFilter = mc.antiInvite;
          summary.updatedGuildFieldsCount += 1;
        }

        // Used ticket codes
        if (Array.isArray(g.usedTicketCodes)) {
          const mergedCodes = new Set(gData.usedTicketCodes);
          for (const c of g.usedTicketCodes.slice(0, 500)) {
            if (typeof c === 'string' && /^[A-Z0-9_-]{2,20}$/i.test(c.trim())) {
              mergedCodes.add(c.trim().toUpperCase());
            }
          }
          gData.usedTicketCodes = Array.from(mergedCodes);
          summary.updatedGuildFieldsCount += 1;
        }

        // Verification members map
        if (g.verificationMembers && typeof g.verificationMembers === 'object') {
          for (const [uid, recRaw] of Object.entries(g.verificationMembers as Record<string, unknown>).slice(0, 2000)) {
            if (!isSnowflake(uid) || !recRaw || typeof recRaw !== 'object') continue;
            const rec = recRaw as Record<string, unknown>;
            const chosenName = typeof rec.name === 'string' ? rec.name.trim().slice(0, 32) : '';
            if (!chosenName) continue;
            const verifiedAt = typeof rec.verifiedAt === 'string' ? Date.parse(rec.verifiedAt) || Date.now() : Date.now();
            const leftAt = typeof rec.leftAt === 'string' ? Date.parse(rec.leftAt) || null : null;
            gData.verifyRecords[uid] = {
              userId: uid,
              chosenName,
              verifiedAt,
              lastNameChangeAt: verifiedAt,
              leftAt,
            };
          }
          summary.updatedGuildFieldsCount += 1;
        }

        // Moderation cases
        if (Array.isArray(g.moderationCases)) {
          const validModActions = new Set(['warn', 'timeout', 'untimeout', 'kick', 'ban', 'unban', 'automod']);
          for (const item of g.moderationCases.slice(0, 500)) {
            if (!item || typeof item !== 'object') continue;
            const c = item as Record<string, unknown>;
            const caseNumber = typeof c.caseId === 'number' ? c.caseId : Number(c.caseNumber);
            if (!Number.isFinite(caseNumber) || caseNumber <= 0) continue;
            if (gData.modCases.some((existing) => existing.caseNumber === caseNumber)) continue;
            const rawAction = typeof c.action === 'string' ? c.action.trim().toLowerCase() : 'warn';
            const action = (validModActions.has(rawAction) ? rawAction : 'warn') as
              | 'warn'
              | 'timeout'
              | 'untimeout'
              | 'kick'
              | 'ban'
              | 'unban'
              | 'automod';
            const targetId = typeof c.targetId === 'string' && isSnowflake(c.targetId) ? c.targetId.trim() : '';
            const moderatorId = typeof c.moderatorId === 'string' && isSnowflake(c.moderatorId) ? c.moderatorId.trim() : '';
            const timestamp = typeof c.createdAt === 'string' ? Date.parse(c.createdAt) || Date.now() : Date.now();
            gData.modCases.push({
              caseNumber,
              action,
              targetId,
              targetTag: targetId ? `<@${targetId}>` : 'Unknown',
              moderatorId,
              moderatorTag: moderatorId ? `<@${moderatorId}>` : 'Guard Sistem Linux Store',
              reason: typeof c.reason === 'string' ? c.reason.trim().slice(0, 500) : '-',
              timestamp,
            });
          }
          gData.modCases.sort((a, b) => b.caseNumber - a.caseNumber);
          summary.updatedGuildFieldsCount += 1;
        }

        // Payment transactions -> invoices
        if (g.paymentTransactions && typeof g.paymentTransactions === 'object') {
          for (const [txId, rawTx] of Object.entries(g.paymentTransactions as Record<string, unknown>).slice(0, 500)) {
            if (!rawTx || typeof rawTx !== 'object') continue;
            const tx = rawTx as Record<string, unknown>;
            const id = (typeof tx.transactionId === 'string' ? tx.transactionId : txId).trim().slice(0, 64);
            if (!id || gData.invoices.some((inv) => inv.id === id)) continue;
            const rawStatus = typeof tx.paymentStatus === 'string' ? tx.paymentStatus.trim().toLowerCase() : 'unpaid';
            const status = (['unpaid', 'pending', 'paid', 'denied'].includes(rawStatus)
              ? rawStatus
              : 'unpaid') as 'unpaid' | 'pending' | 'paid' | 'denied';
            const createdAt = typeof tx.createdAt === 'string' ? Date.parse(tx.createdAt) || Date.now() : Date.now();
            const updatedAtStr =
              (typeof tx.approvedAt === 'string' && tx.approvedAt) ||
              (typeof tx.proofSubmittedAt === 'string' && tx.proofSubmittedAt) ||
              (typeof tx.createdAt === 'string' && tx.createdAt) ||
              '';
            const updatedAt = updatedAtStr ? Date.parse(updatedAtStr) || createdAt : createdAt;
            gData.invoices.push({
              id,
              ticketCode: typeof tx.ticketNumber === 'string' ? tx.ticketNumber.trim().slice(0, 20) : '0000',
              channelId: typeof tx.ticketChannelId === 'string' && isSnowflake(tx.ticketChannelId) ? tx.ticketChannelId.trim() : '',
              invoiceMessageId: typeof tx.discordPaymentMessageId === 'string' ? tx.discordPaymentMessageId.trim() : '',
              reviewMessageId: typeof tx.reviewMessageId === 'string' ? tx.reviewMessageId.trim() : null,
              buyerId: typeof tx.buyerUserId === 'string' && isSnowflake(tx.buyerUserId) ? tx.buyerUserId.trim() : null,
              submittedById: typeof tx.buyerUserId === 'string' && isSnowflake(tx.buyerUserId) ? tx.buyerUserId.trim() : null,
              product: typeof tx.productName === 'string' ? tx.productName.trim().slice(0, 120) : 'Produk',
              amount: typeof tx.amount === 'number' && Number.isFinite(tx.amount) ? Math.max(0, Math.round(tx.amount)) : 0,
              proofUrl: null,
              status,
              createdAt,
              updatedAt,
            });
          }
          gData.invoices.sort((a, b) => b.updatedAt - a.updatedAt);
          summary.updatedGuildFieldsCount += 1;
        }
      }
    }

    saveStore(store);
    return summary;
  }

  // 2. .env / KEY=VALUE format
  const lines = trimmed.split(/\r?\n/);
  const looksLikeEnv =
    lowerName.includes('.env') ||
    lines.some((l) => /^[A-Z0-9_]{3,}=/.test(l.trim()));

  if (looksLikeEnv) {
    const summary: ImportSummary = {
      format: 'env',
      updatedSettingsCount: 0,
      updatedGuildFieldsCount: 0,
      upsertedCommandsCount: 0,
      upsertedRespondersCount: 0,
      skippedSecretKeys: [],
      warnings: [],
    };
    const pairs: Record<string, string> = {};
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eqIdx = line.indexOf('=');
      if (eqIdx <= 0) continue;
      const key = line.slice(0, eqIdx).trim();
      let val = line.slice(eqIdx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (SECRET_KEY_PATTERN.test(key)) {
        summary.skippedSecretKeys.push(key);
        continue;
      }
      pairs[key] = val;
    }

    applyNonSecretEnvPairs(pairs, store, primaryGuildId, summary);
    saveStore(store);
    return summary;
  }

  // 3. Declarative Vienna Script (.txt / .md)
  // Supports:
  // set: key = value
  // !trigger | deskripsi | balasan
  // auto: kata_kunci | contains/exact/startsWith | balasan
  const summary: ImportSummary = {
    format: 'command_script',
    updatedSettingsCount: 0,
    updatedGuildFieldsCount: 0,
    upsertedCommandsCount: 0,
    upsertedRespondersCount: 0,
    skippedSecretKeys: [],
    warnings: [],
  };

  for (const rawLine of lines.slice(0, 150)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith('//')) continue;

    if (line.toLowerCase().startsWith('set:')) {
      const rest = line.slice(4).trim();
      const eqIdx = rest.indexOf('=');
      if (eqIdx > 0) {
        const key = rest.slice(0, eqIdx).trim();
        const val = rest.slice(eqIdx + 1).trim();
        applyScriptSettingDirective(key, val, store, primaryGuildId, summary);
      }
      continue;
    }

    if (line.toLowerCase().startsWith('auto:')) {
      const rest = line.slice(5).trim();
      const parts = rest.split('|').map((p) => p.trim());
      if (parts.length >= 2) {
        const keyword = parts[0];
        const maybeMode = parts.length >= 3 ? parts[1] : 'contains';
        const reply = parts.length >= 3 ? parts.slice(2).join(' | ') : parts[1];
        upsertResponder(
          store,
          {
            keyword,
            matchType: VALID_MATCH_TYPES.includes(maybeMode as MatchType)
              ? (maybeMode as MatchType)
              : 'contains',
            reply,
          },
          summary
        );
      }
      continue;
    }

    const parts = line.split('|').map((p) => p.trim());
    if (parts.length >= 2) {
      const trigger = parts[0];
      const description = parts.length >= 3 ? parts[1] : 'Imported command';
      const response = parts.length >= 3 ? parts.slice(2).join(' | ') : parts[1];
      upsertCommand(store, { trigger, description, response, isEmbed: true }, summary);
      continue;
    }

    const eqIdx = line.indexOf('=');
    if (eqIdx > 0) {
      const trigger = line.slice(0, eqIdx).trim();
      const response = line.slice(eqIdx + 1).trim();
      upsertCommand(store, { trigger, description: 'Imported command', response, isEmbed: true }, summary);
    }
  }

  if (
    summary.updatedSettingsCount === 0 &&
    summary.updatedGuildFieldsCount === 0 &&
    summary.upsertedCommandsCount === 0 &&
    summary.upsertedRespondersCount === 0
  ) {
    throw new Error(
      'Tidak ada baris update yang dikenali. Gunakan format JSON, .env, `set: key = value`, atau `!trigger | deskripsi | balasan`.'
    );
  }

  saveStore(store);
  return summary;
}

export function buildExportBundle(store: PersistedStore, primaryGuildId: string) {
  const gData = primaryGuildId ? ensureGuildData(store, primaryGuildId) : null;
  return {
    exportedAt: new Date().toISOString(),
    settings: store.settings,
    commands: store.commands,
    autoResponders: store.autoResponders,
    guildConfig: gData
      ? {
          guildId: gData.guildId,
          applicationId: gData.applicationId,
          adminRoleId: gData.adminRoleId,
          modRoleId: gData.modRoleId,
          modLogChannelId: gData.modLogChannelId,
          orderChannelId: gData.orderChannelId,
          welcomeChannelId: gData.welcomeChannelId,
          welcomeTitle: gData.welcomeTitle,
          welcomeDescription: gData.welcomeDescription,
          inviterTemplate: gData.inviterTemplate,
          verifyChannelId: gData.verify.channelId,
          verifyRoleId: gData.verify.verifyRoleId,
          resetRoleId: gData.verify.resetRoleId,
          ticketPanelChannelId: gData.ticket.panelChannelId,
          ticketPanelTitle: gData.ticket.panelTitle,
          ticketPanelDescription: gData.ticket.panelDescription,
          ticketPanelFooter: gData.ticket.panelFooter ?? '',
          purchaseLogChannelId: gData.ticket.purchaseLogChannelId,
          welcomeBackgroundUrl: gData.welcomeBackgroundUrl,
          verifyBannerUrl: gData.verifyBannerUrl,
          ticketBannerUrl: gData.ticketBannerUrl,
          qrisImageUrl: gData.qrisImageUrl,
          paymentLogImageUrl: gData.paymentLogImageUrl,
          autoMod: gData.autoMod,
        }
      : null,
    products: gData ? gData.products : [],
  };
}
