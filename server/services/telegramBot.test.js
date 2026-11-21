import { test } from 'node:test';
import assert from 'node:assert';
import { db } from '../db.js';
import {
  getTelegramBotStatus,
  getTelegramSettings,
  testTelegramToken,
  parseTextMessage,
  detectTransactionType,
  extractSpokenAmount,
  buildTransactionInlineKeyboard,
  formatTransactionReceipt,
  parseTelegramTimestamp,
  isWithinOneHour,
  canUndoTransaction,
  UNDO_TIME_LIMIT_MS,
  parseInstallmentCount,
  detectCreditCardOrEntity,
  extractInstallmentInfo,
  calculateInstallmentDates,
  insertInstallment,
  getInstallmentById,
  deleteInstallmentById,
  canUndoInstallment,
  formatInstallmentReceipt,
  buildInstallmentInlineKeyboard,
  buildInstallmentCardSelectorKeyboard,
  buildInstallmentPromptKeyboard,
  pendingInstallments,
  pendingCardInputs,
  normalizeDiacritics,
  buildFlexibleDiacriticPattern,
  extractTransferInfo,
  resolveAccountFromSnippet,
  insertTransfer,
  getTransferById,
  deleteTransferById,
  canUndoTransfer,
  formatTransferReceipt,
  buildTransferInlineKeyboard,
  buildTransferPromptKeyboard,
  pendingTransfers,
  handleTelegramCallbackQuery,
  formatCuentasMessage,
  formatTarjetasMessage,
  formatPacingMessage,
  formatHormigaMessage,
  getPendingFixedExpenses,
  buildFixedExpensesListMessage,
  syncTelegramBotCommands,
  isReceiptDocument,
  handleTelegramMessage,
  formatObjetivosMessage,
  deleteTransactionById,
  buildReceiptKeyboard,
  extractCreditNoteInfo,
  formatCreditNoteReceipt,
  pendingReimbursementByChat
} from './telegramBot.js';
import { createSavingsGoal, getSavingsGoalById } from './savingsGoalsService.js';
import { insertMovement } from '../utils/ledger.js';
import { subscribeTransactionChanges, unsubscribeTransactionChanges } from './eventBus.js';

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

test('TelegramBot: detectTransactionType identifies income and expense accurately', () => {
  // Inflow / Income phrases
  assert.strictEqual(detectTransactionType('Maria Feria me pagó 10000 pesos en efectivo'), 'ingreso');
  assert.strictEqual(detectTransactionType('Juan me transfirió 25000'), 'ingreso');
  assert.strictEqual(detectTransactionType('Cobré 40000'), 'ingreso');
  assert.strictEqual(detectTransactionType('Me depositaron el sueldo 850000'), 'ingreso');
  assert.strictEqual(detectTransactionType('Vendí la bicicleta 75000'), 'ingreso');
  assert.strictEqual(detectTransactionType('+ 150000 cobro freelance'), 'ingreso');
  assert.strictEqual(detectTransactionType('Reintegro tarjeta 4500'), 'ingreso');
  assert.strictEqual(detectTransactionType('Me enviaron 12000 por mercado pago'), 'ingreso');
  assert.strictEqual(detectTransactionType('Nos pagaron 60000 del laburo'), 'ingreso');
  assert.strictEqual(detectTransactionType('Recibí 30000 de regalo'), 'ingreso');

  // Explicit expense phrases (even if containing tricky words)
  assert.strictEqual(detectTransactionType('Coto 35000 debito'), 'gasto');
  assert.strictEqual(detectTransactionType('Almuerzo 8000'), 'gasto');
  assert.strictEqual(detectTransactionType('Me cobraron 500 de comision'), 'gasto');
  assert.strictEqual(detectTransactionType('Pagué el sueldo de la niñera 80000'), 'gasto');
  assert.strictEqual(detectTransactionType('Pago de alquiler 150000'), 'gasto');
  assert.strictEqual(detectTransactionType('- 5000 farmacia'), 'gasto');
  assert.strictEqual(detectTransactionType('Gasto en combustible 15000'), 'gasto');
});

test('TelegramBot: parseTextMessage parses natural income "Maria Feria me pagó 10000 pesos en efectivo"', () => {
  const res = parseTextMessage('Maria Feria me pagó 10000 pesos en efectivo');
  assert.ok(res);
  assert.strictEqual(res.type, 'ingreso');
  assert.strictEqual(res.amount, 10000);
  assert.strictEqual(res.payment_method, 'Efectivo');
  assert.strictEqual(res.description, 'Maria Feria');
  assert.strictEqual(res.is_microexpense, 0);
  assert.ok(res.category_id);
});

test('TelegramBot: parseTextMessage parses conversational transfer income "Juan me transfirió 25000 por mercado pago"', () => {
  const res = parseTextMessage('Juan me transfirió 25000 por mercado pago');
  assert.ok(res);
  assert.strictEqual(res.type, 'ingreso');
  assert.strictEqual(res.amount, 25000);
  assert.strictEqual(res.payment_method, 'Mercado Pago');
  assert.strictEqual(res.description, 'Juan');
  assert.strictEqual(res.is_microexpense, 0);
  assert.ok(res.category_id);
});

