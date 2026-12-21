import crypto from 'node:crypto';
import { parseCSV } from '../utils/csvParser.js';
import { isValidQuantity, normalizeQty, toNumber } from '../utils/decimal.js';

export const IBKR_COLUMN_ALIASES = {
  symbol: ['Symbol', 'Ticker'],
  description: ['Description'],
  conid: ['Conid', 'Contract ID', 'ContractId'],
  isin: ['ISIN'],
  figi: ['FIGI', 'ShareClassFIGI', 'Share Class FIGI'],
  listing_exchange: ['ListingExchange', 'Exchange'],
  currency: ['Currency', 'CurrencyPrimary'],
  asset_class: ['AssetClass', 'Asset Class'],
  level_of_detail: ['LevelOfDetail', 'Level of Detail'],
  transaction_type: ['TransactionType', 'Transaction Type'],
  trade_date: ['TradeDate', 'Trade Date', 'Date'],
  trade_time: ['TradeTime', 'Trade Time', 'Time'],
  settle_date: ['SettleDateTarget', 'Settle Date', 'SettleDate'],
  buy_sell: ['Buy/Sell', 'BuySell', 'Side', 'Action'],
  quantity: ['Quantity', 'Qty'],
  price: ['TradePrice', 'Price'],
  multiplier: ['Multiplier'],
  proceeds: ['Proceeds'],
  ib_commission: ['IBCommission', 'IB Commission', 'Commission'],
  ib_commission_currency: ['IBCommissionCurrency', 'Commission Currency'],
  taxes: ['Taxes'],
  exec_id: ['IBExecID', 'ExecID', 'Execution ID', 'IBExecId'],
  order_id: ['IBOrderID', 'OrderID', 'Order ID'],
};

export const IBKR_REQUIRED = ['symbol', 'currency', 'trade_date', 'buy_sell', 'quantity', 'price'];

/**
 * Normalizes a header or alias string for comparison (lowercase, removes spaces, slashes, underscores, dashes).
 * @param {string} str
 * @returns {string}
 */
function normalizeHeaderStr(str) {
  return (str || '').toLowerCase().replace(/[\s_/\-]/g, '');
}

/**
 * Maps CSV header row to canonical keys.
 * Returns { [canonicalKey]: columnIndex } or null if any required column is missing.
 * @param {string[]} headerRow
 * @returns {Record<string, number> | null}
 */
export function mapHeader(headerRow) {
  if (!Array.isArray(headerRow) || headerRow.length === 0) return null;

  const rowNorm = headerRow.map(cell => normalizeHeaderStr(cell));
  const colMap = {};

  for (const [key, aliases] of Object.entries(IBKR_COLUMN_ALIASES)) {
    for (const alias of aliases) {
      const aliasNorm = normalizeHeaderStr(alias);
      const idx = rowNorm.indexOf(aliasNorm);
      if (idx !== -1) {
        colMap[key] = idx;
        break;
      }
    }
  }

  const hasAllRequired = IBKR_REQUIRED.every(req => colMap[req] !== undefined);
  if (!hasAllRequired) {
    return null;
  }

  return colMap;
}

/**
 * Parses and normalizes IBKR date ('YYYYMMDD', 'YYYY-MM-DD', 'YYYY/MM/DD') to 'YYYY-MM-DD'.
 * Returns null if invalid.
 * @param {string} value
 * @returns {string | null}
 */
export function parseIbkrDate(value) {
  if (!value || typeof value !== 'string') return null;
  const raw = value.trim().split(/[\s,;T]/)[0];
  const match = raw.match(/^(\d{4})[-/]?(\d{2})[-/]?(\d{2})$/);
  if (!match) return null;

  const year = parseInt(match[1], 10);
  const month = parseInt(match[2], 10);
  const day = parseInt(match[3], 10);

  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }

  return `${match[1]}-${match[2]}-${match[3]}`;
}

/**
 * Parses and normalizes IBKR time ('HHMMSS', 'HHMM', 'HH:MM:SS', 'HH:MM') to 'HH:MM:SS'.
 * Also supports timestamps with date/timezone (e.g. '2026-10-20 15:45:00 EDT' or '20261020;143522').
 * Returns null if invalid or empty.
 * @param {string} value
 * @returns {string | null}
 */
