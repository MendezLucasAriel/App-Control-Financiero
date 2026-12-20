import React, { useState, useEffect } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { 
  ModalShell, 
  Field, 
  ErrorBox, 
  inputClass, 
  secondaryButtonClass 
} from '../../common/ui';
import { cancelSavingsGoal } from '../../../services/api';
import { formatMoney } from '../../../utils/format';

export default function GoalCancelModal({ isOpen, onClose, goal, onSuccess }) {
  const [spentResolution, setSpentResolution] = useState('total_loss');
  const [partialRefunds, setPartialRefunds] = useState({});
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const goalCurrency = goal?.currency || 'ARS';
  const breakdown = goal?.by_account || [];
  const accountsWithReserves = breakdown.filter((a) => a.reserved_amount > 0);
  const accountsWithSpends = breakdown.filter((a) => a.spent_amount > 0);
  const hasSpends = (goal?.spent_total || 0) > 0;

  useEffect(() => {
    if (!isOpen || !goal) return;

    setSpentResolution('total_loss');
    setDate(new Date().toISOString().slice(0, 10));
    setNotes('');
    setError(null);

    // Initialize partial refunds mapping
    const initialPartial = {};
    (goal.by_account || []).forEach((acc) => {
      if (acc.spent_amount > 0) {
        initialPartial[acc.account_id] = '';
      }
    });
    setPartialRefunds(initialPartial);
  }, [isOpen, goal]);

  if (!isOpen || !goal) return null;

  const handlePartialAmountChange = (accountId, val) => {
    setPartialRefunds((prev) => ({
      ...prev,
      [accountId]: val
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);

    const payload = {
      date,
      notes: notes.trim() || null
    };

    if (hasSpends) {
      payload.spent_resolution = spentResolution;
      if (spentResolution === 'partial_refund') {
        const formattedPartial = [];
        for (const acc of accountsWithSpends) {
          const rawAmt = partialRefunds[acc.account_id];
          const numAmt = Number(rawAmt) || 0;
          if (numAmt > acc.spent_amount) {
            setError(
              `El reembolso en ${acc.account_name} (${formatMoney(numAmt, goalCurrency)}) no puede superar los gastos registrados (${formatMoney(acc.spent_amount, goalCurrency)}).`
            );
            return;
          }
          if (numAmt > 0) {
            formattedPartial.push({
              account_id: acc.account_id,
              amount: numAmt
            });
          }
        }
        if (formattedPartial.length === 0) {
          setError('Por favor ingresá al menos un monto de reembolso mayor a cero o elegí otra opción.');
          return;
        }
        payload.partial_refunds = formattedPartial;
      }
    }

    setLoading(true);

    try {
      const res = await cancelSavingsGoal(goal.id, payload);
      if (res && res.success) {
        onSuccess();
        onClose();
      } else {
        setError(res?.error || 'Error al cancelar el objetivo.');
      }
    } catch (err) {
      setError(err.message || 'Error de conexión con el servidor.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <ModalShell
      title={`Cancelar Objetivo "${goal.name}"`}
      onClose={onClose}
      maxWidth="max-w-lg"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && <ErrorBox message={error} />}

        <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-3 text-xs text-amber-300 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <p className="leading-tight">
            Al cancelar este objetivo, los fondos que aún estaban reservados volverán a estar <strong>disponibles automáticamente</strong> en sus cuentas de origen.
          </p>
        </div>

        {/* 1. Automatic release summary */}
        <div className="bg-slate-800/40 rounded-xl p-3.5 border border-slate-700/60">
          <h4 className="text-xs font-bold text-slate-200 mb-2 uppercase tracking-wider">
            Devolución Automática de Reservas Activas
          </h4>
          {accountsWithReserves.length > 0 ? (
            <div className="space-y-1.5 text-xs">
              {accountsWithReserves.map((acc) => (
                <div key={acc.account_id} className="flex items-center justify-between py-1 border-b border-slate-800 last:border-0">
                  <span className="text-slate-300">{acc.account_name}</span>
                  <span className="font-semibold text-emerald-400">
                    +{formatMoney(acc.reserved_amount, goalCurrency)}
                  </span>
                </div>
              ))}
              <div className="flex items-center justify-between pt-2 border-t border-slate-700/80 font-bold">
                <span className="text-slate-200">Total a liberar:</span>
                <span className="text-emerald-400">
                  +{formatMoney(goal.reserved_current, goalCurrency)}
                </span>
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-500 italic">
              Este objetivo no tiene fondos reservados activos para liberar.
            </p>
          )}
        </div>

        {/* 2. Spent money resolution (if spent_total > 0) */}
        {hasSpends && (
          <div className="bg-slate-800/40 rounded-xl p-3.5 border border-slate-700/60 space-y-3">
            <div>
              <h4 className="text-xs font-bold text-slate-200 uppercase tracking-wider">
                Resolución de Dinero Gastado
              </h4>
              <p className="text-xs text-slate-400 mt-0.5">
                Ya habías ejecutado <strong className="text-white">{formatMoney(goal.spent_total, goalCurrency)}</strong> en compras de este objetivo. ¿Qué ocurrió con ese dinero?
              </p>
            </div>

            <div className="space-y-2 text-xs">
              {/* Option 1: Total Loss */}
              <label className="flex items-start gap-2.5 p-2.5 rounded-xl border border-slate-700/60 hover:bg-slate-800/60 cursor-pointer transition">
                <input
                  type="radio"
                  name="spent_resolution"
                  value="total_loss"
                  checked={spentResolution === 'total_loss'}
                  onChange={(e) => setSpentResolution(e.target.value)}
                  className="mt-0.5 text-indigo-600 focus:ring-indigo-500"
                />
                <div>
                  <span className="font-semibold text-slate-200 block">
                    Pérdida total (Sin reembolso)
                  </span>
                  <span className="text-[11px] text-slate-400">
                    Ese dinero ya fue gastado y consumido. Solo se liberan las reservas restantes.
                  </span>
                </div>
              </label>

              {/* Option 2: Full Refund */}
              <label className="flex items-start gap-2.5 p-2.5 rounded-xl border border-slate-700/60 hover:bg-slate-800/60 cursor-pointer transition">
                <input
                  type="radio"
                  name="spent_resolution"
                  value="full_refund"
                  checked={spentResolution === 'full_refund'}
                  onChange={(e) => setSpentResolution(e.target.value)}
                  className="mt-0.5 text-indigo-600 focus:ring-indigo-500"
                />
                <div>
                  <span className="font-semibold text-slate-200 block">
                    Devolución total (Reembolso 100%)
                  </span>
                  <span className="text-[11px] text-slate-400">
                    Me devolvieron todo lo gastado. Se acreditará automáticamente un ingreso de reembolso por {formatMoney(goal.spent_total, goalCurrency)} en las cuentas correspondientes.
                  </span>
                </div>
              </label>

              {/* Option 3: Partial Refund */}
              <label className="flex items-start gap-2.5 p-2.5 rounded-xl border border-slate-700/60 hover:bg-slate-800/60 cursor-pointer transition">
                <input
                  type="radio"
                  name="spent_resolution"
                  value="partial_refund"
                  checked={spentResolution === 'partial_refund'}
                  onChange={(e) => setSpentResolution(e.target.value)}
                  className="mt-0.5 text-indigo-600 focus:ring-indigo-500"
                />
                <div className="w-full">
                  <span className="font-semibold text-slate-200 block">
                    Devolución parcial
                  </span>
                  <span className="text-[11px] text-slate-400 block mb-2">
                    Ingresá cuánto dinero te reembolsaron por cada cuenta.
                  </span>

                  {spentResolution === 'partial_refund' && (
                    <div className="space-y-2 pt-2 border-t border-slate-700/50">
                      {accountsWithSpends.map((acc) => (
                        <div key={acc.account_id} className="flex items-center justify-between gap-3">
                          <span className="text-slate-300 text-[11px] truncate" title={acc.account_name}>
                            {acc.account_name} (Gastó: {formatMoney(acc.spent_amount, goalCurrency)})
                          </span>
                          <div className="w-32 shrink-0">
                            <input
                              type="number"
                              step="any"
                              inputMode="decimal"
                              value={partialRefunds[acc.account_id] ?? ''}
                              onChange={(e) => handlePartialAmountChange(acc.account_id, e.target.value)}
                              placeholder="0.00"
                              max={acc.spent_amount}
                              className={`${inputClass} text-xs py-1 px-2`}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </label>
            </div>
          </div>
        )}

        {/* Date and Notes */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Fecha de Cancelación">
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
              className={inputClass}
            />
          </Field>

          <Field label="Motivo de Cancelación" hint="Opcional">
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="ej. Cambio de planes, meta postergada"
              className={inputClass}
            />
          </Field>
        </div>

        {/* Actions */}
        <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-800">
          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            className={secondaryButtonClass}
          >
            Volver
          </button>
          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center gap-1.5 bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white rounded-xl px-3.5 py-2 text-xs font-semibold transition shadow-sm"
          >
            <AlertTriangle className="w-4 h-4" />
            <span>Confirmar Cancelación</span>
          </button>
        </div>
      </form>
    </ModalShell>
  );
}
