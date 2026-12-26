import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inventoryDelta, restoreInventory, cancellationReservation } from '../src/lib/orderInventory.ts';
const product = { stock: 20, colors: [{id:'red',stock:100,name:'Red'},{id:'blue',stock:8,name:'Blue'}] };
const after = { newStock:17, newColors:[{...product.colors[0],stock:98},{...product.colors[1],stock:7}] };
const delta = inventoryDelta(product, after);
test('three-piece reservation records actual quantity and both color debits',()=> {
  assert.equal(delta.stock,3);
  assert.deepEqual({...delta.colors},{red:2,blue:1});
});
test('cancellation restores stock and colors after intervening sales, preserving metadata',()=>{
  const current = {stock:15,colors:[{...after.newColors[1],stock:6},{...after.newColors[0],stock:96,name:'Updated red'}]};
  assert.deepEqual(restoreInventory(current,delta),{stock:18,colors:[{id:'blue',stock:7,name:'Blue'},{id:'red',stock:98,name:'Updated red'}]});
});
test('no inventory field was decremented, no new field is invented',()=> {
  assert.deepEqual(restoreInventory({}, {stock:0,colors:{}}),{});
});
test('deleted or changed color does not silently lose a reservation',()=>{
  assert.throws(()=>restoreInventory({stock:10,colors:[product.colors[0]]},delta),/REVIEW_REQUIRED/);
});
test('negative, fractional, missing or unsafe deltas fail closed',()=>{
  for (const stock of [-1,1.5,NaN,undefined]) assert.throws(()=>restoreInventory(product,{stock,colors:{}}),/INVALID/);
});
test('same cancellation is idempotent and reopening is forbidden',()=>{
  assert.equal(cancellationReservation({status:'cancelled',inventoryRestoredAt:'yesterday'},'cancelled'),null);
  assert.throws(()=>cancellationReservation({status:'cancelled'},'new'),/TERMINAL/);
});
test('old or fulfilled orders are never silently overstocked',()=>{
  for(const order of [{status:'new'},{status:'completed',inventoryReservation:{p:delta}},{status:'refunded',inventoryReservation:{p:delta}}])
    assert.throws(()=>cancellationReservation(order,'cancelled'),/REVIEW_REQUIRED/);
});
test('new active order must use recorded reservation, not changing package or product definition',()=>{
  const r={p:delta}; assert.equal(cancellationReservation({status:'processing',inventoryReservation:r,items:[{quantity:999}]},'cancelled'),r);
  assert.equal(cancellationReservation({status:'new',inventoryReservation:r},'processing'),null);
});
