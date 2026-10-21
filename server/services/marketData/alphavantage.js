import { ProviderError } from './providerError.js';

// Alpha Vantage client (docs: https://www.alphavantage.co/documentation/). Only the symbol is sent.
// The API key travels as the `apikey` query param: never log request URLs.
const BASE_URL = 'https://www.alphavantage.co/query';
const TIMEOUT_MS = 15000;

export function hasAlphaVantageKey() {
  return Boolean(process.env.ALPHAVANTAGE_API_KEY);
}

// Alpha Vantage answers HTTP 200 with an `Information`, `Note` or `Error Message` key on problems.
export function avErrorFromBody(body) {
  if (!body || typeof body !== 'object') return new ProviderError('Alpha Vantage devolvió una respuesta vacía.');
  if (typeof body.Information === 'string' || typeof body.Note === 'string') {
    const msg = body.Information || body.Note;
    if (typeof msg === 'string' && msg.toLowerCase().includes('premium')) {
      return new ProviderError('Alpha Vantage: función exclusiva de planes premium.', 403);
    }
    return new ProviderError('Alpha Vantage: límite de consultas alcanzado o función no disponible en el plan gratuito.', 429);
  }
  if (typeof body['Error Message'] === 'string') return new ProviderError('Alpha Vantage no reconoce el símbolo.', 400);
  return null;
}

async function avGet(fn, symbol) {
  const key = process.env.ALPHAVANTAGE_API_KEY;
  if (!key) throw new ProviderError('No hay clave de Alpha Vantage configurada (ALPHAVANTAGE_API_KEY en .env).');
  const url = new URL(BASE_URL);
  url.searchParams.set('function', fn);
  url.searchParams.set('symbol', symbol);
  url.searchParams.set('apikey', key);
  let res;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (err) {
    throw new ProviderError(`Alpha Vantage no respondió (${err.name}).`);
  }
  if (!res.ok) throw new ProviderError(`Alpha Vantage respondió con error ${res.status}.`, res.status);
  const body = await res.json();
  const error = avErrorFromBody(body);
  if (error) throw error;
  return body;
}

// Price from a GLOBAL_QUOTE response, or null.
export function normalizeGlobalQuote(body) {
  const q = body?.['Global Quote'];
  const price = Number(q?.['05. price']);
  if (!Number.isFinite(price) || price <= 0) return null;
  const day = q['07. latest trading day'];
  return { price, as_of: typeof day === 'string' && day !== '' ? day : new Date().toISOString().slice(0, 10) };
}

export const getOverview = (symbol) => avGet('OVERVIEW', symbol);
export const getIncomeStatement = (symbol) => avGet('INCOME_STATEMENT', symbol);
export const getBalanceSheet = (symbol) => avGet('BALANCE_SHEET', symbol);
export const getCashFlow = (symbol) => avGet('CASH_FLOW', symbol);
export async function getGlobalQuote(symbol) {
  return normalizeGlobalQuote(await avGet('GLOBAL_QUOTE', symbol));
}
