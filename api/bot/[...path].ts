import type { IncomingMessage, ServerResponse } from 'node:http';

interface VercelReq extends IncomingMessage {
  query?: Record<string, string | string[] | undefined>;
  body?: unknown;
}

function getRawPath(req: VercelReq): string {
  const queryPath = req.query?.path;
  if (Array.isArray(queryPath)) return queryPath.join('/');
  if (typeof queryPath === 'string') return queryPath;
  const reqUrl = req.url ?? '';
  const match = reqUrl.match(/^\/api\/bot\/([^?]*)/);
  return match ? match[1] : '';
}

async function readRawBody(req: VercelReq): Promise<Buffer | undefined> {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'string') return Buffer.from(req.body, 'utf8');
    if (Buffer.isBuffer(req.body)) return req.body;
    return Buffer.from(JSON.stringify(req.body), 'utf8');
  }
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
    if (Buffer.concat(chunks).length > 10 * 1024 * 1024) {
      throw new Error('Ukuran body melebihi batas 10 MB.');
    }
  }
  return chunks.length > 0 ? Buffer.concat(chunks) : undefined;
}

export default async function handler(req: VercelReq, res: ServerResponse): Promise<void> {
  const aiStudioUrl = (process.env.AISTUDIO_URL ?? '').trim().replace(/\/$/, '');
  const syncSecret = (process.env.VERCEL_SYNC_SECRET ?? '').trim();

  if (!aiStudioUrl) {
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(
      JSON.stringify({
        error: 'AISTUDIO_URL belum dikonfigurasi di Vercel Environment Variables.',
      })
    );
    return;
  }

  let parsedUpstream: URL;
  try {
    parsedUpstream = new URL(aiStudioUrl);
    if (parsedUpstream.protocol !== 'https:' && parsedUpstream.protocol !== 'http:') {
      throw new Error('Invalid protocol');
    }
  } catch {
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: 'Format AISTUDIO_URL di Vercel tidak valid.' }));
    return;
  }

  const subPath = getRawPath(req).replace(/^\/+/, '');
  const queryStart = (req.url ?? '').indexOf('?');
  const rawQuery = queryStart >= 0 ? (req.url ?? '').slice(queryStart) : '';
  const targetUrl = `${parsedUpstream.origin}/api/bot/${subPath}${rawQuery}`;

  const method = (req.method ?? 'GET').toUpperCase();
  const forwardHeaders: Record<string, string> = {};
  if (typeof req.headers['content-type'] === 'string') {
    forwardHeaders['Content-Type'] = req.headers['content-type'];
  }
  if (syncSecret) {
    forwardHeaders['x-vienna-sync-secret'] = syncSecret;
  }

  try {
    const body = method !== 'GET' && method !== 'HEAD' ? await readRawBody(req) : undefined;
    const upstreamRes = await fetch(targetUrl, {
      method,
      headers: forwardHeaders,
      body: body ? new Uint8Array(body) : undefined,
      redirect: 'manual',
      signal: AbortSignal.timeout(12000),
    });

    if (upstreamRes.status >= 300 && upstreamRes.status < 400) {
      const location = upstreamRes.headers.get('location') ?? '';
      const isCookieCheck = location.includes('__cookie_check');
      res.statusCode = 502;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(
        JSON.stringify({
          error: isCookieCheck
            ? 'AISTUDIO_URL mengarah ke preview privat AI Studio (halaman cookie-check/login). Gunakan URL publik hasil Publish atau hosting backend (Cloud Run / Railway / Render / VPS), lalu Redeploy Vercel.'
            : `AISTUDIO_URL mengalihkan permintaan (HTTP ${upstreamRes.status}) ke ${location || 'lokasi lain'}. Pastikan URL menunjuk langsung ke server backend bot publik.`,
        })
      );
      return;
    }

    res.statusCode = upstreamRes.status;
    const contentType = upstreamRes.headers.get('content-type');
    if (contentType) {
      res.setHeader('Content-Type', contentType);
    }
    const cacheControl = upstreamRes.headers.get('cache-control');
    if (cacheControl) {
      res.setHeader('Cache-Control', cacheControl);
    }
    const buf = Buffer.from(await upstreamRes.arrayBuffer());
    res.end(buf);
  } catch (err) {
    res.statusCode = 502;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(
      JSON.stringify({
        error:
          err instanceof Error
            ? `Gagal terhubung ke server AI Studio: ${err.message}`
            : 'Gagal meneruskan permintaan ke AI Studio.',
      })
    );
  }
}
