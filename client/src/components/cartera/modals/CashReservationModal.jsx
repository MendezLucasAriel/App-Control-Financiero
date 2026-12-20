import React, { useState, useMemo } from 'react';
import { Loader2, Save, Wallet } from 'lucide-react';
import { ModalShell, Field, inputClass, primaryButtonClass, secondaryButtonClass, ErrorBox } from '../../common/ui';
import { formatMoney, normalizeDecimalInput } from '../../../utils/format';
import { createCarteraCashReservation, updateCarteraCashReservation } from '../../../services/api';

const CURRENCIES = ['USD', 'USDT', 'ARS'];

export default function CashReservationModal({
  reservation = null,
  accounts = [],
  categories = [],
  assets = [],
  onClose,
  onSaved
}) {
  const isEdit = Boolean(reservation?.id);
  const [accountId, setAccountId] = useState(
    reservation?.account_id ? String(reservation.account_id) : (accounts[0]?.account_id ? String(accounts[0].account_id) : '')
  );
  const [currency, setCurrency] = useState(reservation?.currency || 'USD');
  const [amount, setAmount] = useState(reservation?.amount != null ? String(reservation.amount) : '');
  const [targetCategoryId, setTargetCategoryId] = useState(
    reservation?.target_category_id ? String(reservation.target_category_id) : ''
  );
  const [targetAssetId, setTargetAssetId] = useState(
    reservation?.target_asset_id ? String(reservation.target_asset_id) : ''
  );
  const [note, setNote] = useState(reservation?.note || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const selectedAccount = useMemo(
    () => accounts.find((a) => String(a.account_id) === String(accountId)) || null,
    [accounts, accountId]
  );

  const availableInCurrency = selectedAccount ? (selectedAccount[currency] ?? 0) : null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    const normAmt = Number(normalizeDecimalInput(amount));
    if (!accountId) {
      setError('Elegí un broker o exchange.');
      return;
    }
    if (!Number.isFinite(normAmt) || normAmt <= 0) {
      setError('Ingresá un monto mayor a 0.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const payload = {
        account_id: Number(accountId),
        currency,
        amount: normAmt,
        target_category_id: targetCategoryId ? Number(targetCategoryId) : null,
        target_asset_id: targetAssetId ? Number(targetAssetId) : null,
        note: note.trim() || null
      };
      const res = isEdit
        ? await updateCarteraCashReservation(reservation.id, payload)
        : await createCarteraCashReservation(payload);
      if (res.success) {
        onSaved?.();
        onClose();
      } else {
        setError(res.error || 'No se pudo guardar la reserva.');
      }
    } catch (err) {
      setError(err.message || 'Error de conexión.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalShell
      title={isEdit ? 'Editar reserva de Cash' : 'Nueva reserva virtual de Cash'}
      onClose={onClose}
      maxWidth="max-w-lg"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <p className="text-xs text-slate-400">
          Etiquetá efectivo ya depositado en tus brokers para una compra o bloque futuro (ej. DCA en BTC o compra de Oro). No modifica el libro mayor de cuentas.
        </p>

        {error && <ErrorBox message={error} />}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Cuenta (Broker / Exchange)">
            <select
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
              className={inputClass}
              required
            >
              <option value="">Elegir cuenta…</option>
              {accounts.map((acc) => (
                <option key={acc.account_id} value={acc.account_id}>
                  {acc.account_name}
                </option>
              ))}
            </select>
          </Field>

          <Field label="Moneda">
            <select
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
              className={inputClass}
            >
              {CURRENCIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </Field>
        </div>

        <Field
          label="Monto a reservar"
          hint={
            availableInCurrency !== null
              ? `Saldo real en ${selectedAccount.account_name}: ${formatMoney(availableInCurrency, currency)}`
              : undefined
          }
        >
          <input
            type="text"
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className={`${inputClass} font-mono`}
            placeholder="500"
            required
          />
        </Field>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Bloque destino (opcional)">
            <select
              value={targetCategoryId}
              onChange={(e) => setTargetCategoryId(e.target.value)}
              className={inputClass}
            >
              <option value="">Sin bloque específico</option>
              {categories.filter((c) => !c.parent_id).map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </Field>

          <Field label="Activo destino (opcional)">
            <select
              value={targetAssetId}
              onChange={(e) => setTargetAssetId(e.target.value)}
              className={inputClass}
            >
              <option value="">Sin activo específico</option>
              {assets.map((a) => {
                const ticker = a.listings?.find((l) => l.is_primary)?.ticker || a.listings?.[0]?.ticker || '';
                return (
                  <option key={a.id} value={a.id}>
                    {ticker ? `${ticker} — ` : ''}{a.name}
                  </option>
                );
              })}
            </select>
          </Field>
        </div>

        <Field label="Nota (opcional)">
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className={inputClass}
            placeholder="Ej. BTC DCA escalonado si corrige 15%"
            maxLength={300}
          />
        </Field>

        <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-800">
          <button type="button" onClick={onClose} className={secondaryButtonClass}>
            Cancelar
          </button>
          <button type="submit" disabled={saving} className={primaryButtonClass}>
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : (isEdit ? <Save className="w-4 h-4" /> : <Wallet className="w-4 h-4" />)}
            {isEdit ? 'Guardar cambios' : 'Reservar Cash'}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}
