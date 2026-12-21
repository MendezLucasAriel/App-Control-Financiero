/**
 * Service for IBKR Flex Query CSV classification, atomic import, and batch reversal.
 *
 * Enforces:
 * - Deterministic asset matching (ibkr_conid -> ISIN+currency -> normalized ticker+currency)
 * - Safe 4-state row classification (new, duplicate, unmapped, invalid)
 * - Synchronous transactional execution with auto-rollback on overselling
 * - Clean ledger movement tracking and negative balance reporting
 */

import { db, withTransaction } from '../db.js';
import { roundMoney, toNumber, normalizeQty } from '../utils/decimal.js';
import { CURRENCIES } from '../utils/validation.js';
import { insertMovement, deleteMovementsFor, negativeBalanceWarnings } from '../utils/ledger.js';
import { parseCSV } from '../utils/csvParser.js';
import { replayPositions, tradeCashAmount, InsufficientQuantityError } from './positions.js';
import { getCarteraPositionTrades } from './carteraQueries.js';
import { normalizeTicker, normalizeIbkrExchange } from './carteraCatalog.js';
import { resolveYahooSymbol } from './marketData/yahooFinance.js';
import { parseFlexCsv } from './ibkrFlex.js';
import { getActiveAccount } from './accountQueries.js';

export function getDb() {
  return db;
}

/**
 * Resolves destination account ID from an account mapping configuration.
 *
 * @param {string} ibkrAccount
 * @param {Record<string, number>|number|string} accountMap
 * @returns {number|null}
 */
function resolveDestinationAccountId(ibkrAccount, accountMap) {
  if (!accountMap) return null;
  if (typeof accountMap === 'number') return Number.isInteger(accountMap) ? accountMap : null;
  if (typeof accountMap === 'string') {
    const parsed = parseInt(accountMap, 10);
    return Number.isInteger(parsed) ? parsed : null;
  }
  if (typeof accountMap !== 'object') return null;

  const key = (ibkrAccount || 'DEFAULT').trim();
  if (accountMap[key] != null) return Number(accountMap[key]);
  if (accountMap[key.toUpperCase()] != null) return Number(accountMap[key.toUpperCase()]);
  if (accountMap[key.toLowerCase()] != null) return Number(accountMap[key.toLowerCase()]);
  if (accountMap['default'] != null) return Number(accountMap['default']);
  if (accountMap['DEFAULT'] != null) return Number(accountMap['DEFAULT']);
  if (accountMap['account_id'] != null) return Number(accountMap['account_id']);

  return null;
}

/**
 * Searches for a matching portfolio listing for an IBKR trade row using a 3-tier hierarchy:
 * 1. Matching `ibkr_conid` in `cartera_listings`
 * 2. Matching `isin` in `cartera_assets` + listing `currency`
 * 3. Matching normalized ticker (replacing spaces with dots) + listing `currency`
 *
 * @param {object} row - Parsed IBKR trade row
 * @returns {{ listing_id: number, asset_id: number, ticker: string, currency: string } | null}
 */
export function findListingForIbkrRow(row) {
  if (!row || typeof row !== 'object') return null;

  // 1. By IBKR conid
  if (row.conid) {
    const conidStr = String(row.conid).trim();
    if (conidStr) {
      const listing = db.prepare(`
        SELECT l.id AS listing_id, l.asset_id, l.ticker, l.currency
        FROM cartera_listings l
        WHERE l.ibkr_conid = ?
        ORDER BY l.is_primary DESC, l.id ASC
        LIMIT 1
      `).get(conidStr);
      if (listing) return listing;
    }
  }

  const currency = row.currency ? String(row.currency).trim().toUpperCase() : null;

  // 2. By ISIN and currency
  if (row.isin && currency) {
    const isinStr = String(row.isin).trim();
    if (isinStr) {
      const listing = db.prepare(`
        SELECT l.id AS listing_id, l.asset_id, l.ticker, l.currency
        FROM cartera_listings l
        JOIN cartera_assets a ON a.id = l.asset_id
        WHERE a.isin = ? AND l.currency = ?
        ORDER BY l.is_primary DESC, l.id ASC
        LIMIT 1
      `).get(isinStr, currency);
      if (listing) return listing;
    }
  }

  // 3. By normalized US ticker (e.g. 'BRK B' -> 'BRK.B') and currency
  if (row.symbol && currency) {
    const rawSymbol = String(row.symbol).trim().replace(/\s+/g, '.');
    const normTicker = normalizeTicker(rawSymbol);
    if (normTicker) {
      const listing = db.prepare(`
        SELECT l.id AS listing_id, l.asset_id, l.ticker, l.currency
        FROM cartera_listings l
        WHERE l.ticker = ? AND l.currency = ?
        ORDER BY l.is_primary DESC, l.id ASC
        LIMIT 1
      `).get(normTicker, currency);
      if (listing) return listing;
    }
  }

  return null;
}

