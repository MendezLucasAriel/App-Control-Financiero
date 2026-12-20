import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { db, initDatabase } from '../db.js';
import accountsRouter from './accounts.js';
import carteraTradesRouter from './carteraTrades.js';
import carteraCatalogRouter from './carteraCatalog.js';
import investmentsRouter from './investments.js';

initDatabase();

let server;
let baseUrl;

async function req(method, path, body, retries = 10) {
  let finalBody = body;
  if (method === 'POST' && path === '/cartera/trades' && body && typeof body === 'object') {
    finalBody = {
      time: null,
      notes: null,
      fee: 0,
      ...body
    };
  }
  const options = {
    method,
    headers: {}
  };
  if (finalBody !== undefined) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(finalBody);
  }
  const res = await fetch(`${baseUrl}${path}`, options);
  let data = null;
  try {
    data = await res.json();
  } catch {
    // response has no JSON body
  }
  if (data?.error === 'database is locked' && retries > 0) {
    await new Promise((resolve) => setTimeout(resolve, 80));
    return req(method, path, body, retries - 1);
  }
  return { status: res.status, data };
}

test.before(async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/accounts', accountsRouter);
  app.use('/api/cartera', carteraTradesRouter);
  app.use('/api/cartera', carteraCatalogRouter);
  app.use('/api/investments', investmentsRouter);

  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}/api`;
});

test.after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
});

// 1. Compra y venta
test('1. Compra y venta: saldo baja por monto total con comision, warnings de saldo y PnL realizado', async () => {
  let accountId;
  let assetId;
  let buyTradeId;
  let sellTradeId;
  try {
    const accRes = await req('POST', '/accounts', {
      name: 'Broker T7_1',
      type: 'broker'
    });
    assert.equal(accRes.status, 200, JSON.stringify(accRes.data));
    accountId = accRes.data.data.id;

    const assetRes = await req('POST', '/cartera/assets', {
      ticker: 'TRD1',
      asset_class: 'stock',
      currency: 'USD',
      name: 'Trade Asset 1',
      enrich: false
    });
    assert.equal(assetRes.status, 201, JSON.stringify(assetRes.data));
    assetId = assetRes.data.data.id;
    const listingId = assetRes.data.data.listings[0].id;

    // Compra '10' a 100 con comisión 1 -> 201
    const buyRes = await req('POST', '/cartera/trades', {
      listing_id: listingId,
      account_id: accountId,
      trade_type: 'buy',
      quantity: '10',
      price: 100,
      fee: 1,
      date: '2026-01-10'
    });
    assert.equal(buyRes.status, 201, JSON.stringify(buyRes.data));
    assert.equal(buyRes.data.success, true);
    buyTradeId = buyRes.data.data.id;
    assert.ok(Array.isArray(buyRes.data.warnings) && buyRes.data.warnings.length > 0);

    // Saldo de la cuenta baja 1001 (arranca en 0)
    const accsRes = await req('GET', '/accounts');
    assert.equal(accsRes.status, 200);
    const acc = accsRes.data.data.find((a) => a.id === accountId);
    assert.ok(acc);
    assert.equal(acc.balances.USD, -1001);

    // Venta '4' a 120 con comisión 1 -> 201
    const sellRes = await req('POST', '/cartera/trades', {
      listing_id: listingId,
      account_id: accountId,
      trade_type: 'sell',
      quantity: '4',
      price: 120,
      fee: 1,
      date: '2026-01-15'
    });
    assert.equal(sellRes.status, 201);
    assert.equal(sellRes.data.success, true);
    sellTradeId = sellRes.data.data.id;

    // GET /api/cartera/positions muestra quantity: '6', avg_price ≈ 100.1, realized_pnl ≈ 78.6
    const posRes = await req('GET', `/cartera/positions?account_id=${accountId}`);
    assert.equal(posRes.status, 200);
    assert.equal(posRes.data.success, true);
    const pos = posRes.data.data.find((p) => p.listing_id === listingId);
    assert.ok(pos);
    assert.equal(pos.quantity, '6');
    assert.ok(Math.abs(pos.avg_price - 100.1) < 0.001);
    assert.ok(Math.abs(pos.realized_pnl - 78.6) < 0.001);
  } finally {
    if (sellTradeId) await req('DELETE', `/cartera/trades/${sellTradeId}`);
    if (buyTradeId) await req('DELETE', `/cartera/trades/${buyTradeId}`);
    if (assetId) await req('DELETE', `/cartera/assets/${assetId}`);
    if (accountId) await req('DELETE', `/accounts/${accountId}`);
    db.prepare('DELETE FROM account_movements WHERE ref_type = ? AND ref_id IN (?, ?)').run('trade', buyTradeId || 0, sellTradeId || 0);
    db.prepare('DELETE FROM cartera_trades WHERE id IN (?, ?)').run(buyTradeId || 0, sellTradeId || 0);
    if (assetId) {
      db.prepare('DELETE FROM cartera_listings WHERE asset_id = ?').run(assetId);
      db.prepare('DELETE FROM cartera_assets WHERE id = ?').run(assetId);
    }
    if (accountId) {
      db.prepare('DELETE FROM account_movements WHERE account_id = ?').run(accountId);
      db.prepare('DELETE FROM accounts WHERE id = ?').run(accountId);
    }
  }
});

// 2. Cantidades exactas
test('2. Cantidades exactas: compra y venta con 12 decimales cierran la posicion en cero', async () => {
  let accountId;
  let assetId;
  let buyTradeId;
  let sellTradeId;
  try {
    const accRes = await req('POST', '/accounts', {
      name: 'Broker T7_2',
      type: 'broker'
    });
    assert.equal(accRes.status, 200);
    accountId = accRes.data.data.id;

    const assetRes = await req('POST', '/cartera/assets', {
      ticker: 'TRD2',
      asset_class: 'crypto',
      currency: 'USDT',
      name: 'Trade Asset 2',
      enrich: false
    });
    assert.equal(assetRes.status, 201);
    assetId = assetRes.data.data.id;
    const listingId = assetRes.data.data.listings[0].id;

    const buyRes = await req('POST', '/cartera/trades', {
      listing_id: listingId,
      account_id: accountId,
      trade_type: 'buy',
      quantity: '0.000045123987',
      price: 50000,
      fee: 0,
      date: '2026-01-10'
    });
    assert.equal(buyRes.status, 201);
    buyTradeId = buyRes.data.data.id;

    const sellRes = await req('POST', '/cartera/trades', {
      listing_id: listingId,
      account_id: accountId,
      trade_type: 'sell',
      quantity: '0.000045123987',
      price: 55000,
      fee: 0,
      date: '2026-01-12'
    });
    assert.equal(sellRes.status, 201);
    sellTradeId = sellRes.data.data.id;

    const closedPosRes = await req('GET', `/cartera/positions?account_id=${accountId}&include_closed=1`);
    assert.equal(closedPosRes.status, 200);
    const pos = closedPosRes.data.data.find((p) => p.listing_id === listingId);
    assert.ok(pos);
    assert.equal(pos.is_closed, true);
    assert.equal(pos.quantity, '0');

    const openPosRes = await req('GET', `/cartera/positions?account_id=${accountId}`);
    assert.equal(openPosRes.status, 200);
    const openPos = openPosRes.data.data.find((p) => p.listing_id === listingId);
    assert.equal(openPos, undefined);
  } finally {
    if (sellTradeId) await req('DELETE', `/cartera/trades/${sellTradeId}`);
    if (buyTradeId) await req('DELETE', `/cartera/trades/${buyTradeId}`);
    if (assetId) await req('DELETE', `/cartera/assets/${assetId}`);
    if (accountId) await req('DELETE', `/accounts/${accountId}`);
    db.prepare('DELETE FROM account_movements WHERE ref_type = ? AND ref_id IN (?, ?)').run('trade', buyTradeId || 0, sellTradeId || 0);
    db.prepare('DELETE FROM cartera_trades WHERE id IN (?, ?)').run(buyTradeId || 0, sellTradeId || 0);
    if (assetId) {
      db.prepare('DELETE FROM cartera_listings WHERE asset_id = ?').run(assetId);
      db.prepare('DELETE FROM cartera_assets WHERE id = ?').run(assetId);
    }
    if (accountId) {
      db.prepare('DELETE FROM account_movements WHERE account_id = ?').run(accountId);
      db.prepare('DELETE FROM accounts WHERE id = ?').run(accountId);
    }
  }
});

// 3. Vender de más
test('3. Vender de mas: sin tenencia responde 400 y no persiste operacion ni movimiento', async () => {
  let accountId;
  let assetId;
  try {
    const accRes = await req('POST', '/accounts', {
      name: 'Broker T7_3',
      type: 'broker'
    });
    assert.equal(accRes.status, 200);
    accountId = accRes.data.data.id;

    const assetRes = await req('POST', '/cartera/assets', {
      ticker: 'TRD3',
      asset_class: 'stock',
      currency: 'USD',
      name: 'Trade Asset 3',
      enrich: false
    });
    assert.equal(assetRes.status, 201);
    assetId = assetRes.data.data.id;
    const listingId = assetRes.data.data.listings[0].id;

    const tradesBefore = db.prepare('SELECT COUNT(*) as c FROM cartera_trades').get().c;
    const movsBefore = db.prepare("SELECT COUNT(*) as c FROM account_movements WHERE ref_type = 'trade'").get().c;

    const sellRes = await req('POST', '/cartera/trades', {
      listing_id: listingId,
      account_id: accountId,
      trade_type: 'sell',
      quantity: '100',
      price: 50,
      fee: 0,
      date: '2026-01-10'
    });
    assert.equal(sellRes.status, 400);
    assert.equal(sellRes.data.success, false);
    assert.ok(sellRes.data.error.includes('Tenencia insuficiente'));

    const tradesAfter = db.prepare('SELECT COUNT(*) as c FROM cartera_trades').get().c;
    const movsAfter = db.prepare("SELECT COUNT(*) as c FROM account_movements WHERE ref_type = 'trade'").get().c;
    assert.equal(tradesAfter, tradesBefore);
    assert.equal(movsAfter, movsBefore);
  } finally {
    if (assetId) await req('DELETE', `/cartera/assets/${assetId}`);
    if (accountId) await req('DELETE', `/accounts/${accountId}`);
    if (assetId) {
      db.prepare('DELETE FROM cartera_listings WHERE asset_id = ?').run(assetId);
      db.prepare('DELETE FROM cartera_assets WHERE id = ?').run(assetId);
    }
    if (accountId) {
      db.prepare('DELETE FROM account_movements WHERE account_id = ?').run(accountId);
      db.prepare('DELETE FROM accounts WHERE id = ?').run(accountId);
    }
  }
});

// 4. Orden por hora
test('4. Orden por hora: desempate horario en el mismo dia valida tenencia cronologica', async () => {
  let accountId;
  let assetId;
  let buyTradeId;
  let sellTradeId;
  try {
    const accRes = await req('POST', '/accounts', {
      name: 'Broker T7_4',
      type: 'broker'
    });
    assert.equal(accRes.status, 200);
    accountId = accRes.data.data.id;

    const assetRes = await req('POST', '/cartera/assets', {
      ticker: 'TRD4',
      asset_class: 'stock',
      currency: 'USD',
      name: 'Trade Asset 4',
      enrich: false
    });
    assert.equal(assetRes.status, 201);
    assetId = assetRes.data.data.id;
    const listingId = assetRes.data.data.listings[0].id;

    // 1. Mismo día: venta a las 15:00 cargada antes que compra -> 400
    const earlySellRes = await req('POST', '/cartera/trades', {
      listing_id: listingId,
      account_id: accountId,
      trade_type: 'sell',
      quantity: '5',
      price: 100,
      fee: 0,
      date: '2026-01-10',
      time: '15:00'
    });
    assert.equal(earlySellRes.status, 400);
    assert.ok(earlySellRes.data.error.includes('Tenencia insuficiente'));

    // 2. Compra a las 10:00 -> 201
    const buyRes = await req('POST', '/cartera/trades', {
      listing_id: listingId,
      account_id: accountId,
      trade_type: 'buy',
      quantity: '10',
      price: 100,
      fee: 0,
      date: '2026-01-10',
      time: '10:00'
    });
    assert.equal(buyRes.status, 201);
    buyTradeId = buyRes.data.data.id;

    // 3. Venta a las 09:00 (anterior a la compra de las 10:00) -> 400
    const beforeSellRes = await req('POST', '/cartera/trades', {
      listing_id: listingId,
      account_id: accountId,
      trade_type: 'sell',
      quantity: '5',
      price: 100,
      fee: 0,
      date: '2026-01-10',
      time: '09:00'
    });
    assert.equal(beforeSellRes.status, 400);
    assert.ok(beforeSellRes.data.error.includes('Tenencia insuficiente'));

    // 4. Venta a las 15:00 (posterior a la compra) -> 201
    const okSellRes = await req('POST', '/cartera/trades', {
      listing_id: listingId,
      account_id: accountId,
      trade_type: 'sell',
      quantity: '5',
      price: 100,
      fee: 0,
      date: '2026-01-10',
      time: '15:00'
    });
    assert.equal(okSellRes.status, 201);
    sellTradeId = okSellRes.data.data.id;
  } finally {
    if (sellTradeId) await req('DELETE', `/cartera/trades/${sellTradeId}`);
    if (buyTradeId) await req('DELETE', `/cartera/trades/${buyTradeId}`);
    if (assetId) await req('DELETE', `/cartera/assets/${assetId}`);
    if (accountId) await req('DELETE', `/accounts/${accountId}`);
    db.prepare('DELETE FROM account_movements WHERE ref_type = ? AND ref_id IN (?, ?)').run('trade', buyTradeId || 0, sellTradeId || 0);
    db.prepare('DELETE FROM cartera_trades WHERE id IN (?, ?)').run(buyTradeId || 0, sellTradeId || 0);
    if (assetId) {
      db.prepare('DELETE FROM cartera_listings WHERE asset_id = ?').run(assetId);
      db.prepare('DELETE FROM cartera_assets WHERE id = ?').run(assetId);
    }
    if (accountId) {
      db.prepare('DELETE FROM account_movements WHERE account_id = ?').run(accountId);
      db.prepare('DELETE FROM accounts WHERE id = ?').run(accountId);
    }
  }
});

// 5. Editar
test('5. Editar: cambio de precio recalcula movimiento unico y cambiar account_id da 400', async () => {
  let accountIdA;
  let accountIdB;
  let assetId;
  let tradeId;
  try {
    const accARes = await req('POST', '/accounts', {
      name: 'Broker T7_5A',
      type: 'broker'
    });
    assert.equal(accARes.status, 200);
    accountIdA = accARes.data.data.id;

    const accBRes = await req('POST', '/accounts', {
      name: 'Broker T7_5B',
      type: 'broker'
    });
    assert.equal(accBRes.status, 200);
    accountIdB = accBRes.data.data.id;

    const assetRes = await req('POST', '/cartera/assets', {
      ticker: 'TRD5',
      asset_class: 'stock',
      currency: 'USD',
      name: 'Trade Asset 5',
      enrich: false
    });
    assert.equal(assetRes.status, 201);
    assetId = assetRes.data.data.id;
    const listingId = assetRes.data.data.listings[0].id;

    const buyRes = await req('POST', '/cartera/trades', {
      listing_id: listingId,
      account_id: accountIdA,
      trade_type: 'buy',
      quantity: '10',
      price: 100,
      fee: 5,
      date: '2026-01-10'
    });
    assert.equal(buyRes.status, 201);
    tradeId = buyRes.data.data.id;

    let movs = db.prepare("SELECT * FROM account_movements WHERE ref_type = 'trade' AND ref_id = ?").all(tradeId);
    assert.equal(movs.length, 1);
    assert.equal(movs[0].amount, -1005);

    // Cambiar precio de compra -> se recalcula movimiento (un solo movimiento con monto actualizado)
    const updateRes = await req('PUT', `/cartera/trades/${tradeId}`, {
      price: 150
    });
    assert.equal(updateRes.status, 200);

    movs = db.prepare("SELECT * FROM account_movements WHERE ref_type = 'trade' AND ref_id = ?").all(tradeId);
    assert.equal(movs.length, 1);
    assert.equal(movs[0].amount, -1505);

    // Intentar cambiar account_id -> 400
    const changeAccRes = await req('PUT', `/cartera/trades/${tradeId}`, {
      account_id: accountIdB
    });
    assert.equal(changeAccRes.status, 400);
    assert.equal(changeAccRes.data.error, 'Para cambiar el activo o la cuenta, borrá la operación y cargala de nuevo.');
  } finally {
    if (tradeId) await req('DELETE', `/cartera/trades/${tradeId}`);
    if (assetId) await req('DELETE', `/cartera/assets/${assetId}`);
    if (accountIdA) await req('DELETE', `/accounts/${accountIdA}`);
    if (accountIdB) await req('DELETE', `/accounts/${accountIdB}`);
    if (tradeId) {
      db.prepare("DELETE FROM account_movements WHERE ref_type = 'trade' AND ref_id = ?").run(tradeId);
      db.prepare('DELETE FROM cartera_trades WHERE id = ?').run(tradeId);
    }
    if (assetId) {
      db.prepare('DELETE FROM cartera_listings WHERE asset_id = ?').run(assetId);
      db.prepare('DELETE FROM cartera_assets WHERE id = ?').run(assetId);
    }
    if (accountIdA) {
      db.prepare('DELETE FROM account_movements WHERE account_id = ?').run(accountIdA);
      db.prepare('DELETE FROM accounts WHERE id = ?').run(accountIdA);
    }
    if (accountIdB) {
      db.prepare('DELETE FROM account_movements WHERE account_id = ?').run(accountIdB);
      db.prepare('DELETE FROM accounts WHERE id = ?').run(accountIdB);
    }
  }
});

// 6. Borrar
test('6. Borrar: no se puede borrar compra con venta posterior; borrado secuencial limpia movimientos', async () => {
  let accountId;
  let assetId;
  let buyTradeId;
  let sellTradeId;
  try {
    const accRes = await req('POST', '/accounts', {
      name: 'Broker T7_6',
      type: 'broker'
    });
    assert.equal(accRes.status, 200);
    accountId = accRes.data.data.id;

    const assetRes = await req('POST', '/cartera/assets', {
      ticker: 'TRD6',
      asset_class: 'stock',
      currency: 'USD',
      name: 'Trade Asset 6',
      enrich: false
    });
    assert.equal(assetRes.status, 201);
    assetId = assetRes.data.data.id;
    const listingId = assetRes.data.data.listings[0].id;

    const buyRes = await req('POST', '/cartera/trades', {
      listing_id: listingId,
      account_id: accountId,
      trade_type: 'buy',
      quantity: '10',
      price: 100,
      fee: 0,
      date: '2026-01-10'
    });
    assert.equal(buyRes.status, 201);
    buyTradeId = buyRes.data.data.id;

    const sellRes = await req('POST', '/cartera/trades', {
      listing_id: listingId,
      account_id: accountId,
      trade_type: 'sell',
      quantity: '5',
      price: 110,
      fee: 0,
      date: '2026-01-12'
    });
    assert.equal(sellRes.status, 201);
    sellTradeId = sellRes.data.data.id;

    // Borrar compra cuando hay venta posterior -> 400
    const delBuyFail = await req('DELETE', `/cartera/trades/${buyTradeId}`);
    assert.equal(delBuyFail.status, 400);
    assert.ok(delBuyFail.data.error.includes('No se puede borrar'));

    const savedBuyId = buyTradeId;
    const savedSellId = sellTradeId;

    // Borrar venta -> 200
    const delSellOk = await req('DELETE', `/cartera/trades/${sellTradeId}`);
    assert.equal(delSellOk.status, 200);
    sellTradeId = null;

    // Borrar compra -> 200
    const delBuyOk = await req('DELETE', `/cartera/trades/${buyTradeId}`);
    assert.equal(delBuyOk.status, 200);
    buyTradeId = null;

    // Se eliminan los movimientos asociados
    const remaining = db.prepare("SELECT COUNT(*) as c FROM account_movements WHERE ref_type = 'trade' AND ref_id IN (?, ?)").get(savedBuyId, savedSellId).c;
    assert.equal(remaining, 0);
  } finally {
    if (sellTradeId) await req('DELETE', `/cartera/trades/${sellTradeId}`);
    if (buyTradeId) await req('DELETE', `/cartera/trades/${buyTradeId}`);
    if (assetId) await req('DELETE', `/cartera/assets/${assetId}`);
    if (accountId) await req('DELETE', `/accounts/${accountId}`);
    db.prepare('DELETE FROM account_movements WHERE ref_type = ? AND ref_id IN (?, ?)').run('trade', buyTradeId || 0, sellTradeId || 0);
    db.prepare('DELETE FROM cartera_trades WHERE id IN (?, ?)').run(buyTradeId || 0, sellTradeId || 0);
    if (assetId) {
      db.prepare('DELETE FROM cartera_listings WHERE asset_id = ?').run(assetId);
      db.prepare('DELETE FROM cartera_assets WHERE id = ?').run(assetId);
    }
    if (accountId) {
      db.prepare('DELETE FROM account_movements WHERE account_id = ?').run(accountId);
      db.prepare('DELETE FROM accounts WHERE id = ?').run(accountId);
    }
  }
});

// 7. Validaciones
test('7. Validaciones: cantidad numerica, tipo de cuenta, fecha futura, hora invalida y moneda no soportada', async () => {
  let brokerId;
  let bankId;
  let assetId;
  let eurAssetId;
  try {
    const brokerRes = await req('POST', '/accounts', {
      name: 'Broker T7_7',
      type: 'broker'
    });
    assert.equal(brokerRes.status, 200);
    brokerId = brokerRes.data.data.id;

    const bankRes = await req('POST', '/accounts', {
      name: 'Bank T7_7',
      type: 'bank'
    });
    assert.equal(bankRes.status, 200);
    bankId = bankRes.data.data.id;

    const assetRes = await req('POST', '/cartera/assets', {
      ticker: 'TRD7',
      asset_class: 'stock',
      currency: 'USD',
      name: 'Trade Asset 7',
      enrich: false
    });
    assert.equal(assetRes.status, 201);
    assetId = assetRes.data.data.id;
    const listingId = assetRes.data.data.listings[0].id;

    // 1. Cantidad como número -> 400
    const numQtyRes = await req('POST', '/cartera/trades', {
      listing_id: listingId,
      account_id: brokerId,
      trade_type: 'buy',
      quantity: 10,
      price: 100,
      fee: 0,
      date: '2026-01-10'
    });
    assert.equal(numQtyRes.status, 400);
    assert.ok(numQtyRes.data.error.includes('Cantidad inválida'));

    // 2. Cuenta de tipo bank -> 400
    const bankTradeRes = await req('POST', '/cartera/trades', {
      listing_id: listingId,
      account_id: bankId,
      trade_type: 'buy',
      quantity: '10',
      price: 100,
      fee: 0,
      date: '2026-01-10'
    });
    assert.equal(bankTradeRes.status, 400);
    assert.equal(bankTradeRes.data.error, 'Elegí una cuenta activa de tipo Broker o Exchange.');

    // 3. Fecha futura -> 400
    const futureDateRes = await req('POST', '/cartera/trades', {
      listing_id: listingId,
      account_id: brokerId,
      trade_type: 'buy',
      quantity: '10',
      price: 100,
      fee: 0,
      date: '2099-01-01'
    });
    assert.equal(futureDateRes.status, 400);
    assert.equal(futureDateRes.data.error, 'La fecha no puede ser futura.');

    // 4. Hora inválida ('25:00') -> 400
    const invalidTimeRes = await req('POST', '/cartera/trades', {
      listing_id: listingId,
      account_id: brokerId,
      trade_type: 'buy',
      quantity: '10',
      price: 100,
      fee: 0,
      date: '2026-01-10',
      time: '25:00'
    });
    assert.equal(invalidTimeRes.status, 400);
    assert.equal(invalidTimeRes.data.error, 'Hora inválida (HH:MM).');

    // 5. Moneda no soportada (EUR) modificando la cotización directo con db -> 400
    const eurAssetRes = await req('POST', '/cartera/assets', {
      ticker: 'TRD7EUR',
      asset_class: 'stock',
      currency: 'USD',
      name: 'Trade Asset EUR',
      enrich: false
    });
    assert.equal(eurAssetRes.status, 201);
    eurAssetId = eurAssetRes.data.data.id;
    const eurListingId = eurAssetRes.data.data.listings[0].id;
    db.prepare("UPDATE cartera_listings SET currency = 'EUR' WHERE id = ?").run(eurListingId);

    const eurTradeRes = await req('POST', '/cartera/trades', {
      listing_id: eurListingId,
      account_id: brokerId,
      trade_type: 'buy',
      quantity: '10',
      price: 100,
      fee: 0,
      date: '2026-01-10'
    });
    assert.equal(eurTradeRes.status, 400);
    assert.equal(eurTradeRes.data.error, 'Solo se pueden registrar operaciones en ARS, USD o USDT.');
  } finally {
    if (eurAssetId) await req('DELETE', `/cartera/assets/${eurAssetId}`);
    if (assetId) await req('DELETE', `/cartera/assets/${assetId}`);
    if (bankId) await req('DELETE', `/accounts/${bankId}`);
    if (brokerId) await req('DELETE', `/accounts/${brokerId}`);
    if (eurAssetId) {
      db.prepare('DELETE FROM cartera_listings WHERE asset_id = ?').run(eurAssetId);
      db.prepare('DELETE FROM cartera_assets WHERE id = ?').run(eurAssetId);
    }
    if (assetId) {
      db.prepare('DELETE FROM cartera_listings WHERE asset_id = ?').run(assetId);
      db.prepare('DELETE FROM cartera_assets WHERE id = ?').run(assetId);
    }
    if (bankId) {
      db.prepare('DELETE FROM account_movements WHERE account_id = ?').run(bankId);
      db.prepare('DELETE FROM accounts WHERE id = ?').run(bankId);
    }
    if (brokerId) {
      db.prepare('DELETE FROM account_movements WHERE account_id = ?').run(brokerId);
      db.prepare('DELETE FROM accounts WHERE id = ?').run(brokerId);
    }
  }
});

// 8. Bloqueos
test('8. Bloqueos: DELETE asset y DELETE listing devuelven 409 cuando tienen operaciones', async () => {
  let accountId;
  let assetId;
  let tradeId;
  try {
    const accRes = await req('POST', '/accounts', {
      name: 'Broker T7_8',
      type: 'broker'
    });
    assert.equal(accRes.status, 200);
    accountId = accRes.data.data.id;

    const assetRes = await req('POST', '/cartera/assets', {
      ticker: 'TRD8',
      asset_class: 'stock',
      currency: 'USD',
      name: 'Trade Asset 8',
      enrich: false
    });
    assert.equal(assetRes.status, 201);
    assetId = assetRes.data.data.id;
    const listingId = assetRes.data.data.listings[0].id;

    const buyRes = await req('POST', '/cartera/trades', {
      listing_id: listingId,
      account_id: accountId,
      trade_type: 'buy',
      quantity: '5',
      price: 50,
      fee: 0,
      date: '2026-01-10'
    });
    assert.equal(buyRes.status, 201);
    tradeId = buyRes.data.data.id;

    // DELETE /api/cartera/assets/:id -> 409
    const delAssetRes = await req('DELETE', `/cartera/assets/${assetId}`);
    assert.equal(delAssetRes.status, 409);
    assert.equal(delAssetRes.data.error, 'El activo tiene operaciones. Desactivalo en lugar de borrarlo.');

    // DELETE /api/cartera/listings/:id -> 409
    const delListingRes = await req('DELETE', `/cartera/listings/${listingId}`);
    assert.equal(delListingRes.status, 409);
    assert.equal(delListingRes.data.error, 'La cotización tiene operaciones registradas.');
  } finally {
    if (tradeId) await req('DELETE', `/cartera/trades/${tradeId}`);
    if (assetId) await req('DELETE', `/cartera/assets/${assetId}`);
    if (accountId) await req('DELETE', `/accounts/${accountId}`);
    if (tradeId) {
      db.prepare("DELETE FROM account_movements WHERE ref_type = 'trade' AND ref_id = ?").run(tradeId);
      db.prepare('DELETE FROM cartera_trades WHERE id = ?').run(tradeId);
    }
    if (assetId) {
      db.prepare('DELETE FROM cartera_listings WHERE asset_id = ?').run(assetId);
      db.prepare('DELETE FROM cartera_assets WHERE id = ?').run(assetId);
    }
    if (accountId) {
      db.prepare('DELETE FROM account_movements WHERE account_id = ?').run(accountId);
      db.prepare('DELETE FROM accounts WHERE id = ?').run(accountId);
    }
  }
});

// 9. Módulo viejo
test('9. Modulo viejo: POST /api/investments/trades devuelve 409 de solo lectura (D18)', async () => {
  const legacyRes = await req('POST', '/investments/trades', {});
  assert.equal(legacyRes.status, 409);
  assert.equal(legacyRes.data.success, false);
  assert.equal(
    legacyRes.data.error,
    'Las operaciones ahora se registran en la pestaña Cartera. Este módulo quedó de solo lectura.'
  );
});

// 10. Red de seguridad D18
test('10. Red de seguridad D18: operaciones en asset_trades bloquean POST /api/cartera/trades con 409', async () => {
  let accountId;
  let assetId;
  let invAssetId;
  let legacyTradeId;
  try {
    const accRes = await req('POST', '/accounts', {
      name: 'Broker T7_10',
      type: 'broker'
    });
    assert.equal(accRes.status, 200);
    accountId = accRes.data.data.id;

    const assetRes = await req('POST', '/cartera/assets', {
      ticker: 'TRD10',
      asset_class: 'stock',
      currency: 'USD',
      name: 'Trade Asset 10',
      enrich: false
    });
    assert.equal(assetRes.status, 201);
    assetId = assetRes.data.data.id;
    const listingId = assetRes.data.data.listings[0].id;

    // Insertar en asset_trades directo con db
    const invInfo = db.prepare(`
      INSERT INTO investment_assets (ticker, asset_type, currency, exchange)
      VALUES (?, ?, ?, ?)
    `).run('LEG10', 'stock', 'USD', 'NASDAQ');
    invAssetId = Number(invInfo.lastInsertRowid);

    const tradeInfo = db.prepare(`
      INSERT INTO asset_trades (asset_id, account_id, trade_type, quantity, price, fee, date)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(invAssetId, accountId, 'buy', '1', 50, 0, '2026-01-01');
    legacyTradeId = Number(tradeInfo.lastInsertRowid);

    // POST /api/cartera/trades responde 409
    const carteraRes = await req('POST', '/cartera/trades', {
      listing_id: listingId,
      account_id: accountId,
      trade_type: 'buy',
      quantity: '5',
      price: 100,
      fee: 0,
      date: '2026-01-10'
    });
    assert.equal(carteraRes.status, 409);
    assert.equal(carteraRes.data.success, false);
    assert.equal(
      carteraRes.data.error,
      'Hay operaciones en el módulo viejo de inversiones. Avisá antes de seguir: Cartera no puede registrar operaciones mientras existan.'
    );
  } finally {
    if (legacyTradeId) {
      db.prepare('DELETE FROM asset_trades WHERE id = ?').run(legacyTradeId);
    }
    if (invAssetId) {
      db.prepare('DELETE FROM investment_assets WHERE id = ?').run(invAssetId);
    }
    if (assetId) await req('DELETE', `/cartera/assets/${assetId}`);
    if (accountId) await req('DELETE', `/accounts/${accountId}`);
    if (assetId) {
      db.prepare('DELETE FROM cartera_listings WHERE asset_id = ?').run(assetId);
      db.prepare('DELETE FROM cartera_assets WHERE id = ?').run(assetId);
    }
    if (accountId) {
      db.prepare('DELETE FROM account_movements WHERE account_id = ?').run(accountId);
      db.prepare('DELETE FROM accounts WHERE id = ?').run(accountId);
    }
  }
});

