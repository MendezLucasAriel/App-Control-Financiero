import React, { useState, useEffect, useCallback } from 'react';
import { Plus, Edit3, Trash2, Save, X, Loader2 } from 'lucide-react';
import {
  ModalShell,
  Field,
  ErrorBox,
  inputClass,
  primaryButtonClass,
  secondaryButtonClass
} from '../../common/ui';
import {
  fetchCustodyGroups,
  createCustodyGroup,
  updateCustodyGroup,
  deleteCustodyGroup
} from '../../../services/api';

const PRESET_COLORS = ['#f59e0b', '#ec4899', '#06b6d4', '#8b5cf6', '#10b981', '#f97316'];

export default function CustodyGroupsModal({ onClose, onChanged }) {
  const [groups, setGroups] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [editingId, setEditingId] = useState(null);
  const [name, setName] = useState('');
  const [color, setColor] = useState('#f59e0b');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const loadGroups = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchCustodyGroups();
      if (res.success) {
        setGroups(res.data || []);
      } else {
        setError(res.error || 'Error al cargar los grupos de custodia.');
      }
    } catch (err) {
      setError(err.message || 'Error de conexión.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadGroups();
  }, [loadGroups]);

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setColor('#f59e0b');
    setNotes('');
  };

  const handleStartEdit = (g) => {
    setEditingId(g.id);
    setName(g.name);
    setColor(g.color || '#f59e0b');
    setNotes(g.notes || '');
    setError(null);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Ingresá un nombre para el grupo (ej. Juli, Luna).');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const payload = { name: name.trim(), color, notes: notes.trim() || null };
      const res = editingId
        ? await updateCustodyGroup(editingId, payload)
        : await createCustodyGroup(payload);

      if (res.success) {
        resetForm();
        await loadGroups();
        if (onChanged) onChanged();
      } else {
        setError(res.error || 'No se pudo guardar el grupo.');
      }
    } catch (err) {
      setError(err.message || 'Error de conexión.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (g) => {
    const extra = g.positions_count > 0
      ? ` Tiene ${g.positions_count} posición(es) asignada(s), que volverán a tu cartera propia.`
      : '';
    if (!window.confirm(`¿Eliminar el grupo de custodia «${g.name}»?${extra}`)) {
      return;
    }
    setError(null);
    try {
      const res = await deleteCustodyGroup(g.id);
      if (res.success) {
        if (editingId === g.id) resetForm();
        await loadGroups();
        if (onChanged) onChanged();
      } else {
        setError(res.error || 'No se pudo eliminar el grupo.');
      }
    } catch (err) {
      setError(err.message || 'Error de conexión.');
    }
  };

  return (
    <ModalShell title="Custodia de terceros" onClose={onClose} maxWidth="max-w-xl">
      <div className="space-y-5">
        <p className="text-xs text-slate-400 leading-relaxed">
          Creá un grupo por persona (ej. <strong className="text-slate-200">Juli</strong>, <strong className="text-slate-200">Luna</strong>) para separar las posiciones que mantenés en custodia en tus brokers. No borran tus operaciones, se excluyen de tu patrimonio propio y podés auditarlas en cualquier momento.
        </p>

        {error && <ErrorBox message={error} />}

        <form onSubmit={handleSubmit} className="bg-slate-800/50 border border-slate-700/70 rounded-xl p-4 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <Field label={editingId ? 'Editar nombre' : 'Nuevo grupo / persona'}>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ej. Juli, Luna..."
                  className={inputClass}
                  maxLength={60}
                />
              </Field>
            </div>
            <Field label="Color">
              <div className="flex items-center gap-1.5 pt-1">
                {PRESET_COLORS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setColor(hex)}
                    className={`w-6 h-6 rounded-full border-2 transition ${
                      color === hex ? 'border-white scale-110' : 'border-transparent opacity-70 hover:opacity-100'
                    }`}
                    style={{ backgroundColor: hex }}
                    title={hex}
                  />
                ))}
              </div>
            </Field>
          </div>

          <Field label="Notas (opcional)">
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ej. Ahorro a largo plazo en IBKR"
              className={inputClass}
              maxLength={200}
            />
          </Field>

          <div className="flex items-center justify-end gap-2 pt-1">
            {editingId && (
              <button type="button" onClick={resetForm} className={secondaryButtonClass}>
                <X className="w-3.5 h-3.5" />
                Cancelar edición
              </button>
            )}
            <button type="submit" disabled={saving} className={primaryButtonClass}>
              {saving ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : editingId ? (
                <Save className="w-4 h-4" />
              ) : (
                <Plus className="w-4 h-4" />
              )}
              {editingId ? 'Guardar cambios' : 'Crear grupo'}
            </button>
          </div>
        </form>

        <div className="space-y-2">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Grupos registrados ({groups.length})
          </h4>
          {loading ? (
            <div className="flex justify-center py-6">
              <Loader2 className="w-5 h-5 text-emerald-400 animate-spin" />
            </div>
          ) : groups.length === 0 ? (
            <p className="text-xs text-slate-500 py-4 text-center border border-dashed border-slate-800 rounded-xl">
              Todavía no creaste grupos de custodia de terceros.
            </p>
          ) : (
            <div className="divide-y divide-slate-800 border border-slate-800 rounded-xl overflow-hidden">
              {groups.map((g) => (
                <div key={g.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-slate-900/60">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="w-3 h-3 rounded-full shrink-0"
                      style={{ backgroundColor: g.color || '#f59e0b' }}
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-slate-100 truncate">{g.name}</span>
                        <span className="text-[11px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700/60">
                          {g.positions_count || 0} {g.positions_count === 1 ? 'posición' : 'posiciones'}
                        </span>
                      </div>
                      {g.notes && <p className="text-xs text-slate-400 truncate">{g.notes}</p>}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleStartEdit(g)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
                      title="Editar grupo"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(g)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-slate-800 transition"
                      title="Eliminar grupo"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </ModalShell>
  );
}
