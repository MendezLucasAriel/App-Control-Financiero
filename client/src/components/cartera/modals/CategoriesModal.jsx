import React, { useState, useEffect, useCallback } from 'react';
import { Trash2, Save, Plus, Loader2 } from 'lucide-react';
import { ModalShell, inputClass, primaryButtonClass, secondaryButtonClass, ErrorBox } from '../../common/ui';
import { DEFAULT_CATEGORY_COLOR } from '../labels';
import {
  fetchCarteraCategories,
  createCarteraCategory,
  updateCarteraCategory,
  deleteCarteraCategory
} from '../../../services/api';

function CategoryRow({ category, onUpdated, onDeleted, onError }) {
  const [name, setName] = useState(category.name);
  const [color, setColor] = useState(category.color || DEFAULT_CATEGORY_COLOR);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);



  const hasChanges = name.trim() !== category.name || color !== category.color;

  const handleSave = async () => {
    if (!name.trim()) {
      onError('El nombre de la categoría no puede estar vacío.');
      return;
    }
    setSaving(true);
    onError(null);
    try {
      const res = await updateCarteraCategory(category.id, {
        name: name.trim(),
        color
      });
      if (res.success) {
        onUpdated();
      } else {
        onError(res.error || 'Error al actualizar la categoría.');
      }
    } catch (err) {
      onError(err.message || 'Error de conexión.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!window.confirm('¿Eliminar la categoría? Los activos asociados quedarán sin categoría.')) {
      return;
    }
    setDeleting(true);
    onError(null);
    try {
      const res = await deleteCarteraCategory(category.id);
      if (res.success) {
        onDeleted();
      } else {
        onError(res.error || 'Error al eliminar la categoría.');
      }
    } catch (err) {
      onError(err.message || 'Error de conexión.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="flex items-center gap-2 p-2 bg-slate-800/40 rounded-xl border border-slate-700/50">
      <input
        type="color"
        value={color}
        onChange={(e) => setColor(e.target.value)}
        className="w-8 h-8 rounded-lg cursor-pointer bg-transparent border-0 p-0 shrink-0"
        title="Color de categoría"
      />
      <input
        type="text"
        value={name}
        onChange={(e) => setName(e.target.value)}
        className={`${inputClass} text-xs py-1.5 flex-1`}
        placeholder="Nombre"
        maxLength={40}
      />
      <span className="text-xs text-slate-400 whitespace-nowrap px-1">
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
        title="Eliminar categoría"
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

  // Nueva categoría
  const [newName, setNewName] = useState('');
  const [newColor, setNewColor] = useState(DEFAULT_CATEGORY_COLOR);
  const [creating, setCreating] = useState(false);

  const loadCategories = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchCarteraCategories();
      if (res.success) {
        setCategories(res.data || []);
      } else {
        setError(res.error || 'Error al cargar las categorías.');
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

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!newName.trim()) {
      setError('El nombre de la categoría es obligatorio.');
      return;
    }
    setCreating(true);
    setError(null);
    try {
      const res = await createCarteraCategory({
        name: newName.trim(),
        color: newColor
      });
      if (res.success) {
        setNewName('');
        setNewColor(DEFAULT_CATEGORY_COLOR);
        await loadCategories();
      } else {
        setError(res.error || 'Error al crear la categoría.');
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
    <ModalShell title="Categorías" onClose={handleClose}>
      <div className="space-y-4">
        {error && <ErrorBox message={error} />}

        {loading && categories.length === 0 ? (
          <div className="flex items-center justify-center py-8">
            <Loader2 className="w-6 h-6 text-emerald-500 animate-spin" />
          </div>
        ) : (
          <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
            {categories.length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-4">
                No hay categorías creadas.
              </p>
            ) : (
              categories.map((cat) => (
                <CategoryRow
                  key={`${cat.id}-${cat.name}-${cat.color}`}
                  category={cat}
                  onUpdated={loadCategories}
                  onDeleted={loadCategories}
                  onError={setError}
                />
              ))
            )}
          </div>
        )}

        {/* Fila inferior para agregar nueva categoría */}
        <form onSubmit={handleCreate} className="pt-3 border-t border-slate-800 space-y-2">
          <p className="text-xs font-semibold text-slate-300">Nueva categoría</p>
          <div className="flex items-center gap-2">
            <input
              type="color"
              value={newColor}
              onChange={(e) => setNewColor(e.target.value)}
              className="w-8 h-8 rounded-lg cursor-pointer bg-transparent border-0 p-0 shrink-0"
              title="Color de categoría"
            />
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              className={`${inputClass} text-xs py-1.5 flex-1`}
              placeholder="Nombre de la categoría..."
              maxLength={40}
            />
            <button
              type="submit"
              disabled={creating || !newName.trim()}
              className={primaryButtonClass}
            >
              {creating ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Plus className="w-3.5 h-3.5" />
              )}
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
