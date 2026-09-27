import React, { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { ModalShell, Field, inputClass, primaryButtonClass, secondaryButtonClass, ErrorBox, WarningBox } from '../ui';
import { ACCOUNT_TYPES, todayISO } from '../labels';
import { normalizeDecimalInput } from '../../../utils/format';
import { createAccount, updateAccount, deleteAccount } from '../../../services/api';

export default function AccountModal({ account, onClose, onSaved }) {
  const isEditing = Boolean(account);

  const [name, setName] = useState(account?.name || '');
  const [type, setType] = useState(account?.type || 'bank');
  const [includeInPortfolio, setIncludeInPortfolio] = useState(
    isEditing ? Boolean(account.include_in_portfolio) : (type === 'broker' || type === 'exchange')
  );
  const [includeTouched, setIncludeTouched] = useState(false);
  const [color, setColor] = useState(account?.color || '#6366f1');
  const [notes, setNotes] = useState(account?.notes || '');
  const [isActive, setIsActive] = useState(isEditing ? Boolean(account.is_active) : true);

  // Opening balances (only on create)
  const [ars, setArs] = useState('');
  const [usd, setUsd] = useState('');
  const [usdt, setUsdt] = useState('');
  const [openingDate, setOpeningDate] = useState(todayISO());

  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState(null);
  const [savedWarnings, setSavedWarnings] = useState(null);

  const handleTypeChange = (e) => {
    const newType = e.target.value;
    setType(newType);
    if (!isEditing && !includeTouched) {
      setIncludeInPortfolio(newType === 'broker' || newType === 'exchange');
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('El nombre es requerido.');
      return;
    }
    setError(null);
    setSaving(true);

    try {
      let res;
      if (isEditing) {
        res = await updateAccount(account.id, {
          name: name.trim(),
          type,
          include_in_portfolio: includeInPortfolio ? 1 : 0,
          color,
          notes: notes.trim(),
          is_active: isActive ? 1 : 0
        });
      } else {
        const openingBalances = [];
        const normArs = normalizeDecimalInput(ars);
        if (normArs && Number(normArs) !== 0) {
          openingBalances.push({ currency: 'ARS', amount: Number(normArs), date: openingDate });
        }
        const normUsd = normalizeDecimalInput(usd);
        if (normUsd && Number(normUsd) !== 0) {
          openingBalances.push({ currency: 'USD', amount: Number(normUsd), date: openingDate });
        }
        const normUsdt = normalizeDecimalInput(usdt);
        if (normUsdt && Number(normUsdt) !== 0) {
          openingBalances.push({ currency: 'USDT', amount: Number(normUsdt), date: openingDate });
        }

        res = await createAccount({
          name: name.trim(),
          type,
          include_in_portfolio: includeInPortfolio ? 1 : 0,
          color,
          notes: notes.trim(),
          opening_balances: openingBalances
        });
      }

      setSaving(false);
      if (!res.success) {
        setError(res.error || 'No se pudo guardar la cuenta.');
        return;
      }

      onSaved();
      if (res.warnings && res.warnings.length > 0) {
        setSavedWarnings(res.warnings);
      } else {
        onClose();
      }
    } catch (err) {
      setSaving(false);
      setError(err.message || 'Error de conexión.');
    }
  };

  const handleDelete = async () => {
    if (!account) return;
    if (!window.confirm('¿Eliminar la cuenta? Solo se puede si no tiene movimientos.')) return;

    setDeleting(true);
    setError(null);
    try {
      const res = await deleteAccount(account.id);
      setDeleting(false);
      if (!res.success) {
        setError(res.error || 'No se pudo eliminar la cuenta.');
        return;
      }
      onSaved();
      onClose();
    } catch (err) {
      setDeleting(false);
      setError(err.message || 'Error de conexión.');
    }
  };

  if (savedWarnings !== null) {
    return (
      <ModalShell title={isEditing ? 'Editar cuenta' : 'Nueva cuenta'} onClose={onClose}>
        <div className="space-y-4">
          <WarningBox title="Operación guardada con advertencias" items={savedWarnings} />
          <div className="flex justify-end">
            <button type="button" onClick={onClose} className={primaryButtonClass}>
              Entendido
            </button>
          </div>
        </div>
      </ModalShell>
    );
  }

  return (
    <ModalShell title={isEditing ? 'Editar cuenta' : 'Nueva cuenta'} onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <ErrorBox message={error} />

        <Field label="Nombre">
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            className={inputClass}
            placeholder="Ej: Santander, Mercado Pago, Balanz"
          />
        </Field>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Tipo">
            <select value={type} onChange={handleTypeChange} className={inputClass}>
              {ACCOUNT_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </Field>

          <Field label="Color">
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={color}
                onChange={(e) => setColor(e.target.value)}
                className="w-10 h-9 p-0.5 bg-slate-800 border border-slate-700 rounded-xl cursor-pointer"
              />
              <span className="text-xs text-slate-400 font-mono">{color}</span>
            </div>
          </Field>
        </div>

        <Field
          label="Incluir en cartera de inversión"
          hint="Marcá las cuentas donde invertís (brokers, exchanges). Se usan para aportes, rendimiento y estrategias."
        >
          <div className="flex items-center gap-2 pt-1">
            <input
              type="checkbox"
              id="include_in_portfolio"
              checked={includeInPortfolio}
              onChange={(e) => {
                setIncludeTouched(true);
                setIncludeInPortfolio(e.target.checked);
              }}
              className="w-4 h-4 rounded border-slate-700 bg-slate-800 text-emerald-600 focus:ring-emerald-500/50"
            />
            <label htmlFor="include_in_portfolio" className="text-xs text-slate-300 cursor-pointer">
              Cuenta de inversión
            </label>
          </div>
        </Field>

        {isEditing && (
          <Field label="Estado">
            <div className="flex items-center gap-2 pt-1">
              <input
                type="checkbox"
                id="is_active"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="w-4 h-4 rounded border-slate-700 bg-slate-800 text-emerald-600 focus:ring-emerald-500/50"
              />
              <label htmlFor="is_active" className="text-xs text-slate-300 cursor-pointer">
                Cuenta activa
              </label>
            </div>
          </Field>
        )}

        <Field label="Notas">
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className={inputClass}
            placeholder="CBU, alias o notas adicionales..."
          />
        </Field>

        {!isEditing && (
          <div className="pt-2 border-t border-slate-800 space-y-3">
            <span className="block text-xs font-semibold text-slate-200">
              Saldos iniciales (opcional)
            </span>
            <div className="grid grid-cols-3 gap-2">
              <Field label="ARS">
                <input
                  type="text"
                  inputMode="decimal"
                  value={ars}
                  onChange={(e) => setArs(e.target.value)}
                  className={inputClass}
                  placeholder="0,00"
                />
              </Field>
              <Field label="USD">
                <input
                  type="text"
                  inputMode="decimal"
                  value={usd}
                  onChange={(e) => setUsd(e.target.value)}
                  className={inputClass}
                  placeholder="0,00"
                />
              </Field>
              <Field label="USDT">
                <input
                  type="text"
                  inputMode="decimal"
                  value={usdt}
                  onChange={(e) => setUsdt(e.target.value)}
                  className={inputClass}
                  placeholder="0,00"
                />
              </Field>
            </div>
            <Field label="Fecha de saldos iniciales">
              <input
                type="date"
                value={openingDate}
                onChange={(e) => setOpeningDate(e.target.value)}
                className={inputClass}
              />
            </Field>
          </div>
        )}

        {/* Botones al pie */}
        <div className="flex items-center justify-between pt-4 border-t border-slate-800">
          <div>
            {isEditing && (
              <button
                type="button"
                disabled={deleting || saving}
                onClick={handleDelete}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-rose-400 hover:text-rose-300 hover:bg-rose-500/10 border border-rose-500/20 transition disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Eliminar cuenta</span>
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={saving || deleting}
              className={secondaryButtonClass}
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving || deleting || !name.trim()}
              className={primaryButtonClass}
            >
              {saving ? 'Guardando...' : 'Guardar'}
            </button>
          </div>
        </div>
      </form>
    </ModalShell>
  );
}
