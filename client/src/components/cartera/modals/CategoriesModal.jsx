import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Trash2, Save, Plus, Loader2 } from 'lucide-react';
import { ModalShell, primaryButtonClass, secondaryButtonClass, ErrorBox } from '../../common/ui';
import { DEFAULT_CATEGORY_COLOR } from '../labels';
import {
  fetchCarteraCategories,
  createCarteraCategory,
  updateCarteraCategory,
  deleteCarteraCategory
} from '../../../services/api';

const compactFieldClass =
  'bg-slate-950 border border-slate-700 rounded-xl px-2.5 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/40';

const ROLE_OPTIONS = [
  { value: 'risk', label: 'Riesgo' },
  { value: 'defense', label: 'Defensa' },
  { value: 'tactical', label: 'Táctico' },
  { value: 'discarded', label: 'Descartado' }
];

function CategoryRow({ category, topBlocks, isChild, onUpdated, onDeleted, onError }) {
  const [name, setName] = useState(category.name);
  const [color, setColor] = useState(category.color || DEFAULT_CATEGORY_COLOR);
  const [roleGroup, setRoleGroup] = useState(category.role_group || 'risk');
  const [parentId, setParentId] = useState(category.parent_id ? String(category.parent_id) : '');
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const hasChanges =
    name.trim() !== category.name ||
    color !== (category.color || DEFAULT_CATEGORY_COLOR) ||
    (!isChild && roleGroup !== (category.role_group || 'risk')) ||
    (parentId || '') !== (category.parent_id ? String(category.parent_id) : '');

  const handleSave = async () => {
    if (!name.trim()) {
      onError('El nombre del bloque no puede estar vacío.');
      return;
    }
    setSaving(true);
    onError(null);
    try {
      const payload = {
        name: name.trim(),
        color,
        parent_id: parentId ? Number(parentId) : null
      };
      if (!parentId) {
        payload.role_group = roleGroup;
      }
      const res = await updateCarteraCategory(category.id, payload);
      if (res.success) {
        onUpdated();
      } else {
        onError(res.error || 'Error al actualizar el bloque.');
      }
    } catch (err) {
      onError(err.message || 'Error de conexión.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!window.confirm('¿Eliminar este bloque? Los activos asociados quedarán sin clasificar.')) {
      return;
    }
    setDeleting(true);
    onError(null);
    try {
      const res = await deleteCarteraCategory(category.id);
      if (res.success) {
        onDeleted();
      } else {
        onError(res.error || 'Error al eliminar el bloque.');
      }
    } catch (err) {
      onError(err.message || 'Error de conexión.');
    } finally {
      setDeleting(false);
    }
  };

  const availableParents = topBlocks.filter((b) => b.id !== category.id);

  return (
    <div
      className={`flex flex-wrap sm:flex-nowrap items-center gap-2 p-2 rounded-xl border ${
        isChild
          ? 'ml-6 bg-slate-900/70 border-slate-800'
          : 'bg-slate-800/40 border-slate-700/60'
      }`}
    >
      <input
        type="color"
        value={color}
        onChange={(e) => setColor(e.target.value)}
        className="w-7 h-7 rounded-lg cursor-pointer bg-transparent border-0 p-0 shrink-0"
        title="Color del bloque"
      />
      <input
        type="text"
        value={name}
        onChange={(e) => setName(e.target.value)}
        className={`${compactFieldClass} flex-1 min-w-0`}
        placeholder="Nombre"
        maxLength={40}
      />
      {!parentId ? (
        <select
          value={roleGroup}
          onChange={(e) => setRoleGroup(e.target.value)}
          className={`${compactFieldClass} w-28 shrink-0`}
          title="Rol estratégico"
        >
          {ROLE_OPTIONS.map((r) => (
            <option key={r.value} value={r.value}>{r.label}</option>
          ))}
        </select>
      ) : (
        <select
          value={parentId}
          onChange={(e) => setParentId(e.target.value)}
          className={`${compactFieldClass} w-36 shrink-0`}
          title="Bloque padre"
        >
          <option value="">Nivel 1 (raíz)</option>
          {availableParents.map((p) => (
            <option key={p.id} value={p.id}>↳ {p.name}</option>
          ))}
        </select>
      )}
      <span className="text-[11px] text-slate-400 whitespace-nowrap px-1">
        {category.asset_count ?? 0} {category.asset_count === 1 ? 'activo' : 'activos'}
      </span>
      <button
        type="button"
        onClick={handleSave}
        disabled={!hasChanges || saving || !name.trim()}
        className="p-1.5 rounded-lg text-slate-400 hover:text-emerald-400 hover:bg-slate-700/60 transition disabled:opacity-30 disabled:hover:text-slate-400 disabled:hover:bg-transparent"
        title="Guardar cambios"
      >
        {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
      </button>
      <button
        type="button"
        onClick={handleDelete}
        disabled={deleting}
        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-slate-700/60 transition disabled:opacity-30"
        title="Eliminar bloque"
      >
        {deleting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
      </button>
    </div>
  );
}

export default function CategoriesModal({ onClose, onSaved }) {
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [newName, setNewName] = useState('');
  const [newColor, setNewColor] = useState(DEFAULT_CATEGORY_COLOR);
  const [newParentId, setNewParentId] = useState('');
  const [newRoleGroup, setNewRoleGroup] = useState('risk');
  const [creating, setCreating] = useState(false);

  const loadCategories = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchCarteraCategories();
      if (res.success) {
        setCategories(res.data || []);
      } else {
        setError(res.error || 'Error al cargar los bloques.');
      }
    } catch (err) {
      setError(err.message || 'Error de conexión.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCategories();
  }, [loadCategories]);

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

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!newName.trim()) {
      setError('El nombre es obligatorio.');
      return;
    }
    setCreating(true);
    setError(null);
    try {
      const payload = {
        name: newName.trim(),
        color: newColor,
        parent_id: newParentId ? Number(newParentId) : null
      };
      if (!newParentId) {
        payload.role_group = newRoleGroup;
      }
      const res = await createCarteraCategory(payload);
      if (res.success) {
        setNewName('');
        setNewColor(DEFAULT_CATEGORY_COLOR);
        setNewParentId('');
        await loadCategories();
      } else {
        setError(res.error || 'Error al crear el bloque.');
      }
    } catch (err) {
      setError(err.message || 'Error de conexión.');
    } finally {
      setCreating(false);
    }
  };

  const handleClose = () => {
    onSaved?.();
    onClose();
  };

  return (
    <ModalShell title="Bloques y sub-bloques (2 niveles)" onClose={handleClose} maxWidth="max-w-2xl">
      <div className="space-y-4">
        <p className="text-xs text-slate-400">
          Organizá tu estrategia en bloques Nivel 1 (ej. Core, Satélite, Asimétrico) y sub-bloques opcionales Nivel 2 (ej. Compounders dentro de Satélite). Los activos asignados a un sub-bloque suben automáticamente al bloque padre.
        </p>

        {error && <ErrorBox message={error} />}

        {loading && categories.length === 0 ? (
          <div className="flex items-center justify-center py-8">
            <Loader2 className="w-6 h-6 text-emerald-500 animate-spin" />
          </div>
        ) : (
          <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
            {topBlocks.length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-4">
                No hay bloques creados todavía.
              </p>
            ) : (
              topBlocks.map((cat) => {
                const kids = childrenByParent.get(cat.id) || [];
                return (
                  <div key={cat.id} className="space-y-1.5">
                    <CategoryRow
                      key={`${cat.id}-${cat.name}-${cat.color}-${cat.role_group}`}
                      category={cat}
                      topBlocks={topBlocks}
                      isChild={false}
                      onUpdated={loadCategories}
                      onDeleted={loadCategories}
                      onError={setError}
                    />
                    {kids.map((ch) => (
                      <CategoryRow
                        key={`${ch.id}-${ch.name}-${ch.color}-${ch.parent_id}`}
                        category={ch}
                        topBlocks={topBlocks}
                        isChild
                        onUpdated={loadCategories}
                        onDeleted={loadCategories}
                        onError={setError}
                      />
                    ))}
                  </div>
                );
              })
            )}
          </div>
        )}

        <form onSubmit={handleCreate} className="pt-3 border-t border-slate-800 space-y-2.5">
          <p className="text-xs font-semibold text-slate-300">Nuevo bloque o sub-bloque</p>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="color"
              value={newColor}
              onChange={(e) => setNewColor(e.target.value)}
              className="w-8 h-8 rounded-lg cursor-pointer bg-transparent border-0 p-0 shrink-0"
              title="Color"
            />
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              className={`${compactFieldClass} flex-1 min-w-[140px]`}
              placeholder="Nombre (ej. Core, Compounders...)"
              maxLength={40}
            />
            <select
              value={newParentId}
              onChange={(e) => setNewParentId(e.target.value)}
              className={`${compactFieldClass} w-44 shrink-0`}
              title="Nivel jerárquico"
            >
              <option value="">Bloque Nivel 1</option>
              {topBlocks.map((p) => (
                <option key={p.id} value={p.id}>Sub-bloque de {p.name}</option>
              ))}
            </select>
            {!newParentId && (
              <select
                value={newRoleGroup}
                onChange={(e) => setNewRoleGroup(e.target.value)}
                className={`${compactFieldClass} w-28 shrink-0`}
                title="Rol"
              >
                {ROLE_OPTIONS.map((r) => (
                  <option key={r.value} value={r.value}>{r.label}</option>
                ))}
              </select>
            )}
            <button
              type="submit"
              disabled={creating || !newName.trim()}
              className={primaryButtonClass}
            >
              {creating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
              Agregar
            </button>
          </div>
        </form>

        <div className="flex justify-end pt-2 border-t border-slate-800">
          <button type="button" onClick={handleClose} className={secondaryButtonClass}>
            Listo
          </button>
        </div>
      </div>
    </ModalShell>
  );
}