// 11. Auto-desbloqueo a Libre (Opción A)
test('11. Auto-desbloqueo a Libre: Si un trade se registra en una cuenta distinta a default_account_id, default_account_id pasa a NULL', async () => {
  let brokerAId;
  let brokerBId;
  let assetId;
  let listingId;
  let tradeId;
  try {
    const b1 = await req('POST', '/accounts', { name: 'Broker A T11', type: 'broker' });
    brokerAId = b1.data.data.id;
    const b2 = await req('POST', '/accounts', { name: 'Broker B T11', type: 'broker' });
    brokerBId = b2.data.data.id;

    const aRes = await req('POST', '/cartera/assets', {
      ticker: 'FREE11',
      asset_class: 'stock',
      currency: 'USD',
      name: 'Free Unlock Asset',
      enrich: false
    });
    assetId = aRes.data.data.id;
    listingId = aRes.data.data.listings[0].id;

    // Asignar brokerA como default_account_id
    db.prepare('UPDATE cartera_listings SET default_account_id = ? WHERE id = ?').run(brokerAId, listingId);
    let row = db.prepare('SELECT default_account_id FROM cartera_listings WHERE id = ?').get(listingId);
    assert.equal(row.default_account_id, brokerAId);

    // Registrar trade en brokerB
    const tRes = await req('POST', '/cartera/trades', {
      listing_id: listingId,
      account_id: brokerBId,
      trade_type: 'buy',
      quantity: '10',
      price: 50,
      fee: 0,
      date: '2026-01-15'
    });
    assert.equal(tRes.status, 201);
    tradeId = tRes.data.data.id;

    // Verificar que se desbloqueó a NULL
    row = db.prepare('SELECT default_account_id FROM cartera_listings WHERE id = ?').get(listingId);
    assert.equal(row.default_account_id, null);
  } finally {
    if (tradeId) await req('DELETE', `/cartera/trades/${tradeId}`);
    if (assetId) await req('DELETE', `/cartera/assets/${assetId}`);
    if (brokerAId) await req('DELETE', `/accounts/${brokerAId}`);
    if (brokerBId) await req('DELETE', `/accounts/${brokerBId}`);
    db.prepare('DELETE FROM account_movements WHERE ref_type = ? AND ref_id = ?').run('trade', tradeId || 0);
    db.prepare('DELETE FROM cartera_trades WHERE id = ?').run(tradeId || 0);
    if (assetId) {
      db.prepare('DELETE FROM cartera_listings WHERE asset_id = ?').run(assetId);
      db.prepare('DELETE FROM cartera_assets WHERE id = ?').run(assetId);
    }
    if (brokerAId) {
      db.prepare('DELETE FROM account_movements WHERE account_id = ?').run(brokerAId);
      db.prepare('DELETE FROM accounts WHERE id = ?').run(brokerAId);
    }
    if (brokerBId) {
      db.prepare('DELETE FROM account_movements WHERE account_id = ?').run(brokerBId);
      db.prepare('DELETE FROM accounts WHERE id = ?').run(brokerBId);
    }
  }
});

