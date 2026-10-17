import React, { useState } from 'react';
import { Loader2 } from 'lucide-react';
import {
  ModalShell,
  Field,
  inputClass,
  primaryButtonClass,
  secondaryButtonClass,
  ErrorBox
} from '../../common/ui';
import { createWatchlist, updateWatchlist } from '../../../services/api';

export default function WatchlistModal({ watchlist = null, onClose, onSaved }) {
  const isEditing = Boolean(watchlist?.id);
  const [name, setName] = useState(watchlist?.name || '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError('El nombre es obligatorio.');
      return;
    }
    if (trimmed.length > 40) {
      setError('El nombre no puede superar los 40 caracteres.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const res = isEditing
        ? await updateWatchlist(watchlist.id, { name: trimmed })
        : await createWatchlist({ name: trimmed });

      if (res.success) {
        if (onSaved) onSaved(res.data);
        onClose();
      } else {
        setError(res.error || 'Error al guardar la watchlist.');
      }
    } catch (err) {
      setError(err.message || 'Error de conexión.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <ModalShell
      title={isEditing ? 'Renombrar watchlist' : 'Nueva watchlist'}
      onClose={onClose}
      maxWidth="max-w-md"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && <ErrorBox message={error} />}

        <Field label="Nombre" hint="Máximo 40 caracteres">
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={40}
            placeholder="Ej: En el radar"
            required
            autoFocus
            className={inputClass}
          />
        </Field>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            className={secondaryButtonClass}
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={loading || !name.trim()}
            className={primaryButtonClass}
          >
            {loading && <Loader2 className="w-4 h-4 animate-spin" />}
            Guardar
          </button>
        </div>
      </form>
    </ModalShell>
  );
}
