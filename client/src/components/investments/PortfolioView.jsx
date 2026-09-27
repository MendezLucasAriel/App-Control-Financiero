import React, { useState, useEffect } from 'react';
import { Info, Plus, DollarSign, TrendingUp, Loader2 } from 'lucide-react';
import {
  fetchInvestmentsSummary,
  fetchPositions,
  fetchAccounts,
  fetchAssets
} from '../../services/api';
import { ASSET_TYPES } from './labels';
import {
  WarningBox,
  primaryButtonClass,
  secondaryButtonClass,
  amountColor
} from './ui';
import { formatMoney, formatPct } from '../../utils/format';
import PositionRow from './PositionRow';
import AssetModal from './modals/AssetModal';
import TradeModal from './modals/TradeModal';
import PriceUpdateModal from './modals/PriceUpdateModal';
import YieldModal from './modals/YieldModal';

export default function PortfolioView({
  base = 'USD',
  rateType = 'ccl',
  reloadToken = 0,
  onChanged,
  onRefreshNeeded
}) {
  const [loading, setLoading] = useState(true);
  const [summary, setSummary] = useState(null);
  const [positions, setPositions] = useState([]);
  const [accounts, setAccounts] = useState([]);
  const [assets, setAssets] = useState([]);

  // Filters
  const [filterType, setFilterType] = useState('all');
  const [filterAccountId, setFilterAccountId] = useState('');
  const [includeClosed, setIncludeClosed] = useState(false);

  // Modals state
  const [assetModalState, setAssetModalState] = useState(null); // null | { asset }
  const [tradeModalState, setTradeModalState] = useState(null); // null | { defaults }
  const [priceModalState, setPriceModalState] = useState(null); // null | { asset }
  const [yieldModalState, setYieldModalState] = useState(null); // null | { defaults }

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) setLoading(true);
    });

    const posFilters = {};
    if (filterType !== 'all') posFilters.asset_type = filterType;
    if (filterAccountId) posFilters.account_id = filterAccountId;
    if (includeClosed) posFilters.include_closed = '1';

    Promise.all([
      fetchInvestmentsSummary({ base, rate_type: rateType }),
      fetchPositions(posFilters),
      fetchAccounts(true),
      fetchAssets({ include_inactive: '1' })
    ])
      .then(([sumRes, posRes, accRes, astRes]) => {
        if (cancelled) return;
        setLoading(false);
        if (sumRes?.success) setSummary(sumRes.data);
        if (posRes?.success) setPositions(posRes.data || []);
        if (accRes?.success) setAccounts(accRes.data || []);
        if (astRes?.success) setAssets(astRes.data || []);
      })
      .catch(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [base, rateType, reloadToken, filterType, filterAccountId, includeClosed]);

  const handleSaved = () => {
    onChanged();
  };

  const handleAssetsChanged = () => {
    fetchAssets({ include_inactive: '1' }).then((res) => {
      if (res?.success) setAssets(res.data || []);
    });
    onChanged();
  };

  const consolidated = summary?.consolidated;
  const costBasis = consolidated?.cost_basis;
  const unrealizedPnl = consolidated?.unrealized_pnl;
  const unrealizedPct =
    costBasis > 0 && unrealizedPnl !== null && unrealizedPnl !== undefined
      ? (unrealizedPnl / costBasis) * 100
      : null;

  return (
    <div className="space-y-6">
      {/* 1. Alertas globales */}
      {summary?.warnings && summary.warnings.length > 0 && (
        <WarningBox items={summary.warnings} />
      )}

      {/* 2. Tarjetas métricas consolidadas */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        {/* Valor de mercado */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
          <span className="text-xs text-slate-400 block mb-1">Valor de mercado</span>
          <span className="text-lg font-bold text-white">
            {consolidated ? formatMoney(consolidated.value, base) : '—'}
          </span>
        </div>

        {/* Costo base */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
          <span className="text-xs text-slate-400 block mb-1">Costo base</span>
          <span className="text-lg font-bold text-slate-200">
            {consolidated ? formatMoney(consolidated.cost_basis, base) : '—'}
          </span>
        </div>

        {/* PnL latente */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
          <span className="text-xs text-slate-400 block mb-1">PnL latente</span>
          <div className="text-lg font-bold">
            {consolidated ? (
              <span className={amountColor(consolidated.unrealized_pnl)}>
                {formatMoney(consolidated.unrealized_pnl, base)}
                {unrealizedPct !== null && (
                  <span className="text-xs ml-1 font-normal">
                    ({formatPct(unrealizedPct)})
                  </span>
                )}
              </span>
            ) : (
              '—'
            )}
          </div>
        </div>

        {/* PnL realizado */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
          <span className="text-xs text-slate-400 block mb-1">PnL realizado</span>
          <div className="text-lg font-bold">
            {consolidated ? (
              <span className={amountColor(consolidated.realized_pnl)}>
                {formatMoney(consolidated.realized_pnl, base)}
              </span>
            ) : (
              '—'
            )}
          </div>
        </div>

        {/* Rentas cobradas */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
          <span className="text-xs text-slate-400 block mb-1">Rentas cobradas</span>
          <span className="text-lg font-bold text-slate-200">
            {consolidated ? formatMoney(consolidated.yields_net, base) : '—'}
          </span>
        </div>

        {/* Resultado total */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
          <div
            className="flex items-center gap-1 text-xs text-slate-400 mb-1 cursor-help"
            title="(Liquidez + activos de cuentas de cartera) − aportes netos"
          >
            <span>Resultado total</span>
            <Info className="w-3.5 h-3.5 text-slate-500" />
          </div>
          <div className="text-lg font-bold">
            {consolidated ? (
              <span className={amountColor(consolidated.total_result)}>
                {formatMoney(consolidated.total_result, base)}
                {consolidated.total_result_pct !== null &&
                  consolidated.total_result_pct !== undefined && (
                    <span className="text-xs ml-1 font-normal">
                      ({formatPct(consolidated.total_result_pct)})
                    </span>
                  )}
              </span>
            ) : (
              '—'
            )}
          </div>
        </div>
      </div>

      {/* 3. Barra de filtros y acciones */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        {/* Filtros */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Chips tipo de activo */}
          <div className="flex flex-wrap gap-1 bg-slate-900/60 p-1 rounded-xl border border-slate-800">
            <button
              type="button"
              onClick={() => setFilterType('all')}
              className={`px-2.5 py-1 rounded-lg text-xs font-medium transition ${
                filterType === 'all'
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
              }`}
            >
              Todos
            </button>
            {ASSET_TYPES.map((t) => (
              <button
                key={t.value}
                type="button"
                onClick={() => setFilterType(t.value)}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium transition ${
                  filterType === t.value
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {/* Select de cuenta */}
          <select
            value={filterAccountId}
            onChange={(e) => setFilterAccountId(e.target.value)}
            className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:ring-1 focus:ring-emerald-500"
          >
            <option value="">Todas las cuentas</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>

          {/* Checkbox Mostrar cerradas */}
          <label className="inline-flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer ml-1">
            <input
              type="checkbox"
              checked={includeClosed}
              onChange={(e) => setIncludeClosed(e.target.checked)}
              className="rounded bg-slate-800 border-slate-700 text-emerald-500 focus:ring-emerald-500/50"
            />
            <span>Mostrar cerradas</span>
          </label>
        </div>

        {/* Acciones principales */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setYieldModalState({ defaults: {} })}
            className={secondaryButtonClass}
          >
            <DollarSign className="w-4 h-4 text-emerald-400" />
            <span>Registrar renta</span>
          </button>

          <button
            type="button"
            onClick={() => setAssetModalState({ asset: null })}
            className={secondaryButtonClass}
          >
            <Plus className="w-4 h-4 text-slate-300" />
            <span>Nuevo activo</span>
          </button>

          <button
            type="button"
            onClick={() => setTradeModalState({ defaults: { trade_type: 'buy' } })}
            className={primaryButtonClass}
          >
            <TrendingUp className="w-4 h-4" />
            <span>Operar</span>
          </button>
        </div>
      </div>

      {/* 4. Tabla de posiciones */}
      {loading ? (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-12 flex flex-col items-center justify-center gap-3 text-slate-400">
          <Loader2 className="w-6 h-6 animate-spin text-emerald-400" />
          <span className="text-sm">Cargando portafolio...</span>
        </div>
      ) : positions.length === 0 ? (
        /* 5. Estado vacío */
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-12 text-center space-y-4">
          <p className="text-slate-400 text-sm max-w-md mx-auto">
            Todavía no registraste operaciones. Tocá “Operar” para cargar tu primera compra.
          </p>
          <button
            type="button"
            onClick={() => setTradeModalState({ defaults: { trade_type: 'buy' } })}
            className={primaryButtonClass}
          >
            <TrendingUp className="w-4 h-4" />
            <span>Operar</span>
          </button>
        </div>
      ) : (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-slate-950/60 text-slate-400 uppercase text-[11px] tracking-wider border-b border-slate-800">
                <tr>
                  <th className="px-4 py-3.5">Activo</th>
                  <th className="px-4 py-3.5">Cuenta</th>
                  <th className="px-4 py-3.5 text-right">Cantidad</th>
                  <th className="px-4 py-3.5 text-right">PPP</th>
                  <th className="px-4 py-3.5 text-right">Precio</th>
                  <th className="px-4 py-3.5 text-right">Costo</th>
                  <th className="px-4 py-3.5 text-right">Valor</th>
                  <th className="px-4 py-3.5 text-right">PnL latente</th>
                  <th className="px-4 py-3.5 text-right">Realizado</th>
                  <th className="px-4 py-3.5 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {positions.map((p) => (
                  <PositionRow
                    key={`${p.asset_id}:${p.account_id}`}
                    position={p}
                    onBuy={(pos) =>
                      setTradeModalState({
                        defaults: {
                          asset_id: pos.asset_id,
                          account_id: pos.account_id,
                          trade_type: 'buy'
                        }
                      })
                    }
                    onSell={(pos) =>
                      setTradeModalState({
                        defaults: {
                          asset_id: pos.asset_id,
                          account_id: pos.account_id,
                          trade_type: 'sell'
                        }
                      })
                    }
                    onPrice={(pos) => {
                      const fullAsset = assets.find((a) => a.id === pos.asset_id) || pos;
                      setPriceModalState({ asset: fullAsset });
                    }}
                    onYield={(pos) =>
                      setYieldModalState({
                        defaults: {
                          asset_id: pos.asset_id,
                          account_id: pos.account_id
                        }
                      })
                    }
                    onEditAsset={(pos) => {
                      const fullAsset = assets.find((a) => a.id === pos.asset_id) || pos;
                      setAssetModalState({ asset: fullAsset });
                    }}
                    onChanged={handleSaved}
                  />
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modales */}
      {assetModalState && (
        <AssetModal
          asset={assetModalState.asset}
          onClose={() => setAssetModalState(null)}
          onSaved={() => {
            setAssetModalState(null);
            handleAssetsChanged();
          }}
        />
      )}

      {tradeModalState && (
        <TradeModal
          accounts={accounts}
          assets={assets}
          defaults={tradeModalState.defaults}
          onClose={() => setTradeModalState(null)}
          onSaved={() => {
            setTradeModalState(null);
            handleSaved();
          }}
          onAssetsChanged={handleAssetsChanged}
        />
      )}

      {priceModalState && (
        <PriceUpdateModal
          asset={priceModalState.asset}
          onClose={() => setPriceModalState(null)}
          onSaved={() => {
            setPriceModalState(null);
            handleSaved();
          }}
        />
      )}

      {yieldModalState && (
        <YieldModal
          accounts={accounts}
          positions={positions}
          defaults={yieldModalState.defaults}
          rateType={rateType}
          onClose={() => setYieldModalState(null)}
          onSaved={() => {
            setYieldModalState(null);
            handleSaved();
          }}
          onRefreshNeeded={onRefreshNeeded}
        />
      )}
    </div>
  );
}
