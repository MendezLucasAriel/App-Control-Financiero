import React, { useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { ModalShell, Field, inputClass, primaryButtonClass, secondaryButtonClass, ErrorBox, WarningBox } from '../../common/ui';
import { CURRENCIES, todayISO } from '../labels';
import { formatMoney, normalizeDecimalInput } from '../../../utils/format';
import { createConversion } from '../../../services/api';

function roundMoneyLocal(val, currency) {
  const factor = currency === 'USDT' ? 1000000 : 100;
  return Math.round(Number(val) * factor) / factor;
}

export default function ConversionModal({ accounts = [], onClose, onSaved }) {
  const activeAccounts = accounts.filter((a) => a.is_active);

  const [accountId, setAccountId] = useState(
    activeAccounts[0]?.id ? String(activeAccounts[0].id) : ''
  );
  const [fromCurrency, setFromCurrency] = useState('ARS');
  const [fromAmount, setFromAmount] = useState('');
  const [toCurrency, setToCurrency] = useState('USD');
  const [toAmount, setToAmount] = useState('');
  const [fee, setFee] = useState('0');
  const [feeCurrency, setFeeCurrency] = useState('');
  const [date, setDate] = useState(todayISO());
  const [notes, setNotes] = useState('');

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [savedWarnings, setSavedWarnings] = useState(null);
  const [invasionData, setInvasionData] = useState(null);
  const [chosenGoalId, setChosenGoalId] = useState(null);

  const selectedAccount = activeAccounts.find((a) => String(a.id) === String(accountId));

  const normFromAmount = normalizeDecimalInput(fromAmount);
  const normToAmount = normalizeDecimalInput(toAmount);
  const normFee = normalizeDecimalInput(fee);

  const fromAmt = normFromAmount ? Number(normFromAmount) : 0;
  const toAmt = normToAmount ? Number(normToAmount) : 0;
  const feeAmt = normFee ? Number(normFee) : 0;

  const isSameCurrency = fromCurrency === toCurrency;
  const effectiveFeeCurrency = feeCurrency || fromCurrency;

  // Cálculo del tipo de cambio implícito (preview)
  let implicitRateText = null;
  if (!isSameCurrency && fromAmt > 0 && toAmt > 0) {
    if (fromCurrency === 'ARS' && toCurrency !== 'ARS') {
      const rate = fromAmt / toAmt;
      implicitRateText = `Tipo de cambio implícito: ${formatMoney(rate, 'ARS')} por ${toCurrency}`;
    } else if (toCurrency === 'ARS' && fromCurrency !== 'ARS') {
      const rate = toAmt / fromAmt;
      implicitRateText = `Tipo de cambio implícito: ${formatMoney(rate, 'ARS')} por ${fromCurrency}`;
    }
  }

  // Pre-chequeo de liquidez (redondeo para evitar imprecisión de floats)
  const accountFromBal = selectedAccount?.balances?.[fromCurrency] || 0;
  const totalDebitedFromCurr = fromAmt + (effectiveFeeCurrency === fromCurrency ? feeAmt : 0);
  const roundedBal = roundMoneyLocal(accountFromBal, fromCurrency);
  const roundedDebited = roundMoneyLocal(totalDebitedFromCurr, fromCurrency);
  const isInsufficient = roundedBal < roundedDebited && roundedDebited > 0;

  const executeConversion = async (allowGoalDeduction = false, chosenGoalIdParam = null) => {
    if (!accountId) {
      setError('Seleccioná una cuenta.');
      return;
    }
    if (isSameCurrency) {
      setError('Las monedas de origen y destino deben ser distintas.');
      return;
    }
    if (fromAmt <= 0 || toAmt <= 0) {
      setError('Los montos deben ser mayores a 0.');
      return;
    }
    if (feeAmt < 0) {
      setError('La comisión debe ser 0 o mayor.');
      return;
    }

    setError(null);
    setSaving(true);

    try {
      const payload = {
        account_id: Number(accountId),
        from_currency: fromCurrency,
        from_amount: fromAmt,
        to_currency: toCurrency,
        to_amount: toAmt,
        fee: feeAmt,
        fee_currency: effectiveFeeCurrency,
        date,
        notes: notes.trim()
      };

      if (allowGoalDeduction) {
        payload.allow_goal_deduction = true;
        if (chosenGoalIdParam) {
          payload.goal_deductions = [{ goal_id: chosenGoalIdParam, amount: invasionData?.invasion_amount }];
        }
      }

      const res = await createConversion(payload);

      setSaving(false);
      if (!res.success) {
        if (res.code === 'GOAL_RESERVE_INVASION' || res.requires_confirmation) {
          setInvasionData(res);
          if (res.affected_goals && res.affected_goals.length > 0) {
            setChosenGoalId(res.affected_goals[0].id);
          }
          return;
        }
        setError(res.error || 'No se pudo registrar la conversión.');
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
    executeConversion(false);
  };

  if (savedWarnings !== null) {
    return (
      <ModalShell title="Convertir moneda" onClose={onClose}>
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
    <ModalShell title="Convertir moneda" onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <ErrorBox message={error} />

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

        {/* Origen */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Entrego (Moneda origen)">
            <select
              value={fromCurrency}
              onChange={(e) => {
                setFromCurrency(e.target.value);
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

          <Field label="Monto a entregar">
            <input
              type="text"
              inputMode="decimal"
              required
              value={fromAmount}
              onChange={(e) => {
                setFromAmount(e.target.value);
                setInvasionData(null);
              }}
              placeholder="0,00"
              className={inputClass}
            />
          </Field>
        </div>

        {/* Destino */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Recibo (Moneda destino)">
            <select
              value={toCurrency}
              onChange={(e) => setToCurrency(e.target.value)}
              className={inputClass}
            >
              {CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </Field>

          <Field label="Monto a recibir">
            <input
              type="text"
              inputMode="decimal"
              required
              value={toAmount}
              onChange={(e) => setToAmount(e.target.value)}
              placeholder="0,00"
              className={inputClass}
            />
          </Field>
        </div>

        {isSameCurrency && (
          <p className="text-xs text-rose-400">
            La moneda de origen y destino deben ser distintas.
          </p>
        )}

        {/* Comisión */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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

          <Field label="Moneda de la comisión">
            <select
              value={effectiveFeeCurrency}
              onChange={(e) => {
                setFeeCurrency(e.target.value);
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
        </div>

        {/* Tipo de cambio implícito */}
        {implicitRateText && (
          <div className="bg-slate-800/50 rounded-xl p-3 text-xs text-indigo-300 font-medium">
            {implicitRateText}
          </div>
        )}

        {/* Pre-chequeo de liquidez */}
        {isInsufficient && !invasionData && (
          <WarningBox
            items={[
              `Saldo insuficiente: ${selectedAccount?.name} tiene ${formatMoney(accountFromBal, fromCurrency)}; quedará en ${formatMoney(accountFromBal - totalDebitedFromCurr, fromCurrency)}. Podés guardar igual.`
            ]}
          />
        )}

        {/* Panel de Invasión de Ahorros Reservados */}
        {invasionData && (
          <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-3.5 space-y-3">
            <div className="flex items-start gap-2 text-xs text-amber-300">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Esta conversión supera tu saldo disponible</p>
                <p className="text-[11px] text-amber-200/90 mt-0.5">
                  Saldo disponible en {selectedAccount?.name}: <strong>{formatMoney(invasionData.available_balance, fromCurrency)}</strong>.
                  Para convertir {formatMoney(totalDebitedFromCurr, fromCurrency)}, se utilizará el disponible y se descontarán{' '}
                  <strong className="text-white">{formatMoney(invasionData.invasion_amount, fromCurrency)}</strong> de tus ahorros reservados.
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
                      {g.name} — Reservado: {formatMoney(g.reserved_amount, fromCurrency)} (Meta: {g.target_date || 'Sin fecha'})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {invasionData.affected_goals && invasionData.affected_goals.length === 1 && (
              <div className="text-[11px] text-slate-300 bg-slate-800/50 p-2 rounded-lg border border-slate-700/50">
                Objetivo afectado: <strong className="text-white">{invasionData.affected_goals[0].name}</strong> ({formatMoney(invasionData.affected_goals[0].reserved_amount, fromCurrency)} reservados).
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
                onClick={() => executeConversion(true, chosenGoalId)}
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
            placeholder="Ej: Compra MEP, swap cripto..."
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
              disabled={saving || isSameCurrency || fromAmt <= 0 || toAmt <= 0 || !accountId}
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
