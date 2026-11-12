import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Loader2,
  TrendingUp,
  PieChart as PieChartIcon,
  Landmark,
  Layers,
  ArrowUpRight,
  Wallet
} from 'lucide-react';
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Tooltip
} from 'recharts';
import {
  SegmentedControl,
  WarningBox,
  ErrorBox,
  amountColor
} from '../common/ui';
import { formatMoney, formatPct, formatDate } from '../../utils/format';
import {
  DEFAULT_CATEGORY_COLOR,
  assetClassLabel
} from './labels';
import { rateTypeLabel } from '../accounts/labels';
import { fetchCarteraPortfolio } from '../../services/api';
import PositionDrawer from './PositionDrawer';

// Tooltip estilizado para gráficos Recharts en tema oscuro
function CustomChartTooltip({ active, payload, base }) {
  if (!active || !payload || !payload.length) return null;
  const item = payload[0].payload;
  return (
    <div className="bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2.5 shadow-2xl text-xs z-20">
      <div className="flex items-center gap-2 mb-1">
        <span
          className="w-2.5 h-2.5 rounded-full shrink-0"
          style={{ backgroundColor: item.color }}
        />
        <span className="font-semibold text-white">{item.name}</span>
      </div>
      <div className="flex items-center justify-between gap-4 font-mono text-slate-300">
        <span>{formatMoney(item.value, base)}</span>
        <span className="text-emerald-400 font-semibold">{item.pct?.toFixed(1)}%</span>
      </div>
    </div>
  );
}

