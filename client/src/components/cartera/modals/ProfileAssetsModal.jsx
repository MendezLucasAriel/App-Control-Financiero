import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Loader2, Save, Tags, Info } from 'lucide-react';
import {
  ModalShell,
  SegmentedControl,
  ErrorBox,
  primaryButtonClass,
  secondaryButtonClass
} from '../../common/ui';
import { normalizeDecimalInput } from '../../../utils/format';
import {
  fetchCarteraProfileAssets,
  updateCarteraProfileAssets
} from '../../../services/api';

const compactFieldClass =
  'bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/40';

const TIER_OPTIONS = [
  { value: '', label: 'Sin tier' },
  { value: 'tier_1', label: 'Tier 1 (Alta)' },
  { value: 'tier_2', label: 'Tier 2 (Media)' },
  { value: 'tier_3', label: 'Tier 3 (Espec.)' }
];

export default function ProfileAssetsModal({
  profileId,
  profileName,
  isActive = false,
  profiles = [],
  base = 'USD',
  rateType = 'ccl',
  onClose,
  onSaved
}) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [copying, setCopying] = useState(false);
  const [error, setError] = useState(null);

  const [categories, setCategories] = useState([]);
  const [rows, setRows] = useState([]);
  const [dirtyIds, setDirtyIds] = useState(() => new Set());
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState('all'); // 'all' | 'portfolio' | 'assigned'
  const [copySourceId, setCopySourceId] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchCarteraProfileAssets(profileId, { base, rate_type: rateType });
      if (res.success) {
        setCategories(res.data.categories || []);
        setRows(
          (res.data.items || []).map((item) => ({
            ...item,
            category_id: item.category_id ? String(item.category_id) : '',
            model_weight_pct: item.model_weight_pct != null ? String(item.model_weight_pct) : '',
            conviction_tier: item.conviction_tier || '',
            exit_rule: item.exit_rule || ''
          }))
        );
        setDirtyIds(new Set());
      } else {
        setError(res.error || 'No se pudieron cargar los activos del perfil.');
      }
    } catch (err) {
      setError(err.message || 'Error de conexión.');
    } finally {
      setLoading(false);
    }
  }, [profileId, base, rateType]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const orderedCategories = useMemo(() => {
    const tops = categories.filter((c) => !c.parent_id);
    const byParent = new Map();
    for (const c of categories) {
      if (c.parent_id) {
        if (!byParent.has(c.parent_id)) byParent.set(c.parent_id, []);
        byParent.get(c.parent_id).push(c);
      }
    }
    const flat = [];
    for (const t of tops) {
      flat.push({ id: t.id, label: t.name });
      for (const ch of byParent.get(t.id) || []) {
        flat.push({ id: ch.id, label: `↳ ${t.name} / ${ch.name}` });
      }
    }
    return flat;
  }, [categories]);

  const updateRow = (assetId, field, value) => {
    setRows((prev) =>
      prev.map((r) => (r.asset_id === assetId ? { ...r, [field]: value } : r))
    );
    setDirtyIds((prev) => {
      const next = new Set(prev);
      next.add(assetId);
      return next;
    });
  };

  const totalModelWeight = useMemo(() => {
    let sum = 0;
    for (const r of rows) {
      const n = Number(normalizeDecimalInput(String(r.model_weight_pct || '')));
      if (Number.isFinite(n) && n > 0) sum += n;
    }
    return Math.round(sum * 100) / 100;
  }, [rows]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (filterMode === 'portfolio' && !r.in_portfolio) return false;
      if (filterMode === 'assigned' && !r.category_id && !r.model_weight_pct) return false;
      if (q) {
        return (
          String(r.ticker || '').toLowerCase().includes(q)
          || String(r.name || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [rows, search, filterMode]);

  const otherProfiles = useMemo(
    () => profiles.filter((p) => p.id !== profileId && p.id > 0),
    [profiles, profileId]
  );

  const handleCopyFromProfile = async () => {
    if (!copySourceId) return;
    setCopying(true);
    setError(null);
    try {
      const res = await updateCarteraProfileAssets(profileId, {
        copy_from_profile_id: Number(copySourceId)
      });
      if (res.success) {
        await loadData();
        onSaved?.();
      } else {
        setError(res.error || 'No se pudo copiar la clasificación.');
      }
    } catch (err) {
      setError(err.message || 'Error de conexión.');
    } finally {
      setCopying(false);
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (totalModelWeight > 100.01) {
      setError(`La suma de pesos modelo (${totalModelWeight.toFixed(2)}%) supera 100%.`);
      return;
    }
    const toSave = dirtyIds.size > 0 ? rows.filter((r) => dirtyIds.has(r.asset_id)) : rows;
    if (toSave.length === 0) {
      onClose();
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const items = toSave.map((r) => {
        const mwRaw = normalizeDecimalInput(String(r.model_weight_pct || '').trim());
        return {
          asset_id: r.asset_id,
          category_id: r.category_id ? Number(r.category_id) : null,
          model_weight_pct: mwRaw === '' ? null : Number(mwRaw),
          conviction_tier: r.conviction_tier || null,
          exit_rule: r.exit_rule.trim() || null
        };
      });
      const res = await updateCarteraProfileAssets(profileId, { items });
      if (res.success) {
        onSaved?.();
        onClose();
      } else {
        setError(res.error || 'Error al guardar las asignaciones.');
      }
    } catch (err) {
      setError(err.message || 'Error de conexión.');
    } finally {
      setSaving(false);
    }
  };

  const sumBadgeClass =
    totalModelWeight === 0
      ? 'bg-slate-800 text-slate-300 border-slate-700'
      : Math.abs(totalModelWeight - 100) <= 0.1
        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
        : totalModelWeight > 100.01
          ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
          : 'bg-amber-500/15 text-amber-300 border-amber-500/30';

  return (
    <ModalShell
      title={`Activos y Cartera Modelo · ${profileName}`}
      onClose={onClose}
      maxWidth="max-w-5xl"
    >
      <form onSubmit={handleSave} className="space-y-4">
        {error && <ErrorBox message={error} />}

        <div className="rounded-xl bg-slate-800/40 border border-slate-800 px-3.5 py-2.5 text-xs text-slate-300 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Info className="w-4 h-4 text-sky-400 shrink-0" />
            <span>
              {isActive
                ? 'Estás editando las asignaciones del Perfil Activo (rige Posiciones, Catálogo y Watchlists).'
                : 'Estás editando un borrador aislado. Tu Perfil Activo real no se verá afectado.'}
            </span>
          </div>
          <span className={`px-2.5 py-0.5 rounded-full border font-mono text-xs font-semibold ${sumBadgeClass}`}>
            Pesos Modelo: {totalModelWeight.toFixed(1)}% / 100%
          </span>
        </div>

        {/* Filters + Copy from profile */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar ticker o nombre..."
              className={`${compactFieldClass} w-48`}
            />
            <SegmentedControl
              value={filterMode}
              onChange={setFilterMode}
              options={[
                { value: 'all', label: `Todos (${rows.length})` },
                { value: 'portfolio', label: 'En cartera' },
                { value: 'assigned', label: 'Asignados' }
              ]}
            />
          </div>

          {otherProfiles.length > 0 && (
            <div className="flex items-center gap-1.5">
              <select
                value={copySourceId}
                onChange={(e) => setCopySourceId(e.target.value)}
                className={`${compactFieldClass} w-44`}
              >
                <option value="">Copiar desde perfil...</option>
                {otherProfiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.is_active ? `★ ${p.name}` : p.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleCopyFromProfile}
                disabled={!copySourceId || copying}
                className={secondaryButtonClass}
              >
                {copying ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Tags className="w-3.5 h-3.5" />}
                Copiar
              </button>
            </div>
          )}
        </div>

        {/* Table */}
        {loading ? (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="w-6 h-6 text-emerald-400 animate-spin" />
          </div>
        ) : filteredRows.length === 0 ? (
          <p className="text-xs text-slate-400 text-center py-8">
            No hay activos que coincidan con el filtro.
          </p>
        ) : (
          <div className="max-h-[420px] overflow-auto border border-slate-800 rounded-xl">
            <table className="w-full text-left text-xs text-slate-300">
              <thead className="sticky top-0 z-10 bg-slate-900 border-b border-slate-800 text-[10px] uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="px-3 py-2">Activo</th>
                  <th className="px-2 py-2 text-right">Real %</th>
                  <th className="px-2 py-2">Bloque en este perfil</th>
                  <th className="px-2 py-2 text-right">Modelo %</th>
                  <th className="px-2 py-2">Convicción</th>
                  <th className="px-2 py-2">Regla de salida</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {filteredRows.map((r) => (
                  <tr key={r.asset_id} className="hover:bg-slate-800/30">
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono font-bold text-white">{r.ticker}</span>
                        {r.in_portfolio && (
                          <span className="px-1.5 py-0.5 rounded text-[9px] font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                            En cartera
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400 truncate max-w-[180px]">{r.name}</div>
                    </td>
                    <td className="px-2 py-2 text-right font-mono text-slate-400 whitespace-nowrap">
                      {r.in_portfolio ? `${Number(r.real_weight_pct || 0).toFixed(1)}%` : '—'}
                    </td>
                    <td className="px-2 py-2">
                      <select
                        value={r.category_id}
                        onChange={(e) => updateRow(r.asset_id, 'category_id', e.target.value)}
                        className={`${compactFieldClass} w-44`}
                      >
                        <option value="">Sin clasificar</option>
                        {orderedCategories.map((c) => (
                          <option key={c.id} value={c.id}>{c.label}</option>
                        ))}
                      </select>
                    </td>
                    <td className="px-2 py-2 text-right">
                      <input
                        type="text"
                        inputMode="decimal"
                        value={r.model_weight_pct}
                        onChange={(e) => updateRow(r.asset_id, 'model_weight_pct', e.target.value)}
                        placeholder="—"
                        className={`${compactFieldClass} w-16 text-right font-mono`}
                      />
                    </td>
                    <td className="px-2 py-2">
                      <select
                        value={r.conviction_tier}
                        onChange={(e) => updateRow(r.asset_id, 'conviction_tier', e.target.value)}
                        className={`${compactFieldClass} w-32`}
                      >
                        {TIER_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>{opt.label}</option>
                        ))}
                      </select>
                    </td>
                    <td className="px-2 py-2">
                      <input
                        type="text"
                        value={r.exit_rule}
                        onChange={(e) => updateRow(r.asset_id, 'exit_rule', e.target.value)}
                        placeholder="Opcional..."
                        maxLength={200}
                        className={`${compactFieldClass} w-44`}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex items-center justify-between pt-2 border-t border-slate-800">
          <span className="text-[11px] text-slate-400">
            {dirtyIds.size > 0
              ? `${dirtyIds.size} activo(s) con cambios sin guardar`
              : 'Sin cambios pendientes'}
          </span>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className={secondaryButtonClass}>
              Cancelar
            </button>
            <button type="submit" disabled={saving || loading} className={primaryButtonClass}>
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              Guardar asignaciones
            </button>
          </div>
        </div>
      </form>
    </ModalShell>
  );
}
