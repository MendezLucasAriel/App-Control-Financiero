import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Loader2,
  Landmark,
  Wallet,
  TrendingUp,
  PieChart,
  Tags,
  AlertTriangle,
  Info,
  X
} from 'lucide-react';
import {
  SegmentedControl,
  WarningBox,
  ErrorBox,
  secondaryButtonClass,
  amountColor
} from '../common/ui';
import {
  formatMoney,
  formatQuantity,
  formatPct
} from '../../utils/format';
import {
  assetClassLabel,
  convictionMeta,
  RISK_LEVELS,
  riskLevelMeta,
  DEFAULT_CATEGORY_COLOR
} from './labels';
import {
  CallBadge,
  PriceCell,
  MarketMetricsHeader,
  MarketMetricsCells
} from './MetricCells';
import {
  fetchCarteraPortfolio,
  fetchCustodyGroups,
  upsertCustodyExclusion,
  deleteCustodyExclusion
} from '../../services/api';
import PositionDrawer from './PositionDrawer';
import CustodyGroupsModal from './modals/CustodyGroupsModal';

function formatDcaSubtitle(sp) {
  if (!sp || (sp.buy_count || 0) < 2) return null;
  const minStr = formatMoney(sp.min_buy_price, sp.currency, { maxDecimals: sp.min_buy_price < 1 ? 6 : 2 });
  const maxStr = formatMoney(sp.max_buy_price, sp.currency, { maxDecimals: sp.max_buy_price < 1 ? 6 : 2 });
  return `${sp.buy_count} compras · mín ${minStr} – máx ${maxStr}`;
}

