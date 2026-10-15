// Lets an investments module report asset values per account to Accounts (net-worth)
// without Accounts importing it. Only one provider at a time: registering replaces it.
// No provider -> no asset values (Accounts works on its own).

const ASSET_CURRENCIES = ['ARS', 'USD', 'USDT'];
let provider = null;

// fn() must return an array of { account_id, currency, value } (value in `currency`).
export function registerAssetValuationProvider(fn) {
  if (typeof fn !== 'function') throw new Error('Asset valuation provider must be a function');
  provider = fn;
}

export function clearAssetValuationProvider() {
  provider = null;
}

// Sums provider values per account and currency: { [account_id]: { ARS, USD, USDT } }.
// Currencies outside ARS/USD/USDT are ignored (the ledger cannot hold them).
export function getAssetValuesByAccount() {
  const result = {};
  if (!provider) return result;
  for (const item of provider()) {
    if (!ASSET_CURRENCIES.includes(item.currency)) continue;
    if (!result[item.account_id]) result[item.account_id] = { ARS: 0, USD: 0, USDT: 0 };
    result[item.account_id][item.currency] += item.value;
  }
  return result;
}
