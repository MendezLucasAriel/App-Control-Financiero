import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Loader2,
  ChevronDown,
  ChevronRight,
  Landmark,
  Layers,
  BarChart3,
  X
} from 'lucide-react';
import {
  SegmentedControl,
  WarningBox,
  ErrorBox,
  amountColor
} from '../common/ui';
import { formatMoney, formatPct, formatQuantity } from '../../utils/format';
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

// Clasificación de grupos macro de inversión
const INVESTMENT_GROUPS = [
  {
    id: 'variable',
    title: 'Renta Variable',
    subtitle: 'Acciones, ETFs y CEDEARs',
    classes: ['stock', 'etf', 'cedear'],
    badgeClass: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
  },
  {
    id: 'crypto',
    title: 'Criptoactivos',
    subtitle: 'Tokens y Criptomonedas',
    classes: ['crypto'],
    badgeClass: 'bg-indigo-500/10 text-indigo-400 border-indigo-500/30'
  },
  {
    id: 'fixed',
    title: 'Renta Fija',
    subtitle: 'Bonos soberanos y Obligaciones Negociables',
    classes: ['bond'],
    badgeClass: 'bg-cyan-500/10 text-cyan-400 border-cyan-500/30'
  },
  {
    id: 'other',
    title: 'Otros Instrumentos',
    subtitle: 'Fondos comunes y alternativos',
    classes: ['fund', 'other'],
    badgeClass: 'bg-amber-500/10 text-amber-400 border-amber-500/30'
  }
];

