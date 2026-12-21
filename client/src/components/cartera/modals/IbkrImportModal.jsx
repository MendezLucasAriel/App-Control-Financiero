import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Trash2,
  AlertTriangle,
  Check,
  Loader2,
  Info,
  ArrowRight,
  Plus,
  Wallet,
  History
} from 'lucide-react';
import {
  ModalShell,
  WarningBox,
  ErrorBox,
  Field,
  inputClass,
  primaryButtonClass,
  secondaryButtonClass,
  SegmentedControl
} from '../../common/ui';
import {
  formatMoney,
  formatQuantity,
  formatDate
} from '../../../utils/format';
import { ASSET_CLASSES } from '../labels';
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

  // Batches history
  const [batches, setBatches] = useState([]);
  const [loadingBatches, setLoadingBatches] = useState(false);
  const [undoingBatchId, setUndoingBatchId] = useState(null);

  // File and preview state
  const [csvText, setCsvText] = useState('');
  const [fileName, setFileName] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [preview, setPreview] = useState(null);
  const [accountMap, setAccountMap] = useState({});
  const [assetClassOverrides, setAssetClassOverrides] = useState({});
  const [filterStatus, setFilterStatus] = useState('all');

  // Sub-modal for registering unmapped assets
  const [searchModalAsset, setSearchModalAsset] = useState(null);

  // Final confirmation result
  const [importResult, setImportResult] = useState(null);

  // Local accounts fallback
  const [fetchedAccounts, setFetchedAccounts] = useState([]);

  const fileInputRef = useRef(null);

  // Load broker/exchange accounts if not provided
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

  // Load batches history on step 1
  const loadBatches = async () => {
    setLoadingBatches(true);
    try {
      const res = await fetchImportBatches();
      if (res?.success && Array.isArray(res.data)) {
        setBatches(res.data);
      }
    } catch {
      // Non-blocking error for batches list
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
    setAssetClassOverrides({});
    setFilterStatus('all');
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

      // Initialize editable class map for new assets to confirm before importing
      const initialOverrides = {};
      if (Array.isArray(data.assets_to_create)) {
        for (const a of data.assets_to_create) {
          const key = a.ticker || a.symbol;
          if (key) initialOverrides[key] = a.inferred_asset_class || a.asset_class || 'stock';
        }
      }
      setAssetClassOverrides(initialOverrides);

      // Auto-assign if exactly one broker account is active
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
        auto_register: true,
        asset_overrides: assetClassOverrides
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

  const groupedNewAssets = useMemo(() => {
    const list = preview?.assets_to_create || [];
    const groups = [
      { key: 'stock', label: 'Acciones', items: [] },
      { key: 'etf', label: 'ETFs', items: [] },
      { key: 'crypto', label: 'Cripto', items: [] },
      { key: 'bond', label: 'Bonos', items: [] },
      { key: 'cedear', label: 'CEDEARs', items: [] },
      { key: 'fund', label: 'Fondos', items: [] },
      { key: 'other', label: 'Otros', items: [] }
    ];
    const byKey = new Map(groups.map((g) => [g.key, g]));
    for (const a of list) {
      const sym = a.ticker || a.symbol;
      const cls = assetClassOverrides[sym] || a.inferred_asset_class || a.asset_class || 'stock';
      const target = byKey.get(cls) || byKey.get('other');
      target.items.push({ ...a, _sym: sym, _cls: cls });
    }
    return groups.filter((g) => g.items.length > 0);
  }, [preview, assetClassOverrides]);

  const filteredRows = useMemo(() => {
    if (!preview?.rows) return [];
    if (filterStatus === 'all') return preview.rows;
    return preview.rows.filter((r) => r.status === filterStatus);
  }, [preview, filterStatus]);

  if (!isOpen) return null;

  const modalTitle =
    step === 1
      ? 'Importar operaciones (IBKR)'
      : step === 2
        ? 'Vista previa de importación (IBKR)'
        : 'Importación finalizada';

  const filterOptions = [
    { value: 'all', label: `Todas (${preview?.summary?.total ?? 0})` },
    { value: 'new', label: `Nuevas (${preview?.summary?.new ?? 0})` },
    { value: 'duplicate', label: `Duplicadas (${preview?.summary?.duplicate ?? 0})` },
    { value: 'unmapped', label: `Sin activo (${preview?.summary?.unmapped ?? 0})` },
    { value: 'invalid', label: `Inválidas (${preview?.summary?.invalid ?? 0})` }
  ];

  return (
    <>
      <ModalShell title={modalTitle} onClose={handleClose} maxWidth="max-w-4xl">
        <div className="space-y-4">
          {error && <ErrorBox message={error} />}

          {/* PASO 1: Carga de archivo e Historial */}
          {step === 1 && (
            <div className="space-y-6">
              <div
                onDragOver={handleDragOver}
                onDragEnter={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
                className={`p-6 border-2 border-dashed rounded-2xl text-center transition ${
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
                  className="cursor-pointer flex flex-col items-center justify-center space-y-2"
                >
                  {loading ? (
                    <Loader2 className="w-8 h-8 text-emerald-400 animate-spin" />
                  ) : (
                    <div
                      className={`w-10 h-10 rounded-full flex items-center justify-center mb-1 transition ${
                        isDragging
                          ? 'bg-emerald-500/20 text-emerald-300 scale-110'
                          : 'bg-slate-800 text-slate-300'
                      }`}
                    >
                      <ArrowRight className="w-5 h-5 rotate-90 text-emerald-400" />
                    </div>
                  )}
                  <p
                    className={`text-sm font-semibold transition ${
                      isDragging ? 'text-emerald-400' : 'text-slate-200'
                    }`}
                  >
                    {loading
                      ? 'Analizando operaciones del archivo...'
                      : isDragging
                      ? 'Soltá tu archivo CSV acá...'
                      : 'Arrastrá o seleccioná tu archivo CSV de IBKR'}
                  </p>
                  <p className="text-xs text-slate-400 max-w-sm">
                    Flex Query de Interactive Brokers (Trades / Executions en formato CSV).
                  </p>
                  <span className={`${secondaryButtonClass} mt-2`}>
                    Examinar archivo
                  </span>
                </label>
              </div>

              {/* Historial de lotes anteriores */}
              <div className="space-y-3 pt-2">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                    <History className="w-3.5 h-3.5 text-slate-400" />
                    Historial de lotes importados
                  </h4>
                  {loadingBatches && <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-400" />}
                </div>

                {batches.length === 0 && !loadingBatches ? (
                  <p className="text-xs text-slate-500 py-4 text-center border border-slate-800/80 rounded-xl bg-slate-950/20">
                    No hay lotes de importación previos.
                  </p>
                ) : (
                  <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                    {batches.map((batch) => (
                      <div
                        key={batch.id}
                        className="flex items-center justify-between p-3 rounded-xl bg-slate-950/40 border border-slate-800 hover:border-slate-700/80 transition"
                      >
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold text-slate-200">
                              {batch.file_name || `Lote #${batch.id}`}
                            </span>
                            <span className="text-[11px] text-slate-500">
                              {formatBatchDate(batch.created_at)}
                            </span>
                          </div>
                          <div className="flex items-center gap-3 text-xs text-slate-400">
                            <span className="text-emerald-400 font-medium">
                              {batch.rows_new ?? 0} importadas
                            </span>
                            {batch.trades_left !== undefined && (
                              <span className="text-slate-500 text-[11px]">
                                Vigentes: {batch.trades_left}
                              </span>
                            )}
                            {(batch.rows_duplicate > 0 || batch.rows_skipped > 0) && (
                              <span className="text-slate-500 text-[11px]">
                                (omitidas: {(batch.rows_duplicate || 0) + (batch.rows_skipped || 0)})
                              </span>
                            )}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleUndoBatch(batch.id)}
                          disabled={loading || undoingBatchId === batch.id}
                          className="p-2 text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 rounded-lg transition"
                          title="Deshacer lote"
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

          {/* PASO 2: Vista previa, Mapeo y Activos no registrados */}
          {step === 2 && preview && (
            <div className="space-y-4">
              {/* Chips de resumen cuantitativo */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30">
                  <p className="text-xs text-emerald-400 font-medium">Nuevas</p>
                  <p className="text-xl font-bold text-emerald-400">{preview.summary?.new ?? 0}</p>
                </div>
                <div className="p-3 rounded-xl bg-slate-800/60 border border-slate-700">
                  <p className="text-xs text-slate-400 font-medium">Duplicadas</p>
                  <p className="text-xl font-bold text-slate-300">{preview.summary?.duplicate ?? 0}</p>
                </div>
                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30">
                  <p className="text-xs text-amber-400 font-medium">Sin activo</p>
                  <p className="text-xl font-bold text-amber-400">{preview.summary?.unmapped ?? 0}</p>
                </div>
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30">
                  <p className="text-xs text-rose-400 font-medium">Inválidas</p>
                  <p className="text-xl font-bold text-rose-400">{preview.summary?.invalid ?? 0}</p>
                </div>
              </div>

              {/* Mapeo de cuentas IBKR -> Cuentas locales broker/exchange */}
              <div className="p-4 rounded-xl bg-slate-950/40 border border-slate-800 space-y-3">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                  <Wallet className="w-4 h-4 text-emerald-400" />
                  <span>Asignación de Cuentas Destino</span>
                </div>
                {brokerAccounts.length === 0 ? (
                  <div className="text-xs text-amber-400 flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>No hay cuentas activas de tipo Broker o Exchange registradas. Creá o activá una primero en Cuentas.</span>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {preview.ibkr_accounts?.map((ibkrAcc) => (
                      <Field
                        key={ibkrAcc}
                        label={`Cuenta IBKR: ${ibkrAcc}`}
                        hint="Cuenta local donde se registrarán las operaciones y movimientos"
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
                              {acc.name}
                            </option>
                          ))}
                        </select>
                      </Field>
                    ))}
                  </div>
                )}
              </div>

              {/* Activos a registrar automáticamente — agrupados por tipo para revisión previa */}
              {preview.assets_to_create && preview.assets_to_create.length > 0 && (
                <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
                      <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                      <span>Confirmá el tipo de los {preview.assets_to_create.length} activo(s) nuevos antes de importar</span>
                    </div>
                    <span className="text-[11px] text-emerald-400/80">
                      Podés corregir Acción / ETF / Otro antes de guardar las operaciones
                    </span>
                  </div>
                  <div className="space-y-3 max-h-56 overflow-y-auto pr-1">
                    {groupedNewAssets.map((grp) => (
                      <div key={grp.key} className="space-y-1.5">
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-300/90">
                          {grp.label} ({grp.items.length})
                        </div>
                        <div className="space-y-1">
                          {grp.items.map((asset, idx) => (
                            <div
                              key={asset._sym || idx}
                              className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-900/80 border border-emerald-500/20 text-xs"
                            >
                              <div className="flex items-center gap-2 min-w-0 flex-1">
                                <span className="font-mono font-bold text-white">{asset._sym}</span>
                                {asset.listing_exchange && (
                                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
                                    {asset.listing_exchange}
                                  </span>
                                )}
                                {asset.currency && (
                                  <span className="text-[10px] font-mono text-emerald-300/90">
                                    {asset.currency}
                                  </span>
                                )}
                                {(asset.name || asset.description) && (
                                  <span className="text-slate-300 text-[11px] truncate">
                                    {asset.name || asset.description}
                                  </span>
                                )}
                              </div>
                              <select
                                value={asset._cls}
                                onChange={(e) =>
                                  setAssetClassOverrides((prev) => ({
                                    ...prev,
                                    [asset._sym]: e.target.value
                                  }))
                                }
                                className="bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 text-[11px] text-slate-100 focus:outline-none focus:ring-1 focus:ring-emerald-500/50"
                                title="Cambiar tipo de activo"
                              >
                                {ASSET_CLASSES.map((cls) => (
                                  <option key={cls.value} value={cls.value}>
                                    {cls.label}
                                  </option>
                                ))}
                              </select>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Activos sin registrar en el catálogo */}
              {preview.unmapped_assets && preview.unmapped_assets.length > 0 && (
                <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-xs font-semibold text-amber-300">
                      <Info className="w-4 h-4 text-amber-400 shrink-0" />
                      <span>Activos sin registrar en el catálogo ({preview.unmapped_assets.length})</span>
                    </div>
                    <span className="text-[11px] text-amber-400/80">
                      No pudieron identificarse automáticamente para el catálogo
                    </span>
                  </div>
                  <div className="divide-y divide-amber-500/20 max-h-40 overflow-y-auto">
                    {preview.unmapped_assets.map((asset, idx) => (
                      <div
                        key={`${asset.symbol || asset.conid || idx}`}
                        className="py-2 flex items-center justify-between gap-2 text-xs"
                      >
                        <div>
                          <span className="font-mono font-semibold text-slate-100">{asset.symbol || '—'}</span>
                          {asset.isin && <span className="text-slate-400 text-[11px] ml-2">ISIN: {asset.isin}</span>}
                          {asset.description && (
                            <span className="text-slate-400 text-[11px] ml-2">• {asset.description}</span>
                          )}
                          {asset.currency && (
                            <span className="text-amber-400/80 text-[11px] ml-1">({asset.currency})</span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => setSearchModalAsset({ symbol: asset.symbol, isin: asset.isin })}
                          className={secondaryButtonClass}
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Registrar
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Filtro y tabla de operaciones */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold text-slate-300 uppercase tracking-wider">
                    Operaciones ({preview.summary?.total ?? 0})
                  </h4>
                  <SegmentedControl
                    options={filterOptions}
                    value={filterStatus}
                    onChange={setFilterStatus}
                  />
                </div>

                <div className="max-h-64 overflow-y-auto border border-slate-800 rounded-xl bg-slate-950/40 text-xs">
                  <table className="w-full text-left border-collapse">
                    <thead className="sticky top-0 bg-slate-900 border-b border-slate-800 text-slate-400 text-[11px]">
                      <tr>
                        <th className="py-2 px-3 font-semibold">Fecha</th>
                        <th className="py-2 px-3 font-semibold">Tipo</th>
                        <th className="py-2 px-3 font-semibold">Símbolo</th>
                        <th className="py-2 px-3 font-semibold text-right">Cantidad</th>
                        <th className="py-2 px-3 font-semibold text-right">Precio</th>
                        <th className="py-2 px-3 font-semibold text-right">Comisión</th>
                        <th className="py-2 px-3 font-semibold">Estado / Motivo</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60 text-slate-300">
                      {filteredRows.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="py-4 text-center text-slate-500">
                            No hay operaciones para este filtro.
                          </td>
                        </tr>
                      ) : (
                        filteredRows.map((row, idx) => {
                          const isBuy = row.trade_type === 'buy';
                          return (
                            <tr key={`${row.external_id || idx}`} className="hover:bg-slate-800/30">
                              <td className="py-2 px-3 whitespace-nowrap font-mono text-[11px]">
                                {formatDate(row.trade_date)}
                              </td>
                              <td className="py-2 px-3">
                                <span
                                  className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase ${
                                    isBuy
                                      ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                                      : 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                                  }`}
                                >
                                  {isBuy ? 'Compra' : 'Venta'}
                                </span>
                              </td>
                              <td className="py-2 px-3 font-mono font-semibold text-slate-100">
                                {row.symbol || row.ticker || '—'}
                              </td>
                              <td className="py-2 px-3 text-right font-mono">
                                {formatQuantity(row.quantity)}
                              </td>
                              <td className="py-2 px-3 text-right font-mono">
                                {formatMoney(row.price, row.currency)}
                              </td>
                              <td className="py-2 px-3 text-right font-mono text-slate-400">
                                {row.fee ? formatMoney(row.fee, row.currency) : '—'}
                              </td>
                              <td className="py-2 px-3">
                                <div className="space-y-0.5">
                                  {row.status === 'new' && (
                                    <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                                      Nueva
                                    </span>
                                  )}
                                  {row.status === 'duplicate' && (
                                    <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-800 text-slate-400 border border-slate-700">
                                      Duplicada
                                    </span>
                                  )}
                                  {row.status === 'unmapped' && (
                                    <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold bg-amber-500/20 text-amber-400 border border-amber-500/30">
                                      Sin activo
                                    </span>
                                  )}
                                  {row.status === 'invalid' && (
                                    <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold bg-rose-500/20 text-rose-400 border border-rose-500/30">
                                      Inválida
                                    </span>
                                  )}
                                  {row.reason && (
                                    <p className="text-[11px] text-slate-400">{row.reason}</p>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Botones de acción */}
              <div className="flex items-center justify-between pt-4 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className={secondaryButtonClass}
                  disabled={loading}
                >
                  Volver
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
                    disabled={loading || (preview.summary?.new ?? 0) === 0 || !areAccountsMapped}
                    className={primaryButtonClass}
                  >
                    {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                    {preview?.assets_to_create?.length > 0
                      ? `Importar ${preview.summary?.new ?? 0} operaciones (y registrar ${preview.assets_to_create.length} activos)`
                      : `Importar ${preview.summary?.new ?? 0} operaciones`}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* PASO 3: Confirmación y Advertencias */}
          {step === 3 && (
            <div className="py-6 text-center space-y-4">
              <div className="w-12 h-12 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center mx-auto">
                <Check className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <h4 className="text-base font-bold text-white">¡Importación completada!</h4>
                <p className="text-sm text-slate-300">
                  {importResult?.imported ?? preview?.summary?.new ?? 0} operaciones importadas exitosamente
                </p>
                {importResult?.assets_created > 0 && (
                  <p className="text-xs text-emerald-400">
                    Se registraron automáticamente {importResult.assets_created} activos en el catálogo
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

              <div className="pt-4 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    onSuccess?.();
                    handleClose();
                  }}
                  className={primaryButtonClass}
                >
                  Entendido
                </button>
              </div>
            </div>
          )}
        </div>
      </ModalShell>

      {/* Modal secundario para dar de alta activo no registrado */}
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
