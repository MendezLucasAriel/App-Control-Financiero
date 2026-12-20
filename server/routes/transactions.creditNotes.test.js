import { test, describe, before, after } from 'node:test';
import assert from 'node:assert';
import express from 'express';
import { db } from '../db.js';
import transactionsRouter from './transactions.js';
import analyticsRouter from './analytics.js';
import settingsRouter from './settings.js';
import { getBalances } from '../utils/ledger.js';
import { calculatePacing } from '../services/pacingService.js';

let server;
let baseUrl;

async function req(path, options = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options
  });
  const data = await res.json();
  return { status: res.status, data };
}

describe('Transactions NC1 - Notas de Crédito y Reintegros', () => {
  const createdTxIds = [];
  let gastoCatId;
  let ingresoCatId;

  before(async () => {
    const app = express();
    app.use(express.json({ limit: '10mb' }));
    app.use('/api/transactions', transactionsRouter);
    app.use('/api/analytics', analyticsRouter);
    app.use('/api/settings', settingsRouter);

    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const { port } = server.address();
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });

    const gCat = db.prepare("SELECT id FROM categories WHERE type = 'gasto' ORDER BY id ASC LIMIT 1").get();
    const iCat = db.prepare("SELECT id FROM categories WHERE type = 'ingreso' ORDER BY id ASC LIMIT 1").get();
    gastoCatId = gCat?.id || null;
    ingresoCatId = iCat?.id || null;
  });

  after(async () => {
    for (const id of createdTxIds.reverse()) {
      try {
        db.prepare('DELETE FROM transactions WHERE id = ?').run(id);
      } catch (_) {}
    }
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  test('CRUD + herencia de categoría/moneda/microgasto + tope reintegrable + saldos por cuenta', async () => {
    const mpBefore = getBalances(2, '2099-12-31').ARS ?? 0;
    const ualaBefore = getBalances(3, '2099-12-31').ARS ?? 0;

    // 1. Crear gasto padre en cuenta 2 (Mercado Pago)
    const pRes = await req('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({
        type: 'gasto',
        amount: 100000,
        date: '2099-03-10',
        category_id: gastoCatId,
        description: 'Hotel Bariloche NC1',
        account_id: 2,
        currency: 'ARS',
        is_microexpense: 1
      })
    });
    assert.strictEqual(pRes.status, 200);
    const parent = pRes.data.data;
    createdTxIds.push(parent.id);

    // 2. Crear reintegro parcial en cuenta 3 (Ualá) sin enviar categoría ni currency explícita -> debe heredar
    const cn1Res = await req('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({
        is_credit_note: true,
        parent_transaction_id: parent.id,
        amount: 40000,
        date: '2099-04-02',
        description: 'Reintegro hotel cuota',
        account_id: 3
      })
    });
    assert.strictEqual(cn1Res.status, 200);
    const cn1 = cn1Res.data.data;
    createdTxIds.push(cn1.id);
    assert.strictEqual(cn1.type, 'ingreso');
    assert.strictEqual(cn1.is_credit_note, 1);
    assert.strictEqual(cn1.parent_transaction_id, parent.id);
    assert.strictEqual(cn1.category_id, gastoCatId);
    assert.strictEqual(cn1.currency, 'ARS');
    assert.strictEqual(cn1.is_microexpense, 1);

    // 3. Verificar saldos reales por cuenta distinta
    const mpAfter = getBalances(2, '2099-12-31').ARS ?? 0;
    const ualaAfter = getBalances(3, '2099-12-31').ARS ?? 0;
    assert.strictEqual(Math.round((mpAfter - mpBefore) * 100) / 100, -100000);
    assert.strictEqual(Math.round((ualaAfter - ualaBefore) * 100) / 100, 40000);

    // 4. Intentar reintegro que supera restante (60000 restante, mandamos 65000) -> 400
    const overRes = await req('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({
        is_credit_note: true,
        parent_transaction_id: parent.id,
        amount: 65000,
        date: '2099-04-05',
        description: 'Exceso',
        account_id: 3
      })
    });
    assert.strictEqual(overRes.status, 400);
    assert.ok((overRes.data.message || overRes.data.error || '').includes('supera el monto'));

    // 5. Intentar reducir el gasto padre por debajo de lo ya reintegrado -> 400
    const shrinkRes = await req(`/api/transactions/${parent.id}`, {
      method: 'PUT',
      body: JSON.stringify({ amount: 30000 })
    });
    assert.strictEqual(shrinkRes.status, 400);

    // 6. GET /api/transactions para el mes del padre enriquece credit_notes aunque el reintegro sea de otro mes
    const listRes = await req('/api/transactions?month=2099-03');
    assert.strictEqual(listRes.status, 200);
    const enrichedParent = listRes.data.data.find(t => t.id === parent.id);
    assert.ok(enrichedParent);
    assert.strictEqual(enrichedParent.credit_notes.length, 1);
    assert.strictEqual(enrichedParent.reimbursed_amount, 40000);
    assert.strictEqual(enrichedParent.net_amount, 60000);

    // 7. Filtro ?type=nota_credito en mes del reintegro
    const cnListRes = await req('/api/transactions?month=2099-04&type=nota_credito');
    assert.strictEqual(cnListRes.status, 200);
    assert.strictEqual(cnListRes.data.data.length, 1);
    assert.strictEqual(cnListRes.data.data[0].id, cn1.id);
    assert.strictEqual(cnListRes.data.data[0].parent_description, 'Hotel Bariloche NC1');
  });

  test('Validaciones: nota de crédito suelta con categoría ingreso (400), padre inexistente (404), padre ingreso o NC (400)', async () => {
    // Padre inexistente
    const nfRes = await req('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({
        is_credit_note: true,
        parent_transaction_id: 99999999,
        amount: 1000,
        date: '2099-05-01',
        description: 'Padre missing',
        account_id: 2
      })
    });
    assert.strictEqual(nfRes.status, 404);

    // Padre es un ingreso común
    const incRes = await req('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({
        type: 'ingreso',
        amount: 50000,
        date: '2099-05-01',
        category_id: ingresoCatId,
        description: 'Sueldo Mayo',
        account_id: 2
      })
    });
    assert.strictEqual(incRes.status, 200);
    createdTxIds.push(incRes.data.data.id);

    const linkIncRes = await req('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({
        is_credit_note: true,
        parent_transaction_id: incRes.data.data.id,
        amount: 1000,
        date: '2099-05-02',
        description: 'Link a ingreso',
        account_id: 2
      })
    });
    assert.strictEqual(linkIncRes.status, 400);

    // Nota de crédito suelta con categoría de ingreso -> 400
    if (ingresoCatId) {
      const looseBadCat = await req('/api/transactions', {
        method: 'POST',
        body: JSON.stringify({
          is_credit_note: true,
          parent_transaction_id: null,
          amount: 2500,
          date: '2099-05-02',
          category_id: ingresoCatId,
          description: 'Suelta con cat ingreso',
          account_id: 2
        })
      });
      assert.strictEqual(looseBadCat.status, 400);
    }

    // Nota de crédito suelta con categoría de gasto -> 200
    const looseOk = await req('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({
        is_credit_note: true,
        parent_transaction_id: null,
        amount: 2500,
        date: '2099-05-02',
        category_id: gastoCatId,
        description: 'Cashback super',
        account_id: 2
      })
    });
    assert.strictEqual(looseOk.status, 200);
    createdTxIds.push(looseOk.data.data.id);

    // Intentar vincular una nota de crédito a otra nota de crédito -> 400
    const nestedCn = await req('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({
        is_credit_note: true,
        parent_transaction_id: looseOk.data.data.id,
        amount: 500,
        date: '2099-05-03',
        description: 'NC anidada',
        account_id: 2
      })
    });
    assert.strictEqual(nestedCn.status, 400);
  });

  test('Analytics monthly/projection/distribution y Pacing netean en mes efectivo del gasto padre', async () => {
    // Limpiar cualquier dato residual en 2019-09..2020-01 si existiera
    db.prepare("DELETE FROM transactions WHERE substr(date, 1, 7) IN ('2019-09', '2019-10', '2019-11', '2019-12', '2020-01')").run();

    // Meses previos para B_3m (2019-09..2019-11) con gasto en 2019-09 = 60000 y reintegro en 2019-10 = 15000 -> neto 2019-09 = 45000
    const prevExp = await req('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({
        type: 'gasto',
        amount: 60000,
        date: '2019-09-15',
        category_id: gastoCatId,
        description: 'Gasto sep 2019',
        account_id: 2
      })
    });
    createdTxIds.push(prevExp.data.data.id);

    const prevCn = await req('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({
        is_credit_note: true,
        parent_transaction_id: prevExp.data.data.id,
        amount: 15000,
        date: '2019-10-02',
        description: 'Reintegro sep en oct',
        account_id: 3
      })
    });
    createdTxIds.push(prevCn.data.data.id);

    // Mes objetivo 2019-12: sueldo 200000, gasto 80000 en 2019-12, reintegro 30000 en 2020-01 (otro mes!)
    const inc = await req('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({
        type: 'ingreso',
        amount: 200000,
        date: '2019-12-01',
        category_id: ingresoCatId,
        description: 'Ingreso dic 2019',
        account_id: 2
      })
    });
    createdTxIds.push(inc.data.data.id);

    const exp = await req('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({
        type: 'gasto',
        amount: 80000,
        date: '2019-12-10',
        category_id: gastoCatId,
        description: 'Gasto dic 2019',
        account_id: 2
      })
    });
    createdTxIds.push(exp.data.data.id);

    const cnNextMonth = await req('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({
        is_credit_note: true,
        parent_transaction_id: exp.data.data.id,
        amount: 30000,
        date: '2020-01-03',
        description: 'Reintegro dic en ene',
        account_id: 3
      })
    });
    createdTxIds.push(cnNextMonth.data.data.id);

    // Analytics monthly 2019-12 -> net expense 50000, income 200000 (no incluye 30000)
    const monthlyRes = await req('/api/analytics/monthly?month=2019-12');
    assert.strictEqual(monthlyRes.status, 200);
    assert.strictEqual(monthlyRes.data.data.summary.total_income, 200000);
    assert.strictEqual(monthlyRes.data.data.summary.total_expenses, 50000);
    assert.strictEqual(monthlyRes.data.data.summary.total_variable_expenses, 50000);

    // Analytics projection 2019-12
    const projRes = await req('/api/analytics/projection?month=2019-12');
    assert.strictEqual(projRes.status, 200);
    assert.strictEqual(projRes.data.data.base_income, 200000);

    // Analytics distribution 2019-12 (gasto) & 2020-01 (ingreso no incluye reintegro)
    const distExp = await req('/api/analytics/distribution?month=2019-12&period=current&type=gasto');
    assert.strictEqual(distExp.status, 200);
    assert.strictEqual(distExp.data.data.total_amount, 50000);

    const distIncJan = await req('/api/analytics/distribution?month=2020-01&period=current&type=ingreso');
    assert.strictEqual(distIncJan.status, 200);
    assert.strictEqual(distIncJan.data.data.total_amount, 0);

    // Pacing 2019-12 -> V_t = 50000, B_3m = 45000 (1 mes activo en ventana de 3)
    const pacing = calculatePacing(db, { month: '2019-12', currency: 'ARS' });
    assert.strictEqual(pacing.variable_expenses.accumulated, 50000);
    assert.strictEqual(pacing.variable_expenses.benchmark_3m, 45000);
  });

  test('Settings backup/restore preserva is_credit_note y parent_transaction_id aunque el JSON esté desordenado', async () => {
    const pRes = await req('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({
        type: 'gasto',
        amount: 25000,
        date: '2097-06-10',
        category_id: gastoCatId,
        description: 'Gasto Backup NC1',
        account_id: 2
      })
    });
    const parent = pRes.data.data;
    createdTxIds.push(parent.id);

    const cnRes = await req('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({
        is_credit_note: true,
        parent_transaction_id: parent.id,
        amount: 10000,
        date: '2097-06-12',
        description: 'Reintegro Backup NC1',
        account_id: 3
      })
    });
    const cn = cnRes.data.data;
    createdTxIds.push(cn.id);

    const backupRes = await req('/api/settings/backup');
    assert.strictEqual(backupRes.status, 200);
    const payload = backupRes.data;

    // Forzar que la nota de crédito aparezca ANTES que su padre en el array transactions
    const reversedTx = [
      ...payload.transactions.filter(t => t.is_credit_note === 1),
      ...payload.transactions.filter(t => !t.is_credit_note)
    ];
    payload.transactions = reversedTx;

    const restoreRes = await req('/api/settings/restore', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    assert.strictEqual(restoreRes.status, 200);

    const restoredCn = db.prepare('SELECT is_credit_note, parent_transaction_id, type, amount FROM transactions WHERE id = ?').get(cn.id);
    assert.ok(restoredCn);
    assert.strictEqual(restoredCn.is_credit_note, 1);
    assert.strictEqual(restoredCn.parent_transaction_id, parent.id);
    assert.strictEqual(restoredCn.type, 'ingreso');
    assert.strictEqual(restoredCn.amount, 10000);
  });

  test('DELETE /api/transactions/:id elimina en cascada los reintegros hijos y revierte saldos', async () => {
    const mpBefore = getBalances(2, '2099-12-31').ARS ?? 0;
    const ualaBefore = getBalances(3, '2099-12-31').ARS ?? 0;
    const cashBefore = getBalances(1, '2099-12-31').ARS ?? 0;

    const pRes = await req('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({
        type: 'gasto',
        amount: 40000,
        date: '2098-07-10',
        category_id: gastoCatId,
        description: 'Gasto Padre Cascada',
        account_id: 2
      })
    });
    assert.strictEqual(pRes.status, 200);
    const parentId = pRes.data.data.id;
    createdTxIds.push(parentId);

    const cn1Res = await req('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({
        is_credit_note: true,
        parent_transaction_id: parentId,
        amount: 15000,
        date: '2098-07-11',
        description: 'Reintegro Hijo 1',
        account_id: 3
      })
    });
    assert.strictEqual(cn1Res.status, 200);
    const cn1Id = cn1Res.data.data.id;
    createdTxIds.push(cn1Id);

    const cn2Res = await req('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({
        is_credit_note: true,
        parent_transaction_id: parentId,
        amount: 5000,
        date: '2098-07-12',
        description: 'Reintegro Hijo 2',
        account_id: 1
      })
    });
    assert.strictEqual(cn2Res.status, 200);
    const cn2Id = cn2Res.data.data.id;
    createdTxIds.push(cn2Id);

    // Loose credit note must NOT be deleted when parent is deleted
    const looseRes = await req('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({
        is_credit_note: true,
        parent_transaction_id: null,
        amount: 2000,
        date: '2098-07-12',
        category_id: gastoCatId,
        description: 'Reintegro Suelto No Borrar',
        account_id: 3
      })
    });
    assert.strictEqual(looseRes.status, 200);
    const looseId = looseRes.data.data.id;
    createdTxIds.push(looseId);

    const delRes = await req(`/api/transactions/${parentId}`, { method: 'DELETE' });
    assert.strictEqual(delRes.status, 200);
    assert.strictEqual(delRes.data.deleted_children_count, 2);

    assert.strictEqual(db.prepare('SELECT id FROM transactions WHERE id = ?').get(parentId), undefined);
    assert.strictEqual(db.prepare('SELECT id FROM transactions WHERE id = ?').get(cn1Id), undefined);
    assert.strictEqual(db.prepare('SELECT id FROM transactions WHERE id = ?').get(cn2Id), undefined);
    assert.ok(db.prepare('SELECT id FROM transactions WHERE id = ?').get(looseId), 'Loose credit note should remain intact');

    // Verify account balances reverted cleanly (only looseId +2000 remains in Uala)
    assert.strictEqual(Math.round(((getBalances(2, '2099-12-31').ARS ?? 0) - mpBefore) * 100) / 100, 0);
    assert.strictEqual(Math.round(((getBalances(3, '2099-12-31').ARS ?? 0) - ualaBefore) * 100) / 100, 2000);
    assert.strictEqual(Math.round(((getBalances(1, '2099-12-31').ARS ?? 0) - cashBefore) * 100) / 100, 0);
  });
});
