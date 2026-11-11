import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Trash2,
  AlertTriangle,
  Check,
  Loader2,
  ArrowDownLeft,
  History,
  Landmark
} from 'lucide-react';
import {
  ModalShell,
  WarningBox,
  ErrorBox,
  Field,
  inputClass,
  primaryButtonClass,
  secondaryButtonClass
} from '../../common/ui';
import {
  formatMoney,
  formatQuantity,
  formatDate
} from '../../../utils/format';
import {
  previewIbkrImport,
  confirmIbkrImport,
  fetchImportBatches,
  undoImportBatch,
  fetchAccounts
} from '../../../services/api';
import AssetSearchModal from './AssetSearchModal';

const CONFIRM_UNDO_MSG = '¿Deshacer este lote de importación? Se eliminarán los trades y movimientos asociados.';

function formatBatchDate(createdAt) {
  if (!createdAt) return '—';
  const [datePart, timePart] = createdAt.split(' ');
  const formatted = formatDate(datePart);
  return timePart ? `${formatted} ${timePart.slice(0, 5)}` : formatted;
}

export default function IbkrImportModal({
  isOpen = false,
  onClose,
  onSuccess,
  accounts = []
}) {
  const [step, setStep] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  // Historial de lotes
  const [batches, setBatches] = useState([]);
  const [loadingBatches, setLoadingBatches] = useState(false);
  const [undoingBatchId, setUndoingBatchId] = useState(null);

  // Archivo y estado de vista previa
  const [csvText, setCsvText] = useState('');
  const [fileName, setFileName] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [preview, setPreview] = useState(null);
  const [accountMap, setAccountMap] = useState({});
  const [activeTab, setActiveTab] = useState('new'); // 'new' | 'assets' | 'duplicates'

  // Sub-modal para registrar activos no resueltos
  const [searchModalAsset, setSearchModalAsset] = useState(null);

  // Resultado final de confirmación
  const [importResult, setImportResult] = useState(null);

  // Cuentas locales fallback
  const [fetchedAccounts, setFetchedAccounts] = useState([]);

  const fileInputRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return;
    if (!accounts || accounts.length === 0) {
      fetchAccounts()
        .then((res) => {
          if (res?.success && Array.isArray(res.data)) {
            setFetchedAccounts(res.data);
          }
        })
        .catch(() => {});
    }
  }, [isOpen, accounts]);

  const brokerAccounts = useMemo(() => {
    const list = accounts && accounts.length > 0 ? accounts : fetchedAccounts;
    return list.filter((a) => a.is_active && (a.type === 'broker' || a.type === 'exchange'));
  }, [accounts, fetchedAccounts]);

  const loadBatches = async () => {
    setLoadingBatches(true);
    try {
      const res = await fetchImportBatches();
      if (res?.success && Array.isArray(res.data)) {
        setBatches(res.data);
      }
    } catch {
      // Error no bloqueante
    } finally {
      setLoadingBatches(false);
    }
  };

  useEffect(() => {
    if (!isOpen || step !== 1) return;
    let active = true;
    fetchImportBatches()
      .then((res) => {
        if (active && res?.success && Array.isArray(res.data)) {
          setBatches(res.data);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isOpen, step]);

  const handleClose = () => {
    setStep(1);
    setLoading(false);
    setError(null);
    setCsvText('');
    setFileName('');
    setIsDragging(false);
    setPreview(null);
    setAccountMap({});
    setActiveTab('new');
    setSearchModalAsset(null);
    setImportResult(null);
    onClose?.();
  };

  const runPreview = async (text, name, currentMap = {}) => {
    setLoading(true);
    setError(null);
    try {
      const res = await previewIbkrImport({
        csv_text: text,
        account_map: { ...currentMap, auto_register: true },
        auto_register: true
      });
      if (!res.success) {
        setError(res.error || 'Error al analizar el archivo CSV');
        setLoading(false);
        return;
      }
      const data = res.data;
      setPreview(data);

      const nextMap = { ...currentMap };
      if (Array.isArray(data.ibkr_accounts) && brokerAccounts.length === 1) {
        for (const ibkrAcc of data.ibkr_accounts) {
          if (!nextMap[ibkrAcc]) {
            nextMap[ibkrAcc] = brokerAccounts[0].id;
          }
        }
      }
      setAccountMap(nextMap);
      setStep(2);
    } catch (err) {
      setError(err.message || 'Error de conexión al analizar el archivo');
    } finally {
      setLoading(false);
    }
  };

  const processFile = async (file) => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.csv') && file.type && !file.type.includes('csv')) {
      setError('Por favor, seleccioná un archivo CSV válido.');
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const text = await file.text();
      setCsvText(text);
      setFileName(file.name);
      await runPreview(text, file.name, accountMap);
    } catch (err) {
      setError(err.message || 'Error al leer el archivo');
      setLoading(false);
    } finally {
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (file) {
      await processFile(file);
    }
  };

  const handleDragOver = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!loading && !isDragging) {
      setIsDragging(true);
    }
  };

  const handleDragLeave = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.currentTarget.contains(e.relatedTarget)) return;
    setIsDragging(false);
  };

  const handleDrop = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (loading) return;

    const file = e.dataTransfer.files?.[0];
    if (file) {
      await processFile(file);
    }
  };

  const handleUndoBatch = async (batchId) => {
    const ok = window.confirm(CONFIRM_UNDO_MSG);
    if (!ok) return;

    setUndoingBatchId(batchId);
    setError(null);
    try {
      const res = await undoImportBatch(batchId);
      if (!res.success) {
        setError(res.error || 'Error al deshacer el lote de importación');
      } else {
        await loadBatches();
      }
    } catch (err) {
      setError(err.message || 'Error al deshacer el lote');
    } finally {
      setUndoingBatchId(null);
    }
  };

  const handleAssetSaved = async () => {
    setSearchModalAsset(null);
    if (csvText) {
      await runPreview(csvText, fileName, accountMap);
    }
  };

  const areAccountsMapped = useMemo(() => {
    if (!preview?.ibkr_accounts || preview.ibkr_accounts.length === 0) return true;
    const accountsWithNewRows = new Set(
      preview.rows?.filter((r) => r.status === 'new').map((r) => r.account || 'DEFAULT') || []
    );
    for (const acc of accountsWithNewRows) {
      if (!accountMap[acc]) return false;
    }
    return true;
  }, [preview, accountMap]);

  const handleConfirmImport = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await confirmIbkrImport({
        csv_text: csvText,
        file_name: fileName,
        account_map: { ...accountMap, auto_register: true },
        auto_register: true
      });
      if (!res.success) {
        setError(res.error || 'Error al importar las operaciones');
        setLoading(false);
        return;
      }
      setImportResult(res.data);
      setStep(3);
    } catch (err) {
      setError(err.message || 'Error de conexión al importar operaciones');
    } finally {
      setLoading(false);
    }
  };

  // Listas divididas por estado para staging limpio
  const newTrades = useMemo(() => {
    return (preview?.rows || []).filter((r) => r.status === 'new');
  }, [preview]);

  const duplicateTrades = useMemo(() => {
    return (preview?.rows || []).filter((r) => r.status === 'duplicate');
  }, [preview]);

  const assetsToCreate = useMemo(() => {
    return preview?.assets_to_create || [];
  }, [preview]);

  if (!isOpen) return null;

  return (
    <>
      <ModalShell title="Asistente de Importación IBKR" onClose={handleClose} maxWidth="max-w-4xl">
        <div className="space-y-6">
          {/* Stepper Visual de 3 Pasos */}
          <div className="flex items-center justify-between px-2 pt-1 pb-4 border-b border-slate-800">
            <div className="flex items-center gap-2">
              <span
                className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold font-mono ${
                  step === 1
                    ? 'bg-emerald-500 text-slate-950 shadow-md shadow-emerald-500/20'
                    : 'bg-emerald-500/20 text-emerald-400'
                }`}
              >
                1
              </span>
              <span className={`text-xs font-semibold ${step === 1 ? 'text-white' : 'text-slate-400'}`}>
                Carga de extracto
              </span>
            </div>

            <div className="w-12 h-px bg-slate-800" />

            <div className="flex items-center gap-2">
              <span
                className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold font-mono ${
                  step === 2
                    ? 'bg-emerald-500 text-slate-950 shadow-md shadow-emerald-500/20'
                    : step > 2
                    ? 'bg-emerald-500/20 text-emerald-400'
                    : 'bg-slate-800 text-slate-500'
                }`}
              >
                2
              </span>
              <span className={`text-xs font-semibold ${step === 2 ? 'text-white' : 'text-slate-400'}`}>
                Conciliación y cuentas
              </span>
            </div>

            <div className="w-12 h-px bg-slate-800" />

            <div className="flex items-center gap-2">
              <span
                className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold font-mono ${
                  step === 3
                    ? 'bg-emerald-500 text-slate-950 shadow-md shadow-emerald-500/20'
                    : 'bg-slate-800 text-slate-500'
                }`}
              >
                3
              </span>
              <span className={`text-xs font-semibold ${step === 3 ? 'text-white' : 'text-slate-400'}`}>
                Confirmación
              </span>
            </div>
          </div>

          {error && <ErrorBox message={error} />}

          {/* PASO 1: Carga de archivo e Historial */}
          {step === 1 && (
            <div className="space-y-6">
              <div
                onDragOver={handleDragOver}
                onDragEnter={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
                className={`p-8 border-2 border-dashed rounded-2xl text-center transition ${
                  isDragging
                    ? 'border-emerald-500 bg-emerald-500/10 shadow-lg shadow-emerald-500/10'
                    : 'border-slate-700 hover:border-slate-600 bg-slate-950/40'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,text/csv"
                  onChange={handleFileChange}
                  className="hidden"
                  id="ibkr-csv-file-input"
                  disabled={loading}
                />
                <label
                  htmlFor="ibkr-csv-file-input"
                  className="cursor-pointer flex flex-col items-center justify-center space-y-2.5"
                >
                  {loading ? (
                    <Loader2 className="w-10 h-10 text-emerald-400 animate-spin" />
                  ) : (
                    <div
                      className={`w-12 h-12 rounded-2xl flex items-center justify-center mb-1 transition ${
                        isDragging
                          ? 'bg-emerald-500/20 text-emerald-300 scale-110'
                          : 'bg-slate-800 text-slate-300 border border-slate-700'
                      }`}
                    >
                      <ArrowDownLeft className="w-6 h-6 text-emerald-400" />
                    </div>
                  )}
                  <p className="text-base font-bold text-white tracking-tight">
                    {loading
                      ? 'Analizando operaciones del archivo...'
                      : isDragging
                      ? 'Soltá el archivo CSV acá...'
                      : 'Arrastrá o seleccioná tu archivo CSV de IBKR'}
                  </p>
                  <p className="text-xs text-slate-400 max-w-sm">
                    Reporte Activity Flex Query de Interactive Brokers en formato CSV.
                  </p>
                  <span className={`${primaryButtonClass} mt-2`}>
                    Examinar archivo
                  </span>
                </label>
              </div>

              {/* Historial de lotes previos con opción a deshacer */}
              <div className="space-y-3 pt-2">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                    <History className="w-4 h-4 text-emerald-400" />
                    Historial de Lotes Importados
                  </h4>
                  {loadingBatches && <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-400" />}
                </div>

                {batches.length === 0 && !loadingBatches ? (
                  <p className="text-xs text-slate-500 py-6 text-center border border-slate-800/80 rounded-xl bg-slate-950/20">
                    No hay lotes de importación previos.
                  </p>
                ) : (
                  <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                    {batches.map((batch) => (
                      <div
                        key={batch.id}
                        className="flex items-center justify-between p-3.5 rounded-xl bg-slate-950/40 border border-slate-800 hover:border-slate-700 transition"
                      >
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-bold text-slate-200">
                              {batch.file_name || `Lote #${batch.id}`}
                            </span>
                            <span className="text-[11px] font-mono text-slate-500">
                              {formatBatchDate(batch.created_at)}
                            </span>
                          </div>
                          <div className="flex items-center gap-3 text-xs text-slate-400 font-mono">
                            <span className="text-emerald-400 font-semibold">
                              {batch.rows_new ?? 0} importadas
                            </span>
                            {batch.trades_left !== undefined && (
                              <span className="text-slate-400">
                                Vigentes: {batch.trades_left}
                              </span>
                            )}
                            {(batch.rows_duplicate > 0 || batch.rows_skipped > 0) && (
                              <span className="text-slate-500 text-[11px]">
                                (duplicadas: {(batch.rows_duplicate || 0) + (batch.rows_skipped || 0)})
                              </span>
                            )}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleUndoBatch(batch.id)}
                          disabled={loading || undoingBatchId === batch.id}
                          className="p-2 text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 rounded-lg transition"
                          title="Deshacer este lote (revierte los movimientos)"
                        >
                          {undoingBatchId === batch.id ? (
                            <Loader2 className="w-4 h-4 animate-spin text-rose-400" />
                          ) : (
                            <Trash2 className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex justify-end pt-4 border-t border-slate-800">
                <button
                  type="button"
                  onClick={handleClose}
                  className={secondaryButtonClass}
                >
                  Cancelar
                </button>
              </div>
            </div>
          )}

          {/* PASO 2: Staging Visual & Conciliación */}
          {step === 2 && preview && (
            <div className="space-y-5">
              {/* Tarjeta de Asignación de Cuenta */}
              <div className="p-4 rounded-xl bg-slate-950/60 border border-slate-800 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                    <Landmark className="w-4 h-4 text-emerald-400" />
                    <span>Cuenta de destino en Control Financiero</span>
                  </div>
                  <span className="text-[11px] text-slate-400">
                    Archivo: <strong className="text-slate-200">{fileName}</strong>
                  </span>
                </div>

                {brokerAccounts.length === 0 ? (
                  <div className="text-xs text-amber-400 flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>No hay cuentas activas de tipo Broker registradas. Creá una primero en Cuentas.</span>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {preview.ibkr_accounts?.map((ibkrAcc) => (
                      <Field
                        key={ibkrAcc}
                        label={`Cuenta detectada en extracto: ${ibkrAcc}`}
                        hint="Cuenta donde impactarán los saldos líquidos y posiciones"
                      >
                        <select
                          value={accountMap[ibkrAcc] || ''}
                          onChange={(e) => {
                            const val = e.target.value ? Number(e.target.value) : '';
                            setAccountMap((prev) => ({ ...prev, [ibkrAcc]: val }));
                          }}
                          className={inputClass}
                        >
                          <option value="">Seleccionar cuenta destino...</option>
                          {brokerAccounts.map((acc) => (
                            <option key={acc.id} value={acc.id}>
                              {acc.name} ({acc.currency})
                            </option>
                          ))}
                        </select>
                      </Field>
                    ))}
                  </div>
                )}
              </div>

              {/* Banner de Impacto Patrimonial */}
              <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-emerald-300">
                <div className="space-y-1">
                  <p className="font-bold text-sm text-emerald-400 flex items-center gap-1.5">
                    <Check className="w-4 h-4" />
                    {newTrades.length} {newTrades.length === 1 ? 'operación lista' : 'operaciones listas'} para importar
                  </p>
                  <p className="text-emerald-400/80">
                    {assetsToCreate.length > 0
                      ? `Se registrarán ${assetsToCreate.length} nuevos activos en tu catálogo automáticamente.`
                      : 'Todos los activos ya se encuentran registrados en tu catálogo.'}
                  </p>
                </div>
                {duplicateTrades.length > 0 && (
                  <span className="text-[11px] font-mono text-slate-400 bg-slate-900/60 border border-slate-700/60 px-2.5 py-1 rounded-lg shrink-0">
                    {duplicateTrades.length} duplicadas ignoradas
                  </span>
                )}
              </div>

              {/* Pestañas de Staging: Nuevas / Activos a registrar / Duplicadas */}
              <div className="space-y-3">
                <div className="flex items-center gap-2 border-b border-slate-800 pb-2">
                  <button
                    type="button"
                    onClick={() => setActiveTab('new')}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition ${
                      activeTab === 'new'
                        ? 'bg-emerald-600 text-white'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                    }`}
                  >
                    Operaciones a ingresar ({newTrades.length})
                  </button>

                  {assetsToCreate.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setActiveTab('assets')}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition ${
                        activeTab === 'assets'
                          ? 'bg-emerald-600 text-white'
                          : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                      }`}
                    >
                      Activos nuevos ({assetsToCreate.length})
                    </button>
                  )}

                  {duplicateTrades.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setActiveTab('duplicates')}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition ${
                        activeTab === 'duplicates'
                          ? 'bg-slate-700 text-white'
                          : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                      }`}
                    >
                      Duplicadas ({duplicateTrades.length})
                    </button>
                  )}
                </div>

                {/* Contenido Pestaña 1: Operaciones Nuevas */}
                {activeTab === 'new' && (
                  <div className="max-h-64 overflow-y-auto border border-slate-800 rounded-xl bg-slate-950/40 text-xs">
                    <table className="w-full text-left border-collapse">
                      <thead className="sticky top-0 bg-slate-900 border-b border-slate-800 text-slate-400 text-[11px]">
                        <tr>
                          <th className="py-2.5 px-3 font-semibold">Fecha</th>
                          <th className="py-2.5 px-3 font-semibold">Tipo</th>
                          <th className="py-2.5 px-3 font-semibold">Ticker</th>
                          <th className="py-2.5 px-3 font-semibold text-right">Cantidad</th>
                          <th className="py-2.5 px-3 font-semibold text-right">Precio</th>
                          <th className="py-2.5 px-3 font-semibold text-right">Comisión</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/60 text-slate-300">
                        {newTrades.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="py-6 text-center text-slate-500">
                              No hay operaciones nuevas en este archivo.
                            </td>
                          </tr>
                        ) : (
                          newTrades.map((row, idx) => {
                            const isBuy = row.trade_type === 'buy';
                            return (
                              <tr key={idx} className="hover:bg-slate-800/30">
                                <td className="py-2 px-3 whitespace-nowrap font-mono text-[11px]">
                                  {formatDate(row.trade_date)}
                                </td>
                                <td className="py-2 px-3">
                                  <span
                                    className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                                      isBuy
                                        ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/30'
                                        : 'bg-rose-500/10 text-rose-400 border border-rose-500/30'
                                    }`}
                                  >
                                    {isBuy ? 'Compra' : 'Venta'}
                                  </span>
                                </td>
                                <td className="py-2 px-3 font-mono font-bold text-slate-100">
                                  {row.symbol || row.ticker || '—'}
                                </td>
                                <td className="py-2 px-3 text-right font-mono">
                                  {formatQuantity(row.quantity)}
                                </td>
                                <td className="py-2 px-3 text-right font-mono text-slate-200">
                                  {formatMoney(row.price, row.currency)}
                                </td>
                                <td className="py-2 px-3 text-right font-mono text-slate-400">
                                  {row.fee ? formatMoney(row.fee, row.currency) : '—'}
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Contenido Pestaña 2: Activos Nuevos a Registrar */}
                {activeTab === 'assets' && (
                  <div className="space-y-2">
                    <p className="text-xs text-slate-400">
                      Estos activos no existían previamente en tu catálogo y se darán de alta de forma automática vinculados a la cuenta seleccionada:
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-56 overflow-y-auto">
                      {assetsToCreate.map((asset, idx) => (
                        <div
                          key={asset.ticker || asset.symbol || idx}
                          className="p-3 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-between"
                        >
                          <div>
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono font-bold text-sm text-slate-100">
                                {asset.ticker || asset.symbol}
                              </span>
                              <span className="text-[10px] bg-slate-800 text-emerald-400 px-1.5 py-0.5 rounded border border-slate-700">
                                {asset.inferred_asset_class || asset.asset_class || 'stock'}
                              </span>
                            </div>
                            <p className="text-xs text-slate-400 truncate max-w-[200px]" title={asset.name || asset.description}>
                              {asset.name || asset.description || 'Activo IBKR'}
                            </p>
                          </div>
                          <span className="text-[10px] text-emerald-400 font-semibold bg-emerald-500/10 px-2 py-1 rounded-lg border border-emerald-500/30">
                            Alta automática
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Contenido Pestaña 3: Duplicadas */}
                {activeTab === 'duplicates' && (
                  <div className="max-h-56 overflow-y-auto border border-slate-800 rounded-xl bg-slate-950/40 text-xs p-3">
                    <p className="text-slate-400 text-xs mb-2">
                      Estas {duplicateTrades.length} operaciones ya se encuentran registradas en la base de datos y se omitirán para evitar duplicar saldos:
                    </p>
                    <div className="space-y-1.5 font-mono text-[11px] text-slate-500">
                      {duplicateTrades.map((d, i) => (
                        <div key={i} className="flex items-center justify-between py-1 border-b border-slate-800/40">
                          <span>{formatDate(d.trade_date)} · {d.symbol || d.ticker}</span>
                          <span>{d.quantity} @ {d.price} {d.currency}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Botones de acción */}
              <div className="flex items-center justify-between pt-4 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className={secondaryButtonClass}
                  disabled={loading}
                >
                  Volver al paso 1
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleClose}
                    className={secondaryButtonClass}
                    disabled={loading}
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmImport}
                    disabled={loading || newTrades.length === 0 || !areAccountsMapped}
                    className={primaryButtonClass}
                  >
                    {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                    {assetsToCreate.length > 0
                      ? `Importar ${newTrades.length} operaciones (y registrar ${assetsToCreate.length} activos)`
                      : `Importar ${newTrades.length} operaciones`}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* PASO 3: Confirmación y Éxito */}
          {step === 3 && (
            <div className="py-8 text-center space-y-4">
              <div className="w-14 h-14 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center mx-auto shadow-lg shadow-emerald-500/10">
                <Check className="w-7 h-7" />
              </div>
              <div className="space-y-1">
                <h4 className="text-lg font-bold text-white tracking-tight">
                  ¡Importación completada con éxito!
                </h4>
                <p className="text-sm text-slate-300">
                  {importResult?.imported ?? newTrades.length} operaciones registradas en el libro mayor
                </p>
                {importResult?.assets_created > 0 && (
                  <p className="text-xs text-emerald-400 font-medium">
                    Se dieron de alta {importResult.assets_created} nuevos activos en tu catálogo
                  </p>
                )}
                {importResult?.batch_id && (
                  <p className="text-xs font-mono text-slate-500 pt-1">
                    Identificador de lote: #{importResult.batch_id}
                  </p>
                )}
              </div>

              {importResult?.warnings && importResult.warnings.length > 0 && (
                <div className="text-left mt-4">
                  <WarningBox
                    title="Advertencias de saldo"
                    items={importResult.warnings}
                  />
                </div>
              )}

              <div className="pt-6 border-t border-slate-800 flex justify-center">
                <button
                  type="button"
                  onClick={() => {
                    onSuccess?.();
                    handleClose();
                  }}
                  className={primaryButtonClass}
                >
                  Ver operaciones importadas
                </button>
              </div>
            </div>
          )}
        </div>
      </ModalShell>

      {/* Sub-modal secundario si hace falta buscar manualmente */}
      {searchModalAsset && (
        <AssetSearchModal
          isOpen={true}
          initialQuery={searchModalAsset.isin || searchModalAsset.symbol || ''}
          onClose={() => setSearchModalAsset(null)}
          onSaved={handleAssetSaved}
        />
      )}
    </>
  );
}
