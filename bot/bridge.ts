import crypto from 'node:crypto';
import { applyDeclarativeUpdate, buildExportBundle } from './importer.ts';
import type { ImportSummary } from './importer.ts';
import { ensureGuildData, saveStore } from './store.ts';
import type { PersistedStore } from './store.ts';
import { isSafeHttpsUrl } from './utils.ts';
import type { LogCategory, VercelBridgeConfig, VercelBridgeStatus } from '../src/types.ts';

const DEFAULT_AISTUDIO_URL =
  'https://ais-dev-4aqd6are4wia4aprues5xa-192733201438.asia-northeast1.run.app';
const DEFAULT_VERCEL_APP_URL = 'https://dashboard-linux-guard.vercel.app';

export function ensureBridgeConfig(store: PersistedStore): VercelBridgeConfig {
  if (!store.bridgeConfig) {
    store.bridgeConfig = {
      enabled: true,
      vercelAppUrl: (process.env.VERCEL_APP_URL ?? '').trim() || DEFAULT_VERCEL_APP_URL,
      deployHookUrl: (process.env.VERCEL_DEPLOY_HOOK_URL ?? '').trim(),
      autoSyncOnChange: true,
      syncSecret: '',
      lastSyncAt: null,
      lastSyncDirection: null,
      lastSyncStatus: null,
      lastSyncMessage: null,
    };
  } else if (!store.bridgeConfig.vercelAppUrl) {
    store.bridgeConfig.vercelAppUrl = (process.env.VERCEL_APP_URL ?? '').trim() || DEFAULT_VERCEL_APP_URL;
  }
  return store.bridgeConfig;
}

export function getEffectiveSyncSecret(store: PersistedStore): string {
  const envSecret = (process.env.VERCEL_SYNC_SECRET ?? '').trim();
  if (envSecret) return envSecret;
  return (store.bridgeConfig?.syncSecret ?? '').trim();
}

export function getSecretSource(store: PersistedStore): 'env' | 'store' | 'none' {
  if ((process.env.VERCEL_SYNC_SECRET ?? '').trim()) return 'env';
  if ((store.bridgeConfig?.syncSecret ?? '').trim()) return 'store';
  return 'none';
}

export function maskSecretHint(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length <= 4) return '••••';
  return `••••${trimmed.slice(-4)}`;
}

export function verifyBridgeSecret(provided: string | undefined, expected: string): boolean {
  const a = (provided ?? '').trim();
  const b = expected.trim();
  if (!a || !b) return false;
  const digestA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const digestB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

export function resolveAiStudioPublicUrl(reqOrigin?: string): string {
  const envAppUrl = (process.env.APP_URL ?? '').trim();
  if (envAppUrl) {
    try {
      const parsed = new URL(envAppUrl);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.origin;
      }
    } catch {
      // Fall back below
    }
  }
  if (reqOrigin) {
    try {
      const parsed = new URL(reqOrigin);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.origin;
      }
    } catch {
      // Fall back below
    }
  }
  return DEFAULT_AISTUDIO_URL;
}

export function sanitizeBridgeStatus(store: PersistedStore, reqOrigin?: string): VercelBridgeStatus {
  const cfg = ensureBridgeConfig(store);
  const envVercelUrl = (process.env.VERCEL_APP_URL ?? '').trim();
  const envDeployHook = (process.env.VERCEL_DEPLOY_HOOK_URL ?? '').trim();
  const effectiveVercelUrl = cfg.vercelAppUrl || envVercelUrl;
  const effectiveDeployHook = cfg.deployHookUrl || envDeployHook;
  const secret = getEffectiveSyncSecret(store);

  return {
    enabled: cfg.enabled,
    vercelAppUrl: effectiveVercelUrl,
    hasDeployHook: Boolean(effectiveDeployHook),
    deployHookHint: maskSecretHint(effectiveDeployHook),
    autoSyncOnChange: cfg.autoSyncOnChange,
    hasSyncSecret: Boolean(secret),
    syncSecretHint: maskSecretHint(secret),
    secretSource: getSecretSource(store),
    aiStudioUrl: resolveAiStudioPublicUrl(reqOrigin),
    lastSyncAt: cfg.lastSyncAt,
    lastSyncDirection: cfg.lastSyncDirection,
    lastSyncStatus: cfg.lastSyncStatus,
    lastSyncMessage: cfg.lastSyncMessage,
  };
}

export function buildBridgeSnapshot(store: PersistedStore, primaryGuildId: string) {
  const bundle = buildExportBundle(store, primaryGuildId);
  const gData = primaryGuildId ? ensureGuildData(store, primaryGuildId) : null;
  return {
    source: 'aistudio' as const,
    schemaVersion: 1,
    ...bundle,
    stats: gData
      ? {
          activeTicketsCount: gData.activeTickets.length,
          invoicesCount: gData.invoices.length,
          productsCount: gData.products.length,
        }
      : null,
  };
}