export function parseIbkrTime(value) {
  if (!value || typeof value !== 'string') return null;
  let str = value.trim();
  if (!str) return null;

  let hh, mm, ss;

  if (str.includes(':')) {
    const colonsMatch = str.match(/(?:^|[\sT])(\d{1,2}):(\d{2})(?::(\d{2}))?(?:$|[\sZ])/);
    if (!colonsMatch) return null;
    hh = colonsMatch[1].padStart(2, '0');
    mm = colonsMatch[2];
    ss = colonsMatch[3] ? colonsMatch[3] : '00';
  } else {
    if (str.includes(';')) {
      const parts = str.split(';');
      str = parts[1] ? parts[1].trim() : '';
    }
    const digitsMatch = str.match(/^(\d{4}|\d{6})$/);
    if (!digitsMatch) return null;
    const d = digitsMatch[1];
    hh = d.slice(0, 2);
    mm = d.slice(2, 4);
    ss = d.length === 6 ? d.slice(4, 6) : '00';
  }

  const hNum = parseInt(hh, 10);
  const mNum = parseInt(mm, 10);
  const sNum = parseInt(ss, 10);
  if (hNum < 0 || hNum > 23 || mNum < 0 || mNum > 59 || sNum < 0 || sNum > 59) {
    return null;
  }

  return `${hh}:${mm}:${ss}`;
}

/**
 * Normalizes quantity string: removes signs, thousands separators, validates with isValidQuantity and normalizes with normalizeQty.
 * Returns string or null if invalid.
 * @param {string | number} value
 * @returns {string | null}
 */
export function normalizeIbkrQuantity(value) {
  if (value == null) return null;
  let str = String(value).trim();
  if (!str) return null;

  if (str.startsWith('(') && str.endsWith(')')) {
    str = str.slice(1, -1).trim();
  }
  str = str.replace(/^[+-]/, '').replace(/[+-]$/, '').trim();
  if (!str) return null;

  const hasComma = str.includes(',');
  const hasDot = str.includes('.');

  if (hasComma && hasDot) {
    if (str.lastIndexOf(',') < str.lastIndexOf('.')) {
      str = str.replace(/,/g, '');
    } else {
      str = str.replace(/\./g, '').replace(',', '.');
    }
  } else if (hasComma && !hasDot) {
    const parts = str.split(',');
    if (parts.length === 2 && (parts[0] === '0' || parts[1].length !== 3)) {
      str = parts[0] + '.' + parts[1];
    } else {
      str = str.replace(/,/g, '');
    }
  }

  if (!isValidQuantity(str)) {
    return null;
  }

  return normalizeQty(str);
}

/**
 * Builds unique external identifier for a trade.
 * Uses row.exec_id if present, otherwise generates a deterministic SHA-256 hash.
 * @param {object} row
 * @returns {string}
 */
export function buildExternalId(row) {
  if (!row) return '';
  if (row.exec_id && String(row.exec_id).trim() !== '') {
    return String(row.exec_id).trim();
  }

  const symbol = (row.symbol || '').trim().toUpperCase();
  const tradeDate = (row.trade_date || '').trim();
  const tradeTime = (row.trade_time || '').trim();
  const buySell = (row.buy_sell || row.trade_type || '').trim().toLowerCase();
  const quantity = row.quantity != null ? String(row.quantity).trim() : '';
  const price = row.price != null ? String(row.price).trim() : '';

  const payload = [symbol, tradeDate, tradeTime, buySell, quantity, price].join('|');
  return crypto.createHash('sha256').update(payload).digest('hex');
}

/**
 * Helper to clean numeric strings with commas/currency symbols before Big/toNumber conversion.
 * @param {string | number} val
 * @returns {string | null}
 */
function cleanNumberStr(val) {
  if (val == null) return null;
  let str = String(val).trim().replace(/[$€\s]/g, '');
  if (!str) return null;

  const hasComma = str.includes(',');
  const hasDot = str.includes('.');
  if (hasComma && hasDot) {
    if (str.lastIndexOf(',') < str.lastIndexOf('.')) {
      str = str.replace(/,/g, '');
    } else {
      str = str.replace(/\./g, '').replace(',', '.');
    }
  } else if (hasComma && !hasDot) {
    str = str.replace(',', '.');
  }

  return str;
}

const ETF_WORD_REGEX = /\b(ETF|ETN|ETC|ISHARES|ISHR|VANGUARD|VANG|INVESCO|SPDR|UCITS|INDEX|MSCI|FTSE|XTRACKERS|AMUNDI|WISDOMTREE|LYXOR)\b/i;

/**
 * Infers whether an asset is an ETF or a Stock based on its description, symbol and listing exchange.
 * Uses word boundaries so tickers/names like "NETFLIX INC" do not falsely match "ETF".
 * @param {string | null | undefined} description
 * @param {string | null | undefined} symbol
 * @param {string | null | undefined} [listingExchange=null]
 * @returns {'etf' | 'stock'}
 */
