import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mercadoPagoCardParser, parseMpMoneyCell } from './mercadoPagoCard.js';
import { listStatementFormats, parseStatementPdf } from './index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const samplePdfPath = path.resolve(__dirname, '../../../temp/resumen-tarjeta-mercado-pago-2026-10.pdf');

test('parseMpMoneyCell parses ARS, USD, negative and ignores parenthetical FX lines', () => {
  assert.deepEqual(parseMpMoneyCell('$ 31.484,25'), { amount: 31484.25, currency: 'ARS', isNegative: false });
  assert.deepEqual(parseMpMoneyCell('-$ 8.846,20'), { amount: 8846.2, currency: 'ARS', isNegative: true });
  assert.deepEqual(parseMpMoneyCell('US$ 4,99'), { amount: 4.99, currency: 'USD', isNegative: false });
  assert.deepEqual(parseMpMoneyCell('-US$ 19,47'), { amount: 19.47, currency: 'USD', isNegative: true });
  assert.equal(parseMpMoneyCell('(ARS 2299.00)'), null);
  assert.equal(parseMpMoneyCell('728255'), null);
});

test('mercadoPagoCardParser handles year rollover, adjustments, wrapped lines and installment date option', () => {
  const syntheticDoc = {
    numPages: 2,
    fullText: 'MercadoLibre S.R.L. Este es tu resumen de enero Tarjeta de crédito DETALLE DE MOVIMIENTOS Composición del saldo del periodo anterior',
    pages: [
      {
        pageNumber: 1,
        lines: [
          { y: 775, text: 'Este es tu resumen de enero', items: [{ x: 32, y: 775, text: 'Este es tu resumen de enero' }] },
          { y: 730, text: 'Fecha de cierre', items: [{ x: 319, y: 730, text: 'Fecha de cierre' }] },
          { y: 710, text: '18 de enero', items: [{ x: 319, y: 710, text: '18 de enero' }] },
          { y: 670, text: 'Fecha de vencimiento', items: [{ x: 319, y: 670, text: 'Fecha de vencimiento' }] },
          { y: 652, text: '23 de enero', items: [{ x: 319, y: 652, text: '23 de enero' }] },
          {
            y: 502,
            text: 'Consumos $ 10.000,00 US$ 10,00',
            items: [
              { x: 66, y: 502, text: 'Consumos' },
              { x: 372, y: 502, text: '$ 10.000,00' },
              { x: 500, y: 502, text: 'US$ 10,00' }
            ]
          },
          {
            y: 471,
            text: 'Impuestos e intereses $ 1.500,00',
            items: [
              { x: 66, y: 471, text: 'Impuestos e intereses' },
              { x: 380, y: 471, text: '$ 1.500,00' }
            ]
          },
          {
            y: 409,
            text: 'Ajustes y reembolsos -$ 500,00 US$ 0,00',
            items: [
              { x: 66, y: 409, text: 'Ajustes y reembolsos' },
              { x: 400, y: 409, text: '-$ 500,00' },
              { x: 505, y: 409, text: 'US$ 0,00' }
            ]
          },
          {
            y: 363,
            text: 'Total a pagar $ 11.000,00 US$ 10,00',
            items: [
              { x: 70, y: 363, text: 'Total a pagar' },
              { x: 358, y: 363, text: '$ 11.000,00' },
              { x: 487, y: 363, text: 'US$ 10,00' }
            ]
          }
        ]
      },
      {
        pageNumber: 2,
        lines: [
          { y: 798, text: 'DETALLE DE MOVIMIENTOS', items: [{ x: 32, y: 798, text: 'DETALLE DE MOVIMIENTOS' }] },
          { y: 758, text: 'Composición del saldo del periodo anterior', items: [{ x: 50, y: 758, text: 'Composición del saldo del periodo anterior' }] },
          {
            y: 697,
            text: '19/dic Pago del resumen -$ 5.000,00',
            items: [
              { x: 40, y: 697, text: '19/dic' },
              { x: 82, y: 697, text: 'Pago del resumen' },
              { x: 427, y: 697, text: '-$ 5.000,00' }
            ]
          },
          { y: 544, text: 'Consumos', items: [{ x: 50, y: 544, text: 'Consumos' }] },
          {
            y: 461,
            text: '28/dic TIENDA SUR 2 de 3 111222 $ 10.000,00',
            items: [
              { x: 40, y: 461, text: '28/dic' },
              { x: 82, y: 461, text: 'TIENDA SUR' },
              { x: 294, y: 461, text: '2 de 3' },
              { x: 350, y: 461, text: '111222' },
              { x: 432, y: 461, text: '$ 10.000,00' }
            ]
          },
          {
            y: 449,
            text: 'SUCURSAL CENTRO',
            items: [{ x: 82, y: 449, text: 'SUCURSAL CENTRO' }]
          },
          {
            y: 437,
            text: '05/ene OPENAI 333444 US$ 10,00',
            items: [
              { x: 40, y: 437, text: '05/ene' },
              { x: 82, y: 437, text: 'OPENAI' },
              { x: 351, y: 437, text: '333444' },
              { x: 520, y: 437, text: 'US$ 10,00' }
            ]
          },
          { y: 128, text: 'Impuestos e intereses', items: [{ x: 50, y: 128, text: 'Impuestos e intereses' }] },
          {
            y: 67,
            text: '18/ene Percepción ganancias $ 1.500,00',
            items: [
              { x: 40, y: 67, text: '18/ene' },
              { x: 82, y: 67, text: 'Percepción ganancias' },
              { x: 433, y: 67, text: '$ 1.500,00' }
            ]
          },
          { y: 50, text: 'Ajustes y reembolsos', items: [{ x: 50, y: 50, text: 'Ajustes y reembolsos' }] },
          {
            y: 35,
            text: '10/ene Devolución compra -$ 500,00',
            items: [
              { x: 40, y: 35, text: '10/ene' },
              { x: 82, y: 35, text: 'Devolución compra' },
              { x: 433, y: 35, text: '-$ 500,00' }
            ]
          }
        ]
      }
    ]
  };

  assert.equal(mercadoPagoCardParser.detect(syntheticDoc), 1);

  const parsed = mercadoPagoCardParser.parse(syntheticDoc, {
    statementYear: 2027,
    useClosingDateForInstallments: true
  });

  assert.equal(parsed.statementMetadata.closingDate, '2027-01-18');
  assert.equal(parsed.statementMetadata.dueDate, '2027-01-23');
  assert.equal(parsed.statementMetadata.reconciled, true);

  const prev = parsed.movements.find((m) => m.section === 'previous_balance');
  assert.ok(prev);
  assert.equal(prev.original_date, '2026-12-19', 'December item in Jan statement must roll back to previous year');
  assert.equal(prev.selected_by_default, false);

  const inst = parsed.movements.find((m) => m.installment !== null);
  assert.ok(inst);
  assert.equal(inst.description, 'TIENDA SUR SUCURSAL CENTRO (Cuota 2/3)');
  assert.equal(inst.original_date, '2026-12-28');
  assert.equal(inst.date, '2027-01-18', 'Installment uses statement closing date when enabled');

  const usd = parsed.movements.find((m) => m.currency === 'USD');
  assert.ok(usd);
  assert.equal(usd.amount, 10);
  assert.equal(usd.date, '2027-01-05');

  const refund = parsed.movements.find((m) => m.section === 'adjustments');
  assert.ok(refund);
  assert.equal(refund.type, 'ingreso');
  assert.equal(refund.amount, 500);
  assert.equal(refund.selected_by_default, true);

  // Verify original date preserved when useClosingDateForInstallments = false
  const parsedOrig = mercadoPagoCardParser.parse(syntheticDoc, {
    statementYear: 2027,
    useClosingDateForInstallments: false
  });
  const instOrig = parsedOrig.movements.find((m) => m.installment !== null);
  assert.equal(instOrig.date, '2026-12-28');
});

