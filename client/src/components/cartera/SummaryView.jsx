import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Loader2,
  ChevronDown,
  ChevronRight,
  TrendingUp,
  PieChart
} from 'lucide-react';
import {
  SegmentedControl,
  WarningBox,
  ErrorBox,
  amountColor
} from '../common/ui';
import { formatMoney, formatPct, formatQuantity, formatDate } from '../../utils/format';
import {
  ASSET_CLASSES,
  DEFAULT_CATEGORY_COLOR,
  LLM_DISCLAIMER,
  assetClassLabel
} from './labels';
import { rateTypeLabel } from '../accounts/labels';
import { fetchCarteraPortfolio } from '../../services/api';
import {
  CallBadge,
  MarketMetricsHeader,
  MarketMetricsCells
} from './MetricCells';
import PositionDrawer from './PositionDrawer';

export default function SummaryView({ reloadToken = 0 }) {
  const [base, setBase] = useState('USD');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Modo de lente en la tabla: 'financial' (P&L y tenencia) o 'analysis' (ratios y fundamentales)
  const [viewMode, setViewMode] = useState('financial');

  // Filtros
  const [selectedClass, setSelectedClass] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('');

  // Ordenamiento
  const [sortKey, setSortKey] = useState('weight');
  const [sortDir, setSortDir] = useState('desc');

  // Drawer lateral de detalle
  const [selectedAssetForDrawer, setSelectedAssetForDrawer] = useState(null);

  const loadData = useCallback(async () => {
    try {
      const res = await fetchCarteraPortfolio({ base });
      if (res.success) {
        setData(res.data);
        setError(null);
      } else {
        setError(res.error || 'Error al cargar el resumen de cartera.');
      }
    } catch (err) {
      setError(err.message || 'Error de conexión.');
    } finally {
      setLoading(false);
    }
  }, [base]);

  useEffect(() => {
    loadData();
  }, [loadData, reloadToken]);

  const handleSort = (key) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortKey(key);
      setSortDir('desc');
    }
  };

  const summary = data?.summary || {};
  const rows = useMemo(() => data?.rows || [], [data?.rows]);
  const warnings = data?.warnings || [];

  // Calcular valor total por cuenta para el peso relativo en la subtabla (% en esta cuenta)
  const accountTotals = useMemo(() => {
    const map = new Map();
    for (const r of rows) {
      for (const p of r.positions || []) {
        const val = p.value !== null && p.value !== undefined ? p.value : (p.cost_basis || 0);
        map.set(p.account_id, (map.get(p.account_id) || 0) + val);
      }
    }
    return map;
  }, [rows]);

  // Lista de categorías distintas presentes en las filas
  const categoryOptions = useMemo(() => {
    const map = new Map();
    for (const r of rows) {
      if (r.category?.id) {
        map.set(r.category.id, r.category);
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, 'es'));
  }, [rows]);

  // Filas filtradas y ordenadas
  const processedRows = useMemo(() => {
    let result = rows.filter((r) => {
      if (selectedClass && r.asset_class !== selectedClass) return false;
      if (selectedCategory && String(r.category?.id) !== String(selectedCategory)) return false;
      return true;
    });

    result = [...result].sort((a, b) => {
      let valA, valB;
      if (sortKey === 'weight') {
        valA = a.weight;
        valB = b.weight;
      } else if (sortKey === 'ticker') {
        valA = a.ticker || '';
        valB = b.ticker || '';
        return sortDir === 'asc' ? valA.localeCompare(valB, 'es') : valB.localeCompare(valA, 'es');
      } else if (sortKey === 'value') {
        valA = a.value_base;
        valB = b.value_base;
      } else if (sortKey === 'pnl') {
        valA = a.unrealized_pnl_base;
        valB = b.unrealized_pnl_base;
      } else if (sortKey === 'upside') {
        valA = a.fundamentals?.upside;
        valB = b.fundamentals?.upside;
      } else if (sortKey === 'pe_fwd') {
        valA = a.fundamentals?.pe_forward ?? a.fundamentals?.pe_fwd;
        valB = b.fundamentals?.pe_forward ?? b.fundamentals?.pe_fwd;
      } else if (sortKey === 'roic') {
        valA = a.fundamentals?.roic;
        valB = b.fundamentals?.roic;
      } else if (sortKey === 'fcf_yield') {
        valA = a.fundamentals?.fcf_yield;
        valB = b.fundamentals?.fcf_yield;
      }

      const isNullA = valA === null || valA === undefined;
      const isNullB = valB === null || valB === undefined;
      if (isNullA && isNullB) return 0;
      if (isNullA) return 1;
      if (isNullB) return -1;

      if (typeof valA === 'string') {
        return sortDir === 'asc' ? valA.localeCompare(valB, 'es') : valB.localeCompare(valA, 'es');
      }
      return sortDir === 'asc' ? valA - valB : valB - valA;
    });

    return result;
  }, [rows, selectedClass, selectedCategory, sortKey, sortDir]);

  if (loading && !data) {
    return (
      <div className="flex items-center justify-center py-24">
        <Loader2 className="w-8 h-8 text-emerald-500 animate-spin" />
      </div>
    );
  }

  const hasLlmSuggestion = rows.some((r) => r.llm_suggestion);

  // Cash detalle
  const cashEntries = summary.cash
    ? Object.entries(summary.cash).filter(([, amt]) => amt !== 0)
    : [];

  // Ponderaciones para la barra de asignación patrimonial
  const totalVal = summary.total_value || 0;
  const positionsVal = summary.positions_value || 0;
  const cashVal = summary.cash_base || 0;
  const investedPct = totalVal > 0 ? (positionsVal / totalVal) * 100 : 0;
  const cashPct = totalVal > 0 ? (cashVal / totalVal) * 100 : 0;

  return (
    <div className="space-y-6">
      {/* Encabezado: Selector de moneda base y cotización */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-white tracking-tight">Resumen de Cartera</h2>
          {summary.rate ? (
            <p className="text-xs text-slate-400 mt-1">
              Cotización {rateTypeLabel(summary.rate_type)}: {formatMoney(summary.rate.ars_per_usd, 'ARS')} por USD · {formatDate(summary.rate.date)}
            </p>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          <SegmentedControl
            options={[
              { value: 'USD', label: 'USD' },
              { value: 'ARS', label: 'ARS' }
            ]}
            value={base}
            onChange={(val) => {
              setLoading(true);
              setBase(val);
            }}
          />
        </div>
      </div>

      {/* Avisos y advertencias */}
      {error && <ErrorBox message={error} />}
      {warnings.length > 0 && <WarningBox items={warnings} />}

      {/* Hero de Rendimiento & Liquidez (Jerarquía Asimétrica) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Panel 1: Rendimiento Total (P&L No Realizado) - Métrica Reina (7 columnas) */}
        <div className="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-2xl p-6 flex flex-col justify-between shadow-xl relative overflow-hidden">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                <TrendingUp className="w-4 h-4 text-emerald-400" />
                Rendimiento de Inversión (P&L No Realizado)
              </span>
              {summary.unrealized_return !== null && summary.unrealized_return !== undefined && (
                <span
                  className={`text-xs font-bold font-mono px-2.5 py-1 rounded-full border ${
                    summary.unrealized_pnl >= 0
                      ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                      : 'bg-rose-500/10 text-rose-400 border-rose-500/30'
                  }`}
                >
                  {formatPct(summary.unrealized_return * 100)}
                </span>
              )}
            </div>

            <div className="flex items-baseline gap-3 pt-1">
              <span className={`text-3xl sm:text-4xl font-bold font-mono tracking-tight ${amountColor(summary.unrealized_pnl)}`}>
                {summary.unrealized_pnl !== null && summary.unrealized_pnl !== undefined
                  ? formatMoney(summary.unrealized_pnl, base)
                  : '—'}
              </span>
            </div>

            <p className="text-xs text-slate-400">
              Sobre un capital invertido a costo histórico de{' '}
              <span className="font-mono text-slate-200 font-medium">
                {summary.cost !== null ? formatMoney(summary.cost, base) : '—'}
              </span>
            </p>
          </div>

          <div className="mt-5 pt-4 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-400">
            <div className="flex items-center gap-2">
              <span>Posiciones activas:</span>
              <span className="font-mono font-medium text-slate-200">
                {summary.positions_count ?? 0}
              </span>
              <span className="text-slate-600">·</span>
              <span>Valuadas en mercado:</span>
              <span className="font-mono font-medium text-slate-200">
                {summary.positions_value !== null ? formatMoney(summary.positions_value, base) : '—'}
              </span>
            </div>

            {summary.price_missing_count > 0 && (
              <span className="text-amber-400 bg-amber-500/10 border border-amber-500/30 px-2 py-0.5 rounded-lg text-[11px] font-medium">
                {summary.price_missing_count} sin cotización (a costo)
              </span>
            )}
          </div>
        </div>

        {/* Panel 2: Patrimonio Consolidado & Liquidez (5 columnas) */}
        <div className="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-2xl p-6 flex flex-col justify-between shadow-xl">
          <div className="space-y-4">
            <div>
              <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                <PieChart className="w-4 h-4 text-emerald-400" />
                Valor Total de Cartera
              </span>
              <div className="text-2xl sm:text-3xl font-bold font-mono text-white mt-1">
                {summary.total_value !== null && summary.total_value !== undefined
                  ? formatMoney(summary.total_value, base)
                  : '—'}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-400">Liquidez disponible (Cash):</span>
                <span className="font-mono font-semibold text-slate-100">
                  {summary.cash_base !== null ? formatMoney(summary.cash_base, base) : '—'}
                </span>
              </div>
              <div
                className="text-[11px] text-slate-500 truncate"
                title={cashEntries.map(([c, amt]) => formatMoney(amt, c)).join(' · ')}
              >
                {cashEntries.length > 0
                  ? cashEntries.map(([c, amt]) => formatMoney(amt, c)).join(' · ')
                  : 'Sin saldos disponibles'}
              </div>
            </div>
          </div>

          {/* Barra de Asignación Invertido vs Cash */}
          <div className="mt-5 pt-4 border-t border-slate-800/80 space-y-1.5">
            <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
              <span className="text-emerald-400 font-medium">
                {investedPct.toFixed(0)}% Invertido
              </span>
              <span>
                {cashPct.toFixed(0)}% Efectivo
              </span>
            </div>
            <div className="w-full bg-slate-800 h-2 rounded-full overflow-hidden flex">
              <div
                className="bg-emerald-500 h-full transition-all duration-300"
                style={{ width: `${Math.min(100, Math.max(0, investedPct))}%` }}
                title={`Invertido: ${investedPct.toFixed(1)}%`}
              />
              <div
                className="bg-slate-600 h-full transition-all duration-300"
                style={{ width: `${Math.min(100, Math.max(0, cashPct))}%` }}
                title={`Efectivo: ${cashPct.toFixed(1)}%`}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Controles de Vista: Selector de Lentes y Filtros */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 pt-2">
        {/* Selector de Lente */}
        <div className="flex items-center gap-2">
          <SegmentedControl
            options={[
              { value: 'financial', label: 'Lente Financiera (P&L y Tenencia)' },
              { value: 'analysis', label: 'Lente Fundamental (Ratios y Tesis)' }
            ]}
            value={viewMode}
            onChange={setViewMode}
          />
        </div>

        {/* Filtros por Clase y Categoría */}
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={selectedClass}
            onChange={(e) => setSelectedClass(e.target.value)}
            className="bg-slate-800 border border-slate-700 rounded-xl px-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500/50"
          >
            <option value="">Todas las clases</option>
            {ASSET_CLASSES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>

          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            className="bg-slate-800 border border-slate-700 rounded-xl px-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500/50"
          >
            <option value="">Todas las categorías</option>
            {categoryOptions.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Tabla Principal de Posiciones */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
        <div className="overflow-x-auto">
          {processedRows.length === 0 ? (
            <div className="text-center py-16 px-4">
              <p className="text-slate-400 text-sm">
                No hay posiciones que coincidan con los filtros seleccionados.
              </p>
            </div>
          ) : (
            <table className="w-full text-left text-sm text-slate-300">
              <thead className="text-xs uppercase bg-slate-800/60 text-slate-400 border-b border-slate-800">
                <tr>
                  {/* Columna Activo común a ambas lentes */}
                  <th
                    onClick={() => handleSort('ticker')}
                    className="px-4 py-3 font-semibold whitespace-nowrap cursor-pointer hover:text-white transition select-none"
                  >
                    <div className="inline-flex items-center gap-1">
                      <span>Activo</span>
                      {sortKey === 'ticker' && (
                        sortDir === 'asc' ? (
                          <ChevronRight className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5 text-emerald-400" />
                        )
                      )}
                    </div>
                  </th>

                  {/* LENTE FINANCIERA */}
                  {viewMode === 'financial' && (
                    <>
                      {/* % Total Cartera */}
                      <th
                        onClick={() => handleSort('weight')}
                        className="px-4 py-3 font-semibold whitespace-nowrap text-right cursor-pointer hover:text-white transition select-none"
                      >
                        <div className="inline-flex items-center gap-1 justify-end">
                          <span>% Cartera</span>
                          {sortKey === 'weight' && (
                            sortDir === 'asc' ? (
                              <ChevronRight className="w-3.5 h-3.5 text-emerald-400" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5 text-emerald-400" />
                            )
                          )}
                        </div>
                      </th>

                      {/* Tenencia / Cantidad y Costo Promedio */}
                      <th className="px-4 py-3 font-semibold whitespace-nowrap text-right">
                        Tenencia & PPP
                      </th>

                      {/* Cotización Actual */}
                      <th className="px-4 py-3 font-semibold whitespace-nowrap text-right">
                        Precio Mercado
                      </th>

                      {/* Valor de Mercado */}
                      <th
                        onClick={() => handleSort('value')}
                        className="px-4 py-3 font-semibold whitespace-nowrap text-right cursor-pointer hover:text-white transition select-none"
                      >
                        <div className="inline-flex items-center gap-1 justify-end">
                          <span>Valor Mercado</span>
                          {sortKey === 'value' && (
                            sortDir === 'asc' ? (
                              <ChevronRight className="w-3.5 h-3.5 text-emerald-400" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5 text-emerald-400" />
                            )
                          )}
                        </div>
                      </th>

                      {/* P&L No Realizado */}
                      <th
                        onClick={() => handleSort('pnl')}
                        className="px-4 py-3 font-semibold whitespace-nowrap text-right cursor-pointer hover:text-white transition select-none"
                      >
                        <div className="inline-flex items-center gap-1 justify-end">
                          <span>P&L No Realizado</span>
                          {sortKey === 'pnl' && (
                            sortDir === 'asc' ? (
                              <ChevronRight className="w-3.5 h-3.5 text-emerald-400" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5 text-emerald-400" />
                            )
                          )}
                        </div>
                      </th>
                    </>
                  )}

                  {/* LENTE FUNDAMENTAL */}
                  {viewMode === 'analysis' && (
                    <>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap">Call</th>
                      <MarketMetricsHeader
                        sortKey={sortKey}
                        sortDir={sortDir}
                        onSort={handleSort}
                      />
                      <th className="px-4 py-3 font-semibold whitespace-nowrap min-w-[140px]">
                        Tesis
                      </th>
                    </>
                  )}

                  {/* Acciones */}
                  <th className="px-4 py-3 font-semibold whitespace-nowrap text-right w-16">
                    Detalle
                  </th>
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-800/60">
                {processedRows.map((row) => {
                  const weightPct = row.weight !== null && row.weight !== undefined ? row.weight * 100 : null;
                  const price = row.price;

                  return (
                    <tr
                      key={row.asset_id}
                      onClick={() => setSelectedAssetForDrawer(row)}
                      className="cursor-pointer transition hover:bg-slate-800/50 group"
                      title="Hacé clic para ver el desglose por cuenta y detalles"
                    >
                      {/* Activo (Común) */}
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <div className="flex items-center gap-2.5">
                          {row.category && (
                            <span
                              className="inline-block w-2.5 h-2.5 rounded-full shrink-0 shadow-sm"
                              style={{
                                backgroundColor: row.category.color || DEFAULT_CATEGORY_COLOR
                              }}
                              title={row.category.name}
                            />
                          )}
                          <div>
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono font-bold text-slate-100 group-hover:text-emerald-400 transition-colors">
                                {row.ticker}
                              </span>
                              <span className="text-[10px] text-slate-400 bg-slate-800/80 px-1.5 py-0.2 rounded border border-slate-700/60">
                                {assetClassLabel(row.asset_class)}
                              </span>
                            </div>
                            <div className="text-xs text-slate-500 truncate max-w-[180px]" title={row.name}>
                              {row.name}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* COLUMNAS LENTE FINANCIERA */}
                      {viewMode === 'financial' && (
                        <>
                          {/* % Cartera con micro-barra */}
                          <td className="px-4 py-3.5 whitespace-nowrap text-right">
                            <div className="font-mono text-xs font-semibold text-slate-100">
                              {formatPct(weightPct, { signed: false, decimals: 1 })}
                            </div>
                            {weightPct !== null && (
                              <div className="w-16 bg-slate-800 h-1.5 rounded-full overflow-hidden ml-auto mt-1.5">
                                <div
                                  className="bg-emerald-500/80 h-full rounded-full transition-all"
                                  style={{ width: `${Math.min(100, Math.max(0, weightPct))}%` }}
                                />
                              </div>
                            )}
                          </td>

                          {/* Tenencia y PPP */}
                          <td className="px-4 py-3.5 whitespace-nowrap text-right font-mono text-xs">
                            <div className="font-semibold text-slate-200">
                              {formatQuantity(row.quantity)} títulos
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              PPP {row.cost_base !== null && row.cost_base !== undefined ? formatMoney(row.cost_base, base) : '—'}
                            </div>
                          </td>

                          {/* Precio Mercado */}
                          <td className="px-4 py-3.5 whitespace-nowrap text-right font-mono text-xs">
                            {price ? (
                              <div className="text-slate-200 font-medium">
                                {formatMoney(price.price, price.currency)}
                              </div>
                            ) : (
                              <span className="text-slate-500">—</span>
                            )}
                            {row.price_missing && (
                              <div className="text-[10px] font-sans text-amber-300 font-medium">
                                a costo
                              </div>
                            )}
                          </td>

                          {/* Valor Mercado */}
                          <td className="px-4 py-3.5 whitespace-nowrap text-right font-mono text-xs font-semibold text-slate-100">
                            {formatMoney(row.value_base, base)}
                          </td>

                          {/* Rendimiento (P&L) */}
                          <td className="px-4 py-3.5 whitespace-nowrap text-right font-mono text-xs">
                            {row.unrealized_pnl_base !== null && row.unrealized_pnl_base !== undefined ? (
                              <div>
                                <div className={`font-bold ${amountColor(row.unrealized_pnl_base)}`}>
                                  {formatMoney(row.unrealized_pnl_base, base)}
                                </div>
                                <div className={`text-[11px] font-semibold ${amountColor(row.unrealized_pnl_base)} mt-0.5`}>
                                  {formatPct(row.unrealized_return * 100)}
                                </div>
                              </div>
                            ) : (
                              <span className="text-slate-500">—</span>
                            )}
                          </td>
                        </>
                      )}

                      {/* COLUMNAS LENTE FUNDAMENTAL */}
                      {viewMode === 'analysis' && (
                        <>
                          <td className="px-4 py-3.5 whitespace-nowrap">
                            <CallBadge myCall={row.my_call} suggestion={row.llm_suggestion} />
                          </td>
                          <MarketMetricsCells fundamentals={row.fundamentals} />
                          <td className="px-4 py-3.5 text-xs text-slate-400 max-w-[200px]">
                            {row.my_thesis ? (
                              <span className="block truncate" title={row.my_thesis}>
                                {row.my_thesis.length > 80 ? `${row.my_thesis.slice(0, 80)}…` : row.my_thesis}
                              </span>
                            ) : (
                              <span className="text-slate-500">—</span>
                            )}
                          </td>
                        </>
                      )}

                      {/* Botón Detalle */}
                      <td className="px-4 py-3.5 whitespace-nowrap text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedAssetForDrawer(row);
                          }}
                          className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800 transition"
                          title="Abrir panel de detalle"
                        >
                          <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-emerald-400 transition-colors" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Disclaimer de IA si alguna fila tiene sugerencia */}
      {hasLlmSuggestion && (
        <p className="text-[10px] text-slate-500">
          {LLM_DISCLAIMER}
        </p>
      )}

      {/* Drawer Lateral Deslizante de Posición */}
      <PositionDrawer
        isOpen={Boolean(selectedAssetForDrawer)}
        onClose={() => setSelectedAssetForDrawer(null)}
        row={selectedAssetForDrawer}
        base={base}
        accountTotals={accountTotals}
      />
    </div>
  );
}
