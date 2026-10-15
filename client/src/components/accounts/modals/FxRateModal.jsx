import React, { useState, useEffect, useCallback } from 'react';
import { Trash2 } from 'lucide-react';
import { ModalShell, Field, inputClass, primaryButtonClass, secondaryButtonClass, ErrorBox, WarningBox } from '../../common/ui';
import { RATE_TYPES, rateTypeLabel, todayISO } from '../labels';
import { formatMoney, formatDate, normalizeDecimalInput } from '../../../utils/format';
import { fetchFxRates, saveFxRate, deleteFxRate } from '../../../services/api';

export default function FxRateModal({ defaultRateType = 'ccl', onClose, onSaved }) {
  const [rateType, setRateType] = useState(defaultRateType || 'ccl');
  const [date, setDate] = useState(todayISO());
  const [arsPerUsd, setArsPerUsd] = useState('');
  const [recentRates, setRecentRates] = useState([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [savedWarnings, setSavedWarnings] = useState(null);

  const loadRecentRates = useCallback(async (type) => {
    try {
      const res = await fetchFxRates({ rate_type: type, limit: 5 });
      if (res.success) {
        setRecentRates(res.data || []);
      }
    } catch (err) {
      console.error('Error loading recent fx rates:', err);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react/set-state-in-effect -- load recent rates on type change
    loadRecentRates(rateType);
  }, [rateType, loadRecentRates]);

  const handleDeleteRate = async (id) => {
    if (!window.confirm('¿Eliminar esta cotización?')) return;
    try {
      const res = await deleteFxRate(id);
      if (res.success) {
        await loadRecentRates(rateType);
        onSaved();
      } else {
        setError(res.error || 'No se pudo eliminar la cotización.');
      }
    } catch (err) {
      setError(err.message || 'Error de conexión.');
    }
  };

  const normRate = normalizeDecimalInput(arsPerUsd);
  const numRate = normRate ? Number(normRate) : 0;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (numRate <= 0) {
      setError('La cotización debe ser un número mayor a 0.');
      return;
    }
    setError(null);
    setSaving(true);

    try {
      const res = await saveFxRate({
        date,
        rate_type: rateType,
        ars_per_usd: numRate
      });

      setSaving(false);
      if (!res.success) {
        setError(res.error || 'No se pudo guardar la cotización.');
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
      <ModalShell title="Cargar cotización" onClose={onClose}>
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
    <ModalShell title="Cargar cotización" onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <ErrorBox message={error} />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Tipo">
            <select
              value={rateType}
              onChange={(e) => setRateType(e.target.value)}
              className={inputClass}
            >
              {RATE_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </Field>

          <Field label="Fecha">
            <input
              type="date"
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className={inputClass}
            />
          </Field>
        </div>

        <Field label="Pesos por dólar (ARS/USD)">
          <input
            type="text"
            inputMode="decimal"
            required
            value={arsPerUsd}
            onChange={(e) => setArsPerUsd(e.target.value)}
            className={inputClass}
            placeholder="Ej: 1250,50"
          />
        </Field>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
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
            disabled={saving || numRate <= 0}
            className={primaryButtonClass}
          >
            {saving ? 'Guardando...' : 'Guardar'}
          </button>
        </div>

        {/* Últimas cotizaciones */}
        <div className="pt-4 border-t border-slate-800 space-y-2">
          <span className="block text-xs font-semibold text-slate-300">
            Últimas cotizaciones {rateTypeLabel(rateType)}
          </span>
          {recentRates.length === 0 ? (
            <p className="text-xs text-slate-500">No hay cotizaciones registradas para este tipo.</p>
          ) : (
            <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
              {recentRates.map((r) => (
                <div
                  key={r.id}
                  className="flex items-center justify-between text-xs p-2 rounded-lg bg-slate-800/40 border border-slate-800"
                >
                  <span className="text-slate-400">{formatDate(r.date)}</span>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-slate-200">
                      {formatMoney(r.ars_per_usd, 'ARS')}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleDeleteRate(r.id)}
                      className="p-1 rounded text-slate-500 hover:text-rose-400 hover:bg-slate-700/50 transition"
                      title="Eliminar cotización"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </form>
    </ModalShell>
  );
}
