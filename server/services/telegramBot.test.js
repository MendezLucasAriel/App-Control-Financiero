import { test } from 'node:test';
import assert from 'node:assert';
import { getTelegramBotStatus, testTelegramToken } from './telegramBot.js';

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