export function inferAssetClass(description, symbol, listingExchange = null) {
  const ex = typeof listingExchange === 'string' ? listingExchange.trim().toUpperCase() : '';
  if (ex === 'LSEETF') return 'etf';
  const target = `${description || ''} ${symbol || ''}`;
  if (ETF_WORD_REGEX.test(target)) {
    return 'etf';
  }
  return 'stock';
}

/**
 * Parses a single row from IBKR trades.
 * Filters out non-stock, non-execution, or non-1-multiplier rows.
 * @param {string[] | object} cells - Array of string cells or mapped row object
 * @param {Record<string, number> | number} [colMapOrIndex] - Column index map or row index
 * @param {number} [maybeIndex=0] - Row index if colMap is 2nd argument
 * @returns {{ ok: boolean, value?: object, reason?: string, index?: number }}
 */
export function parseTradeRow(cells, colMapOrIndex = null, maybeIndex = 0) {
  let colMap = null;
  let rowIndex = 0;

  if (typeof colMapOrIndex === 'object' && colMapOrIndex !== null) {
    colMap = colMapOrIndex;
    rowIndex = typeof maybeIndex === 'number' ? maybeIndex : 0;
  } else if (typeof colMapOrIndex === 'number') {
    rowIndex = colMapOrIndex;
  }

  let raw = {};
  if (Array.isArray(cells)) {
    if (!colMap) {
      return { ok: false, reason: 'missing_column_map', index: rowIndex, value: null };
    }
    for (const [key, colIdx] of Object.entries(colMap)) {
      raw[key] = cells[colIdx] != null ? String(cells[colIdx]).trim() : '';
    }
  } else if (typeof cells === 'object' && cells !== null) {
    const objKeys = Object.keys(cells);
    for (const [key, aliases] of Object.entries(IBKR_COLUMN_ALIASES)) {
      if (cells[key] !== undefined) {
        raw[key] = cells[key] != null ? String(cells[key]).trim() : '';
      } else {
        const matchKey = objKeys.find(k => aliases.some(a => normalizeHeaderStr(a) === normalizeHeaderStr(k)));
        if (matchKey && cells[matchKey] !== undefined) {
          raw[key] = cells[matchKey] != null ? String(cells[matchKey]).trim() : '';
        }
      }
    }
  } else {
    return { ok: false, reason: 'invalid_row_data', index: rowIndex, value: null };
  }

  // 1. Filter level_of_detail (if present, must be 'EXECUTION')
  if (raw.level_of_detail) {
    const lod = raw.level_of_detail.toUpperCase();
    if (lod && lod !== 'EXECUTION') {
      return { ok: false, reason: 'skipped_not_stock_or_execution', value: raw, index: rowIndex };
    }
  }

  // 2. Filter asset_class (if present, must be 'STK' or 'STOCK')
  if (raw.asset_class) {
    const ac = raw.asset_class.toUpperCase();
    if (ac && ac !== 'STK' && ac !== 'STOCK') {
      return { ok: false, reason: 'skipped_not_stock_or_execution', value: raw, index: rowIndex };
    }
  }

  // 3. Filter multiplier (if present, must be 1)
  if (raw.multiplier) {
    const mult = raw.multiplier.trim();
    if (mult && mult !== '1' && mult !== '1.0' && mult !== '1.00') {
      return { ok: false, reason: 'skipped_not_stock_or_execution', value: raw, index: rowIndex };
    }
  }

  // 4. Filter transaction_type (if present, must be 'ExchTrade')
  if (raw.transaction_type) {
    const tt = raw.transaction_type.trim().toLowerCase();
    if (tt && tt !== 'exchtrade') {
      return { ok: false, reason: 'skipped_not_stock_or_execution', value: raw, index: rowIndex };
    }
  }

  // 5. Validate buy_sell
  const bs = (raw.buy_sell || '').trim().toUpperCase();
  let trade_type;
  if (bs === 'BUY' || bs === 'BOT' || bs === 'B') {
    trade_type = 'buy';
  } else if (bs === 'SELL' || bs === 'SLD' || bs === 'S') {
    trade_type = 'sell';
  } else {
    return { ok: false, reason: 'invalid_buy_sell', value: raw, index: rowIndex };
  }

  // 6. Validate symbol
  const symbol = (raw.symbol || '').trim().toUpperCase();
  if (!symbol) {
    return { ok: false, reason: 'missing_symbol', value: raw, index: rowIndex };
  }

  // 7. Validate currency
  const currency = (raw.currency || '').trim().toUpperCase();
  if (!currency) {
    return { ok: false, reason: 'missing_currency', value: raw, index: rowIndex };
  }

  // 8. Validate trade_date
  const trade_date = parseIbkrDate(raw.trade_date);
  if (!trade_date) {
    return { ok: false, reason: 'invalid_trade_date', value: raw, index: rowIndex };
  }

  // 9. Parse trade_time (optional, can fallback to date string if timestamp attached)
  let trade_time = parseIbkrTime(raw.trade_time);
  if (!trade_time && raw.trade_date) {
    trade_time = parseIbkrTime(raw.trade_date);
  }

  // 10. Validate quantity
  const quantity = normalizeIbkrQuantity(raw.quantity);
  if (!quantity) {
    return { ok: false, reason: 'invalid_quantity', value: raw, index: rowIndex };
  }

  // 11. Validate price
  const cleanPrice = cleanNumberStr(raw.price);
  if (!cleanPrice) {
    return { ok: false, reason: 'invalid_price', value: raw, index: rowIndex };
  }
  let price;
  try {
    price = toNumber(cleanPrice);
    if (!Number.isFinite(price) || price < 0) {
      return { ok: false, reason: 'invalid_price', value: raw, index: rowIndex };
    }
  } catch {
    return { ok: false, reason: 'invalid_price', value: raw, index: rowIndex };
  }

  // 12. Parse fee (commission)
  let fee = 0;
  if (raw.ib_commission) {
    const cleanComm = cleanNumberStr(raw.ib_commission);
    if (cleanComm) {
      try {
        fee = Math.abs(toNumber(cleanComm));
        if (!Number.isFinite(fee)) fee = 0;
      } catch {
        fee = 0;
      }
    }
  }

  // 13. External identifier
  const external_id = buildExternalId({
    symbol,
    trade_date,
    trade_time,
    buy_sell: trade_type,
    quantity,
    price,
    exec_id: raw.exec_id,
  });

  const value = {
    symbol,
    currency,
    trade_date,
    trade_time,
    settle_date: parseIbkrDate(raw.settle_date),
    trade_type,
    quantity,
    price,
    fee,
    external_id,
    exec_id: raw.exec_id ? String(raw.exec_id).trim() : null,
    order_id: raw.order_id ? String(raw.order_id).trim() : null,
    conid: raw.conid ? String(raw.conid).trim() : null,
    isin: raw.isin ? String(raw.isin).trim() : null,
    figi: raw.figi && String(raw.figi).trim() !== '' ? String(raw.figi).trim() : null,
    listing_exchange: raw.listing_exchange ? String(raw.listing_exchange).trim() : null,
    description: raw.description ? String(raw.description).trim() : null,
    inferred_asset_class: inferAssetClass(raw.description, symbol, raw.listing_exchange),
  };

  return { ok: true, value, index: rowIndex };
}

