import React, { useState } from 'react';
import { ModalShell, Field, inputClass, primaryButtonClass, secondaryButtonClass, ErrorBox, WarningBox } from '../ui';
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

  const selectedAccount = activeAccounts.find((a) => String(a.id) === String(accountId));

  const allowedFeeCurrencies = [fromCurrency, toCurrency].filter(
    (c, i, arr) => arr.indexOf(c) === i
  );
  const effectiveFeeCurrency = allowedFeeCurrencies.includes(feeCurrency)
    ? feeCurrency
    : fromCurrency;
  const isSameCurrency = fromCurrency === toCurrency;

  const normFromAmount = normalizeDecimalInput(fromAmount);
  const normToAmount = normalizeDecimalInput(toAmount);
  const normFee = normalizeDecimalInput(fee);

  const fromAmt = normFromAmount ? Number(normFromAmount) : 0;
  const toAmt = normToAmount ? Number(normToAmount) : 0;
  const feeAmt = normFee ? Number(normFee) : 0;

  // Tipo de cambio implícito en vivo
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

  const handleSubmit = async (e) => {
    e.preventDefault();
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
      const res = await createConversion({
        account_id: Number(accountId),
        from_currency: fromCurrency,
        from_amount: fromAmt,
        to_currency: toCurrency,
        to_amount: toAmt,
        fee: feeAmt,
        fee_currency: effectiveFeeCurrency,
        date,
        notes: notes.trim()
      });

      setSaving(false);
      if (!res.success) {
        setError(res.error || 'No se pudo registrar la conversión.');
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

  const feeCurrencyOptions = [fromCurrency, toCurrency].filter(
    (c, i, arr) => arr.indexOf(c) === i
  );

  return (
    <ModalShell title="Convertir moneda" onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <ErrorBox message={error} />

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

        {/* Fila Entregás */}
        <div className="space-y-1.5">
          <span className="block text-xs font-semibold text-slate-300">Entregás</span>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Moneda entregada">
              <select
                value={fromCurrency}
                onChange={(e) => {
                  setFromCurrency(e.target.value);
                  if (feeCurrency === fromCurrency) setFeeCurrency(e.target.value);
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

            <Field label="Monto que entregás">
              <input
                type="text"
                inputMode="decimal"
                required
                value={fromAmount}
                onChange={(e) => setFromAmount(e.target.value)}
                className={inputClass}
                placeholder="0,00"
              />
            </Field>
          </div>
        </div>

        {/* Fila Recibís */}
        <div className="space-y-1.5">
          <span className="block text-xs font-semibold text-slate-300">Recibís</span>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Moneda recibida">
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

            <Field label="Monto que recibís">
              <input
                type="text"
                inputMode="decimal"
                required
                value={toAmount}
                onChange={(e) => setToAmount(e.target.value)}
                className={inputClass}
                placeholder="0,00"
              />
            </Field>
          </div>
        </div>

        {isSameCurrency && (
          <p className="text-xs text-rose-400 font-medium">
            Las monedas deben ser distintas.
          </p>
        )}

        {/* Fila Comisión */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Comisión">
            <input
              type="text"
              inputMode="decimal"
              value={fee}
              onChange={(e) => setFee(e.target.value)}
              className={inputClass}
              placeholder="0,00"
            />
          </Field>

          <Field label="Moneda de comisión">
            <select
              value={effectiveFeeCurrency}
              onChange={(e) => setFeeCurrency(e.target.value)}
              className={inputClass}
            >
              {allowedFeeCurrencies.map((c) => (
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
        {isInsufficient && (
          <WarningBox
            items={[
              `Saldo insuficiente: ${selectedAccount?.name} tiene ${formatMoney(accountFromBal, fromCurrency)}; quedará en ${formatMoney(accountFromBal - totalDebitedFromCurr, fromCurrency)}. Podés guardar igual.`
            ]}
          />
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
          <button
            type="submit"
            disabled={saving || isSameCurrency || fromAmt <= 0 || toAmt <= 0 || !accountId}
            className={primaryButtonClass}
          >
            {saving ? 'Guardando...' : 'Guardar'}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}