function recordBridgeOutcome(
  store: PersistedStore,
  direction: 'push' | 'pull' | 'deploy' | 'test',
  status: 'ok' | 'error',
  message: string
): void {
  const cfg = ensureBridgeConfig(store);
  cfg.lastSyncAt = Date.now();
  cfg.lastSyncDirection = direction;
  cfg.lastSyncStatus = status;
  cfg.lastSyncMessage = message.slice(0, 240);
  saveStore(store);
}

export async function testVercelConnection(
  store: PersistedStore,
  pushLog?: (type: LogCategory, summary: string, detail: string) => void
): Promise<{ ok: boolean; latencyMs?: number; remote?: Record<string, unknown>; error?: string }> {
  const cfg = ensureBridgeConfig(store);
  const rawUrl = cfg.vercelAppUrl || (process.env.VERCEL_APP_URL ?? '').trim();
  const parsed = isSafeHttpsUrl(rawUrl);
  if (!parsed) {
    const err = 'URL Vercel harus berupa tautan HTTPS publik yang valid (contoh: https://vienna-bot.vercel.app).';
    recordBridgeOutcome(store, 'test', 'error', err);
    return { ok: false, error: err };
  }

  const secret = getEffectiveSyncSecret(store);
  const targetUrl = `${parsed.origin}/api/aistudio-sync?action=ping`;
  const started = Date.now();

  try {
    const res = await fetch(targetUrl, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        ...(secret ? { 'x-vienna-sync-secret': secret } : {}),
      },
      signal: AbortSignal.timeout(8000),
    });
    const latencyMs = Date.now() - started;
    const text = await res.text();
    let remote: Record<string, unknown> = {};
    try {
      remote = JSON.parse(text) as Record<string, unknown>;
    } catch {
      remote = { rawStatus: res.status };
    }

    if (!res.ok) {
      const errMsg =
        typeof remote.error === 'string'
          ? remote.error
          : `Endpoint Vercel mengembalikan HTTP ${res.status}.`;
      recordBridgeOutcome(store, 'test', 'error', errMsg);
      pushLog?.('error', 'Uji koneksi Vercel gagal', errMsg);
      return { ok: false, latencyMs, remote, error: errMsg };
    }

    const msg = `Terhubung ke ${parsed.origin} (${latencyMs} ms)`;
    recordBridgeOutcome(store, 'test', 'ok', msg);
    pushLog?.('system', 'Koneksi dua arah AI Studio ↔ Vercel aktif', msg);
    return { ok: true, latencyMs, remote };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Gagal menghubungi deployment Vercel.';
    recordBridgeOutcome(store, 'test', 'error', errMsg);
    pushLog?.('error', 'Uji koneksi Vercel gagal', errMsg);
    return { ok: false, error: errMsg };
  }
}

export async function pushToVercel(
  store: PersistedStore,
  primaryGuildId: string,
  pushLog?: (type: LogCategory, summary: string, detail: string) => void
): Promise<{ ok: boolean; remote?: Record<string, unknown>; error?: string }> {
  const cfg = ensureBridgeConfig(store);
  const rawUrl = cfg.vercelAppUrl || (process.env.VERCEL_APP_URL ?? '').trim();
  const parsed = isSafeHttpsUrl(rawUrl);
  if (!parsed) {
    const err = 'URL Vercel belum diisi atau bukan HTTPS publik yang valid.';
    recordBridgeOutcome(store, 'push', 'error', err);
    return { ok: false, error: err };
  }

  const secret = getEffectiveSyncSecret(store);
  if (!secret) {
    const err = 'Buat Sync Secret terlebih dahulu sebelum mengirim snapshot ke Vercel.';
    recordBridgeOutcome(store, 'push', 'error', err);
    return { ok: false, error: err };
  }

  const snapshot = buildBridgeSnapshot(store, primaryGuildId);
  const targetUrl = `${parsed.origin}/api/aistudio-sync`;

  try {
    const res = await fetch(targetUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-vienna-sync-secret': secret,
      },
      body: JSON.stringify({
        action: 'push_from_aistudio',
        snapshot,
      }),
      signal: AbortSignal.timeout(8000),
    });

    const remote = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const errMsg =
        typeof remote.error === 'string'
          ? remote.error
          : `Push ke Vercel ditolak (HTTP ${res.status}).`;
      recordBridgeOutcome(store, 'push', 'error', errMsg);
      pushLog?.('error', 'Sync AI Studio → Vercel gagal', errMsg);
      return { ok: false, remote, error: errMsg };
    }

    const msg = `Snapshot dikirim ke ${parsed.origin} (${new Date().toLocaleTimeString('id-ID')})`;
    recordBridgeOutcome(store, 'push', 'ok', msg);
    pushLog?.('system', 'Sync AI Studio → Vercel berhasil', parsed.origin);
    return { ok: true, remote };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Gagal mengirim snapshot ke Vercel.';
    recordBridgeOutcome(store, 'push', 'error', errMsg);
    pushLog?.('error', 'Sync AI Studio → Vercel gagal', errMsg);
    return { ok: false, error: errMsg };
  }
}