/**
 * Automatically registers an asset and listing from an IBKR row if they do not exist.
 *
 * @param {object} row - Row data with symbol, description, isin, figi, listing_exchange, currency, etc.
 * @param {number|null} targetAccountId - Destination account ID to assign as default_account_id
 * @param {object} [database=db] - DatabaseSync instance
 * @returns {{ asset_id: number, listing_id: number, ticker: string, is_new_asset: boolean }}
 */
export function autoRegisterAssetFromIbkr(row, targetAccountId, database = db, assetOverrides = null) {
  if (!row || typeof row !== 'object') {
    throw new Error('Fila de IBKR inválida para auto-registro');
  }

  const isin = row.isin && String(row.isin).trim() ? String(row.isin).trim() : null;
  const figi = row.figi && String(row.figi).trim() ? String(row.figi).trim() : null;
  const rawSymbol = String(row.symbol || '').trim();
  const symbol = rawSymbol.replace(/\s+/g, '.');
  const description = row.description && String(row.description).trim() ? String(row.description).trim() : null;
  const name = description || symbol || 'Activo IBKR';

  let overrideClass = null;
  if (assetOverrides && typeof assetOverrides === 'object') {
    const rawOv = assetOverrides[symbol] ?? assetOverrides[rawSymbol] ?? (isin ? assetOverrides[isin] : null);
    if (typeof rawOv === 'string') overrideClass = rawOv.trim().toLowerCase();
    else if (rawOv && typeof rawOv === 'object' && typeof rawOv.asset_class === 'string') {
      overrideClass = rawOv.asset_class.trim().toLowerCase();
    }
  }

  const inferredClass = (overrideClass || row.inferred_asset_class || 'stock').toLowerCase();
  const assetClass = ['stock', 'etf', 'crypto', 'cedear', 'bond', 'fund', 'other'].includes(inferredClass)
    ? inferredClass
    : 'stock';
  const exchange = normalizeIbkrExchange(row.listing_exchange) || 'US';
  const currency = (row.currency && String(row.currency).trim().toUpperCase()) || 'USD';
  const providerSymbol = resolveYahooSymbol({
    ticker: symbol,
    exchange,
    currency,
    asset_class: assetClass,
    isin
  }) || symbol;
  const conid = row.conid && String(row.conid).trim() ? String(row.conid).trim() : null;
  const accountId = targetAccountId ? Number(targetAccountId) : null;

  let assetId = null;
  let isNewAsset = false;

  // 1. Check existing listing first by ticker and exchange to reuse asset_id if repeated in same batch
  const stmtFindListing = database.prepare(`
    SELECT id, asset_id, ibkr_conid, default_account_id, provider_symbol
    FROM cartera_listings
    WHERE ticker = ? AND exchange = ?
    LIMIT 1
  `);
  let existingListing = stmtFindListing.get(symbol, exchange);
  if (existingListing) {
    assetId = Number(existingListing.asset_id);
  }

  // 2. Search existing asset by ISIN or share_class_figi
  if (!assetId && isin) {
    const existing = database.prepare('SELECT id FROM cartera_assets WHERE isin = ? LIMIT 1').get(isin);
    if (existing) {
      assetId = Number(existing.id);
    }
  }
  if (!assetId && figi) {
    const existing = database.prepare('SELECT id FROM cartera_assets WHERE share_class_figi = ? LIMIT 1').get(figi);
    if (existing) {
      assetId = Number(existing.id);
    }
  }

  // 3. Insert asset if not found
  if (!assetId) {
    const stmtInsertAsset = database.prepare(`
      INSERT INTO cartera_assets (
        name, asset_class, isin, share_class_figi, notes
      ) VALUES (?, ?, ?, ?, 'Importado automáticamente desde IBKR')
    `);
    const info = stmtInsertAsset.run(name, assetClass, isin, figi);
    assetId = Number(info.lastInsertRowid);
    isNewAsset = true;
  }

  // 4. Create or update listing
  let listingId = null;
  if (!existingListing) {
    const stmtInsertListing = database.prepare(`
      INSERT INTO cartera_listings (
        asset_id, ticker, exchange, currency, figi, provider_symbol, ibkr_conid, default_account_id, is_primary
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
    `);
    const infoListing = stmtInsertListing.run(
      assetId,
      symbol,
      exchange,
      currency,
      figi,
      providerSymbol,
      conid,
      accountId
    );
    listingId = Number(infoListing.lastInsertRowid);
  } else {
    listingId = Number(existingListing.id);
    const updates = [];
    const params = [];
    if (!existingListing.ibkr_conid && conid) {
      updates.push('ibkr_conid = ?');
      params.push(conid);
    }
    if (!existingListing.default_account_id && accountId) {
      updates.push('default_account_id = ?');
      params.push(accountId);
    }
    if (!existingListing.provider_symbol && providerSymbol) {
      updates.push('provider_symbol = ?');
      params.push(providerSymbol);
    }
    if (updates.length > 0) {
      params.push(listingId);
      database.prepare(`UPDATE cartera_listings SET ${updates.join(', ')} WHERE id = ?`).run(...params);
    }
  }

  return {
    asset_id: assetId,
    listing_id: listingId,
    ticker: symbol,
    is_new_asset: isNewAsset
  };
}

