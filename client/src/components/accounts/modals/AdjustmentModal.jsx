import React, { useState } from 'react';
import { ModalShell, Field, inputClass, primaryButtonClass, secondaryButtonClass, ErrorBox, WarningBox } from '../../common/ui';
import { CURRENCIES, todayISO } from '../labels';
import { formatMoney, normalizeDecimalInput } from '../../../utils/format';
import { createAccountAdjustment } from '../../../services/api';

export default function AdjustmentModal({ accounts = [], defaultAccountId, onClose, onSaved }) {
  const activeAccounts = accounts.filter((a) => a.is_active);
  const defaultIsActive = defaultAccountId && activeAccounts.some((a) => String(a.id) === String(defaultAccountId));

  const [accountId, setAccountId] = useState(
    defaultIsActive ? String(defaultAccountId) : (activeAccounts[0]?.id ? String(activeAccounts[0].id) : '')
  );
  const [kind, setKind] = useState('adjustment');
  const [currency, setCurrency] = useState('ARS');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayISO());
  const [notes, setNotes] = useState('');

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [savedWarnings, setSavedWarnings] = useState(null);

  const selectedAccount = accounts.find((a) => String(a.id) === String(accountId));
  const currentBalance = selectedAccount?.balances?.[currency] || 0;
  const normAmount = normalizeDecimalInput(amount);
  const numAmount = normAmount ? Number(normAmount) : 0;
  const resultingBalance = currentBalance + numAmount;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!accountId) {
      setError('Seleccioná una cuenta.');
      return;
    }
    if (!normAmount || Number(normAmount) === 0) {
      setError('El monto no puede ser 0.');
      return;
    }
    setError(null);
    setSaving(true);

    try {
      const res = await createAccountAdjustment(Number(accountId), {
        currency,
        amount: Number(normAmount),
        date,
        notes: notes.trim(),
        kind
      });

      setSaving(false);
      if (!res.success) {
        setError(res.error || 'No se pudo guardar el ajuste.');
        return;
      }

      onSaved();
      if (res.warnings && res.warnings.length > 0) {
        setSavedWarnings(res.warnings);
      } else {
        onClose();
      }
    } catch (err) {
      setSaving(false);
      setError(err.message || 'Error de conexión.');
    }
  };

  if (savedWarnings !== null) {
    return (
      <ModalShell title="Ajustar saldo" onClose={onClose}>
        <div className="space-y-4">
          <WarningBox title="Operación guardada con advertencias" items={savedWarnings} />
          <div className="flex justify-end">
            <button type="button" onClick={onClose} className={primaryButtonClass}>
              Entendido
            </button>
          </div>
        </div>
      </ModalShell>
    );
  }

  return (
    <ModalShell title="Ajustar saldo" onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <ErrorBox message={error} />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Cuenta">
            <select
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
              className={inputClass}
            >
              {activeAccounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </Field>

          <Field label="Tipo">
            <select
              value={kind}
              onChange={(e) => setKind(e.target.value)}
              className={inputClass}
            >
              <option value="adjustment">Ajuste</option>
              <option value="opening">Saldo inicial</option>
            </select>
          </Field>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Moneda">
            <select
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
              className={inputClass}
            >
              {CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </Field>

          <Field label="Monto" hint="Usá un número negativo para restar">
            <input
              type="text"
              inputMode="decimal"
              required
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className={inputClass}
              placeholder="0,00"
            />
          </Field>
        </div>

        {/* Saldo actual y resultante */}
        <div className="bg-slate-800/50 rounded-xl p-3 text-xs space-y-1 text-slate-300">
          <div className="flex justify-between">
            <span className="text-slate-400">Saldo actual:</span>
            <span className="font-semibold text-slate-200">{formatMoney(currentBalance, currency)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-400">Saldo resultante:</span>
            <span className="font-semibold text-slate-200">{formatMoney(resultingBalance, currency)}</span>
          </div>
        </div>

        <Field label="Fecha">
          <input
            type="date"
            required
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className={inputClass}
          />
        </Field>

        <Field label="Notas">
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className={inputClass}
            placeholder="Motivo del ajuste..."
          />
        </Field>

        <div className="flex items-center justify-end gap-2 pt-4 border-t border-slate-800">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className={secondaryButtonClass}
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={saving || !normAmount || Number(normAmount) === 0}
            className={primaryButtonClass}
          >
            {saving ? 'Guardando...' : 'Guardar'}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}
