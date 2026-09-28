import React, { useState, useEffect } from 'react';
import { Calculator, Loader2 } from 'lucide-react';
import { rebalanceStrategy } from '../../services/api';
import { formatMoney, normalizeDecimalInput } from '../../utils/format';
import { primaryButtonClass, inputClass, ErrorBox } from './ui';

export default function RebalancePanel({ strategy, base = 'USD', rateType = 'ccl', reloadToken = 0 }) {
  const [contribution, setContribution] = useState('');
  const [allowSells, setAllowSells] = useState(false);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);

  const handleCalculate = async (e) => {
    if (e) e.preventDefault();
    if (!strategy?.id) return;

    setLoading(true);
    setError(null);

    const normContribution = normalizeDecimalInput(contribution);
    const contribNum = normContribution !== '' ? Number(normContribution) : 0;

    try {
      const res = await rebalanceStrategy(strategy.id, {
        contribution: contribNum,
        allow_sells: allowSells,
        base,
        rate_type: rateType
      });

      if (!res?.success) {
        setError(res?.error || 'Ocurrió un error al calcular el rebalanceo.');
        setResult(null);
      } else {
        setResult(res.data);
      }
    } catch (err) {
      setError(err.message || 'Error de conexión al calcular rebalanceo.');
      setResult(null);
    } finally {
      setLoading(false);
    }
  };

  const prevDepsRef = React.useRef({ reloadToken, base, rateType });
  useEffect(() => {
    const prev = prevDepsRef.current;
    if (prev.reloadToken !== reloadToken || prev.base !== base || prev.rateType !== rateType) {
      prevDepsRef.current = { reloadToken, base, rateType };
      setResult(null);
      setError(null);
    }
  }, [reloadToken, base, rateType]);

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
      <div className="flex items-center gap-2">
        <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
          <Calculator className="w-4 h-4" />
        </div>
        <div>
          <h3 className="text-base font-bold text-white">Rebalanceo</h3>
          <p className="text-xs text-slate-400">
            Calculá qué operaciones realizar para acercar tu cartera a los pesos objetivo.
          </p>
        </div>
      </div>

      <form onSubmit={handleCalculate} className="flex flex-wrap items-center gap-3 pt-1">
        {/* Aporte nuevo */}
        <div className="relative w-44">
          <input
            type="text"
            inputMode="decimal"
            placeholder="Aporte nuevo"
            value={contribution}
            onChange={(e) => setContribution(e.target.value)}
            className={`${inputClass} text-xs py-1.5 pr-12 font-mono`}
          />
          <span className="absolute right-3 top-2 text-[11px] text-slate-500 font-semibold pointer-events-none">
            {base}
          </span>
        </div>

        {/* Checkbox Permitir ventas */}
        <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={allowSells}
            onChange={(e) => setAllowSells(e.target.checked)}
            className="rounded bg-slate-800 border-slate-700 text-emerald-500 focus:ring-emerald-500/50"
          />
          <span>Permitir ventas</span>
        </label>

        {/* Botón calcular */}
        <button
          type="submit"
          disabled={loading}
          className={primaryButtonClass}
        >
          {loading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          <span>Calcular</span>
        </button>
      </form>

      {error && <ErrorBox message={error} />}

      {/* Resultados */}
      {result && (
        <div className="space-y-3 pt-2 border-t border-slate-800">
          {result.actions && result.actions.length > 0 ? (
            <div className="space-y-2">
              <h4 className="text-xs font-semibold text-slate-300">
                Sugerencias de rebalanceo:
              </h4>
              <div className="space-y-1.5">
                {result.actions.map((act, i) => {
                  const isClass = act.key && String(act.key).startsWith('type:');
                  const isBuy = act.action === 'buy';

                  return (
                    <div
                      key={i}
                      className="p-2.5 rounded-xl bg-slate-950/60 border border-slate-800 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`px-2 py-0.5 rounded-md font-bold uppercase tracking-wider text-[10px] shrink-0 ${
                            isBuy
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                              : 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                          }`}
                        >
                          {isBuy ? 'Comprar' : 'Vender'}
                        </span>
                        <span className="font-semibold text-white truncate">{act.label}</span>
                        {isClass && (
                          <span className="text-slate-400 italic text-[11px] shrink-0">
                            (elegí activos de esta clase)
                          </span>
                        )}
                      </div>
                      <span className="font-mono font-bold text-slate-200 shrink-0">
                        {formatMoney(act.amount, base)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-400 italic">
              No hace falta rebalancear con estos parámetros.
            </p>
          )}

          {result.unallocated > 0 && (
            <p className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/20 rounded-xl p-2.5">
              Quedan <strong className="font-mono">{formatMoney(result.unallocated, base)}</strong> sin asignar (la cartera ya está en objetivo).
            </p>
          )}
        </div>
      )}
    </div>
  );
}
