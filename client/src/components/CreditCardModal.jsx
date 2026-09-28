import React, { useState, useEffect } from 'react';
import { X, CreditCard, Check, AlertCircle } from 'lucide-react';
import { createCreditCard, updateCreditCard } from '../services/api';

const CARD_BRANDS = [
  { id: 'visa', name: 'Visa' },
  { id: 'mastercard', name: 'Mastercard' },
  { id: 'amex', name: 'American Express' },
  { id: 'cabal', name: 'Cabal' },
  { id: 'other', name: 'Otra' }
];

const CARD_COLORS = [
  { id: '#6366f1', label: 'Índigo' },
  { id: '#8b5cf6', label: 'Violeta' },
  { id: '#0ea5e9', label: 'Azul Celeste' },
  { id: '#10b981', label: 'Esmeralda' },
  { id: '#f59e0b', label: 'Ámbar' },
  { id: '#f43f5e', label: 'Rosa' },
  { id: '#475569', label: 'Pizarra' },
  { id: '#000000', label: 'Negro' }
];

export default function CreditCardModal({ isOpen, onClose, cardToEdit, onCardSaved }) {
  const [name, setName] = useState('');
  const [brand, setBrand] = useState('visa');
  const [closingDay, setClosingDay] = useState(24);
  const [dueDay, setDueDay] = useState(5);
  const [color, setColor] = useState('#6366f1');
  const [notes, setNotes] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (cardToEdit) {
      // eslint-disable-next-line react/set-state-in-effect -- synchronize modal form fields when cardToEdit changes or modal opens
      setName(cardToEdit.name || '');
      setBrand(cardToEdit.brand || 'visa');
      setClosingDay(cardToEdit.closing_day || 24);
      setDueDay(cardToEdit.due_day || 5);
      setColor(cardToEdit.color || '#6366f1');
      setNotes(cardToEdit.notes || '');
    } else {
      setName('');
      setBrand('visa');
      setClosingDay(24);
      setDueDay(5);
      setColor('#6366f1');
      setNotes('');
    }
    setError(null);
  }, [cardToEdit, isOpen]);

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Por favor indica el nombre de la tarjeta.');
      return;
    }

    const cDay = parseInt(closingDay, 10);
    const dDay = parseInt(dueDay, 10);

    if (isNaN(cDay) || cDay < 1 || cDay > 31) {
      setError('El día de cierre debe estar entre 1 y 31.');
      return;
    }
    if (isNaN(dDay) || dDay < 1 || dDay > 31) {
      setError('El día de vencimiento debe estar entre 1 y 31.');
      return;
    }

    setLoading(true);
    setError(null);

    const payload = {
      name: name.trim(),
      brand,
      closing_day: cDay,
      due_day: dDay,
      color,
      notes: notes.trim()
    };

    try {
      const res = cardToEdit
        ? await updateCreditCard(cardToEdit.id, payload)
        : await createCreditCard(payload);

      if (!res.success) {
        throw new Error(res.error || 'Error al guardar la tarjeta.');
      }

      onCardSaved(res.data);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fade-in">
      <div className="w-full max-w-lg bg-slate-900 border border-slate-800 rounded-2xl shadow-xl overflow-hidden animate-scale-in">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800 bg-slate-900/50">
          <div className="flex items-center gap-2.5">
            <div
              className="w-8 h-8 rounded-lg flex items-center justify-center text-white shadow-sm"
              style={{ backgroundColor: color }}
            >
              <CreditCard className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-100">
                {cardToEdit ? 'Editar Tarjeta de Crédito' : 'Nueva Tarjeta de Crédito'}
              </h3>
              <p className="text-xs text-slate-400">
                Configura los días de cierre y vencimiento para proyectar tus resúmenes
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-200 rounded-lg hover:bg-slate-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <div className="flex items-start gap-2.5 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs">
              <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Name */}
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">
              Nombre de la Tarjeta *
            </label>
            <input
              type="text"
              required
              placeholder="Ej: Visa Santander, Mastercard BBVA..."
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-800/80 border border-slate-700 text-slate-100 placeholder-slate-500 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/50 focus:border-indigo-500"
            />
            <p className="text-[11px] text-slate-500 mt-1">
              Las cuotas y gastos con este mismo nombre se vincularán automáticamente al resumen.
            </p>
          </div>

          {/* Brand */}
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">
              Emisor / Marca
            </label>
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
              {CARD_BRANDS.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => setBrand(b.id)}
                  className={`px-2.5 py-2 rounded-xl text-xs font-medium border text-center transition ${
                    brand === b.id
                      ? 'bg-indigo-600/20 border-indigo-500 text-indigo-300 shadow-sm'
                      : 'bg-slate-800/50 border-slate-700/60 text-slate-400 hover:text-slate-200 hover:bg-slate-800'
                  }`}
                >
                  {b.name}
                </button>
              ))}
            </div>
          </div>

          {/* Cycle Days */}
          <div className="grid grid-cols-2 gap-3 pt-1">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                Día de Cierre *
              </label>
              <div className="relative">
                <input
                  type="number"
                  min="1"
                  max="31"
                  required
                  value={closingDay}
                  onChange={(e) => setClosingDay(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-800/80 border border-slate-700 text-slate-100 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500/50 focus:border-indigo-500"
                />
                <span className="absolute right-3.5 top-2.5 text-xs text-slate-500">
                  de cada mes
                </span>
              </div>
              <p className="text-[10px] text-slate-500 mt-1">
                Hasta qué día entran compras
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                Día de Vencimiento *
              </label>
              <div className="relative">
                <input
                  type="number"
                  min="1"
                  max="31"
                  required
                  value={dueDay}
                  onChange={(e) => setDueDay(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-800/80 border border-slate-700 text-slate-100 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500/50 focus:border-indigo-500"
                />
                <span className="absolute right-3.5 top-2.5 text-xs text-slate-500">
                  de cada mes
                </span>
              </div>
              <p className="text-[10px] text-slate-500 mt-1">
                Día límite para pagar
              </p>
            </div>
          </div>

          {/* Color */}
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">
              Color de Tarjeta
            </label>
            <div className="flex flex-wrap gap-2">
              {CARD_COLORS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setColor(c.id)}
                  style={{ backgroundColor: c.id }}
                  className={`w-7 h-7 rounded-lg border-2 transition transform active:scale-95 flex items-center justify-center ${
                    color === c.id ? 'border-white scale-110 shadow-md' : 'border-transparent opacity-80 hover:opacity-100'
                  }`}
                  title={c.label}
                >
                  {color === c.id && <Check className="w-3.5 h-3.5 text-white stroke-[3]" />}
                </button>
              ))}
            </div>
          </div>

          {/* Notes */}
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">
              Notas u Observaciones (Opcional)
            </label>
            <textarea
              rows="2"
              placeholder="Ej: Tarjeta compartida, débito automático en cuenta..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl bg-slate-800/80 border border-slate-700 text-slate-100 placeholder-slate-500 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500/50 focus:border-indigo-500"
            />
          </div>

          {/* Actions */}
          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-400 hover:text-slate-200 rounded-xl hover:bg-slate-800 transition"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={loading}
              className="px-5 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 active:scale-95 rounded-xl shadow-md shadow-indigo-600/25 transition disabled:opacity-50"
            >
              {loading ? 'Guardando...' : cardToEdit ? 'Actualizar Tarjeta' : 'Crear Tarjeta'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
