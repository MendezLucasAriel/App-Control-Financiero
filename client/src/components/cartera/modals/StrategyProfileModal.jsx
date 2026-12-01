import React, { useState, useMemo } from 'react';
import { Loader2, Save, Trash2 } from 'lucide-react';
import { ModalShell, Field, inputClass, primaryButtonClass, secondaryButtonClass, ErrorBox } from '../../common/ui';
import { normalizeDecimalInput } from '../../../utils/format';
import {
  createCarteraStrategyProfile,
  updateCarteraStrategyProfile,
  deleteCarteraStrategyProfile,
  updateCarteraStrategyTargets
} from '../../../services/api';

const toNum = (v) => {
  const n = Number(normalizeDecimalInput(String(v ?? '')));
  return Number.isFinite(n) ? n : 0;
};

const compactNumInputClass =
  'w-16 bg-slate-950 border border-slate-700 rounded-xl px-2 py-1 text-right font-mono text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/40';

export default function StrategyProfileModal({ profile = null, categories = [], roles = [], onClose, onSaved }) {
  const isEdit = Boolean(profile?.id && profile.id > 0);

  const [name, setName] = useState(profile?.name || '');
  const [bandMarginPct, setBandMarginPct] = useState(String(profile?.band_margin_pct ?? 0.5));
  const [maxBlockPct, setMaxBlockPct] = useState(
    profile?.max_single_asset_block_pct != null ? String(profile.max_single_asset_block_pct) : '40'
  );
  const [maxPortfolioPct, setMaxPortfolioPct] = useState(
    profile?.max_single_asset_portfolio_pct != null ? String(profile.max_single_asset_portfolio_pct) : '15'
  );
  const [cashMinPct, setCashMinPct] = useState(String(profile?.cash_min_pct ?? 0));
  const [cashMaxPct, setCashMaxPct] = useState(String(profile?.cash_max_pct ?? 0));
  const [notes, setNotes] = useState(profile?.notes || '');

  const initialTargetsMap = useMemo(() => {
    const map = {};
    for (const t of profile?.targets || []) {
      map[t.category_id] = {
        min_pct: String(t.min_pct ?? 0),
        target_pct: String(t.target_pct ?? 0),
        max_pct: String(t.max_pct ?? 0)
      };
    }
    return map;
  }, [profile]);

  const [targetsState, setTargetsState] = useState(initialTargetsMap);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState(null);

  const { topBlocks, childrenByParent } = useMemo(() => {
    const tops = [];
    const byParent = new Map();
    for (const c of categories) {
      if (c.parent_id) {
        if (!byParent.has(c.parent_id)) byParent.set(c.parent_id, []);
        byParent.get(c.parent_id).push(c);
      } else {
        tops.push(c);
      }
    }
    return { topBlocks: tops, childrenByParent: byParent };
  }, [categories]);

  const setTargetField = (catId, field, value) => {
    setTargetsState((prev) => ({
      ...prev,
      [catId]: {
        min_pct: prev[catId]?.min_pct ?? '0',
        target_pct: prev[catId]?.target_pct ?? '0',
        max_pct: prev[catId]?.max_pct ?? '0',
        [field]: value
      }
    }));
  };

  const roleBySlug = useMemo(() => {
    const map = new Map();
    for (const r of roles || []) {
      if (r?.slug) map.set(String(r.slug).toLowerCase(), r);
    }
    return map;
  }, [roles]);

  const sumTopTargets = useMemo(() => {
    let minS = 0;
    let tgtS = 0;
    let maxS = 0;
    for (const b of topBlocks) {
      const slug = String(b.role_group || 'risk').toLowerCase();
      const behavior = roleBySlug.get(slug)?.behavior || (slug === 'tactical' ? 'tactical' : slug === 'discarded' ? 'discarded' : 'structural');
      if (behavior !== 'structural') continue;
      const t = targetsState[b.id];
      if (!t) continue;
      minS += toNum(t.min_pct);
      tgtS += toNum(t.target_pct);
      maxS += toNum(t.max_pct);
    }
    return { minS, tgtS, maxS };
  }, [topBlocks, targetsState, roleBySlug]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('El nombre del perfil es obligatorio.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const payload = {
        name: name.trim(),
        band_margin_pct: toNum(bandMarginPct),
        max_single_asset_block_pct: maxBlockPct.trim() === '' ? null : toNum(maxBlockPct),
        max_single_asset_portfolio_pct: maxPortfolioPct.trim() === '' ? null : toNum(maxPortfolioPct),
        cash_min_pct: toNum(cashMinPct),
        cash_max_pct: toNum(cashMaxPct),
        notes: notes.trim() || null
      };

      const profRes = isEdit
        ? await updateCarteraStrategyProfile(profile.id, payload)
        : await createCarteraStrategyProfile(payload);

      if (!profRes.success) {
        setError(profRes.error || 'Error al guardar el perfil.');
        setSaving(false);
        return;
      }

      const savedId = profRes.data.id;
      const targetsPayload = [];
      for (const c of categories) {
        const t = targetsState[c.id];
        if (!t) continue;
        const minV = toNum(t.min_pct);
        const maxV = toNum(t.max_pct);
        const tgtV = t.target_pct !== '' ? toNum(t.target_pct) : Math.round(((minV + maxV) / 2) * 100) / 100;
        if (minV > 0 || tgtV > 0 || maxV > 0) {
          targetsPayload.push({
            category_id: c.id,
            min_pct: minV,
            target_pct: tgtV,
            max_pct: maxV
          });
        }
      }

      const tgtRes = await updateCarteraStrategyTargets(savedId, targetsPayload);
      if (!tgtRes.success) {
        setError(tgtRes.error || 'El perfil se guardó, pero hubo un error en las bandas.');
        setSaving(false);
        return;
      }

      onSaved?.(savedId);
      onClose();
    } catch (err) {
      setError(err.message || 'Error de conexión.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!isEdit) return;
    if (!window.confirm(`¿Eliminar el perfil «${profile.name}»?`)) return;
    setDeleting(true);
    setError(null);
    try {
      const res = await deleteCarteraStrategyProfile(profile.id);
      if (res.success) {
        onSaved?.(null);
        onClose();
      } else {
        setError(res.error || 'No se pudo eliminar el perfil.');
      }
    } catch (err) {
      setError(err.message || 'Error de conexión.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <ModalShell
      title={isEdit ? `Editar perfil: ${profile.name}` : 'Nuevo perfil de estrategia'}
      onClose={onClose}
      maxWidth="max-w-3xl"
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        {error && <ErrorBox message={error} />}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Field label="Nombre del perfil">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={inputClass}
              placeholder="Ej. Mi Plan, Agresivo..."
              maxLength={50}
              required
            />
          </Field>
          <Field label="Margen de banda ±m (%)" hint="Umbral para En Piso / En Techo">
            <input
              type="text"
              inputMode="decimal"
              value={bandMarginPct}
              onChange={(e) => setBandMarginPct(e.target.value)}
              className={`${inputClass} font-mono`}
              placeholder="0.5"
            />
          </Field>
          <Field label="Cash banda (% Mín – Máx)" hint="0–0 = informativo">
            <div className="flex items-center gap-2">
              <input
                type="text"
                inputMode="decimal"
                value={cashMinPct}
                onChange={(e) => setCashMinPct(e.target.value)}
                className={`${inputClass} font-mono`}
                placeholder="0"
              />
              <span className="text-slate-500">–</span>
              <input
                type="text"
                inputMode="decimal"
                value={cashMaxPct}
                onChange={(e) => setCashMaxPct(e.target.value)}
                className={`${inputClass} font-mono`}
                placeholder="0"
              />
            </div>
          </Field>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Tope individual en bloque (%)" hint="Solo acciones / CEDEARs (ETFs exentos)">
            <input
              type="text"
              inputMode="decimal"
              value={maxBlockPct}
              onChange={(e) => setMaxBlockPct(e.target.value)}
              className={`${inputClass} font-mono`}
              placeholder="40"
            />
          </Field>
          <Field label="Tope individual en cartera total (%)" hint="Solo acciones / CEDEARs">
            <input
              type="text"
              inputMode="decimal"
              value={maxPortfolioPct}
              onChange={(e) => setMaxPortfolioPct(e.target.value)}
              className={`${inputClass} font-mono`}
              placeholder="15"
            />
          </Field>
        </div>

        {/* Bands table */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
              Bandas objetivo por bloque (%)
            </h4>
            <span className="text-xs font-mono text-slate-400">
              Suma Nivel 1: Mín {sumTopTargets.minS.toFixed(1)}% · Obj {sumTopTargets.tgtS.toFixed(1)}% · Máx {sumTopTargets.maxS.toFixed(1)}%
            </span>
          </div>

          <div className="max-h-72 overflow-y-auto border border-slate-800 rounded-xl divide-y divide-slate-800/70">
            {topBlocks.length === 0 ? (
              <p className="p-4 text-xs text-slate-400 text-center">
                Creá bloques primero para asignar bandas.
              </p>
            ) : (
              topBlocks.map((b) => {
                const bt = targetsState[b.id] || { min_pct: '0', target_pct: '0', max_pct: '0' };
                const kids = childrenByParent.get(b.id) || [];
                return (
                  <React.Fragment key={b.id}>
                    <div className="flex flex-wrap items-center gap-2 px-3 py-2 bg-slate-900/60">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: b.color || '#6366f1' }}
                      />
                      <span className="text-xs font-semibold text-white flex-1 min-w-[130px]">
                        {b.name}
                        <span className="ml-1.5 text-[10px] font-normal text-slate-400">
                          ({roleBySlug.get(String(b.role_group || 'risk').toLowerCase())?.name || b.role_group})
                        </span>
                      </span>
                      <div className="flex items-center gap-1.5 text-xs">
                        <input
                          type="text"
                          inputMode="decimal"
                          value={bt.min_pct}
                          onChange={(e) => setTargetField(b.id, 'min_pct', e.target.value)}
                          className={compactNumInputClass}
                          placeholder="Mín"
                          title="Mínimo %"
                        />
                        <input
                          type="text"
                          inputMode="decimal"
                          value={bt.target_pct}
                          onChange={(e) => setTargetField(b.id, 'target_pct', e.target.value)}
                          className={compactNumInputClass}
                          placeholder="Obj"
                          title="Objetivo %"
                        />
                        <input
                          type="text"
                          inputMode="decimal"
                          value={bt.max_pct}
                          onChange={(e) => setTargetField(b.id, 'max_pct', e.target.value)}
                          className={compactNumInputClass}
                          placeholder="Máx"
                          title="Máximo %"
                        />
                      </div>
                    </div>

                    {kids.map((ch) => {
                      const ct = targetsState[ch.id] || { min_pct: '0', target_pct: '0', max_pct: '0' };
                      return (
                        <div key={ch.id} className="flex flex-wrap items-center gap-2 pl-8 pr-3 py-1.5 bg-slate-950/40">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: ch.color || '#8b5cf6' }}
                          />
                          <span className="text-xs text-slate-300 flex-1 min-w-[120px]">
                            ↳ {ch.name} <span className="text-[10px] text-slate-500">(base 100% interno)</span>
                          </span>
                          <div className="flex items-center gap-1.5 text-xs">
                            <input
                              type="text"
                              inputMode="decimal"
                              value={ct.min_pct}
                              onChange={(e) => setTargetField(ch.id, 'min_pct', e.target.value)}
                              className={compactNumInputClass}
                              placeholder="Mín"
                            />
                            <input
                              type="text"
                              inputMode="decimal"
                              value={ct.target_pct}
                              onChange={(e) => setTargetField(ch.id, 'target_pct', e.target.value)}
                              className={compactNumInputClass}
                              placeholder="Obj"
                            />
                            <input
                              type="text"
                              inputMode="decimal"
                              value={ct.max_pct}
                              onChange={(e) => setTargetField(ch.id, 'max_pct', e.target.value)}
                              className={compactNumInputClass}
                              placeholder="Máx"
                            />
                          </div>
                        </div>
                      );
                    })}
                  </React.Fragment>
                );
              })
            )}
          </div>
        </div>

        <Field label="Notas (opcional)">
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className={inputClass}
            placeholder="Criterio o perfil de riesgo..."
            maxLength={500}
          />
        </Field>

        <div className="flex items-center justify-between pt-3 border-t border-slate-800">
          {isEdit ? (
            <button
              type="button"
              onClick={handleDelete}
              disabled={deleting}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium text-rose-400 hover:bg-rose-500/10 border border-rose-500/30 transition disabled:opacity-50"
            >
              {deleting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
              Eliminar perfil
            </button>
          ) : (
            <div />
          )}

          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className={secondaryButtonClass}>
              Cancelar
            </button>
            <button type="submit" disabled={saving} className={primaryButtonClass}>
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              Guardar perfil
            </button>
          </div>
        </div>
      </form>
    </ModalShell>
  );
}
