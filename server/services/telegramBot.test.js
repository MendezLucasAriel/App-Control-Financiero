import { test } from 'node:test';
import assert from 'node:assert';
import {
  getTelegramBotStatus,
  testTelegramToken,
  parseTextMessage,
  buildTransactionInlineKeyboard,
  formatTransactionReceipt,
  parseTelegramTimestamp
} from './telegramBot.js';

test('TelegramBot: getTelegramBotStatus returns expected shape', () => {
  const status = getTelegramBotStatus();
  assert.ok(typeof status.running === 'boolean');
  assert.ok(status.bot_username === null || typeof status.bot_username === 'string');
  assert.ok(typeof status.has_token === 'boolean');
  assert.ok(typeof status.enabled === 'boolean');
});

test('TelegramBot: testTelegramToken handles invalid or empty token gracefully', async () => {
  const res = await testTelegramToken('invalid_token_123');
  assert.strictEqual(res.success, false);
  assert.ok(res.error);
});

test('TelegramBot: parseTextMessage parses Argentine fuel expense with Ualá payment method', () => {
  const res = parseTextMessage('YPF GNC carga 7813 Uala');
  assert.ok(res);
  assert.strictEqual(res.type, 'gasto');
  assert.strictEqual(res.amount, 7813);
  assert.strictEqual(res.payment_method, 'Ualá');
  assert.strictEqual(res.description, 'YPF GNC carga');
  assert.ok(res.category_id);
  assert.ok(res.subdivision_id);
});

test('TelegramBot: parseTextMessage parses supermarket with debit', () => {
  const res = parseTextMessage('Coto 35000 debito');
  assert.ok(res);
  assert.strictEqual(res.type, 'gasto');
  assert.strictEqual(res.amount, 35000);
  assert.strictEqual(res.payment_method, 'Tarjeta de Débito');
  assert.strictEqual(res.description, 'Coto');
  assert.ok(res.category_id);
});

test('TelegramBot: parseTextMessage parses income with freelance', () => {
  const res = parseTextMessage('+ 150000 cobro freelance');
  assert.ok(res);
  assert.strictEqual(res.type, 'ingreso');
  assert.strictEqual(res.amount, 150000);
  assert.ok(res.description.includes('freelance'));
});

test('TelegramBot: parseTextMessage parses lunch expense with cash and cleans filler words', () => {
  const res = parseTextMessage('Almuerzo milanesa de carne 7500 pesos medio de pago efectivo');
  assert.ok(res);
  assert.strictEqual(res.type, 'gasto');
  assert.strictEqual(res.amount, 7500);
  assert.strictEqual(res.payment_method, 'Efectivo');
  assert.strictEqual(res.description, 'Almuerzo milanesa de carne');
  assert.ok(res.category_id);
  assert.ok(res.subdivision_id);
});

test('TelegramBot: parseTextMessage handles spoken "12 mil", corrects "milenia" and strips "pago en"', () => {
  const res = parseTextMessage('Almuerzo, milenia de carne, 12 mil , pago en efectivo');
  assert.ok(res);
  assert.strictEqual(res.type, 'gasto');
  assert.strictEqual(res.amount, 12000);
  assert.strictEqual(res.payment_method, 'Efectivo');
  assert.strictEqual(res.description, 'Almuerzo, milanesa de carne');
  assert.ok(res.category_id);
  assert.ok(res.subdivision_id);
});

test('TelegramBot: parseTextMessage handles "3500 . Pago en efectivo" cleanly', () => {
  const res = parseTextMessage('Café al paso, 3500 . Pago en efectivo');
  assert.ok(res);
  assert.strictEqual(res.type, 'gasto');
  assert.strictEqual(res.amount, 3500);
  assert.strictEqual(res.payment_method, 'Efectivo');
  assert.strictEqual(res.description, 'Café al paso');
  assert.ok(res.category_id);
});

test('TelegramBot: parseTextMessage handles "12 lucas" and "pavo en efectivo"', () => {
  const res = parseTextMessage('Almuerzo milanesa de carne, 12 lucas, pavo en efectivo');
  assert.ok(res);
  assert.strictEqual(res.type, 'gasto');
  assert.strictEqual(res.amount, 12000);
  assert.strictEqual(res.payment_method, 'Efectivo');
  assert.strictEqual(res.description, 'Almuerzo milanesa de carne');
});

test('TelegramBot: buildTransactionInlineKeyboard generates Undo and Edit buttons', () => {
  const keyboard = buildTransactionInlineKeyboard(999);
  assert.ok(keyboard);
  assert.ok(Array.isArray(keyboard.inline_keyboard));
  assert.strictEqual(keyboard.inline_keyboard.length, 1);
  const row = keyboard.inline_keyboard[0];
  assert.strictEqual(row.length, 2);
  assert.strictEqual(row[0].text, '🗑️ Deshacer');
  assert.strictEqual(row[0].callback_data, 'tx_del:999');
  assert.strictEqual(row[1].text, '✏️ Editar');
  assert.strictEqual(row[1].callback_data, 'tx_edit:999');
});

test('TelegramBot: formatTransactionReceipt formats transaction with amounts and accounts', () => {
  const sampleTx = {
    id: 123,
    type: 'gasto',
    amount: 7813,
    description: 'YPF GNC carga',
    payment_method: 'Ualá',
    account_name: 'Ualá',
    category_name: 'Transporte',
    subdivision_name: 'Combustible',
    date: '2026-10-09'
  };
  const receipt = formatTransactionReceipt(sampleTx);
  assert.ok(receipt.includes('YPF GNC carga'));
  assert.ok(receipt.includes('Transporte ➔ Combustible'));
  assert.ok(receipt.includes('Ualá'));
  assert.ok(receipt.includes('7.813'));
});

test('TelegramBot: parseTelegramTimestamp extracts exact date and time from Unix seconds', () => {
  // 1770560000 = 2026-02-08T14:13:20Z (approx 11:13 ART)
  const res = parseTelegramTimestamp(1770560000);
  assert.ok(res);
  assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(res.date));
  assert.ok(/^\d{2}:\d{2}$/.test(res.time));

  // Fallback on missing or invalid timestamp
  const fallback = parseTelegramTimestamp(null);
  assert.ok(fallback);
  assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(fallback.date));
  assert.ok(/^\d{2}:\d{2}$/.test(fallback.time));
});


