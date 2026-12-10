import type { IncomingMessage, ServerResponse } from 'http';
import app from '../server';

export function normalizeVercelApiRequestUrl(rawUrl = '/'): string {
  try {
    const parsed = new URL(rawUrl, 'http://localhost');
    const rewrittenSubpath = parsed.searchParams.get('__path');
    if (rewrittenSubpath !== null) {
      parsed.searchParams.delete('__path');
      const cleanSubpath = rewrittenSubpath.replace(/^\/+/, '');
      const qs = parsed.searchParams.toString();
      return cleanSubpath
        ? `/api/${cleanSubpath}${qs ? `?${qs}` : ''}`
        : `/api${qs ? `?${qs}` : ''}`;
    }
    if (parsed.pathname === '/api/index' || parsed.pathname === '/index') {
      const qs = parsed.searchParams.toString();
      return `/api${qs ? `?${qs}` : ''}`;
    }
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return rawUrl;
  }
}

export default function handler(req: IncomingMessage, res: ServerResponse) {
  const mutableReq = req as IncomingMessage & {
    url?: string;
    body?: unknown;
    _body?: boolean;
    readableEnded?: boolean;
  };

  mutableReq.url = normalizeVercelApiRequestUrl(mutableReq.url || '/');

  // Guard Express body-parser against hanging if Vercel runtime pre-parsed req.body
  if (mutableReq.body !== undefined && mutableReq.readableEnded && !mutableReq._body) {
    mutableReq._body = true;
  }

  return app(mutableReq as any, res as any);
}
