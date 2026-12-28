import type { IncomingMessage, ServerResponse } from 'node:http';

interface VercelReq extends IncomingMessage {
  query?: Record<string, string | string[] | undefined>;
  body?: unknown;
}

function toSingleString(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value.join('/');
  return typeof value === 'string' ? value : '';
}

function buildTargetPathAndQuery(req: VercelReq): { prefix: 'bot' | 'bridge'; subPath: string; queryString: string } {
  const rawUrl = req.url ?? '';
  const urlObj = new URL(rawUrl, 'http://localhost');

  const rawPrefix = toSingleString(req.query?.__prefix) || urlObj.searchParams.get('__prefix') || '';
  const prefix: 'bot' | 'bridge' = rawPrefix === 'bridge' ? 'bridge' : 'bot';

  let subPath = toSingleString(req.query?.__path) || urlObj.searchParams.get('__path') || '';
  if (!subPath) {
    const botMatch = urlObj.pathname.match(/^\/api\/bot\/(.+)$/);
    const bridgeMatch = urlObj.pathname.match(/^\/api\/bridge\/(.+)$/);
    if (bridgeMatch?.[1]) {
      subPath = bridgeMatch[1];
      return {
        prefix: 'bridge',
        subPath: subPath.replace(/^\/+/, ''),
        queryString: urlObj.search,
      };
    }
    if (botMatch?.[1]) {
      subPath = botMatch[1];
    }
  }

  const forwarded = new URLSearchParams();
  for (const [key, val] of urlObj.searchParams.entries()) {
    if (key === '__path' || key === '__prefix') continue;
    forwarded.append(key, val);
  }
  const qs = forwarded.toString();

  return {
    prefix,
    subPath: subPath.replace(/^\/+/, ''),
    queryString: qs ? `?${qs}` : '',
  };
}

async function readRawBody(req: VercelReq): Promise<Buffer | undefined> {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'string') return Buffer.from(req.body, 'utf8');
    if (Buffer.isBuffer(req.body)) return req.body;
    return Buffer.from(JSON.stringify(req.body), 'utf8');
  }
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
    total += buf.length;
    if (total > 10 * 1024 * 1024) {
      throw new Error('Ukuran body melebihi batas 10 MB.');
    }
    chunks.push(buf);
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

  const { prefix, subPath, queryString } = buildTargetPathAndQuery(req);
  const targetUrl = `${parsedUpstream.origin}/api/${prefix}/${subPath}${queryString}`;

  const method = (req.method ?? 'GET').toUpperCase();
  const forwardHeaders: Record<string, string> = {};
  if (typeof req.headers['content-type'] === 'string') {
    forwardHeaders['Content-Type'] = req.headers['content-type'];
  }
  if (typeof req.headers['accept'] === 'string') {
    forwardHeaders['Accept'] = req.headers['accept'];
  }
  if (syncSecret) {
    forwardHeaders['x-vienna-sync-secret'] = syncSecret;
  }

  try {
    const body = method !== 'GET' && method !== 'HEAD' ? await readRawBody(req) : undefined;
    if (body && !forwardHeaders['Content-Type']) {
      forwardHeaders['Content-Type'] = 'application/json';
    }

    const upstreamRes = await fetch(targetUrl, {
      method,
      headers: forwardHeaders,
      body: body ? new Uint8Array(body) : undefined,
      redirect: 'manual',
      signal: AbortSignal.timeout(25000),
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
