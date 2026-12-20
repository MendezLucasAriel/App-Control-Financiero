import React, { useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { ModalShell, Field, inputClass, primaryButtonClass, secondaryButtonClass, ErrorBox, WarningBox } from '../../common/ui';
import { CURRENCIES, todayISO } from '../labels';
import { formatMoney, normalizeDecimalInput } from '../../../utils/format';
import { createTransfer } from '../../../services/api';

function roundMoneyLocal(val, currency) {
  const factor = currency === 'USDT' ? 1000000 : 100;
  return Math.round(Number(val) * factor) / factor;
}

export default function TransferModal({ accounts = [], onClose, onSaved }) {
  const activeAccounts = accounts.filter((a) => a.is_active);

  const [sourceAccountId, setSourceAccountId] = useState(
    activeAccounts[0]?.id ? String(activeAccounts[0].id) : ''
  );
  const [targetAccountId, setTargetAccountId] = useState(
    activeAccounts[1]?.id ? String(activeAccounts[1].id) : ''
  );
  const [currency, setCurrency] = useState('ARS');
  const [amount, setAmount] = useState('');
  const [fee, setFee] = useState('0');
  const [date, setDate] = useState(todayISO());
  const [notes, setNotes] = useState('');

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [savedWarnings, setSavedWarnings] = useState(null);
  const [invasionData, setInvasionData] = useState(null);
  const [chosenGoalId, setChosenGoalId] = useState(null);

  const availableTargets = activeAccounts.filter((a) => String(a.id) !== String(sourceAccountId));

  const handleSourceChange = (e) => {
    const newSourceId = e.target.value;
    setSourceAccountId(newSourceId);
    setInvasionData(null);
    if (String(targetAccountId) === String(newSourceId)) {
      const nextTarget = activeAccounts.find((a) => String(a.id) !== String(newSourceId));
      setTargetAccountId(nextTarget ? String(nextTarget.id) : '');
    }
  };

  const sourceAcc = activeAccounts.find((a) => String(a.id) === String(sourceAccountId));
  const targetAcc = activeAccounts.find((a) => String(a.id) === String(targetAccountId));

  const normAmount = normalizeDecimalInput(amount);
  const normFee = normalizeDecimalInput(fee);
  const monto = normAmount ? Number(normAmount) : 0;
  const comision = normFee ? Number(normFee) : 0;
  const totalDebited = monto + comision;

  const sourceBal = sourceAcc?.balances?.[currency] || 0;
  const resultingSourceBal = sourceBal - totalDebited;
  const roundedSourceBal = roundMoneyLocal(sourceBal, currency);
  const roundedTotalDebited = roundMoneyLocal(totalDebited, currency);
  const isInsufficient = roundedSourceBal < roundedTotalDebited && roundedTotalDebited > 0;

  const executeTransfer = async (allowGoalDeduction = false, chosenGoalIdParam = null) => {
    if (!sourceAccountId || !targetAccountId) {
      setError('Debes seleccionar las cuentas de origen y destino.');
      return;
    }
    if (sourceAccountId === targetAccountId) {
      setError('Las cuentas de origen y destino deben ser distintas.');
      return;
    }
    if (monto <= 0) {
      setError('El monto a transferir debe ser mayor a 0.');
      return;
    }
    if (comision < 0) {
      setError('La comisión debe ser 0 o mayor.');
      return;
    }

    setError(null);
    setSaving(true);

    try {
      const payload = {
        source_account_id: Number(sourceAccountId),
        target_account_id: Number(targetAccountId),
        currency,
        amount: monto,
        fee: comision,
        date,
        notes: notes.trim()
      };

      if (allowGoalDeduction) {
        payload.allow_goal_deduction = true;
        if (chosenGoalIdParam) {
          payload.goal_deductions = [{ goal_id: chosenGoalIdParam, amount: invasionData?.invasion_amount }];
        }
      }

      const res = await createTransfer(payload);

      setSaving(false);
      if (!res.success) {
        if (res.code === 'GOAL_RESERVE_INVASION' || res.requires_confirmation) {
          setInvasionData(res);
          if (res.affected_goals && res.affected_goals.length > 0) {
            setChosenGoalId(res.affected_goals[0].id);
          }
          return;
        }
        setError(res.error || 'No se pudo registrar la transferencia.');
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
    executeTransfer(false);
  };

  if (savedWarnings !== null) {
    return (
      <ModalShell title="Transferir entre cuentas" onClose={onClose}>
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
    <ModalShell title="Transferir entre cuentas" onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <ErrorBox message={error} />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Desde">
            <select
              value={sourceAccountId}
              onChange={handleSourceChange}
              className={inputClass}
            >
              {activeAccounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </Field>

          <Field label="Hacia">
            <select
              value={targetAccountId}
              onChange={(e) => {
                setTargetAccountId(e.target.value);
                setInvasionData(null);
              }}
              className={inputClass}
            >
              {availableTargets.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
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

          <Field label="Monto">
            <input
              type="text"
              inputMode="decimal"
              required
              value={amount}
              onChange={(e) => {
                setAmount(e.target.value);
                setInvasionData(null);
              }}
              placeholder="0,00"
              className={inputClass}
            />
          </Field>

          <Field label="Comisión (opcional)">
            <input
              type="text"
              inputMode="decimal"
              value={fee}
              onChange={(e) => {
                setFee(e.target.value);
                setInvasionData(null);
              }}
              placeholder="0,00"
              className={inputClass}
            />
          </Field>
        </div>

        {/* Resumen del movimiento */}
        <div className="bg-slate-800/40 rounded-xl p-3 border border-slate-800 text-xs text-slate-300 space-y-1">
          <p>
            Saldo actual en {sourceAcc?.name || 'Origen'}:{' '}
            <span className="font-semibold text-white">{formatMoney(sourceBal, currency)}</span>
          </p>
          <p>
            Se debitan <span className="font-semibold text-rose-400">{formatMoney(totalDebited, currency)}</span> de{' '}
            <span className="font-semibold text-white">{sourceAcc?.name || 'Origen'}</span>
          </p>
          <p>
            Se acreditan <span className="font-semibold text-emerald-400">{formatMoney(monto, currency)}</span> en{' '}
            <span className="font-semibold text-white">{targetAcc?.name || 'Destino'}</span>
          </p>
        </div>

        {/* Pre-chequeo de liquidez */}
        {isInsufficient && !invasionData && (
          <WarningBox
            items={[
              `Saldo insuficiente: ${sourceAcc?.name} tiene ${formatMoney(sourceBal, currency)}; quedará en ${formatMoney(resultingSourceBal, currency)}. Podés guardar igual.`
            ]}
          />
        )}

        {/* Panel de Invasión de Ahorros Reservados */}
        {invasionData && (
          <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-3.5 space-y-3">
            <div className="flex items-start gap-2 text-xs text-amber-300">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Esta transferencia supera tu saldo disponible</p>
                <p className="text-[11px] text-amber-200/90 mt-0.5">
                  Saldo disponible en {sourceAcc?.name}: <strong>{formatMoney(invasionData.available_balance, currency)}</strong>.
                  Para transferir {formatMoney(totalDebited, currency)}, se utilizará el disponible y se descontarán{' '}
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
                onClick={() => executeTransfer(true, chosenGoalId)}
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
            placeholder="Motivo o comprobante..."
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
              disabled={saving || monto <= 0 || !sourceAccountId || !targetAccountId}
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