/**
 * Classifies all trade rows from an IBKR Flex Query CSV export into 4 categories:
 * - `new`: Asset exists in catalog and trade has not been imported.
 * - `duplicate`: Trade already exists in database or is repeated within the same file.
 * - `unmapped`: Valid trade, but asset is not registered in the portfolio catalog.
 * - `invalid`: Parse error, non-supported currency, or mismatched commission currency.
 *
 * @param {string} text - Raw CSV content
 * @param {Record<string, any>} [accountMap={}] - Optional IBKR-to-local account mappings
 * @returns {{ success: boolean, rows?: Array<object>, summary?: object, ibkr_accounts?: string[], unmapped_assets?: Array<object>, error?: string }}
 */
export function classifyIbkrFile(text, accountMap = {}, options = {}) {
  if (typeof text !== 'string' || text.trim() === '') {
    return { success: false, error: 'El archivo CSV está vacío o es inválido' };
  }

  let autoRegister = false;
  if (typeof options === 'boolean') {
    autoRegister = options;
  } else if (options && typeof options === 'object' && options.autoRegister !== undefined) {
    autoRegister = Boolean(options.autoRegister);
  } else if (accountMap && typeof accountMap === 'object') {
    if (accountMap.autoRegister !== undefined) {
      autoRegister = Boolean(accountMap.autoRegister);
    } else if (accountMap.auto_register !== undefined) {
      autoRegister = Boolean(accountMap.auto_register);
    }
  }

  const flexResult = parseFlexCsv(text);
  if (!flexResult || !flexResult.success) {
    return {
      success: false,
      error: flexResult?.error || 'No se pudieron procesar las operaciones del CSV de IBKR'
    };
  }

  // Extract raw rows to capture unmapped columns like ClientAccountID or IBCommissionCurrency if needed
  let rawRows = null;
  let accountColIdx = -1;
  let commCurrColIdx = -1;
  try {
    rawRows = parseCSV(text);
    if (Array.isArray(rawRows)) {
      for (const r of rawRows) {
        if (Array.isArray(r)) {
          const norm = r.map(c => (c || '').trim().toLowerCase().replace(/[^a-z0-9]/g, ''));
          const accIdx = norm.findIndex(c => c === 'clientaccountid' || c === 'accountid' || c === 'account');
          const commIdx = norm.findIndex(c => c === 'ibcommissioncurrency' || c === 'commissioncurrency');
          const symIdx = norm.findIndex(c => c === 'symbol' || c === 'ticker');
          if (symIdx !== -1) {
            accountColIdx = accIdx;
            commCurrColIdx = commIdx;
            break;
          }
        }
      }
    }
  } catch {
    // If raw parse fails, continue with parsed values
  }

  const seenExternalIds = new Set();
  const stmtCheckDup = db.prepare("SELECT id FROM cartera_trades WHERE source = 'ibkr' AND external_id = ?");

  const classifiedRows = [];
  const accountsSet = new Set();
  const unmappedMap = new Map();
  const assetsToCreateMap = new Map();

  let countNew = 0;
  let countDup = 0;
  let countUnmapped = 0;
  let countInvalid = 0;

  for (const row of flexResult.rows) {
    const rawCells = (row.index != null && rawRows && rawRows[row.index]) ? rawRows[row.index] : null;

    // Detect IBKR account ID
    let rowAccount = null;
    if (row.value && (row.value.account || row.value.client_account_id || row.value.ibkr_account)) {
      rowAccount = String(row.value.account || row.value.client_account_id || row.value.ibkr_account).trim();
    } else if (rawCells && accountColIdx !== -1 && rawCells[accountColIdx]) {
      rowAccount = String(rawCells[accountColIdx]).trim();
    }
    if (rowAccount) {
      accountsSet.add(rowAccount);
    }

    // Detect commission currency
    let rowCommCurr = null;
    if (row.value && (row.value.commission_currency || row.value.ib_commission_currency)) {
      rowCommCurr = String(row.value.commission_currency || row.value.ib_commission_currency).trim().toUpperCase();
    } else if (rawCells && commCurrColIdx !== -1 && rawCells[commCurrColIdx]) {
      rowCommCurr = String(rawCells[commCurrColIdx]).trim().toUpperCase();
    }

    let status = 'invalid';
    let reason = null;
    let listing = null;
    let autoCreateAsset = false;
    const v = row.value || {};
    const externalId = v.external_id ? String(v.external_id).trim() : null;

    if (!row.ok) {
      status = 'invalid';
      reason = row.reason || 'invalid_row';
      countInvalid++;
    } else {
      const currency = v.currency ? String(v.currency).trim().toUpperCase() : '';
      const commCurr = (rowCommCurr || currency).trim().toUpperCase();
      const fee = v.fee != null ? Number(v.fee) : 0;

      if (!CURRENCIES.includes(currency)) {
        status = 'invalid';
        reason = 'currency_not_supported';
        countInvalid++;
      } else if (fee > 0 && commCurr && commCurr !== currency) {
        status = 'invalid';
        reason = 'currency_not_supported';
        countInvalid++;
      } else if (externalId && (seenExternalIds.has(externalId) || stmtCheckDup.get(externalId))) {
        status = 'duplicate';
        reason = 'duplicate_trade';
        countDup++;
        seenExternalIds.add(externalId);
      } else {
        if (externalId) {
          seenExternalIds.add(externalId);
        }

        listing = findListingForIbkrRow(v);
        if (!listing) {
          if (autoRegister) {
            status = 'new';
            reason = null;
            autoCreateAsset = true;
            countNew++;

            const createKey = v.isin || v.figi || v.symbol;
            if (createKey && !assetsToCreateMap.has(createKey)) {
              assetsToCreateMap.set(createKey, {
                symbol: v.symbol || '',
                ticker: v.symbol || '',
                name: v.description || v.symbol || '',
                description: v.description || null,
                conid: v.conid || null,
                isin: v.isin || null,
                figi: v.figi || null,
                listing_exchange: normalizeIbkrExchange(v.listing_exchange) || 'US',
                currency: v.currency || '',
                inferred_asset_class: v.inferred_asset_class || 'stock'
              });
            }
          } else {
            status = 'unmapped';
            reason = 'asset_not_found';
            countUnmapped++;

            const uKey = `${v.symbol || ''}_${v.conid || ''}_${v.isin || ''}_${v.currency || ''}`;
            if (!unmappedMap.has(uKey)) {
              unmappedMap.set(uKey, {
                symbol: v.symbol || '',
                conid: v.conid || null,
                isin: v.isin || null,
                currency: v.currency || '',
                description: v.description || null
              });
            }
          }
        } else {
          status = 'new';
          reason = null;
          countNew++;
        }
      }
    }

    classifiedRows.push({
      index: row.index,
      status,
      reason,
      auto_create_asset: autoCreateAsset,
      account: rowAccount || 'DEFAULT',
      symbol: v.symbol || '',
      currency: v.currency || '',
      trade_date: v.trade_date || '',
      trade_time: v.trade_time || null,
      settle_date: v.settle_date || null,
      trade_type: v.trade_type || '',
      quantity: v.quantity || '',
      price: v.price != null ? v.price : 0,
      fee: v.fee != null ? v.fee : 0,
      external_id: externalId,
      conid: v.conid || null,
      isin: v.isin || null,
      figi: v.figi || null,
      listing_exchange: v.listing_exchange || null,
      description: v.description || null,
      inferred_asset_class: v.inferred_asset_class || 'stock',
      listing_id: listing ? listing.listing_id : null,
      asset_id: listing ? listing.asset_id : null,
      ticker: listing ? listing.ticker : (v.symbol || null)
    });
  }

  const ibkr_accounts = accountsSet.size > 0 ? Array.from(accountsSet) : ['DEFAULT'];
  const unmapped_assets = Array.from(unmappedMap.values());
  const assets_to_create = Array.from(assetsToCreateMap.values());
  const summary = {
    total: classifiedRows.length,
    new: countNew,
    duplicate: countDup,
    unmapped: countUnmapped,
    invalid: countInvalid
  };

  return {
    success: true,
    rows: classifiedRows,
    summary,
    ibkr_accounts,
    unmapped_assets,
    assets_to_create
  };
}

