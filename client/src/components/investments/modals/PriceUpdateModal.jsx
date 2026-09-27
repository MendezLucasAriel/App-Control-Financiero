import React, { useState } from 'react';
import { ModalShell, Field, inputClass, primaryButtonClass, secondaryButtonClass, ErrorBox, WarningBox } from '../ui';
import { todayISO, priceDecimals } from '../labels';
import { formatMoney, formatDate, normalizeDecimalInput } from '../../../utils/format';
import { updateAssetPrice } from '../../../services/api';

export default function PriceUpdateModal({ asset, onClose, onSaved }) {
  const [price, setPrice] = useState('');
  const [date, setDate] = useState(todayISO());

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [savedWarnings, setSavedWarnings] = useState(null);

  const hasCurrentPrice = asset?.current_price !== null && asset?.current_price !== undefined;
  const isBond = asset?.asset_type === 'bond';

  const handleSubmit = async (e) => {
    e.preventDefault();
    const normPrice = normalizeDecimalInput(price);
    if (!normPrice || Number(normPrice) < 0) {
      setError('El precio debe ser 0 o mayor.');
      return;
    }

    setError(null);
    setSaving(true);

    try {
      const res = await updateAssetPrice(asset.id, {
        price: Number(normPrice),
        date
      });

      setSaving(false);
      if (!res.success) {
        setError(res.error || 'No se pudo actualizar el precio.');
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
      <ModalShell title={`Actualizar cotización · ${asset?.ticker}`} onClose={onClose}>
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
    <ModalShell title={`Actualizar cotización · ${asset?.ticker}`} onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <ErrorBox message={error} />

        <div className="bg-slate-800/50 rounded-xl p-3 text-xs space-y-1">
          <p className="text-slate-400">
            Precio actual:{' '}
            {hasCurrentPrice ? (
              <span className="font-semibold text-white">
                {formatMoney(asset.current_price, asset.currency, {
                  maxDecimals: priceDecimals(asset.current_price)
                })}{' '}
                · {formatDate(asset.last_price_date)}
              </span>
            ) : (
              <span className="text-slate-400 font-medium">Sin cotización</span>
            )}
          </p>
        </div>

        <Field label="Nuevo precio" hint={isBond ? 'Precio cada 100 VN' : undefined}>
          <input
            type="text"
            inputMode="decimal"
            required
            autoFocus
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            className={inputClass}
            placeholder={hasCurrentPrice ? String(asset.current_price) : '0.00'}
          />
        </Field>

        <Field label="Fecha de cotización">
          <input
            type="date"
            required
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className={inputClass}
          />
        </Field>

        <div className="flex justify-end gap-2 pt-3 border-t border-slate-800">
          <button type="button" onClick={onClose} disabled={saving} className={secondaryButtonClass}>
            Cancelar
          </button>
          <button type="submit" disabled={saving || !price.trim()} className={primaryButtonClass}>
            {saving ? 'Guardando...' : 'Guardar precio'}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}
