import { db } from '../db.js';

console.log('Iniciando reseteo y siembra de datos de desarrollo (Patrimonio, Inversiones, Estrategias)...');

db.exec('PRAGMA foreign_keys = OFF;');
db.exec('BEGIN TRANSACTION;');

try {
  // Limpiar tablas de patrimonio, inversiones y estrategias
  db.exec(`
    DELETE FROM strategy_allocations;
    DELETE FROM investment_strategies;
    DELETE FROM asset_yields;
    DELETE FROM asset_trades;
    DELETE FROM investment_assets;
    DELETE FROM currency_conversions;
    DELETE FROM account_transfers;
    DELETE FROM account_movements;
    DELETE FROM accounts;
    DELETE FROM fx_rates;
  `);

  // 1. Cotizaciones de referencia
  const insertFx = db.prepare(`
    INSERT INTO fx_rates (date, rate_type, ars_per_usd, source)
    VALUES (?, ?, ?, ?)
  `);
  insertFx.run('2026-09-27', 'ccl', 1250.00, 'manual');
  insertFx.run('2026-09-27', 'cripto', 1280.00, 'manual');
  insertFx.run('2026-09-27', 'mep', 1230.00, 'manual');

  // 2. Cuentas
  const insertAcc = db.prepare(`
    INSERT INTO accounts (id, name, type, include_in_portfolio, color, is_active, notes, created_at)
    VALUES (?, ?, ?, ?, ?, 1, ?, '2026-01-01 00:00:00')
  `);
  // Cuenta 1: Banco Galicia (operativa diaria, fuera de cartera de inversión)
  insertAcc.run(1, 'Banco Galicia', 'bank', 0, '#f97316', 'Cuenta sueldo y gastos diarios');
  // Cuenta 2: Balanz Broker (cartera de inversiones)
  insertAcc.run(2, 'Balanz', 'broker', 1, '#6366f1', 'Broker local (CEDEARs, Bonos, Liquidez)');
  // Cuenta 3: Binance (exchange cripto)
  insertAcc.run(3, 'Binance', 'exchange', 1, '#f59e0b', 'Exchange criptomonedas');

  // 3. Saldos iniciales (ledger movements)
  const insertMov = db.prepare(`
    INSERT INTO account_movements (account_id, currency, amount, kind, ref_type, ref_id, date, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  // Galicia: 1.500.000 ARS y 1.000 USD
  insertMov.run(1, 'ARS', 1500000, 'opening', null, null, '2026-01-01', 'Saldo inicial ARS');
  insertMov.run(1, 'USD', 1000, 'opening', null, null, '2026-01-01', 'Saldo inicial USD');

  // Balanz: 5.000 USD y 1.000.000 ARS
  insertMov.run(2, 'USD', 5000, 'opening', null, null, '2026-01-01', 'Fondeo inicial USD');
  insertMov.run(2, 'ARS', 1000000, 'opening', null, null, '2026-01-01', 'Fondeo inicial ARS');

  // Binance: 3.500 USDT
  insertMov.run(3, 'USDT', 3500, 'opening', null, null, '2026-01-01', 'Fondeo inicial USDT');

  // 4. Catálogo de activos
  const insertAsset = db.prepare(`
    INSERT INTO investment_assets (
      id, ticker, name, asset_type, currency, isin, exchange, price_source, price_divisor,
      current_price, last_price_date, is_active, notes, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'manual', ?, ?, '2026-09-27', 1, ?, '2026-01-01 00:00:00')
  `);
  insertAsset.run(1, 'AAPL', 'Apple Inc.', 'stock', 'USD', 'US0378331005', 'NASDAQ', 1, 200.0, 'CEDEAR / Acción Apple');
  insertAsset.run(2, 'AL30D', 'Bono Arg 2030 USD', 'bond', 'USD', 'ARARGE3209Y4', 'BYMA', 100, 60.0, 'Bono soberano en USD (cotiza c/100 VN)');
  insertAsset.run(3, 'BTC', 'Bitcoin', 'crypto', 'USDT', null, 'Binance', 1, 65000.0, 'Criptomoneda Bitcoin');
  insertAsset.run(4, 'SPY', 'SPDR S&P 500 ETF', 'etf', 'USD', 'US78462F1030', 'NYSE', 1, 560.0, 'ETF S&P 500');

  // 5. Operaciones (trades) con respaldo de efectivo
  const insertTrade = db.prepare(`
    INSERT INTO asset_trades (id, asset_id, account_id, trade_type, quantity, price, fee, date, notes, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  // Trade 1: Compra 10 AAPL a $190 en Balanz (USD 1.900, comision 2 USD)
  insertTrade.run(1, 1, 2, 'buy', '10', 190.0, 2.0, '2026-01-10', 'Compra inicial AAPL', '2026-01-10 11:00:00');
  insertMov.run(2, 'USD', -1902.0, 'trade_buy', 'trade', 1, '2026-01-10', 'Compra 10 AAPL');

  // Trade 2: Compra 2.000 AL30D a $55 en Balanz (Total: (2000/100)*55 = 1.100 USD, fee 1 USD)
  insertTrade.run(2, 2, 2, 'buy', '2000', 55.0, 1.0, '2026-01-15', 'Compra AL30D', '2026-01-15 12:00:00');
  insertMov.run(2, 'USD', -1101.0, 'trade_buy', 'trade', 2, '2026-01-15', 'Compra 2000 AL30D');

  // Trade 3: Compra 0.02 BTC a $60.000 en Binance (Total: 1.200 USDT, fee 1.2 USDT)
  insertTrade.run(3, 3, 3, 'buy', '0.02', 60000.0, 1.2, '2026-02-01', 'Compra BTC', '2026-02-01 15:00:00');
  insertMov.run(3, 'USDT', -1201.2, 'trade_buy', 'trade', 3, '2026-02-01', 'Compra 0.02 BTC');

  // 6. Estrategias modelo
  const insertStrat = db.prepare(`
    INSERT INTO investment_strategies (id, name, description, notes, created_at, updated_at)
    VALUES (?, ?, ?, ?, '2026-01-01 00:00:00', '2026-01-01 00:00:00')
  `);
  const insertAlloc = db.prepare(`
    INSERT INTO strategy_allocations (strategy_id, asset_id, asset_type, target_weight_pct, notes)
    VALUES (?, ?, ?, ?, ?)
  `);

  // Estrategia 1: All-Weather 2026
  insertStrat.run(1, 'All-Weather 2026', 'Cartera equilibrada de Ray Dalio adaptada', '40% Renta Variable, 30% Bonos, 15% Cripto, 15% Liquidez');
  insertAlloc.run(1, 1, null, 40.0, 'Core tech AAPL');
  insertAlloc.run(1, null, 'bond', 30.0, 'Bonos soberanos');
  insertAlloc.run(1, null, 'crypto', 15.0, 'Reserva cripto');
  insertAlloc.run(1, null, 'cash', 15.0, 'Colchón de liquidez');

  // Estrategia 2: Tech Growth
  insertStrat.run(2, 'Tech Growth', 'Cartera de alto crecimiento tecnológico', '70% Acciones, 30% Cripto');
  insertAlloc.run(2, null, 'stock', 70.0, 'Acciones tecnológicas');
  insertAlloc.run(2, null, 'crypto', 30.0, 'Criptoactivos');

  db.exec('COMMIT;');
  console.log('✓ Base de desarrollo poblada exitosamente con datos realistas.');
} catch (err) {
  db.exec('ROLLBACK;');
  console.error('Error al poblar la base de datos:', err);
} finally {
  db.exec('PRAGMA foreign_keys = ON;');
}
