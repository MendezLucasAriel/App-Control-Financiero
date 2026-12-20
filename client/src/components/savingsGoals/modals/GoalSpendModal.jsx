import React, { useState, useEffect } from 'react';
import { ArrowDownLeft, Info } from 'lucide-react';
import { 
  ModalShell, 
  Field, 
  ErrorBox, 
  inputClass, 
  primaryButtonClass, 
  secondaryButtonClass 
} from '../../common/ui';
import { spendFromSavingsGoal } from '../../../services/api';
import { formatMoney } from '../../../utils/format';

export default function GoalSpendModal({ 
  isOpen, 
  onClose, 
  goal, 
  categories = [], 
  onSuccess 
}) {
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [subdivisionId, setSubdivisionId] = useState('');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const goalCurrency = goal?.currency || 'ARS';
  const eligibleAccounts = (goal?.by_account || []).filter((acc) => acc.reserved_amount > 0);
  const expenseCategories = (categories || []).filter((c) => c.type === 'gasto');

  useEffect(() => {
    if (!isOpen || !goal) return;

    setAmount('');
    setDescription(`Compra de objetivo: ${goal.name}`);
    setDate(new Date().toISOString().slice(0, 10));
    setNotes('');
    setError(null);

    const eligible = (goal.by_account || []).filter((acc) => acc.reserved_amount > 0);
    if (eligible.length > 0) {
      setSelectedAccountId(String(eligible[0].account_id));
    } else {
      setSelectedAccountId('');
    }

    if (expenseCategories.length > 0) {
      setCategoryId(String(expenseCategories[0].id));
      if (expenseCategories[0].subdivisions?.length > 0) {
        setSubdivisionId(String(expenseCategories[0].subdivisions[0].id));
      } else {
        setSubdivisionId('');
      }
    }
  }, [isOpen, goal]);

  const selectedCategory = expenseCategories.find((c) => String(c.id) === String(categoryId));
  const availableSubdivisions = selectedCategory?.subdivisions || [];

  const handleCategoryChange = (e) => {
    const newCatId = e.target.value;
    setCategoryId(newCatId);
    const cat = expenseCategories.find((c) => String(c.id) === String(newCatId));
    if (cat?.subdivisions?.length > 0) {
      setSubdivisionId(String(cat.subdivisions[0].id));
    } else {
      setSubdivisionId('');
    }
  };

  if (!isOpen || !goal) return null;

  const selectedAccount = eligibleAccounts.find(
    (a) => String(a.account_id) === String(selectedAccountId)
  );
  const maxAvailable = selectedAccount ? selectedAccount.reserved_amount : 0;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);

    if (!selectedAccountId) {
      setError('Por favor seleccioná una cuenta.');
      return;
    }

    const numAmount = Number(amount);
    if (!numAmount || numAmount <= 0) {
      setError('Por favor ingresá un monto a gastar mayor a cero.');
      return;
    }

    if (numAmount > maxAvailable) {
      setError(
        `El monto a gastar (${formatMoney(numAmount, goalCurrency)}) supera los fondos reservados en esta cuenta (${formatMoney(maxAvailable, goalCurrency)}).`
      );
      return;
    }

    if (!description.trim()) {
      setError('Por favor ingresá una descripción para el gasto.');
      return;
    }

    setLoading(true);

    try {
      const payload = {
        account_id: Number(selectedAccountId),
        amount: numAmount,
        date,
        category_id: categoryId ? Number(categoryId) : null,
        subdivision_id: subdivisionId ? Number(subdivisionId) : null,
        description: description.trim(),
        notes: notes.trim() || null
      };

      const res = await spendFromSavingsGoal(goal.id, payload);
      if (res && res.success) {
        if (res.operation?.is_completed) {
          alert('¡Felicitaciones! Has completado el 100% de tu objetivo de ahorro.');
        }
        onSuccess();
        onClose();
      } else {
        setError(res?.error || 'Error al registrar el gasto desde el objetivo.');
      }
    } catch (err) {
      setError(err.message || 'Error de conexión con el servidor.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <ModalShell
      title={`Gastar Fondos de "${goal.name}"`}
      onClose={onClose}
      maxWidth="max-w-lg"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && <ErrorBox message={error} />}

        {/* Informative Banner */}
        <div className="bg-indigo-950/40 border border-indigo-500/30 rounded-xl p-3 text-xs text-indigo-200 flex items-start gap-2">
          <Info className="w-4 h-4 text-indigo-400 shrink-0 mt-0.5" />
          <p className="leading-tight">
            Este gasto registrará una compra real en tus transacciones, descontará el dinero de tu cuenta bancaria y liberará esa reserva <strong>sin reducir tu porcentaje de ahorro acumulado</strong>.
          </p>
        </div>

        {eligibleAccounts.length === 0 ? (
          <div className="bg-slate-800/60 p-4 rounded-xl text-center text-xs text-slate-300">
            Este objetivo no tiene fondos reservados disponibles para realizar gastos.
          </div>
        ) : (
          <>
            {/* Account Selector */}
            <Field label="Cuenta Real desde donde se Paga">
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

            {/* Max spendable notice */}
            {selectedAccount && (
              <div className="bg-slate-800/40 p-2.5 rounded-xl border border-slate-700/60 text-xs flex items-center justify-between">
                <span className="text-slate-400">Máximo gastable con esta cuenta:</span>
                <span className="font-bold text-indigo-400">
                  {formatMoney(maxAvailable, goalCurrency)}
                </span>
              </div>
            )}

            {/* Amount input with Quick Max button */}
            <Field label={`Monto a Gastar (${goalCurrency})`}>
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

            {/* Description */}
            <Field label="Descripción de la Compra">
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="ej. Pasajes aéreos Cancún, Reserva de hotel"
                required
                className={inputClass}
              />
            </Field>

            {/* Categories & Subdivisions */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Categoría de Gasto">
                <select
                  value={categoryId}
                  onChange={handleCategoryChange}
                  className={inputClass}
                >
                  {expenseCategories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))}
                </select>
              </Field>

              <Field label="Subdivisión (Opcional)">
                <select
                  value={subdivisionId}
                  onChange={(e) => setSubdivisionId(e.target.value)}
                  disabled={availableSubdivisions.length === 0}
                  className={`${inputClass} disabled:opacity-50`}
                >
                  <option value="">Sin subdivisión</option>
                  {availableSubdivisions.map((sub) => (
                    <option key={sub.id} value={sub.id}>
                      {sub.name}
                    </option>
                  ))}
                </select>
              </Field>
            </div>

            {/* Date and Notes */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Fecha de la Compra">
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  required
                  className={inputClass}
                />
              </Field>

              <Field label="Notas Adicionales" hint="Opcional">
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="ej. Factura #1234"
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
            className="inline-flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white rounded-xl px-3.5 py-2 text-xs font-semibold transition"
          >
            <ArrowDownLeft className="w-4 h-4" />
            <span>Confirmar Gasto</span>
          </button>
        </div>
      </form>
    </ModalShell>
  );
}
