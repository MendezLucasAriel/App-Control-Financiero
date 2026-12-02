import { db } from '../db.js';
import { toBase } from './fx.js';
import { todayISO, isValidDate } from '../utils/validation.js';

export const TRADE_RANGE_KEYS = [
  '1s', '2s', 'MTD', '1m', '3m', '6m', 'YTD', '1a',
  '2a', '3a', '5a', '7a', '10a', 'DTD', 'Todo'
];

function pad2(n) {
  return String(n).padStart(2, '0');
}

function formatIsoDate(year, month, day) {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

function subtractDaysIso(isoDate, days) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() - days);
  return formatIsoDate(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

function subtractMonthsIso(isoDate, months) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const targetMonthIndex = (m - 1) - months;
  const dt = new Date(Date.UTC(y, targetMonthIndex, 1));
  const lastDayOfTargetMonth = new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 0)).getUTCDate();
  const clampedDay = Math.min(d, lastDayOfTargetMonth);
  return formatIsoDate(dt.getUTCFullYear(), dt.getUTCMonth() + 1, clampedDay);
}

// Resolves one of the 15 extended ranges ('1s'..'1a', '2a'..'10a', 'DTD', 'Todo')
// into { key, from, to }. Explicit valid customFrom/customTo override computed bounds.
export function resolveDateRange(rangeKey = 'Todo', today = todayISO(), customFrom = null, customTo = null) {
  const key = TRADE_RANGE_KEYS.includes(rangeKey) ? rangeKey : 'Todo';
  const to = isValidDate(customTo) ? customTo : today;
  if (isValidDate(customFrom)) {
    return { key, from: customFrom, to };
  }

  const [y, m] = to.split('-').map(Number);
  let from = null;
  switch (key) {
    case '1s':
      from = subtractDaysIso(to, 7);
      break;
    case '2s':
      from = subtractDaysIso(to, 14);
      break;
    case 'MTD':
      from = formatIsoDate(y, m, 1);
      break;
    case '1m':
      from = subtractMonthsIso(to, 1);
      break;
    case '3m':
      from = subtractMonthsIso(to, 3);
      break;
    case '6m':
      from = subtractMonthsIso(to, 6);
      break;
    case 'YTD':
      from = formatIsoDate(y, 1, 1);
      break;
    case '1a':
      from = subtractMonthsIso(to, 12);
      break;
    case '2a':
      from = subtractMonthsIso(to, 24);
      break;
    case '3a':
      from = subtractMonthsIso(to, 36);
      break;
    case '5a':
      from = subtractMonthsIso(to, 60);
      break;
    case '7a':
      from = subtractMonthsIso(to, 84);
      break;
    case '10a':
      from = subtractMonthsIso(to, 120);
      break;
    case 'DTD':
      from = formatIsoDate(Math.floor(y / 10) * 10, 1, 1);
      break;
    case 'Todo':
    default:
      from = null;
      break;
  }
  return { key, from, to };
}

// Pure calculation of external capital flows on active broker/exchange accounts.
// Counts opening, adjustment, and transfers whose counterpart is NOT a broker/exchange.
export function computeExternalCapitalFlows({
  movements = [],
  brokerAccountIds = [],
  thirdPartyCostBase = 0,
  base = 'USD',
  arsPerUsd = null,
  usdtRate = 1
}) {
  const brokerSet = new Set((brokerAccountIds || []).map(Number));
  let flowCount = 0;
  let sumBase = 0;
  let missingRate = false;

  for (const m of movements || []) {
    if (!brokerSet.has(Number(m.account_id))) continue;
    const isDirect = m.kind === 'opening' || m.kind === 'adjustment';
    const isTransfer = m.kind === 'transfer_in' || m.kind === 'transfer_out';
    if (!isDirect && !isTransfer) continue;

    if (isTransfer) {
      const counterpartIsBroker =
        (m.counterpart_account_id != null && brokerSet.has(Number(m.counterpart_account_id))) ||
        m.counterpart_account_type === 'broker' ||
        m.counterpart_account_type === 'exchange';
      if (counterpartIsBroker) continue;
    }

    flowCount += 1;
    const converted = toBase(Number(m.amount), m.currency, base, arsPerUsd, usdtRate);
    if (converted === null) {
      missingRate = true;
    } else {
      sumBase += converted;
    }
  }

  if (flowCount === 0) {
    return {
      has_external_flows: false,
      flow_count: 0,
      net_contributions_base: null
    };
  }

  if (missingRate) {
    return {
      has_external_flows: true,
      flow_count: flowCount,
      net_contributions_base: null
    };
  }

  const tpCost = Number.isFinite(Number(thirdPartyCostBase)) && Number(thirdPartyCostBase) > 0
    ? Number(thirdPartyCostBase)
    : 0;

  return {
    has_external_flows: true,
    flow_count: flowCount,
    net_contributions_base: sumBase - tpCost
  };
}

