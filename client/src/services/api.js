const API_BASE = '/api';

export async function fetchAnalytics(month, currency = 'ARS') {
  const res = await fetch(`${API_BASE}/analytics/monthly?month=${month}&currency=${currency}`);
  return res.json();
}

export async function fetchTransactions(filters = {}) {
  const params = new URLSearchParams();
  for (const [key, val] of Object.entries(filters)) {
    if (val !== undefined && val !== null && val !== '') {
      params.append(key, val);
    }
  }
  const res = await fetch(`${API_BASE}/transactions?${params.toString()}`);
  return res.json();
}

export async function createTransaction(data) {
  const res = await fetch(`${API_BASE}/transactions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  });
  return res.json();
}

export async function updateTransaction(id, data) {
  const res = await fetch(`${API_BASE}/transactions/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  });
  return res.json();
}

export async function deleteTransaction(id) {
  const res = await fetch(`${API_BASE}/transactions/${id}`, {
    method: 'DELETE'
  });
  return res.json();
}

export async function fetchCategories(type) {
  const url = type ? `${API_BASE}/categories?type=${type}` : `${API_BASE}/categories`;
  const res = await fetch(url);
  return res.json();
}

export async function createCategory(data) {
  const res = await fetch(`${API_BASE}/categories`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  });
  return res.json();
}

export async function deleteCategory(id) {
  const res = await fetch(`${API_BASE}/categories/${id}`, {
    method: 'DELETE'
  });
  return res.json();
}

export async function createSubdivision(data) {
  const res = await fetch(`${API_BASE}/categories/subdivisions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  });
  return res.json();
}

export async function deleteSubdivision(id) {
  const res = await fetch(`${API_BASE}/categories/subdivisions/${id}`, {
    method: 'DELETE'
  });
  return res.json();
}

export async function fetchFixedExpenses(month) {
  const res = await fetch(`${API_BASE}/fixed-expenses?month=${month}`);
  return res.json();
}

export async function fetchFixedExpenseHistory(id) {
  const res = await fetch(`${API_BASE}/fixed-expenses/${id}/history`);
  return res.json();
}

export async function createFixedExpense(data) {
  const res = await fetch(`${API_BASE}/fixed-expenses`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  });
  return res.json();
}

export async function updateFixedExpense(id, data) {
  const res = await fetch(`${API_BASE}/fixed-expenses/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  });
  return res.json();
}

export async function updateFixedExpenseAmount(id, data) {
  const res = await fetch(`${API_BASE}/fixed-expenses/${id}/update-amount`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  });
  return res.json();
}

export async function updateFixedExpensePayment(id, data) {
  const res = await fetch(`${API_BASE}/fixed-expenses/${id}/payment`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  });
  return res.json();
}

export async function deleteFixedExpense(id) {
  const res = await fetch(`${API_BASE}/fixed-expenses/${id}`, {
    method: 'DELETE'
  });
  return res.json();
}

export async function fetchInstallments(month) {
  const res = await fetch(`${API_BASE}/installments?month=${month}`);
  return res.json();
}

export async function fetchInstallmentsSummary(month) {
  const res = await fetch(`${API_BASE}/installments/summary?month=${month}`);
  return res.json();
}

export async function createInstallment(data) {
  const res = await fetch(`${API_BASE}/installments`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  });
  return res.json();
}

export async function updateInstallmentPayment(id, data) {
  const res = await fetch(`${API_BASE}/installments/${id}/payment`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  });
  return res.json();
}

export async function deleteInstallment(id) {
  const res = await fetch(`${API_BASE}/installments/${id}`, {
    method: 'DELETE'
  });
  return res.json();
}

export async function uploadReceiptFile(formData) {
  const res = await fetch(`${API_BASE}/ai/parse`, {
    method: 'POST',
    body: formData
  });
  return res.json();
}

