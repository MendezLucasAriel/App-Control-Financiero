import React, { useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { ModalShell, Field, inputClass, primaryButtonClass, secondaryButtonClass, ErrorBox, WarningBox } from '../../common/ui';
import { CURRENCIES, todayISO } from '../labels';
import { formatMoney, normalizeDecimalInput } from '../../../utils/format';
import { createAccountAdjustment } from '../../../services/api';

export default function AdjustmentModal({ accounts = [], defaultAccountId = null, onClose, onSaved }) {
  const activeAccounts = accounts.filter((a) => a.is_active);

  const [accountId, setAccountId] = useState(
    defaultAccountId ? String(defaultAccountId) : (activeAccounts[0]?.id ? String(activeAccounts[0].id) : '')
  );
  const [currency, setCurrency] = useState('ARS');
  const [amount, setAmount] = useState('');
  const [kind, setKind] = useState('adjustment');
  const [date, setDate] = useState(todayISO());
  const [notes, setNotes] = useState('');

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [savedWarnings, setSavedWarnings] = useState(null);
  const [invasionData, setInvasionData] = useState(null);
  const [chosenGoalId, setChosenGoalId] = useState(null);

  const selectedAccount = accounts.find((a) => String(a.id) === String(accountId));
  const currentBalance = selectedAccount?.balances?.[currency] || 0;
  const normAmount = normalizeDecimalInput(amount);
  const numAmount = normAmount ? Number(normAmount) : 0;
  const resultingBalance = currentBalance + numAmount;

  const executeAdjustment = async (allowGoalDeduction = false, chosenGoalIdParam = null) => {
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
      const payload = {
        currency,
        amount: Number(normAmount),
        date,
        notes: notes.trim(),
        kind
      };

      if (allowGoalDeduction) {
        payload.allow_goal_deduction = true;
        if (chosenGoalIdParam) {
          payload.goal_deductions = [{ goal_id: chosenGoalIdParam, amount: invasionData?.invasion_amount }];
        }
      }

      const res = await createAccountAdjustment(Number(accountId), payload);

      setSaving(false);
      if (!res.success) {
        if (res.code === 'GOAL_RESERVE_INVASION' || res.requires_confirmation) {
          setInvasionData(res);
          if (res.affected_goals && res.affected_goals.length > 0) {
            setChosenGoalId(res.affected_goals[0].id);
          }
          return;
        }
        setError(res.error || 'No se pudo guardar el ajuste.');
        return;
      }

      setInvasionData(null);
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

  const handleSubmit = (e) => {
    e.preventDefault();
    executeAdjustment(false);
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
              onChange={(e) => {
                setAccountId(e.target.value);
                setInvasionData(null);
              }}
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
              onChange={(e) => {
                setCurrency(e.target.value);
                setInvasionData(null);
              }}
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
              onChange={(e) => {
                setAmount(e.target.value);
                setInvasionData(null);
              }}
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

        {/* Panel de Invasión de Ahorros Reservados */}
        {invasionData && (
          <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-3.5 space-y-3">
            <div className="flex items-start gap-2 text-xs text-amber-300">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Este ajuste negativo supera tu saldo disponible</p>
                <p className="text-[11px] text-amber-200/90 mt-0.5">
                  Saldo disponible en {selectedAccount?.name}: <strong>{formatMoney(invasionData.available_balance, currency)}</strong>.
                  Para aplicar este ajuste, se utilizará el disponible y se descontarán{' '}
                  <strong className="text-white">{formatMoney(invasionData.invasion_amount, currency)}</strong> de tus ahorros reservados.
                </p>
              </div>
            </div>

            {invasionData.affected_goals && invasionData.affected_goals.length > 1 && (
              <div className="space-y-1.5 pt-2 border-t border-amber-500/20 text-xs">
                <label className="block text-[11px] font-medium text-slate-300">
                  ¿De qué objetivo preferís descontar primero?
                </label>
                <select
                  value={chosenGoalId || ''}
                  onChange={(e) => setChosenGoalId(Number(e.target.value))}
                  className={inputClass}
                >
                  {invasionData.affected_goals.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name} — Reservado: {formatMoney(g.reserved_amount, currency)} (Meta: {g.target_date || 'Sin fecha'})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {invasionData.affected_goals && invasionData.affected_goals.length === 1 && (
              <div className="text-[11px] text-slate-300 bg-slate-800/50 p-2 rounded-lg border border-slate-700/50">
                Objetivo afectado: <strong className="text-white">{invasionData.affected_goals[0].name}</strong> ({formatMoney(invasionData.affected_goals[0].reserved_amount, currency)} reservados).
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setInvasionData(null)}
                className={secondaryButtonClass}
              >
                Modificar monto
              </button>
              <button
                type="button"
                onClick={() => executeAdjustment(true, chosenGoalId)}
                disabled={saving}
                className="inline-flex items-center gap-1.5 bg-amber-600 hover:bg-amber-500 text-white rounded-xl px-3.5 py-2 text-xs font-semibold transition shadow-sm"
              >
                Confirmar y descontar de ahorros
              </button>
            </div>
          </div>
        )}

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
          {!invasionData && (
            <button
              type="submit"
              disabled={saving || !normAmount || Number(normAmount) === 0}
              className={primaryButtonClass}
            >
              {saving ? 'Guardando...' : 'Guardar'}
            </button>
          )}
        </div>
      </form>
    </ModalShell>
  );
}
