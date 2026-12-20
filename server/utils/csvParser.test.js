import { describe, it } from 'node:test';
import assert from 'node:assert';
import {
  detectDelimiter,
  parseCSV,
  parseAmount,
  parseDate,
  parseCurrency,
  parseBoolCell,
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

    it('handles empty, null or whitespace input returning default comma', () => {
      assert.strictEqual(detectDelimiter(''), ',');
      assert.strictEqual(detectDelimiter(null), ',');
      assert.strictEqual(detectDelimiter(undefined), ',');
      assert.strictEqual(detectDelimiter('   \n  \n'), ',');
    });

    it('filters empty lines at top so leading blank lines do not hide delimiter', () => {
      const csv = '\n\n\n\n\nFecha;Concepto;Monto\n2026-10-10;Super;1200\n';
      assert.strictEqual(detectDelimiter(csv), ';');
    });

    it('returns comma when text has no delimiters at all (zero counts)', () => {
      assert.strictEqual(detectDelimiter('SoloUnaPalabraSinDelimitador'), ',');
    });

    it('chooses tab over comma when tabs are more frequent than commas', () => {
      const csv = 'col1\tcol2\tcol3\nval1\tval2\tval3';
      assert.strictEqual(detectDelimiter(csv), '\t');
    });

    it('prefers comma over tab on exact tie', () => {
      const csv = 'col1,col2\tval1';
      assert.strictEqual(detectDelimiter(csv), ',');
    });

    it('chooses comma when semicolons are zero and commas are present', () => {
      const csv = 'a,b,c\n1,2,3';
      assert.strictEqual(detectDelimiter(csv), ',');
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

    it('handles empty input returning empty array', () => {
      assert.deepStrictEqual(parseCSV(''), []);
      assert.deepStrictEqual(parseCSV(null), []);
      assert.deepStrictEqual(parseCSV(undefined), []);
    });

    it('handles CRLF (\\r\\n) and standalone CR (\\r) line breaks properly', () => {
      const csv = "h1;h2\r\nv1;v2\r\nv3;v4\r";
      const rows = parseCSV(csv, ';');
      assert.strictEqual(rows.length, 3);
      assert.deepStrictEqual(rows[0], ['h1', 'h2']);
      assert.deepStrictEqual(rows[1], ['v1', 'v2']);
      assert.deepStrictEqual(rows[2], ['v3', 'v4']);
    });

    it('handles legacy standalone CR without swallowing next row characters', () => {
      const csv = "h1,h2\rval1,val2";
      const rows = parseCSV(csv, ',');
      assert.strictEqual(rows.length, 2);
      assert.deepStrictEqual(rows[1], ['val1', 'val2']);
    });

    it('skips lines where all cells are empty string', () => {
      const csv = "col1,col2\n,\nval1,val2\n";
      const rows = parseCSV(csv, ',');
      assert.strictEqual(rows.length, 2);
      assert.deepStrictEqual(rows[0], ['col1', 'col2']);
      assert.deepStrictEqual(rows[1], ['val1', 'val2']);
    });

    it('skips consecutive CRLF empty lines and trailing newlines without ghost rows', () => {
      const csv = "col1;col2\r\n\r\nval1;val2\r\n\r\n";
      const rows = parseCSV(csv, ';');
      assert.strictEqual(rows.length, 2);
      assert.deepStrictEqual(rows[0], ['col1', 'col2']);
      assert.deepStrictEqual(rows[1], ['val1', 'val2']);
    });

    it('skips empty lines and whitespace lines', () => {
      const csv = "col1;col2\n\nval1;val2\n  \nval3;val4\n";
      const rows = parseCSV(csv, ';');
      assert.strictEqual(rows.length, 3);
    });

    it('handles final row without trailing newline', () => {
      const csv = "a,b\n1,2";
      const rows = parseCSV(csv, ',');
      assert.strictEqual(rows.length, 2);
      assert.deepStrictEqual(rows[1], ['1', '2']);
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

    it('parses amounts with trailing minus (SAP banking export format)', () => {
      const res = parseAmount('3500,50-');
      assert.strictEqual(res.amount, 3500.5);
      assert.strictEqual(res.isNegative, true);
    });

    it('parses standard dot decimal format and US comma thousands format', () => {
      const res = parseAmount('4500.75');
      assert.strictEqual(res.amount, 4500.75);
      assert.strictEqual(res.isNegative, false);

      const resUS = parseAmount('1,250.50');
      assert.strictEqual(resUS.amount, 1250.5);
      assert.strictEqual(resUS.isNegative, false);
    });

    it('parses single comma with 1 or 2 decimals or thousand commas without dot', () => {
      const res1Dec = parseAmount('1250,5');
      assert.strictEqual(res1Dec.amount, 1250.5);

      const resThousand = parseAmount('1,500');
      assert.strictEqual(resThousand.amount, 1500);
    });

    it('handles numeric numbers directly including zero and negative', () => {
      const resZero = parseAmount(0);
      assert.strictEqual(resZero.amount, 0);
      assert.strictEqual(resZero.isNegative, false); // 0 must NOT be negative!

      const resPos = parseAmount(100.5);
      assert.strictEqual(resPos.amount, 100.5);
      assert.strictEqual(resPos.isNegative, false);

      const resNeg = parseAmount(-100.5);
      assert.strictEqual(resNeg.amount, 100.5);
      assert.strictEqual(resNeg.isNegative, true);
    });

    it('handles null, undefined, objects, non-string and non-numeric artifacts', () => {
      assert.deepStrictEqual(parseAmount(''), { amount: 0, isNegative: false, raw: '' });
      assert.deepStrictEqual(parseAmount(null), { amount: 0, isNegative: false, raw: '' });
      assert.deepStrictEqual(parseAmount(undefined), { amount: 0, isNegative: false, raw: '' });
      assert.deepStrictEqual(parseAmount({}), { amount: 0, isNegative: false, raw: '' });
      assert.deepStrictEqual(parseAmount('abc'), { amount: 0, isNegative: false, raw: 'abc' });
    });

    it('handles plain integer strings', () => {
      const res = parseAmount('-2500');
      assert.strictEqual(res.amount, 2500);
      assert.strictEqual(res.isNegative, true);

      const resPosInt = parseAmount('5000');
      assert.strictEqual(resPosInt.amount, 5000);
      assert.strictEqual(resPosInt.isNegative, false);
    });
  });

  describe('parseDate', () => {
    it('parses DD/MM/YYYY into YYYY-MM-DD', () => {
      const res = parseDate('24/09/2026');
      assert.strictEqual(res.date, '2026-09-24');
      assert.strictEqual(res.time, null);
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

    it('handles null, undefined, empty string or non-string inputs returning null', () => {
      assert.strictEqual(parseDate(null), null);
      assert.strictEqual(parseDate(undefined), null);
      assert.strictEqual(parseDate(''), null);
      assert.strictEqual(parseDate('   '), null);
      assert.strictEqual(parseDate(12345), null);
      assert.strictEqual(parseDate('fecha_invalida'), null);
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

    it('detects currency, credit note and parent ID columns including exported CSV layout', () => {
      const headers = [
        'ID', 'Fecha', 'Hora', 'Tipo', 'Moneda', 'Es Nota de Crédito',
        'ID Gasto Origen', 'Concepto Gasto Origen', 'Categoría', 'Subdivisión',
        'Descripción', 'Medio de Pago', 'Monto', 'Monto Neto', 'Gasto Hormiga'
      ];
      const mapping = detectColumnMapping(headers, [
        ['15', '2026-11-12', '10:00', 'gasto', 'USD', 'No', '', '', 'Software', '', 'GitHub Copilot', 'Visa', '10.00', '10.00', 'No']
      ]);
      assert.strictEqual(mapping.dateCol, 1);
      assert.strictEqual(mapping.typeCol, 3);
      assert.strictEqual(mapping.currencyCol, 4);
      assert.strictEqual(mapping.isCreditNoteCol, 5);
      assert.strictEqual(mapping.parentIdCol, 6);
      assert.strictEqual(mapping.descCol, 10);
      assert.strictEqual(mapping.paymentMethodCol, 11);
      assert.strictEqual(mapping.amountCol, 12);
    });
  });

  describe('parseCurrency & parseBoolCell', () => {
    it('detects USD variants and ARS tokens accurately', () => {
      assert.strictEqual(parseCurrency('USD'), 'USD');
      assert.strictEqual(parseCurrency('U$S 120.50'), 'USD');
      assert.strictEqual(parseCurrency('US$ 45'), 'USD');
      assert.strictEqual(parseCurrency('Dólares'), 'USD');
      assert.strictEqual(parseCurrency('ARS'), 'ARS');
      assert.strictEqual(parseCurrency('$', 'USD'), 'ARS');
      assert.strictEqual(parseCurrency('$ 50.00', 'USD', { fromAmountCell: true }), 'USD');
      assert.strictEqual(parseCurrency('US$ 50.00', 'ARS', { fromAmountCell: true }), 'USD');
      assert.strictEqual(parseCurrency('', 'USD'), 'USD');
    });

    it('parses boolean-like CSV flag cells for credit notes', () => {
      assert.strictEqual(parseBoolCell('Sí'), true);
      assert.strictEqual(parseBoolCell('SI'), true);
      assert.strictEqual(parseBoolCell('true'), true);
      assert.strictEqual(parseBoolCell('1'), true);
      assert.strictEqual(parseBoolCell('NC'), true);
      assert.strictEqual(parseBoolCell('Reintegro'), true);
      assert.strictEqual(parseBoolCell('No'), false);
      assert.strictEqual(parseBoolCell(''), false);
      assert.strictEqual(parseBoolCell(null), false);
    });
  });
});
