import React, { useState } from 'react';
import { Loader2, Plus, Trash2, Save, Target } from 'lucide-react';
import {
  ModalShell,
  Field,
  ErrorBox,
  inputClass,
  primaryButtonClass,
  secondaryButtonClass
} from '../../common/ui';
import { ROADMAP_STATUSES } from '../labels';
import { updateCarteraPlaybook } from '../../../services/api';

export default function PlaybookModal({ playbook, profileId = null, profileName = null, onClose, onSaved }) {
  const [principles, setPrinciples] = useState(playbook?.principles || '');
  const [rules, setRules] = useState(() =>
    Array.isArray(playbook?.rules)
      ? playbook.rules.map((r, i) => ({ id: r.id || `rule_${i + 1}`, title: r.title || '', detail: r.detail || '' }))
      : []
  );
  const [roadmap, setRoadmap] = useState(() =>
    Array.isArray(playbook?.roadmap)
      ? playbook.roadmap.map((m, i) => ({
          id: m.id || `rm_${i + 1}`,
          title: m.title || '',
          status: m.status || 'pending',
          target_date: m.target_date || '',
          notes: m.notes || ''
        }))
      : []
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const addRule = () => {
    setRules((prev) => [...prev, { id: `rule_${Date.now()}`, title: '', detail: '' }]);
  };

  const updateRule = (idx, field, val) => {
    setRules((prev) => prev.map((r, i) => (i === idx ? { ...r, [field]: val } : r)));
  };

  const removeRule = (idx) => {
    setRules((prev) => prev.filter((_, i) => i !== idx));
  };

  const addRoadmapItem = () => {
    setRoadmap((prev) => [
      ...prev,
      { id: `rm_${Date.now()}`, title: '', status: 'pending', target_date: '', notes: '' }
    ]);
  };

  const updateRoadmapItem = (idx, field, val) => {
    setRoadmap((prev) => prev.map((m, i) => (i === idx ? { ...m, [field]: val } : m)));
  };

  const removeRoadmapItem = (idx) => {
    setRoadmap((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const res = await updateCarteraPlaybook({
        principles: principles.trim(),
        rules: rules
          .filter((r) => r.title.trim() || r.detail.trim())
          .map((r) => ({ id: r.id, title: r.title.trim(), detail: r.detail.trim() })),
        roadmap: roadmap
          .filter((m) => m.title.trim())
          .map((m) => ({
            id: m.id,
            title: m.title.trim(),
            status: m.status,
            target_date: m.target_date.trim() || null,
            notes: m.notes.trim() || null
          }))
      }, profileId);
      if (res.success) {
        onSaved?.(res.data);
        onClose();
      } else {
        setError(res.error || 'No se pudo guardar el Playbook.');
      }
    } catch (err) {
      setError(err.message || 'Error de conexión.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalShell
      title={profileName ? `Playbook y Hoja de Ruta · ${profileName}` : 'Playbook Estratégico y Hoja de Ruta'}
      onClose={onClose}
      maxWidth="max-w-3xl"
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        {error && <ErrorBox message={error} />}

        <div className="rounded-xl bg-slate-800/40 border border-slate-800 px-3.5 py-2.5 text-xs text-slate-400 flex items-center gap-2">
          <Target className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>
            Tu manual operativo de cartera (separado del Marco IA de activos individuales). También se incluye al exportar el Snapshot <code>.md</code>.
          </span>
        </div>

        {/* Principles */}
        <Field label="Principios Rectores" hint="Filosofía general de construcción y disciplina de cartera">
          <textarea
            value={principles}
            onChange={(e) => setPrinciples(e.target.value)}
            rows={3}
            maxLength={4000}
            className={`${inputClass} resize-y`}
            placeholder="Ej. Mantener núcleo indexado 40–45%, evitar compras impulsivas fuera de banda, rebalancear con aportes nuevos antes de vender..."
          />
        </Field>

        {/* Operating Rules */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-200 uppercase tracking-wider">
              Reglas Operativas ({rules.length})
            </span>
            <button type="button" onClick={addRule} className={secondaryButtonClass}>
              <Plus className="w-3.5 h-3.5" />
              Agregar regla
            </button>
          </div>

          {rules.length === 0 ? (
            <p className="text-xs text-slate-500 italic py-2">
              Todavía no cargaste reglas operativas.
            </p>
          ) : (
            <div className="space-y-2.5">
              {rules.map((r, idx) => (
                <div key={r.id} className="rounded-xl bg-slate-800/40 border border-slate-800 p-3 space-y-2">
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={r.title}
                      onChange={(e) => updateRule(idx, 'title', e.target.value)}
                      className={`${inputClass} text-xs py-1.5 flex-1 font-semibold`}
                      placeholder="Título de la regla (ej. Despliegue de Cash)"
                      maxLength={120}
                    />
                    <button
                      type="button"
                      onClick={() => removeRule(idx)}
                      className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-slate-800"
                      title="Quitar regla"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                  <textarea
                    value={r.detail}
                    onChange={(e) => updateRule(idx, 'detail', e.target.value)}
                    rows={2}
                    maxLength={600}
                    className={`${inputClass} text-xs py-1.5 resize-y`}
                    placeholder="Detalle concreto de cómo se ejecuta esta regla..."
                  />
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Roadmap */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-200 uppercase tracking-wider">
              Hoja de Ruta ({roadmap.length})
            </span>
            <button type="button" onClick={addRoadmapItem} className={secondaryButtonClass}>
              <Plus className="w-3.5 h-3.5" />
              Agregar hito
            </button>
          </div>

          {roadmap.length === 0 ? (
            <p className="text-xs text-slate-500 italic py-2">
              Todavía no cargaste hitos en tu hoja de ruta.
            </p>
          ) : (
            <div className="space-y-2.5">
              {roadmap.map((m, idx) => (
                <div key={m.id} className="rounded-xl bg-slate-800/40 border border-slate-800 p-3 space-y-2">
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                    <input
                      type="text"
                      value={m.title}
                      onChange={(e) => updateRoadmapItem(idx, 'title', e.target.value)}
                      className={`${inputClass} text-xs py-1.5 sm:col-span-6 font-semibold`}
                      placeholder="Hito (ej. Implementar bloque Oro 7.5%)"
                      maxLength={140}
                    />
                    <select
                      value={m.status}
                      onChange={(e) => updateRoadmapItem(idx, 'status', e.target.value)}
                      className={`${inputClass} text-xs py-1.5 sm:col-span-3`}
                    >
                      {ROADMAP_STATUSES.map((st) => (
                        <option key={st.value} value={st.value}>
                          {st.label}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={m.target_date}
                      onChange={(e) => updateRoadmapItem(idx, 'target_date', e.target.value)}
                      className={`${inputClass} text-xs py-1.5 sm:col-span-2 font-mono`}
                      placeholder="2027-Q1"
                      maxLength={30}
                    />
                    <div className="sm:col-span-1 flex justify-end">
                      <button
                        type="button"
                        onClick={() => removeRoadmapItem(idx)}
                        className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-slate-800"
                        title="Quitar hito"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                  <input
                    type="text"
                    value={m.notes}
                    onChange={(e) => updateRoadmapItem(idx, 'notes', e.target.value)}
                    className={`${inputClass} text-xs py-1.5`}
                    placeholder="Notas opcionales (ej. DCA mensual con excedente USD)"
                    maxLength={500}
                  />
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Actions */}
        <div className="flex justify-end gap-2 pt-3 border-t border-slate-800">
          <button type="button" onClick={onClose} className={secondaryButtonClass}>
            Cancelar
          </button>
          <button type="submit" disabled={saving} className={primaryButtonClass}>
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            Guardar Playbook
          </button>
        </div>
      </form>
    </ModalShell>
  );
}