// 12. C6-E5: GET /trades/summary y POST /trades/bulk-delete (atomicidad y rollback)
test('12. C6-E5: trades/summary (KPIs reales y capital_origin) y trades/bulk-delete con rollback ante venta huerfana', async () => {
  let brokerId;
  let assetId;
  let buy1Id;
  let buy2Id;
  let sellId;
  try {
    const accRes = await req('POST', '/accounts', {
      name: 'Broker E5 Summary',
      type: 'broker',
      opening_balances: [{ currency: 'USD', amount: 5000, date: '2026-01-01' }]
    });
    assert.equal(accRes.status, 200, JSON.stringify(accRes.data));
    brokerId = accRes.data.data.id;

    const assetRes = await req('POST', '/cartera/assets', {
      ticker: 'E5SM',
      asset_class: 'stock',
      currency: 'USD',
      name: 'E5 Summary Asset',
      enrich: false
    });
    assert.equal(assetRes.status, 201, JSON.stringify(assetRes.data));
    assetId = assetRes.data.data.id;
    const listingId = assetRes.data.data.listings[0].id;

    const b1 = await req('POST', '/cartera/trades', {
      listing_id: listingId,
      account_id: brokerId,
      trade_type: 'buy',
      quantity: '10',
      price: 100,
      fee: 2,
      date: '2026-01-10'
    });
    assert.equal(b1.status, 201);
    buy1Id = b1.data.data.id;

    const b2 = await req('POST', '/cartera/trades', {
      listing_id: listingId,
      account_id: brokerId,
      trade_type: 'buy',
      quantity: '5',
      price: 110,
      fee: 1,
      date: '2026-02-10'
    });
    assert.equal(b2.status, 201);
    buy2Id = b2.data.data.id;

    const s1 = await req('POST', '/cartera/trades', {
      listing_id: listingId,
      account_id: brokerId,
      trade_type: 'sell',
      quantity: '8',
      price: 130,
      fee: 2,
      date: '2026-03-10'
    });
    assert.equal(s1.status, 201);
    sellId = s1.data.data.id;

    // GET /cartera/trades/summary
    const sumRes = await req('GET', `/cartera/trades/summary?base=USD&range=Todo&account_id=${brokerId}`);
    assert.equal(sumRes.status, 200, JSON.stringify(sumRes.data));
    assert.equal(sumRes.data.success, true);
    assert.equal(sumRes.data.data.activity.total_trades, 3);
    assert.equal(sumRes.data.data.activity.buy_count, 2);
    assert.equal(sumRes.data.data.activity.sell_count, 1);
    assert.equal(sumRes.data.data.activity.winning_sells, 1);
    assert.equal(sumRes.data.data.activity.win_rate_pct, 100);
    assert.equal(sumRes.data.data.activity.total_fees_base, 5);
    assert.ok(sumRes.data.data.realized_pnl_range_base > 0);
    assert.ok(sumRes.data.data.capital_origin);
    assert.equal(typeof sumRes.data.data.capital_origin.own_capital_pct, 'number');

    // Attempt bulk-delete of buy1Id alone -> must rollback with 400 (remaining 5 < sell 8)
    const badBulk = await req('POST', '/cartera/trades/bulk-delete', {
      trade_ids: [buy1Id]
    });
    assert.equal(badBulk.status, 400, JSON.stringify(badBulk.data));
    const stillExists = db.prepare('SELECT id FROM cartera_trades WHERE id = ?').get(buy1Id);
    assert.ok(stillExists, 'buy1Id must still exist after rollback');

    // Bulk-delete sellId and buy2Id -> succeeds atomically and reverts account movements
    const okBulk = await req('POST', '/cartera/trades/bulk-delete', {
      trade_ids: [sellId, buy2Id]
    });
    assert.equal(okBulk.status, 200, JSON.stringify(okBulk.data));
    assert.equal(okBulk.data.data.deleted_count, 2);
    sellId = null;
    buy2Id = null;

    const remMovements = db.prepare('SELECT id FROM account_movements WHERE ref_type = ? AND ref_id IN (?, ?)').all('trade', b2.data.data.id, s1.data.data.id);
    assert.equal(remMovements.length, 0);
  } finally {
    for (const tid of [sellId, buy2Id, buy1Id]) {
      if (tid) {
        db.prepare('DELETE FROM account_movements WHERE ref_type = ? AND ref_id = ?').run('trade', tid);
        db.prepare('DELETE FROM cartera_trades WHERE id = ?').run(tid);
      }
    }
    if (assetId) {
      db.prepare('DELETE FROM cartera_listings WHERE asset_id = ?').run(assetId);
      db.prepare('DELETE FROM cartera_assets WHERE id = ?').run(assetId);
    }
    if (brokerId) {
      db.prepare('DELETE FROM account_movements WHERE account_id = ?').run(brokerId);
      db.prepare('DELETE FROM accounts WHERE id = ?').run(brokerId);
    }
  }
});

