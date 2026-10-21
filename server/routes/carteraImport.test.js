import test, { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import * as carteraImportModule from './carteraImport.js';
import * as dbModule from '../db.js';

const carteraImportRouter = carteraImportModule.default || carteraImportModule.carteraImportRouter || carteraImportModule.router;
const db = dbModule.default || dbModule.db;

function extractData(body) {
  return (body && body.data !== undefined) ? body.data : body;
}

function makeIbkrCsv(rows) {
  const header = 'ClientAccountID,Symbol,TradeDate,DateTime,Buy/Sell,Quantity,TradePrice,IBCommission,Proceeds,CostBasis,NetCash,FifoPnlRealized,CurrencyPrimary,AssetClass,Description,Conid,ISIN,FIGI,ListingExchange,Multiplier,TransactionType,IBCommissionCurrency,IBExecID,LevelOfDetail';
  const lines = rows.map((r) => {
    return [
      r.account || 'U9999991',
      r.symbol || 'ZZI1',
      r.tradeDate || '20261015',
      r.dateTime || '20261015;143000',
      r.buySell || 'BUY',
      r.quantity || '10',
      r.price || '150.00',
      r.commission || '-1.00',
      '0', '0', '0', '0',
      r.currency || 'USD',
      r.assetClass || 'STK',
      r.description || 'Test Asset',
      r.conid || '999001',
      r.isin || 'US9990011000',
      '',
      r.exchange || 'NASDAQ',
      r.multiplier || '1',
      r.transactionType || 'ExchTrade',
      r.commissionCurrency || (r.currency || 'USD'),
      r.execId || 'EXEC_TEST_1',
      r.levelOfDetail || 'EXECUTION'
    ].join(',');
  });
  return [header, ...lines].join('\n');
}

describe('carteraImport HTTP Integration Tests', () => {
  let server;
  let baseUrl;
  let testAccountId;
  let assetZzi1Id;
  let listingZzi1Id;
  let assetOvId;
  let listingOvId;
  let assetUndoId;
  let listingUndoId;
  const createdBatchIds = [];

  before(async () => {
    const app = express();
    app.use(express.json({ limit: '10mb' }));
    app.use('/api/cartera/import', carteraImportRouter);

    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    baseUrl = `http://127.0.0.1:${port}/api/cartera/import`;

    // 1. Crear cuenta broker de prueba según columnas existentes en accounts
    const accCols = db.prepare('PRAGMA table_info(accounts)').all().map((c) => c.name);
    const accInsertCols = [];
    const accInsertVals = [];
    if (accCols.includes('name')) { accInsertCols.push('name'); accInsertVals.push('IBKR Test Broker Account'); }
    if (accCols.includes('type')) { accInsertCols.push('type'); accInsertVals.push('broker'); }
    if (accCols.includes('currency')) { accInsertCols.push('currency'); accInsertVals.push('USD'); }
    if (accCols.includes('is_active')) { accInsertCols.push('is_active'); accInsertVals.push(1); }
    if (accCols.includes('description')) { accInsertCols.push('description'); accInsertVals.push('Test broker'); }

    const accInfo = db.prepare(`
      INSERT INTO accounts (${accInsertCols.join(',')})
      VALUES (${accInsertCols.map(() => '?').join(',')})
    `).run(...accInsertVals);
    testAccountId = Number(accInfo.lastInsertRowid);

    // Helper para insertar cartera_assets según columnas de la tabla
    const assetCols = db.prepare('PRAGMA table_info(cartera_assets)').all().map((c) => c.name);
    const insertAsset = (symbol, name) => {
      const cols = [];
      const vals = [];
      if (assetCols.includes('symbol')) { cols.push('symbol'); vals.push(symbol); }
      if (assetCols.includes('ticker') && !assetCols.includes('symbol')) { cols.push('ticker'); vals.push(symbol); }
      if (assetCols.includes('name')) { cols.push('name'); vals.push(name); }
      if (assetCols.includes('asset_class')) { cols.push('asset_class'); vals.push('stock'); }
      if (assetCols.includes('currency')) { cols.push('currency'); vals.push('USD'); }
      const info = db.prepare(`
        INSERT INTO cartera_assets (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})
      `).run(...vals);
      return Number(info.lastInsertRowid);
    };

    // 2. Crear activo registrado ZZI1
    assetZzi1Id = insertAsset('ZZI1', 'Synthetic Test Asset 1');
    const listing1 = db.prepare(`
      INSERT INTO cartera_listings (asset_id, ticker, exchange, currency, is_primary, ibkr_conid)
      VALUES (?, 'ZZI1', 'NASDAQ', 'USD', 1, NULL)
    `).run(assetZzi1Id);
    listingZzi1Id = Number(listing1.lastInsertRowid);

    // 3. Crear activo para sobreventa ZZI_OV
    assetOvId = insertAsset('ZZI_OV', 'Synthetic Short Asset');
    const listing2 = db.prepare(`
      INSERT INTO cartera_listings (asset_id, ticker, exchange, currency, is_primary, ibkr_conid)
      VALUES (?, 'ZZI_OV', 'NASDAQ', 'USD', 1, '999006')
    `).run(assetOvId);
    listingOvId = Number(listing2.lastInsertRowid);

    // 4. Crear activo para undo ZZI_UNDO
    assetUndoId = insertAsset('ZZI_UNDO', 'Synthetic Undo Asset');
    const listing3 = db.prepare(`
      INSERT INTO cartera_listings (asset_id, ticker, exchange, currency, is_primary, ibkr_conid)
      VALUES (?, 'ZZI_UNDO', 'NASDAQ', 'USD', 1, '999007')
    `).run(assetUndoId);
    listingUndoId = Number(listing3.lastInsertRowid);
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }

    try {
      // Limpieza de datos sintéticos
      db.prepare("DELETE FROM cartera_trades WHERE external_id LIKE 'EXEC_T%' OR notes = 'manual_test_dep'").run();
      for (const bId of createdBatchIds) {
        db.prepare('DELETE FROM cartera_import_batches WHERE id = ?').run(bId);
      }
      db.prepare("DELETE FROM cartera_import_batches WHERE source = 'ibkr' AND file_name LIKE '%test%'").run();
      if (testAccountId) {
        db.prepare('DELETE FROM account_movements WHERE account_id = ?').run(testAccountId);
        db.prepare('DELETE FROM accounts WHERE id = ?').run(testAccountId);
      }
      if (listingZzi1Id) db.prepare('DELETE FROM cartera_listings WHERE id = ?').run(listingZzi1Id);
      if (listingOvId) db.prepare('DELETE FROM cartera_listings WHERE id = ?').run(listingOvId);
      if (listingUndoId) db.prepare('DELETE FROM cartera_listings WHERE id = ?').run(listingUndoId);
      if (assetZzi1Id) db.prepare('DELETE FROM cartera_assets WHERE id = ?').run(assetZzi1Id);
      if (assetOvId) db.prepare('DELETE FROM cartera_assets WHERE id = ?').run(assetOvId);
      if (assetUndoId) db.prepare('DELETE FROM cartera_assets WHERE id = ?').run(assetUndoId);
    } catch {
      // Ignorar errores de limpieza final en teardown
    }
  });

  it('Caso 1 (Preview): clasifica filas correctamente como new, unmapped e invalid', async () => {
    const csv = makeIbkrCsv([
      { symbol: 'ZZI1', execId: 'EXEC_T1_1', conid: '999001', isin: 'US9990011000' },
      { symbol: 'ZZI2', execId: 'EXEC_T1_2', conid: '999002', isin: 'US9990021000' },
      { symbol: 'ZZI3', execId: 'EXEC_T1_3', conid: '999003', isin: 'US9990031000', assetClass: 'OPT' }
    ]);

    const res = await fetch(`${baseUrl}/ibkr/preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ csv_text: csv })
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    const data = extractData(body);

    assert.ok(data.rows && data.rows.length >= 3);
    const rowNew = data.rows.find((r) => (r.symbol === 'ZZI1' || r.parsed?.symbol === 'ZZI1'));
    const rowUnmapped = data.rows.find((r) => (r.symbol === 'ZZI2' || r.parsed?.symbol === 'ZZI2'));
    const rowInvalid = data.rows.find((r) => (r.symbol === 'ZZI3' || r.parsed?.symbol === 'ZZI3'));

    assert.ok(rowNew, 'Debe existir fila para ZZI1');
    assert.equal(rowNew.status, 'new');

    assert.ok(rowUnmapped, 'Debe existir fila para ZZI2');
    assert.equal(rowUnmapped.status, 'unmapped');

    assert.ok(rowInvalid, 'Debe existir fila para ZZI3');
    assert.equal(rowInvalid.status, 'invalid');

    assert.equal(data.summary.new, 1);
    assert.equal(data.summary.unmapped, 1);
    assert.equal(data.summary.invalid, 1);
  });

  it('Caso 2 (Confirm sin cuenta destino): responde HTTP 400', async () => {
    const csv = makeIbkrCsv([
      { symbol: 'ZZI1', execId: 'EXEC_T2_BUY', conid: '999001', isin: 'US9990011000' }
    ]);

    const res = await fetch(`${baseUrl}/ibkr/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ csv_text: csv, account_map: {} })
    });

    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.success, false);
    assert.ok(body.error);
  });

  it('Caso 3 (Confirmación exitosa): responde 201, crea trade, descuenta saldo y asigna conid', async () => {
    const csv = makeIbkrCsv([
      {
        symbol: 'ZZI1',
        execId: 'EXEC_T3_BUY',
        conid: '999001',
        isin: 'US9990011000',
        quantity: '10',
        price: '150.00',
        commission: '-1.50'
      }
    ]);

    const res = await fetch(`${baseUrl}/ibkr/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        csv_text: csv,
        file_name: 'test_c3.csv',
        account_map: { U9999991: testAccountId }
      })
    });

    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.success, true);
    const data = extractData(body);
    assert.equal(data.imported, 1);
    assert.ok(data.batch_id);
    createdBatchIds.push(data.batch_id);

    // 1. Trade en BD
    const trade = db.prepare('SELECT * FROM cartera_trades WHERE external_id = ?').get('EXEC_T3_BUY');
    assert.ok(trade);
    assert.equal(trade.source, 'ibkr');
    assert.equal(trade.batch_id, data.batch_id);
    assert.equal(trade.account_id, testAccountId);
    assert.equal(trade.trade_type, 'buy');

    // 2. Descuento de saldo en account_movements
    const movement = db.prepare("SELECT * FROM account_movements WHERE ref_type = 'trade' AND ref_id = ?").get(trade.id);
    assert.ok(movement);
    assert.equal(movement.account_id, testAccountId);
    assert.ok(movement.amount < 0, 'La compra debe restar saldo en la cuenta broker');

    // 3. Asignación de ibkr_conid en cartera_listings
    const listing = db.prepare('SELECT ibkr_conid FROM cartera_listings WHERE id = ?').get(listingZzi1Id);
    assert.equal(listing.ibkr_conid, '999001');
  });

  it('Caso 4 (Idempotencia y duplicados): segundo preview marca duplicate y segundo confirm responde 400', async () => {
    const csv = makeIbkrCsv([
      {
        symbol: 'ZZI1',
        execId: 'EXEC_T3_BUY',
        conid: '999001',
        isin: 'US9990011000',
        quantity: '10',
        price: '150.00',
        commission: '-1.50'
      }
    ]);

    // Segundo preview
    const resPrev = await fetch(`${baseUrl}/ibkr/preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ csv_text: csv })
    });
    assert.equal(resPrev.status, 200);
    const bodyPrev = await resPrev.json();
    const dataPrev = extractData(bodyPrev);
    assert.equal(dataPrev.summary.duplicate, 1);
    assert.equal(dataPrev.summary.new, 0);

    // Segundo confirm
    const resConf = await fetch(`${baseUrl}/ibkr/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        csv_text: csv,
        account_map: { U9999991: testAccountId }
      })
    });
    assert.equal(resConf.status, 400);
    const bodyConf = await resConf.json();
    assert.equal(bodyConf.success, false);
  });

  it('Caso 5 (Reconocimiento por conid): reconoce activo si el ticker cambió pero mantiene Conid', async () => {
    // ZZI1 tiene ibkr_conid = '999001' desde el Caso 3.
    // Enviamos un nuevo trade con ticker alterado 'ZZI1_CHANGED', pero mismo conid '999001'.
    const csv = makeIbkrCsv([
      {
        symbol: 'ZZI1_CHANGED',
        execId: 'EXEC_T5_CONID',
        conid: '999001',
        isin: 'US9990011000',
        quantity: '5',
        price: '160.00'
      }
    ]);

    const res = await fetch(`${baseUrl}/ibkr/preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ csv_text: csv })
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    const data = extractData(body);
    const row = data.rows[0];
    assert.equal(row.status, 'new', 'Debe reconocerse como new y no como unmapped gracias al Conid');
    assert.equal(row.listing_id, listingZzi1Id);
  });

  it('Caso 6 (Sobreventa y bloqueo): rechaza con 400 y no deja lotes corruptos', async () => {
    // Venta sin compras previas sobre ZZI_OV
    const csv = makeIbkrCsv([
      {
        symbol: 'ZZI_OV',
        execId: 'EXEC_T6_SHORT',
        conid: '999006',
        isin: 'US9990061000',
        buySell: 'SELL',
        quantity: '-10',
        price: '200.00'
      }
    ]);

    const res = await fetch(`${baseUrl}/ibkr/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        csv_text: csv,
        account_map: { U9999991: testAccountId }
      })
    });

    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.success, false);
    const errText = JSON.stringify(body);
    assert.ok(errText.includes('INSUFFICIENT_QUANTITY') || errText.toLowerCase().includes('insufficient'));

    // Verificar que no se guardó el trade
    const trade = db.prepare('SELECT * FROM cartera_trades WHERE external_id = ?').get('EXEC_T6_SHORT');
    assert.equal(trade, undefined);
  });

  it('Caso 7 (Deshacer lotes): revierte trades y movimientos, responde 404 al repetir y 400 si hay venta dependiente', async () => {
    // 7a. Crear e importar lote para ZZI_UNDO
    const csvA = makeIbkrCsv([
      {
        symbol: 'ZZI_UNDO',
        execId: 'EXEC_T7_UNDO_1',
        conid: '999007',
        isin: 'US9990071000',
        quantity: '10',
        price: '100.00'
      }
    ]);

    const resConfA = await fetch(`${baseUrl}/ibkr/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        csv_text: csvA,
        file_name: 'test_undo.csv',
        account_map: { U9999991: testAccountId }
      })
    });
    assert.equal(resConfA.status, 201);
    const batchIdA = extractData(await resConfA.json()).batch_id;

    // Verificar que se creó
    const tradeBefore = db.prepare('SELECT * FROM cartera_trades WHERE batch_id = ?').get(batchIdA);
    assert.ok(tradeBefore);

    // Revertir con DELETE
    const resDel = await fetch(`${baseUrl}/batches/${batchIdA}`, { method: 'DELETE' });
    assert.equal(resDel.status, 200);

    // Verificar eliminación
    const tradeAfter = db.prepare('SELECT * FROM cartera_trades WHERE batch_id = ?').get(batchIdA);
    assert.equal(tradeAfter, undefined);
    const movAfter = db.prepare("SELECT * FROM account_movements WHERE ref_type = 'trade' AND ref_id = ?").get(tradeBefore.id);
    assert.equal(movAfter, undefined);
    const batchAfter = db.prepare('SELECT * FROM cartera_import_batches WHERE id = ?').get(batchIdA);
    assert.equal(batchAfter, undefined);

    // 7b. Segundo DELETE responde 404
    const resDelAgain = await fetch(`${baseUrl}/batches/${batchIdA}`, { method: 'DELETE' });
    assert.equal(resDelAgain.status, 404);

    // 7c. Crear lote B y venta posterior dependiente
    const csvB = makeIbkrCsv([
      {
        symbol: 'ZZI_UNDO',
        execId: 'EXEC_T7_UNDO_DEP',
        conid: '999007',
        isin: 'US9990071000',
        quantity: '10',
        price: '100.00',
        tradeDate: '20261010'
      }
    ]);
    const resConfB = await fetch(`${baseUrl}/ibkr/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        csv_text: csvB,
        file_name: 'test_dep.csv',
        account_map: { U9999991: testAccountId }
      })
    });
    assert.equal(resConfB.status, 201);
    const batchIdB = extractData(await resConfB.json()).batch_id;
    createdBatchIds.push(batchIdB);

    // Insertar venta manual que consume parte del lote B
    db.prepare(`
      INSERT INTO cartera_trades (listing_id, account_id, trade_type, quantity, price, fee, date, source, notes)
      VALUES (?, ?, 'sell', '5', 120.00, 0, '2026-10-20', 'manual', 'manual_test_dep')
    `).run(listingUndoId, testAccountId);

    // Intentar revertir lote B debe fallar con 400 por sobreventa resultante
    const resDelB = await fetch(`${baseUrl}/batches/${batchIdB}`, { method: 'DELETE' });
    assert.equal(resDelB.status, 400);

    const batchStillExists = db.prepare('SELECT * FROM cartera_import_batches WHERE id = ?').get(batchIdB);
    assert.ok(batchStillExists, 'El lote dependiente no debió eliminarse');
  });

  it('Caso 8 (Validación de payload): responde 400 ante payloads vacíos o CSV sin cabeceras Trades', async () => {
    // 1. Preview con payload vacío
    const res1 = await fetch(`${baseUrl}/ibkr/preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({})
    });
    assert.equal(res1.status, 400);

    // 2. Preview con string vacío
    const res2 = await fetch(`${baseUrl}/ibkr/preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ csv_text: '   ' })
    });
    assert.equal(res2.status, 400);

    // 3. Preview con CSV sin cabeceras Trades requeridas
    const res3 = await fetch(`${baseUrl}/ibkr/preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ csv_text: 'columna1,columna2,columna3\nval1,val2,val3' })
    });
    assert.equal(res3.status, 400);

    // 4. Confirm con payload vacío
    const res4 = await fetch(`${baseUrl}/ibkr/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({})
    });
    assert.equal(res4.status, 400);

    // 5. Confirm con string vacío
    const res5 = await fetch(`${baseUrl}/ibkr/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ csv_text: '', account_map: { U9999991: testAccountId } })
    });
    assert.equal(res5.status, 400);
  });
});
