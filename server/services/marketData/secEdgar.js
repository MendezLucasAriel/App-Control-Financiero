import { saveRawApiResponse, getMarketDb } from '../../marketDb.js';
import { ProviderError } from './providerError.js';

export const SEC_TICKERS_URL = 'https://www.sec.gov/files/company_tickers.json';
export const SEC_FACTS_BASE_URL = 'https://data.sec.gov/api/xbrl/companyfacts/CIK';
export const SEC_USER_AGENT = 'AppControlFinanciero/1.0 (admin@appcontrolfinanciero.local)';
const MIN_SEC_INTERVAL_MS = 200; // Max 5 req/s

let lastSecRequestTime = 0;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function throttleSec() {
  const now = Date.now();
  const elapsed = now - lastSecRequestTime;
  if (elapsed < MIN_SEC_INTERVAL_MS) {
    await sleep(MIN_SEC_INTERVAL_MS - elapsed);
  }
  lastSecRequestTime = Date.now();
}

export const SEC_XBRL_TAGS = {
  // 1. Ingresos Operativos Netos (Revenue)
  revenue: {
    'us-gaap': [
      'RevenueFromContractWithCustomerExcludingAssessedTax',
      'SalesRevenueNet',
      'Revenues',
      'SalesRevenueGoodsNet'
    ],
    'ifrs-full': [
      'Revenue',
      'RevenueFromContractsWithCustomers'
    ]
  },

  // 2. Resultado Operativo (EBIT / Operating Income)
  operating_income: {
    'us-gaap': [
      'OperatingIncomeLoss'
    ],
    'ifrs-full': [
      'OperatingProfitLoss',
      'ProfitLossFromOperatingActivities'
    ]
  },

  // 3. Resultado Neto (Net Income)
  net_income: {
    'us-gaap': [
      'NetIncomeLoss',
      'ProfitLoss'
    ],
    'ifrs-full': [
      'ProfitLoss',
      'ProfitLossAttributableToOwnersOfParent'
    ]
  },

  // 4. Flujo de Caja Operativo (Operating Cash Flow - OCF)
  operating_cashflow: {
    'us-gaap': [
      'NetCashProvidedByUsedInOperatingActivities'
    ],
    'ifrs-full': [
      'CashFlowsFromUsedInOperatingActivities'
    ]
  },

  // 5. Inversión en Bienes de Uso (Capital Expenditures - CapEx)
  capex: {
    'us-gaap': [
      'PaymentsToAcquirePropertyPlantAndEquipment',
      'PaymentsToAcquireProductiveAssets',
      'PaymentsToAcquireProductiveAssetsAndIntangibles'
    ],
    'ifrs-full': [
      'PurchaseOfPropertyPlantAndEquipmentClassifiedAsInvestingActivities',
      'PurchaseOfPropertyPlantAndEquipment'
    ]
  },

  // 6. Depreciación y Amortización (D&A)
  depreciation: {
    'us-gaap': [
      'DepreciationDepletionAndAmortization',
      'DepreciationAndAmortization',
      'Depreciation'
    ],
    'ifrs-full': [
      'DepreciationAndAmortisationExpense',
      'DepreciationExpense'
    ]
  },

  // 7. Compensación en Acciones (Stock-Based Compensation - SBC)
  sbc: {
    'us-gaap': [
      'ShareBasedCompensation',
      'AllocatedShareBasedCompensationExpense'
    ],
    'ifrs-full': [
      'ShareBasedPaymentTransactions'
    ]
  },

  // 8. Efectivo y Equivalentes + Inversiones a Corto Plazo (Total Cash)
  cash_and_equiv: {
    'us-gaap': [
      'CashAndCashEquivalentsAtCarryingValue',
      'CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents'
    ],
    'ifrs-full': [
      'CashAndCashEquivalents'
    ]
  },
  short_term_investments: {
    'us-gaap': [
      'MarketableSecuritiesCurrent',
      'AvailableForSaleSecuritiesCurrent',
      'ShortTermInvestments'
    ],
    'ifrs-full': [
      'CurrentFinancialAssetsAtFairValueThroughProfitOrLoss',
      'OtherCurrentFinancialAssets'
    ]
  },

  // 9. Deuda Total (Short-Term + Long-Term Debt)
  debt_current: {
    'us-gaap': [
      'DebtCurrent',
      'ShortTermBorrowings',
      'CommercialPaper'
    ],
    'ifrs-full': [
      'BorrowingsCurrent',
      'CurrentFinancialLiabilities'
    ]
  },
  debt_noncurrent: {
    'us-gaap': [
      'LongTermDebtNoncurrent',
      'LongTermDebt'
    ],
    'ifrs-full': [
      'BorrowingsNoncurrent',
      'NoncurrentFinancialLiabilities'
    ]
  },
  debt_combined: {
    'us-gaap': [
      'LongTermDebtAndCapitalLeaseObligations',
      'DebtAndCapitalLeaseObligations'
    ],
    'ifrs-full': []
  },

  // 10. Patrimonio Neto / Valor Libro (Book Value)
  equity: {
    'us-gaap': [
      'StockholdersEquity',
      'CommonStockholdersEquity'
    ],
    'ifrs-full': [
      'Equity',
      'EquityAttributableToOwnersOfParent'
    ]
  },

  // 11. Acciones en Circulación (Shares Outstanding)
  shares_outstanding: {
    'us-gaap': [
      'CommonStockSharesOutstanding',
      'WeightedAverageNumberOfDilutedSharesOutstanding'
    ],
    'ifrs-full': [
      'WeightedAverageNumberOfSharesOutstanding',
      'NumberOfSharesOutstanding'
    ]
  },

  // 12. Resultado Antes de Impuestos (Pretax Income)
  pretax_income: {
    'us-gaap': [
      'IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments',
      'IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest'
    ],
    'ifrs-full': [
      'ProfitLossBeforeTax'
    ]
  },

  // 13. Gasto por Impuesto a las Ganancias (Income Tax Expense)
  tax_expense: {
    'us-gaap': [
      'IncomeTaxExpenseBenefit',
      'CurrentIncomeTaxExpenseBenefit'
    ],
    'ifrs-full': [
      'IncomeTaxExpenseContinuingOperations',
      'IncomeTaxExpense'
    ]
  },

  // 14. Gasto Financiero por Intereses (Interest Expense)
  interest_expense: {
    'us-gaap': [
      'InterestExpense',
      'InterestAndDebtExpense'
    ],
    'ifrs-full': [
      'FinanceCosts'
    ]
  }
};

