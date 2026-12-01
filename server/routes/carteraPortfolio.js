import { Router } from 'express';
import { db } from '../db.js';
import { roundMoney } from '../utils/decimal.js';
import { getAllBalances } from '../utils/ledger.js';
import { resolveRateType, getLatestRate, getUsdtUsdRate } from '../services/accountQueries.js';
import { loadCarteraPositions, listCarteraAssets, loadCustodyExclusionsMap } from '../services/carteraQueries.js';
import { aggregatePortfolio } from '../services/carteraPortfolio.js';

const router = Router();

// GET /api/cartera/portfolio?base=USD|ARS&rate_type=ccl|cripto
router.get('/', (req, res) => {
  try {
    const base = req.query.base === 'ARS' ? 'ARS' : 'USD';
    const rateType = resolveRateType(req.query.rate_type);
    const rate = getLatestRate(rateType);

    // Cash = balances of the active broker/exchange accounts (D4).
    const balances = getAllBalances();
    const cash = { ARS: 0, USD: 0, USDT: 0 };
    const brokerAccounts = db.prepare(`
      SELECT id, name FROM accounts
      WHERE is_active = 1 AND type IN ('broker', 'exchange')
      ORDER BY display_order ASC, name ASC
    `).all();

    const cashByAccount = brokerAccounts.map((acc) => {
      const b = balances[acc.id] || { ARS: 0, USD: 0, USDT: 0 };
      const accCash = {
        account_id: acc.id,
        account_name: acc.name,
        ARS: roundMoney(b.ARS || 0, 'ARS'),
        USD: roundMoney(b.USD || 0, 'USD'),
        USDT: roundMoney(b.USDT || 0, 'USDT')
      };
      cash.ARS += accCash.ARS;
      cash.USD += accCash.USD;
      cash.USDT += accCash.USDT;
      return accCash;
    });
    for (const c of Object.keys(cash)) cash[c] = roundMoney(cash[c], c);

    const exclusionsMap = loadCustodyExclusionsMap();

    const result = aggregatePortfolio({
      positions: loadCarteraPositions({ includeClosed: false }),
      assets: listCarteraAssets({ includeInactive: true }),
      cash,
      cashByAccount,
      exclusionsMap,
      base,
      arsPerUsd: rate ? rate.ars_per_usd : null,
      usdtRate: getUsdtUsdRate()
    });

    res.json({
      success: true,
      data: {
        summary: {
          ...result.summary,
          rate_type: rateType,
          rate: rate ? { date: rate.date, ars_per_usd: rate.ars_per_usd } : null
        },
        rows: result.rows,
        cash_by_account: result.cash_by_account,
        third_party: result.third_party
      },
      warnings: result.warnings
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

export default router;
