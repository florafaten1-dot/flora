import type { IncomingMessage, ServerResponse } from 'node:http';
import app from '../server.js';

export function normalizeVercelApiRequestUrl(rawUrl = '/'): string {
  try {
    const parsed = new URL(rawUrl, 'http://localhost');
    const itemPath = parsed.searchParams.get('__item');
    if (itemPath !== null) {
      parsed.searchParams.delete('__item');
      const qs = parsed.searchParams.toString();
      return `/${itemPath.replace(/^\/+/, '')}${qs ? `?${qs}` : ''}`;
    }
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
    complete?: boolean;
  };

  const normalizedUrl = normalizeVercelApiRequestUrl(mutableReq.url || '/');
  mutableReq.url = normalizedUrl;
  const isWebhookRoute = normalizedUrl.split('?')[0] === '/api/email/webhook';

  // Guard Express body-parser against hanging or crashing if Vercel runtime pre-parsed req.body
  try {
    const preParsedBody = mutableReq.body;
    if (preParsedBody !== undefined) {
      if (isWebhookRoute) {
        if (typeof preParsedBody === 'string') {
          mutableReq.body = Buffer.from(preParsedBody, 'utf8');
        } else if (!Buffer.isBuffer(preParsedBody)) {
          mutableReq.body = Buffer.from(JSON.stringify(preParsedBody), 'utf8');
        }
        if ((mutableReq.readableEnded || mutableReq.complete) && !mutableReq._body) {
          mutableReq._body = true;
        }
      } else {
        const contentType = String(mutableReq.headers['content-type'] || '').toLowerCase();
        if (contentType.includes('application/json') && (typeof preParsedBody === 'string' || Buffer.isBuffer(preParsedBody))) {
          const rawStr = Buffer.isBuffer(preParsedBody) ? preParsedBody.toString('utf8') : preParsedBody;
          mutableReq.body = rawStr.trim() ? JSON.parse(rawStr) : {};
        }
        if ((mutableReq.readableEnded || mutableReq.complete) && !mutableReq._body) {
          mutableReq._body = true;
        }
      }
    }
  } catch (bodyErr: any) {
    console.warn('[api/index] Malformed pre-parsed request body:', bodyErr?.message || bodyErr);
    if (!res.headersSent) {
      res.statusCode = 400;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(
        JSON.stringify({
          success: false,
          code: 'BAD_REQUEST',
          error: 'صيغة البيانات المرسلة في الطلب غير صالحة.'
        })
      );
    }
    return;
  }

  try {
    return app(mutableReq as any, res as any);
  } catch (err: any) {
    console.error('[api/index] Unhandled Express dispatch error:', err?.message || err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(
        JSON.stringify({
          success: false,
          code: 'SERVERLESS_HANDLER_ERROR',
          error: 'حدث خطأ داخلي أثناء معالجة طلب الخادم.'
        })
      );
    }
  }
}