/**
 * Resuelve y cachea el CIK de 10 dígitos para un ticker dado.
 */
export async function resolveCik(ticker) {
  if (!ticker || typeof ticker !== 'string') return null;
  const cleanTicker = ticker.trim().toUpperCase();
  const db = getMarketDb();

  // 1. Buscar en caché local de SQLite
  const cached = db.prepare('SELECT cik10 FROM sec_cik_map WHERE ticker = ?').get(cleanTicker);
  if (cached && cached.cik10) {
    return cached.cik10;
  }

  // 2. Si no está en caché o la tabla está vacía, refrescar desde sec.gov
  await throttleSec();
  try {
    const res = await fetch(SEC_TICKERS_URL, {
      headers: { 'User-Agent': SEC_USER_AGENT, 'Accept-Encoding': 'gzip, deflate' }
    });
    if (!res.ok) {
      throw new ProviderError(`SEC EDGAR company_tickers respondió ${res.status}`, res.status);
    }
    const data = await res.json();

    const insertStmt = db.prepare(`
      INSERT OR REPLACE INTO sec_cik_map (ticker, cik_str, cik10, title, updated_at)
      VALUES (?, ?, ?, ?, datetime('now'))
    `);

    let foundCik = null;
    const entries = Object.values(data);

    db.exec('BEGIN TRANSACTION;');
    try {
      for (const item of entries) {
        if (!item || !item.ticker) continue;
        const t = String(item.ticker).trim().toUpperCase();
        const cikStr = Number(item.cik_str);
        const cik10 = String(cikStr).padStart(10, '0');
        insertStmt.run(t, cikStr, cik10, item.title || null);
        if (t === cleanTicker) {
          foundCik = cik10;
        }
      }
      db.exec('COMMIT;');
    } catch (e) {
      db.exec('ROLLBACK;');
      throw e;
    }

    return foundCik;
  } catch (err) {
    console.warn(`[secEdgar] Error resolviendo CIK para ${cleanTicker}:`, err?.message);
    return null;
  }
}

/**
 * Consulta y extrae las 16 métricas de STATEMENTS_COLUMNS desde SEC EDGAR XBRL.
 */
