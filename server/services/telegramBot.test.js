import { test } from 'node:test';
import assert from 'node:assert';
import { getTelegramBotStatus, testTelegramToken, parseTextMessage } from './telegramBot.js';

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
