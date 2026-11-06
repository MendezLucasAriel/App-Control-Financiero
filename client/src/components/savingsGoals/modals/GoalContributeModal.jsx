import React, { useState, useEffect } from 'react';
import { Plus, ArrowRight, AlertTriangle, Calculator } from 'lucide-react';
import { 
  ModalShell, 
  Field, 
  ErrorBox, 
  WarningBox, 
  inputClass, 
  primaryButtonClass, 
  secondaryButtonClass 
} from '../../common/ui';
import { contributeToSavingsGoal, fetchAccounts, fetchLatestFxRates } from '../../../services/api';
import { formatMoney, formatPct } from '../../../utils/format';

export default function GoalContributeModal({ isOpen, onClose, goal, onSuccess }) {
  const [accounts, setAccounts] = useState([]);
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [sourceCurrency, setSourceCurrency] = useState('ARS');
  const [amount, setAmount] = useState('');
  
  // FX state
  const [sourceAmount, setSourceAmount] = useState('');
  const [fxRates, setFxRates] = useState(null);
  const [rateType, setRateType] = useState('ccl');
  const [exchangeRate, setExchangeRate] = useState('');

  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [warnings, setWarnings] = useState([]);

  const goalCurrency = goal?.currency || 'ARS';
  const isFx = sourceCurrency !== goalCurrency;

  useEffect(() => {
    if (!isOpen || !goal) return;

    setAmount('');
    setSourceAmount('');
    setDate(new Date().toISOString().slice(0, 10));
    setNotes('');
    setError(null);
    setWarnings([]);
    setSourceCurrency(goal.currency || 'ARS');

    // Fetch accounts
    fetchAccounts(false).then((res) => {
      if (res && res.success) {
        const list = res.data || [];
        setAccounts(list);
        if (list.length > 0) {
          setSelectedAccountId(String(list[0].id));
        }
      }
    }).catch(() => {});

    // Fetch latest fx rates for auto conversion
    fetchLatestFxRates().then((res) => {
      if (res && res.success && res.data) {
        setFxRates(res.data);
        const defaultRate = res.data.ccl || res.data.mep || res.data.blue || res.data.cripto || 1200;
        setExchangeRate(String(defaultRate));
      }
    }).catch(() => {});
  }, [isOpen, goal]);

  // When rate type changes, update exchange rate
  useEffect(() => {
    if (!fxRates) return;
    const rateVal = fxRates[rateType];
    if (rateVal) {
      setExchangeRate(String(rateVal));
    }
  }, [rateType, fxRates]);

  if (!isOpen || !goal) return null;

  const selectedAccount = accounts.find((a) => String(a.id) === String(selectedAccountId));

  // Balances of selected account
  const accountBalances = selectedAccount?.balances || {};
  const reservedMap = selectedAccount?.reserved_balances || {};
  const currentTotal = accountBalances[sourceCurrency] ?? 0;
  const currentReserved = reservedMap[sourceCurrency] ?? 0;
  const currentAvailable = Math.max(0, currentTotal - currentReserved);

  // FX Calculation
  const numRate = Number(exchangeRate) || 0;
  const numSrcAmount = Number(sourceAmount) || 0;
  let calculatedTargetAmount = 0;
  if (isFx && numRate > 0 && numSrcAmount > 0) {
    if (sourceCurrency === 'ARS' && (goalCurrency === 'USD' || goalCurrency === 'USDT')) {
      calculatedTargetAmount = numSrcAmount / numRate;
    } else if ((sourceCurrency === 'USD' || sourceCurrency === 'USDT') && goalCurrency === 'ARS') {
      calculatedTargetAmount = numSrcAmount * numRate;
    } else {
      // 1:1 for USD <-> USDT unless rate specified
      calculatedTargetAmount = numSrcAmount * numRate;
    }
  }

  // Simulated progress
  const targetTotal = goal.target_amount || 1;
  const currentSaved = goal.saved_total || 0;
  const addedToGoal = isFx ? calculatedTargetAmount : (Number(amount) || 0);
  const simulatedSaved = currentSaved + addedToGoal;
  const simulatedPct = Math.min(100, (simulatedSaved / targetTotal) * 100);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    setWarnings([]);

    if (!selectedAccountId) {
      setError('Por favor seleccioná una cuenta.');
      return;
    }

    if (isFx) {
      if (!numSrcAmount || numSrcAmount <= 0) {
        setError(`Por favor ingresá un monto válido en ${sourceCurrency}.`);
        return;
      }
      if (!numRate || numRate <= 0) {
        setError('Por favor ingresá una cotización de cambio válida.');
        return;
      }
      if (!calculatedTargetAmount || calculatedTargetAmount <= 0) {
        setError('El monto resultante en la moneda del objetivo debe ser mayor a cero.');
        return;
      }
    } else {
      const numAmt = Number(amount);
      if (!numAmt || numAmt <= 0) {
        setError(`Por favor ingresá un monto a aportar mayor a cero.`);
        return;
      }
    }

    setLoading(true);

    try {
      const payload = {
        account_id: Number(selectedAccountId),
        date,
        notes: notes.trim() || null
      };

      if (isFx) {
        payload.source_currency = sourceCurrency;
        payload.source_amount = numSrcAmount;
        payload.exchange_rate = numRate;
        payload.amount = calculatedTargetAmount;
      } else {
        payload.amount = Number(amount);
      }

      const res = await contributeToSavingsGoal(goal.id, payload);
      if (res && res.success) {
        if (res.warnings && res.warnings.length > 0) {
          alert(`Aporte realizado con avisos:\n${res.warnings.join('\n')}`);
        }
        onSuccess();
        onClose();
      } else {
        setError(res?.error || 'Error al registrar el aporte.');
      }
    } catch (err) {
      setError(err.message || 'Error de conexión con el servidor.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <ModalShell
      title={`Aportar Fondos a "${goal.name}"`}
      onClose={onClose}
      maxWidth="max-w-lg"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && <ErrorBox message={error} />}
        {warnings.length > 0 && <WarningBox title="Avisos" items={warnings} />}

        {/* Goal summary header */}
        <div className="bg-slate-800/40 p-3 rounded-xl border border-slate-800 flex items-center justify-between text-xs">
          <div>
            <span className="text-slate-400 block">Moneda del Objetivo:</span>
            <span className="font-bold text-white text-sm">{goalCurrency}</span>
          </div>
          <div className="text-right">
            <span className="text-slate-400 block">Faltante para la Meta:</span>
            <span className="font-semibold text-emerald-400">
              {formatMoney(Math.max(0, goal.target_amount - goal.saved_total), goalCurrency)}
            </span>
          </div>
        </div>

        {/* Account Selector */}
        <Field label="Cuenta de Origen">
          <select
            value={selectedAccountId}
            onChange={(e) => setSelectedAccountId(e.target.value)}
            className={inputClass}
            required
          >
            {accounts.map((acc) => (
              <option key={acc.id} value={acc.id}>
                {acc.name} ({acc.type})
              </option>
            ))}
          </select>
        </Field>

        {/* Selected Account Balances Info */}
        {selectedAccount && (
          <div className="bg-slate-800/60 p-2.5 rounded-xl border border-slate-700/60 text-xs flex items-center justify-between">
            <span className="text-slate-400">Saldo disponible en {sourceCurrency}:</span>
            <div className="text-right">
              <span className="font-bold text-white">
                {formatMoney(currentAvailable, sourceCurrency)}
              </span>
              <span className="text-[11px] text-slate-400 block">
                (Total: {formatMoney(currentTotal, sourceCurrency)} · Reservado: {formatMoney(currentReserved, sourceCurrency)})
              </span>
            </div>
          </div>
        )}

        {/* Source Currency Tabs */}
        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1.5">
            Moneda del Dinero a Aportar
          </label>
          <div className="grid grid-cols-3 gap-2">
            {['ARS', 'USD', 'USDT'].map((cur) => (
              <button
                key={cur}
                type="button"
                onClick={() => setSourceCurrency(cur)}
                className={`py-2 text-xs font-semibold rounded-xl border transition flex items-center justify-center gap-1.5 ${
                  sourceCurrency === cur
                    ? 'bg-indigo-600 border-indigo-500 text-white shadow-sm'
                    : 'bg-slate-800 border-slate-700 text-slate-400 hover:text-white'
                }`}
              >
                <span>{cur}</span>
                {cur === goalCurrency && (
                  <span className="text-[10px] opacity-75">(Directo)</span>
                )}
                {cur !== goalCurrency && (
                  <span className="text-[10px] text-amber-300">(FX)</span>
                )}
              </button>
            ))}
          </div>
        </div>

        {/* Input: Direct vs FX Conversion */}
        {!isFx ? (
          /* Direct contribution in goal currency */
          <Field label={`Monto a Aportar (${goalCurrency})`}>
            <input
              type="number"
              step="any"
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0.00"
              required
              className={inputClass}
            />
          </Field>
        ) : (
          /* Automatic FX Conversion */
          <div className="bg-slate-800/40 p-3.5 rounded-xl border border-slate-700/80 space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-amber-300">
              <Calculator className="w-4 h-4" />
              <span>Conversión y Aporte Automático ({sourceCurrency} → {goalCurrency})</span>
            </div>

            <Field label={`Monto en ${sourceCurrency} que entregás`}>
              <input
                type="number"
                step="any"
                inputMode="decimal"
                value={sourceAmount}
                onChange={(e) => setSourceAmount(e.target.value)}
                placeholder="0.00"
                required
                className={inputClass}
              />
            </Field>

            <div className="grid grid-cols-2 gap-2">
              <Field label="Tipo de Cotización">
                <select
                  value={rateType}
                  onChange={(e) => setRateType(e.target.value)}
                  className={inputClass}
                >
                  <option value="ccl">Dólar CCL</option>
                  <option value="mep">Dólar MEP</option>
                  <option value="cripto">Dólar Cripto</option>
                  <option value="blue">Dólar Blue</option>
                  <option value="manual">Manual</option>
                </select>
              </Field>

              <Field label="Cotización de Cambio">
                <input
                  type="number"
                  step="any"
                  inputMode="decimal"
                  value={exchangeRate}
                  onChange={(e) => {
                    setExchangeRate(e.target.value);
                    setRateType('manual');
                  }}
                  placeholder="1200.00"
                  required
                  className={inputClass}
                />
              </Field>
            </div>

            {/* Live calculation banner */}
            {calculatedTargetAmount > 0 && (
              <div className="bg-indigo-950/40 border border-indigo-500/30 rounded-xl p-3 text-xs text-indigo-200">
                <div className="flex items-center justify-between font-semibold mb-1">
                  <span>Resultado del Aporte:</span>
                  <span className="text-emerald-400 text-sm">
                    +{formatMoney(calculatedTargetAmount, goalCurrency)}
                  </span>
                </div>
                <p className="text-[11px] text-slate-300 leading-tight">
                  Aportás <strong className="text-white">{formatMoney(numSrcAmount, sourceCurrency)}</strong> de {selectedAccount?.name} → se convierten a la cotización de {formatMoney(numRate, 'ARS')} y se reservan <strong className="text-emerald-400">{formatMoney(calculatedTargetAmount, goalCurrency)}</strong> en este objetivo.
                </p>
              </div>
            )}
          </div>
        )}

        {/* Real-time Simulated Progress */}
        {addedToGoal > 0 && (
          <div className="bg-slate-800/30 p-2.5 rounded-xl border border-slate-700/50 text-xs flex items-center justify-between">
            <span className="text-slate-400">Nuevo progreso estimado:</span>
            <span className="font-bold text-emerald-400">
              {formatPct(simulatedPct, { signed: false })} ({formatMoney(simulatedSaved, goalCurrency)} de {formatMoney(targetTotal, goalCurrency)})
            </span>
          </div>
        )}

        {/* Date and Notes */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Fecha del Aporte">
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
              className={inputClass}
            />
          </Field>

          <Field label="Nota / Referencia" hint="Opcional">
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="ej. Sueldo del mes, aguinaldo"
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
            Cancelar
          </button>
          <button
            type="submit"
            disabled={loading}
            className={primaryButtonClass}
          >
            <Plus className="w-4 h-4" />
            <span>Confirmar Aporte</span>
          </button>
        </div>
      </form>
    </ModalShell>
  );
}