export async function getSecCompanyFacts(ticker) {
  const cik10 = await resolveCik(ticker);
  if (!cik10) return null;

  await throttleSec();
  const url = `${SEC_FACTS_BASE_URL}${cik10}.json`;
  let res;
  try {
    res = await fetch(url, {
      headers: { 'User-Agent': SEC_USER_AGENT, 'Accept-Encoding': 'gzip, deflate' }
    });
  } catch (err) {
    throw new ProviderError(`SEC EDGAR no respondió para ${ticker} (${err.name})`);
  }

  if (res.status === 404) return null;
  if (res.status === 429) {
    throw new ProviderError('SEC EDGAR: Límite de consultas alcanzado. Esperando enfriamiento.', 429);
  }
  if (!res.ok) {
    throw new ProviderError(`SEC EDGAR respondió ${res.status}`, res.status);
  }

  const payload = await res.json();
  saveRawApiResponse('sec_edgar', 'companyfacts', ticker.toUpperCase(), payload, res.status);

  return parseSecFactsToMetrics(payload);
}

/**
 * Parsea el JSON de hechos contables a las 16 columnas de STATEMENTS_COLUMNS.
 */
export function parseSecFactsToMetrics(factsPayload) {
  if (!factsPayload || !factsPayload.facts) return null;
  const facts = factsPayload.facts;
  const taxonomy = facts['us-gaap'] ? 'us-gaap' : (facts['ifrs-full'] ? 'ifrs-full' : null);
  if (!taxonomy) return null;

  const conceptData = facts[taxonomy];

  // Helper para extraer lista de facts de un concepto seleccionando la serie más reciente
  const getFactsForConcept = (conceptKey) => {
    const candidateTags = SEC_XBRL_TAGS[conceptKey]?.[taxonomy] || [];
    let bestList = [];
    let latestEnd = '';

    for (const tag of candidateTags) {
      if (conceptData[tag] && conceptData[tag].units) {
        const units = conceptData[tag].units;
        const unitKey = units.USD ? 'USD' : (units.shares ? 'shares' : Object.keys(units)[0]);
        if (unitKey && Array.isArray(units[unitKey]) && units[unitKey].length > 0) {
          const list = units[unitKey];
          let maxEnd = '';
          for (const item of list) {
            if (item && item.end && item.end > maxEnd) maxEnd = item.end;
          }
          if (maxEnd > latestEnd) {
            latestEnd = maxEnd;
            bestList = list;
          }
        }
      }
    }
    return bestList;
  };

  // Algoritmo de desacumulación estricto por duración de días (§3.4.2 de SPEC_PROVEEDORES_FUNDAMENTALES_SEC_EDGAR.md)
  const extractQuarterlySeries = (conceptKey) => {
    const rawList = getFactsForConcept(conceptKey);
    if (!rawList || rawList.length === 0) return [];

    const valid = rawList.filter(f =>
      f && typeof f.val === 'number' && typeof f.end === 'string' &&
      (f.form === '10-Q' || f.form === '10-K' || f.form === '20-F' || !f.form)
    );

    // Si los hechos no tienen start (e.g. fixtures de test), agrupamos directamente por end
    const hasStartDates = valid.some(f => Boolean(f.start));
    if (!hasStartDates) {
      const byEnd = new Map();
      for (const item of valid) {
        const existing = byEnd.get(item.end);
        if (!existing || (item.filed && existing.filed && item.filed > existing.filed)) {
          byEnd.set(item.end, item);
        }
      }
      return Array.from(byEnd.values()).sort((a, b) => (a.end < b.end ? 1 : -1)).slice(0, 20);
    }

    const parseDays = (f) => {
      if (!f.start || !f.end) return 90;
      return Math.round((new Date(f.end) - new Date(f.start)) / 86400000);
    };

    // Agrupar hechos por año de la fecha de cierre (end)
    const byYear = new Map();
    for (const f of valid) {
      const days = parseDays(f);
      const yr = parseInt(f.end.slice(0, 4), 10);
      if (!Number.isFinite(yr)) continue;

      if (!byYear.has(yr)) {
        byYear.set(yr, { q1: null, q2_3m: null, q2_6m: null, q3_3m: null, q3_9m: null, fy_12m: null });
      }
      const y = byYear.get(yr);

      // Clasificación por duración (§3.4.2)
      if (days >= 70 && days <= 115) {
        const month = f.end.slice(5, 7);
        if (f.fp === 'Q1' || (month <= '03' && !y.q1)) {
          if (!y.q1 || (f.filed && y.q1.filed && f.filed > y.q1.filed)) y.q1 = f;
        } else if (f.fp === 'Q2' || (month >= '05' && month <= '07')) {
          if (!y.q2_3m || (f.filed && y.q2_3m.filed && f.filed > y.q2_3m.filed)) y.q2_3m = f;
        } else if (f.fp === 'Q3' || (month >= '08' && month <= '10')) {
          if (!y.q3_3m || (f.filed && y.q3_3m.filed && f.filed > y.q3_3m.filed)) y.q3_3m = f;
        }
      } else if (days >= 160 && days <= 205) {
        if (!y.q2_6m || (f.filed && y.q2_6m.filed && f.filed > y.q2_6m.filed)) y.q2_6m = f;
      } else if (days >= 250 && days <= 295) {
        if (!y.q3_9m || (f.filed && y.q3_9m.filed && f.filed > y.q3_9m.filed)) y.q3_9m = f;
      } else if (days >= 340 && days <= 385) {
        if (!y.fy_12m || (f.filed && y.fy_12m.filed && f.filed > y.fy_12m.filed)) y.fy_12m = f;
      }
    }

    // Deducción matemática cronológica
    const cleanQuarters = [];
    const sortedYears = Array.from(byYear.keys()).sort((a, b) => b - a);

    for (const yr of sortedYears) {
      const y = byYear.get(yr);
      const q1 = y.q1?.val ?? null;
      const q2 = y.q2_3m?.val ?? (y.q2_6m && q1 != null ? y.q2_6m.val - q1 : null);
      const q3 = y.q3_3m?.val ?? (y.q3_9m && y.q2_6m ? y.q3_9m.val - y.q2_6m.val : (y.q3_9m && q1 != null && q2 != null ? y.q3_9m.val - (q1 + q2) : null));
      const q4 = y.fy_12m && y.q3_9m ? y.fy_12m.val - y.q3_9m.val : (y.fy_12m && q1 != null && q2 != null && q3 != null ? y.fy_12m.val - (q1 + q2 + q3) : null);

      if (q4 != null) cleanQuarters.push({ quarter: `${yr}-Q4`, end: `${yr}-12-31`, val: q4 });
      if (q3 != null) cleanQuarters.push({ quarter: `${yr}-Q3`, end: y.q3_3m?.end || y.q3_9m?.end || `${yr}-09-30`, val: q3 });
      if (q2 != null) cleanQuarters.push({ quarter: `${yr}-Q2`, end: y.q2_3m?.end || y.q2_6m?.end || `${yr}-06-30`, val: q2 });
      if (q1 != null) cleanQuarters.push({ quarter: `${yr}-Q1`, end: y.q1?.end || `${yr}-03-31`, val: q1 });
    }

    return cleanQuarters.sort((a, b) => (a.end < b.end ? 1 : -1)).slice(0, 20);
  };

  // Balances (instantánea)
  const extractInstantSeries = (conceptKey) => {
    const rawList = getFactsForConcept(conceptKey);
    if (!rawList || rawList.length === 0) return [];
    const valid = rawList.filter((f) => f && typeof f.end === 'string' && typeof f.val === 'number');
    const byEnd = new Map();
    for (const item of valid) {
      const existing = byEnd.get(item.end);
      if (!existing || (item.filed && existing.filed && item.filed > existing.filed)) {
        byEnd.set(item.end, item);
      }
    }
    return Array.from(byEnd.values()).sort((a, b) => (a.end < b.end ? 1 : -1)).slice(0, 5);
  };

  const revSeries = extractQuarterlySeries('revenue');
  const ocfSeries = extractQuarterlySeries('operating_cashflow');
  const capexSeries = extractQuarterlySeries('capex');
  const opIncSeries = extractQuarterlySeries('operating_income');
  const sbcSeries = extractQuarterlySeries('sbc');
  const depSeries = extractQuarterlySeries('depreciation');
  const pretaxSeries = extractQuarterlySeries('pretax_income');
  const taxSeries = extractQuarterlySeries('tax_expense');
  const intSeries = extractQuarterlySeries('interest_expense');

  const eqSeries = extractInstantSeries('equity');
  const cashSeries = extractInstantSeries('cash_and_equiv');
  const stInvSeries = extractInstantSeries('short_term_investments');
  const curDebtSeries = extractInstantSeries('debt_current');
  const nonCurDebtSeries = extractInstantSeries('debt_noncurrent');
  const sharesSeries = extractInstantSeries('shares_outstanding');

  // Sumador de los últimos 4 trimestres para TTM
  const sum4 = (series) => {
    if (!series || series.length === 0) return null;
    const count = Math.min(series.length, 4);
    let total = 0;
    for (let i = 0; i < count; i++) total += series[i].val;
    return count < 4 && count >= 2 ? total * (4 / count) : total;
  };

  const revenue_ttm = sum4(revSeries);
  const operating_cashflow_ttm = sum4(ocfSeries);
  const capex_ttm = sum4(capexSeries);
  const fcf_ttm = (operating_cashflow_ttm !== null && capex_ttm !== null)
    ? operating_cashflow_ttm - Math.abs(capex_ttm)
    : operating_cashflow_ttm;

  const ebit_ttm = sum4(opIncSeries);
  const depreciation_ttm = sum4(depSeries) ?? (ebit_ttm !== null ? 0 : null);
  const ebitda_ttm = (ebit_ttm !== null && depreciation_ttm !== null)
    ? ebit_ttm + depreciation_ttm
    : ebit_ttm;

  const sbc_ttm = sum4(sbcSeries) ?? 0;
  const interest_expense_ttm = sum4(intSeries) ?? 0;

  const pretax_ttm = sum4(pretaxSeries);
  const tax_ttm = sum4(taxSeries);
  let effective_tax_rate = 0.21;
  if (pretax_ttm !== null && tax_ttm !== null && pretax_ttm > 0) {
    effective_tax_rate = Math.min(Math.max(tax_ttm / pretax_ttm, 0), 0.40);
  }

  const nopat_ttm = ebit_ttm !== null
    ? ebit_ttm * (1 - effective_tax_rate)
    : null;

  // Variables de balance más reciente
  const book_value_total = eqSeries[0]?.val ?? null;
  const cash_val = cashSeries[0]?.val ?? 0;
  const st_inv_val = stInvSeries[0]?.val ?? 0;
  const total_cash = (cashSeries.length > 0 || stInvSeries.length > 0) ? cash_val + st_inv_val : 0;

  const cur_debt = curDebtSeries[0]?.val ?? 0;
  const non_cur_debt = nonCurDebtSeries[0]?.val ?? 0;
  const total_debt = cur_debt + non_cur_debt; // Deuda 0 si no tiene pasivos financieros (e.g. ISRG)

  const shares_now = sharesSeries[0]?.val ?? null;
  const shares_old = sharesSeries[4]?.val ?? null;
  let buyback_yield = 0;
  if (shares_now !== null && shares_old !== null && shares_old > 0) {
    buyback_yield = Math.min(Math.max((shares_old - shares_now) / shares_old, -0.50), 0.25);
  }

  // Margen operativo promedio 5 años (hasta 20 trimestres)
  let avg_operating_margin_5y = null;
  if (revSeries.length >= 2 && opIncSeries.length >= 2) {
    const count = Math.min(revSeries.length, opIncSeries.length);
    let sumMargins = 0;
    let validCount = 0;
    for (let i = 0; i < count; i++) {
      const rev = revSeries[i].val;
      const op = opIncSeries[i].val;
      if (rev > 0 && op !== null && op !== undefined) {
        const m = Math.min(Math.max(op / rev, -0.50), 0.75);
        sumMargins += m;
        validCount++;
      }
    }
    if (validCount >= 2) {
      avg_operating_margin_5y = sumMargins / validCount;
    }
  }

  // ROIC Mauboussin 2022
  let roic = null;
  if (nopat_ttm !== null && book_value_total !== null && revenue_ttm !== null) {
    const excessCash = Math.max(0, total_cash - 0.02 * revenue_ttm);
    const investedCapital = total_debt + Math.max(book_value_total, 0) - excessCash;
    const icFloor = 0.10 * revenue_ttm;
    const finalIc = investedCapital <= 0 ? icFloor : investedCapital;
    if (finalIc > 0) {
      roic = Math.min(Math.max(nopat_ttm / finalIc, -0.50), 0.60);
    }
  }

  const statements_period = revSeries[0]?.end || eqSeries[0]?.end || null;

  return {
    revenue_ttm,
    nopat_ttm,
    depreciation_ttm,
    sbc_ttm,
    fcf_ttm,
    ebitda_ttm,
    total_debt,
    total_cash,
    interest_expense_ttm,
    effective_tax_rate,
    book_value_total,
    operating_cashflow_ttm,
    avg_operating_margin_5y,
    buyback_yield,
    roic,
    statements_period,
    shares_outstanding: shares_now
  };
}