import React, { useState, useEffect } from 'react';
import { 
  History, 
  Plus, 
  ArrowDownLeft, 
  ArrowUpRight, 
  AlertTriangle, 
  Check, 
  Loader2 
} from 'lucide-react';
import { ModalShell, secondaryButtonClass } from '../../common/ui';
import { fetchSavingsGoal } from '../../../services/api';
import { formatMoney, formatDate } from '../../../utils/format';

export default function GoalHistoryModal({ isOpen, onClose, goal }) {
  const [movements, setMovements] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const goalCurrency = goal?.currency || 'ARS';

  useEffect(() => {
    if (!isOpen || !goal) return;

    setLoading(true);
    setError(null);

    fetchSavingsGoal(goal.id)
      .then((res) => {
        if (res && res.success && res.data) {
          setMovements(res.data.movements || []);
        } else {
          setMovements(goal.movements || []);
        }
      })
      .catch((err) => {
        setError(err.message);
        setMovements(goal.movements || []);
      })
      .finally(() => {
        setLoading(false);
      });
  }, [isOpen, goal]);

  if (!isOpen || !goal) return null;

  const getMovementBadge = (kind) => {
    switch (kind) {
      case 'contribute':
        return {
          label: 'Aporte',
          className: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
          icon: Plus
        };
      case 'withdraw':
        return {
          label: 'Retiro',
          className: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
          icon: ArrowUpRight
        };
      case 'spend':
        return {
          label: 'Gasto',
          className: 'bg-indigo-500/15 text-indigo-400 border-indigo-500/30',
          icon: ArrowDownLeft
        };
      case 'auto_deduct':
        return {
          label: 'Deducción Autom.',
          className: 'bg-rose-500/15 text-rose-400 border-rose-500/30',
          icon: AlertTriangle
        };
      case 'cancel_release':
        return {
          label: 'Liberación Cancelación',
          className: 'bg-slate-700/50 text-slate-300 border-slate-600',
          icon: Check
        };
      case 'refund':
        return {
          label: 'Reembolso',
          className: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
          icon: Check
        };
      default:
        return {
          label: kind,
          className: 'bg-slate-800 text-slate-300 border-slate-700',
          icon: null
        };
    }
  };

  return (
    <ModalShell
      title={`Historial de Movimientos · ${goal.name}`}
      onClose={onClose}
      maxWidth="max-w-2xl"
    >
      <div className="space-y-4">
        {/* Goal Quick Summary */}
        <div className="bg-slate-800/40 p-3 rounded-xl border border-slate-800 flex items-center justify-between text-xs">
          <div>
            <span className="text-slate-400 block">Total Ahorrado Acumulado:</span>
            <span className="font-bold text-white text-base">
              {formatMoney(goal.saved_total, goalCurrency)}
            </span>
          </div>
          <div className="text-right">
            <span className="text-slate-400 block">Disponible en Cuentas:</span>
            <span className="font-semibold text-emerald-400 text-sm">
              {formatMoney(goal.reserved_current, goalCurrency)}
            </span>
          </div>
        </div>

        {/* Movements Timeline / List */}
        {loading ? (
          <div className="flex flex-col items-center justify-center p-12 text-slate-400 gap-2">
            <Loader2 className="w-6 h-6 animate-spin text-indigo-400" />
            <span className="text-xs">Cargando movimientos...</span>
          </div>
        ) : error ? (
          <div className="bg-rose-500/10 border border-rose-500/30 text-rose-300 rounded-xl p-3 text-xs">
            {error}
          </div>
        ) : movements.length === 0 ? (
          <div className="bg-slate-800/30 border border-slate-800 rounded-xl p-8 text-center text-xs text-slate-400">
            <History className="w-8 h-8 text-slate-600 mx-auto mb-2" />
            <p>Este objetivo aún no registra movimientos.</p>
          </div>
        ) : (
          <div className="overflow-x-auto max-h-96">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-400">
                  <th className="py-2.5 px-3">Fecha</th>
                  <th className="py-2.5 px-3">Operación</th>
                  <th className="py-2.5 px-3">Cuenta</th>
                  <th className="py-2.5 px-3 text-right">Monto</th>
                  <th className="py-2.5 px-3">Detalle</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {movements.map((m) => {
                  const badge = getMovementBadge(m.kind);
                  const BadgeIcon = badge.icon;
                  const isPositive = m.kind === 'contribute' || m.kind === 'refund';

                  return (
                    <tr key={m.id} className="hover:bg-slate-800/30 transition">
                      <td className="py-2.5 px-3 font-mono text-slate-300 whitespace-nowrap">
                        {formatDate(m.date)}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${badge.className}`}>
                          {BadgeIcon && <BadgeIcon className="w-3 h-3" />}
                          <span>{badge.label}</span>
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-slate-200 font-medium whitespace-nowrap">
                        {m.account_name || `Cuenta #${m.account_id}`}
                      </td>
                      <td className={`py-2.5 px-3 text-right font-bold whitespace-nowrap ${
                        isPositive ? 'text-emerald-400' : 'text-slate-200'
                      }`}>
                        {isPositive ? '+' : ''}{formatMoney(m.amount, m.currency || goalCurrency)}
                      </td>
                      <td className="py-2.5 px-3 text-slate-400 text-[11px] max-w-xs truncate" title={m.notes || ''}>
                        {m.notes || (
                          m.is_initial ? (
                            <span className="text-indigo-400 font-medium">Aporte inicial</span>
                          ) : m.conversion_id ? (
                            <span className="text-amber-400 font-medium">Conversión FX</span>
                          ) : '—'
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Footer Close */}
        <div className="flex justify-end pt-3 border-t border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className={secondaryButtonClass}
          >
            Cerrar
          </button>
        </div>
      </div>
    </ModalShell>
  );
}
