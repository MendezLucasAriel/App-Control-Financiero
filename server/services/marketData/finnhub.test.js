import test from 'node:test';
import assert from 'node:assert/strict';
import { searchSymbols, hasFinnhubKey } from './finnhub.js';

test('hasFinnhubKey checks presence of FINNHUB_API_KEY', () => {
  const orig = process.env.FINNHUB_API_KEY;
  try {
    delete process.env.FINNHUB_API_KEY;
    assert.equal(hasFinnhubKey(), false);
    process.env.FINNHUB_API_KEY = 'test_key';
    assert.equal(hasFinnhubKey(), true);
  } finally {
    if (orig !== undefined) process.env.FINNHUB_API_KEY = orig;
    else delete process.env.FINNHUB_API_KEY;
  }
});

test('searchSymbols calls Finnhub without forcing exchange: US by default', async () => {
  const origKey = process.env.FINNHUB_API_KEY;
  const origFetch = globalThis.fetch;
  process.env.FINNHUB_API_KEY = 'mock_key';

  let capturedUrl = null;
  globalThis.fetch = async (url) => {
    capturedUrl = new URL(url);
    return {
      ok: true,
      status: 200,
      json: async () => ({
        count: 1,
        result: [
          { description: 'VANGUARD FTSE ALL-WORLD', displaySymbol: 'VWRA.L', symbol: 'VWRA.L', type: 'ETP' }
        ]
      })
    };
  };

  try {
    // 1. Without exchange: global search, no exchange param sent
    const resGlobal = await searchSymbols('VWRA');
    assert.equal(capturedUrl.searchParams.get('q'), 'VWRA');
    assert.equal(capturedUrl.searchParams.has('exchange'), false);
    assert.equal(capturedUrl.searchParams.get('token'), 'mock_key');
    assert.deepEqual(resGlobal, [
      {
        symbol: 'VWRA.L',
        display_symbol: 'VWRA.L',
        description: 'VANGUARD FTSE ALL-WORLD',
        type: 'ETP'
      }
    ]);

    // 2. With explicit exchange
    await searchSymbols('AAPL', 'US');
    assert.equal(capturedUrl.searchParams.get('q'), 'AAPL');
    assert.equal(capturedUrl.searchParams.get('exchange'), 'US');
  } finally {
    globalThis.fetch = origFetch;
    if (origKey !== undefined) process.env.FINNHUB_API_KEY = origKey;
    else delete process.env.FINNHUB_API_KEY;
  }
});
