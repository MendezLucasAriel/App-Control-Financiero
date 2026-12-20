// Lets an investments module report asset values per account to Accounts (net-worth)
// without Accounts importing it. Only one provider at a time: registering replaces it.
// No provider -> no asset values (Accounts works on its own).

const ASSET_CURRENCIES = ['ARS', 'USD', 'USDT'];
let provider = null;

// fn() must return an array of { account_id, currency, value, custody_group_id?, custody_group_name?, custody_group_color? }.
export function registerAssetValuationProvider(fn) {
  if (typeof fn !== 'function') throw new Error('Asset valuation provider must be a function');
  provider = fn;
}

export function clearAssetValuationProvider() {
  provider = null;
}

// Sums OWN provider values per account and currency: { [account_id]: { ARS, USD, USDT } }.
// Third-party custodied items (custody_group_id != null) are excluded.
// Currencies outside ARS/USD/USDT are ignored (the ledger cannot hold them).
export function getAssetValuesByAccount() {
  const result = {};
  if (!provider) return result;
  for (const item of provider()) {
    if (item.custody_group_id) continue;
    if (!ASSET_CURRENCIES.includes(item.currency)) continue;
    if (!result[item.account_id]) result[item.account_id] = { ARS: 0, USD: 0, USDT: 0 };
    result[item.account_id][item.currency] += item.value;
  }
  return result;
}

// Sums THIRD-PARTY custodied provider values grouped by custody group without Accounts importing Cartera (D2).
export function getThirdPartyAssetValues() {
  const totalByCurrency = { ARS: 0, USD: 0, USDT: 0 };
  const groupsMap = new Map();
  if (!provider) return { byGroup: [], totalByCurrency };

  for (const item of provider()) {
    if (!item.custody_group_id) continue;
    if (!ASSET_CURRENCIES.includes(item.currency)) continue;
    let g = groupsMap.get(item.custody_group_id);
    if (!g) {
      g = {
        id: item.custody_group_id,
        name: item.custody_group_name || `Grupo ${item.custody_group_id}`,
        color: item.custody_group_color || '#f59e0b',
        byCurrency: { ARS: 0, USD: 0, USDT: 0 }
      };
      groupsMap.set(item.custody_group_id, g);
    }
    g.byCurrency[item.currency] += item.value;
    totalByCurrency[item.currency] += item.value;
  }

  const byGroup = [...groupsMap.values()].sort((a, b) => a.name.localeCompare(b.name, 'es'));
  return { byGroup, totalByCurrency };
}
