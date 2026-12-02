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

const round2 = (n) => Math.round(n * 100) / 100;

const compactNumInputClass =
  'w-18 bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-right font-mono text-xs text-slate-100 placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-500/60';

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
        min_pct: t.min_pct != null && Number(t.min_pct) !== 0 ? String(t.min_pct) : '',
        target_pct: t.target_pct != null && Number(t.target_pct) !== 0 ? String(t.target_pct) : '',
        max_pct: t.max_pct != null && Number(t.max_pct) !== 0 ? String(t.max_pct) : ''
      };
    }
    return map;
  }, [profile]);

  const [targetsState, setTargetsState] = useState(initialTargetsMap);
  const [manualTargetIds, setManualTargetIds] = useState(() => new Set());
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState(null);

  const roleBySlug = useMemo(() => {
    const map = new Map();
    for (const r of roles || []) {
      if (r?.slug) map.set(String(r.slug).toLowerCase(), r);
    }
    return map;
  }, [roles]);

  const getRoleBehavior = (roleGroup) => {
    const slug = String(roleGroup || 'risk').toLowerCase();
    return roleBySlug.get(slug)?.behavior
      || (slug === 'tactical' ? 'tactical' : slug === 'discarded' ? 'discarded' : 'structural');
  };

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
    const behaviorOrder = { structural: 0, tactical: 1, discarded: 2 };
    tops.sort((a, b) => {
      const ba = behaviorOrder[getRoleBehavior(a.role_group)] ?? 0;
      const bb = behaviorOrder[getRoleBehavior(b.role_group)] ?? 0;
      if (ba !== bb) return ba - bb;
      return (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.name.localeCompare(b.name, 'es');
    });
    return { topBlocks: tops, childrenByParent: byParent };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [categories, roleBySlug]);

  const setTargetField = (catId, field, value) => {
    if (field === 'target_pct') {
      setManualTargetIds((prev) => {
        const next = new Set(prev);
        if (value.trim() === '') next.delete(catId);
        else next.add(catId);
        return next;
      });
    }

    setTargetsState((prev) => {
      const cur = prev[catId] || { min_pct: '', target_pct: '', max_pct: '' };
      const updated = { ...cur, [field]: value };

      // Auto-compute midpoint target_pct when editing min_pct or max_pct unless user manually set target_pct
      if ((field === 'min_pct' || field === 'max_pct') && !manualTargetIds.has(catId)) {
        const hasMin = updated.min_pct.trim() !== '';
        const hasMax = updated.max_pct.trim() !== '';
        if (hasMin || hasMax) {
          const minV = toNum(updated.min_pct);
          const maxV = hasMax ? toNum(updated.max_pct) : minV;
          updated.target_pct = String(round2((minV + maxV) / 2));
        } else {
          updated.target_pct = '';
        }
      }

      return { ...prev, [catId]: updated };
    });
  };

  const sumTopTargets = useMemo(() => {
    let minS = 0;
    let tgtS = 0;
    let maxS = 0;
    for (const b of topBlocks) {
      if (getRoleBehavior(b.role_group) !== 'structural') continue;
      const t = targetsState[b.id];
      if (!t) continue;
      minS += toNum(t.min_pct);
      tgtS += toNum(t.target_pct);
      maxS += toNum(t.max_pct);
    }
    const cashMin = toNum(cashMinPct);
    const cashMax = toNum(cashMaxPct);
    const cashMid = round2((cashMin + cashMax) / 2);
    return {
      minS: round2(minS),
      tgtS: round2(tgtS),
      maxS: round2(maxS),
      totalWithCash: round2(tgtS + cashMid),
      cashMid
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topBlocks, targetsState, roleBySlug, cashMinPct, cashMaxPct]);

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
        const tgtV = t.target_pct.trim() !== '' ? toNum(t.target_pct) : round2((minV + maxV) / 2);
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

  const handleSelectAllOnFocus = (e) => e.target.select();

  const effectiveObjTotal = sumTopTargets.cashMid > 0 ? sumTopTargets.totalWithCash : sumTopTargets.tgtS;
  const sumBadgeClass = Math.abs(effectiveObjTotal - 100) <= 0.1
    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
    : effectiveObjTotal > 100.1
      ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
      : 'bg-amber-500/15 text-amber-300 border-amber-500/30';

  return (
    <ModalShell
      title={isEdit ? `Editar perfil: ${profile.name}` : 'Nuevo perfil de estrategia'}
      onClose={onClose}
      maxWidth="max-w-4xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && <ErrorBox message={error} />}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Field label="Nombre del perfil">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={inputClass}
              placeholder="Ej. Plan Base, Agresivo..."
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
              onFocus={handleSelectAllOnFocus}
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
                onFocus={handleSelectAllOnFocus}
                className={`${inputClass} font-mono`}
                placeholder="0"
              />
              <span className="text-slate-500">–</span>
              <input
                type="text"
                inputMode="decimal"
                value={cashMaxPct}
                onChange={(e) => setCashMaxPct(e.target.value)}
                onFocus={handleSelectAllOnFocus}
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
              onFocus={handleSelectAllOnFocus}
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
              onFocus={handleSelectAllOnFocus}
              className={`${inputClass} font-mono`}
              placeholder="15"
            />
          </Field>
        </div>

        {/* Bands table */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                Bandas objetivo por bloque (%)
              </h4>
              <p className="text-[11px] text-slate-500">
                Escribí Mín y Máx: el Objetivo se autocompleta al punto medio (podés editarlo libremente).
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
              <span className="text-slate-400">
                Bloques: {sumTopTargets.minS.toFixed(1)}% – {sumTopTargets.maxS.toFixed(1)}%
              </span>
              <span className={`px-2 py-0.5 rounded-full border font-semibold ${sumBadgeClass}`}>
                Obj {sumTopTargets.cashMid > 0 ? `+ Cash (${sumTopTargets.cashMid}%)` : ''}: {effectiveObjTotal.toFixed(1)}%
                {Math.abs(effectiveObjTotal - 100) > 0.1 && (
                  <span className="ml-1 font-normal">
                    ({effectiveObjTotal < 100 ? `faltan ${round2(100 - effectiveObjTotal)}%` : `sobran ${round2(effectiveObjTotal - 100)}%`})
                  </span>
                )}
              </span>
            </div>
          </div>

          <div className="max-h-[400px] overflow-y-auto border border-slate-800 rounded-xl divide-y divide-slate-800/70">
            {/* Sticky column headers */}
            <div className="sticky top-0 z-10 flex items-center gap-2 px-3 py-2 bg-slate-900/95 backdrop-blur-xs border-b border-slate-800 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              <span className="flex-1 min-w-[160px]">Bloque / Sub-bloque</span>
              <div className="flex items-center gap-2 shrink-0">
                <span className="w-18 text-right">Mín %</span>
                <span className="w-18 text-right text-emerald-400">Obj %</span>
                <span className="w-18 text-right">Máx %</span>
              </div>
            </div>

            {topBlocks.length === 0 ? (
              <p className="p-4 text-xs text-slate-400 text-center">
                Creá bloques primero para asignar bandas.
              </p>
            ) : (
              topBlocks.map((b) => {
                const bt = targetsState[b.id] || { min_pct: '', target_pct: '', max_pct: '' };
                const kids = childrenByParent.get(b.id) || [];
                const behavior = getRoleBehavior(b.role_group);
                const isNonStructural = behavior !== 'structural';
                const roleLabel = roleBySlug.get(String(b.role_group || 'risk').toLowerCase())?.name || b.role_group;

                const subObjSum = kids.length > 0
                  ? round2(kids.reduce((acc, ch) => acc + toNum(targetsState[ch.id]?.target_pct), 0))
                  : null;
                const subSumOk = subObjSum !== null && (subObjSum === 0 || Math.abs(subObjSum - 100) <= 0.1);

                return (
                  <React.Fragment key={b.id}>
                    <div
                      className={`flex flex-wrap items-center gap-2 px-3 py-2 ${
                        isNonStructural ? 'bg-slate-950/60 opacity-65' : 'bg-slate-900/70'
                      }`}
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: b.color || '#6366f1' }}
                      />
                      <div className="flex-1 min-w-[160px] flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-semibold text-white">{b.name}</span>
                        <span className="text-[10px] font-normal text-slate-400">({roleLabel})</span>
                        {isNonStructural && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700/60">
                            {behavior === 'tactical' ? 'Sin banda fija' : 'Archivado'}
                          </span>
                        )}
                        {kids.length > 0 && subObjSum > 0 && (
                          <span
                            className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${
                              subSumOk
                                ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                                : 'bg-amber-500/10 text-amber-300 border-amber-500/30'
                            }`}
                          >
                            Sub-bloques: {subObjSum}%
                          </span>
                        )}
                      </div>

                      {behavior === 'discarded' ? (
                        <span className="text-[11px] text-slate-500 italic px-2">Oculto del plan</span>
                      ) : (
                        <div className="flex items-center gap-2 text-xs shrink-0">
                          <input
                            type="text"
                            inputMode="decimal"
                            value={bt.min_pct}
                            onChange={(e) => setTargetField(b.id, 'min_pct', e.target.value)}
                            onFocus={handleSelectAllOnFocus}
                            className={compactNumInputClass}
                            placeholder="0"
                            title="Mínimo %"
                          />
                          <input
                            type="text"
                            inputMode="decimal"
                            value={bt.target_pct}
                            onChange={(e) => setTargetField(b.id, 'target_pct', e.target.value)}
                            onFocus={handleSelectAllOnFocus}
                            className={`${compactNumInputClass} border-emerald-500/30 text-emerald-200`}
                            placeholder="0"
                            title="Objetivo % (autocompletado al punto medio)"
                          />
                          <input
                            type="text"
                            inputMode="decimal"
                            value={bt.max_pct}
                            onChange={(e) => setTargetField(b.id, 'max_pct', e.target.value)}
                            onFocus={handleSelectAllOnFocus}
                            className={compactNumInputClass}
                            placeholder="0"
                            title="Máximo %"
                          />
                        </div>
                      )}
                    </div>

                    {kids.map((ch) => {
                      const ct = targetsState[ch.id] || { min_pct: '', target_pct: '', max_pct: '' };
                      return (
                        <div key={ch.id} className="flex flex-wrap items-center gap-2 pl-8 pr-3 py-1.5 bg-slate-950/40">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: ch.color || '#8b5cf6' }}
                          />
                          <span className="text-xs text-slate-300 flex-1 min-w-[140px]">
                            ↳ {ch.name}{' '}
                            <span className="text-[10px] text-slate-500">(interno %)</span>
                          </span>
                          <div className="flex items-center gap-2 text-xs shrink-0">
                            <input
                              type="text"
                              inputMode="decimal"
                              value={ct.min_pct}
                              onChange={(e) => setTargetField(ch.id, 'min_pct', e.target.value)}
                              onFocus={handleSelectAllOnFocus}
                              className={compactNumInputClass}
                              placeholder="0"
                              title="Mínimo % interno"
                            />
                            <input
                              type="text"
                              inputMode="decimal"
                              value={ct.target_pct}
                              onChange={(e) => setTargetField(ch.id, 'target_pct', e.target.value)}
                              onFocus={handleSelectAllOnFocus}
                              className={`${compactNumInputClass} border-emerald-500/20 text-emerald-200/90`}
                              placeholder="0"
                              title="Objetivo % interno"
                            />
                            <input
                              type="text"
                              inputMode="decimal"
                              value={ct.max_pct}
                              onChange={(e) => setTargetField(ch.id, 'max_pct', e.target.value)}
                              onFocus={handleSelectAllOnFocus}
                              className={compactNumInputClass}
                              placeholder="0"
                              title="Máximo % interno"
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