/**
 * Parses full IBKR Flex Query CSV text.
 * Finds header row, iterates data rows, parses trades, and ignores repeated headers.
 * @param {string} text
 * @returns {{ success: boolean, rows?: Array<object>, error?: string }}
 */
export function parseFlexCsv(text) {
  if (typeof text !== 'string' || text.trim() === '') {
    return { success: false, error: 'CSV vacío o inválido', rows: [] };
  }

  const rawRows = parseCSV(text);
  if (!rawRows || rawRows.length === 0) {
    return { success: false, error: 'CSV sin contenido', rows: [] };
  }

  let headerIndex = -1;
  let colMap = null;

  for (let i = 0; i < rawRows.length; i++) {
    const mapping = mapHeader(rawRows[i]);
    if (mapping) {
      headerIndex = i;
      colMap = mapping;
      break;
    }
  }

  if (!colMap) {
    return {
      success: false,
      error: 'No se encontraron los encabezados obligatorios de IBKR Flex Query',
      rows: []
    };
  }

  const parsedRows = [];
  for (let i = headerIndex + 1; i < rawRows.length; i++) {
    const rowCells = rawRows[i];
    if (!rowCells || rowCells.length === 0 || rowCells.every(c => !c || c.trim() === '')) {
      continue;
    }

    // Repeated header line in chunked exports
    if (mapHeader(rowCells) !== null) {
      continue;
    }

    const parsed = parseTradeRow(rowCells, colMap, i);
    parsedRows.push(parsed);
  }

  return {
    success: true,
    rows: parsedRows
  };
}