/**
 * Confirms and executes atomic import of new trades from an IBKR export.
 *
 * @param {string} text - Raw CSV text
 * @param {string} [fileName=null] - Name of uploaded file
 * @param {Record<string, any>} [accountMap={}] - Mapping from IBKR account IDs to local account IDs
 * @returns {{ batch_id: number, imported: number, warnings: string[] }}
 */
export function confirmIbkrImport(text, fileName = null, accountMap = {}, options = {}) {
  const autoRegisterOpt = (typeof options === 'boolean')
    ? options
    : (options?.autoRegister ?? accountMap?.autoRegister ?? accountMap?.auto_register ?? true);
  const assetOverrides = (options && typeof options === 'object' && options.assetOverrides && typeof options.assetOverrides === 'object')
    ? options.assetOverrides
    : null;

  const classified = classifyIbkrFile(text, accountMap, { autoRegister: autoRegisterOpt });
  if (!classified.success) {
    const err = new Error(classified.error || 'Error al procesar el archivo CSV de IBKR');
    err.code = 'INVALID_FILE';
    throw err;
  }

  const newRows = classified.rows.filter(r => r.status === 'new');
  if (newRows.length === 0) {
    const err = new Error('No hay operaciones nuevas para importar');
    err.code = 'NO_NEW_TRADES';
    throw err;
  }

  // Pre-validate account mappings
  const resolvedTargetAccounts = new Map();
  for (const row of newRows) {
    const ibkrAcc = row.account || 'DEFAULT';
    const targetAccId = resolveDestinationAccountId(ibkrAcc, accountMap);

    if (targetAccId == null) {
      const err = new Error(`Falta mapear la cuenta destino para la cuenta de IBKR "${ibkrAcc}"`);
      err.code = 'MISSING_ACCOUNT_MAPPING';
      throw err;
    }

    if (!resolvedTargetAccounts.has(targetAccId)) {
      const account = getActiveAccount(targetAccId);
      if (!account || (account.type !== 'broker' && account.type !== 'exchange')) {
        const err = new Error(`La cuenta destino (ID ${targetAccId}) no existe, no está activa o no es de tipo broker/exchange`);
        err.code = 'INVALID_ACCOUNT';
        throw err;
      }
      resolvedTargetAccounts.set(targetAccId, account);
    }
  }

  return withTransaction(() => {
    // 1. Insert import batch header
    const stmtInsertBatch = db.prepare(`
      INSERT INTO cartera_import_batches (
        source, file_name, rows_total, rows_new, rows_duplicate, rows_skipped
      ) VALUES ('ibkr', ?, ?, ?, ?, ?)
    `);
    const batchInfo = stmtInsertBatch.run(
      fileName || null,
      classified.summary.total,
      classified.summary.new,
      classified.summary.duplicate,
      classified.summary.unmapped + classified.summary.invalid
    );
    const batchId = Number(batchInfo.lastInsertRowid);

    // 2. Insert new trades, account movements, and update missing listing conids
    const stmtInsertTrade = db.prepare(`
      INSERT INTO cartera_trades (
        listing_id, account_id, trade_type, quantity, price, fee, date, time, notes, source, external_id, batch_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'ibkr', ?, ?)
    `);
    const stmtFindConid = db.prepare('SELECT id FROM cartera_listings WHERE ibkr_conid = ?');
    const stmtUpdateConid = db.prepare('UPDATE cartera_listings SET ibkr_conid = ? WHERE id = ? AND ibkr_conid IS NULL');

    const affectedPairs = new Map();
    const affectedAccountCurrencies = new Map();
    const createdAssetIds = new Set();

    for (const row of newRows) {
      const targetAccId = resolveDestinationAccountId(row.account || 'DEFAULT', accountMap);
      const quantityStr = normalizeQty(row.quantity);
      const priceNum = toNumber(row.price);
      const feeNum = roundMoney(row.fee || 0, row.currency);
      const notes = 'Importado IBKR';

      let listingId = row.listing_id;
      let assetId = row.asset_id;

      if (row.auto_create_asset || !listingId) {
        const reg = autoRegisterAssetFromIbkr(row, targetAccId, db, assetOverrides);
        listingId = reg.listing_id;
        assetId = reg.asset_id;
        if (reg.is_new_asset) createdAssetIds.add(assetId);
        row.listing_id = listingId;
        row.asset_id = assetId;
      }

      const tradeInfo = stmtInsertTrade.run(
        listingId,
        targetAccId,
        row.trade_type,
        quantityStr,
        priceNum,
        feeNum,
        row.trade_date,
        row.trade_time || null,
        notes,
        row.external_id || null,
        batchId
      );
      const tradeId = Number(tradeInfo.lastInsertRowid);

      // Create ledger movement
      const cashAmount = tradeCashAmount({
        trade_type: row.trade_type,
        quantity: quantityStr,
        price: priceNum,
        fee: feeNum
      });
      const movementAmount = roundMoney(cashAmount.toNumber(), row.currency);
      const movementKind = row.trade_type === 'buy' ? 'trade_buy' : 'trade_sell';

      insertMovement({
        account_id: targetAccId,
        currency: row.currency,
        amount: movementAmount,
        kind: movementKind,
        ref_type: 'trade',
        ref_id: tradeId,
        date: row.trade_date,
        notes: 'Importado IBKR'
      });

      // Update listing conid if not already present
      if (row.conid) {
        const conidStr = String(row.conid).trim();
        const exists = stmtFindConid.get(conidStr);
        if (!exists) {
          stmtUpdateConid.run(conidStr, listingId);
        }
      }

      // Track affected position pair
      const pairKey = `${listingId}:${targetAccId}`;
      if (!affectedPairs.has(pairKey)) {
        affectedPairs.set(pairKey, { listingId, accountId: targetAccId });
      }

      // Track affected account & currency for balance warnings
      if (!affectedAccountCurrencies.has(targetAccId)) {
        affectedAccountCurrencies.set(targetAccId, new Set());
      }
      affectedAccountCurrencies.get(targetAccId).add(row.currency);
    }

    // 3. Replay positions to detect overselling
    for (const { listingId, accountId } of affectedPairs.values()) {
      const positionTrades = getCarteraPositionTrades(listingId, accountId);
      // If position goes negative, replayPositions throws InsufficientQuantityError
      replayPositions(positionTrades);
    }

    // 4. Calculate negative balance warnings
    const allWarnings = [];
    for (const [accId, currsSet] of affectedAccountCurrencies.entries()) {
      const acc = resolvedTargetAccounts.get(accId) || getActiveAccount(accId);
      if (acc) {
        const warns = negativeBalanceWarnings(acc, Array.from(currsSet));
        if (warns && warns.length > 0) {
          allWarnings.push(...warns);
        }
      }
    }

    return {
      batch_id: batchId,
      imported: newRows.length,
      assets_created: createdAssetIds.size,
      created_asset_ids: Array.from(createdAssetIds),
      warnings: allWarnings
    };
  });
}

