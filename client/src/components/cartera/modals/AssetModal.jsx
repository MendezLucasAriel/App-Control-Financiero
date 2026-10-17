import React, { useState } from 'react';
import { Trash2, Loader2 } from 'lucide-react';
import {
  ModalShell,
  Field,
  inputClass,
  primaryButtonClass,
  secondaryButtonClass,
  ErrorBox
} from '../../common/ui';
import { ASSET_CLASSES, CALLS } from '../labels';
import { formatDate } from '../../../utils/format';

const isValidExchange = (ex) => typeof ex === 'string' && /^[A-Z0-9]{1,10}$/.test(ex.trim().toUpperCase());
import {
  updateCarteraAsset,
  deleteCarteraAsset,
  deleteCarteraListing
} from '../../../services/api';

export default function AssetModal({ asset, categories = [], onClose, onSaved }) {
  const [name, setName] = useState(asset.name || '');
  const [assetClass, setAssetClass] = useState(asset.asset_class || 'stock');
  const [categoryId, setCategoryId] = useState(asset.category_id ?? '');
  const [isin, setIsin] = useState(asset.isin || '');
  const [country, setCountry] = useState(asset.country || '');
  const [sector, setSector] = useState(asset.sector || '');
  const [industry, setIndustry] = useState(asset.industry || '');
  const [description, setDescription] = useState(asset.description || '');
  const [myCall, setMyCall] = useState(asset.my_call || '');
  const [myThesis, setMyThesis] = useState(asset.my_thesis || '');
  const [notes, setNotes] = useState(asset.notes || '');
  const [isActive, setIsActive] = useState(Boolean(asset.is_active));

  const [listings, setListings] = useState(asset.listings || []);
  const [deletingListingId, setDeletingListingId] = useState(null);

  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState(null);

  const handleDeleteListing = async (listingId) => {
    if (!window.confirm('¿Eliminar esta cotización?')) return;

    setDeletingListingId(listingId);
    setError(null);
    try {
      const res = await deleteCarteraListing(listingId);
      if (res.success) {
        setListings((prev) => prev.filter((l) => l.id !== listingId));
        onSaved?.();
      } else {
        setError(res.error || 'Error al eliminar la cotización.');
      }
    } catch (err) {
      setError(err.message || 'Error de conexión.');
    } finally {
      setDeletingListingId(null);
    }
  };

  const handleDeleteAsset = async () => {
    if (
      !window.confirm(
        '¿Eliminar este activo del catálogo? Se eliminarán también sus cotizaciones y seguimiento en watchlists.'
      )
    ) {
      return;
    }

    setDeleting(true);
    setError(null);
    try {
      const res = await deleteCarteraAsset(asset.id);
      if (res.success) {
        onSaved?.();
        onClose();
      } else {
        setError(res.error || 'Error al eliminar el activo.');
      }
    } catch (err) {
      setError(err.message || 'Error de conexión.');
    } finally {
      setDeleting(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('El nombre del activo es obligatorio.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const payload = {
        name: name.trim(),
        asset_class: assetClass,
        category_id: categoryId ? Number(categoryId) : null,
        isin: isin.trim() ? isin.trim().toUpperCase() : null,
        country: country.trim() || null,
        sector: sector.trim() || null,
        industry: industry.trim() || null,
        description: description.trim() || null,
        my_call: myCall || null,
        my_thesis: myThesis.trim() || null,
        notes: notes.trim() || null,
        is_active: isActive ? 1 : 0
      };

      const res = await updateCarteraAsset(asset.id, payload);
      setSaving(false);

      if (res.success) {
        onSaved?.();
        onClose();
      } else {
        setError(res.error || 'Error al guardar el activo.');
      }
    } catch (err) {
      setSaving(false);
      setError(err.message || 'Error de conexión.');
    }
  };

  return (
    <ModalShell title="Editar activo" onClose={onClose} maxWidth="max-w-2xl">
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && <ErrorBox message={error} />}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Nombre del activo">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={inputClass}
              maxLength={120}
              required
            />
          </Field>

          <Field label="Clase de activo">
            <select
              value={assetClass}
              onChange={(e) => setAssetClass(e.target.value)}
              className={inputClass}
              required
            >
              {ASSET_CLASSES.map((cls) => (
                <option key={cls.value} value={cls.value}>
                  {cls.label}
                </option>
              ))}
            </select>
          </Field>

          <Field label="Categoría">
            <select
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className={inputClass}
            >
              <option value="">Sin categoría</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>

          <Field label="ISIN" hint="Código de 12 caracteres">
            <input
              type="text"
              value={isin}
              onChange={(e) => setIsin(e.target.value.toUpperCase())}
              className={`${inputClass} font-mono`}
              placeholder="US0378331005"
              maxLength={12}
            />
          </Field>

          <Field label="País">
            <input
              type="text"
              value={country}
              onChange={(e) => setCountry(e.target.value)}
              className={inputClass}
              maxLength={80}
            />
          </Field>

          <Field label="Sector">
            <input
              type="text"
              value={sector}
              onChange={(e) => setSector(e.target.value)}
              className={inputClass}
              maxLength={80}
            />
          </Field>

          <Field label="Industria">
            <input
              type="text"
              value={industry}
              onChange={(e) => setIndustry(e.target.value)}
              className={inputClass}
              maxLength={80}
            />
          </Field>

          <Field label="Call propio">
            <div className="space-y-1">
              <select
                value={myCall}
                onChange={(e) => setMyCall(e.target.value)}
                className={inputClass}
              >
                <option value="">Sin call</option>
                {CALLS.map((call) => (
                  <option key={call.value} value={call.value}>
                    {call.label}
                  </option>
                ))}
              </select>
              {asset.my_call_updated_at && (
                <span className="block text-[11px] text-slate-500">
                  Actualizado el {formatDate(asset.my_call_updated_at.slice(0, 10))}
                </span>
              )}
            </div>
          </Field>

          <div className="sm:col-span-2">
            <Field label="Descripción de la empresa / activo">
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className={`${inputClass} resize-y min-h-[60px]`}
                rows={2}
                maxLength={2000}
              />
            </Field>
          </div>

          <div className="sm:col-span-2">
            <Field label="Tesis propia">
              <textarea
                value={myThesis}
                onChange={(e) => setMyThesis(e.target.value)}
                className={`${inputClass} resize-y min-h-[80px]`}
                placeholder="Argumentos de inversión, catalizadores y riesgos..."
                rows={3}
                maxLength={4000}
              />
            </Field>
          </div>

          <div className="sm:col-span-2">
            <Field label="Notas">
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className={`${inputClass} resize-y min-h-[50px]`}
                placeholder="Notas u observaciones breves..."
                rows={2}
                maxLength={500}
              />
            </Field>
          </div>

          <div className="sm:col-span-2">
            <label className="flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="rounded border-slate-700 bg-slate-800 text-emerald-500 focus:ring-emerald-500/50"
              />
              <span className="text-xs font-medium text-slate-200">Activo (visible en operaciones)</span>
            </label>
          </div>
        </div>

        {/* Sección Cotizaciones */}
        <div className="pt-4 border-t border-slate-800 space-y-2">
          <h4 className="text-xs font-semibold text-slate-300 uppercase tracking-wider">
            Cotizaciones ({listings.length})
          </h4>
          <div className="space-y-1.5">
            {listings.map((l) => (
              <div
                key={l.id}
                className="flex items-center justify-between p-2.5 bg-slate-800/40 rounded-xl border border-slate-700/50"
              >
                <div className="flex items-center gap-2">
                  <span className="font-bold text-white text-sm font-mono">{l.ticker}</span>
                  <span className="text-[10px] font-semibold tracking-wider px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700">
                    {isValidExchange(l.exchange) ? l.exchange : (l.exchange || 'US')}
                  </span>
                  <span className="text-xs text-slate-400">· {l.currency}</span>
                  {Boolean(l.is_primary) && (
                    <span className="text-[10px] font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 px-2 py-0.5 rounded-full">
                      Principal
                    </span>
                  )}
                </div>

                {listings.length > 1 && !l.is_primary && (
                  <button
                    type="button"
                    onClick={() => handleDeleteListing(l.id)}
                    disabled={deletingListingId === l.id}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-slate-700/60 transition disabled:opacity-40"
                    title="Eliminar cotización"
                  >
                    {deletingListingId === l.id ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Trash2 className="w-4 h-4" />
                    )}
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Botones de acción */}
        <div className="flex items-center justify-between pt-4 border-t border-slate-800">
          <button
            type="button"
            onClick={handleDeleteAsset}
            disabled={deleting || saving}
            className="inline-flex items-center gap-1.5 bg-rose-600/20 hover:bg-rose-600 text-rose-300 hover:text-white border border-rose-500/30 rounded-xl px-3.5 py-2 text-xs font-semibold transition disabled:opacity-50"
          >
            {deleting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
            Eliminar activo
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className={secondaryButtonClass}
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving || deleting || !name.trim()}
              className={primaryButtonClass}
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
              Guardar
            </button>
          </div>
        </div>
      </form>
    </ModalShell>
  );
}
