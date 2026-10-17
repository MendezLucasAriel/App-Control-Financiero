import test from 'node:test';
import assert from 'node:assert/strict';
import { replayPositions, valuatePosition } from './positions.js';
import * as portfolio from './portfolio.js';
import * as positions from './positions.js';

test('same-day trades are replayed by time, then id', () => {
  // Inserted out of order: the sell (id 1) happens after the buy (id 2) on the same day.
  const trades = [
    { id: 1, trade_type: 'sell', quantity: '5', price: 110, fee: 0, date: '2026-10-01', time: '15:00' },
    { id: 2, trade_type: 'buy', quantity: '10', price: 100, fee: 0, date: '2026-10-01', time: '10:30' }
  ];
  const r = replayPositions(trades);
  assert.equal(r.quantity, '5');
  assert.equal(r.realized_pnl, 50);
});

test('without time the order is date, then id (legacy behaviour)', () => {
  const trades = [
    { id: 2, trade_type: 'sell', quantity: '5', price: 110, fee: 0, date: '2026-10-01' },
    { id: 1, trade_type: 'buy', quantity: '10', price: 100, fee: 0, date: '2026-10-01' }
  ];
  assert.equal(replayPositions(trades).quantity, '5');
});

test('valuatePosition uses the price, or the cost when there is none', () => {
  const pos = replayPositions([{ id: 1, trade_type: 'buy', quantity: '2', price: 100, fee: 1, date: '2026-10-01' }]);
  const withPrice = valuatePosition(pos, { price: 120 });
  assert.equal(withPrice.value, 240);
  assert.equal(withPrice.unrealized_pnl, 39);
  assert.equal(withPrice.price_missing, false);
  const noPrice = valuatePosition(pos, null);
  assert.equal(noPrice.value, 201);
  assert.equal(noPrice.price_missing, true);
});

test('portfolio.js re-exports the moved replay functions', () => {
  assert.equal(portfolio.replayPositions, positions.replayPositions);
  assert.equal(portfolio.tradeCashAmount, positions.tradeCashAmount);
  assert.equal(portfolio.InsufficientQuantityError, positions.InsufficientQuantityError);
});
