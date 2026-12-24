import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

interface VercelReq extends IncomingMessage {
  query?: Record<string, string | string[] | undefined>;
  body?: unknown;
}

interface VercelRes extends ServerResponse {
  status?: (code: number) => VercelRes;
  json?: (data: unknown) => void;
}

interface MemoryState {
  lastSnapshot: Record<string, unknown> | null;
  lastSyncedAt: string | null;
  lastSource: 'aistudio' | 'vercel' | null;
}

const memoryState: MemoryState = {
  lastSnapshot: null,
  lastSyncedAt: null,
  lastSource: null,
};

function sendJson(res: VercelRes, statusCode: number, data: unknown): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(data));
}

function verifySecret(provided: string | undefined, expected: string): boolean {
  const a = (provided ?? '').trim();
  const b = expected.trim();
  if (!a || !b) return false;
  const da = crypto.createHash('sha256').update(a, 'utf8').digest();
  const db = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(da, db);
}

function getHeader(req: VercelReq, name: string): string {
  const raw = req.headers[name.toLowerCase()];
  if (Array.isArray(raw)) return raw[0] ?? '';
  return raw ?? '';
}

async function readJsonBody(req: VercelReq): Promise<Record<string, unknown>> {
  if (req.body && typeof req.body === 'object') {
    return req.body as Record<string, unknown>;
  }
  if (typeof req.body === 'string' && req.body.trim()) {
    try {
      return JSON.parse(req.body) as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
    if (Buffer.concat(chunks).length > 512_000) {
      throw new Error('Payload terlalu besar.');
    }
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return {};
  }
}

export default async function handler(req: VercelReq, res: VercelRes): Promise<void> {
  const expectedSecret = (process.env.VERCEL_SYNC_SECRET ?? '').trim();
  const aiStudioUrl = (process.env.AISTUDIO_URL ?? '').trim().replace(/\/$/, '');
  const method = (req.method ?? 'GET').toUpperCase();

  if (method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  const providedSecret = getHeader(req, 'x-vienna-sync-secret');
  const rawAction = req.query?.action;
  const action = (Array.isArray(rawAction) ? rawAction[0] : rawAction) ?? 'ping';

  if (method === 'GET') {
    if (action === 'snapshot') {
      if (!expectedSecret || !verifySecret(providedSecret, expectedSecret)) {
        sendJson(res, 401, { error: 'VERCEL_SYNC_SECRET tidak cocok atau belum diatur di Vercel.' });
        return;
      }
      if (!memoryState.lastSnapshot && aiStudioUrl) {
        try {
          const upstream = await fetch(`${aiStudioUrl}/api/bridge/webhook?action=snapshot`, {
            headers: { 'x-vienna-sync-secret': expectedSecret },
            signal: AbortSignal.timeout(7000),
          });
          if (upstream.ok) {
            const upstreamData = (await upstream.json()) as Record<string, unknown>;
            if (upstreamData.snapshot && typeof upstreamData.snapshot === 'object') {
              memoryState.lastSnapshot = upstreamData.snapshot as Record<string, unknown>;
              memoryState.lastSyncedAt = new Date().toISOString();
              memoryState.lastSource = 'aistudio';
            }
          }
        } catch {
          // Return cached snapshot if AI Studio unreachable
        }
      }
      sendJson(res, 200, {
        ok: true,
        source: 'vercel',
        snapshot: memoryState.lastSnapshot,
        lastSyncedAt: memoryState.lastSyncedAt,
      });
      return;
    }

    const authenticated = expectedSecret ? verifySecret(providedSecret, expectedSecret) : false;
    sendJson(res, 200, {
      ok: true,
      platform: 'vercel',
      aiStudioConfigured: Boolean(aiStudioUrl),
      secretConfigured: Boolean(expectedSecret),
      secretMatched: authenticated,
      hasCachedSnapshot: Boolean(memoryState.lastSnapshot),
      lastSyncedAt: memoryState.lastSyncedAt,
      lastSource: memoryState.lastSource,
    });
    return;
  }

  if (method === 'POST') {
    const body = await readJsonBody(req);
    const bodyAction = typeof body.action === 'string' ? body.action : '';

    // 1. Incoming push from AI Studio -> Vercel
    if (bodyAction === 'push_from_aistudio' || body.snapshot) {
      if (!expectedSecret || !verifySecret(providedSecret, expectedSecret)) {
        sendJson(res, 401, { error: 'VERCEL_SYNC_SECRET tidak cocok atau belum diatur di Vercel.' });
        return;
      }
      const snapshot =
        body.snapshot && typeof body.snapshot === 'object'
          ? (body.snapshot as Record<string, unknown>)
          : body;
      memoryState.lastSnapshot = snapshot;
      memoryState.lastSyncedAt = new Date().toISOString();
      memoryState.lastSource = 'aistudio';
      sendJson(res, 200, {
        ok: true,
        receivedAt: memoryState.lastSyncedAt,
      });
      return;
    }

    // 2. Outgoing push/command from Vercel dashboard -> AI Studio
    if (!aiStudioUrl || !expectedSecret) {
      sendJson(res, 400, {
        error: 'AISTUDIO_URL dan VERCEL_SYNC_SECRET wajib diatur di Vercel Environment Variables.',
      });
      return;
    }

    const targetSnapshot =
      body.update && typeof body.update === 'object'
        ? body.update
        : memoryState.lastSnapshot;
    const upstreamRes = await fetch(`${aiStudioUrl}/api/bridge/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-vienna-sync-secret': expectedSecret,
      },
      body: JSON.stringify({
        action: bodyAction || 'push_to_aistudio',
        snapshot: targetSnapshot,
      }),
      signal: AbortSignal.timeout(8000),
    });
    const upstreamJson = await upstreamRes.json().catch(() => ({}));
    sendJson(res, upstreamRes.status, upstreamJson);
    return;
  }

  sendJson(res, 405, { error: 'Method tidak didukung.' });
}
