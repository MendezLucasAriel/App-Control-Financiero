import { test } from 'node:test';
import assert from 'node:assert';
import {
  getTelegramBotStatus,
  getTelegramSettings,
  testTelegramToken,
  parseTextMessage,
  extractSpokenAmount,
  buildTransactionInlineKeyboard,
  formatTransactionReceipt,
  parseTelegramTimestamp,
  isWithinOneHour,
  canUndoTransaction,
  UNDO_TIME_LIMIT_MS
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

test('TelegramBot: isWithinOneHour allows transactions within 60 minutes and rejects older ones', () => {
  const refTime = new Date('2026-10-10T12:00:00Z');

  // SQLite format UTC: 'YYYY-MM-DD HH:MM:SS'
  assert.strictEqual(isWithinOneHour('2026-10-10 11:55:00', refTime), true, '5 minutes ago should be allowed');
  assert.strictEqual(isWithinOneHour('2026-10-10 11:30:00', refTime), true, '30 minutes ago should be allowed');
  assert.strictEqual(isWithinOneHour('2026-10-10 11:01:00', refTime), true, '59 minutes ago should be allowed');
  assert.strictEqual(isWithinOneHour('2026-10-10 10:59:00', refTime), false, '61 minutes ago must be rejected');
  assert.strictEqual(isWithinOneHour('2026-10-10 10:00:00', refTime), false, '2 hours ago must be rejected');
  assert.strictEqual(isWithinOneHour('2026-10-09 12:00:00', refTime), false, '1 day ago must be rejected');

  // ISO format UTC: 'YYYY-MM-DDTHH:MM:SS.sssZ'
  assert.strictEqual(isWithinOneHour('2026-10-10T11:45:00.000Z', refTime), true, 'ISO 15m ago should be allowed');
  assert.strictEqual(isWithinOneHour('2026-10-10T10:45:00.000Z', refTime), false, 'ISO 75m ago must be rejected');

  // ISO format with timezone offset
  assert.strictEqual(isWithinOneHour('2026-10-10T08:45:00-03:00', refTime), true, 'Offset 15m ago should be allowed');
  assert.strictEqual(isWithinOneHour('2026-10-10T07:45:00-03:00', refTime), false, 'Offset 75m ago must be rejected');

  // Edge cases: small clock skew tolerance (future within 60s)
  assert.strictEqual(isWithinOneHour('2026-10-10 12:00:20', refTime), true, '20s in future allowed due to clock skew');
  assert.strictEqual(isWithinOneHour('2026-10-10 12:05:00', refTime), false, '5m in future rejected');

  // Invalid / missing values
  assert.strictEqual(isWithinOneHour(null, refTime), false);
  assert.strictEqual(isWithinOneHour(undefined, refTime), false);
  assert.strictEqual(isWithinOneHour('', refTime), false);
  assert.strictEqual(isWithinOneHour('invalid-timestamp', refTime), false);
});

test('TelegramBot: canUndoTransaction returns true only for recent transactions under 1 hour', () => {
  const refTime = new Date('2026-10-10T15:00:00Z');

  const recentTx = {
    id: 1,
    description: 'Café',
    amount: 3500,
    created_at: '2026-10-10 14:40:00'
  };
  assert.strictEqual(canUndoTransaction(recentTx, refTime), true);

  const oldTx = {
    id: 2,
    description: 'Supermercado',
    amount: 45000,
    created_at: '2026-10-10 13:30:00'
  };
  assert.strictEqual(canUndoTransaction(oldTx, refTime), false);

  const txWithoutCreatedAt = {
    id: 3,
    description: 'Sin fecha',
    amount: 1000
  };
  assert.strictEqual(canUndoTransaction(txWithoutCreatedAt, refTime), false);
  assert.strictEqual(canUndoTransaction(null, refTime), false);
});

test('TelegramBot: extractSpokenAmount parses Argentine numbers, slang and edge cases', () => {
  // Digits with 'k' and decimals
  assert.strictEqual(extractSpokenAmount('12k')?.amount, 12000);
  assert.strictEqual(extractSpokenAmount('1.5 mil')?.amount, 1500);

  // Millions and 'palos'
  assert.strictEqual(extractSpokenAmount('Cobro 2 millones')?.amount, 2000000);
  assert.strictEqual(extractSpokenAmount('Auto 1 palo')?.amount, 1000000);
  assert.strictEqual(extractSpokenAmount('1.5 palos')?.amount, 1500000);

  // Word numbers: compound thousands
  assert.strictEqual(extractSpokenAmount('Pago veinticinco mil')?.amount, 25000);
  assert.strictEqual(extractSpokenAmount('treinta y cinco mil')?.amount, 35000);

  // Word numbers: thousands with hundreds
  assert.strictEqual(extractSpokenAmount('doce mil quinientos')?.amount, 12500);
  assert.strictEqual(extractSpokenAmount('tres mil doscientos')?.amount, 3200);

  // Standalone mil with hundreds
  assert.strictEqual(extractSpokenAmount('mil quinientos')?.amount, 1500);
  assert.strictEqual(extractSpokenAmount('mil doscientos')?.amount, 1200);

  // Standard dots and decimals
  assert.strictEqual(extractSpokenAmount('$12.500')?.amount, 12500);
  assert.strictEqual(extractSpokenAmount('12500,50')?.amount, 12500.5);

  // Rejections for zero or non-numeric
  assert.strictEqual(extractSpokenAmount('0k'), null);
  assert.strictEqual(extractSpokenAmount('0 lucas'), null);
  assert.strictEqual(extractSpokenAmount('0 pesos'), null);
  assert.strictEqual(extractSpokenAmount('0 millones'), null);
  assert.strictEqual(extractSpokenAmount('0 palos'), null);
  assert.strictEqual(extractSpokenAmount('hola bot sin monto'), null);
});

test('TelegramBot: parseTextMessage microexpense classification', () => {
  // Amount <= 5000 is always microexpense regardless of description
  const small = parseTextMessage('Almacen 2500 debito');
  assert.ok(small);
  assert.strictEqual(small.is_microexpense, 1);

  // Amount > 5000 but with typical impulse keyword (kiosco, café, golosina) is microexpense
  const impulse = parseTextMessage('Kiosco golosinas 8000 debito');
  assert.ok(impulse);
  assert.strictEqual(impulse.is_microexpense, 1);

  const cafe = parseTextMessage('Cafecito con amigos 6500 debito');
  assert.ok(cafe);
  assert.strictEqual(cafe.is_microexpense, 1);

  // Amount > 5000 without impulse keyword is NOT microexpense
  const regular = parseTextMessage('Cena restaurante 18000 debito');
  assert.ok(regular);
  assert.strictEqual(regular.is_microexpense, 0);
});

test('TelegramBot: parseTextMessage recognizes payment method aliases', () => {
  const santander = parseTextMessage('Super 10000 Santander');
  assert.strictEqual(santander?.payment_method, 'Banco Santander');

  const galicia = parseTextMessage('Farmacia 5000 Galicia');
  assert.strictEqual(galicia?.payment_method, 'Banco Galicia');

  const lemon = parseTextMessage('Cena 15000 Lemon');
  assert.strictEqual(lemon?.payment_method, 'Lemon');

  const mp = parseTextMessage('Kiosco 2000 MP');
  assert.strictEqual(mp?.payment_method, 'Mercado Pago');
});

test('TelegramBot: parseTelegramTimestamp type safety and fallbacks', () => {
  // String timestamp triggers safe fallback to current date
  const fromString = parseTelegramTimestamp('1770560000');
  assert.ok(fromString);
  assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(fromString.date));

  // Undefined triggers safe fallback
  const fromUndefined = parseTelegramTimestamp(undefined);
  assert.ok(fromUndefined);
  assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(fromUndefined.date));

  // Zero timestamp triggers safe fallback to current date (not epoch 1970)
  const fromZero = parseTelegramTimestamp(0);
  assert.ok(fromZero);
  assert.notStrictEqual(fromZero.date, '1970-01-01');
  assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(fromZero.date));

  // Valid number timestamp extracts exact date
  const valid = parseTelegramTimestamp(1770560000);
  assert.strictEqual(valid.date, '2026-02-08');
});

test('TelegramBot: formatTransactionReceipt formats zero amounts properly', () => {
  const receipt = formatTransactionReceipt({
    id: 1,
    type: 'gasto',
    amount: 0,
    description: 'Promo gratis',
    date: '2026-10-10'
  });
  assert.ok(receipt.includes('Promo gratis'));
  assert.ok(receipt.includes('0,00'));
});

test('TelegramBot: getTelegramSettings reads settings and falls back to environment', () => {
  const originalEnvToken = process.env.TELEGRAM_BOT_TOKEN;
  const originalEnvEnabled = process.env.TELEGRAM_BOT_ENABLED;
  try {
    process.env.TELEGRAM_BOT_TOKEN = 'test_env_token_999';
    process.env.TELEGRAM_BOT_ENABLED = 'true';
    const settings = getTelegramSettings();
    assert.ok(typeof settings.token === 'string');
    assert.ok(typeof settings.enabled === 'boolean');
  } finally {
    process.env.TELEGRAM_BOT_TOKEN = originalEnvToken;
    process.env.TELEGRAM_BOT_ENABLED = originalEnvEnabled;
  }
});




