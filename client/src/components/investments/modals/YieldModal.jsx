import React, { useState, useEffect } from 'react';
import { ModalShell, Field, inputClass, primaryButtonClass, secondaryButtonClass, ErrorBox, WarningBox } from '../ui';
import { YIELD_TYPES, CURRENCIES, todayISO, rateTypeLabel } from '../labels';
import { formatMoney, formatDate, normalizeDecimalInput } from '../../../utils/format';
import { fetchLatestFxRates, createYield } from '../../../services/api';

export default function YieldModal({
  accounts: _accounts = [],
  positions = [],
  defaults = {},
  rateType = 'ccl',
  onClose,
  onSaved,
  onRefreshNeeded
}) {
  const openPositions = positions.filter((p) => !p.is_closed);

  const initialPos =
    openPositions.find(
      (p) =>
        String(p.asset_id) === String(defaults.asset_id) &&
        String(p.account_id) === String(defaults.account_id)
    ) ||
    openPositions.find((p) => String(p.asset_id) === String(defaults.asset_id)) ||
    openPositions[0];

  const [selectedKey, setSelectedKey] = useState(
    initialPos ? `${initialPos.asset_id}:${initialPos.account_id}` : ''
  );
  const [yieldType, setYieldType] = useState('dividend');
  const [grossAmount, setGrossAmount] = useState('');
  const [withholdingTax, setWithholdingTax] = useState('0');
  const [currency, setCurrency] = useState(initialPos?.currency || 'USD');
  const [currencyTouched, setCurrencyTouched] = useState(false);
  const [date, setDate] = useState(todayISO());
  const [notes, setNotes] = useState('');

  const [mirrorAsIncome, setMirrorAsIncome] = useState(false);
  const [mirrorArsAmount, setMirrorArsAmount] = useState('');
  const [mirrorTouched, setMirrorTouched] = useState(false);

  const [latestRates, setLatestRates] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [savedWarnings, setSavedWarnings] = useState(null);

  useEffect(() => {
    fetchLatestFxRates()
      .then((res) => {
        if (res?.success && res.data) {
          setLatestRates(res.data);
        }
      })
      .catch(() => {});
  }, []);

  const handlePositionChange = (e) => {
    const key = e.target.value;
    setSelectedKey(key);
    const pos = openPositions.find((p) => `${p.asset_id}:${p.account_id}` === key);
    if (pos && !currencyTouched) {
      setCurrency(pos.currency);
    }
  };

  const selectedPos = openPositions.find((p) => `${p.asset_id}:${p.account_id}` === selectedKey);

  const normGross = normalizeDecimalInput(grossAmount);
  const grossNum = Number(normGross) || 0;
  const normWithholding = normalizeDecimalInput(withholdingTax);
  const withholdingNum = normWithholding !== '' ? Number(normWithholding) : 0;
  const netAmount = Math.max(0, grossNum - withholdingNum);

  // Auto-suggest mirror ARS amount if foreign currency and fx rate is available
  const activeRateObj = latestRates?.[rateType];
  const rateValue = activeRateObj?.ars_per_usd;

  useEffect(() => {
    if (mirrorAsIncome && currency !== 'ARS' && !mirrorTouched && rateValue && netAmount > 0) {
      const suggested = Math.round(netAmount * rateValue * 100) / 100;
      Promise.resolve().then(() => {
        setMirrorArsAmount(String(suggested));
      });
    }
  }, [mirrorAsIncome, currency, mirrorTouched, rateValue, netAmount]);

  const isWithholdingInvalid = grossNum > 0 && withholdingNum >= grossNum;
  const isMirrorInvalid =
    mirrorAsIncome &&
    currency !== 'ARS' &&
    (!mirrorArsAmount || Number(normalizeDecimalInput(mirrorArsAmount)) <= 0);

  const isFormInvalid =
    !selectedKey ||
    grossNum <= 0 ||
    isWithholdingInvalid ||
    isMirrorInvalid;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isFormInvalid) return;

    if (!selectedPos) {
      setError('Elegí una posición.');
      return;
    }

    setError(null);
    setSaving(true);

    try {
      const payload = {
        asset_id: selectedPos.asset_id,
        account_id: selectedPos.account_id,
        yield_type: yieldType,
        gross_amount: grossNum,
        withholding_tax: withholdingNum,
        currency,
        date,
        notes: notes.trim() || null,
        mirror_as_income: mirrorAsIncome,
        mirror_ars_amount:
          mirrorAsIncome && currency !== 'ARS'
            ? Number(normalizeDecimalInput(mirrorArsAmount))
            : undefined
      };

      const res = await createYield(payload);
      setSaving(false);
      if (!res.success) {
        setError(res.error || 'No se pudo registrar la renta.');
        return;
      }

      onSaved();
      if (mirrorAsIncome) {
        onRefreshNeeded?.();
      }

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
      <ModalShell title="Registrar renta" onClose={onClose}>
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
    <ModalShell title="Registrar renta" onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <ErrorBox message={error} />

        <Field label="Posición" hint="Instrumento y cuenta donde se cobra la renta">
          <select value={selectedKey} onChange={handlePositionChange} className={inputClass} required>
            {openPositions.length === 0 ? (
              <option value="">No hay posiciones abiertas</option>
            ) : (
              openPositions.map((p) => (
                <option key={`${p.asset_id}:${p.account_id}`} value={`${p.asset_id}:${p.account_id}`}>
                  {p.ticker} · {p.account_name} ({p.currency})
                </option>
              ))
            )}
          </select>
        </Field>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Tipo de renta">
            <select
              value={yieldType}
              onChange={(e) => setYieldType(e.target.value)}
              className={inputClass}
            >
              {YIELD_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </Field>

          <Field label="Moneda de cobro">
            <select
              value={currency}
              onChange={(e) => {
                setCurrencyTouched(true);
                setCurrency(e.target.value);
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

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Monto bruto">
            <input
              type="text"
              inputMode="decimal"
              required
              value={grossAmount}
              onChange={(e) => setGrossAmount(e.target.value)}
              className={inputClass}
              placeholder="0.00"
            />
          </Field>

          <Field label="Retención / impuestos">
            <input
              type="text"
              inputMode="decimal"
              value={withholdingTax}
              onChange={(e) => setWithholdingTax(e.target.value)}
              className={`${inputClass} ${isWithholdingInvalid ? 'border-rose-500 focus:ring-rose-500/50' : ''}`}
              placeholder="0.00"
            />
          </Field>
        </div>

        {isWithholdingInvalid && (
          <span className="block text-[11px] text-rose-400">
            La retención no puede ser mayor o igual al monto bruto.
          </span>
        )}

        <div className="bg-slate-800/50 rounded-xl p-3 text-xs flex justify-between items-center border border-slate-700/40">
          <span className="text-slate-400 font-medium">Neto a percibir:</span>
          <span className="font-semibold text-emerald-400 text-sm">
            {formatMoney(netAmount, currency)}
          </span>
        </div>

        <Field label="Fecha de cobro">
          <input
            type="date"
            required
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className={inputClass}
          />
        </Field>

        <Field label="Notas">
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className={inputClass}
            placeholder="Detalles opcionales..."
          />
        </Field>

        <div className="pt-2 border-t border-slate-800 space-y-3">
          <label className="flex items-center gap-2 text-xs font-medium text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={mirrorAsIncome}
              onChange={(e) => setMirrorAsIncome(e.target.checked)}
              className="rounded bg-slate-800 border-slate-700 text-emerald-500 focus:ring-emerald-500/50"
            />
            <span>Registrar también como ingreso en Transacciones</span>
          </label>

          {mirrorAsIncome && currency !== 'ARS' && (
            <Field
              label="Monto en pesos del ingreso"
              hint={
                activeRateObj
                  ? `Sugerido con ${rateTypeLabel(rateType)} del ${formatDate(activeRateObj.date)}`
                  : 'No hay cotización de referencia disponible. Indicá el valor en ARS.'
              }
            >
              <input
                type="text"
                inputMode="decimal"
                required
                value={mirrorArsAmount}
                onChange={(e) => {
                  setMirrorTouched(true);
                  setMirrorArsAmount(e.target.value);
                }}
                className={inputClass}
                placeholder="Monto en ARS"
              />
            </Field>
          )}
        </div>

        <div className="flex justify-end gap-2 pt-3 border-t border-slate-800">
          <button type="button" onClick={onClose} disabled={saving} className={secondaryButtonClass}>
            Cancelar
          </button>
          <button type="submit" disabled={saving || isFormInvalid} className={primaryButtonClass}>
            {saving ? 'Guardando...' : 'Registrar renta'}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}