test('TelegramBot: parseTextMessage handles minimal "Cobré 45000" with default description and category', () => {
  const res = parseTextMessage('Cobré 45000');
  assert.ok(res);
  assert.strictEqual(res.type, 'ingreso');
  assert.strictEqual(res.amount, 45000);
  assert.strictEqual(res.description, 'Pago recibido');
  assert.strictEqual(res.is_microexpense, 0);
  assert.ok(res.category_id);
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

test('TelegramBot: parseInstallmentCount parses Spanish words, numbers and rejects invalid values', () => {
  // Spanish word numbers
  assert.strictEqual(parseInstallmentCount('un'), 1);
  assert.strictEqual(parseInstallmentCount('una'), 1);
  assert.strictEqual(parseInstallmentCount('uno'), 1);
  assert.strictEqual(parseInstallmentCount('dos'), 2);
  assert.strictEqual(parseInstallmentCount('tres'), 3);
  assert.strictEqual(parseInstallmentCount('cuatro'), 4);
  assert.strictEqual(parseInstallmentCount('cinco'), 5);
  assert.strictEqual(parseInstallmentCount('seis'), 6);
  assert.strictEqual(parseInstallmentCount('nueve'), 9);
  assert.strictEqual(parseInstallmentCount('diez'), 10);
  assert.strictEqual(parseInstallmentCount('doce'), 12);
  assert.strictEqual(parseInstallmentCount('dieciocho'), 18);
  assert.strictEqual(parseInstallmentCount('veinticuatro'), 24);
  assert.strictEqual(parseInstallmentCount('treinta'), 30);
  assert.strictEqual(parseInstallmentCount('treinta y seis'), 36);

  // String digits
  assert.strictEqual(parseInstallmentCount('1'), 1);
  assert.strictEqual(parseInstallmentCount('3'), 3);
  assert.strictEqual(parseInstallmentCount('6'), 6);
  assert.strictEqual(parseInstallmentCount('12'), 12);
  assert.strictEqual(parseInstallmentCount('18'), 18);
  assert.strictEqual(parseInstallmentCount('24'), 24);
  assert.strictEqual(parseInstallmentCount('60'), 60);

  // Invalid or out-of-range values
  assert.strictEqual(parseInstallmentCount('0'), null);
  assert.strictEqual(parseInstallmentCount('-3'), null);
  assert.strictEqual(parseInstallmentCount('61'), null);
  assert.strictEqual(parseInstallmentCount('cien'), null);
  assert.strictEqual(parseInstallmentCount('palabras'), null);
  assert.strictEqual(parseInstallmentCount(''), null);
  assert.strictEqual(parseInstallmentCount(null), null);
  assert.strictEqual(parseInstallmentCount(undefined), null);
});

test('TelegramBot: detectCreditCardOrEntity identifies card aliases and active DB cards', () => {
  // Common Argentine aliases
  assert.strictEqual(detectCreditCardOrEntity('Zapatillas 120 mil en 6 cuotas con Visa').name, 'Visa');
  assert.strictEqual(detectCreditCardOrEntity('Heladera 300k en 12 cuotas con Master').name, 'Mastercard');
  assert.strictEqual(detectCreditCardOrEntity('Televisor en 6 cuotas con Mastercard').name, 'Mastercard');
  assert.strictEqual(detectCreditCardOrEntity('Campera 3 cuotas con Amex').name, 'American Express');
  assert.strictEqual(detectCreditCardOrEntity('Zapatillas con Naranja X').name, 'Naranja X');
  assert.strictEqual(detectCreditCardOrEntity('Compra 3 cuotas con Cabal').name, 'Cabal');
  assert.strictEqual(detectCreditCardOrEntity('Heladera con Galicia').name, 'Banco Galicia');
  assert.strictEqual(detectCreditCardOrEntity('Microondas con Santander').name, 'Banco Santander');
  assert.strictEqual(detectCreditCardOrEntity('Celular con BBVA').name, 'Banco BBVA');
  assert.strictEqual(detectCreditCardOrEntity('Compra con Uala').name, 'Ualá');
  assert.strictEqual(detectCreditCardOrEntity('Compra con MP').name, 'Mercado Pago');

  // Fallback when no brand or bank is found
  assert.strictEqual(detectCreditCardOrEntity('Sin entidad especificada').name, 'Tarjeta de Crédito');

  // Detection from credit_cards table in DB
  const TEST_CARD_NAME = 'Test Tarjeta DB ' + Date.now();
  let cardId = null;
  try {
    const info = db.prepare(`
      INSERT INTO credit_cards (name, brand, closing_day, due_day, is_active)
      VALUES (?, 'visa', 21, 5, 1)
    `).run(TEST_CARD_NAME);
    cardId = Number(info.lastInsertRowid);

    const detected = detectCreditCardOrEntity(`Compré algo con ${TEST_CARD_NAME}`);
    assert.strictEqual(detected.name, TEST_CARD_NAME);
    assert.strictEqual(detected.closing_day, 21);
    assert.strictEqual(detected.due_day, 5);
  } finally {
    if (cardId) {
      db.prepare('DELETE FROM credit_cards WHERE id = ?').run(cardId);
    }
  }
});

test('TelegramBot: extractInstallmentInfo parses Pattern A (unitary installment and count)', () => {
  // "Campera 6 cuotas de 25 mil con Galicia" -> total 150000, 6 of 25000
  const res1 = extractInstallmentInfo('Campera 6 cuotas de 25 mil con Galicia');
  assert.ok(res1);
  assert.strictEqual(res1.is_installment, true);
  assert.strictEqual(res1.has_count, true);
  assert.strictEqual(res1.total_installments, 6);
  assert.strictEqual(res1.installment_amount, 25000);
  assert.strictEqual(res1.total_amount, 150000);
  assert.strictEqual(res1.card_or_entity, 'Banco Galicia');
  assert.ok(res1.description.toLowerCase().includes('campera'));

  // "3 cuotas de 15000 zapatillas con Visa"
  const res2 = extractInstallmentInfo('3 cuotas de 15000 zapatillas con Visa');
  assert.ok(res2);
  assert.strictEqual(res2.total_installments, 3);
  assert.strictEqual(res2.installment_amount, 15000);
  assert.strictEqual(res2.total_amount, 45000);
  assert.strictEqual(res2.card_or_entity, 'Visa');

  // Spoken word count: "Doce cuotas de 10k heladera con Santander"
  const res3 = extractInstallmentInfo('Doce cuotas de 10k heladera con Santander');
  assert.ok(res3);
  assert.strictEqual(res3.total_installments, 12);
  assert.strictEqual(res3.installment_amount, 10000);
  assert.strictEqual(res3.total_amount, 120000);
  assert.strictEqual(res3.card_or_entity, 'Banco Santander');
});

test('TelegramBot: extractInstallmentInfo parses Pattern B (total amount and installment count)', () => {
  // "Zapatillas 120 mil en 6 cuotas con Visa" -> total 120000, 6 of 20000
  const res1 = extractInstallmentInfo('Zapatillas 120 mil en 6 cuotas con Visa');
  assert.ok(res1);
  assert.strictEqual(res1.is_installment, true);
  assert.strictEqual(res1.has_count, true);
  assert.strictEqual(res1.total_installments, 6);
  assert.strictEqual(res1.total_amount, 120000);
  assert.strictEqual(res1.installment_amount, 20000);
  assert.strictEqual(res1.card_or_entity, 'Visa');
  assert.ok(res1.description.toLowerCase().includes('zapatillas'));

  // "Heladera 600000 en 12 cuotas"
  const res2 = extractInstallmentInfo('Heladera 600000 en 12 cuotas');
  assert.ok(res2);
  assert.strictEqual(res2.total_installments, 12);
  assert.strictEqual(res2.total_amount, 600000);
  assert.strictEqual(res2.installment_amount, 50000);
  assert.strictEqual(res2.card_or_entity, 'Tarjeta de Crédito');

  // Spoken numbers: "Microondas 180k en doce cuotas con Santander"
  const res3 = extractInstallmentInfo('Microondas 180k en doce cuotas con Santander');
  assert.ok(res3);
  assert.strictEqual(res3.total_installments, 12);
  assert.strictEqual(res3.total_amount, 180000);
  assert.strictEqual(res3.installment_amount, 15000);
  assert.strictEqual(res3.card_or_entity, 'Banco Santander');

  // Without "en": "Celular 400000 10 cuotas"
  const res4 = extractInstallmentInfo('Celular 400000 10 cuotas');
  assert.ok(res4);
  assert.strictEqual(res4.total_installments, 10);
  assert.strictEqual(res4.total_amount, 400000);
  assert.strictEqual(res4.installment_amount, 40000);
});

test('TelegramBot: extractInstallmentInfo parses Pattern C (unspecified count for interactive prompt)', () => {
  // "Zapatillas 120 mil en cuotas con Visa"
  const res1 = extractInstallmentInfo('Zapatillas 120 mil en cuotas con Visa');
  assert.ok(res1);
  assert.strictEqual(res1.is_installment, true);
  assert.strictEqual(res1.has_count, false);
  assert.strictEqual(res1.total_installments, null);
  assert.strictEqual(res1.total_amount, 120000);
  assert.strictEqual(res1.installment_amount, null);
  assert.strictEqual(res1.card_or_entity, 'Visa');
  assert.ok(res1.description.toLowerCase().includes('zapatillas'));

  // "Televisor 450k en cuotas"
  const res2 = extractInstallmentInfo('Televisor 450k en cuotas');
  assert.ok(res2);
  assert.strictEqual(res2.is_installment, true);
  assert.strictEqual(res2.has_count, false);
  assert.strictEqual(res2.total_amount, 450000);
  assert.strictEqual(res2.installment_amount, null);
  assert.strictEqual(res2.card_or_entity, 'Tarjeta de Crédito');
});

test('TelegramBot: extractInstallmentInfo excludes recurring service fees and regular transactions', () => {
  // Common monthly memberships or service fees using "cuota"
  assert.strictEqual(extractInstallmentInfo('Cuota gimnasio 15000 efectivo'), null);
  assert.strictEqual(extractInstallmentInfo('Cuota gym 20000 debito'), null);
  assert.strictEqual(extractInstallmentInfo('Cuota del club 25000 debito'), null);
  assert.strictEqual(extractInstallmentInfo('Cuota colegio 80000'), null);
  assert.strictEqual(extractInstallmentInfo('Cuota prepaga 95000'), null);
  assert.strictEqual(extractInstallmentInfo('Cuota obra social 60000'), null);
  assert.strictEqual(extractInstallmentInfo('Cuota facultad 70000'), null);

  // Standard expenses and non-installment messages
  assert.strictEqual(extractInstallmentInfo('Coto 35000 debito'), null);
  assert.strictEqual(extractInstallmentInfo('Almuerzo 8000'), null);
  assert.strictEqual(extractInstallmentInfo(''), null);
  assert.strictEqual(extractInstallmentInfo(null), null);
});

test('TelegramBot: calculateInstallmentDates handles billing cycle rollover when today > closing_day', () => {
  const TEST_CARD = 'Test Card Cycle ' + Date.now();
  let cardId = null;

  try {
    // Card with closing day on the 20th and due day on the 7th
    const info = db.prepare(`
      INSERT INTO credit_cards (name, brand, closing_day, due_day, is_active)
      VALUES (?, 'visa', 20, 7, 1)
    `).run(TEST_CARD);
    cardId = Number(info.lastInsertRowid);

    // Case 1: Standard card (dueDay 7 < closingDay 20)
    // Date on or before closing day (day 15 <= 20) -> billed in month's closing (Oct 20) -> paid next month (Nov, 2026-11)
    const refDateBeforeClosing = new Date('2026-10-15T12:00:00Z');
    const datesBefore = calculateInstallmentDates(TEST_CARD, 6, refDateBeforeClosing);
    assert.strictEqual(datesBefore.startMonth, '2026-11');
    assert.strictEqual(datesBefore.endMonth, '2027-04');
    assert.strictEqual(datesBefore.dueDay, 7);

    // Case 2: Standard card (dueDay 7 < closingDay 20)
    // Date after closing day (day 25 > 20) -> billed in next month's closing (Nov 20) -> paid in two months (Dec, 2026-12)
    const refDateAfterClosing = new Date('2026-10-25T12:00:00Z');
    const datesAfter = calculateInstallmentDates(TEST_CARD, 6, refDateAfterClosing);
    assert.strictEqual(datesAfter.startMonth, '2026-12');
    assert.strictEqual(datesAfter.endMonth, '2027-05');
    assert.strictEqual(datesAfter.dueDay, 7);

    // Case 3: Unknown card or card without closing day -> paid starting following month (Nov, 2026-11)
    const unknownDates = calculateInstallmentDates('Entidad Desconocida', 3, refDateAfterClosing);
    assert.strictEqual(unknownDates.startMonth, '2026-11');
    assert.strictEqual(unknownDates.endMonth, '2027-01');
    assert.strictEqual(unknownDates.dueDay, 10);
  } finally {
    if (cardId) {
      db.prepare('DELETE FROM credit_cards WHERE id = ?').run(cardId);
    }
  }
});

test('TelegramBot: insertInstallment, getInstallmentById, deleteInstallmentById and canUndoInstallment lifecycle', () => {
  const TEST_DESC = 'Test Smart TV ' + Date.now();
  let inst = null;

  try {
    inst = insertInstallment({
      description: TEST_DESC,
      total_amount: 180000,
      installment_amount: 30000,
      total_installments: 6,
      start_month: '2026-10',
      end_month: '2027-03',
      due_day: 10,
      card_or_entity: 'Visa Santander'
    });

    assert.ok(inst);
    assert.ok(inst.id > 0);
    assert.strictEqual(inst.description, TEST_DESC);
    assert.strictEqual(inst.total_amount, 180000);
    assert.strictEqual(inst.installment_amount, 30000);
    assert.strictEqual(inst.total_installments, 6);
    assert.strictEqual(inst.start_month, '2026-10');
    assert.strictEqual(inst.end_month, '2027-03');
    assert.strictEqual(inst.card_or_entity, 'Visa Santander');

    // Retrieve by ID
    const found = getInstallmentById(inst.id);
    assert.ok(found);
    assert.strictEqual(found.id, inst.id);

    // canUndoInstallment: allows recent
    assert.strictEqual(canUndoInstallment(inst), true);

    // canUndoInstallment: rejects older than 1 hour
    const oldInst = { ...inst, created_at: '2026-10-10 10:00:00' };
    assert.strictEqual(canUndoInstallment(oldInst, new Date('2026-10-10T12:00:00Z')), false);

    // canUndoInstallment: rejects null or invalid
    assert.strictEqual(canUndoInstallment(null), false);
    assert.strictEqual(canUndoInstallment({ id: 1 }), false);

    // Delete installment
    const deleted = deleteInstallmentById(inst.id);
    assert.ok(deleted);
    assert.strictEqual(deleted.id, inst.id);
    assert.strictEqual(getInstallmentById(inst.id), null);
    inst = null;
  } finally {
    if (inst?.id) {
      db.prepare('DELETE FROM installments WHERE id = ?').run(inst.id);
    }
  }
});

test('TelegramBot: installment UI helpers (formatInstallmentReceipt, keyboards)', () => {
  const sample = {
    id: 88,
    description: 'Sommier 2 plazas',
    total_amount: 240000,
    installment_amount: 40000,
    total_installments: 6,
    start_month: '2026-10',
    end_month: '2027-03',
    due_day: 10,
    card_or_entity: 'Banco Galicia',
    category_name: 'Pago de obligaciones',
    subdivision_name: 'Tarjeta Santander'
  };

  const receipt = formatInstallmentReceipt(sample, '🎙️ *Audio:* _"Sommier en 6 cuotas"_');
  assert.ok(receipt.includes('Plan de Cuotas Registrado Exitosamente'));
  assert.ok(receipt.includes('Sommier 2 plazas'));
  assert.ok(receipt.includes('240.000'));
  assert.ok(receipt.includes('6 cuotas de'));
  assert.ok(receipt.includes('40.000'));
  assert.ok(receipt.includes('2026-10 a 2027-03'));
  assert.ok(receipt.includes('Banco Galicia'));
  assert.ok(receipt.includes('🎙️ *Audio:*'));

  // buildInstallmentInlineKeyboard
  const inlineKb = buildInstallmentInlineKeyboard(88);
  assert.strictEqual(inlineKb.inline_keyboard[0][0].text, '🗑️ Deshacer');
  assert.strictEqual(inlineKb.inline_keyboard[0][0].callback_data, 'inst_del:88');

  // buildInstallmentPromptKeyboard
  const promptKb = buildInstallmentPromptKeyboard('temp_123', 120000);
  assert.ok(Array.isArray(promptKb.inline_keyboard));
  // 6 options (3 rows of 2) + 1 cancel row = 4 rows
  assert.strictEqual(promptKb.inline_keyboard.length, 4);

  const flatButtons = promptKb.inline_keyboard.flat();
  const option3 = flatButtons.find((b) => b.callback_data === 'inst_pick:temp_123:3');
  assert.ok(option3);
  assert.ok(option3.text.includes('3 cuotas'));
  assert.ok(option3.text.includes('40.000'));

  const option6 = flatButtons.find((b) => b.callback_data === 'inst_pick:temp_123:6');
  assert.ok(option6);
  assert.ok(option6.text.includes('6 cuotas'));
  assert.ok(option6.text.includes('20.000'));

  const cancelBtn = flatButtons.find((b) => b.callback_data === 'inst_cancel:temp_123');
  assert.ok(cancelBtn);
  assert.strictEqual(cancelBtn.text, '❌ Cancelar');
});

test('TelegramBot: handleTelegramCallbackQuery handles inst_pick, inst_cancel and inst_del', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => ({
    ok: true,
    json: async () => ({ ok: true, result: {} })
  });

  let createdInstId = null;

  try {
    // 1. inst_pick flow
    const tempIdPick = 'test_pick_' + Date.now();
    pendingInstallments.set(tempIdPick, {
      description: 'Test Sillón Gamer',
      total_amount: 120000,
      card_or_entity: 'Visa',
      extraHeader: '',
      createdAt: Date.now()
    });

    await handleTelegramCallbackQuery(
      {
        id: 'query_1',
        from: { id: 12345 },
        data: `inst_pick:${tempIdPick}:6`,
        message: { chat: { id: 12345 }, message_id: 101 }
      },
      'fake_token',
      '12345'
    );

    // Should have deleted from pendingInstallments
    assert.strictEqual(pendingInstallments.has(tempIdPick), false);

    // Should have created an installment in DB with 6 installments of 20000
    const inserted = db.prepare('SELECT * FROM installments WHERE description = ? ORDER BY id DESC LIMIT 1').get('Test Sillón Gamer');
    assert.ok(inserted);
    assert.strictEqual(inserted.total_installments, 6);
    assert.strictEqual(inserted.total_amount, 120000);
    assert.strictEqual(inserted.installment_amount, 20000);
    createdInstId = inserted.id;

    // 2. inst_cancel flow
    const tempIdCancel = 'test_cancel_' + Date.now();
    pendingInstallments.set(tempIdCancel, {
      description: 'Cancel Item',
      total_amount: 50000,
      card_or_entity: 'Visa',
      createdAt: Date.now()
    });

    await handleTelegramCallbackQuery(
      {
        id: 'query_2',
        from: { id: 12345 },
        data: `inst_cancel:${tempIdCancel}`,
        message: { chat: { id: 12345 }, message_id: 102 }
      },
      'fake_token',
      '12345'
    );
    assert.strictEqual(pendingInstallments.has(tempIdCancel), false);

    // 3. inst_del flow
    await handleTelegramCallbackQuery(
      {
        id: 'query_3',
        from: { id: 12345 },
        data: `inst_del:${createdInstId}`,
        message: { chat: { id: 12345 }, message_id: 103 }
      },
      'fake_token',
      '12345'
    );

    // Should have deleted installment from DB
    const afterDel = getInstallmentById(createdInstId);
    assert.strictEqual(afterDel, null);
    createdInstId = null;
  } finally {
    globalThis.fetch = originalFetch;
    if (createdInstId) {
      db.prepare('DELETE FROM installments WHERE id = ?').run(createdInstId);
    }
  }
});

test('TelegramBot: diacritic-insensitive card matching against DB with accented names (Ualá vs Uala)', () => {
  let ualaCardId = null;
  try {
    const cardInfo = db.prepare(`
      INSERT INTO credit_cards (name, brand, closing_day, due_day, is_active)
      VALUES ('Mastercard Ualá', 'mastercard', 24, 9, 1)
    `).run();
    ualaCardId = Number(cardInfo.lastInsertRowid);

    // Test unaccented query against accented DB card: "Mastercard Uala" -> "Mastercard Ualá"
    const res1 = extractInstallmentInfo('Queso cremoso 2 cuotas 10000 pesos Mastercard Uala');
    assert.ok(res1);
    assert.strictEqual(res1.card_or_entity, 'Mastercard Ualá');
    assert.strictEqual(res1.description, 'Queso cremoso');
    assert.strictEqual(res1.total_installments, 2);
    assert.strictEqual(res1.total_amount, 10000);
    assert.strictEqual(res1.installment_amount, 5000);

    // Test accented query: "Mastercard Ualá" -> "Mastercard Ualá"
    const res2 = extractInstallmentInfo('Queso cremoso 2 cuotas 10000 pesos Mastercard Ualá');
    assert.ok(res2);
    assert.strictEqual(res2.card_or_entity, 'Mastercard Ualá');
    assert.strictEqual(res2.description, 'Queso cremoso');

    // Test calculateInstallmentDates matches diacritic-insensitively
    const dates = calculateInstallmentDates('Mastercard Uala', 2, new Date('2026-10-10'));
    assert.strictEqual(dates.dueDay, 9);
  } finally {
    if (ualaCardId) {
      db.prepare('DELETE FROM credit_cards WHERE id = ?').run(ualaCardId);
    }
  }
});

test('TelegramBot: installment card selector keyboard and interactive switching callback flow', async () => {
  const originalFetch = globalThis.fetch;
  let sentMessages = [];
  globalThis.fetch = async (url, options) => {
    let body = {};
    try {
      body = options?.body ? JSON.parse(options.body) : {};
    } catch (_) {}
    sentMessages.push({ url, body });
    return {
      ok: true,
      json: async () => ({ ok: true, result: { message_id: 999 } })
    };
  };

  let card1Id = null;
  let card2Id = null;
  let instId = null;

  try {
    const c1 = db.prepare(`
      INSERT INTO credit_cards (name, brand, closing_day, due_day, is_active)
      VALUES ('Mastercard Ualá', 'mastercard', 24, 9, 1)
    `).run();
    card1Id = Number(c1.lastInsertRowid);

    const c2 = db.prepare(`
      INSERT INTO credit_cards (name, brand, closing_day, due_day, is_active)
      VALUES ('Mastercard Supervielle', 'mastercard', 20, 13, 1)
    `).run();
    card2Id = Number(c2.lastInsertRowid);

    // Create initial installment with card 1
    const inst = insertInstallment({
      description: 'Zapatillas Running',
      total_amount: 60000,
      installment_amount: 10000,
      total_installments: 6,
      start_month: '2026-11',
      end_month: '2027-04',
      due_day: 9,
      card_or_entity: 'Mastercard Ualá'
    });
    instId = inst.id;

    // 1. Verify buildInstallmentInlineKeyboard has both Deshacer and Cambiar Tarjeta
    const inlineKb = buildInstallmentInlineKeyboard(instId);
    assert.strictEqual(inlineKb.inline_keyboard[0][0].text, '🗑️ Deshacer');
    assert.strictEqual(inlineKb.inline_keyboard[0][0].callback_data, `inst_del:${instId}`);
    assert.strictEqual(inlineKb.inline_keyboard[0][1].text, '💳 Cambiar Tarjeta');
    assert.strictEqual(inlineKb.inline_keyboard[0][1].callback_data, `inst_card:${instId}`);

    // 2. Verify buildInstallmentCardSelectorKeyboard
    const selectorKb = buildInstallmentCardSelectorKeyboard(instId);
    const flatButtons = selectorKb.inline_keyboard.flat();
    assert.ok(flatButtons.some((b) => b.callback_data === `inst_setcard:${instId}:${card1Id}`));
    assert.ok(flatButtons.some((b) => b.callback_data === `inst_setcard:${instId}:${card2Id}`));
    assert.ok(flatButtons.some((b) => b.callback_data === `inst_newcard:${instId}`));
    assert.ok(flatButtons.some((b) => b.callback_data === `inst_view:${instId}`));

    // 3. Callback: inst_card -> presents keyboard
    await handleTelegramCallbackQuery(
      {
        id: 'cb_card',
        from: { id: 12345 },
        data: `inst_card:${instId}`,
        message: { chat: { id: 12345 }, message_id: 501 }
      },
      'fake_token',
      '12345'
    );
    const cardMsg = sentMessages.find((m) => m.url.includes('editMessageText') && m.body.text?.includes('Seleccioná la tarjeta'));
    assert.ok(cardMsg);

    // 4. Callback: inst_setcard -> switches to card 2 (Supervielle, due_day 13)
    await handleTelegramCallbackQuery(
      {
        id: 'cb_set',
        from: { id: 12345 },
        data: `inst_setcard:${instId}:${card2Id}`,
        message: { chat: { id: 12345 }, message_id: 501 }
      },
      'fake_token',
      '12345'
    );
    const updated = getInstallmentById(instId);
    assert.strictEqual(updated.card_or_entity, 'Mastercard Supervielle');
    assert.strictEqual(updated.due_day, 13);

    // 5. Callback: inst_newcard -> sets pending state and prompts
    await handleTelegramCallbackQuery(
      {
        id: 'cb_new',
        from: { id: 12345 },
        data: `inst_newcard:${instId}`,
        message: { chat: { id: 12345 }, message_id: 501 }
      },
      'fake_token',
      '12345'
    );
    assert.ok(pendingCardInputs.has('12345'));
    assert.strictEqual(pendingCardInputs.get('12345').instId, instId);

    // 6. Callback: inst_view -> cancels pending state and returns to receipt
    await handleTelegramCallbackQuery(
      {
        id: 'cb_view',
        from: { id: 12345 },
        data: `inst_view:${instId}`,
        message: { chat: { id: 12345 }, message_id: 501 }
      },
      'fake_token',
      '12345'
    );
    assert.strictEqual(pendingCardInputs.has('12345'), false);
  } finally {
    globalThis.fetch = originalFetch;
    if (instId) {
      db.prepare('DELETE FROM installments WHERE id = ?').run(instId);
    }
    if (card1Id) {
      db.prepare('DELETE FROM credit_cards WHERE id = ?').run(card1Id);
    }
    if (card2Id) {
      db.prepare('DELETE FROM credit_cards WHERE id = ?').run(card2Id);
    }
  }
});


test('TelegramBot: extractTransferInfo parses full transfers, partial transfers and excludes 3rd-party expenses', () => {
  // 1. Both accounts identified
  const full1 = extractTransferInfo('Transferí 50 mil de Ualá a Supervielle');
  assert.ok(full1);
  assert.strictEqual(full1.status, 'complete');
  assert.strictEqual(full1.amount, 50000);
  assert.strictEqual(full1.sourceAccount.name, 'Ualá');
  assert.strictEqual(full1.targetAccount.name, 'Supervielle');

  const full2 = extractTransferInfo('Pasé 20 lucas desde Mercado Pago hacia Supervielle');
  assert.ok(full2);
  assert.strictEqual(full2.status, 'complete');
  assert.strictEqual(full2.amount, 20000);
  assert.strictEqual(full2.sourceAccount.name, 'Mercado Pago');
  assert.strictEqual(full2.targetAccount.name, 'Supervielle');

  const full3 = extractTransferInfo('Mové 15000 a Supervielle de Ualá');
  assert.ok(full3);
  assert.strictEqual(full3.status, 'complete');
  assert.strictEqual(full3.amount, 15000);
  assert.strictEqual(full3.sourceAccount.name, 'Ualá');
  assert.strictEqual(full3.targetAccount.name, 'Supervielle');

  // 2. Partial transfers
  const missingSrc = extractTransferInfo('Transferí 50 mil a Supervielle');
  assert.ok(missingSrc);
  assert.strictEqual(missingSrc.status, 'missing_source');
  assert.strictEqual(missingSrc.amount, 50000);
  assert.strictEqual(missingSrc.targetAccount.name, 'Supervielle');

  const missingDst = extractTransferInfo('Pasé 30 lucas de Ualá');
  assert.ok(missingDst);
  assert.strictEqual(missingDst.status, 'missing_target');
  assert.strictEqual(missingDst.amount, 30000);
  assert.strictEqual(missingDst.sourceAccount.name, 'Ualá');

  // 3. Exclusions & edge cases
  const sameAcc = extractTransferInfo('Transferí 50 mil de Ualá a Ualá');
  assert.ok(sameAcc);
  assert.strictEqual(sameAcc.status, 'same_account');

  // Destination is 3rd party -> regular expense, not internal transfer
  assert.strictEqual(extractTransferInfo('Transferí 15000 al plomero'), null);
  assert.strictEqual(extractTransferInfo('Transferí 10000 de Ualá a Pedro'), null);

  // Incoming transfer -> regular income
  assert.strictEqual(extractTransferInfo('Me transfirieron 50 mil'), null);

  // Non-transfer regular transactions
  assert.strictEqual(extractTransferInfo('Coto 35000 debito'), null);
  assert.strictEqual(extractTransferInfo('Almuerzo 8000 efectivo'), null);
});

test('TelegramBot: insertTransfer, getTransferById, deleteTransferById and canUndoTransfer lifecycle', () => {
  let transferId = null;
  try {
    const created = insertTransfer({
      source_account_id: 3, // Ualá
      target_account_id: 4, // Supervielle
      amount: 12500,
      currency: 'ARS',
      date: '2026-10-12',
      notes: 'Transferencia test unitario'
    });

    assert.ok(created);
    assert.ok(created.id > 0);
    transferId = created.id;
    assert.strictEqual(created.source_account_name, 'Ualá');
    assert.strictEqual(created.target_account_name, 'Supervielle');
    assert.strictEqual(created.amount_debited, 12500);
    assert.strictEqual(created.amount_credited, 12500);
    assert.strictEqual(created.notes, 'Transferencia test unitario');

    // Verify movements created in ledger
    const movements = db.prepare('SELECT * FROM account_movements WHERE ref_type = ? AND ref_id = ?').all('transfer', transferId);
    assert.strictEqual(movements.length, 2);
    const outMv = movements.find(m => m.kind === 'transfer_out');
    const inMv = movements.find(m => m.kind === 'transfer_in');
    assert.ok(outMv);
    assert.strictEqual(outMv.account_id, 3);
    assert.strictEqual(outMv.amount, -12500);
    assert.ok(inMv);
    assert.strictEqual(inMv.account_id, 4);
    assert.strictEqual(inMv.amount, 12500);

    // Verify getTransferById
    const fetched = getTransferById(transferId);
    assert.ok(fetched);
    assert.strictEqual(fetched.id, transferId);
    assert.strictEqual(fetched.source_account_name, 'Ualá');

    // Verify canUndoTransfer
    assert.strictEqual(canUndoTransfer(fetched), true);
    const twoHoursAgo = new Date(Date.now() + 2 * 60 * 60 * 1000);
    assert.strictEqual(canUndoTransfer(fetched, twoHoursAgo), false);

    // Verify deleteTransferById
    const deleted = deleteTransferById(transferId);
    assert.ok(deleted);
    assert.strictEqual(deleted.id, transferId);

    // Verify cleaned up from database
    const afterTransfers = db.prepare('SELECT * FROM account_transfers WHERE id = ?').get(transferId);
    assert.strictEqual(afterTransfers, undefined);
    const afterMovements = db.prepare('SELECT * FROM account_movements WHERE ref_type = ? AND ref_id = ?').all('transfer', transferId);
    assert.strictEqual(afterMovements.length, 0);
    transferId = null;
  } finally {
    if (transferId) {
      db.prepare('DELETE FROM account_movements WHERE ref_type = ? AND ref_id = ?').run('transfer', transferId);
      db.prepare('DELETE FROM account_transfers WHERE id = ?').run(transferId);
    }
  }
});

test('TelegramBot: transfer UI helpers (formatTransferReceipt, keyboards)', () => {
  const sampleTransfer = {
    id: 99,
    source_account_name: 'Ualá',
    target_account_name: 'Supervielle',
    amount_debited: 25000,
    amount_credited: 25000,
    date: '2026-10-12',
    notes: 'Reserva para gasto fijo'
  };

  const receipt = formatTransferReceipt(sampleTransfer, '🎙️ *Audio:* _"Pasé 25k"_');
  assert.ok(receipt.includes('Transferencia interna registrada'));
  assert.ok(receipt.includes('Ualá (-$'));
  assert.ok(receipt.includes('Supervielle (+$'));
  assert.ok(receipt.includes('Reserva para gasto fijo'));
  assert.ok(receipt.includes('🎙️ *Audio:* _"Pasé 25k"_'));

  const keyboard = buildTransferInlineKeyboard(99);
  assert.ok(keyboard.inline_keyboard);
  assert.strictEqual(keyboard.inline_keyboard[0][0].callback_data, 'tf_del:99');

  const accounts = [
    { id: 1, name: 'Efectivo' },
    { id: 2, name: 'Mercado Pago' },
    { id: 3, name: 'Ualá' }
  ];
  const promptKb = buildTransferPromptKeyboard('test_temp_123', 'src', accounts, 3);
  assert.ok(promptKb.inline_keyboard);
  // Account 3 should be excluded
  const flattened = promptKb.inline_keyboard.flat();
  assert.strictEqual(flattened.some(btn => btn.callback_data === 'tf_src:test_temp_123:3'), false);
  assert.strictEqual(flattened.some(btn => btn.callback_data === 'tf_src:test_temp_123:1'), true);
  assert.strictEqual(flattened.some(btn => btn.callback_data === 'tf_cancel:test_temp_123'), true);
});

test('TelegramBot: handleTelegramCallbackQuery handles tf_src, tf_dst, tf_cancel and tf_del', async () => {
  const originalFetch = globalThis.fetch;
  let createdTfId = null;

  try {
    globalThis.fetch = async () => ({
      ok: true,
      json: async () => ({ ok: true, result: {} })
    });

    // 1. tf_src flow: pending transfer missing source
    const tempIdSrc = 'test_tf_src_' + Date.now();
    pendingTransfers.set(tempIdSrc, {
      amount: 18000,
      source_account_id: null,
      target_account_id: 4, // Supervielle
      date: '2026-10-12',
      notes: 'Test pick source',
      createdAt: Date.now()
    });

    await handleTelegramCallbackQuery(
      {
        id: 'query_tf_1',
        from: { id: 12345 },
        data: `tf_src:${tempIdSrc}:3`, // picked Ualá (id 3)
        message: { chat: { id: 12345 }, message_id: 201 }
      },
      'fake_token',
      '12345'
    );

    assert.strictEqual(pendingTransfers.has(tempIdSrc), false);
    const inserted1 = db.prepare('SELECT * FROM account_transfers WHERE amount_credited = 18000 AND notes = ? ORDER BY id DESC LIMIT 1').get('Test pick source');
    assert.ok(inserted1);
    assert.strictEqual(inserted1.source_account_id, 3);
    assert.strictEqual(inserted1.target_account_id, 4);
    createdTfId = inserted1.id;

    // 2. tf_cancel flow
    const tempIdCancel = 'test_tf_cancel_' + Date.now();
    pendingTransfers.set(tempIdCancel, {
      amount: 5000,
      source_account_id: 3,
      target_account_id: null,
      createdAt: Date.now()
    });

    await handleTelegramCallbackQuery(
      {
        id: 'query_tf_2',
        from: { id: 12345 },
        data: `tf_cancel:${tempIdCancel}`,
        message: { chat: { id: 12345 }, message_id: 202 }
      },
      'fake_token',
      '12345'
    );
    assert.strictEqual(pendingTransfers.has(tempIdCancel), false);

    // 3. tf_del flow: delete the transfer created in step 1
    await handleTelegramCallbackQuery(
      {
        id: 'query_tf_3',
        from: { id: 12345 },
        data: `tf_del:${createdTfId}`,
        message: { chat: { id: 12345 }, message_id: 203 }
      },
      'fake_token',
      '12345'
    );

    const afterDel = getTransferById(createdTfId);
    assert.strictEqual(afterDel, null);
    createdTfId = null;
  } finally {
    globalThis.fetch = originalFetch;
    if (createdTfId) {
      db.prepare('DELETE FROM account_movements WHERE ref_type = ? AND ref_id = ?').run('transfer', createdTfId);
      db.prepare('DELETE FROM account_transfers WHERE id = ?').run(createdTfId);
    }
  }
});

test('TelegramBot: formatCuentasMessage formats balances and currencies cleanly', () => {
  // Test with real db
  const msg = formatCuentasMessage(db);
  assert.ok(typeof msg === 'string');
  assert.ok(msg.includes('Saldos y Disponibilidad por Cuenta'));
  assert.ok(msg.includes('Pesos Argentinos (ARS)'));
  assert.ok(msg.includes('Total disponible ARS'));

  // Test empty db behavior
  const mockDb = {
    prepare: () => ({ all: () => [] })
  };
  const emptyMsg = formatCuentasMessage(mockDb);
  assert.ok(emptyMsg.includes('No tenés cuentas registradas todavía'));
});

test('TelegramBot: formatTarjetasMessage formats credit card billing cycles and periods', () => {
  const msg = formatTarjetasMessage(db, '2026-10', new Date('2026-10-14T12:00:00Z'));
  assert.ok(typeof msg === 'string');
  assert.ok(msg.includes('Estado de Tarjetas de Crédito'));
  const cards = db.prepare('SELECT COUNT(*) as count FROM credit_cards WHERE is_active = 1').get();
  if (cards.count > 0) {
    assert.ok(msg.includes('Total a pagar/acumulado'));
    assert.ok(msg.includes('Vencimiento:'));
  }

  // Test empty cards
  const mockDb = {
    prepare: () => ({ all: () => [] })
  };
  const emptyMsg = formatTarjetasMessage(mockDb);
  assert.ok(emptyMsg.includes('No tenés tarjetas de crédito registradas'));
});

test('TelegramBot: formatHormigaMessage analyzes ant microexpenses and breakdown', () => {
  // 1. With 0 microexpenses
  const msgEmpty = formatHormigaMessage(db, '2020-01', new Date('2020-01-10T12:00:00Z'));
  assert.ok(msgEmpty.includes('No registraste ningún gasto hormiga'));

  // 2. Insert temporary microexpense to test breakdown
  const TEST_MONTH = '2026-10';
  let txId = null;
  try {
    const info = db.prepare(`
      INSERT INTO transactions (type, amount, date, time, description, payment_method, is_microexpense, currency)
      VALUES ('gasto', 3500, '2026-10-14', '10:00', 'Cafecito test', 'Efectivo', 1, 'ARS')
    `).run();
    txId = Number(info.lastInsertRowid);

    const msgWithData = formatHormigaMessage(db, TEST_MONTH, new Date('2026-10-14T12:00:00Z'));
    assert.ok(msgWithData.includes('Control de Gastos Hormiga'));
    assert.ok(msgWithData.includes('Total acumulado:'));
    assert.ok(msgWithData.includes('Promedio diario:'));
    assert.ok(msgWithData.includes('Cafecito test'));
  } finally {
    if (txId) {
      db.prepare('DELETE FROM transactions WHERE id = ?').run(txId);
    }
  }
});

test('TelegramBot: getPendingFixedExpenses and buildFixedExpensesListMessage', () => {
  const TEST_MONTH = '2026-10';
  let feId = null;
  try {
    const info = db.prepare(`
      INSERT INTO fixed_expenses (name, due_day, is_active, currency)
      VALUES ('Servicio Test Copilot', 15, 1, 'ARS')
    `).run();
    feId = Number(info.lastInsertRowid);

    db.prepare(`
      INSERT INTO fixed_expense_versions (fixed_expense_id, amount, effective_from, payment_method, currency)
      VALUES (?, 12500, '2026-10', 'Mercado Pago', 'ARS')
    `).run(feId);

    const pending = getPendingFixedExpenses(db, TEST_MONTH);
    const found = pending.find(p => p.id === feId);
    assert.ok(found, 'Created test fixed expense should appear in pending');
    assert.strictEqual(found.name, 'Servicio Test Copilot');
    assert.strictEqual(found.amount, 12500);

    const listMsg = buildFixedExpensesListMessage(pending, TEST_MONTH);
    assert.ok(listMsg.text.includes('Gastos Fijos Pendientes'));
    assert.ok(listMsg.text.includes('Servicio Test Copilot'));
    assert.ok(listMsg.reply_markup);

    // Empty list message
    const emptyMsg = buildFixedExpensesListMessage([], TEST_MONTH);
    assert.ok(emptyMsg.text.includes('están al día'));
    assert.strictEqual(emptyMsg.reply_markup, null);
  } finally {
    if (feId) {
      db.prepare('DELETE FROM fixed_expense_versions WHERE fixed_expense_id = ?').run(feId);
      db.prepare('DELETE FROM fixed_expenses WHERE id = ?').run(feId);
    }
  }
});

test('TelegramBot: handleTelegramCallbackQuery handles fe_list, fe_pay, fe_menu and fe_exec payment flow', async () => {
  const TEST_MONTH = '2026-10';
  let feId = null;
  let createdTxId = null;
  const originalFetch = globalThis.fetch;
  let lastEditCall = null;

  globalThis.fetch = async (url, opts) => {
    const body = opts?.body ? JSON.parse(opts.body) : {};
    if (url.includes('editMessageText')) {
      lastEditCall = body;
    }
    return {
      ok: true,
      json: async () => ({ ok: true, result: { message_id: 301, ...body } })
    };
  };

  try {
    const info = db.prepare(`
      INSERT INTO fixed_expenses (name, due_day, is_active, currency)
      VALUES ('Internet Fibertel Test', 18, 1, 'ARS')
    `).run();
    feId = Number(info.lastInsertRowid);

    db.prepare(`
      INSERT INTO fixed_expense_versions (fixed_expense_id, amount, effective_from, payment_method, currency)
      VALUES (?, 19500, '2026-10', 'Mercado Pago', 'ARS')
    `).run(feId);

    // 1. fe_list callback
    await handleTelegramCallbackQuery(
      {
        id: 'query_fe_1',
        from: { id: 12345 },
        data: `fe_list:${TEST_MONTH}`,
        message: { chat: { id: 12345 }, message_id: 301 }
      },
      'fake_token',
      '12345'
    );
    assert.ok(lastEditCall);
    assert.ok(lastEditCall.text.includes('Gastos Fijos Pendientes'));

    // 2. fe_pay callback (prompts payment method options)
    lastEditCall = null;
    await handleTelegramCallbackQuery(
      {
        id: 'query_fe_2',
        from: { id: 12345 },
        data: `fe_pay:${feId}:${TEST_MONTH}`,
        message: { chat: { id: 12345 }, message_id: 301 }
      },
      'fake_token',
      '12345'
    );
    assert.ok(lastEditCall);
    assert.ok(lastEditCall.text.includes('Pagar Gasto Fijo: Internet Fibertel Test'));
    const payButtons = lastEditCall.reply_markup.inline_keyboard.flat();
    assert.ok(payButtons.some(b => b.text.includes('Pagar con Mercado Pago')));
    assert.ok(payButtons.some(b => b.text.includes('Otro medio de pago')));

    // 3. fe_menu callback (alternative accounts)
    lastEditCall = null;
    await handleTelegramCallbackQuery(
      {
        id: 'query_fe_3',
        from: { id: 12345 },
        data: `fe_menu:${feId}:${TEST_MONTH}`,
        message: { chat: { id: 12345 }, message_id: 301 }
      },
      'fake_token',
      '12345'
    );
    assert.ok(lastEditCall);
    assert.ok(lastEditCall.text.includes('Seleccioná el medio de pago'));

    // 4. fe_exec callback (execute payment)
    lastEditCall = null;
    await handleTelegramCallbackQuery(
      {
        id: 'query_fe_4',
        from: { id: 12345 },
        data: `fe_exec:${feId}:${TEST_MONTH}:default`,
        message: { chat: { id: 12345 }, message_id: 301 }
      },
      'fake_token',
      '12345'
    );
    assert.ok(lastEditCall);
    assert.ok(lastEditCall.text.includes('Pago de gasto fijo registrado'));

    // Verify DB state
    const payment = db.prepare('SELECT * FROM fixed_expense_payments WHERE fixed_expense_id = ? AND month = ?').get(feId, TEST_MONTH);
    assert.ok(payment);
    assert.strictEqual(payment.status, 'paid');
    assert.ok(payment.transaction_id);
    createdTxId = payment.transaction_id;

    const tx = db.prepare('SELECT * FROM transactions WHERE id = ?').get(createdTxId);
    assert.ok(tx);
    assert.strictEqual(tx.amount, 19500);
    assert.strictEqual(tx.payment_method, 'Mercado Pago');

    // 5. Test undoing payment via tx_del
    lastEditCall = null;
    await handleTelegramCallbackQuery(
      {
        id: 'query_fe_5',
        from: { id: 12345 },
        data: `tx_del:${createdTxId}`,
        message: { chat: { id: 12345 }, message_id: 301 }
      },
      'fake_token',
      '12345'
    );
    assert.ok(lastEditCall);
    assert.ok(lastEditCall.text.includes('Movimiento eliminado'));

    const paymentAfterUndo = db.prepare('SELECT * FROM fixed_expense_payments WHERE fixed_expense_id = ? AND month = ?').get(feId, TEST_MONTH);
    assert.strictEqual(paymentAfterUndo.status, 'pending');
    assert.strictEqual(paymentAfterUndo.transaction_id, null);
    createdTxId = null;
  } finally {
    globalThis.fetch = originalFetch;
    if (createdTxId) {
      db.prepare('DELETE FROM transactions WHERE id = ?').run(createdTxId);
    }
    if (feId) {
      db.prepare('DELETE FROM fixed_expense_payments WHERE fixed_expense_id = ?').run(feId);
      db.prepare('DELETE FROM fixed_expense_versions WHERE fixed_expense_id = ?').run(feId);
      db.prepare('DELETE FROM fixed_expenses WHERE id = ?').run(feId);
    }
  }
});

test('TelegramBot: syncTelegramBotCommands registers all commands with Telegram API', async () => {
  const originalFetch = globalThis.fetch;
  let sentBody = null;

  globalThis.fetch = async (url, opts) => {
    if (url.includes('setMyCommands')) {
      sentBody = JSON.parse(opts.body);
    }
    return {
      ok: true,
      json: async () => ({ ok: true, result: true })
    };
  };

  try {
    await syncTelegramBotCommands('fake_token_test');
    assert.ok(sentBody);
    assert.ok(Array.isArray(sentBody.commands));
    const commandNames = sentBody.commands.map(c => c.command);
    assert.ok(commandNames.includes('cuentas'));
    assert.ok(commandNames.includes('tarjetas'));
    assert.ok(commandNames.includes('ritmo'));
    assert.ok(commandNames.includes('hormiga'));
    assert.ok(commandNames.includes('fijos'));
    assert.ok(commandNames.includes('resumen'));
    assert.ok(commandNames.includes('movimientos'));
    assert.ok(commandNames.includes('deshacer'));
    assert.ok(commandNames.includes('ayuda'));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('TelegramBot: isReceiptDocument correctly detects PDF and image documents', () => {
  // Valid PDFs
  assert.strictEqual(isReceiptDocument({ mime_type: 'application/pdf', file_name: 'factura.pdf' }), true);
  assert.strictEqual(isReceiptDocument({ mime_type: 'application/pdf' }), true);
  assert.strictEqual(isReceiptDocument({ file_name: 'COMPROBANTE_PAGO.PDF' }), true);

  // Valid Images as documents
  assert.strictEqual(isReceiptDocument({ mime_type: 'image/jpeg', file_name: 'ticket.jpg' }), true);
  assert.strictEqual(isReceiptDocument({ mime_type: 'image/png' }), true);
  assert.strictEqual(isReceiptDocument({ file_name: 'recibo.webp' }), true);
  assert.strictEqual(isReceiptDocument({ file_name: 'foto.PNG' }), true);

  // Invalid / unsupported documents
  assert.strictEqual(isReceiptDocument(null), false);
  assert.strictEqual(isReceiptDocument(undefined), false);
  assert.strictEqual(isReceiptDocument({}), false);
  assert.strictEqual(isReceiptDocument({ mime_type: 'application/zip', file_name: 'archivo.zip' }), false);
  assert.strictEqual(isReceiptDocument({ mime_type: 'text/plain', file_name: 'notas.txt' }), false);
  assert.strictEqual(isReceiptDocument({ file_name: 'documento.docx' }), false);
});

test('TelegramBot: handleTelegramMessage rejects unsupported document types with friendly message', async () => {
  const originalFetch = globalThis.fetch;
  let sentMessage = null;

  globalThis.fetch = async (url, opts) => {
    if (url.includes('sendMessage')) {
      sentMessage = JSON.parse(opts.body);
    }
    return {
      ok: true,
      json: async () => ({ ok: true, result: { message_id: 123 } })
    };
  };

  try {
    const fakeMessage = {
      message_id: 999,
      date: Math.floor(Date.now() / 1000),
      chat: { id: 123456 },
      document: {
        file_id: 'doc_invalid_1',
        file_name: 'planilla.xlsx',
        mime_type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      }
    };

    await handleTelegramMessage(fakeMessage, 'fake_token', '123456');
    assert.ok(sentMessage);
    assert.strictEqual(sentMessage.chat_id, '123456');
    assert.ok(sentMessage.text.includes('Formato de archivo no soportado'));
  } finally {
    globalThis.fetch = originalFetch;
  }
});






test('TelegramBot: formatPacingMessage formats variables pacing and projection report', () => {
  const msg = formatPacingMessage(db, '2026-10', new Date('2026-10-15T12:00:00Z'));
  assert.ok(msg.includes('Ritmo de Gasto de Variables'));
  assert.ok(msg.includes('2026-10'));
  assert.ok(msg.includes('Gastado:'));
  assert.ok(msg.includes('Mes restante:'));
  assert.ok(msg.includes('Promedio diario:'));
  assert.ok(msg.includes('Proyección'));
  assert.ok(msg.includes('Diagnóstico:'));
});

test('TelegramBot: handleTelegramMessage responds to /ritmo and /pacing commands and lists /ritmo in /ayuda', async () => {
  const originalFetch = globalThis.fetch;
  let sentMessages = [];

  globalThis.fetch = async (url, opts) => {
    if (url.includes('sendMessage')) {
      const body = JSON.parse(opts.body);
      sentMessages.push(body);
      return {
        ok: true,
        json: async () => ({ ok: true, result: { message_id: 1001 } })
      };
    }
    return { ok: true, json: async () => ({ ok: true }) };
  };

  try {
    // 1. /ritmo
    await handleTelegramMessage({
      message_id: 1,
      chat: { id: '123456' },
      from: { id: '123456' },
      text: '/ritmo',
      date: Math.floor(Date.now() / 1000)
    }, 'fake_token', '123456');

    assert.equal(sentMessages.length, 1);
    assert.ok(sentMessages[0].text.includes('Ritmo de Gasto de Variables'));

    // 2. /pacing alias
    sentMessages = [];
    await handleTelegramMessage({
      message_id: 2,
      chat: { id: '123456' },
      from: { id: '123456' },
      text: '/pacing',
      date: Math.floor(Date.now() / 1000)
    }, 'fake_token', '123456');

    assert.equal(sentMessages.length, 1);
    assert.ok(sentMessages[0].text.includes('Ritmo de Gasto de Variables'));

    // 3. /ayuda includes /ritmo
    sentMessages = [];
    await handleTelegramMessage({
      message_id: 3,
      chat: { id: '123456' },
      from: { id: '123456' },
      text: '/ayuda',
      date: Math.floor(Date.now() / 1000)
    }, 'fake_token', '123456');

    assert.equal(sentMessages.length, 1);
    assert.ok(sentMessages[0].text.includes('/ritmo'));
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test('TelegramBot: formatObjetivosMessage returns friendly empty message when no active goals exist', () => {
  // Clear any existing active goals from test db
  db.prepare("UPDATE savings_goals SET status = 'completed' WHERE status = 'active'").run();

  const msg = formatObjetivosMessage();
  assert.ok(msg.includes('No tenés objetivos de ahorro activos'));
  assert.ok(msg.includes('pestaña *Objetivos*'));
});

test('TelegramBot: formatObjetivosMessage formats active goals with pacing, progress and quota', () => {
  const goalRes = createSavingsGoal({
    name: 'Viaje a Japón Bot',
    target_amount: 1000000,
    currency: 'ARS',
    target_date: '2028-12-31',
    category: 'viajes',
    priority: 'high'
  });

  const msg = formatObjetivosMessage();
  assert.ok(msg.includes('Tus Objetivos de Ahorro Activos'));
  assert.ok(msg.includes('Viaje a Japón Bot'));
  assert.ok(msg.includes('Ahorrado:'));
  assert.ok(msg.includes('1.000.000'));
});

test('TelegramBot: handleTelegramMessage responds to /objetivos, /metas and includes /objetivos in /ayuda', async () => {
  const originalFetch = globalThis.fetch;
  let sentMessages = [];
  globalThis.fetch = async (url, opts) => {
    if (url.includes('/sendMessage')) {
      const payload = JSON.parse(opts.body);
      sentMessages.push(payload);
      return {
        ok: true,
        json: async () => ({ ok: true, result: { message_id: 2001 } })
      };
    }
    return { ok: true, json: async () => ({ ok: true }) };
  };

  try {
    // 1. /objetivos command
    await handleTelegramMessage({
      message_id: 101,
      chat: { id: '654321' },
      from: { id: '654321' },
      text: '/objetivos',
      date: Math.floor(Date.now() / 1000)
    }, 'fake_token', '654321');

    assert.equal(sentMessages.length, 1);
    assert.ok(sentMessages[0].text.includes('Objetivos de Ahorro'));

    // 2. /metas alias
    sentMessages = [];
    await handleTelegramMessage({
      message_id: 102,
      chat: { id: '654321' },
      from: { id: '654321' },
      text: '/metas',
      date: Math.floor(Date.now() / 1000)
    }, 'fake_token', '654321');

    assert.equal(sentMessages.length, 1);
    assert.ok(sentMessages[0].text.includes('Objetivos de Ahorro'));

    // 3. /ayuda includes /objetivos
    sentMessages = [];
    await handleTelegramMessage({
      message_id: 103,
      chat: { id: '654321' },
      from: { id: '654321' },
      text: '/ayuda',
      date: Math.floor(Date.now() / 1000)
    }, 'fake_token', '654321');

    assert.equal(sentMessages.length, 1);
    assert.ok(sentMessages[0].text.includes('/objetivos'));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('TelegramBot: expense insertion invading reserves creates auto_deduct movement and notice, and undo restores reserve', async () => {
  // 1. Setup account and goal
  const accRes = db.prepare("INSERT INTO accounts (name, type, include_in_portfolio, is_active) VALUES ('Banco Meta Bot', 'bank', 0, 1)").run();
  const accId = Number(accRes.lastInsertRowid);

  const todayStr = new Date().toISOString().slice(0, 10);

  // Credit 10,000 ARS initial balance
  insertMovement({
    account_id: accId,
    currency: 'ARS',
    amount: 10000,
    kind: 'opening',
    ref_type: null,
    ref_id: null,
    date: todayStr,
    notes: 'Saldo inicial para test de reserva'
  });

  // Create goal with 8,000 ARS initial contribution in this account
  const goalRes = createSavingsGoal({
    name: 'Fondo Emergencia Bot',
    target_amount: 50000,
    currency: 'ARS',
    target_date: '2029-01-01',
    initial_contribution: {
      account_id: accId,
      amount: 8000
    }
  });
  const goal = goalRes.goal;

  // Available liquidity: 10,000 total - 8,000 reserved = 2,000 available
  const goalBefore = getSavingsGoalById(goal.id);
  assert.equal(goalBefore.reserved_current, 8000);

  // 2. Register expense of 5,000 ARS from 'Banco Meta Bot' via Telegram message
  const originalFetch = globalThis.fetch;
  let sentMessages = [];
  globalThis.fetch = async (url, opts) => {
    if (url.includes('/sendMessage')) {
      const payload = JSON.parse(opts.body);
      sentMessages.push(payload);
      return {
        ok: true,
        json: async () => ({ ok: true, result: { message_id: 3001 } })
      };
    }
    return { ok: true, json: async () => ({ ok: true }) };
  };

  try {
    await handleTelegramMessage({
      message_id: 201,
      chat: { id: '777888' },
      from: { id: '777888' },
      text: 'Gasto 5000 Farmacia con Banco Meta Bot',
      date: Math.floor(Date.now() / 1000)
    }, 'fake_token', '777888');

    assert.equal(sentMessages.length, 1);
    const receiptText = sentMessages[0].text;
    assert.ok(receiptText.includes('Farmacia'));
    assert.ok(receiptText.includes('5.000'));
    // Must include invasion notice!
    assert.ok(receiptText.includes('Aviso de Ahorros:'));
    assert.ok(receiptText.includes('Fondo Emergencia Bot'));

    // Check inline keyboard with undo button
    const replyMarkup = sentMessages[0].reply_markup;
    assert.ok(replyMarkup?.inline_keyboard?.[0]?.[0]?.callback_data?.startsWith('tx_del:'));
    const txId = Number(replyMarkup.inline_keyboard[0][0].callback_data.split(':')[1]);

    // Check that savings_goal_movements has an auto_deduct row for 3,000 ARS
    const autoDeduct = db.prepare("SELECT * FROM savings_goal_movements WHERE transaction_id = ? AND kind = 'auto_deduct'").get(txId);
    assert.ok(autoDeduct);
    assert.equal(autoDeduct.amount, 3000);
    assert.equal(autoDeduct.goal_id, goal.id);

    // Goal reserved balance was reduced by 3,000 -> 5,000
    const goalAfterExpense = getSavingsGoalById(goal.id);
    assert.equal(goalAfterExpense.reserved_current, 5000);

    // 3. User clicks [Deshacer] (tx_del)
    let callbackAnswer = null;
    let editedMessageText = null;
    globalThis.fetch = async (url, opts) => {
      if (url.includes('/answerCallbackQuery')) {
        callbackAnswer = JSON.parse(opts.body);
        return { ok: true, json: async () => ({ ok: true }) };
      }
      if (url.includes('/editMessageText')) {
        editedMessageText = JSON.parse(opts.body);
        return { ok: true, json: async () => ({ ok: true }) };
      }
      return { ok: true, json: async () => ({ ok: true }) };
    };

    await handleTelegramCallbackQuery({
      id: 'cb_query_999',
      from: { id: '777888' },
      message: { message_id: 3001, chat: { id: '777888' } },
      data: `tx_del:${txId}`
    }, 'fake_token', '777888');

    assert.ok(callbackAnswer);
    assert.ok(editedMessageText);
    assert.ok(editedMessageText.text.includes('Movimiento eliminado'));

    // Verify transaction deleted from db
    const txInDb = db.prepare("SELECT * FROM transactions WHERE id = ?").get(txId);
    assert.equal(txInDb, undefined);

    // Verify auto_deduct was deleted and goal reserve restored back to 8,000!
    const remainingDeducts = db.prepare("SELECT * FROM savings_goal_movements WHERE transaction_id = ?").all(txId);
    assert.equal(remainingDeducts.length, 0);

    const goalRestored = getSavingsGoalById(goal.id);
    assert.equal(goalRestored.reserved_current, 8000);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('TelegramBot: detects distinctive bank aliases (Supervielle, Superville typo, Ualá) and maps to DB card', () => {
  let card1Id = null;
  let card2Id = null;
  try {
    const c1 = db.prepare(`
      INSERT INTO credit_cards (name, brand, closing_day, due_day, is_active)
      VALUES ('Mastercard Supervielle', 'mastercard', 29, 11, 1)
    `).run();
    card1Id = Number(c1.lastInsertRowid);

    const c2 = db.prepare(`
      INSERT INTO credit_cards (name, brand, closing_day, due_day, is_active)
      VALUES ('Mastercard Ualá', 'mastercard', 24, 11, 1)
    `).run();
    card2Id = Number(c2.lastInsertRowid);

    // 1. "Supervielle" alias -> resolves to "Mastercard Supervielle"
    const res1 = extractInstallmentInfo('Agua+ coca 1 cuota 3584 Supervielle');
    assert.ok(res1);
    assert.strictEqual(res1.card_or_entity, 'Mastercard Supervielle');

    // 2. "Superville" typo -> resolves to "Mastercard Supervielle" and cleans description
    const res2 = extractInstallmentInfo('Puma Pris Nafta Super sin interés Superville 1 cuota 27000');
    assert.ok(res2);
    assert.strictEqual(res2.card_or_entity, 'Mastercard Supervielle');
    assert.ok(!res2.description.toLowerCase().includes('superville'));

    // 3. "Uala" alias -> resolves to "Mastercard Ualá"
    const res3 = extractInstallmentInfo('YPF GNC 1 cuota 9316 Uala');
    assert.ok(res3);
    assert.strictEqual(res3.card_or_entity, 'Mastercard Ualá');
  } finally {
    if (card1Id) db.prepare('DELETE FROM credit_cards WHERE id = ?').run(card1Id);
    if (card2Id) db.prepare('DELETE FROM credit_cards WHERE id = ?').run(card2Id);
  }
});

test('TelegramBot NC1: buildReceiptKeyboard includes Reintegro button only for expenses', () => {
  const expKb = buildReceiptKeyboard(42, true);
  assert.strictEqual(expKb.inline_keyboard.length, 2);
  assert.deepStrictEqual(expKb.inline_keyboard[1][0], { text: '↩️ Reintegro', callback_data: 'rmb_42' });

  const incKb = buildReceiptKeyboard(42, false);
  assert.strictEqual(incKb.inline_keyboard.length, 1);
});

test('TelegramBot NC1: rmb_<txId> callback + follow-up reply creates credit note & enforces cap', async () => {
  let parentId = null;
  const createdIds = [];
  const sentMessages = [];
  const origFetch = global.fetch;

  const gastoCat = db.prepare("SELECT id FROM categories WHERE type = 'gasto' LIMIT 1").get();
  const today = new Date().toLocaleDateString('en-CA');
  const pInfo = db.prepare(`
    INSERT INTO transactions (type, amount, date, category_id, description, payment_method, account_id, currency, is_credit_note)
    VALUES ('gasto', 50000, ?, ?, 'Compra Farmacity', 'Mercado Pago', 2, 'ARS', 0)
  `).run(today, gastoCat ? gastoCat.id : null);
  parentId = Number(pInfo.lastInsertRowid);

  global.fetch = async (url, opts) => {
    const body = opts?.body ? JSON.parse(opts.body) : {};
    if (String(url).includes('sendMessage')) {
      sentMessages.push(body);
    }
    return {
      ok: true,
      json: async () => ({ ok: true, result: { message_id: 901 } })
    };
  };

  try {
    pendingReimbursementByChat.clear();

    // 1. Trigger callback rmb_<parentId>
    await handleTelegramCallbackQuery({
      id: 'cb-rmb-1',
      data: `rmb_${parentId}`,
      message: { message_id: 500, chat: { id: 12345 } }
    }, 'fake-token', '12345');

    assert.ok(pendingReimbursementByChat.has('12345'), 'Should arm pending reimbursement state');
    assert.ok(sentMessages.some(m => m.text.includes('Restante reintegrable')));

    // 2. Reply with amount + account exceeding cap -> blocked
    await handleTelegramMessage({
      message_id: 501,
      chat: { id: 12345 },
      text: '60000 Uala'
    }, 'fake-token', '12345');

    assert.ok(sentMessages.at(-1).text.includes('supera el monto restante reintegrable'));

    // 3. Trigger again and reply valid partial reimbursement
    await handleTelegramCallbackQuery({
      id: 'cb-rmb-2',
      data: `rmb_${parentId}`,
      message: { message_id: 500, chat: { id: 12345 } }
    }, 'fake-token', '12345');

    await handleTelegramMessage({
      message_id: 502,
      chat: { id: 12345 },
      text: '20000 Uala'
    }, 'fake-token', '12345');

    const children = db.prepare('SELECT * FROM transactions WHERE parent_transaction_id = ? AND is_credit_note = 1').all(parentId);
    assert.strictEqual(children.length, 1);
    createdIds.push(children[0].id);
    assert.strictEqual(children[0].type, 'ingreso');
    assert.strictEqual(children[0].amount, 20000);
    assert.strictEqual(children[0].account_id, 3);
    assert.strictEqual(children[0].category_id, gastoCat ? gastoCat.id : null);

    const receiptMsg = sentMessages.at(-1);
    assert.ok(receiptMsg.text.includes('Reintegro guardado exitosamente'));
    assert.ok(receiptMsg.text.includes('Gasto Original'));
    assert.ok(receiptMsg.text.includes('Nuevo Gasto Neto'));
    assert.strictEqual(receiptMsg.reply_markup.inline_keyboard.length, 1, 'Credit note receipt should NOT show Reintegro button');
  } finally {
    global.fetch = origFetch;
    pendingReimbursementByChat.clear();
    for (const id of createdIds) db.prepare('DELETE FROM transactions WHERE id = ?').run(id);
    if (parentId) db.prepare('DELETE FROM transactions WHERE id = ?').run(parentId);
  }
});

test('TelegramBot NC1: extractCreditNoteInfo detects natural-language reimbursements and keeps regular transfer income', () => {
  const today = new Date().toLocaleDateString('en-CA');
  const gastoCat = db.prepare("SELECT id FROM categories WHERE type = 'gasto' LIMIT 1").get();
  const pInfo = db.prepare(`
    INSERT INTO transactions (type, amount, date, category_id, description, payment_method, account_id, currency, is_credit_note)
    VALUES ('gasto', 40000, ?, ?, 'Cena Parrilla Palermo', 'Mercado Pago', 2, 'ARS', 0)
  `).run(today, gastoCat ? gastoCat.id : null);
  const parentId = Number(pInfo.lastInsertRowid);

  try {
    // 1. Linked reimbursement phrase matching recent expense
    const cn1 = extractCreditNoteInfo('Me devolvieron 15000 de Cena Parrilla a Uala');
    assert.ok(cn1);
    assert.strictEqual(cn1.amount, 15000);
    assert.strictEqual(cn1.targetAccount?.id, 3);
    assert.strictEqual(cn1.parentTx?.id, parentId);

    // 2. Explicit "Reintegro" without matching parent expense still detected as loose credit note
    const cn2 = extractCreditNoteInfo('Reintegro promo MODO 5000 a Mercado Pago');
    assert.ok(cn2);
    assert.strictEqual(cn2.amount, 5000);
    assert.strictEqual(cn2.targetAccount?.id, 2);
    assert.strictEqual(cn2.parentTx, null);

    // 3. Soft transfer phrase without expense/category match remains regular income
    const cn3 = extractCreditNoteInfo('Juan me transfirió 25000 por mercado pago');
    assert.strictEqual(cn3, null);
  } finally {
    db.prepare('DELETE FROM transactions WHERE id = ?').run(parentId);
  }
});

test('TelegramBot NC1: deleteTransactionById cascades deletion to child credit notes', () => {
  const today = new Date().toLocaleDateString('en-CA');
  const gastoCat = db.prepare("SELECT id FROM categories WHERE type = 'gasto' LIMIT 1").get();
  const pInfo = db.prepare(`
    INSERT INTO transactions (type, amount, date, category_id, description, payment_method, account_id, currency, is_credit_note)
    VALUES ('gasto', 30000, ?, ?, 'Compra Cascada Telegram', 'Mercado Pago', 2, 'ARS', 0)
  `).run(today, gastoCat ? gastoCat.id : null);
  const parentId = Number(pInfo.lastInsertRowid);

  const cInfo = db.prepare(`
    INSERT INTO transactions (type, amount, date, category_id, description, payment_method, account_id, currency, is_credit_note, parent_transaction_id)
    VALUES ('ingreso', 10000, ?, ?, 'Reintegro Cascada Telegram', 'Ualá', 3, 'ARS', 1, ?)
  `).run(today, gastoCat ? gastoCat.id : null, parentId);
  const childId = Number(cInfo.lastInsertRowid);

  try {
    const deleted = deleteTransactionById(parentId);
    assert.ok(deleted);
    assert.strictEqual(db.prepare('SELECT id FROM transactions WHERE id = ?').get(parentId), undefined);
    assert.strictEqual(db.prepare('SELECT id FROM transactions WHERE id = ?').get(childId), undefined);
  } finally {
    db.prepare('DELETE FROM transactions WHERE id = ?').run(childId);
    db.prepare('DELETE FROM transactions WHERE id = ?').run(parentId);
  }
});

test('TelegramBot O4: insertTransfer applies reserve invasion notice, emits SSE and deleteTransferById reverts reserves + emits SSE', () => {
  const ts = Date.now();
  const srcInfo = db.prepare(`
    INSERT INTO accounts (name, type, is_active, color)
    VALUES (?, 'bank', 1, '#6366f1')
  `).run(`TG_O4_SRC_${ts}`);
  const dstInfo = db.prepare(`
    INSERT INTO accounts (name, type, is_active, color)
    VALUES (?, 'wallet', 1, '#10b981')
  `).run(`TG_O4_DST_${ts}`);
  const srcId = Number(srcInfo.lastInsertRowid);
  const dstId = Number(dstInfo.lastInsertRowid);
  const today = new Date().toISOString().slice(0, 10);

  let goalId = null;
  let transferId = null;
  const events = [];
  const onEvent = (evt) => events.push(evt);
  subscribeTransactionChanges(onEvent);

  try {
    insertMovement({
      account_id: srcId,
      currency: 'ARS',
      amount: 100000,
      kind: 'opening',
      date: '2026-01-01',
      notes: 'O4 TG test opening'
    });

    const createdGoal = createSavingsGoal({
      name: `TG_O4_GOAL_${ts}`,
      currency: 'ARS',
      target_amount: 100000,
      start_date: '2026-01-01',
      initial_contribution: { account_id: srcId, amount: 75000, date: '2026-01-01' }
    });
    goalId = createdGoal.goal.id;

    // Available is 25000. Transfer 40000 -> invades 15000.
    const transfer = insertTransfer({
      source_account_id: srcId,
      target_account_id: dstId,
      currency: 'ARS',
      amount: 40000,
      date: today,
      notes: 'Transferencia O4'
    });
    assert.ok(transfer);
    transferId = transfer.id;

    // Verify invasion notice attached and rendered in receipt
    assert.ok(transfer.invasion_notice && transfer.invasion_notice.includes('Aviso de Ahorros'));
    const receipt = formatTransferReceipt(transfer);
    assert.ok(receipt.includes('Aviso de Ahorros'));

    // Verify exact single deduction (75000 - 15000 = 60000)
    const goalAfter = getSavingsGoalById(goalId);
    assert.strictEqual(goalAfter.reserved_current, 60000);

    // Verify SSE create event
    assert.ok(events.some((e) => e.action === 'create' && e.transaction?.id === transferId));

    // Delete transfer -> reverts reserve to 75000 and emits SSE delete event
    const deleted = deleteTransferById(transferId);
    assert.ok(deleted);
    transferId = null;

    const goalReverted = getSavingsGoalById(goalId);
    assert.strictEqual(goalReverted.reserved_current, 75000);
    assert.ok(events.some((e) => e.action === 'delete' && e.transaction?.id === deleted.id));
  } finally {
    unsubscribeTransactionChanges(onEvent);
    if (transferId) deleteTransferById(transferId);
    if (goalId) {
      db.prepare('DELETE FROM savings_goal_movements WHERE goal_id = ?').run(goalId);
      db.prepare('DELETE FROM savings_goals WHERE id = ?').run(goalId);
    }
    db.prepare('DELETE FROM account_movements WHERE account_id IN (?, ?)').run(srcId, dstId);
    db.prepare('DELETE FROM accounts WHERE id IN (?, ?)').run(srcId, dstId);
  }
});

test('TelegramBot O4: insertInstallment and deleteInstallmentById emit SSE transaction_change events', () => {
  const events = [];
  const onEvent = (evt) => events.push(evt);
  subscribeTransactionChanges(onEvent);

  let instId = null;
  try {
    const inst = insertInstallment({
      description: 'Auriculares O4 SSE',
      total_amount: 60000,
      installment_amount: 20000,
      total_installments: 3,
      start_month: '2026-11',
      end_month: '2027-01',
      due_day: 10,
      card_or_entity: 'Visa'
    });
    assert.ok(inst);
    instId = inst.id;
    assert.ok(events.some((e) => e.action === 'create' && e.transaction?.id === instId));

    const deleted = deleteInstallmentById(instId);
    assert.ok(deleted);
    instId = null;
    assert.ok(events.some((e) => e.action === 'delete' && e.transaction?.id === deleted.id));
  } finally {
    unsubscribeTransactionChanges(onEvent);
    if (instId) db.prepare('DELETE FROM installments WHERE id = ?').run(instId);
  }
});