export default function PositionsView({ reloadToken = 0 }) {
  const [base, setBase] = useState('USD');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Lente: 'financial' (P&L y tenencia) o 'analysis' (ratios y fundamentales)
  const [viewMode, setViewMode] = useState('financial');

  // Filtros
  const [searchTerm, setSearchTerm] = useState('');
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
        setError(res.error || 'Error al cargar las posiciones de cartera.');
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

  // Calcular valor total por cuenta para el peso relativo en la subtabla del drawer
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

  // Lista de categorías presentes en las filas
  const categoryOptions = useMemo(() => {
    const map = new Map();
    for (const r of rows) {
      if (r.category?.id) {
        map.set(r.category.id, r.category);
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, 'es'));
  }, [rows]);

  // Filtrado y ordenamiento de filas
  const filteredAndSortedRows = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    let result = rows.filter((r) => {
      if (selectedClass && r.asset_class !== selectedClass) return false;
      if (selectedCategory && String(r.category?.id) !== String(selectedCategory)) return false;
      if (query) {
        const matchesTicker = r.ticker && r.ticker.toLowerCase().includes(query);
        const matchesName = r.name && r.name.toLowerCase().includes(query);
        if (!matchesTicker && !matchesName) return false;
      }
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
  }, [rows, searchTerm, selectedClass, selectedCategory, sortKey, sortDir]);

  // Agrupación visual por tipo de inversión
  const groupedSections = useMemo(() => {
    const groups = INVESTMENT_GROUPS.map((g) => {
      const items = filteredAndSortedRows.filter((r) => g.classes.includes(r.asset_class));
      const totalVal = items.reduce((acc, r) => acc + (r.value_base || 0), 0);
      const totalCost = items.reduce((acc, r) => acc + (r.cost_base || 0), 0);
      const totalPnl = totalVal - totalCost;
      const totalReturn = totalCost > 0 ? totalPnl / totalCost : null;
      const weightSum = items.reduce((acc, r) => acc + (r.weight || 0), 0);

      return {
        ...g,
        items,
        totalVal,
        totalCost,
        totalPnl,
        totalReturn,
        weightSum
      };
    });

    // Identificar activos huérfanos que no coincidan con ningún grupo
    const knownClasses = new Set(INVESTMENT_GROUPS.flatMap((g) => g.classes));
    const unclassified = filteredAndSortedRows.filter((r) => !knownClasses.has(r.asset_class));
    if (unclassified.length > 0) {
      const totalVal = unclassified.reduce((acc, r) => acc + (r.value_base || 0), 0);
      const totalCost = unclassified.reduce((acc, r) => acc + (r.cost_base || 0), 0);
      const totalPnl = totalVal - totalCost;
      const totalReturn = totalCost > 0 ? totalPnl / totalCost : null;
      const weightSum = unclassified.reduce((acc, r) => acc + (r.weight || 0), 0);
      groups.push({
        id: 'unclassified',
        title: 'Sin Clasificar',
        subtitle: 'Activos sin tipo asignado',
        classes: [],
        badgeClass: 'bg-slate-700/50 text-slate-300 border-slate-600',
        items: unclassified,
        totalVal,
        totalCost,
        totalPnl,
        totalReturn,
        weightSum
      });
    }

    return groups.filter((g) => g.items.length > 0);
  }, [filteredAndSortedRows]);

  if (loading && !data) {
    return (
      <div className="flex items-center justify-center py-24">
        <Loader2 className="w-8 h-8 text-emerald-500 animate-spin" />
      </div>
    );
  }

  const hasLlmSuggestion = rows.some((r) => r.llm_suggestion);

  return (
    <div className="space-y-6">
      {/* Encabezado: Título, Cotización y Moneda Base */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-white tracking-tight">Posiciones en Cartera</h2>
          <p className="text-xs text-slate-400 mt-1">
            Tenencias activas agrupadas por tipo de inversión con detalle de cuentas de custodia.
            {summary.rate ? (
              <span> · Cotización {rateTypeLabel(summary.rate_type)}: {formatMoney(summary.rate.ars_per_usd, 'ARS')} por USD</span>
            ) : null}
          </p>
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

      {/* Avisos */}
      {error && <ErrorBox message={error} />}
      {warnings.length > 0 && <WarningBox items={warnings} />}

      {/* Barra de Filtros, Búsqueda y Lentes */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 shadow-xl space-y-4">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          {/* Selector de Lente */}
          <SegmentedControl
            options={[
              { value: 'financial', label: 'Lente Financiera (P&L y Tenencia)' },
              { value: 'analysis', label: 'Lente Fundamental (Ratios y Tesis)' }
            ]}
            value={viewMode}
            onChange={setViewMode}
          />

          {/* Búsqueda y Filtros dropdowns */}
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Input de Búsqueda */}
            <div className="relative">
              <input
                type="text"
                placeholder="Buscar ticker o nombre..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="bg-slate-800 border border-slate-700 rounded-xl pl-3 pr-8 py-1.5 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/50 w-48 sm:w-56"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Filtro por Clase */}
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

            {/* Filtro por Categoría */}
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

        {/* Resumen rápido de la vista filtrada */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-800/80 text-xs text-slate-400">
          <div className="flex items-center gap-3">
            <span>
              Mostrando <strong className="font-mono text-slate-200">{filteredAndSortedRows.length}</strong> de <strong className="font-mono text-slate-200">{rows.length}</strong> posiciones
            </span>
            {summary.price_missing_count > 0 && (
              <span className="text-amber-400 bg-amber-500/10 border border-amber-500/30 px-2 py-0.5 rounded-lg text-[11px] font-medium">
                {summary.price_missing_count} sin cotización (valuadas a costo)
              </span>
            )}
          </div>
          <div className="flex items-center gap-4 font-mono">
            <span>
              Total Valuado:{' '}
              <strong className="text-white">
                {summary.positions_value !== null ? formatMoney(summary.positions_value, base) : '—'}
              </strong>
            </span>
            <span>
              P&L Total:{' '}
              <strong className={amountColor(summary.unrealized_pnl)}>
                {summary.unrealized_pnl !== null ? formatMoney(summary.unrealized_pnl, base) : '—'}
              </strong>
            </span>
          </div>
        </div>
      </div>

      {/* Lista de Secciones Agrupadas por Tipo de Inversión */}
      {groupedSections.length === 0 ? (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-16 text-center shadow-xl">
          <BarChart3 className="w-8 h-8 text-slate-600 mx-auto mb-3" />
          <p className="text-slate-300 text-sm font-medium">No se encontraron posiciones activas</p>
          <p className="text-slate-500 text-xs mt-1">
            Revisá los filtros aplicados o registrá compras en la pestaña Operaciones.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {groupedSections.map((section) => (
            <div
              key={section.id}
              className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl"
            >
              {/* Cabecera del Grupo con Subtotales */}
              <div className="bg-slate-800/80 px-5 py-3.5 border-b border-slate-800 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className={`text-xs font-semibold px-2.5 py-0.5 rounded-full border ${section.badgeClass}`}>
                    {section.title}
                  </span>
                  <span className="text-xs text-slate-400">
                    {section.subtitle} · {section.items.length} {section.items.length === 1 ? 'posición' : 'posiciones'}
                  </span>
                </div>

                {/* Subtotales del bloque */}
                <div className="flex items-center gap-4 text-xs font-mono">
                  <div className="text-slate-400">
                    Valor:{' '}
                    <span className="font-semibold text-slate-200">
                      {formatMoney(section.totalVal, base)}
                    </span>
                  </div>
                  <span className="text-slate-600">·</span>
                  <div className="text-slate-400">
                    P&L:{' '}
                    <span className={`font-semibold ${amountColor(section.totalPnl)}`}>
                      {formatMoney(section.totalPnl, base)}
                      {section.totalReturn !== null && ` (${formatPct(section.totalReturn * 100)})`}
                    </span>
                  </div>
                  <span className="text-slate-600">·</span>
                  <div className="text-slate-400">
                    Peso:{' '}
                    <span className="font-semibold text-slate-200">
                      {formatPct(section.weightSum * 100, { signed: false, decimals: 1 })}
                    </span>
                  </div>
                </div>
              </div>

              {/* Tabla de Posiciones del Grupo */}
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm text-slate-300">
                  <thead className="text-[11px] uppercase bg-slate-850 text-slate-400 border-b border-slate-800/80">
                    <tr>
                      <th
                        onClick={() => handleSort('ticker')}
                        className="px-4 py-2.5 font-semibold whitespace-nowrap cursor-pointer hover:text-white transition select-none"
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

                      {/* Columna Broker / Cuenta */}
                      <th className="px-4 py-2.5 font-semibold whitespace-nowrap">
                        Broker / Cuenta
                      </th>

                      {viewMode === 'financial' && (
                        <>
                          <th
                            onClick={() => handleSort('weight')}
                            className="px-4 py-2.5 font-semibold whitespace-nowrap text-right cursor-pointer hover:text-white transition select-none"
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

                          <th className="px-4 py-2.5 font-semibold whitespace-nowrap text-right">
                            Tenencia & PPP
                          </th>

                          <th className="px-4 py-2.5 font-semibold whitespace-nowrap text-right">
                            Precio Mercado
                          </th>

                          <th
                            onClick={() => handleSort('value')}
                            className="px-4 py-2.5 font-semibold whitespace-nowrap text-right cursor-pointer hover:text-white transition select-none"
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

                          <th
                            onClick={() => handleSort('pnl')}
                            className="px-4 py-2.5 font-semibold whitespace-nowrap text-right cursor-pointer hover:text-white transition select-none"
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

                      {viewMode === 'analysis' && (
                        <>
                          <th className="px-4 py-2.5 font-semibold whitespace-nowrap">Call</th>
                          <MarketMetricsHeader
                            sortKey={sortKey}
                            sortDir={sortDir}
                            onSort={handleSort}
                          />
                          <th className="px-4 py-2.5 font-semibold whitespace-nowrap min-w-[140px]">
                            Tesis
                          </th>
                        </>
                      )}

                      <th className="px-4 py-2.5 font-semibold whitespace-nowrap text-right w-12">
                        Ver
                      </th>
                    </tr>
                  </thead>

                  <tbody className="divide-y divide-slate-800/60">
                    {section.items.map((row) => {
                      const weightPct = row.weight !== null && row.weight !== undefined ? row.weight * 100 : null;
                      const price = row.price;
                      const positions = row.positions || [];

                      return (
                        <tr
                          key={row.asset_id}
                          onClick={() => setSelectedAssetForDrawer(row)}
                          className="cursor-pointer transition hover:bg-slate-800/50 group"
                          title="Hacé clic para ver el desglose por cuenta y detalles"
                        >
                          {/* Activo */}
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

                          {/* Broker / Cuenta (Badge directo en la fila) */}
                          <td className="px-4 py-3.5 whitespace-nowrap">
                            {positions.length === 1 ? (
                              <span className="inline-flex items-center gap-1 text-[11px] font-medium bg-slate-800 text-slate-300 px-2 py-0.5 rounded border border-slate-700/80">
                                <Landmark className="w-3 h-3 text-slate-400 shrink-0" />
                                <span className="truncate max-w-[120px]" title={positions[0].account_name}>
                                  {positions[0].account_name}
                                </span>
                              </span>
                            ) : positions.length > 1 ? (
                              <span
                                className="inline-flex items-center gap-1 text-[11px] font-medium bg-indigo-950/60 text-indigo-300 px-2 py-0.5 rounded border border-indigo-800/80"
                                title={positions.map((p) => p.account_name).join(', ')}
                              >
                                <Layers className="w-3 h-3 text-indigo-400 shrink-0" />
                                <span>{positions.length} cuentas</span>
                              </span>
                            ) : (
                              <span className="text-slate-500 text-xs">—</span>
                            )}
                          </td>

                          {/* LENTE FINANCIERA */}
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

                          {/* LENTE FUNDAMENTAL */}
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
              </div>
            </div>
          ))}
        </div>
      )}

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
