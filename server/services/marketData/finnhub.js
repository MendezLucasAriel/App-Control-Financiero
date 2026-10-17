import { ProviderError } from './providerError.js';

// Finnhub client (spec: https://finnhub.io/static/swagger.json). Only search text, tickers or ISINs are sent.
// The API key travels as the `token` query param: never log request URLs.
const BASE_URL = 'https://finnhub.io/api/v1';
const TIMEOUT_MS = 8000;

export function hasFinnhubKey() {
  return Boolean(process.env.FINNHUB_API_KEY);
}

async function finnhubGet(path, params) {
  const key = process.env.FINNHUB_API_KEY;
  if (!key) throw new ProviderError('No hay clave de Finnhub configurada (FINNHUB_API_KEY en .env).');
  const url = new URL(`${BASE_URL}${path}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  url.searchParams.set('token', key);
  let res;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (err) {
    throw new ProviderError(`Finnhub no respondió (${err.name}).`);
  }
  if (res.status === 429) throw new ProviderError('Finnhub: se alcanzó el límite de consultas. Esperá un minuto.', 429);
  if (!res.ok) throw new ProviderError(`Finnhub respondió con error ${res.status}.`, res.status);
  return res.json();
}

// Keeps only well-formed search results.
export function normalizeSearchResults(body) {
  const list = Array.isArray(body?.result) ? body.result : [];
  return list
    .filter((r) => r && typeof r.symbol === 'string' && r.symbol !== '')
    .map((r) => ({
      symbol: r.symbol,
      display_symbol: r.displaySymbol || r.symbol,
      description: r.description || '',
      type: r.type || ''
    }));
}

// Symbol lookup (global search if exchange is omitted, or restricted if provided)
export async function searchSymbols(query, exchange = null) {
  const params = { q: query };
  if (exchange) params.exchange = exchange;
  return normalizeSearchResults(await finnhubGet('/search', params));
}

// Company profile, or null when Finnhub has none (e.g. many ETFs return {}).
export async function getCompanyProfile(symbol) {
  const body = await finnhubGet('/stock/profile2', { symbol });
  return body && typeof body.name === 'string' && body.name !== '' ? body : null;
}