/**
 * Returns the 20 most recent import batches with remaining trades count.
 *
 * @returns {Array<object>}
 */
export function listImportBatches() {
  return db.prepare(`
    SELECT
      b.id,
      b.source,
      b.file_name,
      b.rows_total,
      b.rows_new,
      b.rows_duplicate,
      b.rows_skipped,
      b.created_at,
      (SELECT COUNT(*) FROM cartera_trades t WHERE t.batch_id = b.id) AS trades_left
    FROM cartera_import_batches b
    ORDER BY b.id DESC
    LIMIT 20
  `).all();
}

/**
 * Reverts an import batch by deleting its trades and movements, and revalidates positions.
 *
 * @param {number|string} batchId - Batch identifier to revert
 * @returns {{ success: boolean, reverted_trades: number }}
 */
export function undoImportBatch(batchId) {
  const idNum = Number(batchId);
  if (!idNum || !Number.isInteger(idNum) || idNum <= 0) {
    const err = new Error('ID de lote inválido');
    err.code = 'INVALID_ID';
    throw err;
  }

  const batch = db.prepare('SELECT * FROM cartera_import_batches WHERE id = ?').get(idNum);
  if (!batch) {
    const err = new Error(`Lote de importación #${idNum} no encontrado`);
    err.code = 'NOT_FOUND';
    throw err;
  }

  const trades = db.prepare('SELECT id, listing_id, account_id FROM cartera_trades WHERE batch_id = ?').all(idNum);

  if (trades.length === 0) {
    db.prepare('DELETE FROM cartera_import_batches WHERE id = ?').run(idNum);
    return { success: true, reverted_trades: 0 };
  }

  return withTransaction(() => {
    const stmtDeleteTrade = db.prepare('DELETE FROM cartera_trades WHERE id = ?');
    for (const trade of trades) {
      deleteMovementsFor('trade', trade.id);
      stmtDeleteTrade.run(trade.id);
    }

    const affectedPairs = new Map();
    for (const trade of trades) {
      const key = `${trade.listing_id}:${trade.account_id}`;
      if (!affectedPairs.has(key)) {
        affectedPairs.set(key, { listingId: trade.listing_id, accountId: trade.account_id });
      }
    }

    for (const { listingId, accountId } of affectedPairs.values()) {
      const remainingTrades = getCarteraPositionTrades(listingId, accountId);
      // Re-running replay ensures that deleting these buys did not leave subsequent sales uncovered
      replayPositions(remainingTrades);
    }

    db.prepare('DELETE FROM cartera_import_batches WHERE id = ?').run(idNum);

    return { success: true, reverted_trades: trades.length };
  });
}
