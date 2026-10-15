import React, { useState } from 'react';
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

  const availableTargets = activeAccounts.filter((a) => String(a.id) !== String(sourceAccountId));

  const handleSourceChange = (e) => {
    const newSourceId = e.target.value;
    setSourceAccountId(newSourceId);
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

  const handleSubmit = async (e) => {
    e.preventDefault();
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
      const res = await createTransfer({
        source_account_id: Number(sourceAccountId),
        target_account_id: Number(targetAccountId),
        currency,
        amount: monto,
        fee: comision,
        date,
        notes: notes.trim()
      });

      setSaving(false);
      if (!res.success) {
        setError(res.error || 'No se pudo registrar la transferencia.');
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
              onChange={(e) => setTargetAccountId(e.target.value)}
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

          <Field label="Monto que llega al destino">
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

          <Field label="Comisión" hint="Se cobra además en la cuenta de origen">
            <input
              type="text"
              inputMode="decimal"
              value={fee}
              onChange={(e) => setFee(e.target.value)}
              className={inputClass}
              placeholder="0,00"
            />
          </Field>
        </div>

        {/* Vista previa */}
        <div className="bg-slate-800/50 rounded-xl p-3 text-xs space-y-1 text-slate-300">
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
        {isInsufficient && (
          <WarningBox
            items={[
              `Saldo insuficiente: ${sourceAcc?.name} tiene ${formatMoney(sourceBal, currency)}; quedará en ${formatMoney(resultingSourceBal, currency)}. Podés guardar igual.`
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
          <button
            type="submit"
            disabled={saving || monto <= 0 || !sourceAccountId || !targetAccountId}
            className={primaryButtonClass}
          >
            {saving ? 'Guardando...' : 'Guardar'}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}
