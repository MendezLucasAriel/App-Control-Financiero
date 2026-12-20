import React, { useState, useEffect } from 'react';
import { Target, Plus, Check } from 'lucide-react';
import { 
  ModalShell, 
  Field, 
  ErrorBox, 
  WarningBox, 
  inputClass, 
  primaryButtonClass, 
  secondaryButtonClass 
} from '../../common/ui';
import { createSavingsGoal, updateSavingsGoal, fetchAccounts } from '../../../services/api';
import { formatMoney } from '../../../utils/format';

const COLOR_PALETTE = [
  '#6366f1', // Indigo
  '#10b981', // Emerald
  '#0ea5e9', // Sky
  '#a855f7', // Purple
  '#f59e0b', // Amber
  '#f43f5e', // Rose
  '#14b8a6', // Teal
  '#ec4899', // Pink
];

export default function GoalFormModal({ isOpen, onClose, goal, onSuccess }) {
  const isEdit = Boolean(goal?.id);

  const [name, setName] = useState('');
  const [currency, setCurrency] = useState('ARS');
  const [targetAmount, setTargetAmount] = useState('');
  const [startDate, setStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [targetDate, setTargetDate] = useState('');
  const [color, setColor] = useState('#6366f1');
  const [notes, setNotes] = useState('');

  // Initial contribution section (only when creating)
  const [withInitialContribution, setWithInitialContribution] = useState(false);
  const [accounts, setAccounts] = useState([]);
  const [initialAccountId, setInitialAccountId] = useState('');
  const [initialAmount, setInitialAmount] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [warnings, setWarnings] = useState([]);

  useEffect(() => {
    if (!isOpen) return;

    if (goal) {
      setName(goal.name || '');
      setCurrency(goal.currency || 'ARS');
      setTargetAmount(goal.target_amount ? String(goal.target_amount) : '');
      setStartDate(goal.start_date || new Date().toISOString().slice(0, 10));
      setTargetDate(goal.target_date || '');
      setColor(goal.color || '#6366f1');
      setNotes(goal.notes || '');
      setWithInitialContribution(false);
      setInitialAccountId('');
      setInitialAmount('');
    } else {
      setName('');
      setCurrency('ARS');
      setTargetAmount('');
      setStartDate(new Date().toISOString().slice(0, 10));
      setTargetDate('');
      setColor('#6366f1');
      setNotes('');
      setWithInitialContribution(false);
      setInitialAccountId('');
      setInitialAmount('');
    }
    setError(null);
    setWarnings([]);

    // Load active accounts if creating
    if (!goal) {
      fetchAccounts(false).then((res) => {
        if (res && res.success) {
          const active = res.data || [];
          setAccounts(active);
          if (active.length > 0) {
            setInitialAccountId(String(active[0].id));
          }
        }
      }).catch(() => {});
    }
  }, [isOpen, goal]);

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    setWarnings([]);

    if (!name.trim()) {
      setError('Por favor ingresá un nombre para el objetivo.');
      return;
    }

    const parsedTarget = Number(targetAmount);
    if (!parsedTarget || parsedTarget <= 0) {
      setError('El monto objetivo debe ser mayor a cero.');
      return;
    }

    if (!startDate) {
      setError('La fecha de inicio es requerida.');
      return;
    }

    if (targetDate && targetDate <= startDate) {
      setError('La fecha objetivo debe ser posterior a la fecha de inicio.');
      return;
    }

    setLoading(true);

    try {
      if (isEdit) {
        const payload = {
          name: name.trim(),
          target_amount: parsedTarget,
          start_date: startDate,
          target_date: targetDate || null,
          color,
          notes: notes.trim() || null
        };
        const res = await updateSavingsGoal(goal.id, payload);
        if (res && res.success) {
          onSuccess();
          onClose();
        } else {
          setError(res?.error || 'Error al actualizar el objetivo.');
        }
      } else {
        const payload = {
          name: name.trim(),
          currency,
          target_amount: parsedTarget,
          start_date: startDate,
          target_date: targetDate || null,
          color,
          notes: notes.trim() || null
        };

        if (withInitialContribution && initialAccountId && Number(initialAmount) > 0) {
          payload.initial_contribution = {
            account_id: Number(initialAccountId),
            amount: Number(initialAmount)
          };
        }

        const res = await createSavingsGoal(payload);
        if (res && res.success) {
          if (res.warnings && res.warnings.length > 0) {
            setWarnings(res.warnings);
          }
          onSuccess();
          onClose();
        } else {
          setError(res?.error || 'Error al crear el objetivo.');
        }
      }
    } catch (err) {
      setError(err.message || 'Error de conexión con el servidor.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <ModalShell
      title={isEdit ? 'Editar Objetivo de Ahorro' : 'Nuevo Objetivo de Ahorro'}
      onClose={onClose}
      maxWidth="max-w-lg"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && <ErrorBox message={error} />}
        {warnings.length > 0 && <WarningBox title="Avisos" items={warnings} />}

        {/* Name */}
        <Field label="Nombre del Objetivo">
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="ej. Vacaciones Cancún 2028, Fondo de Emergencia"
            required
            className={inputClass}
          />
        </Field>

        {/* Currency & Target Amount */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Field label="Moneda">
            <select
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
              disabled={isEdit}
              className={`${inputClass} disabled:opacity-60 disabled:cursor-not-allowed`}
            >
              <option value="ARS">Pesos (ARS)</option>
              <option value="USD">Dólares (USD)</option>
              <option value="USDT">Cripto (USDT)</option>
            </select>
          </Field>

          <div className="sm:col-span-2">
            <Field label="Monto Objetivo (Meta)">
              <div className="relative">
                <input
                  type="number"
                  step="any"
                  inputMode="decimal"
                  value={targetAmount}
                  onChange={(e) => setTargetAmount(e.target.value)}
                  placeholder="0.00"
                  required
                  className={inputClass}
                />
              </div>
            </Field>
          </div>
        </div>

        {/* Dates */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Fecha de Inicio">
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              required
              className={inputClass}
            />
          </Field>

          <Field label="Fecha Objetivo (Límite)" hint="Opcional. Permite calcular el ritmo y cuotas sugeridas.">
            <input
              type="date"
              value={targetDate}
              onChange={(e) => setTargetDate(e.target.value)}
              className={inputClass}
            />
          </Field>
        </div>

        {/* Color Palette Selector */}
        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1.5">
            Color Identificador
          </label>
          <div className="flex items-center gap-2 flex-wrap">
            {COLOR_PALETTE.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setColor(c)}
                className={`w-7 h-7 rounded-full flex items-center justify-center transition border-2 ${
                  color === c ? 'border-white scale-110' : 'border-transparent hover:scale-105'
                }`}
                style={{ backgroundColor: c }}
              >
                {color === c && <Check className="w-4 h-4 text-white" />}
              </button>
            ))}
          </div>
        </div>

        {/* Notes */}
        <Field label="Notas o Motivación" hint="Opcional">
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={2}
            placeholder="ej. Pasajes y hotel para 2 personas"
            className={inputClass}
          />
        </Field>

        {/* Optional Initial Contribution on Create */}
        {!isEdit && (
          <div className="pt-3 border-t border-slate-800">
            <label className="flex items-center gap-2 cursor-pointer mb-3">
              <input
                type="checkbox"
                checked={withInitialContribution}
                onChange={(e) => setWithInitialContribution(e.target.checked)}
                className="w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500 bg-slate-800 border-slate-700"
              />
              <span className="text-xs font-medium text-slate-200">
                ¿Querés transferir un ahorro inicial a este objetivo ahora?
              </span>
            </label>

            {withInitialContribution && (
              <div className="bg-slate-800/50 p-3.5 rounded-xl border border-slate-700/60 space-y-3">
                <Field label="Cuenta de Origen">
                  <select
                    value={initialAccountId}
                    onChange={(e) => setInitialAccountId(e.target.value)}
                    className={inputClass}
                  >
                    {accounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.name} ({acc.type}) — Saldo {currency}: {formatMoney(acc.balances?.[currency] ?? 0, currency)}
                      </option>
                    ))}
                  </select>
                </Field>

                <Field label={`Monto Inicial a Reservar (${currency})`}>
                  <input
                    type="number"
                    step="any"
                    inputMode="decimal"
                    value={initialAmount}
                    onChange={(e) => setInitialAmount(e.target.value)}
                    placeholder="0.00"
                    className={inputClass}
                  />
                </Field>
              </div>
            )}
          </div>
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
            disabled={loading}
            className={primaryButtonClass}
          >
            {isEdit ? (
              <span>Guardar Cambios</span>
            ) : (
              <>
                <Plus className="w-4 h-4" />
                <span>Crear Objetivo</span>
              </>
            )}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}
