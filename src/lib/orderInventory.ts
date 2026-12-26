// Only server-computed deltas are persisted; never reconstruct reservations from mutable catalog data.
export type InventoryReservation = Record<string, { stock: number; colors: Record<string, number> }>;
type ProductSnapshot = { stock?: number; colors?: any[] };
const validId = (v: string) => /^[A-Za-z0-9_-]{1,128}$/.test(v) && !['__proto__', 'constructor', 'prototype'].includes(v);
const quantity = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;

export function inventoryDelta(before: ProductSnapshot, after: { newStock?: number; newColors?: any[] }) {
  const stock = typeof after.newStock === 'number' && typeof before.stock === 'number' ? before.stock - after.newStock : 0;
  if (!quantity(stock)) throw new Error('INVALID_INVENTORY_RESERVATION');
  const colors: Record<string, number> = Object.create(null);
  if (after.newColors) {
    if (!Array.isArray(before.colors)) throw new Error('INVALID_INVENTORY_RESERVATION');
    for (const color of after.newColors) {
      const old = before.colors.find(c => c.id === color.id);
      if (!old || !validId(color.id)) throw new Error('INVALID_INVENTORY_RESERVATION');
      if (old.stock === color.stock) continue;
      const delta = old.stock - color.stock;
      if (!quantity(delta) || delta === 0) throw new Error('INVALID_INVENTORY_RESERVATION');
      colors[color.id] = delta;
    }
  }
  return { stock, colors };
}

export function restoreInventory(product: ProductSnapshot, reservation: InventoryReservation[string]) {
  if (!reservation || !quantity(reservation.stock) || !reservation.colors || typeof reservation.colors !== 'object' || Array.isArray(reservation.colors)) {
    throw new Error('INVALID_INVENTORY_RESERVATION');
  }
  const patch: ProductSnapshot = {};
  if (reservation.stock > 0) {
    if (!quantity(product.stock) || !quantity(product.stock + reservation.stock)) throw new Error('INVENTORY_REVIEW_REQUIRED');
    patch.stock = product.stock + reservation.stock;
  }
  const colorEntries = Object.entries(reservation.colors);
  if (colorEntries.length) {
    if (!Array.isArray(product.colors)) throw new Error('INVENTORY_REVIEW_REQUIRED');
    const seen = new Set<string>();
    patch.colors = product.colors.map(c => {
      const amount = Object.hasOwn(reservation.colors, c.id) ? reservation.colors[c.id] : 0;
      if (amount === 0) return c;
      if (!validId(c.id) || !quantity(amount) || !quantity(c.stock) || !quantity(c.stock + amount) || seen.has(c.id)) throw new Error('INVENTORY_REVIEW_REQUIRED');
      seen.add(c.id);
      return { ...c, stock: c.stock + amount };
    });
    if (seen.size !== colorEntries.length) throw new Error('INVENTORY_REVIEW_REQUIRED');
  }
  return patch;
}

export function cancellationReservation(order: Record<string, any>, nextStatus: string): InventoryReservation | null {
  if (order.status === nextStatus) return null;
  if (order.status === 'cancelled' || order.inventoryRestoredAt) throw new Error('CANCELLED_ORDER_TERMINAL');
  if (nextStatus !== 'cancelled') return null;
  if (['completed', 'refunded'].includes(order.status)) throw new Error('INVENTORY_REVIEW_REQUIRED');
  const reservation = order.inventoryReservation;
  if (!reservation || typeof reservation !== 'object' || Array.isArray(reservation) || Object.keys(reservation).length === 0 || Object.keys(reservation).some(id => !validId(id))) {
    throw new Error('INVENTORY_REVIEW_REQUIRED');
  }
  return reservation;
}
