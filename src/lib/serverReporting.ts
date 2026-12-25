import type { Order } from '../types/index.js';

export type DailySalesRow = {
  report_date: string;
  orders_created: number;
  completed_paid_orders: number;
  cancelled_orders: number;
  refunded_orders: number;
  gross_paid_sar: number;
  updated_at: string;
};
type ReportingOrder = Pick<Order, 'id' | 'createdAt' | 'status' | 'paymentStatus' | 'total'>;
const dayFormatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Riyadh', year: 'numeric', month: '2-digit', day: '2-digit' });
export function riyadhDay(date: Date): string {
  const parts = Object.fromEntries(dayFormatter.formatToParts(date).map(x => [x.type, x.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}
export function dailyReportDates(now = new Date(), days = 30): string[] {
  if (!Number.isInteger(days) || days < 1 || days > 90) throw new Error('Invalid reporting interval');
  const midnight = Date.parse(riyadhDay(now) + 'T00:00:00Z');
  return Array.from({ length: days }, (_, i) => new Date(midnight - (days - 1 - i) * 86400000).toISOString().slice(0, 10));
}
export function summarizeDailyOrders(orders: ReportingOrder[], now = new Date(), days = 30): DailySalesRow[] {
  const rows: DailySalesRow[] = dailyReportDates(now, days).map(report_date => ({
    report_date, orders_created: 0, completed_paid_orders: 0, cancelled_orders: 0,
    refunded_orders: 0, gross_paid_sar: 0, updated_at: now.toISOString()
  }));
  const byDate = new Map(rows.map(row => [row.report_date, row]));
  const cents = new Map<string, number>();
  const seen = new Set<string>();
  for (const order of orders) {
    if (!order.id || seen.has(order.id)) continue;
    seen.add(order.id);
    const created = new Date(order.createdAt);
    if (!Number.isFinite(created.getTime())) throw new Error('Invalid order creation date');
    const date = riyadhDay(created);
    const row = byDate.get(date);
    if (!row) continue;
    row.orders_created++;
    if (order.status === 'cancelled') row.cancelled_orders++;
    if (order.status === 'refunded') row.refunded_orders++;
    if (order.status === 'completed' && order.paymentStatus === 'paid') {
      if (typeof order.total !== 'number' || !Number.isFinite(order.total) || order.total < 0) throw new Error('Invalid paid order total');
      row.completed_paid_orders++;
      cents.set(date, (cents.get(date) || 0) + Math.round(order.total * 100));
    }
  }
  return rows.map(row => ({ ...row, gross_paid_sar: (cents.get(row.report_date) || 0) / 100 }));
}
// Read-only report query executed with the verified administrator's Firebase ID token.
// Firestore security rules remain authoritative; no service-account write access is needed.
// Explicit projection avoids reading customer names, phones, addresses, or email into reporting.
export async function fetchReportingOrders(base: string, token: string, limit = 2001): Promise<ReportingOrder[]> {
  if (!token || !Number.isInteger(limit) || limit < 1 || limit > 2001) {
    throw new Error('Invalid reporting query');
  }
  const res = await fetch(base + ':runQuery', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: 'orders' }],
        select: { fields: ['createdAt', 'status', 'paymentStatus', 'total'].map(fieldPath => ({ fieldPath })) },
        limit
      }
    }),
    signal: AbortSignal.timeout(9000),
    redirect: 'error'
  });
  if (!res.ok) throw new Error('Firestore reporting read failed');
  const payload: unknown = await res.json();
  if (!Array.isArray(payload) || payload.length === 0) throw new Error('Invalid Firestore reporting response');
  const result: ReportingOrder[] = [];
  for (const row of payload) {
    if (!row || typeof row !== 'object' || row.error) throw new Error('Invalid Firestore reporting row');
    if (!row.document) {
      // The empty-query response has readTime but no document.
      if (typeof row.readTime === 'string' || row.done === true) continue;
      throw new Error('Incomplete Firestore reporting response');
    }
    const doc = row.document;
    const id = typeof doc.name === 'string' ? doc.name.split('/').pop() : undefined;
    const f = doc.fields;
    const createdAt = f?.createdAt?.stringValue ?? f?.createdAt?.timestampValue;
    const status = f?.status?.stringValue;
    const paymentStatus = f?.paymentStatus?.stringValue;
    const rawTotal = f?.total?.doubleValue ?? f?.total?.integerValue;
    const total = typeof rawTotal === 'number' || (typeof rawTotal === 'string' && rawTotal.trim() !== '')
      ? Number(rawTotal) : NaN;
    if (!id || typeof createdAt !== 'string' || !Number.isFinite(Date.parse(createdAt)) ||
        !['new', 'pending_payment', 'paid', 'processing', 'out_for_delivery', 'completed', 'cancelled', 'refunded'].includes(status) ||
        !['unpaid', 'paid'].includes(paymentStatus) || !Number.isFinite(total) || total < 0) {
      throw new Error('Invalid order reporting fields');
    }
    result.push({ id, createdAt, status: status as Order['status'], paymentStatus: paymentStatus as Order['paymentStatus'], total });
  }
  return result;
}

export function reportingConfig(): { origin: string; key: string } | null {
  const raw = process.env.REPORTING_SUPABASE_URL?.trim();
  const key = process.env.REPORTING_SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!raw || !key) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || !/^[a-z0-9-]+\.supabase\.co$/.test(url.hostname) || url.username || url.password ||
        url.port || url.pathname !== '/' || url.search || url.hash) return null;
    return { origin: url.origin, key };
  } catch { return null; }
}
export async function upsertDailyReport(config: { origin: string; key: string }, rows: DailySalesRow[]): Promise<void> {
  // Only explicitly allowlisted aggregate fields enter SQL, not Firebase documents or customer details.
  const data = rows.map(({report_date, orders_created, completed_paid_orders, cancelled_orders, refunded_orders, gross_paid_sar, updated_at}) =>
    ({report_date, orders_created, completed_paid_orders, cancelled_orders, refunded_orders, gross_paid_sar, updated_at}));
  const headers: Record<string, string> = {
    apikey: config.key, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal'
  };
  // New Supabase secret keys authenticate via apikey, not a JWT Authorization bearer.
  // Keep support for the legacy service_role JWT during migration.
  if (!config.key.startsWith('sb_secret_')) headers.Authorization = 'Bearer ' + config.key;
  const result = await fetch(config.origin + '/rest/v1/flora_daily_sales?on_conflict=report_date', {
    method: 'POST',
    headers,
    body: JSON.stringify(data), signal: AbortSignal.timeout(8000), redirect: 'error'
  });
  if (!result.ok) throw new Error('SQL reporting write failed');
}
