import React, { useState } from 'react';
import { 
  Tags, 
  Plus, 
  Trash2, 
  TrendingUp, 
  TrendingDown,
  X,
  FolderPlus
} from 'lucide-react';
import { createCategory, createSubdivision, deleteSubdivision, deleteCategory } from '../services/api';

export default function CategoriesManager({ categories, onRefreshCategories }) {
  const [activeTab, setActiveTab] = useState('ingreso'); // 'ingreso' | 'gasto'
  const [addingSubToCatId, setAddingSubToCatId] = useState(null);
  const [newSubName, setNewSubName] = useState('');
  const [submittingSub, setSubmittingSub] = useState(false);

  // New Category Modal
  const [isNewCatModalOpen, setIsNewCatModalOpen] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [newCatColor, setNewCatColor] = useState('#6366f1');
  const [submittingCat, setSubmittingCat] = useState(false);
  const [error, setError] = useState(null);

  const filteredCategories = categories.filter(c => c.type === activeTab);

  const handleAddSubdivision = async (categoryId) => {
    if (!newSubName.trim()) return;
    setSubmittingSub(true);
    try {
      const res = await createSubdivision({
        category_id: categoryId,
        name: newSubName.trim()
      });
      if (res.success) {
        setNewSubName('');
        setAddingSubToCatId(null);
        await onRefreshCategories();
      }
    } catch (err) {
      alert('Error al crear subdivisión: ' + err.message);
    } finally {
      setSubmittingSub(false);
    }
  };

  const handleDeleteSubdivision = async (id, name) => {
    if (!window.confirm(`¿Eliminar la subdivisión "${name}"?`)) return;
    try {
      await deleteSubdivision(id);
      await onRefreshCategories();
    } catch (err) {
      alert('Error al eliminar subdivisión: ' + err.message);
    }
  };

  const handleCreateCategory = async (e) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    setSubmittingCat(true);
    setError(null);
    try {
      const res = await createCategory({
        name: newCatName.trim(),
        type: activeTab,
        color: newCatColor,
        icon: 'Tag'
      });
      if (res.success) {
        setIsNewCatModalOpen(false);
        setNewCatName('');
        await onRefreshCategories();
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmittingCat(false);
    }
  };

  const handleDeleteCategory = async (id, name) => {
    if (!window.confirm(`¿Eliminar la categoría "${name}" y todas sus subdivisiones? Los movimientos asociados quedarán sin categoría.`)) return;
    try {
      const res = await deleteCategory(id);
      if (res && res.success === false) {
        alert('Error al eliminar categoría: ' + (res.error || res.message || 'Error desconocido'));
        return;
      }
      await onRefreshCategories();
    } catch (err) {
      alert('Error al eliminar categoría: ' + err.message);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-6 rounded-2xl bg-slate-900 border border-slate-800 shadow-xl">
        <div>
          <div className="flex items-center gap-2">
            <Tags className="w-5 h-5 text-indigo-400" />
            <h2 className="text-xl font-bold text-white tracking-tight">
              Categorías y Subdivisiones Personalizadas
            </h2>
          </div>
          <p className="text-xs text-slate-400 mt-1 max-w-xl">
            Organiza tus finanzas a tu medida. Crea subdivisiones para tus ingresos (sueldo, freelance, bonos) y gastos (servicios, súper, salidas, etc.).
          </p>
        </div>

        <button
          onClick={() => setIsNewCatModalOpen(true)}
          className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition shadow-md shadow-indigo-600/25 flex items-center gap-2"
        >
          <FolderPlus className="w-4 h-4" />
          <span>Nueva Categoría Principal</span>
        </button>
      </div>

      {/* Tabs Ingreso vs Gasto */}
      <div className="flex p-1 bg-slate-900/80 rounded-xl border border-slate-800 max-w-md">
        <button
          onClick={() => setActiveTab('ingreso')}
          className={`flex-1 py-2.5 rounded-lg text-xs font-bold transition flex items-center justify-center gap-2 ${
            activeTab === 'ingreso'
              ? 'bg-emerald-600 text-white shadow-md shadow-emerald-600/20'
              : 'text-slate-400 hover:text-white'
          }`}
        >
          <TrendingUp className="w-4 h-4" />
          Subdivisiones de Ingreso ({categories.filter(c => c.type === 'ingreso').length})
        </button>

        <button
          onClick={() => setActiveTab('gasto')}
          className={`flex-1 py-2.5 rounded-lg text-xs font-bold transition flex items-center justify-center gap-2 ${
            activeTab === 'gasto'
              ? 'bg-red-600 text-white shadow-md shadow-red-600/20'
              : 'text-slate-400 hover:text-white'
          }`}
        >
          <TrendingDown className="w-4 h-4" />
          Subdivisiones de Gasto ({categories.filter(c => c.type === 'gasto').length})
        </button>
      </div>

      {/* Grid of Categories and Subdivisions */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {filteredCategories.map(cat => (
          <div
            key={cat.id}
            className="p-5 rounded-2xl bg-slate-900/80 border border-slate-800 shadow-md flex flex-col justify-between"
          >
            <div>
              {/* Category Header */}
              <div className="flex items-center justify-between pb-3 border-b border-slate-800/80">
                <div className="flex items-center gap-2.5">
                  <div 
                    className="w-3.5 h-3.5 rounded-full" 
                    style={{ backgroundColor: cat.color || '#6366f1' }}
                  />
                  <h3 className="font-bold text-sm text-white">{cat.name}</h3>
                  <span className="text-[11px] text-slate-500 font-mono">
                    ({cat.subdivisions?.length || 0} subdivisiones)
                  </span>
                </div>

                <button
                  onClick={() => handleDeleteCategory(cat.id, cat.name)}
                  title="Eliminar categoría"
                  className="p-1 text-slate-500 hover:text-red-400 transition"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>

              {/* Subdivisions Pills */}
              <div className="py-3 flex flex-wrap gap-1.5">
                {cat.subdivisions?.map(sub => (
                  <div
                    key={sub.id}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800/80 border border-slate-700/80 text-xs text-slate-200 shadow-sm"
                  >
                    <span>{sub.name}</span>
                    <button
                      onClick={() => handleDeleteSubdivision(sub.id, sub.name)}
                      title="Eliminar subdivisión"
                      className="text-slate-500 hover:text-red-400 p-0.5 rounded transition"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}

                {(!cat.subdivisions || cat.subdivisions.length === 0) && (
                  <p className="text-xs text-slate-500 italic py-1">Sin subdivisiones asignadas aún.</p>
                )}
              </div>
            </div>

            {/* Inline Add Subdivision */}
            <div className="pt-2 mt-2 border-t border-slate-800/60">
              {addingSubToCatId === cat.id ? (
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    autoFocus
                    placeholder="Nombre de la nueva subdivisión..."
                    value={newSubName}
                    onChange={(e) => setNewSubName(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleAddSubdivision(cat.id)}
                    className="flex-1 px-3 py-1.5 bg-slate-950 border border-indigo-500/60 rounded-xl text-white text-xs focus:outline-none focus:ring-1 focus:ring-indigo-500"
                  />
                  <button
                    onClick={() => handleAddSubdivision(cat.id)}
                    disabled={submittingSub || !newSubName.trim()}
                    className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-semibold transition disabled:opacity-50"
                  >
                    {submittingSub ? '...' : 'Agregar'}
                  </button>
                  <button
                    onClick={() => {
                      setAddingSubToCatId(null);
                      setNewSubName('');
                    }}
                    className="p-1.5 text-slate-400 hover:text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => {
                    setAddingSubToCatId(cat.id);
                    setNewSubName('');
                  }}
                  className="inline-flex items-center gap-1.5 text-xs text-indigo-400 hover:text-indigo-300 font-medium py-1 transition"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>+ Agregar subdivisión a {cat.name}</span>
                </button>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* MODAL: Nueva Categoría */}
      {isNewCatModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
          <div className="relative w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800">
              <div className="flex items-center gap-2">
                <FolderPlus className="w-5 h-5 text-indigo-400" />
                <h3 className="text-base font-bold text-white">
                  Crear Categoría de {activeTab === 'ingreso' ? 'Ingreso' : 'Gasto'}
                </h3>
              </div>
              <button
                onClick={() => setIsNewCatModalOpen(false)}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateCategory} className="p-6 space-y-4">
              {error && (
                <div className="p-3 rounded-xl bg-red-950/40 border border-red-800 text-xs text-red-200">
                  {error}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Nombre de la Categoría *
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={newCatName}
                  onChange={(e) => setNewCatName(e.target.value)}
                  placeholder="Ej: Inversiones, Mascotas, Regalos"
                  className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Color Identificador
                </label>
                <div className="flex items-center gap-3">
                  <input
                    type="color"
                    value={newCatColor}
                    onChange={(e) => setNewCatColor(e.target.value)}
                    className="w-10 h-10 rounded-xl bg-transparent cursor-pointer border border-slate-700 p-0.5"
                  />
                  <span className="text-xs text-slate-400 font-mono">{newCatColor}</span>
                </div>
              </div>

              <div className="pt-2 flex gap-2">
                <button
                  type="button"
                  onClick={() => setIsNewCatModalOpen(false)}
                  className="flex-1 py-2.5 rounded-xl bg-slate-800 text-slate-300 hover:text-white text-xs font-semibold transition"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submittingCat}
                  className="flex-1 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition shadow-md shadow-indigo-600/25 disabled:opacity-50"
                >
                  {submittingCat ? 'Creando...' : 'Crear Categoría'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