export async function pullFromVercel(
  store: PersistedStore,
  primaryGuildId: string,
  pushLog?: (type: LogCategory, summary: string, detail: string) => void
): Promise<{ ok: boolean; summary?: ImportSummary; error?: string }> {
  const cfg = ensureBridgeConfig(store);
  const rawUrl = cfg.vercelAppUrl || (process.env.VERCEL_APP_URL ?? '').trim();
  const parsed = isSafeHttpsUrl(rawUrl);
  if (!parsed) {
    const err = 'URL Vercel belum diisi atau bukan HTTPS publik yang valid.';
    recordBridgeOutcome(store, 'pull', 'error', err);
    return { ok: false, error: err };
  }

  const secret = getEffectiveSyncSecret(store);
  if (!secret) {
    const err = 'Buat Sync Secret terlebih dahulu sebelum menarik konfigurasi dari Vercel.';
    recordBridgeOutcome(store, 'pull', 'error', err);
    return { ok: false, error: err };
  }

  const targetUrl = `${parsed.origin}/api/aistudio-sync?action=snapshot`;

  try {
    const res = await fetch(targetUrl, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'x-vienna-sync-secret': secret,
      },
      signal: AbortSignal.timeout(8000),
    });

    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const errMsg =
        typeof data.error === 'string'
          ? data.error
          : `Pull dari Vercel gagal (HTTP ${res.status}).`;
      recordBridgeOutcome(store, 'pull', 'error', errMsg);
      pushLog?.('error', 'Sync Vercel → AI Studio gagal', errMsg);
      return { ok: false, error: errMsg };
    }

    const candidate = data.snapshot && typeof data.snapshot === 'object' ? data.snapshot : data;
    if (!candidate || typeof candidate !== 'object' || Object.keys(candidate as object).length === 0) {
      const msg = 'Vercel belum memiliki snapshot perubahan untuk ditarik.';
      recordBridgeOutcome(store, 'pull', 'ok', msg);
      return { ok: true };
    }

    const summary = applyDeclarativeUpdate(
      'vercel-sync.json',
      JSON.stringify(candidate),
      store,
      primaryGuildId
    );
    const msg = `Ditarik dari ${parsed.origin}: ${summary.updatedSettingsCount} setting, ${summary.updatedGuildFieldsCount} field server`;
    recordBridgeOutcome(store, 'pull', 'ok', msg);
    pushLog?.('system', 'Sync Vercel → AI Studio berhasil', msg);
    return { ok: true, summary };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Gagal menarik snapshot dari Vercel.';
    recordBridgeOutcome(store, 'pull', 'error', errMsg);
    pushLog?.('error', 'Sync Vercel → AI Studio gagal', errMsg);
    return { ok: false, error: errMsg };
  }
}

export async function triggerVercelDeployHook(
  store: PersistedStore,
  pushLog?: (type: LogCategory, summary: string, detail: string) => void
): Promise<{ ok: boolean; job?: Record<string, unknown>; error?: string }> {
  const cfg = ensureBridgeConfig(store);
  const hookUrl = cfg.deployHookUrl || (process.env.VERCEL_DEPLOY_HOOK_URL ?? '').trim();
  const parsed = isSafeHttpsUrl(hookUrl);
  if (!parsed) {
    const err = 'Vercel Deploy Hook URL belum diisi atau bukan HTTPS publik yang valid.';
    recordBridgeOutcome(store, 'deploy', 'error', err);
    return { ok: false, error: err };
  }

  try {
    const res = await fetch(parsed.toString(), {
      method: 'POST',
      signal: AbortSignal.timeout(8000),
    });
    const job = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const errMsg = `Deploy hook gagal dipicu (HTTP ${res.status}).`;
      recordBridgeOutcome(store, 'deploy', 'error', errMsg);
      pushLog?.('error', 'Trigger Deploy Vercel gagal', errMsg);
      return { ok: false, error: errMsg };
    }

    const msg = 'Deploy ulang Vercel berhasil dipicu.';
    recordBridgeOutcome(store, 'deploy', 'ok', msg);
    pushLog?.('system', 'Deploy Vercel dipicu dari dashboard', parsed.hostname);
    return { ok: true, job };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Gagal menghubungi Vercel Deploy Hook.';
    recordBridgeOutcome(store, 'deploy', 'error', errMsg);
    pushLog?.('error', 'Trigger Deploy Vercel gagal', errMsg);
    return { ok: false, error: errMsg };
  }
}