// Pure Capital Origin formula (M4 / E5):
// - If no external flows exist, fallback transparently to max(0, cost_basis_total - realized_pnl_total) with is_estimated = true.
// - own_capital_base  = total_value <= 0 ? 0 : Math.min(total_value, Math.max(0, net_contributions_base))
// - gain_capital_base = Math.max(0, total_value - own_capital_base)
// - In a net loss (net_contributions >= total_value > 0), own_capital_pct = 100%, gain_capital_pct = 0%.
export function computeCapitalOrigin({
  totalValue,
  netContributionsBase = null,
  costBasisTotal = 0,
  realizedPnlTotal = 0,
  hasExternalFlows = false
}) {
  const isEstimated = !hasExternalFlows;
  let effectiveNet = netContributionsBase;

  if (!hasExternalFlows) {
    if (costBasisTotal === null || realizedPnlTotal === null) {
      effectiveNet = null;
    } else {
      effectiveNet = Math.max(0, Number(costBasisTotal || 0) - Number(realizedPnlTotal || 0));
    }
  }

  if (totalValue === null || totalValue === undefined || !Number.isFinite(Number(totalValue)) || effectiveNet === null) {
    return {
      total_value_base: totalValue ?? null,
      net_contributions_base: effectiveNet,
      own_capital_base: null,
      gain_capital_base: null,
      own_capital_pct: null,
      gain_capital_pct: null,
      is_estimated: isEstimated,
      has_external_flows: hasExternalFlows
    };
  }

  const total = Number(totalValue);
  const net = Number(effectiveNet);
  const own = total <= 0 ? 0 : Math.min(total, Math.max(0, net));
  const gain = Math.max(0, total - own);
  const ownPct = total <= 0 ? 0 : (own / total) * 100;
  const gainPct = total <= 0 ? 0 : (gain / total) * 100;

  return {
    total_value_base: total,
    net_contributions_base: net,
    own_capital_base: own,
    gain_capital_base: gain,
    own_capital_pct: ownPct,
    gain_capital_pct: gainPct,
    is_estimated: isEstimated,
    has_external_flows: hasExternalFlows
  };
}

// Loads external capital flow movements on active broker/exchange accounts from SQLite.
export function loadBrokerExternalMovements({ fromDate = null, toDate = todayISO(), accountId = null } = {}) {
  const brokerRows = db.prepare(`
    SELECT id FROM accounts
    WHERE is_active = 1 AND type IN ('broker', 'exchange')
  `).all();
  const brokerAccountIds = brokerRows.map((r) => r.id);
  if (brokerAccountIds.length === 0) {
    return { brokerAccountIds: [], movements: [] };
  }

  const where = [
    "a.is_active = 1",
    "a.type IN ('broker', 'exchange')",
    "m.kind IN ('opening', 'adjustment', 'transfer_in', 'transfer_out')",
    'm.date <= ?'
  ];
  const params = [toDate];

  if (fromDate) {
    where.push('m.date >= ?');
    params.push(fromDate);
  }
  if (accountId) {
    where.push('m.account_id = ?');
    params.push(Number(accountId));
  }

  const movements = db.prepare(`
    SELECT m.id, m.account_id, m.currency, m.amount, m.kind, m.ref_type, m.ref_id, m.date,
           CASE
             WHEN m.kind = 'transfer_in' THEN tr.source_account_id
             WHEN m.kind = 'transfer_out' THEN tr.target_account_id
             ELSE NULL
           END AS counterpart_account_id,
           ca.type AS counterpart_account_type
    FROM account_movements m
    JOIN accounts a ON a.id = m.account_id
    LEFT JOIN account_transfers tr ON m.ref_type = 'transfer' AND tr.id = m.ref_id
    LEFT JOIN accounts ca ON ca.id = (
      CASE
        WHEN m.kind = 'transfer_in' THEN tr.source_account_id
        WHEN m.kind = 'transfer_out' THEN tr.target_account_id
        ELSE NULL
      END
    )
    WHERE ${where.join(' AND ')}
  `).all(...params);

  return { brokerAccountIds, movements };
}
