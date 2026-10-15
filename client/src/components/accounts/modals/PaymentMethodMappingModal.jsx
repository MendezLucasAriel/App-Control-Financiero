import React, { useState, useEffect } from 'react';
import { Loader2 } from 'lucide-react';
import { ModalShell, inputClass, primaryButtonClass, secondaryButtonClass, ErrorBox } from '../../common/ui';
import { ACCOUNT_TYPES } from '../labels';
import { fetchPaymentMethodMappings, fetchAccounts, savePaymentMethodMappings } from '../../../services/api';

export default function PaymentMethodMappingModal({ onClose, onSaved }) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [accounts, setAccounts] = useState([]);
  const [rows, setRows] = useState([]);
  const [applyToExisting, setApplyToExisting] = useState(true);
  const [resultSummary, setResultSummary] = useState(null);

  useEffect(() => {
    let isMounted = true;

    Promise.all([
      fetchPaymentMethodMappings(),
      fetchAccounts(true)
    ])
      .then(([mappingRes, accRes]) => {
        if (!isMounted) return;
        if (mappingRes.success && accRes.success) {
          const accList = accRes.data || [];
          setAccounts(accList);
          const rawMappings = mappingRes.data || [];

          const initialRows = rawMappings.map((item) => {
            const isPending = item.status === 'pending';
            const action = isPending ? (item.suggested_action || 'map') : 'keep';
            const defaultAccountId = item.suggested_account_id || item.account_id || (accList[0]?.id ? String(accList[0].id) : '');
            return {
              payment_method: item.payment_method,
              tx_count: item.tx_count,
              linked_count: item.linked_count,
              status: item.status,
              account_id: defaultAccountId ? String(defaultAccountId) : '',
              account_name: item.account_name,
              suggested_account_id: item.suggested_account_id,
              suggested_type: item.suggested_type,
              suggested_action: item.suggested_action,
              action,
              createName: item.payment_method,
              createType: item.suggested_type || 'wallet'
            };
          });
          setRows(initialRows);
        } else {
          setError(mappingRes.error || accRes.error || 'Error al cargar los medios de pago');
        }
      })
      .catch((err) => {
        if (isMounted) setError(err.message || 'Error de conexión');
      })
      .finally(() => {
        if (isMounted) setLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, []);

  const updateRow = (index, patch) => {
    setRows((prev) => {
      const next = [...prev];
      next[index] = { ...next[index], ...patch };
      return next;
    });
  };

  const handleSave = async (e) => {
    e.preventDefault();
    const activeChanges = rows.filter((r) => r.action !== 'keep');
    if (activeChanges.length === 0) return;

    setSaving(true);
    setError(null);

    try {
      const payload = {
        apply_to_existing: applyToExisting,
        mappings: activeChanges.map((r) => ({
          payment_method: r.payment_method,
          action: r.action,
          ...(r.action === 'map' ? { account_id: Number(r.account_id) } : {}),
          ...(r.action === 'create' ? { create: { name: r.createName.trim() || r.payment_method, type: r.createType } } : {})
        }))
      };

      const res = await savePaymentMethodMappings(payload);
      if (res.success) {
        setResultSummary(res.data);
      } else {
        setError(res.error || 'Error al guardar los vínculos');
      }
    } catch (err) {
      setError(err.message || 'Error al guardar los vínculos');
    } finally {
      setSaving(false);
    }
  };

  const activeChangesCount = rows.filter((r) => r.action !== 'keep').length;

  return (
    <ModalShell title="Vincular medios de pago con cuentas" onClose={onClose} maxWidth="max-w-3xl">
      {resultSummary ? (
        <div className="space-y-5 py-2">
          <div className="p-4 bg-emerald-500/10 border border-emerald-500/30 rounded-xl text-emerald-300 text-sm leading-relaxed">
            Se crearon {resultSummary.created_accounts?.length || 0} cuentas, se reutilizaron {resultSummary.reused_accounts?.length || 0}, se guardaron {resultSummary.mappings_saved || 0} vínculos y se actualizaron {resultSummary.transactions_updated || 0} movimientos.
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => {
                if (onSaved) onSaved();
                onClose();
              }}
              className={primaryButtonClass}
            >
              Entendido
            </button>
          </div>
        </div>
      ) : loading ? (
        <div className="flex items-center justify-center p-12 text-slate-400">
          <Loader2 className="w-8 h-8 animate-spin text-emerald-500" />
        </div>
      ) : rows.length === 0 ? (
        <div className="py-8 text-center text-sm text-slate-400">
          No hay medios de pago en tus transacciones.
        </div>
      ) : (
        <form onSubmit={handleSave} className="space-y-4">
          <p className="text-xs text-slate-400 leading-relaxed">
            Vinculá los medios de pago que usás en Transacciones con tus cuentas para que los gastos e ingresos impacten en sus saldos. Las tarjetas de crédito conviene ignorarlas: no son una cuenta con saldo.
          </p>

          <ErrorBox message={error} />

          <div className="overflow-x-auto border border-slate-800 rounded-xl">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-950/60 text-slate-400 font-semibold border-b border-slate-800 text-[11px]">
                <tr>
                  <th className="px-4 py-3">Medio de pago</th>
                  <th className="px-4 py-3">Estado</th>
                  <th className="px-4 py-3">Acción</th>
                  <th className="px-4 py-3">Detalle</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {rows.map((row, idx) => (
                  <tr key={row.payment_method} className="hover:bg-slate-850/40">
                    <td className="px-4 py-3 align-top whitespace-nowrap">
                      <div className="font-bold text-white">{row.payment_method}</div>
                      <div className="text-[11px] text-slate-400">
                        {row.tx_count} movimientos · {row.linked_count} vinculados
                      </div>
                    </td>
                    <td className="px-4 py-3 align-top whitespace-nowrap">
                      {row.status === 'mapped' ? (
                        <span className="px-2 py-0.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-[11px] font-medium">
                          Vinculado a {row.account_name}
                        </span>
                      ) : row.status === 'ignored' ? (
                        <span className="px-2 py-0.5 rounded-lg bg-slate-800 border border-slate-700 text-slate-400 text-[11px] font-medium">
                          Ignorado
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-300 text-[11px] font-medium">
                          Pendiente
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 align-top whitespace-nowrap">
                      <select
                        value={row.action}
                        onChange={(e) => updateRow(idx, { action: e.target.value })}
                        className={`${inputClass} text-xs py-1.5 min-w-[12rem]`}
                      >
                        <option value="keep">Sin cambios</option>
                        <option value="map">Vincular a cuenta existente</option>
                        <option value="create">Crear cuenta nueva</option>
                        <option value="ignore">Ignorar</option>
                      </select>
                    </td>
                    <td className="px-4 py-3 align-top min-w-[200px]">
                      {row.action === 'map' ? (
                        <select
                          value={row.account_id}
                          onChange={(e) => updateRow(idx, { account_id: e.target.value })}
                          className={`${inputClass} text-xs py-1.5`}
                        >
                          {accounts.length === 0 && <option value="">Sin cuentas disponibles</option>}
                          {accounts.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.name}
                            </option>
                          ))}
                        </select>
                      ) : row.action === 'create' ? (
                        <div className="flex flex-col gap-2">
                          <input
                            type="text"
                            value={row.createName}
                            onChange={(e) => updateRow(idx, { createName: e.target.value })}
                            placeholder="Nombre de cuenta"
                            className={`${inputClass} text-xs py-1.5 min-w-[8rem]`}
                          />
                          <select
                            value={row.createType}
                            onChange={(e) => updateRow(idx, { createType: e.target.value })}
                            className={`${inputClass} text-xs py-1.5`}
                          >
                            {ACCOUNT_TYPES.map((t) => (
                              <option key={t.value} value={t.value}>
                                {t.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      ) : (
                        <span className="text-slate-600 text-xs">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={applyToExisting}
              onChange={(e) => setApplyToExisting(e.target.checked)}
              className="rounded border-slate-700 bg-slate-800 text-emerald-600 focus:ring-emerald-500"
            />
            <span>Aplicar también a los movimientos existentes sin cuenta</span>
          </label>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-800">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className={secondaryButtonClass}
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={activeChangesCount === 0 || saving}
              className={primaryButtonClass}
            >
              {saving ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Guardando...</span>
                </>
              ) : (
                <span>Guardar cambios ({activeChangesCount})</span>
              )}
            </button>
          </div>
        </form>
      )}
    </ModalShell>
  );
}
