import React, { useState, useEffect } from 'react';
import { ArrowUpRight, RotateCcw } from 'lucide-react';
import { 
  ModalShell, 
  Field, 
  ErrorBox, 
  inputClass, 
  primaryButtonClass, 
  secondaryButtonClass 
} from '../../common/ui';
import { withdrawFromSavingsGoal } from '../../../services/api';
import { formatMoney } from '../../../utils/format';

export default function GoalWithdrawModal({ isOpen, onClose, goal, onSuccess }) {
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const goalCurrency = goal?.currency || 'ARS';
  const eligibleAccounts = (goal?.by_account || []).filter((acc) => acc.reserved_amount > 0);

  useEffect(() => {
    if (!isOpen || !goal) return;

    setAmount('');
    setDate(new Date().toISOString().slice(0, 10));
    setNotes('');
    setError(null);

    const eligible = (goal.by_account || []).filter((acc) => acc.reserved_amount > 0);
    if (eligible.length > 0) {
      setSelectedAccountId(String(eligible[0].account_id));
    } else {
      setSelectedAccountId('');
    }
  }, [isOpen, goal]);

  if (!isOpen || !goal) return null;

  const selectedAccount = eligibleAccounts.find(
    (a) => String(a.account_id) === String(selectedAccountId)
  );
  const maxAvailable = selectedAccount ? selectedAccount.reserved_amount : 0;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);

    if (!selectedAccountId) {
      setError('Por favor seleccioná una cuenta para realizar el retiro.');
      return;
    }

    const numAmount = Number(amount);
    if (!numAmount || numAmount <= 0) {
      setError('Por favor ingresá un monto a retirar mayor a cero.');
      return;
    }

    if (numAmount > maxAvailable) {
      setError(
        `El monto a retirar (${formatMoney(numAmount, goalCurrency)}) supera los fondos reservados en esta cuenta (${formatMoney(maxAvailable, goalCurrency)}).`
      );
      return;
    }

    setLoading(true);

    try {
      const payload = {
        account_id: Number(selectedAccountId),
        amount: numAmount,
        date,
        notes: notes.trim() || null
      };

      const res = await withdrawFromSavingsGoal(goal.id, payload);
      if (res && res.success) {
        onSuccess();
        onClose();
      } else {
        setError(res?.error || 'Error al retirar fondos del objetivo.');
      }
    } catch (err) {
      setError(err.message || 'Error de conexión con el servidor.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <ModalShell
      title={`Retirar Fondos de "${goal.name}"`}
      onClose={onClose}
      maxWidth="max-w-md"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && <ErrorBox message={error} />}

        {eligibleAccounts.length === 0 ? (
          <div className="bg-slate-800/60 p-4 rounded-xl text-center text-xs text-slate-300">
            Este objetivo no tiene fondos reservados disponibles para retirar.
          </div>
        ) : (
          <>
            {/* Account Selector */}
            <Field label="Cuenta de Destino del Retiro">
              <select
                value={selectedAccountId}
                onChange={(e) => {
                  setSelectedAccountId(e.target.value);
                  setAmount('');
                }}
                className={inputClass}
                required
              >
                {eligibleAccounts.map((acc) => (
                  <option key={acc.account_id} value={acc.account_id}>
                    {acc.account_name} — Reservado: {formatMoney(acc.reserved_amount, goalCurrency)}
                  </option>
                ))}
              </select>
            </Field>

            {/* Max retirable notice */}
            {selectedAccount && (
              <div className="bg-slate-800/40 p-2.5 rounded-xl border border-slate-700/60 text-xs flex items-center justify-between">
                <span className="text-slate-400">Máximo retirable en esta cuenta:</span>
                <span className="font-bold text-emerald-400">
                  {formatMoney(maxAvailable, goalCurrency)}
                </span>
              </div>
            )}

            {/* Amount input with Quick Max button */}
            <Field label={`Monto a Retirar (${goalCurrency})`}>
              <div className="relative flex items-center">
                <input
                  type="number"
                  step="any"
                  inputMode="decimal"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="0.00"
                  max={maxAvailable}
                  required
                  className={`${inputClass} pr-20`}
                />
                <button
                  type="button"
                  onClick={() => setAmount(String(maxAvailable))}
                  className="absolute right-2 px-2.5 py-1 text-[11px] font-semibold bg-slate-700 hover:bg-slate-600 text-slate-200 rounded-lg transition"
                >
                  Todo
                </button>
              </div>
            </Field>

            {/* Info note */}
            <p className="text-[11px] text-slate-400 leading-relaxed bg-slate-800/20 p-2.5 rounded-xl border border-slate-800">
              El dinero retirado dejará de estar reservado en este objetivo y volverá a computar como saldo disponible libre en tu cuenta{' '}
              <strong className="text-white">{selectedAccount?.account_name}</strong>.
            </p>

            {/* Date and Notes */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Fecha">
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  required
                  className={inputClass}
                />
              </Field>

              <Field label="Nota / Motivo" hint="Opcional">
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="ej. Ajuste de presupuesto"
                  className={inputClass}
                />
              </Field>
            </div>
          </>
        )}

        {/* Actions */}
        <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-800">
          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            className={secondaryButtonClass}
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={loading || eligibleAccounts.length === 0}
            className={primaryButtonClass}
          >
            <ArrowUpRight className="w-4 h-4" />
            <span>Confirmar Retiro</span>
          </button>
        </div>
      </form>
    </ModalShell>
  );
}
