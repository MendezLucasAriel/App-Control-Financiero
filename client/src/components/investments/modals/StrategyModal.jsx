import React, { useState } from 'react';
import { Trash2, Plus, Loader2 } from 'lucide-react';
import {
  ModalShell,
  Field,
  inputClass,
  primaryButtonClass,
  secondaryButtonClass,
  ErrorBox,
  SegmentedControl
} from '../ui';
import { ALLOCATION_TYPES } from '../labels';
import { normalizeDecimalInput } from '../../../utils/format';
import { createStrategy, updateStrategy } from '../../../services/api';

const r2 = (n) => Math.round(n * 100) / 100;

export default function StrategyModal({ strategy, assets = [], onClose, onSaved }) {
  const isEditing = Boolean(strategy?.id);

  const [name, setName] = useState(strategy?.name || '');
  const [description, setDescription] = useState(strategy?.description || '');
  const [notes, setNotes] = useState(strategy?.notes || '');

  // Selectable assets: active assets + any asset already assigned in this strategy
  const selectableAssets = assets.filter(
    (a) => (a.is_active !== 0 && a.is_active !== false) || strategy?.allocations?.some((sa) => sa.asset_id === a.id)
  );

  const defaultAssetId = selectableAssets[0]?.id ? String(selectableAssets[0].id) : '';

  const [rows, setRows] = useState(() => {
    if (strategy?.allocations && strategy.allocations.length > 0) {
      return strategy.allocations.map((a) => ({
        id: Math.random().toString(36).slice(2),
        rowType: a.asset_id !== null && a.asset_id !== undefined ? 'asset' : 'type',
        asset_id: a.asset_id !== null && a.asset_id !== undefined ? String(a.asset_id) : '',
        asset_type: a.asset_type || 'stock',
        target_weight_pct:
          a.target_weight_pct !== null && a.target_weight_pct !== undefined ? String(a.target_weight_pct) : '',
        notes: a.notes || ''
      }));
    }
    return [
      {
        id: Math.random().toString(36).slice(2),
        rowType: 'asset',
        asset_id: defaultAssetId,
        asset_type: 'stock',
        target_weight_pct: '',
        notes: ''
      }
    ];
  });

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const updateRow = (index, updates) => {
    setRows((prev) => {
      const next = [...prev];
      const updated = { ...next[index], ...updates };
      // When switching to asset and no asset_id is set, default to first selectable asset
      if (updates.rowType === 'asset' && !updated.asset_id && selectableAssets.length > 0) {
        updated.asset_id = String(selectableAssets[0].id);
      }
      // When switching to type and no asset_type is set, default to stock
      if (updates.rowType === 'type' && !updated.asset_type) {
        updated.asset_type = 'stock';
      }
      next[index] = updated;
      return next;
    });
  };

  const addRow = () => {
    setRows((prev) => [
      ...prev,
      {
        id: Math.random().toString(36).slice(2),
        rowType: selectableAssets.length > 0 ? 'asset' : 'type',
        asset_id: defaultAssetId,
        asset_type: 'stock',
        target_weight_pct: '',
        notes: ''
      }
    ]);
  };

  const removeRow = (index) => {
    setRows((prev) => prev.filter((_, i) => i !== index));
  };

  // Calculations & Validations
  const sum = rows.reduce((s, r) => {
    const norm = normalizeDecimalInput(r.target_weight_pct);
    const n = norm !== '' ? Number(norm) : 0;
    return s + (Number.isFinite(n) && n > 0 ? n : 0);
  }, 0);
  const roundedSum = r2(sum);
  const isSumValid = Math.abs(sum - 100) <= 0.01;

  // Duplicate key check
  const seenKeys = new Set();
  let hasDuplicate = false;
  for (const r of rows) {
    const key =
      r.rowType === 'asset'
        ? r.asset_id
          ? `asset:${r.asset_id}`
          : ''
        : r.asset_type
        ? `type:${r.asset_type}`
        : '';
    if (key) {
      if (seenKeys.has(key)) hasDuplicate = true;
      seenKeys.add(key);
    }
  }

  const isNameValid = name.trim().length > 0;
  const hasRows = rows.length >= 1;
  const allRowsValid = rows.every((r) => {
    const hasKey = r.rowType === 'asset' ? Boolean(r.asset_id) : Boolean(r.asset_type);
    const norm = normalizeDecimalInput(r.target_weight_pct);
    const n = norm !== '' ? Number(norm) : 0;
    return hasKey && Number.isFinite(n) && n > 0 && n <= 100;
  });

  const canSave = isNameValid && hasRows && allRowsValid && !hasDuplicate && isSumValid && !saving;

  let sumStatusColor = 'bg-emerald-500';
  let sumDiffText = '';
  if (isSumValid) {
    sumStatusColor = 'bg-emerald-500';
  } else if (sum < 100 - 0.01) {
    sumStatusColor = 'bg-amber-500';
    sumDiffText = ` · faltan ${r2(100 - sum)}%`;
  } else {
    sumStatusColor = 'bg-rose-500';
    sumDiffText = ` · sobran ${r2(sum - 100)}%`;
  }

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!canSave) return;

    setSaving(true);
    setError(null);

    const payload = {
      name: name.trim(),
      description: description.trim() || null,
      notes: notes.trim() || null,
      allocations: rows.map((r) => {
        const isAsset = r.rowType === 'asset';
        return {
          ...(isAsset ? { asset_id: Number(r.asset_id) } : { asset_type: r.asset_type }),
          target_weight_pct: Number(normalizeDecimalInput(r.target_weight_pct)),
          notes: r.notes.trim() || null
        };
      })
    };

    try {
      const res = isEditing
        ? await updateStrategy(strategy.id, payload)
        : await createStrategy(payload);

      if (!res?.success) {
        setError(res?.error || 'Ocurrió un error al guardar la estrategia.');
        setSaving(false);
        return;
      }

      onSaved?.(res.data);
      onClose();
    } catch (err) {
      setError(err.message || 'Error de conexión.');
      setSaving(false);
    }
  };

  return (
    <ModalShell
      title={isEditing ? 'Editar estrategia' : 'Nueva estrategia'}
      onClose={onClose}
      maxWidth="max-w-2xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && <ErrorBox message={error} />}

        {/* Datos principales */}
        <div className="space-y-3">
          <Field label="Nombre">
            <input
              type="text"
              required
              maxLength={80}
              placeholder="Ej: All-Weather 2026, Core + Cripto..."
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={inputClass}
            />
          </Field>

          <Field label="Descripción" hint="Resumen corto de la estrategia (opcional)">
            <input
              type="text"
              placeholder="Ej: Cartera diversificada de bajo riesgo"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className={inputClass}
            />
          </Field>

          <Field label="Notas / tesis de inversión" hint="Tesis, objetivos de largo plazo o reglas de rebalanceo (opcional)">
            <textarea
              rows={3}
              placeholder="Detalles sobre por qué elegiste esta ponderación..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className={inputClass}
            />
          </Field>
        </div>

        {/* Editor de asignaciones */}
        <div className="space-y-3 pt-2">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold text-white uppercase tracking-wider">
              Asignaciones objetivo
            </h4>
            <span className="text-[11px] text-slate-400">
              {rows.length} {rows.length === 1 ? 'asignación' : 'asignaciones'}
            </span>
          </div>

          <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
            {rows.map((row, idx) => (
              <div
                key={row.id}
                className="p-2.5 rounded-xl bg-slate-950/60 border border-slate-800 flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
              >
                {/* Tipo de fila: Activo o Clase */}
                <div className="shrink-0">
                  <SegmentedControl
                    options={[
                      { value: 'asset', label: 'Activo' },
                      { value: 'type', label: 'Clase' }
                    ]}
                    value={row.rowType}
                    onChange={(val) => updateRow(idx, { rowType: val })}
                  />
                </div>

                {/* Selector específico */}
                <div className="flex-1 min-w-[140px]">
                  {row.rowType === 'asset' ? (
                    <select
                      value={row.asset_id}
                      onChange={(e) => updateRow(idx, { asset_id: e.target.value })}
                      className={`${inputClass} text-xs py-1.5`}
                    >
                      {selectableAssets.length === 0 ? (
                        <option value="">Sin activos disponibles</option>
                      ) : (
                        selectableAssets.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.ticker}
                            {a.exchange ? ` · ${a.exchange}` : ''}
                          </option>
                        ))
                      )}
                    </select>
                  ) : (
                    <select
                      value={row.asset_type}
                      onChange={(e) => updateRow(idx, { asset_type: e.target.value })}
                      className={`${inputClass} text-xs py-1.5`}
                    >
                      {ALLOCATION_TYPES.map((t) => (
                        <option key={t.value} value={t.value}>
                          {t.label}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                {/* Peso % */}
                <div className="w-24 shrink-0 relative">
                  <input
                    type="text"
                    inputMode="decimal"
                    placeholder="0"
                    value={row.target_weight_pct}
                    onChange={(e) => updateRow(idx, { target_weight_pct: e.target.value })}
                    className={`${inputClass} text-xs py-1.5 pr-6 text-right font-mono`}
                  />
                  <span className="absolute right-2 top-2 text-[11px] text-slate-500 font-bold pointer-events-none">
                    %
                  </span>
                </div>

                {/* Notas de la asignación */}
                <div className="w-28 sm:w-32 shrink-0">
                  <input
                    type="text"
                    placeholder="Notas"
                    value={row.notes}
                    onChange={(e) => updateRow(idx, { notes: e.target.value })}
                    className={`${inputClass} text-xs py-1.5`}
                  />
                </div>

                {/* Botón quitar */}
                <button
                  type="button"
                  onClick={() => removeRow(idx)}
                  className="p-1.5 text-slate-400 hover:text-rose-400 hover:bg-slate-800 rounded-lg transition shrink-0 self-end sm:self-auto"
                  title="Quitar asignación"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>

          {/* Botón agregar asignación */}
          <div className="flex items-center justify-between pt-1">
            <button
              type="button"
              onClick={addRow}
              className={secondaryButtonClass}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Agregar asignación</span>
            </button>
          </div>

          {/* Barra de suma */}
          <div className="space-y-1.5 pt-2">
            <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
              <div
                className={`h-full transition-all duration-200 ${sumStatusColor}`}
                style={{ width: `${Math.min(sum, 100)}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>
                Suma: <strong className="text-slate-200 font-mono">{roundedSum}%</strong>
                {sumDiffText}
              </span>
            </div>
          </div>

          {/* Alerta de claves repetidas */}
          {hasDuplicate && (
            <p className="text-xs text-rose-400 font-medium">Hay asignaciones repetidas.</p>
          )}
        </div>

        {/* Acciones */}
        <div className="flex items-center justify-end gap-2 pt-4 border-t border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className={secondaryButtonClass}
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={!canSave}
            className={primaryButtonClass}
          >
            {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{saving ? 'Guardando...' : 'Guardar'}</span>
          </button>
        </div>
      </form>
    </ModalShell>
  );
}
