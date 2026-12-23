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
  const result = await fetch(config.origin + '/rest/v1/flora_daily_sales?on_conflict=report_date', {
    method: 'POST',
    headers: { apikey: config.key, Authorization: 'Bearer ' + config.key, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify(data), signal: AbortSignal.timeout(8000)
  });
  if (!result.ok) throw new Error('SQL reporting write failed');
}
