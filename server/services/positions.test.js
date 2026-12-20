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

test('replayPositions tracks DCA metrics on current open cycle and resets on full close', () => {
  const trades = [
    // Cycle 1: buy 10 @ 50, then sell all 10 @ 80 -> closes position and resets DCA
    { id: 1, trade_type: 'buy', quantity: '10', price: 50, fee: 0, date: '2026-01-10' },
    { id: 2, trade_type: 'sell', quantity: '10', price: 80, fee: 0, date: '2026-02-10' },
    // Cycle 2: buy 2 @ 100, buy 3 @ 120, partial sell 1 @ 130, buy 1 @ 95
    { id: 3, trade_type: 'buy', quantity: '2', price: 100, fee: 0, date: '2026-03-01' },
    { id: 4, trade_type: 'buy', quantity: '3', price: 120, fee: 0, date: '2026-04-01' },
    { id: 5, trade_type: 'sell', quantity: '1', price: 130, fee: 0, date: '2026-05-01' },
    { id: 6, trade_type: 'buy', quantity: '1', price: 95, fee: 0, date: '2026-06-01' }
  ];
  const r = replayPositions(trades);
  assert.equal(r.is_closed, false);
  assert.equal(r.quantity, '5');
  assert.equal(r.buy_count, 3);
  assert.equal(r.min_buy_price, 95);
  assert.equal(r.max_buy_price, 120);
  assert.equal(r.first_buy_date, '2026-03-01');
  assert.equal(r.last_buy_date, '2026-06-01');

  // Closing again resets all DCA fields
  const closed = replayPositions([
    ...trades,
    { id: 7, trade_type: 'sell', quantity: '5', price: 140, fee: 0, date: '2026-07-01' }
  ]);
  assert.equal(closed.is_closed, true);
  assert.equal(closed.buy_count, 0);
  assert.equal(closed.min_buy_price, null);
  assert.equal(closed.max_buy_price, null);
  assert.equal(closed.first_buy_date, null);
  assert.equal(closed.last_buy_date, null);
});
