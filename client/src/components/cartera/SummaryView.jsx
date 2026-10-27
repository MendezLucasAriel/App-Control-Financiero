import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Loader2, ChevronRight, ChevronDown } from 'lucide-react';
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

export default function SummaryView({ reloadToken = 0 }) {
  const [base, setBase] = useState('USD');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Filtros
  const [selectedClass, setSelectedClass] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('');

  // Ordenamiento
  const [sortKey, setSortKey] = useState('weight');
  const [sortDir, setSortDir] = useState('desc');

  // Filas expandidas
  const [expandedAssetIds, setExpandedAssetIds] = useState(() => new Set());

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

  const toggleExpand = (assetId) => {
    setExpandedAssetIds((prev) => {
      const next = new Set(prev);
      if (next.has(assetId)) {
        next.delete(assetId);
      } else {
        next.add(assetId);
      }
      return next;
    });
  };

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
      } else if (sortKey === 'platform') {
        valA = a.positions?.map((p) => p.account_name).join(', ') || '';
        valB = b.positions?.map((p) => p.account_name).join(', ') || '';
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

  return (
    <div className="space-y-6">
      {/* Encabezado: Selector de moneda base y cotización */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-white">Resumen de Cartera</h2>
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

      {/* 4 Tarjetas de resumen consolidado */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Tarjeta 1: Valor total */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5">
          <div className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1">
            Valor total
          </div>
          <div className="text-2xl font-bold font-mono text-white">
            {summary.total_value !== null && summary.total_value !== undefined
              ? formatMoney(summary.total_value, base)
              : '—'}
          </div>
          <div className="text-xs text-slate-500 mt-2">
            Posiciones {summary.positions_value !== null ? formatMoney(summary.positions_value, base) : '—'} · Cash {summary.cash_base !== null ? formatMoney(summary.cash_base, base) : '—'}
          </div>
        </div>

        {/* Tarjeta 2: P&L no realizado */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5">
          <div className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1">
            P&L no realizado
          </div>
          <div className="text-2xl font-bold font-mono flex items-baseline gap-2">
            {summary.unrealized_pnl !== null && summary.unrealized_pnl !== undefined ? (
              <>
                <span className={amountColor(summary.unrealized_pnl)}>
                  {formatMoney(summary.unrealized_pnl, base)}
                </span>
                <span className={`text-sm font-semibold ${amountColor(summary.unrealized_pnl)}`}>
                  {formatPct(summary.unrealized_return * 100)}
                </span>
              </>
            ) : (
              <span className="text-slate-500">—</span>
            )}
          </div>
          <div className="text-xs text-slate-500 mt-2">
            Sobre un costo de {summary.cost !== null ? formatMoney(summary.cost, base) : '—'}
          </div>
        </div>

        {/* Tarjeta 3: Cash */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5">
          <div className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1">
            Cash
          </div>
          <div className="text-2xl font-bold font-mono text-white">
            {summary.cash_base !== null && summary.cash_base !== undefined
              ? formatMoney(summary.cash_base, base)
              : '—'}
          </div>
          <div className="text-xs text-slate-500 mt-2 truncate" title={cashEntries.map(([c, amt]) => formatMoney(amt, c)).join(' · ')}>
            {cashEntries.length > 0
              ? `${cashEntries.map(([c, amt]) => formatMoney(amt, c)).join(' · ')} en cuentas Broker y Exchange`
              : 'en cuentas Broker y Exchange'}
          </div>
        </div>

        {/* Tarjeta 4: Posiciones */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5">
          <div className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1">
            Posiciones
          </div>
          <div className="text-2xl font-bold font-mono text-white">
            {summary.positions_count ?? 0}
          </div>
          {summary.price_missing_count > 0 ? (
            <div className="text-xs text-amber-400 font-medium mt-2">
              {summary.price_missing_count} a costo (sin precio)
            </div>
          ) : (
            <div className="text-xs text-slate-500 mt-2">
              En cartera abierta
            </div>
          )}
        </div>
      </div>

      {/* Barra de filtros de la tabla */}
      <div className="flex flex-wrap items-center gap-3">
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

      {/* Tabla de posiciones */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
        <div className="overflow-x-auto">
          {rows.length === 0 ? (
            <div className="text-center py-12 px-4">
              <p className="text-slate-400 text-sm">
                Todavía no tenés posiciones. Cargalas en «Operaciones» o importalas de IBKR.
              </p>
            </div>
          ) : (
            <table className="w-full text-left text-sm text-slate-300">
              <thead className="text-xs uppercase bg-slate-800/60 text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="w-8 px-3 py-3" />
                  <th className="px-4 py-3 font-semibold whitespace-nowrap">Activo</th>
                  
                  {/* % Total */}
                  <th
                    onClick={() => handleSort('weight')}
                    className="px-4 py-3 font-semibold whitespace-nowrap text-right cursor-pointer hover:text-white transition select-none"
                  >
                    <div className="inline-flex items-center gap-1 justify-end">
                      <span>% Total</span>
                      {sortKey === 'weight' && (
                        sortDir === 'asc' ? (
                          <ChevronRight className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5 text-emerald-400" />
                        )
                      )}
                    </div>
                  </th>

                  {/* % Plataforma */}
                  <th
                    onClick={() => handleSort('platform')}
                    className="px-4 py-3 font-semibold whitespace-nowrap text-left cursor-pointer hover:text-white transition select-none"
                  >
                    <div className="inline-flex items-center gap-1 justify-start">
                      <span>% Plataforma</span>
                      {sortKey === 'platform' && (
                        sortDir === 'asc' ? (
                          <ChevronRight className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5 text-emerald-400" />
                        )
                      )}
                    </div>
                  </th>

                  {/* Valor */}
                  <th
                    onClick={() => handleSort('value')}
                    className="px-4 py-3 font-semibold whitespace-nowrap text-right cursor-pointer hover:text-white transition select-none"
                  >
                    <div className="inline-flex items-center gap-1 justify-end">
                      <span>Valor</span>
                      {sortKey === 'value' && (
                        sortDir === 'asc' ? (
                          <ChevronRight className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5 text-emerald-400" />
                        )
                      )}
                    </div>
                  </th>

                  {/* P&L */}
                  <th
                    onClick={() => handleSort('pnl')}
                    className="px-4 py-3 font-semibold whitespace-nowrap text-right cursor-pointer hover:text-white transition select-none"
                  >
                    <div className="inline-flex items-center gap-1 justify-end">
                      <span>P&L</span>
                      {sortKey === 'pnl' && (
                        sortDir === 'asc' ? (
                          <ChevronRight className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5 text-emerald-400" />
                        )
                      )}
                    </div>
                  </th>

                  {/* Call */}
                  <th className="px-4 py-3 font-semibold whitespace-nowrap">Call</th>

                  {/* Métricas compartidas */}
                  <MarketMetricsHeader
                    sortKey={sortKey}
                    sortDir={sortDir}
                    onSort={handleSort}
                  />

                  {/* Lectura */}
                  <th className="px-4 py-3 font-semibold whitespace-nowrap min-w-[140px]">
                    Lectura
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {processedRows.map((row) => {
                  const isExpanded = expandedAssetIds.has(row.asset_id);
                  const platforms = Array.from(new Set(row.positions?.map((p) => p.account_name) || []));
                  const platformLabel = platforms.join(', ') || '—';

                  const weightPct = row.weight !== null && row.weight !== undefined ? row.weight * 100 : null;

                  return (
                    <React.Fragment key={row.asset_id}>
                      <tr className="transition hover:bg-slate-800/40">
                        {/* Botón expandir */}
                        <td className="w-8 px-3 py-3 text-center">
                          <button
                            type="button"
                            onClick={() => toggleExpand(row.asset_id)}
                            className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800 transition"
                            title={isExpanded ? 'Contraer detalle' : 'Expandir detalle por cuenta'}
                          >
                            {isExpanded ? (
                              <ChevronDown className="w-4 h-4 text-emerald-400" />
                            ) : (
                              <ChevronRight className="w-4 h-4" />
                            )}
                          </button>
                        </td>

                        {/* Activo */}
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="flex items-center gap-2">
                            {row.category && (
                              <span
                                className="inline-block w-2.5 h-2.5 rounded-full shrink-0"
                                style={{
                                  backgroundColor: row.category.color || DEFAULT_CATEGORY_COLOR
                                }}
                                title={row.category.name}
                              />
                            )}
                            <div>
                              <div className="font-mono font-bold text-slate-100">
                                {row.ticker}
                              </div>
                              <div className="text-xs text-slate-500 truncate max-w-[160px]" title={row.name}>
                                {row.name} · {assetClassLabel(row.asset_class)}
                              </div>
                            </div>
                          </div>
                        </td>

                        {/* % Total */}
                        <td className="px-4 py-3 whitespace-nowrap text-right">
                          <div className="font-mono text-xs font-semibold text-slate-100">
                            {formatPct(weightPct, { signed: false, decimals: 1 })}
                          </div>
                          {weightPct !== null && (
                            <div className="w-16 bg-slate-800 h-1 rounded overflow-hidden ml-auto mt-1">
                              <div
                                className="bg-emerald-500/60 h-1 rounded"
                                style={{ width: `${Math.min(100, Math.max(0, weightPct))}%` }}
                              />
                            </div>
                          )}
                        </td>

                        {/* % Plataforma (en agrupada muestra el broker o exchange) */}
                        <td className="px-4 py-3 whitespace-nowrap text-xs text-slate-300">
                          {platformLabel}
                        </td>

                        {/* Valor */}
                        <td className="px-4 py-3 whitespace-nowrap text-right font-mono text-xs font-medium text-slate-100">
                          {formatMoney(row.value_base, base)}
                          {row.price_missing && (
                            <span className="ml-1.5 text-[10px] font-sans text-amber-300 font-medium">
                              a costo
                            </span>
                          )}
                        </td>

                        {/* P&L */}
                        <td className="px-4 py-3 whitespace-nowrap text-right font-mono text-xs">
                          {row.unrealized_pnl_base !== null && row.unrealized_pnl_base !== undefined ? (
                            <div>
                              <div className={amountColor(row.unrealized_pnl_base)}>
                                {formatMoney(row.unrealized_pnl_base, base)}
                              </div>
                              <div className={`text-[10px] ${amountColor(row.unrealized_pnl_base)}`}>
                                {formatPct(row.unrealized_return * 100)}
                              </div>
                            </div>
                          ) : (
                            <span className="text-slate-500">—</span>
                          )}
                        </td>

                        {/* Call */}
                        <td className="px-4 py-3 whitespace-nowrap">
                          <CallBadge myCall={row.my_call} suggestion={row.llm_suggestion} />
                        </td>

                        {/* 7 Celdas de Métricas Compartidas */}
                        <MarketMetricsCells fundamentals={row.fundamentals} />

                        {/* Lectura */}
                        <td className="px-4 py-3 text-xs text-slate-400 max-w-[200px]">
                          {row.my_thesis ? (
                            <span className="block truncate" title={row.my_thesis}>
                              {row.my_thesis.length > 80 ? `${row.my_thesis.slice(0, 80)}…` : row.my_thesis}
                            </span>
                          ) : (
                            <span className="text-slate-500">—</span>
                          )}
                        </td>
                      </tr>

                      {/* Subtabla expandida por cuenta */}
                      {isExpanded && (
                        <tr className="bg-slate-950/60 border-t border-b border-slate-800">
                          <td colSpan={15} className="p-4 pl-12">
                            <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-3 overflow-x-auto">
                              <table className="w-full text-left text-xs text-slate-300">
                                <thead className="text-[10px] uppercase bg-slate-950/70 text-slate-400 border-b border-slate-800">
                                  <tr>
                                    <th className="px-3 py-2 font-semibold">Cuenta</th>
                                    <th className="px-3 py-2 font-semibold">Cotización</th>
                                    <th className="px-3 py-2 font-semibold text-right">Cantidad</th>
                                    <th className="px-3 py-2 font-semibold text-right">PPP</th>
                                    <th className="px-3 py-2 font-semibold text-right">% en esta Cuenta</th>
                                    <th className="px-3 py-2 font-semibold text-right">Costo</th>
                                    <th className="px-3 py-2 font-semibold text-right">Valor</th>
                                    <th className="px-3 py-2 font-semibold text-right">P&L</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-800/40">
                                  {(row.positions || []).map((pos, pIdx) => {
                                    const accTotal = accountTotals.get(pos.account_id) || 0;
                                    const posVal = pos.value !== null && pos.value !== undefined ? pos.value : pos.cost_basis;
                                    const platformWeight = accTotal > 0 && posVal !== null ? posVal / accTotal : null;

                                    return (
                                      <tr key={pIdx} className="hover:bg-slate-800/20">
                                        <td className="px-3 py-2 font-medium text-slate-200">
                                          {pos.account_name}
                                        </td>
                                        <td className="px-3 py-2 font-mono text-slate-400">
                                          {pos.ticker} · {pos.currency}
                                        </td>
                                        <td className="px-3 py-2 text-right font-mono">
                                          {formatQuantity(pos.quantity)}
                                        </td>
                                        <td className="px-3 py-2 text-right font-mono">
                                          {pos.avg_price !== null ? formatMoney(pos.avg_price, pos.currency) : '—'}
                                        </td>
                                        <td className="px-3 py-2 text-right font-mono">
                                          {platformWeight !== null ? formatPct(platformWeight * 100, { signed: false, decimals: 1 }) : '—'}
                                        </td>
                                        <td className="px-3 py-2 text-right font-mono">
                                          {formatMoney(pos.cost_basis, pos.currency)}
                                        </td>
                                        <td className="px-3 py-2 text-right font-mono">
                                          {formatMoney(pos.value, pos.currency)}
                                          {pos.price_missing && (
                                            <span className="ml-1 text-[10px] text-amber-300">a costo</span>
                                          )}
                                        </td>
                                        <td className="px-3 py-2 text-right font-mono">
                                          {pos.unrealized_pnl !== null ? (
                                            <span className={amountColor(pos.unrealized_pnl)}>
                                              {formatMoney(pos.unrealized_pnl, pos.currency)}
                                            </span>
                                          ) : (
                                            <span className="text-slate-500">—</span>
                                          )}
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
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
    </div>
  );
}
