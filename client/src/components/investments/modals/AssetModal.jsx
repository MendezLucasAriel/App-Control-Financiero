import React, { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { ModalShell, Field, inputClass, primaryButtonClass, secondaryButtonClass, ErrorBox, WarningBox } from '../ui';
import { ASSET_TYPES, CURRENCIES } from '../labels';
import { normalizeDecimalInput } from '../../../utils/format';
import { createAsset, updateAsset, deleteAsset } from '../../../services/api';

export default function AssetModal({ asset, onClose, onSaved }) {
  const isEditing = Boolean(asset);
  const hasTrades = Boolean(asset?.has_trades);

  const [ticker, setTicker] = useState(asset?.ticker || '');
  const [name, setName] = useState(asset?.name || '');
  const [assetType, setAssetType] = useState(asset?.asset_type || 'stock');
  const [currency, setCurrency] = useState(asset?.currency || 'USD');
  const [exchange, setExchange] = useState(asset?.exchange || '');
  const [isin, setIsin] = useState(asset?.isin || '');
  const [divisor, setDivisor] = useState(
    asset?.price_divisor !== undefined && asset?.price_divisor !== null
      ? String(asset.price_divisor)
      : (asset?.asset_type === 'bond' ? '100' : '1')
  );
  const [divisorTouched, setDivisorTouched] = useState(isEditing);
  const [currentPrice, setCurrentPrice] = useState(
    asset?.current_price !== null && asset?.current_price !== undefined ? String(asset.current_price) : ''
  );
  const [rateTna, setRateTna] = useState(
    asset?.rate_tna !== null && asset?.rate_tna !== undefined ? String(asset.rate_tna) : ''
  );
  const [maturityDate, setMaturityDate] = useState(asset?.maturity_date || '');
  const [notes, setNotes] = useState(asset?.notes || '');
  const [isActive, setIsActive] = useState(isEditing ? Boolean(asset.is_active) : true);

  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState(null);
  const [savedWarnings, setSavedWarnings] = useState(null);

  const handleTypeChange = (e) => {
    const newType = e.target.value;
    setAssetType(newType);
    if (!divisorTouched) {
      setDivisor(newType === 'bond' ? '100' : '1');
    }
  };

  const handleDivisorChange = (e) => {
    setDivisorTouched(true);
    setDivisor(e.target.value);
  };

  const trimmedIsin = isin.trim();
  const isinError = trimmedIsin.length > 0 && trimmedIsin.length !== 12
    ? 'El ISIN debe tener 12 caracteres (ej: US0378331005)'
    : null;

  const isPlazoFijo = assetType === 'plazo_fijo';

  const handleDelete = async () => {
    if (!asset || hasTrades) return;
    if (!window.confirm('¿Eliminar este activo? Solo se puede si no tiene operaciones.')) return;

    setDeleting(true);
    setError(null);
    try {
      const res = await deleteAsset(asset.id);
      setDeleting(false);
      if (!res.success) {
        setError(res.error || 'No se pudo eliminar el activo.');
        return;
      }
      onSaved();
      onClose();
    } catch (err) {
      setDeleting(false);
      setError(err.message || 'Error de conexión.');
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!ticker.trim()) {
      setError('El ticker es requerido.');
      return;
    }
    if (isinError) {
      setError(isinError);
      return;
    }
    if (isPlazoFijo) {
      const normTna = normalizeDecimalInput(rateTna);
      if (!normTna || Number(normTna) <= 0 || !maturityDate) {
        setError('Para plazos fijos, la TNA y el vencimiento son obligatorios.');
        return;
      }
    }

    setError(null);
    setSaving(true);

    try {
      const normDivisor = normalizeDecimalInput(divisor);
      const parsedDivisor = normDivisor ? Number(normDivisor) : (assetType === 'bond' ? 100 : 1);
      const normPrice = normalizeDecimalInput(currentPrice);

      const payload = {
        ticker: ticker.trim().toUpperCase(),
        name: name.trim() || null,
        asset_type: assetType,
        currency,
        exchange: exchange.trim(),
        isin: trimmedIsin ? trimmedIsin.toUpperCase() : null,
        price_divisor: parsedDivisor,
        current_price: normPrice !== '' ? Number(normPrice) : null,
        rate_tna: isPlazoFijo ? Number(normalizeDecimalInput(rateTna)) : null,
        maturity_date: isPlazoFijo ? maturityDate : null,
        notes: notes.trim() || null,
        ...(isEditing ? { is_active: isActive ? 1 : 0 } : {})
      };

      const res = isEditing ? await updateAsset(asset.id, payload) : await createAsset(payload);
      setSaving(false);
      if (!res.success) {
        setError(res.error || 'No se pudo guardar el activo.');
        return;
      }

      onSaved(res.data);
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
      <ModalShell title={isEditing ? 'Editar activo' : 'Nuevo activo'} onClose={onClose}>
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

  const isFormInvalid =
    !ticker.trim() ||
    Boolean(isinError) ||
    (isPlazoFijo && (!rateTna || !maturityDate));

  return (
    <ModalShell title={isEditing ? 'Editar activo' : 'Nuevo activo'} onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <ErrorBox message={error} />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Ticker">
            <input
              type="text"
              required
              maxLength={20}
              value={ticker}
              onChange={(e) => setTicker(e.target.value.toUpperCase())}
              className={inputClass}
              placeholder="Ej: AAPL, AL30, BTC"
            />
          </Field>

          <Field label="Nombre">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={inputClass}
              placeholder="Ej: Apple Inc., Bono USD 2030"
            />
          </Field>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Tipo">
            <select value={assetType} onChange={handleTypeChange} className={inputClass}>
              {ASSET_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </Field>

          <Field
            label="Moneda de cotización"
            hint={hasTrades ? 'No se puede cambiar: el activo tiene operaciones.' : 'Moneda en la que se compra y cotiza'}
          >
            <select
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
              disabled={hasTrades}
              className={`${inputClass} ${hasTrades ? 'opacity-60 cursor-not-allowed' : ''}`}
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
          <Field label="Bolsa / mercado">
            <input
              type="text"
              value={exchange}
              onChange={(e) => setExchange(e.target.value)}
              className={inputClass}
              placeholder="NYSE, NASDAQ, BYMA, Binance…"
            />
          </Field>

          <Field label="ISIN (opcional)" hint={isinError ? undefined : 'Código internacional de 12 caracteres'}>
            <input
              type="text"
              maxLength={12}
              value={isin}
              onChange={(e) => setIsin(e.target.value.toUpperCase())}
              className={`${inputClass} ${isinError ? 'border-rose-500 focus:ring-rose-500/50' : ''}`}
              placeholder="Ej: US0378331005"
            />
            {isinError && <span className="block text-[11px] text-rose-400 mt-1">{isinError}</span>}
          </Field>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field
            label="Divisor de precio"
            hint={hasTrades ? 'No se puede cambiar: el activo tiene operaciones.' : 'Los bonos argentinos cotizan cada 100 VN: usá 100'}
          >
            <input
              type="text"
              inputMode="decimal"
              value={divisor}
              onChange={handleDivisorChange}
              disabled={hasTrades}
              className={`${inputClass} ${hasTrades ? 'opacity-60 cursor-not-allowed' : ''}`}
              placeholder="1"
            />
          </Field>

          <Field label="Precio actual" hint="Opcional. Se puede actualizar luego.">
            <input
              type="text"
              inputMode="decimal"
              value={currentPrice}
              onChange={(e) => setCurrentPrice(e.target.value)}
              className={inputClass}
              placeholder="Ej: 230.50"
            />
          </Field>
        </div>

        {isPlazoFijo && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-slate-800/40 p-3 rounded-xl border border-slate-700/50">
            <Field label="TNA %" hint="Tasa nominal anual (obligatoria)">
              <input
                type="text"
                inputMode="decimal"
                required
                value={rateTna}
                onChange={(e) => setRateTna(e.target.value)}
                className={inputClass}
                placeholder="Ej: 36.5"
              />
            </Field>

            <Field label="Fecha de vencimiento" hint="Vencimiento del depósito">
              <input
                type="date"
                required
                value={maturityDate}
                onChange={(e) => setMaturityDate(e.target.value)}
                className={inputClass}
              />
            </Field>
          </div>
        )}

        <Field label="Notas">
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className={inputClass}
            placeholder="Observaciones opcionales..."
          />
        </Field>

        {isEditing && (
          <label className="flex items-center gap-2 pt-1 text-sm text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="rounded bg-slate-800 border-slate-700 text-emerald-500 focus:ring-emerald-500/50"
            />
            <span>Activo</span>
          </label>
        )}

        <div className="flex items-center justify-between pt-3 border-t border-slate-800">
          <div>
            {isEditing && !hasTrades && (
              <button
                type="button"
                onClick={handleDelete}
                disabled={deleting || saving}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium text-rose-400 hover:text-rose-300 hover:bg-rose-500/10 border border-rose-500/30 transition disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {deleting ? 'Eliminando...' : 'Eliminar activo'}
              </button>
            )}
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} disabled={saving || deleting} className={secondaryButtonClass}>
              Cancelar
            </button>
            <button type="submit" disabled={saving || deleting || isFormInvalid} className={primaryButtonClass}>
              {saving ? 'Guardando...' : 'Guardar'}
            </button>
          </div>
        </div>
      </form>
    </ModalShell>
  );
}