export default function SummaryView({ reloadToken = 0 }) {
  const [base, setBase] = useState('USD');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Drawer de detalle para abrir al tocar un activo del Top 5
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

  const summary = data?.summary || {};
  const rows = useMemo(() => data?.rows || [], [data?.rows]);
  const warnings = data?.warnings || [];

  // Totales por cuenta para PositionDrawer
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

  // Desglose de Cash
  const cashEntries = summary.cash
    ? Object.entries(summary.cash).filter(([, amt]) => amt !== 0)
    : [];

  // Ponderaciones macro Invertido vs Cash
  const totalVal = summary.total_value || 0;
  const positionsVal = summary.positions_value || 0;
  const cashVal = summary.cash_base || 0;
  const investedPct = totalVal > 0 ? (positionsVal / totalVal) * 100 : 0;
  const cashPct = totalVal > 0 ? (cashVal / totalVal) * 100 : 0;

  // 1. Asignación por Tipo de Inversión (Donut Chart)
  const typeAllocation = useMemo(() => {
    const groups = {
      'Renta Variable': { value: 0, color: '#10b981' },
      'Criptoactivos': { value: 0, color: '#6366f1' },
      'Renta Fija': { value: 0, color: '#06b6d4' },
      'Otros Instrumentos': { value: 0, color: '#f59e0b' }
    };

    for (const r of rows) {
      const val = r.value_base || 0;
      if (['stock', 'etf', 'cedear'].includes(r.asset_class)) {
        groups['Renta Variable'].value += val;
      } else if (r.asset_class === 'crypto') {
        groups['Criptoactivos'].value += val;
      } else if (r.asset_class === 'bond') {
        groups['Renta Fija'].value += val;
      } else {
        groups['Otros Instrumentos'].value += val;
      }
    }

    const list = [
      { name: 'Renta Variable', value: groups['Renta Variable'].value, color: groups['Renta Variable'].color },
      { name: 'Criptoactivos', value: groups['Criptoactivos'].value, color: groups['Criptoactivos'].color },
      { name: 'Renta Fija', value: groups['Renta Fija'].value, color: groups['Renta Fija'].color },
      { name: 'Otros Instrumentos', value: groups['Otros Instrumentos'].value, color: groups['Otros Instrumentos'].color },
      { name: 'Efectivo (Cash)', value: cashVal, color: '#64748b' }
    ].filter((item) => item.value > 0);

    const sumTotal = totalVal > 0 ? totalVal : list.reduce((a, b) => a + b.value, 0);
    return list.map((item) => ({
      ...item,
      pct: sumTotal > 0 ? (item.value / sumTotal) * 100 : 0
    }));
  }, [rows, cashVal, totalVal]);

  // 2. Asignación por Broker / Custodio (Donut Chart)
  const brokerAllocation = useMemo(() => {
    const map = new Map();
    for (const r of rows) {
      for (const p of r.positions || []) {
        const accName = p.account_name || 'Cuenta General';
        const val = p.value !== null && p.value !== undefined ? p.value : (p.cost_basis || 0);
        map.set(accName, (map.get(accName) || 0) + val);
      }
    }

    const BROKER_PALETTE = [
      '#3b82f6', '#10b981', '#8b5cf6', '#f59e0b',
      '#ec4899', '#06b6d4', '#14b8a6', '#f97316'
    ];

    const list = Array.from(map.entries())
      .map(([name, value], i) => ({
        name,
        value,
        color: BROKER_PALETTE[i % BROKER_PALETTE.length]
      }))
      .sort((a, b) => b.value - a.value);

    const sumBrokers = list.reduce((a, b) => a + b.value, 0);
    return list.map((item) => ({
      ...item,
      pct: sumBrokers > 0 ? (item.value / sumBrokers) * 100 : 0
    }));
  }, [rows]);

  // 3. Top 5 Holdings de Concentración
  const topHoldings = useMemo(() => {
    return [...rows]
      .sort((a, b) => (b.value_base || 0) - (a.value_base || 0))
      .slice(0, 5);
  }, [rows]);

  if (loading && !data) {
    return (
      <div className="flex items-center justify-center py-24">
        <Loader2 className="w-8 h-8 text-emerald-500 animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Encabezado: Título y Moneda Base */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-white tracking-tight">Resumen Ejecutivo de Cartera</h2>
          {summary.rate ? (
            <p className="text-xs text-slate-400 mt-1">
              Cotización {rateTypeLabel(summary.rate_type)}: {formatMoney(summary.rate.ars_per_usd, 'ARS')} por USD · {formatDate(summary.rate.date)}
            </p>
          ) : (
            <p className="text-xs text-slate-400 mt-1">
              Visión macro de rendimiento, liquidez y riesgo de concentración.
            </p>
          )}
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
                <PieChartIcon className="w-4 h-4 text-emerald-400" />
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

      {/* Sección Gráfica de Asignación Patrimonial (2 Gráficos en Grid) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Gráfico 1: Asignación por Tipo de Inversión */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl flex flex-col justify-between">
          <div className="flex items-center justify-between pb-4 border-b border-slate-800">
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-emerald-400" />
              <h3 className="font-bold text-sm text-white">Asignación por Tipo de Inversión</h3>
            </div>
            <span className="text-xs text-slate-400 font-mono">
              Total {formatMoney(totalVal, base)}
            </span>
          </div>

          {typeAllocation.length === 0 ? (
            <div className="py-16 text-center text-slate-500 text-xs">
              Sin activos ni liquidez disponible para graficar.
            </div>
          ) : (
            <div className="pt-4 flex flex-col sm:flex-row items-center gap-6">
              {/* Donut Chart */}
              <div className="w-full sm:w-1/2 h-56 relative flex items-center justify-center">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={typeAllocation}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={48}
                      outerRadius={78}
                      paddingAngle={3}
                    >
                      {typeAllocation.map((entry, index) => (
                        <Cell key={`type-cell-${index}`} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip content={<CustomChartTooltip base={base} />} />
                  </PieChart>
                </ResponsiveContainer>
                {/* Centro del Donut */}
                <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-center">
                  <span className="text-[10px] text-slate-500 uppercase tracking-wider font-semibold">
                    Activos
                  </span>
                  <span className="text-sm font-bold font-mono text-white">
                    {summary.positions_count ?? 0}
                  </span>
                </div>
              </div>

              {/* Leyenda Detallada */}
              <div className="w-full sm:w-1/2 space-y-2.5">
                {typeAllocation.map((item) => (
                  <div key={item.name} className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2 truncate">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0 shadow-sm"
                        style={{ backgroundColor: item.color }}
                      />
                      <span className="text-slate-300 truncate">{item.name}</span>
                    </div>
                    <div className="flex items-center gap-2 font-mono shrink-0 pl-2">
                      <span className="text-slate-200 font-medium">
                        {formatMoney(item.value, base)}
                      </span>
                      <span className="text-slate-500 text-[11px] w-12 text-right">
                        {item.pct.toFixed(1)}%
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Gráfico 2: Asignación por Custodio / Broker */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl flex flex-col justify-between">
          <div className="flex items-center justify-between pb-4 border-b border-slate-800">
            <div className="flex items-center gap-2">
              <Landmark className="w-4 h-4 text-sky-400" />
              <h3 className="font-bold text-sm text-white">Custodia por Broker / Cuenta</h3>
            </div>
            <span className="text-xs text-slate-400 font-mono">
              {brokerAllocation.length} {brokerAllocation.length === 1 ? 'cuenta' : 'cuentas'}
            </span>
          </div>

          {brokerAllocation.length === 0 ? (
            <div className="py-16 text-center text-slate-500 text-xs">
              No hay posiciones registradas en cuentas de broker o exchange.
            </div>
          ) : (
            <div className="pt-4 flex flex-col sm:flex-row items-center gap-6">
              {/* Donut Chart */}
              <div className="w-full sm:w-1/2 h-56 relative flex items-center justify-center">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={brokerAllocation}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={48}
                      outerRadius={78}
                      paddingAngle={3}
                    >
                      {brokerAllocation.map((entry, index) => (
                        <Cell key={`broker-cell-${index}`} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip content={<CustomChartTooltip base={base} />} />
                  </PieChart>
                </ResponsiveContainer>
                {/* Centro del Donut */}
                <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-center">
                  <span className="text-[10px] text-slate-500 uppercase tracking-wider font-semibold">
                    Cuentas
                  </span>
                  <span className="text-sm font-bold font-mono text-white">
                    {brokerAllocation.length}
                  </span>
                </div>
              </div>

              {/* Leyenda Detallada */}
              <div className="w-full sm:w-1/2 space-y-2.5">
                {brokerAllocation.map((item) => (
                  <div key={item.name} className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2 truncate">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0 shadow-sm"
                        style={{ backgroundColor: item.color }}
                      />
                      <span className="text-slate-300 truncate" title={item.name}>
                        {item.name}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 font-mono shrink-0 pl-2">
                      <span className="text-slate-200 font-medium">
                        {formatMoney(item.value, base)}
                      </span>
                      <span className="text-slate-500 text-[11px] w-12 text-right">
                        {item.pct.toFixed(1)}%
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Widget de Concentración Patrimonial: Top 5 Holdings */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between pb-4 border-b border-slate-800 gap-2">
          <div>
            <div className="flex items-center gap-2">
              <Wallet className="w-4 h-4 text-emerald-400" />
              <h3 className="font-bold text-sm text-white">Mayor Concentración de Cartera (Top 5 Holdings)</h3>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              Los activos que mayor peso representan sobre tu capital invertido.
            </p>
          </div>
          <span className="text-xs text-slate-400 font-mono">
            Top 5 de {rows.length} posiciones
          </span>
        </div>

        {topHoldings.length === 0 ? (
          <div className="py-12 text-center text-slate-500 text-xs">
            Aún no hay posiciones registradas para calcular la concentración.
          </div>
        ) : (
          <div className="divide-y divide-slate-800/70 pt-2">
            {topHoldings.map((asset, index) => {
              const weightPct = asset.weight !== null && asset.weight !== undefined ? asset.weight * 100 : null;
              return (
                <div
                  key={asset.asset_id}
                  onClick={() => setSelectedAssetForDrawer(asset)}
                  className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-800/40 px-3 rounded-xl transition cursor-pointer group"
                  title="Hacé clic para ver el detalle completo en el panel lateral"
                >
                  {/* Identificación del Activo */}
                  <div className="flex items-center gap-3">
                    <span className="text-xs font-mono font-bold text-slate-500 w-5">
                      #{index + 1}
                    </span>
                    {asset.category && (
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0 shadow-sm"
                        style={{
                          backgroundColor: asset.category.color || DEFAULT_CATEGORY_COLOR
                        }}
                        title={asset.category.name}
                      />
                    )}
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-slate-100 group-hover:text-emerald-400 transition-colors">
                          {asset.ticker}
                        </span>
                        <span className="text-[10px] text-slate-400 bg-slate-800 px-1.5 py-0.2 rounded border border-slate-700/60">
                          {assetClassLabel(asset.asset_class)}
                        </span>
                      </div>
                      <div className="text-xs text-slate-400 truncate max-w-[220px]" title={asset.name}>
                        {asset.name}
                      </div>
                    </div>
                  </div>

                  {/* Métricas: P&L, Valor y % con Micro-barra */}
                  <div className="flex items-center justify-between sm:justify-end gap-6 font-mono text-xs">
                    {/* P&L */}
                    <div className="text-right">
                      <div className={`font-semibold ${amountColor(asset.unrealized_pnl_base)}`}>
                        {asset.unrealized_pnl_base !== null ? formatMoney(asset.unrealized_pnl_base, base) : '—'}
                      </div>
                      <div className={`text-[11px] ${amountColor(asset.unrealized_pnl_base)}`}>
                        {asset.unrealized_return !== null ? formatPct(asset.unrealized_return * 100) : '—'}
                      </div>
                    </div>

                    {/* Valor Mercado */}
                    <div className="text-right">
                      <div className="font-bold text-slate-100">
                        {formatMoney(asset.value_base, base)}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {formatPct(weightPct, { signed: false, decimals: 1 })} cartera
                      </div>
                    </div>

                    {/* Micro-barra de peso */}
                    <div className="w-16 hidden md:block">
                      <div className="w-full bg-slate-800 h-1.5 rounded-full overflow-hidden">
                        <div
                          className="bg-emerald-500 h-full rounded-full transition-all"
                          style={{ width: `${Math.min(100, Math.max(0, weightPct || 0))}%` }}
                        />
                      </div>
                    </div>

                    {/* Icono de flecha */}
                    <ArrowUpRight className="w-4 h-4 text-slate-500 group-hover:text-emerald-400 transition-colors" />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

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