test('Statement parser registry lists formats and parses sample Mercado Pago PDF if present', async (t) => {
  const formats = listStatementFormats();
  assert.ok(formats.some((f) => f.id === 'mercadopago_card'));

  if (!fs.existsSync(samplePdfPath)) {
    t.skip('Sample PDF not present in temp/');
    return;
  }

  const buffer = fs.readFileSync(samplePdfPath);
  const result = await parseStatementPdf(buffer, {
    formatId: 'auto',
    fileName: 'resumen-tarjeta-mercado-pago-2026-10.pdf'
  });

  assert.equal(result.formatId, 'mercadopago_card');
  assert.equal(result.statementMetadata.statementYear, 2026);
  assert.equal(result.statementMetadata.closingDate, '2026-10-18');
  assert.equal(result.statementMetadata.dueDate, '2026-10-23');
  assert.equal(result.statementMetadata.reconciled, true);

  assert.equal(result.statementMetadata.parsedTotals.consumos_ars, 178028.95);
  assert.equal(result.statementMetadata.parsedTotals.consumos_usd, 36.5);
  assert.equal(result.statementMetadata.parsedTotals.taxes_ars, 21919.44);
  assert.equal(result.statementMetadata.parsedTotals.total_ars, 199948.39);
  assert.equal(result.statementMetadata.parsedTotals.total_usd, 36.5);

  const consumos = result.movements.filter((m) => m.section === 'consumos');
  const taxes = result.movements.filter((m) => m.section === 'taxes');
  const prev = result.movements.filter((m) => m.section === 'previous_balance');

  assert.equal(consumos.length, 11);
  assert.equal(taxes.length, 4);
  assert.equal(prev.length, 5); // 1 row with ARS+USD + 3 single-currency rows = 5
  assert.ok(prev.every((m) => m.selected_by_default === false));
  assert.ok(consumos.every((m) => m.selected_by_default === true));
  assert.ok(taxes.every((m) => m.selected_by_default === true));

  const quotaItem = consumos.find((m) => m.installment !== null);
  assert.ok(quotaItem);
  assert.equal(quotaItem.description, 'DLO*Tienda Newells - A (Cuota 5/6)');
  assert.equal(quotaItem.original_date, '2026-06-05');
  assert.equal(quotaItem.date, '2026-10-18');
  assert.equal(quotaItem.amount, 31484.25);
});