export default function PositionsView({ reloadToken = 0 }) {
  const [base, setBase] = useState('USD');
  const [rateType, setRateType] = useState('ccl');
  const [groupBy, setGroupBy] = useState('account'); // 'account' | 'class' | 'block'
  const [lens, setLens] = useState('financial'); // 'financial' | 'fundamental'
  const [density, setDensity] = useState('comfortable'); // 'compact' | 'comfortable'
  const [riskFilter, setRiskFilter] = useState('all'); // 'all' | 'low' | 'moderate' | 'high' | 'very_high' | 'unclassified'
  const [showThirdParty, setShowThirdParty] = useState(false);

  const [portfolio, setPortfolio] = useState(null);
  const [warnings, setWarnings] = useState([]);
  const [custodyGroups, setCustodyGroups] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [selectedRow, setSelectedRow] = useState(null);
  const [custodyModalOpen, setCustodyModalOpen] = useState(false);
  const [assigningKey, setAssigningKey] = useState(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [portRes, grpRes] = await Promise.all([
        fetchCarteraPortfolio({ base, rate_type: rateType }),
        fetchCustodyGroups()
      ]);
      if (portRes.success) {
        setPortfolio(portRes.data);
        setWarnings(portRes.warnings || []);
        setSelectedRow((prev) => {
          if (!prev) return null;
          return (portRes.data?.rows || []).find((r) => r.asset_id === prev.asset_id) || null;
        });
      } else {
        setError(portRes.error || 'Error al cargar las posiciones.');
      }
      if (grpRes.success) {
        setCustodyGroups(grpRes.data || []);
      }
    } catch (err) {
      setError(err.message || 'Error de conexión.');
    } finally {
      setLoading(false);
    }
  }, [base, rateType]);

  useEffect(() => {
    loadData();
  }, [loadData, reloadToken]);

  const summary = portfolio?.summary || null;
  const rows = useMemo(() => portfolio?.rows || [], [portfolio]);
  const filteredRows = useMemo(() => {
    if (riskFilter === 'all') return rows;
    return rows.filter((r) => {
      if (riskFilter === 'unclassified') return !r.effective_risk_level;
      return r.effective_risk_level === riskFilter;
    });
  }, [rows, riskFilter]);
  const cashByAccount = useMemo(() => portfolio?.cash_by_account || [], [portfolio]);
  const thirdParty = portfolio?.third_party || { total_value_base: 0, groups: [] };

  // Build broker cards combining cash_by_account and sub-positions
  const brokerCards = useMemo(() => {
    const byAcc = new Map();
    for (const acc of cashByAccount) {
      byAcc.set(acc.account_id, {
        ...acc,
        items: []
      });
    }
    for (const row of filteredRows) {
      for (const sp of row.positions || []) {
        if (!byAcc.has(sp.account_id)) {
          byAcc.set(sp.account_id, {
            account_id: sp.account_id,
            account_name: sp.account_name,
            ARS: 0,
            USD: 0,
            USDT: 0,
            cash_base: 0,
            positions_base: 0,
            account_total_base: 0,
            weight_total: null,
            items: []
          });
        }
        byAcc.get(sp.account_id).items.push({ row, sp });
      }
    }
    return [...byAcc.values()]
      .filter((card) => (riskFilter === 'all'
        ? (card.items.length > 0 || card.ARS !== 0 || card.USD !== 0 || card.USDT !== 0)
        : card.items.length > 0))
      .map((card) => ({
        ...card,
        items: [...card.items].sort((a, b) => (b.sp.value_base ?? -Infinity) - (a.sp.value_base ?? -Infinity))
      }))
      .sort((a, b) => (b.account_total_base ?? -Infinity) - (a.account_total_base ?? -Infinity) || a.account_name.localeCompare(b.account_name, 'es'));
  }, [cashByAccount, filteredRows, riskFilter]);

  // Build class groups for groupBy === 'class'
  const classGroups = useMemo(() => {
    const map = new Map();
    for (const row of filteredRows) {
      const cls = row.asset_class || 'other';
      if (!map.has(cls)) {
        map.set(cls, { asset_class: cls, label: assetClassLabel(cls), rows: [], value_base: 0, hasNull: false });
      }
      const g = map.get(cls);
      g.rows.push(row);
      if (row.value_base === null) g.hasNull = true;
      else g.value_base += row.value_base;
    }
    return [...map.values()]
      .map((g) => ({
        ...g,
        value_base: g.hasNull ? null : g.value_base,
        weight: !g.hasNull && summary?.total_value ? g.value_base / summary.total_value : null
      }))
      .sort((a, b) => (b.value_base ?? -Infinity) - (a.value_base ?? -Infinity));
  }, [filteredRows, summary?.total_value]);

  // Build strategic block groups (Level-1 parent roll-up) for groupBy === 'block'
  const blockGroups = useMemo(() => {
    const map = new Map();
    for (const row of filteredRows) {
      const topCat = row.category?.parent || row.category || null;
      const key = topCat ? `cat-${topCat.id}` : 'unclassified';
      if (!map.has(key)) {
        map.set(key, {
          key,
          label: topCat ? topCat.name : 'Sin clasificar',
          color: topCat ? (topCat.color || DEFAULT_CATEGORY_COLOR) : '#f59e0b',
          isUnclassified: !topCat,
          rows: [],
          value_base: 0,
          hasNull: false
        });
      }
      const g = map.get(key);
      g.rows.push(row);
      if (row.value_base === null) g.hasNull = true;
      else g.value_base += row.value_base;
    }
    return [...map.values()]
      .map((g) => ({
        ...g,
        value_base: g.hasNull ? null : g.value_base,
        weight: !g.hasNull && summary?.total_value ? g.value_base / summary.total_value : null
      }))
      .sort((a, b) => {
        if (a.isUnclassified !== b.isUnclassified) return a.isUnclassified ? 1 : -1;
        return (b.value_base ?? -Infinity) - (a.value_base ?? -Infinity);
      });
  }, [filteredRows, summary?.total_value]);

  const handleQuickAssignCustody = async (listingId, accountId, groupId) => {
    const key = `${listingId}:${accountId}`;
    setAssigningKey(key);
    setError(null);
    try {
      const res = await upsertCustodyExclusion({
        listing_id: listingId,
        account_id: accountId,
        custody_group_id: Number(groupId)
      });
      if (res.success) {
        await loadData();
      } else {
        setError(res.error || 'No se pudo asignar la custodia.');
      }
    } catch (err) {
      setError(err.message || 'Error de conexión.');
    } finally {
      setAssigningKey(null);
    }
  };

  const handleRemoveCustody = async (pos) => {
    if (!window.confirm(`¿Devolver ${pos.ticker} (${pos.account_name}) a tu cartera propia?`)) return;
    const key = `${pos.listing_id}:${pos.account_id}`;
    setAssigningKey(key);
    setError(null);
    try {
      const res = await deleteCustodyExclusion(pos.listing_id, pos.account_id);
      if (res.success) {
        await loadData();
      } else {
        setError(res.error || 'No se pudo quitar de custodia.');
      }
    } catch (err) {
      setError(err.message || 'Error de conexión.');
    } finally {
      setAssigningKey(null);
    }
  };

  const thirdPartyCount = thirdParty.groups.reduce((acc, g) => acc + g.positions.length, 0);

  return (
    <div className="space-y-5">
      {/* Controls bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <SegmentedControl
            value={groupBy}
            onChange={setGroupBy}
            options={[
              { value: 'block', label: 'Por Bloque Estratégico' },
              { value: 'account', label: 'Por Cuenta / Broker' },
              { value: 'class', label: 'Por Clase' }
            ]}
          />
          <SegmentedControl
            value={lens}
            onChange={setLens}
            options={[
              { value: 'financial', label: 'Financiera' },
              { value: 'fundamental', label: 'Fundamental' }
            ]}
          />
          <button
            type="button"
            onClick={() => setDensity((d) => (d === 'compact' ? 'comfortable' : 'compact'))}
            className={`${secondaryButtonClass} text-xs font-mono`}
            title={density === 'compact' ? 'Cambiar a vista cómoda' : 'Cambiar a vista compacta'}
          >
            ≡ {density === 'compact' ? 'Compacta' : 'Cómoda'}
          </button>
          <select
            value={riskFilter}
            onChange={(e) => setRiskFilter(e.target.value)}
            className="bg-slate-900 border border-slate-800 rounded-xl px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
            title="Filtrar posiciones por nivel de riesgo"
          >
            <option value="all">Riesgo: Todos</option>
            {RISK_LEVELS.map((rl) => (
              <option key={rl.value} value={rl.value}>
                Riesgo: {rl.label}
              </option>
            ))}
            <option value="unclassified">Riesgo: Sin clasificar</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <SegmentedControl
            value={base}
            onChange={setBase}
            options={[
              { value: 'USD', label: 'USD' },
              { value: 'ARS', label: 'ARS' }
            ]}
          />
          <SegmentedControl
            value={rateType}
            onChange={setRateType}
            options={[
              { value: 'ccl', label: 'CCL' },
              { value: 'cripto', label: 'Cripto' }
            ]}
          />
          <button
            type="button"
            onClick={() => setCustodyModalOpen(true)}
            className={secondaryButtonClass}
            title="Gestionar personas o grupos de custodia de terceros"
          >
            <Tags className="w-3.5 h-3.5 text-amber-400" />
            Custodia terceros
          </button>
          <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none px-2.5 py-1.5 rounded-xl bg-slate-900 border border-slate-800">
            <input
              type="checkbox"
              checked={showThirdParty}
              onChange={(e) => setShowThirdParty(e.target.checked)}
              className="rounded border-slate-700 bg-slate-800 text-amber-500 focus:ring-amber-500/50"
            />
            <span>Mostrar custodia de terceros</span>
            {thirdPartyCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30">
                {thirdPartyCount}
              </span>
            )}
          </label>
        </div>
      </div>

      {error && <ErrorBox message={error} />}
      <WarningBox items={warnings} />

      {/* KPI Strip */}
      {summary && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Total Cartera (propia)</span>
              <PieChart className="w-4 h-4 text-emerald-400" />
            </div>
            <div className="text-2xl font-bold font-mono text-white mt-1">
              {formatMoney(summary.total_value, base)}
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[11px] mt-1">
              {summary.day_change_base != null && (
                <span className={`font-mono font-semibold ${amountColor(summary.day_change_base)}`}>
                  Hoy: {summary.day_change_base >= 0 ? '+' : ''}
                  {formatMoney(summary.day_change_base, base)}
                  {summary.day_change_pct != null && ` (${formatPct(summary.day_change_pct, { signed: true, decimals: 2 })})`}
                </span>
              )}
              <span className="text-slate-500">
                {summary.rate
                  ? `${summary.rate_type.toUpperCase()} ${formatMoney(summary.rate.ars_per_usd, 'ARS')}`
                  : `Sin cotización ${summary.rate_type?.toUpperCase() || ''}`}
              </span>
            </div>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Posiciones abiertas</span>
              <Landmark className="w-4 h-4 text-sky-400" />
            </div>
            <div className="text-2xl font-bold font-mono text-slate-100 mt-1">
              {formatMoney(summary.positions_value, base)}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">
              {summary.positions_count} {summary.positions_count === 1 ? 'activo' : 'activos'} · Costo {formatMoney(summary.cost, base)}
            </div>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Efectivo en brokers</span>
              <Wallet className="w-4 h-4 text-amber-400" />
            </div>
            <div className="text-2xl font-bold font-mono text-slate-100 mt-1">
              {formatMoney(summary.cash_base, base)}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">
              Peso {summary.cash_weight !== null ? formatPct(summary.cash_weight * 100, { signed: false }) : '—'}
              {' · '}USD {formatMoney(summary.cash?.USD || 0, 'USD')}
              {(summary.cash?.USDT || 0) !== 0 && ` · USDT ${formatMoney(summary.cash.USDT, 'USDT')}`}
            </div>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Resultado no realizado</span>
              <TrendingUp className="w-4 h-4 text-emerald-400" />
            </div>
            <div className={`text-2xl font-bold font-mono mt-1 ${amountColor(summary.unrealized_pnl)}`}>
              {formatMoney(summary.unrealized_pnl, base)}
            </div>
            <div className={`text-[11px] font-mono mt-1 ${amountColor(summary.unrealized_return)}`}>
              {summary.unrealized_return !== null ? formatPct(summary.unrealized_return * 100) : '—'} sobre costo
            </div>
          </div>
        </div>
      )}

      {/* Main content */}
      <div className={density === 'compact' ? '[&_table_td]:!py-1.5 [&_table_th]:!py-2 [&_table]:text-xs' : ''}>
      {loading ? (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl flex items-center justify-center py-16">
          <Loader2 className="w-8 h-8 text-emerald-500 animate-spin" />
        </div>
      ) : groupBy === 'account' ? (
        brokerCards.length === 0 ? (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl text-center py-12 px-4 text-sm text-slate-400">
            No tenés posiciones abiertas ni efectivo en brokers/exchanges todavía.
          </div>
        ) : (
          <div className="space-y-5">
            {brokerCards.map((card) => {
              const cashWeightAccount = card.account_total_base && card.cash_base !== null
                ? card.cash_base / card.account_total_base
                : null;
              const cashWeightTotal = summary?.total_value && card.cash_base !== null
                ? card.cash_base / summary.total_value
                : null;
              const cashBreakdownParts = [];
              if (card.USD) cashBreakdownParts.push(formatMoney(card.USD, 'USD'));
              if (card.USDT) cashBreakdownParts.push(formatMoney(card.USDT, 'USDT'));
              if (card.ARS) cashBreakdownParts.push(formatMoney(card.ARS, 'ARS'));

              return (
                <div key={card.account_id} className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
                  {/* Broker Header */}
                  <div className="px-5 py-3.5 bg-slate-800/40 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <Landmark className="w-4 h-4 text-emerald-400" />
                      <h3 className="text-base font-bold text-white">{card.account_name}</h3>
                      <span className="text-xs px-2 py-0.5 rounded-full bg-slate-800 text-slate-400 border border-slate-700/60">
                        {card.items.length} {card.items.length === 1 ? 'posición' : 'posiciones'}
                      </span>
                    </div>
                    <div className="flex items-center gap-4 text-xs">
                      <span className="text-slate-400">
                        Total broker:{' '}
                        <strong className="font-mono text-white text-sm">
                          {formatMoney(card.account_total_base, base)}
                        </strong>
                      </span>
                      <span className="px-2 py-0.5 rounded-lg bg-emerald-500/10 text-emerald-300 border border-emerald-500/20 font-mono font-semibold">
                        {card.weight_total !== null ? formatPct(card.weight_total * 100, { signed: false }) : '—'} del total
                      </span>
                    </div>
                  </div>

                  {/* Broker Table */}
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm text-slate-300">
                      <thead className="text-xs uppercase bg-slate-800/30 text-slate-400 border-b border-slate-800">
                        {lens === 'financial' ? (
                          <tr>
                            <th className="px-4 py-3 font-semibold">Activo</th>
                            <th className="px-4 py-3 font-semibold text-right">Cantidad</th>
                            <th className="px-4 py-3 font-semibold text-right">Precio</th>
                            <th className="px-4 py-3 font-semibold text-right">PPP / Costo</th>
                            <th className="px-4 py-3 font-semibold text-right">Valor ({base})</th>
                            <th className="px-4 py-3 font-semibold text-right">Ganancia / Pérdida</th>
                            <th className="px-4 py-3 font-semibold text-right">% Broker</th>
                            <th className="px-4 py-3 font-semibold text-right">% Consolidado</th>
                            <th className="px-4 py-3 font-semibold text-right">Detalle</th>
                          </tr>
                        ) : (
                          <tr>
                            <th className="px-4 py-3 font-semibold">Activo</th>
                            <th className="px-4 py-3 font-semibold text-right">Precio</th>
                            <th className="px-4 py-3 font-semibold">Call</th>
                            <MarketMetricsHeader />
                            <th className="px-4 py-3 font-semibold text-right">% Broker</th>
                            <th className="px-4 py-3 font-semibold text-right">% Consolidado</th>
                          </tr>
                        )}
                      </thead>
                      <tbody className="divide-y divide-slate-800/60">
                        {card.items.map(({ row, sp }) => {
                          const dcaText = formatDcaSubtitle(sp);
                          const ret = sp.unrealized_pnl_base !== null && sp.cost_base > 0
                            ? sp.unrealized_pnl_base / sp.cost_base
                            : null;
                          const itemKey = `${sp.listing_id}:${sp.account_id}`;
                          return (
                            <tr
                              key={itemKey}
                              onClick={() => setSelectedRow(row)}
                              className="cursor-pointer transition hover:bg-slate-800/40"
                            >
                              <td className="px-4 py-3">
                                <div className="flex items-center gap-2">
                                  <span className="font-mono font-bold text-white">{sp.ticker}</span>
                                  {(() => {
                                    const cm = convictionMeta(row.conviction_tier);
                                    return cm ? (
                                      <span
                                        className={`text-[10px] px-1.5 py-0.5 rounded font-semibold border ${cm.badgeClass}`}
                                        title={cm.label}
                                      >
                                        {cm.shortLabel}
                                      </span>
                                    ) : null;
                                  })()}
                                  {(() => {
                                    const rm = riskLevelMeta(row.effective_risk_level);
                                    if (!rm) return null;
                                    const isOv = row.risk_source === 'asset';
                                    return (
                                      <span
                                        className={`text-[10px] px-1.5 py-0.5 rounded font-semibold border ${
                                          isOv ? rm.badgeClass : rm.inheritedBadgeClass
                                        }`}
                                        title={`Riesgo ${rm.label} (${isOv ? 'override propio' : 'heredado del bloque'})`}
                                      >
                                        {rm.shortLabel}
                                      </span>
                                    );
                                  })()}
                                  <span className="text-xs text-slate-300 truncate max-w-[200px]">{row.name}</span>
                                  {sp.price_missing && (
                                    <span
                                      className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30"
                                      title="Sin precio de mercado: valuado a costo"
                                    >
                                      A costo
                                    </span>
                                  )}
                                </div>
                                {dcaText && (
                                  <div className="text-[11px] text-slate-500 mt-0.5 font-mono">
                                    {dcaText}
                                  </div>
                                )}
                              </td>

                              {lens === 'financial' ? (
                                <>
                                  <td className="px-4 py-3 text-right font-mono text-xs text-slate-200 whitespace-nowrap">
                                    {formatQuantity(sp.quantity)}
                                  </td>
                                  <td className="px-4 py-3 text-right whitespace-nowrap">
                                    <PriceCell price={row.price} />
                                  </td>
                                  <td className="px-4 py-3 text-right whitespace-nowrap">
                                    <div className="font-mono text-xs font-semibold text-slate-100">
                                      PPP {formatMoney(sp.avg_price_base, base, { maxDecimals: sp.avg_price_base < 1 ? 6 : 2 })}
                                    </div>
                                    <div className="text-[11px] font-mono text-slate-500">
                                      Costo {formatMoney(sp.cost_base, base)}
                                    </div>
                                  </td>
                                  <td className="px-4 py-3 text-right font-mono font-semibold text-white whitespace-nowrap">
                                    {formatMoney(sp.value_base, base)}
                                  </td>
                                  <td className="px-4 py-3 text-right whitespace-nowrap">
                                    <div className={`font-mono text-xs font-semibold ${amountColor(sp.unrealized_pnl_base)}`}>
                                      {formatMoney(sp.unrealized_pnl_base, base)}
                                    </div>
                                    <div className={`text-[11px] font-mono ${amountColor(ret)}`}>
                                      {ret !== null ? formatPct(ret * 100) : '—'}
                                    </div>
                                  </td>
                                  <td className="px-4 py-3 text-right font-mono text-xs text-slate-300 whitespace-nowrap">
                                    {sp.weight_account !== null ? formatPct(sp.weight_account * 100, { signed: false }) : '—'}
                                  </td>
                                  <td className="px-4 py-3 text-right font-mono text-xs text-slate-400 whitespace-nowrap">
                                    {sp.weight_total !== null ? formatPct(sp.weight_total * 100, { signed: false }) : '—'}
                                  </td>
                                  <td
                                    className="px-4 py-3 text-right whitespace-nowrap"
                                    onClick={(e) => e.stopPropagation()}
                                  >
                                    <div className="inline-flex items-center gap-1.5">
                                      {custodyGroups.length > 0 && (
                                        <select
                                          value=""
                                          disabled={assigningKey === itemKey}
                                          onChange={(e) => {
                                            if (e.target.value) {
                                              handleQuickAssignCustody(sp.listing_id, sp.account_id, e.target.value);
                                            }
                                          }}
                                          className="bg-slate-800 border border-slate-700 rounded-lg px-2 py-1 text-[11px] text-slate-300 focus:outline-none focus:ring-1 focus:ring-amber-500/50"
                                          title="Mover a custodia de tercero"
                                        >
                                          <option value="">Custodia…</option>
                                          {custodyGroups.map((g) => (
                                            <option key={g.id} value={g.id}>{g.name}</option>
                                          ))}
                                        </select>
                                      )}
                                      <button
                                        type="button"
                                        onClick={() => setSelectedRow(row)}
                                        className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
                                        title="Ver detalle y ciclo DCA"
                                      >
                                        <Info className="w-4 h-4" />
                                      </button>
                                    </div>
                                  </td>
                                </>
                              ) : (
                                <>
                                  <td className="px-4 py-3 text-right whitespace-nowrap">
                                    <PriceCell price={row.price} />
                                  </td>
                                  <td className="px-4 py-3 whitespace-nowrap">
                                    <CallBadge myCall={row.my_call} suggestion={row.llm_suggestion} />
                                  </td>
                                  <MarketMetricsCells fundamentals={row.fundamentals} />
                                  <td className="px-4 py-3 text-right font-mono text-xs text-slate-300 whitespace-nowrap">
                                    {sp.weight_account !== null ? formatPct(sp.weight_account * 100, { signed: false }) : '—'}
                                  </td>
                                  <td className="px-4 py-3 text-right font-mono text-xs text-slate-400 whitespace-nowrap">
                                    {sp.weight_total !== null ? formatPct(sp.weight_total * 100, { signed: false }) : '—'}
                                  </td>
                                </>
                              )}
                            </tr>
                          );
                        })}

                        {/* Fixed Cash Footer Row per Broker */}
                        <tr className="bg-slate-800/35 border-t border-slate-700/80 font-medium">
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-2 text-amber-300">
                              <Wallet className="w-4 h-4 shrink-0" />
                              <span className="font-semibold">Cash {card.account_name}</span>
                            </div>
                            {cashBreakdownParts.length > 0 && (
                              <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                                {cashBreakdownParts.join(' · ')}
                              </div>
                            )}
                          </td>
                          {lens === 'financial' ? (
                            <>
                              <td className="px-4 py-3 text-right text-slate-500">—</td>
                              <td className="px-4 py-3 text-right text-slate-500">—</td>
                              <td className="px-4 py-3 text-right text-slate-500">—</td>
                              <td className="px-4 py-3 text-right font-mono font-semibold text-amber-200 whitespace-nowrap">
                                {formatMoney(card.cash_base, base)}
                              </td>
                              <td className="px-4 py-3 text-right text-slate-500">—</td>
                              <td className="px-4 py-3 text-right font-mono text-xs text-amber-300 whitespace-nowrap">
                                {cashWeightAccount !== null ? formatPct(cashWeightAccount * 100, { signed: false }) : '—'}
                              </td>
                              <td className="px-4 py-3 text-right font-mono text-xs text-slate-400 whitespace-nowrap">
                                {cashWeightTotal !== null ? formatPct(cashWeightTotal * 100, { signed: false }) : '—'}
                              </td>
                              <td className="px-4 py-3" />
                            </>
                          ) : (
                            <>
                              <td colSpan={9} className="px-4 py-3 text-right font-mono text-xs text-amber-200">
                                {formatMoney(card.cash_base, base)}
                              </td>
                              <td className="px-4 py-3 text-right font-mono text-xs text-amber-300 whitespace-nowrap">
                                {cashWeightAccount !== null ? formatPct(cashWeightAccount * 100, { signed: false }) : '—'}
                              </td>
                              <td className="px-4 py-3 text-right font-mono text-xs text-slate-400 whitespace-nowrap">
                                {cashWeightTotal !== null ? formatPct(cashWeightTotal * 100, { signed: false }) : '—'}
                              </td>
                            </>
                          )}
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : (
        /* Group by Strategic Block or Asset Class */
        (groupBy === 'block' ? blockGroups : classGroups).length === 0 ? (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl text-center py-12 px-4 text-sm text-slate-400">
            No tenés posiciones abiertas todavía.
          </div>
        ) : (
          <div className="space-y-5">
            {(groupBy === 'block' ? blockGroups : classGroups).map((grp) => (
              <div
                key={grp.key || grp.asset_class}
                className={`bg-slate-900 rounded-2xl overflow-hidden border ${
                  grp.isUnclassified ? 'border-amber-500/40' : 'border-slate-800'
                }`}
              >
                <div
                  className={`px-5 py-3 border-b flex flex-wrap items-center justify-between gap-2 ${
                    grp.isUnclassified
                      ? 'bg-amber-500/10 border-amber-500/30'
                      : 'bg-slate-800/40 border-slate-800'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    {grp.color && (
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: grp.color }}
                      />
                    )}
                    <h3 className={`text-base font-bold ${grp.isUnclassified ? 'text-amber-200' : 'text-white'}`}>
                      {grp.label}
                    </h3>
                    <span className="text-xs px-2 py-0.5 rounded-full bg-slate-800 text-slate-400 border border-slate-700/60">
                      {grp.rows.length} {grp.rows.length === 1 ? 'activo' : 'activos'}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 text-xs">
                    <span className="font-mono font-bold text-white text-sm">
                      {formatMoney(grp.value_base, base)}
                    </span>
                    <span className="px-2 py-0.5 rounded-lg bg-emerald-500/10 text-emerald-300 border border-emerald-500/20 font-mono font-semibold">
                      {grp.weight !== null ? formatPct(grp.weight * 100, { signed: false }) : '—'}
                    </span>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm text-slate-300">
                    <thead className="text-xs uppercase bg-slate-800/30 text-slate-400 border-b border-slate-800">
                      {lens === 'financial' ? (
                        <tr>
                          <th className="px-4 py-3 font-semibold">Activo</th>
                          <th className="px-4 py-3 font-semibold">Categoría</th>
                          <th className="px-4 py-3 font-semibold text-right">Cantidad</th>
                          <th className="px-4 py-3 font-semibold text-right">Precio</th>
                          <th className="px-4 py-3 font-semibold text-right">PPP / Costo</th>
                          <th className="px-4 py-3 font-semibold text-right">Valor ({base})</th>
                          <th className="px-4 py-3 font-semibold text-right">Ganancia / Pérdida</th>
                          <th className="px-4 py-3 font-semibold text-right">% Cartera</th>
                        </tr>
                      ) : (
                        <tr>
                          <th className="px-4 py-3 font-semibold">Activo</th>
                          <th className="px-4 py-3 font-semibold text-right">Precio</th>
                          <th className="px-4 py-3 font-semibold">Call</th>
                          <MarketMetricsHeader />
                          <th className="px-4 py-3 font-semibold text-right">% Cartera</th>
                        </tr>
                      )}
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {grp.rows.map((row) => {
                        const totalBuys = (row.positions || []).reduce((acc, p) => acc + (p.buy_count || 0), 0);
                        return (
                          <tr
                            key={row.asset_id}
                            onClick={() => setSelectedRow(row)}
                            className="cursor-pointer transition hover:bg-slate-800/40"
                          >
                            <td className="px-4 py-3">
                              <div className="flex items-center gap-2">
                                <span className="font-mono font-bold text-white">{row.ticker}</span>
                                {(() => {
                                  const cm = convictionMeta(row.conviction_tier);
                                  return cm ? (
                                    <span
                                      className={`text-[10px] px-1.5 py-0.5 rounded font-semibold border ${cm.badgeClass}`}
                                      title={cm.label}
                                    >
                                      {cm.shortLabel}
                                    </span>
                                  ) : null;
                                })()}
                                {(() => {
                                  const rm = riskLevelMeta(row.effective_risk_level);
                                  if (!rm) return null;
                                  const isOv = row.risk_source === 'asset';
                                  return (
                                    <span
                                      className={`text-[10px] px-1.5 py-0.5 rounded font-semibold border ${
                                        isOv ? rm.badgeClass : rm.inheritedBadgeClass
                                      }`}
                                      title={`Riesgo ${rm.label} (${isOv ? 'override propio' : 'heredado del bloque'})`}
                                    >
                                      {rm.shortLabel}
                                    </span>
                                  );
                                })()}
                                <span className="text-xs text-slate-300 truncate max-w-[200px]">{row.name}</span>
                              </div>
                              {totalBuys >= 2 && (
                                <div className="text-[11px] text-slate-500 mt-0.5">
                                  {totalBuys} compras en ciclo actual · {row.positions.map((p) => p.account_name).join(', ')}
                                </div>
                              )}
                            </td>

                            {lens === 'financial' ? (
                              <>
                                <td className="px-4 py-3 whitespace-nowrap">
                                  {row.category ? (
                                    <span className="inline-flex items-center gap-1.5 text-xs text-slate-200">
                                      <span
                                        className="w-2 h-2 rounded-full"
                                        style={{ backgroundColor: row.category.color || DEFAULT_CATEGORY_COLOR }}
                                      />
                                      {row.category.parent
                                        ? `${row.category.parent.name} · ${row.category.name}`
                                        : row.category.name}
                                    </span>
                                  ) : (
                                    <span className="text-slate-500">—</span>
                                  )}
                                </td>
                                <td className="px-4 py-3 text-right font-mono text-xs text-slate-200 whitespace-nowrap">
                                  {formatQuantity(row.quantity)}
                                </td>
                                <td className="px-4 py-3 text-right whitespace-nowrap">
                                  <PriceCell price={row.price} />
                                </td>
                                <td className="px-4 py-3 text-right whitespace-nowrap">
                                  <div className="font-mono text-xs font-semibold text-slate-100">
                                    PPP {formatMoney(row.avg_price_base, base, { maxDecimals: row.avg_price_base < 1 ? 6 : 2 })}
                                  </div>
                                  <div className="text-[11px] font-mono text-slate-500">
                                    Costo {formatMoney(row.cost_base, base)}
                                  </div>
                                </td>
                                <td className="px-4 py-3 text-right font-mono font-semibold text-white whitespace-nowrap">
                                  {formatMoney(row.value_base, base)}
                                </td>
                                <td className="px-4 py-3 text-right whitespace-nowrap">
                                  <div className={`font-mono text-xs font-semibold ${amountColor(row.unrealized_pnl_base)}`}>
                                    {formatMoney(row.unrealized_pnl_base, base)}
                                  </div>
                                  <div className={`text-[11px] font-mono ${amountColor(row.unrealized_return)}`}>
                                    {row.unrealized_return !== null ? formatPct(row.unrealized_return * 100) : '—'}
                                  </div>
                                </td>
                                <td className="px-4 py-3 text-right font-mono text-xs text-slate-300 whitespace-nowrap">
                                  {row.weight !== null ? formatPct(row.weight * 100, { signed: false }) : '—'}
                                </td>
                              </>
                            ) : (
                              <>
                                <td className="px-4 py-3 text-right whitespace-nowrap">
                                  <PriceCell price={row.price} />
                                </td>
                                <td className="px-4 py-3 whitespace-nowrap">
                                  <CallBadge myCall={row.my_call} suggestion={row.llm_suggestion} />
                                </td>
                                <MarketMetricsCells fundamentals={row.fundamentals} />
                                <td className="px-4 py-3 text-right font-mono text-xs text-slate-300 whitespace-nowrap">
                                  {row.weight !== null ? formatPct(row.weight * 100, { signed: false }) : '—'}
                                </td>
                              </>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>
        )
      )}
      </div>

      {/* Third-Party Custody Section */}
      {showThirdParty && (
        <div className="space-y-4 pt-2 border-t border-amber-500/30">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-amber-400" />
              <h3 className="text-base font-bold text-amber-200">
                Posiciones en custodia de terceros
              </h3>
              <span className="text-xs text-amber-300/80">
                (excluidas de tu patrimonio propio)
              </span>
            </div>
            <span className="text-sm font-mono font-bold text-amber-300">
              Total custodia: {formatMoney(thirdParty.total_value_base, base)}
            </span>
          </div>

          {thirdParty.groups.length === 0 ? (
            <div className="bg-slate-900 border border-amber-500/20 rounded-2xl p-6 text-center text-xs text-slate-400">
              No tenés posiciones asignadas a terceros. Creá un grupo en «Custodia terceros» y asigná una posición desde la tabla o el detalle.
            </div>
          ) : (
            <div className="space-y-4">
              {thirdParty.groups.map((g) => (
                <div key={g.id} className="bg-slate-900 border border-amber-500/30 rounded-2xl overflow-hidden">
                  <div className="px-5 py-3 bg-amber-500/10 border-b border-amber-500/20 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span
                        className="w-3 h-3 rounded-full"
                        style={{ backgroundColor: g.color || '#f59e0b' }}
                      />
                      <h4 className="text-sm font-bold text-white">{g.name}</h4>
                      <span className="text-xs text-amber-200/80">
                        {g.positions.length} {g.positions.length === 1 ? 'posición' : 'posiciones'}
                      </span>
                    </div>
                    <div className="flex items-center gap-4 text-xs font-mono">
                      <span className="text-slate-300">Costo: {formatMoney(g.total_cost_base, base)}</span>
                      <span className={amountColor(g.unrealized_pnl_base)}>
                        PnL: {formatMoney(g.unrealized_pnl_base, base)}
                      </span>
                      <span className="font-bold text-amber-300">
                        Valor: {formatMoney(g.total_value_base, base)}
                      </span>
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm text-slate-300">
                      <thead className="text-xs uppercase bg-slate-800/30 text-slate-400 border-b border-slate-800">
                        <tr>
                          <th className="px-4 py-2.5 font-semibold">Activo</th>
                          <th className="px-4 py-2.5 font-semibold">Broker</th>
                          <th className="px-4 py-2.5 font-semibold text-right">Cantidad</th>
                          <th className="px-4 py-2.5 font-semibold text-right">PPP / Costo</th>
                          <th className="px-4 py-2.5 font-semibold text-right">Valor ({base})</th>
                          <th className="px-4 py-2.5 font-semibold text-right">PnL</th>
                          <th className="px-4 py-2.5 font-semibold text-right">Acción</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/60">
                        {g.positions.map((p) => {
                          const key = `${p.listing_id}:${p.account_id}`;
                          return (
                            <tr key={key} className="hover:bg-slate-800/30">
                              <td className="px-4 py-2.5">
                                <span className="font-mono font-bold text-white">{p.ticker}</span>
                                <span className="ml-2 text-xs text-slate-400">{p.asset_name}</span>
                                {p.custody_notes && (
                                  <div className="text-[11px] text-amber-300/80">{p.custody_notes}</div>
                                )}
                              </td>
                              <td className="px-4 py-2.5 text-xs text-slate-300">{p.account_name}</td>
                              <td className="px-4 py-2.5 text-right font-mono text-xs">{formatQuantity(p.quantity)}</td>
                              <td className="px-4 py-2.5 text-right whitespace-nowrap">
                                <div className="font-mono text-xs text-slate-100">
                                  PPP {formatMoney(p.avg_price_base, base, { maxDecimals: p.avg_price_base < 1 ? 6 : 2 })}
                                </div>
                                <div className="text-[11px] font-mono text-slate-500">
                                  Costo {formatMoney(p.cost_base, base)}
                                </div>
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono font-semibold text-white">
                                {formatMoney(p.value_base, base)}
                              </td>
                              <td className={`px-4 py-2.5 text-right font-mono text-xs font-semibold ${amountColor(p.unrealized_pnl_base)}`}>
                                {formatMoney(p.unrealized_pnl_base, base)}
                              </td>
                              <td className="px-4 py-2.5 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  disabled={assigningKey === key}
                                  onClick={() => handleRemoveCustody(p)}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition"
                                  title="Quitar de custodia y volver a cartera propia"
                                >
                                  <X className="w-3.5 h-3.5" />
                                  Quitar
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Drawer & Modals */}
      {selectedRow && (
        <PositionDrawer
          row={selectedRow}
          base={base}
          custodyGroups={custodyGroups}
          onClose={() => setSelectedRow(null)}
          onCustodyChanged={loadData}
        />
      )}

      {custodyModalOpen && (
        <CustodyGroupsModal
          onClose={() => setCustodyModalOpen(false)}
          onChanged={loadData}
        />
      )}
    </div>
  );
}
