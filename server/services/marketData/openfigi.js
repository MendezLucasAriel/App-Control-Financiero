import { ProviderError } from './providerError.js';

// OpenFIGI mapping client (docs: https://www.openfigi.com/api/documentation). Only the ticker is sent.
const MAPPING_URL = 'https://api.openfigi.com/v3/mapping';
const TIMEOUT_MS = 8000;

// First FIGI match of the first job, or null. "Not found" may come as `warning` or `error`.
export function pickFigi(body) {
  const first = Array.isArray(body) && Array.isArray(body[0]?.data) ? body[0].data[0] : null;
  if (!first) return null;
  return { figi: first.figi || null, shareClassFIGI: first.shareClassFIGI || null };
}

// Maps a US ticker (composite exchange code 'US') to { figi, shareClassFIGI } or null.
export async function mapUsTicker(ticker) {
  const headers = { 'Content-Type': 'application/json' };
  if (process.env.OPENFIGI_API_KEY) headers['X-OPENFIGI-APIKEY'] = process.env.OPENFIGI_API_KEY;
  let res;
  try {
    res = await fetch(MAPPING_URL, {
      method: 'POST',
      headers,
      body: JSON.stringify([{ idType: 'TICKER', idValue: ticker, exchCode: 'US' }]),
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
  } catch (err) {
    throw new ProviderError(`OpenFIGI no respondió (${err.name}).`);
  }
  if (res.status === 429) throw new ProviderError('OpenFIGI: se alcanzó el límite de consultas.', 429);
  if (!res.ok) throw new ProviderError(`OpenFIGI respondió con error ${res.status}.`, res.status);
  return pickFigi(await res.json());
}
