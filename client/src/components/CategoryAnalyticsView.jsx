import React, { useState, useEffect, useMemo } from 'react';
import {
  PieChart as LucidePieChart,
  Layers,
  ArrowLeft,
  TrendingDown,
  TrendingUp,
  ChevronDown,
  ChevronRight,
  Award,
  BarChart3,
  Info,
  Filter,
  X
} from 'lucide-react';
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Tooltip,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid
} from 'recharts';
import { fetchCategoryDistribution } from '../services/api';
import { formatMoney } from '../utils/format';

const PERIOD_OPTIONS = [
  { id: 'current', label: 'Mes Actual' },
  { id: '3m', label: 'Últimos 3 Meses' },
  { id: '6m', label: 'Últimos 6 Meses' },
  { id: '12m', label: 'Últimos 12 Meses' },
  { id: 'all', label: 'Histórico Total' },
];

const PALETTE = [
  '#6366f1', '#ec4899', '#10b981', '#f59e0b', '#06b6d4',
  '#8b5cf6', '#ef4444', '#14b8a6', '#f97316', '#3b82f6',
  '#84cc16', '#eab308', '#d946ef', '#64748b'
];

export default function CategoryAnalyticsView({ currentMonth, refreshKey }) {
  const [type, setType] = useState('gasto'); // 'gasto' | 'ingreso'
  const [period, setPeriod] = useState('3m');
  const [currency, setCurrency] = useState('ARS'); // 'ARS' | 'USD'
  const [chartMode, setChartMode] = useState('pie_drilldown'); // 'pie_drilldown' | 'sunburst'
  
  const formatCurrency = (val) => formatMoney(val, currency);

  const [loading, setLoading] = useState(true);
  const [data, setData] = useState(null);
  const [selectedCategory, setSelectedCategory] = useState(null);
  const [expandedCategories, setExpandedCategories] = useState({});
  const [isHoveringPie, setIsHoveringPie] = useState(false);

  // Fetch distribution data
  useEffect(() => {
    let isMounted = true;
    async function loadDistribution() {
      setLoading(true);
      try {
        const res = await fetchCategoryDistribution({
          type,
          period,
          month: currentMonth,
          currency
        });
        if (isMounted && res.success) {
          setData(res.data);
          // If the currently drilled category no longer exists in the new period, reset drilldown
          if (selectedCategory) {
            const stillExists = res.data.categories.find(c => c.name === selectedCategory.name);
            setSelectedCategory(stillExists || null);
          }
        }
      } catch (err) {
        console.error('Error fetching distribution analytics:', err);
      } finally {
        if (isMounted) setLoading(false);
      }
    }

    loadDistribution();
    return () => { isMounted = false; };
    // eslint-disable-next-line react/exhaustive-deps -- adding selectedCategory would refetch on every drill-down click
  }, [type, period, currency, currentMonth, refreshKey]);

  const categories = useMemo(() => data?.categories || [], [data]);
  const topSubdivisions = data?.top_subdivisions || [];
  const monthlyTrend = data?.monthly_trend || [];
  const totalAmount = data?.total_amount || 0;

  // Category color map to ensure 100% color consistency between inner & outer rings
  const categoryColorMap = useMemo(() => {
    const map = {};
    categories.forEach((cat, idx) => {
      map[cat.name] = cat.color || PALETTE[idx % PALETTE.length];
    });
    return map;
  }, [categories]);

  // Active category or data for the Pie Chart in drill-down mode
  const pieData = useMemo(() => {
    if (chartMode === 'sunburst') return [];
    if (selectedCategory) {
      // Subcategories of selected category
      return (selectedCategory.subdivisions || []).map((sub, idx) => ({
        ...sub,
        color: PALETTE[idx % PALETTE.length]
      }));
    }
    // All categories
    return categories.map((cat, idx) => ({
      ...cat,
      color: categoryColorMap[cat.name] || PALETTE[idx % PALETTE.length]
    }));
  }, [categories, selectedCategory, chartMode, categoryColorMap]);

  // Sunburst: inner ring (categories) and outer ring (subdivisions)
  const sunburstInner = useMemo(() => {
    if (selectedCategory) {
      return [{
        ...selectedCategory,
        color: categoryColorMap[selectedCategory.name] || PALETTE[0]
      }];
    }
    return categories.map((cat, idx) => ({
      ...cat,
      color: categoryColorMap[cat.name] || PALETTE[idx % PALETTE.length]
    }));
  }, [categories, selectedCategory, categoryColorMap]);

  const sunburstOuter = useMemo(() => {
    if (selectedCategory) {
      const parentColor = categoryColorMap[selectedCategory.name] || PALETTE[0];
      return (selectedCategory.subdivisions || []).map((sub, idx) => ({
        ...sub,
        parent_name: selectedCategory.name,
        color: parentColor,
        sub_index: idx
      }));
    }
    if (!data?.sunburst_outer_slices) return [];
    return data.sunburst_outer_slices.map((slice) => ({
      ...slice,
      color: categoryColorMap[slice.parent_name] || slice.color || '#6366f1'
    }));
  }, [data, selectedCategory, categoryColorMap]);

  const toggleCategoryExpand = (catId) => {
    setExpandedCategories(prev => ({
      ...prev,
      [catId]: !prev[catId]
    }));
  };

  const handleSliceClick = (entry) => {
    if (!selectedCategory) {
      const targetName = entry.parent_name || entry.name;
      const found = categories.find(c => c.name === targetName);
      if (found) {
        setSelectedCategory(found);
        setExpandedCategories(prev => ({ ...prev, [found.id || found.name]: true }));
      }
    }
  };

  return (
    <div className="space-y-6 pb-12">
      {/* Top Header & Navigation Banner */}
      <div className="p-5 sm:p-6 rounded-2xl bg-gradient-to-br from-slate-900 via-slate-900/90 to-indigo-950/40 border border-slate-800 shadow-xl">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div>
            <div className="flex items-center gap-2.5">
              <div className="p-2.5 rounded-xl bg-indigo-500/20 text-indigo-400 border border-indigo-500/30">
                <LucidePieChart className="w-5 h-5" />
              </div>
              <div>
                <h1 className="text-xl sm:text-2xl font-black text-white tracking-tight">
                  Analítica de Distribución y Porcentajes
                </h1>
                <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
                  Visualiza el peso porcentual de cada categoría y subcategoría sobre tu economía total e histórica.
                </p>
              </div>
            </div>
          </div>

          {/* Currency Switcher, Type Switcher & Period Selector */}
          <div className="flex flex-wrap items-center gap-3">
            {/* Currency Selector [ ARS | USD ] */}
            <div className="flex items-center bg-slate-950/80 p-1 rounded-xl border border-slate-800 text-xs font-bold">
              <button
                type="button"
                onClick={() => { setCurrency('ARS'); setSelectedCategory(null); }}
                className={`px-3 py-1.5 rounded-lg transition-all ${
                  currency === 'ARS'
                    ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/30'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                ARS
              </button>
              <button
                type="button"
                onClick={() => { setCurrency('USD'); setSelectedCategory(null); }}
                className={`px-3 py-1.5 rounded-lg transition-all ${
                  currency === 'USD'
                    ? 'bg-emerald-600 text-white shadow-md shadow-emerald-600/30'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                USD
              </button>
            </div>

            {/* Gastos / Ingresos Toggle */}
            <div className="flex items-center bg-slate-950/80 p-1 rounded-xl border border-slate-800 text-xs font-bold">
              <button
                onClick={() => { setType('gasto'); setSelectedCategory(null); }}
                className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg transition-all ${
                  type === 'gasto'
                    ? 'bg-rose-600 text-white shadow-md shadow-rose-600/30'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <TrendingDown className="w-3.5 h-3.5" />
                <span>Gastos</span>
              </button>
              <button
                onClick={() => { setType('ingreso'); setSelectedCategory(null); }}
                className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg transition-all ${
                  type === 'ingreso'
                    ? 'bg-emerald-600 text-white shadow-md shadow-emerald-600/30'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <TrendingUp className="w-3.5 h-3.5" />
                <span>Ingresos</span>
              </button>
            </div>

            {/* Time Horizon Periods */}
            <div className="flex items-center bg-slate-950/80 p-1 rounded-xl border border-slate-800 text-xs">
              {PERIOD_OPTIONS.map(opt => (
                <button
                  key={opt.id}
                  onClick={() => { setPeriod(opt.id); }}
                  className={`px-3 py-1.5 font-semibold rounded-lg transition-all whitespace-nowrap ${
                    period === opt.id
                      ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/30'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/50'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Category Filter Dropdown */}
            <div className="flex items-center gap-1.5 bg-slate-950/80 px-2.5 py-1.5 rounded-xl border border-slate-800 text-xs">
              <Filter className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
              <select
                value={selectedCategory ? selectedCategory.name : 'all'}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === 'all') {
                    setSelectedCategory(null);
                  } else {
                    const found = categories.find(c => c.name === val);
                    setSelectedCategory(found || null);
                    if (found) {
                      setExpandedCategories(prev => ({ ...prev, [found.id || found.name]: true }));
                    }
                  }
                }}
                className="bg-transparent text-white font-semibold focus:outline-none cursor-pointer pr-1 max-w-[150px] sm:max-w-[200px] truncate"
              >
                <option value="all" className="bg-slate-900 text-white">Todas las categorías ({categories.length})</option>
                {categories.map(c => (
                  <option key={c.name} value={c.name} className="bg-slate-900 text-white">
                    {c.name} ({c.percentage_of_total}%)
                  </option>
                ))}
              </select>
              {selectedCategory && (
                <button
                  onClick={() => setSelectedCategory(null)}
                  title="Quitar filtro y ver todas"
                  className="ml-1 p-0.5 rounded-md hover:bg-slate-800 text-slate-400 hover:text-white transition"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* KPI Quick Overview Summary */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-5 pt-5 border-t border-slate-800/80 text-xs">
          <div className="p-3 rounded-xl bg-slate-950/50 border border-slate-800">
            <span className="text-slate-400 block text-[11px]">Total {type === 'gasto' ? 'Gastado' : 'Percibido'} ({data?.period_label})</span>
            <span className={`text-base sm:text-lg font-black block mt-0.5 ${type === 'gasto' ? 'text-rose-400' : 'text-emerald-400'}`}>
              {formatCurrency(totalAmount)}
            </span>
          </div>

          <div className="p-3 rounded-xl bg-slate-950/50 border border-slate-800">
            <span className="text-slate-400 block text-[11px]">Categoría con Mayor Peso</span>
            <div className="mt-0.5 flex items-center justify-between">
              <span className="text-sm font-bold text-white truncate max-w-[120px]">
                {categories[0]?.name || 'N/A'}
              </span>
              {categories[0] && (
                <span className="text-[11px] font-mono font-semibold px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                  {categories[0].percentage_of_total}%
                </span>
              )}
            </div>
          </div>

          <div className="p-3 rounded-xl bg-slate-950/50 border border-slate-800">
            <span className="text-slate-400 block text-[11px]">Subcategoría #1 de Mayor Impacto</span>
            <div className="mt-0.5 flex items-center justify-between">
              <span className="text-sm font-bold text-white truncate max-w-[120px]">
                {topSubdivisions[0]?.name || 'N/A'}
              </span>
              {topSubdivisions[0] && (
                <span className="text-[11px] font-mono font-semibold px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-300 border border-purple-500/30">
                  {topSubdivisions[0].percentage_of_global}%
                </span>
              )}
            </div>
          </div>

          <div className="p-3 rounded-xl bg-slate-950/50 border border-slate-800">
            <span className="text-slate-400 block text-[11px]">Diversidad de Rubros</span>
            <span className="text-sm sm:text-base font-bold text-white block mt-0.5">
              {categories.length} categorías • {data?.transactions_count || 0} movimientos
            </span>
          </div>
        </div>
      </div>

      {/* Main Chart Section & Visualization Mode Switcher */}
      <div className="p-5 sm:p-6 rounded-2xl bg-slate-900 border border-slate-800 shadow-xl">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-800">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base sm:text-lg font-bold text-white">
                {selectedCategory
                  ? `${chartMode === 'sunburst' ? 'Doble Anillo: ' : 'Desglose: '} ${selectedCategory.name}`
                  : chartMode === 'sunburst'
                  ? 'Doble Anillo Concéntrico (Todas las Categorías)'
                  : 'Distribución por Categorías Principales'}
              </h2>
              {selectedCategory && (
                <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                  {selectedCategory.percentage_of_total}% del total
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              {selectedCategory
                ? `Enfocado exclusivamente en ${selectedCategory.name} (${selectedCategory.percentage_of_total}% del total). Mostrando sus ${selectedCategory.subdivisions?.length || 0} subdivisiones en el 100% del gráfico.`
                : chartMode === 'sunburst'
                ? 'Anillo interior: Categorías principales • Anillo exterior: Subcategorías proporcionales. Toca una categoría para enfocarla.'
                : 'Haz clic en cualquier porción para hacer zoom y ver sus subcategorías en detalle.'}
            </p>
          </div>

          {/* Toggle between Standard Drill-Down Pie vs Sunburst Nested Donut & Return button */}
          <div className="flex items-center gap-2">
            {selectedCategory && (
              <button
                onClick={() => setSelectedCategory(null)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600/30 text-indigo-300 hover:bg-indigo-600/50 border border-indigo-500/40 text-xs font-semibold transition"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Ver Todas las Categorías</span>
              </button>
            )}

            <div className="flex items-center bg-slate-950/80 p-1 rounded-xl border border-slate-800 text-xs font-medium">
              <button
                onClick={() => { setChartMode('pie_drilldown'); }}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition ${
                  chartMode === 'pie_drilldown'
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-400 hover:text-white'
                }`}
                title="Gráfico circular con exploración interactiva"
              >
                <LucidePieChart className="w-3.5 h-3.5" />
                <span className="hidden xs:inline">Circular (Drill-Down)</span>
              </button>
              <button
                onClick={() => { setChartMode('sunburst'); setSelectedCategory(null); }}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition ${
                  chartMode === 'sunburst'
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-400 hover:text-white'
                }`}
                title="Doble anillo simultáneo"
              >
                <Layers className="w-3.5 h-3.5" />
                <span className="hidden xs:inline">Doble Anillo (Sunburst)</span>
              </button>
            </div>
          </div>
        </div>

        {/* Chart Canvas */}
        {loading ? (
          <div className="h-80 flex items-center justify-center text-slate-400 text-sm animate-pulse">
            Cargando analítica de distribución...
          </div>
        ) : categories.length === 0 ? (
          <div className="h-80 flex flex-col items-center justify-center text-slate-500 text-sm">
            <Info className="w-8 h-8 mb-2 opacity-50" />
            <p>No se encontraron {type === 'gasto' ? 'gastos' : 'ingresos'} registrados en el período seleccionado.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center pt-4">
            {/* The Donut Chart */}
            <div className="lg:col-span-7 h-80 sm:h-96 w-full relative flex items-center justify-center">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Tooltip
                    content={<CustomTooltip selectedCategory={selectedCategory} chartMode={chartMode} currency={currency} />}
                    wrapperStyle={{ zIndex: 100, pointerEvents: 'none' }}
                  />

                  {chartMode === 'pie_drilldown' ? (
                    <Pie
                      data={pieData}
                      dataKey="total"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={70}
                      outerRadius={125}
                      paddingAngle={3}
                      cursor="pointer"
                      onClick={handleSliceClick}
                      onMouseEnter={() => setIsHoveringPie(true)}
                      onMouseLeave={() => setIsHoveringPie(false)}
                    >
                      {pieData.map((entry, index) => (
                        <Cell
                          key={`cell-${index}`}
                          fill={entry.color}
                          stroke="#0f172a"
                          strokeWidth={2}
                          className="hover:opacity-85 transition-opacity"
                        />
                      ))}
                    </Pie>
                  ) : (
                    <>
                      {/* Sunburst Inner Ring: Categories */}
                      <Pie
                        data={sunburstInner}
                        dataKey="total"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={50}
                        outerRadius={85}
                        paddingAngle={2}
                        stroke="#0f172a"
                        strokeWidth={2}
                        cursor="pointer"
                        onClick={handleSliceClick}
                        onMouseEnter={() => setIsHoveringPie(true)}
                        onMouseLeave={() => setIsHoveringPie(false)}
                      >
                        {sunburstInner.map((entry, index) => (
                          <Cell key={`inner-${index}`} fill={entry.color} />
                        ))}
                      </Pie>

                      {/* Sunburst Outer Ring: Subcategories */}
                      <Pie
                        data={sunburstOuter}
                        dataKey="total"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={95}
                        outerRadius={135}
                        paddingAngle={1}
                        stroke="#0f172a"
                        strokeWidth={1.5}
                        cursor="pointer"
                        onClick={handleSliceClick}
                        onMouseEnter={() => setIsHoveringPie(true)}
                        onMouseLeave={() => setIsHoveringPie(false)}
                      >
                        {sunburstOuter.map((entry, index) => {
                          const opacities = [0.95, 0.75, 0.6, 0.45];
                          const opacity = opacities[(entry.sub_index || 0) % opacities.length];
                          return (
                            <Cell key={`outer-${index}`} fill={entry.color} opacity={opacity} />
                          );
                        })}
                      </Pie>
                    </>
                  )}
                </PieChart>
              </ResponsiveContainer>

              {/* Center Donut Badge / Label - Fades out on hover to avoid any collision with tooltip */}
              <div className={`absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-center px-4 transition-opacity duration-200 z-0 ${isHoveringPie ? 'opacity-0' : 'opacity-100'}`}>
                <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                  {selectedCategory ? selectedCategory.name : 'Total Período'}
                </span>
                <span className="text-xl sm:text-2xl font-black text-white mt-0.5 tracking-tight">
                  {formatCurrency(selectedCategory ? selectedCategory.total : totalAmount)}
                </span>
                {selectedCategory ? (
                  <span className="text-[10px] text-indigo-400 font-bold mt-0.5">
                    {selectedCategory.percentage_of_total}% del total
                  </span>
                ) : (
                  <span className="text-[10px] text-indigo-400 font-medium mt-1 animate-pulse">
                    Toca una categoría ›
                  </span>
                )}
              </div>
            </div>

            {/* Side Legend & Top Breakdown */}
            <div className="lg:col-span-5 space-y-2 max-h-80 sm:max-h-96 overflow-y-auto pr-1">
              <div className="text-xs font-bold text-slate-300 uppercase tracking-wider mb-2 flex items-center justify-between">
                <span>{selectedCategory ? `Subdivisiones de ${selectedCategory.name}` : 'Categorías'}</span>
                {selectedCategory ? (
                  <button
                    onClick={() => setSelectedCategory(null)}
                    className="text-[11px] text-indigo-400 hover:text-indigo-300 font-semibold lowercase"
                  >
                    ← ver todas
                  </button>
                ) : (
                  <span>Monto y %</span>
                )}
              </div>

              {(selectedCategory ? (selectedCategory.subdivisions || []) : categories).map((item, idx) => {
                const color = item.color || PALETTE[idx % PALETTE.length];
                const isSelected = selectedCategory?.name === item.name;

                return (
                  <div
                    key={item.name + idx}
                    onClick={() => {
                      if (!selectedCategory) {
                        setSelectedCategory(item);
                        setExpandedCategories(prev => ({ ...prev, [item.id || item.name]: true }));
                      }
                    }}
                    className={`p-2.5 rounded-xl border transition-all flex items-center justify-between gap-3 text-xs ${
                      !selectedCategory
                        ? 'cursor-pointer hover:bg-slate-800/80 hover:border-indigo-500/40 bg-slate-950/40 border-slate-800/70'
                        : 'bg-slate-950/40 border-slate-800/50'
                    } ${isSelected ? 'border-indigo-500 bg-indigo-950/20' : ''}`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: color }} />
                      <span className="font-semibold text-slate-200 truncate">{item.name}</span>
                    </div>

                    <div className="text-right shrink-0">
                      <span className="font-bold text-white block">{formatCurrency(item.total)}</span>
                      <div className="flex items-center gap-1.5 justify-end text-[10px]">
                        {selectedCategory ? (
                          <>
                            <span className="text-indigo-300 font-medium">
                              {item.percentage_of_parent}% de {selectedCategory.name}
                            </span>
                            <span className="text-slate-500">•</span>
                            <span className="text-slate-400 font-mono">
                              {item.percentage_of_global}% global
                            </span>
                          </>
                        ) : (
                          <span className="text-indigo-400 font-mono font-bold">
                            {item.percentage_of_total}% del total
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Section 1: Detailed Hierarchical Accordion Table (with all 3 percentages) */}
      <div className="p-5 sm:p-6 rounded-2xl bg-slate-900 border border-slate-800 shadow-xl space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-white flex items-center gap-2">
              <span>Desglose Jerárquico Completo: Categorías y Subcategorías</span>
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Haz clic en cualquier categoría para desplegar sus subdivisiones y ver las métricas porcentuales relativas y globales.
            </p>
          </div>
        </div>

        <div className="space-y-2 pt-2">
          {categories.map((cat, idx) => {
            const isExpanded = Boolean(expandedCategories[cat.id || cat.name]);
            const color = cat.color || PALETTE[idx % PALETTE.length];

            return (
              <div
                key={cat.name + idx}
                className="rounded-xl bg-slate-950/60 border border-slate-800 overflow-hidden transition-colors hover:border-slate-700"
              >
                {/* Category Row */}
                <div
                  onClick={() => toggleCategoryExpand(cat.id || cat.name)}
                  className="p-3.5 flex items-center justify-between gap-4 cursor-pointer select-none"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <button className="text-slate-400 hover:text-white">
                      {isExpanded ? <ChevronDown className="w-4 h-4 text-indigo-400" /> : <ChevronRight className="w-4 h-4" />}
                    </button>
                    <span className="w-3.5 h-3.5 rounded-md shrink-0" style={{ backgroundColor: color }} />
                    <div className="min-w-0">
                      <span className="font-bold text-white text-sm block truncate">{cat.name}</span>
                      <span className="text-[11px] text-slate-400">
                        {cat.subdivisions?.length || 0} subdivisiones registradas
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-4 text-right">
                    {/* Visual Progress Bar of Category over Total */}
                    <div className="hidden md:block w-32">
                      <div className="h-1.5 w-full bg-slate-800 rounded-full overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all"
                          style={{ width: `${Math.min(100, cat.percentage_of_total)}%`, backgroundColor: color }}
                        />
                      </div>
                    </div>

                    <div>
                      <span className="font-black text-white text-sm block">{formatCurrency(cat.total)}</span>
                      <span className="text-[11px] font-mono text-indigo-300 font-semibold">
                        {cat.percentage_of_total}% del total
                      </span>
                    </div>
                  </div>
                </div>

                {/* Subcategories Collapsible List */}
                {isExpanded && (
                  <div className="bg-slate-900/80 border-t border-slate-800/80 px-4 py-3 space-y-2">
                    {cat.subdivisions && cat.subdivisions.length > 0 ? (
                      cat.subdivisions.map((sub, sIdx) => (
                        <div
                          key={sub.name + sIdx}
                          className="p-2.5 rounded-lg bg-slate-950/70 border border-slate-800/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                        >
                          <div className="flex items-center gap-2">
                            <span className="w-2 h-2 rounded-full bg-slate-500" />
                            <span className="font-semibold text-slate-200">{sub.name}</span>
                          </div>

                          <div className="flex flex-wrap items-center gap-3 text-right justify-between sm:justify-end">
                            <span className="font-bold text-white">{formatCurrency(sub.total)}</span>

                            {/* Percentage inside Parent */}
                            <span className="px-2 py-0.5 rounded bg-indigo-500/10 text-indigo-300 border border-indigo-500/20 font-mono text-[10px]">
                              {sub.percentage_of_parent}% de {cat.name}
                            </span>

                            {/* Percentage of Global */}
                            <span className="px-2 py-0.5 rounded bg-purple-500/10 text-purple-300 border border-purple-500/20 font-mono text-[10px]">
                              {sub.percentage_of_global}% global
                            </span>
                          </div>
                        </div>
                      ))
                    ) : (
                      <p className="text-xs text-slate-500 italic">No hay subdivisiones registradas para esta categoría.</p>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Section 2: Ranking Top 10 Subcategorías Transversales (Puntos Ciegos) */}
      <div className="p-5 sm:p-6 rounded-2xl bg-slate-900 border border-slate-800 shadow-xl space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-amber-500/15 text-amber-400 border border-amber-500/30">
              <Award className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white">
                Ranking Top 10: Subcategorías de Mayor Impacto
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Las subdivisiones individuales que más dinero se llevan, sin importar su categoría.
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
          {topSubdivisions.map((item, idx) => {
            const isTop3 = idx < 3;
            return (
              <div
                key={item.name + idx}
                className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 text-xs transition-colors ${
                  isTop3
                    ? 'bg-slate-950/80 border-amber-500/30 shadow-sm'
                    : 'bg-slate-950/40 border-slate-800'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className={`w-6 h-6 rounded-lg flex items-center justify-center font-bold font-mono text-xs shrink-0 ${
                      idx === 0
                        ? 'bg-amber-500 text-slate-950 shadow-md shadow-amber-500/30'
                        : idx === 1
                        ? 'bg-slate-300 text-slate-950'
                        : idx === 2
                        ? 'bg-amber-700 text-white'
                        : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    #{idx + 1}
                  </span>

                  <div className="min-w-0">
                    <span className="font-bold text-white text-sm block truncate">{item.name}</span>
                    <span className="text-[10px] text-slate-400 flex items-center gap-1 mt-0.5">
                      <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: item.category_color || '#818cf8' }} />
                      <span className="truncate">{item.category_name}</span>
                    </span>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <span className="font-black text-white text-sm block">{formatCurrency(item.total)}</span>
                  <span className="text-[11px] font-mono text-amber-400 font-bold">
                    {item.percentage_of_global}% del total
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Section 3: Monthly Evolution Trend (Recomendación 3) */}
      {monthlyTrend.length > 1 && (
        <div className="p-5 sm:p-6 rounded-2xl bg-slate-900 border border-slate-800 shadow-xl space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                <BarChart3 className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-base font-bold text-white">
                  Evolución Histórica de {type === 'gasto' ? 'Gastos' : 'Ingresos'} por Mes
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Tendencia mensual del total acumulado a lo largo del período seleccionado.
                </p>
              </div>
            </div>
          </div>

          <div className="h-64 w-full pt-4">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthlyTrend} margin={{ top: 10, right: 10, left: 10, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
                <XAxis dataKey="label" stroke="#64748b" tick={{ fontSize: 11 }} />
                <YAxis
                  stroke="#64748b"
                  tick={{ fontSize: 10 }}
                  tickFormatter={(val) => currency === 'USD' ? `US$${val >= 1000 ? `${Math.round(val / 1000)}k` : val}` : `$${val >= 1000 ? `${Math.round(val / 1000)}k` : val}`}
                />
                <Tooltip
                  formatter={(val) => [formatMoney(val, currency), 'Total']}
                  labelFormatter={(l) => `Mes: ${l}`}
                  contentStyle={{ backgroundColor: '#090d16', borderColor: '#334155', borderRadius: '12px', fontSize: '12px' }}
                />
                <Bar
                  dataKey="total"
                  fill={type === 'gasto' ? '#f43f5e' : '#10b981'}
                  radius={[6, 6, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </div>
  );
}

// Custom Tooltip component for Recharts Pie
function CustomTooltip({ active, payload, selectedCategory, currency = 'ARS' }) {
  if (!active || !payload || !payload.length) return null;
  const item = payload[0].payload;

  return (
    <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-700 shadow-2xl shadow-black text-xs space-y-1.5 pointer-events-none z-50">
      <div className="flex items-center gap-2">
        <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: item.color || '#6366f1' }} />
        <span className="font-bold text-white text-sm">{item.name}</span>
      </div>

      <div className="pt-1 border-t border-slate-800 space-y-1">
        <p className="text-slate-300">
          Monto: <span className="font-black text-white">{formatMoney(item.total, currency)}</span>
        </p>

        {selectedCategory ? (
          <>
            <p className="text-indigo-300">
              Dentro de {selectedCategory.name}: <span className="font-bold font-mono">{item.percentage_of_parent}%</span>
            </p>
            <p className="text-purple-300">
              Sobre el total general: <span className="font-bold font-mono">{item.percentage_of_global}%</span>
            </p>
          </>
        ) : item.percentage_of_parent !== undefined ? (
          <>
            <p className="text-indigo-300">
              Categoría: <span className="font-bold">{item.parent_name}</span>
            </p>
            <p className="text-indigo-300">
              Dentro de categoría: <span className="font-bold font-mono">{item.percentage_of_parent}%</span>
            </p>
            <p className="text-purple-300">
              Sobre total global: <span className="font-bold font-mono">{item.percentage_of_global}%</span>
            </p>
          </>
        ) : (
          <p className="text-indigo-400">
            Impacto global: <span className="font-bold font-mono">{item.percentage_of_total}%</span>
          </p>
        )}
      </div>
    </div>
  );
}