export async function uploadReceiptBase64(payload) {
  const res = await fetch(`${API_BASE}/ai/parse-base64`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  return res.json();
}

export async function fetchSettings() {
  const res = await fetch(`${API_BASE}/settings`);
  return res.json();
}

export async function saveSettings(data) {
  const res = await fetch(`${API_BASE}/settings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  });
  return res.json();
}

export async function fetchTelegramBotStatus() {
  const res = await fetch(`${API_BASE}/settings/telegram/status`);
  return res.json();
}

export async function testTelegramBotConnection(token) {
  const res = await fetch(`${API_BASE}/settings/telegram/test`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token })
  });
  return res.json();
}

export async function fetchWhisperDiagnostics() {
  const res = await fetch(`${API_BASE}/settings/whisper/diagnostics`);
  return res.json();
}

export async function fetchLmStudioDiagnostics(url = '') {
  const query = url ? `?url=${encodeURIComponent(url)}` : '';
  const res = await fetch(`${API_BASE}/settings/lmstudio/diagnostics${query}`);
  return res.json();
}

export async function fetchCapitalProjection(params = {}) {
  const searchParams = new URLSearchParams();
  if (params.month) searchParams.append('month', params.month);
  if (params.currency) searchParams.append('currency', params.currency);
  if (params.months_ahead) searchParams.append('months_ahead', params.months_ahead);
  if (params.mode) searchParams.append('mode', params.mode);
  if (params.base_income !== undefined && params.base_income !== null && params.base_income !== '') {
    searchParams.append('base_income', params.base_income);
  }
  if (params.variable_expense !== undefined && params.variable_expense !== null && params.variable_expense !== '') {
    searchParams.append('variable_expense', params.variable_expense);
  }
  if (params.include_salary !== undefined) {
    searchParams.append('include_salary', String(params.include_salary));
  }
  const res = await fetch(`${API_BASE}/analytics/projection?${searchParams.toString()}`);
  return res.json();
}

export async function fetchCategoryDistribution(params = {}) {
  const searchParams = new URLSearchParams();
  if (params.type) searchParams.append('type', params.type);
  if (params.currency) searchParams.append('currency', params.currency);
  if (params.period) searchParams.append('period', params.period);
  if (params.month) searchParams.append('month', params.month);
  if (params.from) searchParams.append('from', params.from);
  if (params.to) searchParams.append('to', params.to);
  const res = await fetch(`${API_BASE}/analytics/distribution?${searchParams.toString()}`);
  return res.json();
}

export async function restoreBackup(backupData) {
  const res = await fetch(`${API_BASE}/settings/restore`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(backupData)
  });
  return res.json();
}

// ---------- Accounts / Patrimonio ----------
function buildQuery(params = {}) {
  const sp = new URLSearchParams();
  for (const [key, val] of Object.entries(params)) {
    if (val !== undefined && val !== null && val !== '') sp.append(key, val);
  }
  const s = sp.toString();
  return s ? `?${s}` : '';
}

async function sendJson(method, url, data) {
  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: data === undefined ? undefined : JSON.stringify(data)
  });
  return res.json();
}

export async function fetchAccounts(includeInactive = false) {
  const res = await fetch(`${API_BASE}/accounts${buildQuery({ include_inactive: includeInactive ? '1' : '' })}`);
  return res.json();
}
export const createAccount = (data) => sendJson('POST', `${API_BASE}/accounts`, data);
export const updateAccount = (id, data) => sendJson('PUT', `${API_BASE}/accounts/${id}`, data);
export const deleteAccount = (id) => sendJson('DELETE', `${API_BASE}/accounts/${id}`);
export const reorderAccounts = (orderedIds) => sendJson('PUT', `${API_BASE}/accounts/reorder`, { ordered_ids: orderedIds });
export const createAccountAdjustment = (id, data) => sendJson('POST', `${API_BASE}/accounts/${id}/adjustments`, data);

export async function fetchAccountMovements(filters = {}) {
  const res = await fetch(`${API_BASE}/accounts/movements${buildQuery(filters)}`);
  return res.json();
}
export const deleteAccountMovement = (id) => sendJson('DELETE', `${API_BASE}/accounts/movements/${id}`);

export async function fetchTransfers(filters = {}) {
  const res = await fetch(`${API_BASE}/accounts/transfers${buildQuery(filters)}`);
  return res.json();
}
export const createTransfer = (data) => sendJson('POST', `${API_BASE}/accounts/transfers`, data);
export const deleteTransfer = (id) => sendJson('DELETE', `${API_BASE}/accounts/transfers/${id}`);

export async function fetchConversions(filters = {}) {
  const res = await fetch(`${API_BASE}/accounts/conversions${buildQuery(filters)}`);
  return res.json();
}
export const createConversion = (data) => sendJson('POST', `${API_BASE}/accounts/conversions`, data);
export const deleteConversion = (id) => sendJson('DELETE', `${API_BASE}/accounts/conversions/${id}`);

export async function fetchFxRates(filters = {}) {
  const res = await fetch(`${API_BASE}/accounts/fx-rates${buildQuery(filters)}`);
  return res.json();
}
export async function fetchLatestFxRates() {
  const res = await fetch(`${API_BASE}/accounts/fx-rates/latest`);
  return res.json();
}
export const saveFxRate = (data) => sendJson('POST', `${API_BASE}/accounts/fx-rates`, data);
export const deleteFxRate = (id) => sendJson('DELETE', `${API_BASE}/accounts/fx-rates/${id}`);

export async function fetchUsdStats(rateType) {
  const res = await fetch(`${API_BASE}/accounts/usd-stats${buildQuery({ rate_type: rateType })}`);
  return res.json();
}
export async function fetchNetWorth({ base, rate_type } = {}) {
  const res = await fetch(`${API_BASE}/accounts/net-worth${buildQuery({ base, rate_type })}`);
  return res.json();
}

// ---------- Investments ----------
export async function fetchAssets(filters = {}) {
  const res = await fetch(`${API_BASE}/investments/assets${buildQuery(filters)}`);
  return res.json();
}
export const createAsset = (data) => sendJson('POST', `${API_BASE}/investments/assets`, data);
export const updateAsset = (id, data) => sendJson('PUT', `${API_BASE}/investments/assets/${id}`, data);
export const updateAssetPrice = (id, data) => sendJson('PUT', `${API_BASE}/investments/assets/${id}/price`, data);
export const deleteAsset = (id) => sendJson('DELETE', `${API_BASE}/investments/assets/${id}`);

export async function fetchPositions(filters = {}) {
  const res = await fetch(`${API_BASE}/investments/positions${buildQuery(filters)}`);
  return res.json();
}

export async function fetchTrades(filters = {}) {
  const res = await fetch(`${API_BASE}/investments/trades${buildQuery(filters)}`);
  return res.json();
}
export const createTrade = (data) => sendJson('POST', `${API_BASE}/investments/trades`, data);
export const updateTrade = (id, data) => sendJson('PUT', `${API_BASE}/investments/trades/${id}`, data);
export const deleteTrade = (id) => sendJson('DELETE', `${API_BASE}/investments/trades/${id}`);

export async function fetchYields(filters = {}) {
  const res = await fetch(`${API_BASE}/investments/yields${buildQuery(filters)}`);
  return res.json();
}
export const createYield = (data) => sendJson('POST', `${API_BASE}/investments/yields`, data);
export const deleteYield = (id) => sendJson('DELETE', `${API_BASE}/investments/yields/${id}`);

export async function fetchInvestmentsSummary({ base, rate_type } = {}) {
  const res = await fetch(`${API_BASE}/investments/summary${buildQuery({ base, rate_type })}`);
  return res.json();
}

// ---------- Strategies ----------
export async function fetchStrategies() {
  const res = await fetch(`${API_BASE}/strategies`);
  return res.json();
}
export const createStrategy = (data) => sendJson('POST', `${API_BASE}/strategies`, data);
export const updateStrategy = (id, data) => sendJson('PUT', `${API_BASE}/strategies/${id}`, data);
export const deleteStrategy = (id) => sendJson('DELETE', `${API_BASE}/strategies/${id}`);
export async function compareStrategy(id, { against = 'portfolio', base, rate_type } = {}) {
  const res = await fetch(`${API_BASE}/strategies/${id}/compare${buildQuery({ against, base, rate_type })}`);
  return res.json();
}
export const rebalanceStrategy = (id, data) => sendJson('POST', `${API_BASE}/strategies/${id}/rebalance`, data);

// ---------- Payment method <-> account mapping ----------
export async function fetchPaymentMethodMappings() {
  const res = await fetch(`${API_BASE}/accounts/payment-methods`);
  return res.json();
}
export const savePaymentMethodMappings = (data) => sendJson('POST', `${API_BASE}/accounts/payment-methods/map`, data);

// ---------- Credit Cards ----------
export async function fetchCreditCards(month) {
  const res = await fetch(`${API_BASE}/credit-cards${buildQuery({ month })}`);
  return res.json();
}
export const createCreditCard = (data) => sendJson('POST', `${API_BASE}/credit-cards`, data);
export const updateCreditCard = (id, data) => sendJson('PUT', `${API_BASE}/credit-cards/${id}`, data);
export const deleteCreditCard = (id) => sendJson('DELETE', `${API_BASE}/credit-cards/${id}`);
export async function fetchCardStatement(id, month) {
  const res = await fetch(`${API_BASE}/credit-cards/${id}/statement${buildQuery({ month })}`);
  return res.json();
}
export const payCardStatement = (id, data) => sendJson('POST', `${API_BASE}/credit-cards/${id}/pay-statement`, data);

// ---------- CSV & PDF Bulk Import ----------
export async function fetchImportFormats() {
  const res = await fetch(`${API_BASE}/import/formats`);
  return res.json();
}

export async function previewCsvImport(data) {
  if (data instanceof FormData) {
    const res = await fetch(`${API_BASE}/import/preview`, {
      method: 'POST',
      body: data
    });
    return res.json();
  }
  return sendJson('POST', `${API_BASE}/import/preview`, data);
}

export async function previewPdfImport(formData) {
  const res = await fetch(`${API_BASE}/import/preview-pdf`, {
    method: 'POST',
    body: formData
  });
  return res.json();
}

export const classifyImportRowsWithAi = (items) => sendJson('POST', `${API_BASE}/import/classify-ai`, { items });
export const confirmCsvImport = (transactions) => sendJson('POST', `${API_BASE}/import/confirm`, { transactions });

// ---------------- Cartera (C1) ----------------
export async function fetchCarteraCategories(profileId = null) {
  const qs = profileId ? `?profile_id=${encodeURIComponent(profileId)}` : '';
  const res = await fetch(`${API_BASE}/cartera/categories${qs}`);
  return res.json();
}
export const createCarteraCategory = (data) => sendJson('POST', `${API_BASE}/cartera/categories`, data);
export const updateCarteraCategory = (id, data) => sendJson('PUT', `${API_BASE}/cartera/categories/${id}`, data);
export const deleteCarteraCategory = (id) => sendJson('DELETE', `${API_BASE}/cartera/categories/${id}`);

export async function searchCarteraSymbols(q) {
  const res = await fetch(`${API_BASE}/cartera/search${buildQuery({ q })}`);
  return res.json();
}
export const searchCarteraSymbolsAi = (query) => sendJson('POST', `${API_BASE}/cartera/search/ai-assist`, { query });

export async function fetchCarteraAssets(filters = {}) {
  const res = await fetch(`${API_BASE}/cartera/assets${buildQuery(filters)}`);
  return res.json();
}
export async function fetchCarteraAsset(id) {
  const res = await fetch(`${API_BASE}/cartera/assets/${id}`);
  return res.json();
}
export const createCarteraAsset = (data) => sendJson('POST', `${API_BASE}/cartera/assets`, data);
export const updateCarteraAsset = (id, data) => sendJson('PUT', `${API_BASE}/cartera/assets/${id}`, data);
export const deleteCarteraAsset = (id) => sendJson('DELETE', `${API_BASE}/cartera/assets/${id}`);
export const repairCarteraAssetMetadata = (id, data = {}) => sendJson('POST', `${API_BASE}/cartera/assets/${id}/repair-metadata`, data);
export const bulkRepairCarteraAssets = (data = {}) => sendJson('POST', `${API_BASE}/cartera/assets/bulk-repair`, data);
export const deleteCarteraListing = (id) => sendJson('DELETE', `${API_BASE}/cartera/listings/${id}`);
export const updateCarteraListing = (id, data) => sendJson('PUT', `${API_BASE}/cartera/listings/${id}`, data);

export async function fetchCedearRatios() {
  const res = await fetch(`${API_BASE}/cartera/cedear-ratios`);
  return res.json();
}
export const upsertCedearRatio = (ticker, data) => sendJson('PUT', `${API_BASE}/cartera/cedear-ratios/${encodeURIComponent(ticker)}`, data);

export async function fetchWatchlists() {
  const res = await fetch(`${API_BASE}/cartera/watchlists`);
  return res.json();
}
export async function fetchWatchlistItems(watchlistId = null) {
  const res = await fetch(`${API_BASE}/cartera/watchlists/items${buildQuery({ watchlist_id: watchlistId })}`);
  return res.json();
}
export const createWatchlist = (data) => sendJson('POST', `${API_BASE}/cartera/watchlists`, data);
export const updateWatchlist = (id, data) => sendJson('PUT', `${API_BASE}/cartera/watchlists/${id}`, data);
export const deleteWatchlist = (id) => sendJson('DELETE', `${API_BASE}/cartera/watchlists/${id}`);
export const addWatchlistItem = (id, data) => sendJson('POST', `${API_BASE}/cartera/watchlists/${id}/items`, data);
export const updateWatchlistItem = (id, assetId, data) => sendJson('PUT', `${API_BASE}/cartera/watchlists/${id}/items/${assetId}`, data);
export const removeWatchlistItem = (id, assetId) => sendJson('DELETE', `${API_BASE}/cartera/watchlists/${id}/items/${assetId}`);

// ---------------- Cartera: market data (C2) ----------------
export const refreshCarteraMarket = (data = {}) => sendJson('POST', `${API_BASE}/cartera/market/refresh`, data);
export async function fetchCarteraRefreshStatus() {
  const res = await fetch(`${API_BASE}/cartera/market/refresh/status`);
  return res.json();
}
export const setCarteraManualPrice = (listingId, data) => sendJson('PUT', `${API_BASE}/cartera/market/listings/${listingId}/price`, data);
export const deleteCarteraManualPrice = (listingId) => sendJson('DELETE', `${API_BASE}/cartera/market/listings/${listingId}/price`);
export async function requestAssetDeepDive(id) {
  const res = await fetch(`${API_BASE}/cartera/market/assets/${id}/deep-dive`, { method: 'POST' });
  return res.json();
}
export async function fetchCarteraQueueStatus() {
  const res = await fetch(`${API_BASE}/cartera/market/queue/status`);
  return res.json();
}
export async function retryCarteraQueue() {
  const res = await fetch(`${API_BASE}/cartera/market/queue/retry`, { method: 'POST' });
  return res.json();
}


// ---------------- Cartera: trades and positions (C3) ----------------
export async function fetchCarteraPositions(filters = {}) {
  const res = await fetch(`${API_BASE}/cartera/positions${buildQuery(filters)}`);
  return res.json();
}
export async function fetchCarteraTrades(filters = {}) {
  const res = await fetch(`${API_BASE}/cartera/trades${buildQuery(filters)}`);
  return res.json();
}
export async function fetchCarteraTradesSummary(filters = {}) {
  const res = await fetch(`${API_BASE}/cartera/trades/summary${buildQuery(filters)}`);
  return res.json();
}
export const createCarteraTrade = (data) => sendJson('POST', `${API_BASE}/cartera/trades`, data);
export const updateCarteraTrade = (id, data) => sendJson('PUT', `${API_BASE}/cartera/trades/${id}`, data);
export const deleteCarteraTrade = (id) => sendJson('DELETE', `${API_BASE}/cartera/trades/${id}`);
export const bulkDeleteCarteraTrades = (tradeIds) => sendJson('POST', `${API_BASE}/cartera/trades/bulk-delete`, { trade_ids: tradeIds });

// ---------------- Cartera: importador IBKR (C4) ----------------
export const previewIbkrImport = (data) => sendJson('POST', `${API_BASE}/cartera/import/ibkr/preview`, data);
export const confirmIbkrImport = (data) => sendJson('POST', `${API_BASE}/cartera/import/ibkr/confirm`, data);
export const fetchImportBatches = () => sendJson('GET', `${API_BASE}/cartera/import/batches`);
export const undoImportBatch = (id) => sendJson('DELETE', `${API_BASE}/cartera/import/batches/${id}`);

// ---------------- Cartera: Auditoría LLM de 3 Pasadas (C5) ----------------
export const analyzeCarteraAssetLlm = (assetId, data = {}) => sendJson('POST', `${API_BASE}/cartera/llm/analyze/${assetId}`, data);
export async function fetchCarteraLlmSuggestions(assetId) {
  const res = await fetch(`${API_BASE}/cartera/llm/suggestions/${assetId}`);
  return res.json();
}
export const decideCarteraLlmSuggestion = (data) => sendJson('POST', `${API_BASE}/cartera/llm/decision`, data);
export async function fetchCarteraLlmFramework() {
  const res = await fetch(`${API_BASE}/cartera/llm/framework`);
  return res.json();
}
export const updateCarteraLlmFramework = (data) => sendJson('PUT', `${API_BASE}/cartera/llm/framework`, data);

// ---------------- Cartera: Portfolio y Custodia de Terceros (C6-E1) ----------------
export async function fetchCarteraPortfolio(params = {}) {
  const res = await fetch(`${API_BASE}/cartera/portfolio${buildQuery(params)}`);
  return res.json();
}
export async function fetchCustodyGroups() {
  const res = await fetch(`${API_BASE}/cartera/custody/groups`);
  return res.json();
}
export const createCustodyGroup = (data) => sendJson('POST', `${API_BASE}/cartera/custody/groups`, data);
export const updateCustodyGroup = (id, data) => sendJson('PUT', `${API_BASE}/cartera/custody/groups/${id}`, data);
export const deleteCustodyGroup = (id) => sendJson('DELETE', `${API_BASE}/cartera/custody/groups/${id}`);
export async function fetchCustodyExclusions() {
  const res = await fetch(`${API_BASE}/cartera/custody/exclusions`);
  return res.json();
}
export const upsertCustodyExclusion = (data) => sendJson('PUT', `${API_BASE}/cartera/custody/exclusions`, data);
export const deleteCustodyExclusion = (listingId, accountId) =>
  sendJson('DELETE', `${API_BASE}/cartera/custody/exclusions/${listingId}/${accountId}`);

// ---------------- Runway de Emergencia ----------------
export async function fetchRunway(params = {}) {
  const searchParams = new URLSearchParams();
  if (params.mode) searchParams.append('mode', params.mode);
  if (params.months_ahead) searchParams.append('months_ahead', params.months_ahead);
  if (params.start_month) searchParams.append('start_month', params.start_month);
  const qs = searchParams.toString();
  const res = await fetch(`${API_BASE}/runway${qs ? `?${qs}` : ''}`);
  return res.json();
}

// ---------------- Pacing de Gasto (Ritmo y Predicción) ----------------
export async function fetchPacing(params = {}) {
  const res = await fetch(`${API_BASE}/pacing${buildQuery(params)}`);
  return res.json();
}

// ---------------- Objetivos de Ahorro (O1 / O2) ----------------
export async function fetchSavingsGoals(params = {}) {
  const res = await fetch(`${API_BASE}/savings-goals${buildQuery(params)}`);
  return res.json();
}
export async function fetchSavingsGoal(id) {
  const res = await fetch(`${API_BASE}/savings-goals/${id}`);
  return res.json();
}
export const createSavingsGoal = (data) => sendJson('POST', `${API_BASE}/savings-goals`, data);
export const updateSavingsGoal = (id, data) => sendJson('PUT', `${API_BASE}/savings-goals/${id}`, data);
export const reorderSavingsGoals = (orderedIds) => sendJson('PUT', `${API_BASE}/savings-goals/reorder`, { ordered_ids: orderedIds });
export const contributeToSavingsGoal = (id, data) => sendJson('POST', `${API_BASE}/savings-goals/${id}/contribute`, data);
export const withdrawFromSavingsGoal = (id, data) => sendJson('POST', `${API_BASE}/savings-goals/${id}/withdraw`, data);
export const spendFromSavingsGoal = (id, data) => sendJson('POST', `${API_BASE}/savings-goals/${id}/spend`, data);
export const cancelSavingsGoal = (id, data) => sendJson('POST', `${API_BASE}/savings-goals/${id}/cancel`, data);
export const deleteSavingsGoal = (id) => sendJson('DELETE', `${API_BASE}/savings-goals/${id}`);

export const getSavingsGoals = fetchSavingsGoals;
export const getSavingsGoal = fetchSavingsGoal;

// --- Cartera C6-E2: Core-Satellite Strategy & Cash Reservations ---
export async function fetchCarteraStrategyOverview(params = {}) {
  const qs = new URLSearchParams();
  if (params.base) qs.set('base', params.base);
  if (params.rate_type) qs.set('rate_type', params.rate_type);
  if (params.profile_id) qs.set('profile_id', String(params.profile_id));
  if (params.template_id) qs.set('template_id', String(params.template_id));
  if (params.exclude_tactical) qs.set('exclude_tactical', '1');
  if (params.include_discarded) qs.set('include_discarded', '1');
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const res = await fetch(`${API_BASE}/cartera/strategy/overview${suffix}`);
  return res.json();
}

export async function fetchCarteraStrategyTemplates() {
  const res = await fetch(`${API_BASE}/cartera/strategy/templates`);
  return res.json();
}

export async function fetchCarteraStrategyRoles(profileId = null) {
  const qs = profileId ? `?profile_id=${encodeURIComponent(profileId)}` : '';
  const res = await fetch(`${API_BASE}/cartera/strategy/roles${qs}`);
  return res.json();
}
export const createCarteraStrategyRole = (data) => sendJson('POST', `${API_BASE}/cartera/strategy/roles`, data);
export const updateCarteraStrategyRole = (id, data) => sendJson('PUT', `${API_BASE}/cartera/strategy/roles/${id}`, data);
export const deleteCarteraStrategyRole = (id, reassignTo = null) => {
  const qs = reassignTo ? `?reassign_to=${encodeURIComponent(reassignTo)}` : '';
  return sendJson('DELETE', `${API_BASE}/cartera/strategy/roles/${id}${qs}`);
};

export async function fetchCarteraStrategyProfiles() {
  const res = await fetch(`${API_BASE}/cartera/strategy/profiles`);
  return res.json();
}
export const createCarteraStrategyProfile = (data) => sendJson('POST', `${API_BASE}/cartera/strategy/profiles`, data);
export const createCarteraStrategyProfileFromTemplate = (data) =>
  sendJson('POST', `${API_BASE}/cartera/strategy/profiles/from-template`, data);
export const cloneCarteraStrategyProfile = (id, data) =>
  sendJson('POST', `${API_BASE}/cartera/strategy/profiles/${id}/clone`, data);
export const updateCarteraStrategyProfile = (id, data) => sendJson('PUT', `${API_BASE}/cartera/strategy/profiles/${id}`, data);
export const deleteCarteraStrategyProfile = (id) => sendJson('DELETE', `${API_BASE}/cartera/strategy/profiles/${id}`);
export const activateCarteraStrategyProfile = (id) => sendJson('POST', `${API_BASE}/cartera/strategy/profiles/${id}/activate`, {});
export const updateCarteraStrategyTargets = (id, targets) => sendJson('PUT', `${API_BASE}/cartera/strategy/profiles/${id}/targets`, { targets });
export const initCarteraStrategyTemplate = (templateId = 'core_satellite') =>
  sendJson('POST', `${API_BASE}/cartera/strategy/init-template`, { template_id: templateId });

export async function fetchCarteraProfileAssets(profileId, params = {}) {
  const qs = new URLSearchParams();
  if (params.base) qs.set('base', params.base);
  if (params.rate_type) qs.set('rate_type', params.rate_type);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const res = await fetch(`${API_BASE}/cartera/strategy/profiles/${profileId}/assets${suffix}`);
  return res.json();
}
export const updateCarteraProfileAssets = (profileId, data) =>
  sendJson('PUT', `${API_BASE}/cartera/strategy/profiles/${profileId}/assets`, data);

export async function fetchCarteraProfileTransition(profileId, params = {}) {
  const qs = new URLSearchParams();
  if (params.base) qs.set('base', params.base);
  if (params.rate_type) qs.set('rate_type', params.rate_type);
  if (params.exclude_tactical) qs.set('exclude_tactical', '1');
  if (params.include_discarded) qs.set('include_discarded', '1');
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const res = await fetch(`${API_BASE}/cartera/strategy/profiles/${profileId}/transition${suffix}`);
  return res.json();
}

// --- Cartera C6-E4: Catalog Bulk Actions ---
export const bulkUpdateCarteraAssets = (data) => sendJson('POST', `${API_BASE}/cartera/assets/bulk-update`, data);
export const bulkDeleteCarteraAssets = (assetIds) => sendJson('POST', `${API_BASE}/cartera/assets/bulk-delete`, { asset_ids: assetIds });

export async function fetchCarteraCashReservations() {
  const res = await fetch(`${API_BASE}/cartera/strategy/reservations`);
  return res.json();
}
export const createCarteraCashReservation = (data) => sendJson('POST', `${API_BASE}/cartera/strategy/reservations`, data);
export const updateCarteraCashReservation = (id, data) => sendJson('PUT', `${API_BASE}/cartera/strategy/reservations/${id}`, data);
export const deleteCarteraCashReservation = (id) => sendJson('DELETE', `${API_BASE}/cartera/strategy/reservations/${id}`);

// --- Cartera C6-E3: Playbook & Snapshot Exporter ---
export async function fetchCarteraPlaybook(profileId = null) {
  const qs = profileId ? `?profile_id=${encodeURIComponent(profileId)}` : '';
  const res = await fetch(`${API_BASE}/cartera/strategy/playbook${qs}`);
  return res.json();
}
export const updateCarteraPlaybook = (data, profileId = null) => {
  const qs = profileId ? `?profile_id=${encodeURIComponent(profileId)}` : '';
  return sendJson('PUT', `${API_BASE}/cartera/strategy/playbook${qs}`, data);
};

export async function fetchCarteraSnapshot(params = {}) {
  const qs = new URLSearchParams();
  if (params.base) qs.set('base', params.base);
  if (params.rate_type) qs.set('rate_type', params.rate_type);
  if (params.profile_id) qs.set('profile_id', String(params.profile_id));
  if (params.source_mode) qs.set('source_mode', String(params.source_mode));
  if (params.exclude_tactical) qs.set('exclude_tactical', '1');
  if (params.include_discarded) qs.set('include_discarded', '1');
  if (params.include_amounts) qs.set('include_amounts', '1');
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const res = await fetch(`${API_BASE}/cartera/portfolio/snapshot${suffix}`);
  return res.json();
}

// --- Cartera C6-E6/E8/E10: Performance (Value, Daily Chained TWR vs Benchmark & Drawdown) ---
export async function fetchCarteraPerformance(params = {}) {
  const qs = new URLSearchParams();
  if (params.base) qs.set('base', params.base);
  if (params.rate_type) qs.set('rate_type', params.rate_type);
  if (params.range) qs.set('range', params.range);
  if (params.granularity) qs.set('granularity', params.granularity);
  if (params.benchmark) qs.set('benchmark', params.benchmark);
  if (params.account_id) qs.set('account_id', String(params.account_id));
  if (params.category_id) qs.set('category_id', String(params.category_id));
  if (params.watchlist_id) qs.set('watchlist_id', String(params.watchlist_id));
  if (params.set_id) qs.set('set_id', String(params.set_id));
  if (Array.isArray(params.asset_ids) && params.asset_ids.length > 0) {
    qs.set('asset_ids', params.asset_ids.join(','));
  } else if (typeof params.asset_ids === 'string' && params.asset_ids.trim()) {
    qs.set('asset_ids', params.asset_ids.trim());
  }
  if (params.peak_mode) qs.set('peak_mode', params.peak_mode);
  if (params.min_dd_pct !== undefined && params.min_dd_pct !== null && params.min_dd_pct !== '') {
    qs.set('min_dd_pct', String(params.min_dd_pct));
  }
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const res = await fetch(`${API_BASE}/cartera/portfolio/performance${suffix}`);
  return res.json();
}

export const syncCarteraPerformance = (data = {}) =>
  sendJson('POST', `${API_BASE}/cartera/portfolio/performance/sync`, data);

// --- Cartera C6-E9: Multi-Market Correlation Matrix & Saved Sets ---
export async function fetchCarteraCorrelations(params = {}) {
  const qs = new URLSearchParams();
  if (params.base) qs.set('base', params.base);
  if (params.rate_type) qs.set('rate_type', params.rate_type);
  if (params.mode) qs.set('mode', params.mode);
  if (params.window) qs.set('window', params.window);
  if (params.frequency) qs.set('frequency', params.frequency);
  if (params.benchmark) qs.set('benchmark', params.benchmark);
  if (params.include_benchmark !== undefined) {
    qs.set('include_benchmark', params.include_benchmark ? '1' : '0');
  }
  if (params.account_id) qs.set('account_id', String(params.account_id));
  if (params.category_id) qs.set('category_id', String(params.category_id));
  if (params.watchlist_id) qs.set('watchlist_id', String(params.watchlist_id));
  if (params.set_id) qs.set('set_id', String(params.set_id));
  if (Array.isArray(params.asset_ids) && params.asset_ids.length > 0) {
    qs.set('asset_ids', params.asset_ids.join(','));
  } else if (typeof params.asset_ids === 'string' && params.asset_ids.trim()) {
    qs.set('asset_ids', params.asset_ids.trim());
  }
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const res = await fetch(`${API_BASE}/cartera/portfolio/correlations${suffix}`);
  return res.json();
}

export const syncCarteraCorrelations = (data = {}) =>
  sendJson('POST', `${API_BASE}/cartera/portfolio/correlations/sync`, data);

export async function fetchCorrelationSets() {
  const res = await fetch(`${API_BASE}/cartera/portfolio/correlation-sets`);
  return res.json();
}

export const createCorrelationSet = (data) =>
  sendJson('POST', `${API_BASE}/cartera/portfolio/correlation-sets`, data);

export const updateCorrelationSet = (id, data) =>
  sendJson('PUT', `${API_BASE}/cartera/portfolio/correlation-sets/${id}`, data);

export const deleteCorrelationSet = (id) =>
  sendJson('DELETE', `${API_BASE}/cartera/portfolio/correlation-sets/${id}`);
