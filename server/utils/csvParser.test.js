import { describe, it } from 'node:test';
import assert from 'node:assert';
import {
  detectDelimiter,
  parseCSV,
  parseAmount,
  parseDate,
  detectColumnMapping
} from './csvParser.js';

describe('CSV Parser Utilities (Argentine bank extracts)', () => {
  describe('detectDelimiter', () => {
    it('detects semicolon for Argentine CSVs', () => {
      const csv = 'Fecha;Concepto;Importe;Saldo\n2026-09-01;Coto;1500,50;50000,00\n';
      assert.strictEqual(detectDelimiter(csv), ';');
    });

    it('detects comma for standard CSVs', () => {
      const csv = 'date,description,amount\n2026-09-01,Farmacity,1250.00\n';
      assert.strictEqual(detectDelimiter(csv), ',');
    });

    it('detects tab for tab-delimited files', () => {
      const csv = 'Fecha\tDetalle\tMonto\n2026-09-01\tYPF\t4500\n';
      assert.strictEqual(detectDelimiter(csv), '\t');
    });
  });

  describe('parseCSV (RFC-4180 handling)', () => {
    it('parses standard comma-separated lines', () => {
      const csv = 'col1,col2,col3\nval1,val2,val3\nval4,val5,val6';
      const rows = parseCSV(csv);
      assert.strictEqual(rows.length, 3);
      assert.deepStrictEqual(rows[0], ['col1', 'col2', 'col3']);
      assert.deepStrictEqual(rows[1], ['val1', 'val2', 'val3']);
    });

    it('handles quoted fields with semicolons, commas and escaped quotes', () => {
      const csv = 'Fecha;Concepto;Importe\n24/09/2026;"Pago en ""Coto""; Sucursal Abasto";-1500,50\n';
      const rows = parseCSV(csv);
      assert.strictEqual(rows.length, 2);
      assert.strictEqual(rows[1][0], '24/09/2026');
      assert.strictEqual(rows[1][1], 'Pago en "Coto"; Sucursal Abasto');
      assert.strictEqual(rows[1][2], '-1500,50');
    });

    it('handles BOM character gracefully', () => {
      const csv = '\uFEFFFecha,Detalle,Monto\n2026-09-01,Test,100';
      const rows = parseCSV(csv);
      assert.strictEqual(rows[0][0], 'Fecha');
    });
  });

  describe('parseAmount', () => {
    it('parses Argentine format with dots for thousands and comma for decimal', () => {
      const res = parseAmount('$ 1.250,50');
      assert.strictEqual(res.amount, 1250.5);
      assert.strictEqual(res.isNegative, false);
    });

    it('parses negative amounts with minus or parenthesis', () => {
      const res1 = parseAmount('-1.500,25');
      assert.strictEqual(res1.amount, 1500.25);
      assert.strictEqual(res1.isNegative, true);

      const res2 = parseAmount('(50.000,00)');
      assert.strictEqual(res2.amount, 50000);
      assert.strictEqual(res2.isNegative, true);
    });

    it('parses standard dot decimal format', () => {
      const res = parseAmount('4500.75');
      assert.strictEqual(res.amount, 4500.75);
      assert.strictEqual(res.isNegative, false);
    });

    it('handles plain integers', () => {
      const res = parseAmount('-2500');
      assert.strictEqual(res.amount, 2500);
      assert.strictEqual(res.isNegative, true);
    });
  });

  describe('parseDate', () => {
    it('parses DD/MM/YYYY into YYYY-MM-DD', () => {
      const res = parseDate('24/09/2026');
      assert.strictEqual(res.date, '2026-09-24');
    });

    it('parses DD-MM-YYYY into YYYY-MM-DD', () => {
      const res = parseDate('05-08-2026');
      assert.strictEqual(res.date, '2026-08-05');
    });

    it('parses ISO format YYYY-MM-DD', () => {
      const res = parseDate('2026-11-15');
      assert.strictEqual(res.date, '2026-11-15');
    });

    it('extracts time if available in date string', () => {
      const res = parseDate('24/09/2026 14:35:20');
      assert.strictEqual(res.date, '2026-09-24');
      assert.strictEqual(res.time, '14:35');
    });

    it('handles 2-digit year DD/MM/YY', () => {
      const res = parseDate('10/05/26');
      assert.strictEqual(res.date, '2026-05-10');
    });
  });

  describe('detectColumnMapping', () => {
    it('detects Mercado Pago style headers', () => {
      const headers = ['Fecha', 'Descripción', 'Monto', 'Estado'];
      const mapping = detectColumnMapping(headers);
      assert.strictEqual(mapping.dateCol, 0);
      assert.strictEqual(mapping.descCol, 1);
      assert.strictEqual(mapping.amountCol, 2);
    });

    it('detects Santander/Galicia style headers with Débito y Crédito', () => {
      const headers = ['Fecha Operación', 'Concepto', 'Débito', 'Crédito', 'Saldo'];
      const mapping = detectColumnMapping(headers);
      assert.strictEqual(mapping.dateCol, 0);
      assert.strictEqual(mapping.descCol, 1);
      assert.strictEqual(mapping.debitCol, 2);
      assert.strictEqual(mapping.creditCol, 3);
    });
  });
});
