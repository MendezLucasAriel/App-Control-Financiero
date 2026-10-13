import React from 'react';
import { Coffee, Plus } from 'lucide-react';
import { formatMoney } from '../utils/format';

export default function AntExpenseRadar({ antMetrics, currency = 'ARS', onOpenAntModal }) {
  if (!antMetrics) return null;

  const { total = 0, count = 0, daily_average = 0, projected_monthly = 0, percentage_of_expenses = 0, breakdown = [] } = antMetrics;

  return (
    <div className="p-6 rounded-2xl bg-gradient-to-br from-amber-950/30 via-slate-900 to-slate-900 border border-amber-500/30 shadow-xl relative overflow-hidden">
      {/* Decorative Glow */}
      <div className="absolute top-0 right-0 w-64 h-64 bg-amber-500/5 rounded-full blur-3xl pointer-events-none" />

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-800/80">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-500/20 text-amber-400 border border-amber-500/30 flex items-center justify-center shadow-md">
            <Coffee className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="font-bold text-base text-white">Radar de Gastos Hormiga</h3>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40">
                Fuga Silenciosa
              </span>
            </div>
            <p className="text-xs text-slate-400">
              Seguimiento de cafés, kioscos, propinas y compras chicas del día a día
            </p>
          </div>
        </div>

        <button
          onClick={onOpenAntModal}
          className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs transition shadow-md shadow-amber-500/20 flex items-center gap-1.5 self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          <span>Cargar Gasto Hormiga</span>
        </button>
      </div>

      {/* Metrics Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 py-4">
        <div className="p-3.5 rounded-xl bg-slate-800/50 border border-slate-700/60">
          <p className="text-[11px] font-semibold text-slate-400">Total Gastado este Mes</p>
          <p className="text-xl font-bold text-amber-300 mt-1">{formatMoney(total, currency)}</p>
          <p className="text-[10px] text-slate-400 mt-0.5">{count} micro-compras registradas</p>
        </div>

        <div className="p-3.5 rounded-xl bg-slate-800/50 border border-slate-700/60">
          <p className="text-[11px] font-semibold text-slate-400">Gasto Promedio Diario</p>
          <p className="text-xl font-bold text-white mt-1">{formatMoney(daily_average, currency)}/día</p>
          <p className="text-[10px] text-slate-400 mt-0.5">en compras al paso</p>
        </div>

        <div className="p-3.5 rounded-xl bg-slate-800/50 border border-slate-700/60">
          <p className="text-[11px] font-semibold text-slate-400">Proyección a Fin de Mes</p>
          <p className="text-xl font-bold text-orange-400 mt-1">{formatMoney(projected_monthly, currency)}</p>
          <p className="text-[10px] text-slate-400 mt-0.5">si mantienes el ritmo actual</p>
        </div>

        <div className="p-3.5 rounded-xl bg-slate-800/50 border border-slate-700/60">
          <p className="text-[11px] font-semibold text-slate-400">Impacto en tus Gastos</p>
          <p className="text-xl font-bold text-white mt-1">{percentage_of_expenses}%</p>
          <p className="text-[10px] text-slate-400 mt-0.5">de tus egresos totales</p>
        </div>
      </div>

      {/* Breakdown Badges */}
      {breakdown && breakdown.length > 0 && (
        <div className="pt-2">
          <p className="text-xs font-semibold text-slate-400 mb-2">
            Desglose de fugas más frecuentes:
          </p>
          <div className="flex flex-wrap gap-2">
            {breakdown.map((item, idx) => (
              <div
                key={idx}
                className="px-3 py-1.5 rounded-xl bg-slate-800/80 border border-slate-700 text-xs flex items-center gap-2"
              >
                <span className="text-slate-300 font-medium">{item.name}</span>
                <span className="font-bold text-amber-400">{formatMoney(item.value, currency)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
