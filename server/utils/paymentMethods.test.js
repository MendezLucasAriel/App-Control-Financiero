import test from 'node:test';
import assert from 'node:assert/strict';
import { guessAccountType } from './paymentMethods.js';

test('guessAccountType classifies common Argentine payment methods', () => {
  assert.equal(guessAccountType('Efectivo'), 'cash');
  assert.equal(guessAccountType('Visa Santander'), null);
  assert.equal(guessAccountType('Mastercard Mercado Pago'), null);
  assert.equal(guessAccountType('Banco Santander'), 'bank');
  assert.equal(guessAccountType('Mercado Pago'), 'wallet');
  assert.equal(guessAccountType('Naranja X'), 'wallet');
  assert.equal(guessAccountType('Binance'), 'exchange');
  assert.equal(guessAccountType('IOL'), 'broker');
});
