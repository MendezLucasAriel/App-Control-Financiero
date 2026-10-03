import { db } from '../db.js';

// Suggests an account type from a free-text payment method.
// Returns null for credit cards (suggest "ignore": a card is not an account with balance).
export function guessAccountType(name) {
  const n = String(name || '').toLowerCase();
  if (/efectivo|cash/.test(n)) return 'cash';
  if (/visa|master|amex|american express|tarjeta|cr[eé]dito|cabal|naranja(?! x)/.test(n)) return null;
  if (/banco|bbva|santander|galicia|macro|naci[oó]n|provincia|icbc|hsbc|patagonia|supervielle|credicoop|ciudad|brubank/.test(n)) return 'bank';
  if (/binance|bybit|okx|kraken|coinbase|ripio|buenbit/.test(n)) return 'exchange';
  if (/iol|invertir online|balanz|cocos|ppi|bull market|ibkr|interactive|schwab/.test(n)) return 'broker';
  return 'wallet';
}

// Resolves the account of a transaction. Explicit id wins, then payment method mapping.
// Returns { accountId } or { error }.
export function resolveTransactionAccount(accountIdInput, paymentMethod) {
  if (accountIdInput !== undefined && accountIdInput !== null && accountIdInput !== '') {
    const acc = db.prepare('SELECT id FROM accounts WHERE id = ?').get(Number(accountIdInput));
    if (!acc) return { error: 'La cuenta indicada no existe.' };
    return { accountId: acc.id };
  }
  const pm = String(paymentMethod || '').trim();
  if (pm) {
    const map = db.prepare('SELECT account_id FROM payment_method_accounts WHERE payment_method = ?').get(pm);
    if (map && map.account_id) return { accountId: map.account_id };
  }
  return { accountId: null };
}
