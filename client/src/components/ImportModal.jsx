import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  Upload,
  Check,
  AlertTriangle,
  Loader2,
  Sparkles,
  Info,
  RotateCcw,
  ArrowRight,
  Layers
} from 'lucide-react';
import confetti from 'canvas-confetti';
import {
  fetchImportFormats,
  previewCsvImport,
  previewPdfImport,
  classifyImportRowsWithAi,
  confirmCsvImport,
  fetchCreditCards,
  fetchAccounts
} from '../services/api';
import { formatMoney, formatDate } from '../utils/format';

const SECTION_LABELS = {
  previous_balance: 'Saldo anterior',
  consumos: 'Consumo',
  taxes: 'Impuesto',
  advance_payments: 'Pago anticipado',
  adjustments: 'Ajuste'
};

export default function ImportModal({
  isOpen,
  onClose,
  categories,
  onImportSuccess,
  initialMode = 'csv',
  initialPaymentMethod = 'Mercado Pago'
}) {
  const [importMode, setImportMode] = useState(initialMode); // 'csv' | 'pdf'
  const [step, setStep] = useState(1); // 1: upload, 2: mapping (CSV), 3: preview, 4: success
  const [file, setFile] = useState(null);
  const [csvText, setCsvText] = useState('');
  const [useTextInput, setUseTextInput] = useState(false);
  const [delimiter, setDelimiter] = useState('auto');
  const [defaultPaymentMethod, setDefaultPaymentMethod] = useState(initialPaymentMethod || 'Mercado Pago');
  const [defaultCurrency, setDefaultCurrency] = useState('ARS');
  const [defaultType, setDefaultType] = useState('auto'); // 'auto', 'gasto', 'ingreso', 'nota_credito'
  const [paymentMethods, setPaymentMethods] = useState(['Mercado Pago', 'Efectivo', 'Transferencia']);

  // PDF options
  const [pdfFormats, setPdfFormats] = useState([]);
  const [formatId, setFormatId] = useState('auto');
  const [statementYear, setStatementYear] = useState(() => new Date().getFullYear());
  const [useClosingDateForInstallments, setUseClosingDateForInstallments] = useState(true);
  const [statementMetadata, setStatementMetadata] = useState(null);
  const [detectedFormatName, setDetectedFormatName] = useState('');

  // Loading and error states
  const [isLoading, setIsLoading] = useState(false);
  const [isClassifyingAi, setIsClassifyingAi] = useState(false);
  const [error, setError] = useState(null);
  const [aiNotice, setAiNotice] = useState(null);

  // Parsed data
  const [headers, setHeaders] = useState([]);
  const [mapping, setMapping] = useState({
    dateCol: -1,
    descCol: -1,
    amountCol: -1,
    debitCol: -1,
    creditCol: -1,
    typeCol: -1,
    paymentMethodCol: -1,
    currencyCol: -1,
    isCreditNoteCol: -1,
    parentIdCol: -1
  });
  const [sampleRows, setSampleRows] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [availableParentExpenses, setAvailableParentExpenses] = useState([]);
  const [_summary, setSummary] = useState(null);
  const [importedCount, setImportedCount] = useState(0);

  // Bulk category assign state
  const [bulkCategoryId, setBulkCategoryId] = useState('');
  const [bulkSubdivisionId, setBulkSubdivisionId] = useState('');

  const fileInputRef = useRef(null);
  const [dragActive, setDragActive] = useState(false);

  // Load existing payment methods (cards + accounts) and PDF statement formats
  useEffect(() => {
    if (!isOpen) return;

    let isMounted = true;
    async function loadOptions() {
      try {
        const methods = new Set(['Mercado Pago', 'Efectivo', 'Transferencia']);
        const [cardsRes, accountsRes, formatsRes] = await Promise.allSettled([
          fetchCreditCards(),
          fetchAccounts(),
          fetchImportFormats()
        ]);

        if (cardsRes.status === 'fulfilled' && cardsRes.value?.success) {
          (cardsRes.value.data || []).forEach(c => {
            if (c.name) methods.add(c.name);
          });
        }

        if (accountsRes.status === 'fulfilled' && accountsRes.value?.success) {
          (accountsRes.value.data || []).forEach(a => {
            if (a.name) methods.add(a.name);
          });
        }

        if (formatsRes.status === 'fulfilled' && formatsRes.value?.success) {
          if (isMounted) {
            setPdfFormats(formatsRes.value.data || []);
          }
        }

        if (isMounted) {
          setPaymentMethods(Array.from(methods));
        }
      } catch {
        // Fallback to default options
      }
    }

    loadOptions();
    return () => {
      isMounted = false;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const handleModeSwitch = (nextMode) => {
    if (nextMode === importMode) return;
    setImportMode(nextMode);
    setFile(null);
    setError(null);
    setAiNotice(null);
    setStatementMetadata(null);
    setDetectedFormatName('');
    setStep(1);
  };

  // File drag & drop handlers
  const handleDrag = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'dragenter' || e.type === 'dragover') {
      setDragActive(true);
    } else if (e.type === 'dragleave') {
      setDragActive(false);
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFileSelected(e.dataTransfer.files[0]);
    }
  };

  const handleFileChange = (e) => {
    if (e.target.files && e.target.files[0]) {
      handleFileSelected(e.target.files[0]);
    }
  };

  const handleFileSelected = (selectedFile) => {
    setError(null);
    const lowerName = selectedFile.name.toLowerCase();

    if (importMode === 'pdf' || lowerName.endsWith('.pdf') || selectedFile.type === 'application/pdf') {
      if (!lowerName.endsWith('.pdf') && selectedFile.type !== 'application/pdf') {
        setError('Por favor selecciona un archivo con extensión .pdf.');
        return;
      }
      if (importMode !== 'pdf') {
        setImportMode('pdf');
      }
      // Infer year from filename if present (e.g. resumen-tarjeta-mercado-pago-2026-10.pdf)
      const yearMatch = selectedFile.name.match(/(20\d{2})/);
      if (yearMatch) {
        setStatementYear(Number(yearMatch[1]));
      }
      setFile(selectedFile);
      return;
    }

    if (!lowerName.endsWith('.csv') && !selectedFile.type.includes('csv') && !selectedFile.type.includes('text')) {
      setError('Por favor selecciona un archivo .csv, texto plano o cambia a Resumen PDF.');
      return;
    }
    setFile(selectedFile);
  };

  // Step 1 -> Process CSV preview
  const handleProcessCsv = async (customMapping = null) => {
    setError(null);
    setAiNotice(null);
    setStatementMetadata(null);
    setDetectedFormatName('');
    setIsLoading(true);

    try {
      let payload;
      if (useTextInput) {
        if (!csvText.trim()) {
          setError('El contenido CSV está vacío.');
          setIsLoading(false);
          return;
        }
        payload = {
          csvText,
          delimiter: delimiter === 'auto' ? null : delimiter,
          defaultPaymentMethod,
          defaultCurrency,
          defaultType,
          mapping: customMapping
        };
      } else {
        if (!file) {
          setError('Por favor selecciona un archivo CSV primero.');
          setIsLoading(false);
          return;
        }
        const formData = new FormData();
        formData.append('file', file);
        if (delimiter !== 'auto') formData.append('delimiter', delimiter);
        formData.append('defaultPaymentMethod', defaultPaymentMethod);
        formData.append('defaultCurrency', defaultCurrency);
        formData.append('defaultType', defaultType);
        if (customMapping) formData.append('mapping', JSON.stringify(customMapping));
        payload = formData;
      }

      const res = await previewCsvImport(payload);
      if (!res.success) {
        setError(res.error || 'Error al procesar el archivo CSV.');
        setIsLoading(false);
        return;
      }

      const {
        headers: h,
        detectedMapping,
        sampleRows: sRows,
        transactions: txs,
        availableParentExpenses: parentExpenses,
        summary: sm
      } = res.data;
      setHeaders(h || []);
      setMapping(customMapping || detectedMapping || {});
      setSampleRows(sRows || []);
      setTransactions(txs || []);
      setAvailableParentExpenses(parentExpenses || []);
      setSummary(sm || null);

      if (detectedMapping.dateCol === -1 || (detectedMapping.amountCol === -1 && detectedMapping.debitCol === -1)) {
        setStep(2);
      } else {
        setStep(3);
      }
    } catch (err) {
      console.error(err);
      setError(err.message || 'Error de comunicación con el servidor.');
    } finally {
      setIsLoading(false);
    }
  };

  // Step 1 -> Process PDF statement preview
  const handleProcessPdf = async () => {
    setError(null);
    setAiNotice(null);
    if (!file) {
      setError('Por favor selecciona un archivo PDF primero.');
      return;
    }

    setIsLoading(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('formatId', formatId || 'auto');
      if (statementYear) formData.append('statementYear', String(statementYear));
      if (defaultPaymentMethod && defaultPaymentMethod.trim()) {
        formData.append('defaultPaymentMethod', defaultPaymentMethod.trim());
      }
      formData.append('useClosingDateForInstallments', useClosingDateForInstallments ? 'true' : 'false');

      const res = await previewPdfImport(formData);
      if (!res.success) {
        setError(res.error || 'Error al procesar el resumen PDF.');
        setIsLoading(false);
        return;
      }

      const {
        formatName,
        defaultPaymentMethod: resolvedPm,
        statementMetadata: meta,
        transactions: txs,
        availableParentExpenses: parentExpenses,
        summary: sm
      } = res.data;

      setDetectedFormatName(formatName || '');
      if (resolvedPm && !defaultPaymentMethod) {
        setDefaultPaymentMethod(resolvedPm);
      }
      setStatementMetadata(meta || null);
      setTransactions(txs || []);
      setAvailableParentExpenses(parentExpenses || []);
      setSummary(sm || null);
      setStep(3);
    } catch (err) {
      console.error(err);
      setError(err.message || 'Error de comunicación con el servidor.');
    } finally {
      setIsLoading(false);
    }
  };

  // Re-run CSV preview with adjusted column mapping
  const handleApplyMapping = () => {
    handleProcessCsv(mapping);
  };

  // Row interaction handlers
  const sanitizeOrphanBatchLinks = (rows) => {
    const validParents = new Map();
    for (const r of rows) {
      if (r.selected && r.type === 'gasto' && !r.is_credit_note && r.batch_id !== undefined && r.batch_id !== null) {
        validParents.set(r.batch_id, r);
      }
    }
    return rows.map((r) => {
      if (r.parent_batch_id !== undefined && r.parent_batch_id !== null) {
        const parent = validParents.get(r.parent_batch_id);
        if (!parent || (parent.currency || 'ARS') !== (r.currency || 'ARS')) {
          return { ...r, parent_batch_id: null };
        }
      }
      return r;
    });
  };

  const handleToggleSelect = (index) => {
    setTransactions(prev => sanitizeOrphanBatchLinks(
      prev.map((t, idx) => idx === index ? { ...t, selected: !t.selected } : t)
    ));
  };

  const handleSelectAll = (select) => {
    setTransactions(prev => sanitizeOrphanBatchLinks(
      prev.map(t => ({ ...t, selected: select }))
    ));
  };

  const handleExcludeDuplicates = () => {
    setTransactions(prev => sanitizeOrphanBatchLinks(
      prev.map(t => ({
        ...t,
        selected: t.is_duplicate ? false : (t.section === 'previous_balance' || t.section === 'advance_payments' ? t.selected : true)
      }))
    ));
  };

  const getCategoryType = (catId) => {
    if (!catId) return null;
    const cat = (categories || []).find(c => String(c.id) === String(catId));
    return cat ? cat.type : null;
  };

  const handleRowChange = (index, field, value) => {
    setTransactions(prev => sanitizeOrphanBatchLinks(prev.map((t, idx) => {
      if (idx !== index) return t;
      const updated = { ...t, [field]: value };
      if (field === 'category_id') {
        updated.subdivision_id = null;
      }
      if (field === 'currency') {
        updated.parent_transaction_id = null;
        updated.parent_batch_id = null;
        if (value !== 'ARS') {
          updated.is_microexpense = 0;
        }
      }
      return updated;
    })));
  };

  const handleCycleRowKind = (index) => {
    setTransactions(prev => sanitizeOrphanBatchLinks(prev.map((t, idx) => {
      if (idx !== index) return t;
      const currentKind = t.is_credit_note ? 'nota_credito' : t.type;
      const nextKind = currentKind === 'gasto'
        ? 'ingreso'
        : currentKind === 'ingreso'
        ? 'nota_credito'
        : 'gasto';

      const targetCategoryType = nextKind === 'ingreso' ? 'ingreso' : 'gasto';
      const curCatType = getCategoryType(t.category_id);
      const keepCat = !curCatType || curCatType === targetCategoryType;

      return {
        ...t,
        type: nextKind === 'gasto' ? 'gasto' : 'ingreso',
        is_credit_note: nextKind === 'nota_credito' ? 1 : 0,
        parent_transaction_id: nextKind === 'nota_credito' ? t.parent_transaction_id : null,
        parent_batch_id: nextKind === 'nota_credito' ? t.parent_batch_id : null,
        category_id: keepCat ? t.category_id : null,
        subdivision_id: keepCat ? t.subdivision_id : null,
        is_microexpense: nextKind === 'gasto' ? t.is_microexpense : 0
      };
    })));
  };

  const handleParentSelection = (index, rawValue) => {
    setTransactions(prev => prev.map((t, idx) => {
      if (idx !== index) return t;
      if (!rawValue) {
        return {
          ...t,
          parent_transaction_id: null,
          parent_batch_id: null
        };
      }
      if (rawValue.startsWith('batch:')) {
        const batchId = Number(rawValue.slice(6));
        const parentTx = prev.find(p => p.batch_id === batchId);
        return {
          ...t,
          parent_batch_id: batchId,
          parent_transaction_id: null,
          currency: parentTx ? (parentTx.currency || 'ARS') : (t.currency || 'ARS'),
          category_id: parentTx && parentTx.category_id ? parentTx.category_id : t.category_id,
          subdivision_id: parentTx && parentTx.category_id ? (parentTx.subdivision_id || null) : t.subdivision_id
        };
      }
      if (rawValue.startsWith('db:')) {
        const dbId = Number(rawValue.slice(3));
        const parentDb = availableParentExpenses.find(p => p.id === dbId);
        return {
          ...t,
          parent_transaction_id: dbId,
          parent_batch_id: null,
          currency: parentDb ? (parentDb.currency || 'ARS') : (t.currency || 'ARS'),
          category_id: parentDb && parentDb.category_id ? parentDb.category_id : t.category_id,
          subdivision_id: parentDb && parentDb.category_id ? (parentDb.subdivision_id || null) : t.subdivision_id
        };
      }
      return t;
    }));
  };

  // Bulk category application
  const handleApplyBulkCategory = () => {
    if (!bulkCategoryId) return;
    const bulkCat = (categories || []).find(c => String(c.id) === String(bulkCategoryId));
    const bulkType = bulkCat ? bulkCat.type : null;

    setTransactions(prev => prev.map(t => {
      if (!t.selected) return t;
      const effectiveType = t.is_credit_note ? 'gasto' : t.type;
      if (bulkType && effectiveType !== bulkType) return t;
      return {
        ...t,
        category_id: Number(bulkCategoryId),
        subdivision_id: bulkSubdivisionId ? Number(bulkSubdivisionId) : null
      };
    }));
    setBulkCategoryId('');
    setBulkSubdivisionId('');
  };

  // Gemini AI auto-classification
  const handleClassifyWithAi = async () => {
    setError(null);
    setAiNotice(null);
    setIsClassifyingAi(true);

    try {
      const candidates = transactions
        .map((t, idx) => ({ ...t, originalIndex: idx }))
        .filter(t => t.selected && (!t.category_id || t.categorized_by !== 'history'))
        .slice(0, 50);

      if (candidates.length === 0) {
        setAiNotice('Todos los movimientos seleccionados ya poseen una categoría asignada.');
        setIsClassifyingAi(false);
        return;
      }

      const itemsToClassify = candidates.map(c => ({
        id: c.originalIndex,
        description: c.description,
        type: c.is_credit_note ? 'gasto' : c.type
      }));

      const res = await classifyImportRowsWithAi(itemsToClassify);
      if (!res.success) {
        if (res.needsApiKey) {
          setError('No tienes una Gemini API Key configurada. Puedes ingresarla en la pestaña Ajustes.');
        } else {
          setError(res.error || 'No se pudo clasificar con IA.');
        }
        setIsClassifyingAi(false);
        return;
      }

      const suggestions = res.data?.suggestions || [];
      let matchCount = 0;

      const suggestionMap = new Map();
      for (const s of suggestions) {
        suggestionMap.set(s.id, s);
      }

      setTransactions(prev => prev.map((t, idx) => {
        if (suggestionMap.has(idx)) {
          const sug = suggestionMap.get(idx);
          if (sug.category_id) {
            matchCount++;
            return {
              ...t,
              category_id: sug.category_id,
              subdivision_id: sug.subdivision_id || null,
              categorized_by: 'ai'
            };
          }
        }
        return t;
      }));

      setAiNotice(`✨ Se sugirieron categorías con IA para ${matchCount} movimientos.`);
    } catch (err) {
      console.error(err);
      setError('Error al clasificar con IA: ' + err.message);
    } finally {
      setIsClassifyingAi(false);
    }
  };

  // Confirm import
  const handleConfirmImport = async () => {
    setError(null);
    const selectedTxs = transactions.filter(t => t.selected);
    if (selectedTxs.length === 0) {
      setError('Debes seleccionar al menos un movimiento para importar.');
      return;
    }

    const looseMissingCategory = selectedTxs.find(
      t => t.is_credit_note && !t.parent_transaction_id && !t.parent_batch_id && !t.category_id
    );
    if (looseMissingCategory) {
      setError(`El reintegro "${looseMissingCategory.description || 'Sin descripción'}" no tiene gasto origen y requiere una categoría de gasto.`);
      return;
    }

    const selectedBatchExpenseIds = new Set(
      selectedTxs
        .filter(t => t.type === 'gasto' && !t.is_credit_note && t.batch_id !== undefined && t.batch_id !== null)
        .map(t => t.batch_id)
    );
    const missingBatchParent = selectedTxs.find(
      t => t.is_credit_note && t.parent_batch_id !== undefined && t.parent_batch_id !== null && !selectedBatchExpenseIds.has(t.parent_batch_id)
    );
    if (missingBatchParent) {
      setError(`El reintegro "${missingBatchParent.description || 'Sin descripción'}" apunta a un gasto del CSV que no está seleccionado.`);
      return;
    }

    setIsLoading(true);
    try {
      const res = await confirmCsvImport(selectedTxs);
      if (!res.success) {
        setError(res.error || 'Error al guardar los movimientos.');
        setIsLoading(false);
        return;
      }

      setImportedCount(res.data.count || selectedTxs.length);
      setStep(4);

      try {
        confetti({
          particleCount: 80,
          spread: 70,
          origin: { y: 0.6 }
        });
      } catch {
        // Confetti failed silently
      }

      if (onImportSuccess) {
        onImportSuccess();
      }
    } catch (err) {
      console.error(err);
      setError(err.message || 'Error al confirmar la importación.');
    } finally {
      setIsLoading(false);
    }
  };

  const getSubdivisionsForCategory = (catId) => {
    if (!catId) return [];
    const cat = (categories || []).find(c => String(c.id) === String(catId));
    return cat ? (cat.subdivisions || []) : [];
  };

  const selectedRows = transactions.filter(t => t.selected);
  const selectedCount = selectedRows.length;
  const selectedGastosArs = selectedRows
    .filter(t => t.type === 'gasto' && !t.is_credit_note && (t.currency || 'ARS') === 'ARS')
    .reduce((s, t) => s + t.amount, 0);
  const selectedGastosUsd = selectedRows
    .filter(t => t.type === 'gasto' && !t.is_credit_note && t.currency === 'USD')
    .reduce((s, t) => s + t.amount, 0);
  const selectedIngresosArs = selectedRows
    .filter(t => t.type === 'ingreso' && !t.is_credit_note && (t.currency || 'ARS') === 'ARS')
    .reduce((s, t) => s + t.amount, 0);
  const selectedIngresosUsd = selectedRows
    .filter(t => t.type === 'ingreso' && !t.is_credit_note && t.currency === 'USD')
    .reduce((s, t) => s + t.amount, 0);
  const selectedCreditNotes = selectedRows.filter(t => Boolean(t.is_credit_note));
  const selectedCreditNotesArs = selectedCreditNotes
    .filter(t => (t.currency || 'ARS') === 'ARS')
    .reduce((s, t) => s + t.amount, 0);
  const selectedCreditNotesUsd = selectedCreditNotes
    .filter(t => t.currency === 'USD')
    .reduce((s, t) => s + t.amount, 0);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-sm overflow-y-auto">
      <div className="relative w-full max-w-5xl bg-slate-900 border border-slate-800 rounded-3xl p-5 sm:p-7 shadow-2xl my-auto text-slate-100 max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between pb-4 border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-2xl bg-indigo-500/10 border border-indigo-500/20 text-indigo-400">
              <Upload className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-white flex items-center gap-2">
                Importador de Extractos y Resúmenes
              </h2>
              <p className="text-xs text-slate-400">
                Importa extractos CSV o resúmenes PDF de tarjetas con soporte ARS/USD y prevención de duplicados
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Stepper Progress Bar */}
        <div className="py-3 px-1 border-b border-slate-800/60 shrink-0 flex items-center justify-between text-xs font-medium">
          <div className={`flex items-center gap-1.5 ${step === 1 ? 'text-indigo-400 font-bold' : step > 1 ? 'text-emerald-400' : 'text-slate-500'}`}>
            <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] ${step === 1 ? 'bg-indigo-600 text-white' : step > 1 ? 'bg-emerald-500/20 text-emerald-400' : 'bg-slate-800 text-slate-400'}`}>
              {step > 1 ? <Check className="w-3 h-3" /> : '1'}
            </span>
            <span>1. Subir Archivo</span>
          </div>
          {importMode === 'csv' && (
            <>
              <ArrowRight className="w-3.5 h-3.5 text-slate-600" />
              <div className={`flex items-center gap-1.5 ${step === 2 ? 'text-indigo-400 font-bold' : step > 2 ? 'text-emerald-400' : 'text-slate-500'}`}>
                <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] ${step === 2 ? 'bg-indigo-600 text-white' : step > 2 ? 'bg-emerald-500/20 text-emerald-400' : 'bg-slate-800 text-slate-400'}`}>
                  {step > 2 ? <Check className="w-3 h-3" /> : '2'}
                </span>
                <span>2. Mapear Columnas</span>
              </div>
            </>
          )}
          <ArrowRight className="w-3.5 h-3.5 text-slate-600" />
          <div className={`flex items-center gap-1.5 ${step === 3 ? 'text-indigo-400 font-bold' : step > 3 ? 'text-emerald-400' : 'text-slate-500'}`}>
            <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] ${step === 3 ? 'bg-indigo-600 text-white' : step > 3 ? 'bg-emerald-500/20 text-emerald-400' : 'bg-slate-800 text-slate-400'}`}>
              {step > 3 ? <Check className="w-3 h-3" /> : (importMode === 'csv' ? '3' : '2')}
            </span>
            <span>{importMode === 'csv' ? '3.' : '2.'} Revisión & Categorías</span>
          </div>
          <ArrowRight className="w-3.5 h-3.5 text-slate-600" />
          <div className={`flex items-center gap-1.5 ${step === 4 ? 'text-emerald-400 font-bold' : 'text-slate-500'}`}>
            <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] ${step === 4 ? 'bg-emerald-500 text-white' : 'bg-slate-800 text-slate-400'}`}>
              {importMode === 'csv' ? '4' : '3'}
            </span>
            <span>{importMode === 'csv' ? '4.' : '3.'} Listo</span>
          </div>
        </div>

        {/* Global Error Notice */}
        {error && (
          <div className="mt-3 p-3 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-xs flex items-start gap-2 shrink-0">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
            <div className="flex-1">{error}</div>
            <button onClick={() => setError(null)} className="text-rose-400 hover:text-white">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Body content based on step */}
        <div className="flex-1 overflow-y-auto py-4 min-h-[320px]">
          {/* STEP 1: Upload */}
          {step === 1 && (
            <div className="space-y-5">
              {/* Mode selector */}
              <div className="inline-flex p-1 rounded-2xl bg-slate-800/80 border border-slate-700/80">
                <button
                  type="button"
                  onClick={() => handleModeSwitch('csv')}
                  className={`px-4 py-1.5 rounded-xl text-xs font-semibold transition ${
                    importMode === 'csv'
                      ? 'bg-indigo-600 text-white shadow'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Extracto CSV
                </button>
                <button
                  type="button"
                  onClick={() => handleModeSwitch('pdf')}
                  className={`px-4 py-1.5 rounded-xl text-xs font-semibold transition flex items-center gap-1.5 ${
                    importMode === 'pdf'
                      ? 'bg-indigo-600 text-white shadow'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>Resumen PDF de Tarjeta</span>
                </button>
              </div>

              {importMode === 'csv' ? (
                <>
                  <div className="flex items-center justify-between">
                    <p className="text-xs text-slate-400">
                      Sube el archivo <code className="text-indigo-300">.csv</code> exportado desde tu banco (Santander, BBVA, Galicia, Brubank, etc.) o billetera virtual (Mercado Pago, Ualá).
                    </p>
                    <button
                      type="button"
                      onClick={() => setUseTextInput(!useTextInput)}
                      className="text-xs text-indigo-400 hover:underline"
                    >
                      {useTextInput ? 'Prefiero subir archivo' : 'Pegar texto CSV directamente'}
                    </button>
                  </div>

                  {!useTextInput ? (
                    <div
                      onDragEnter={handleDrag}
                      onDragLeave={handleDrag}
                      onDragOver={handleDrag}
                      onDrop={handleDrop}
                      onClick={() => fileInputRef.current?.click()}
                      className={`border-2 border-dashed rounded-3xl p-8 sm:p-10 text-center cursor-pointer transition flex flex-col items-center justify-center gap-3 ${
                        dragActive
                          ? 'border-indigo-500 bg-indigo-500/10'
                          : file
                          ? 'border-emerald-500/40 bg-emerald-500/5'
                          : 'border-slate-700 bg-slate-800/40 hover:bg-slate-800/70 hover:border-slate-600'
                      }`}
                    >
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept=".csv,text/csv,text/plain,.pdf,application/pdf"
                        onChange={handleFileChange}
                        className="hidden"
                      />
                      <div className={`p-4 rounded-2xl ${file ? 'bg-emerald-500/20 text-emerald-400' : 'bg-indigo-500/10 text-indigo-400'}`}>
                        <Upload className="w-8 h-8" />
                      </div>
                      {file ? (
                        <div>
                          <p className="text-sm font-semibold text-emerald-300">{file.name}</p>
                          <p className="text-xs text-slate-400 mt-1">{(file.size / 1024).toFixed(1)} KB • Clic o arrastra para cambiar</p>
                        </div>
                      ) : (
                        <div>
                          <p className="text-sm font-semibold text-slate-200">
                            Arrastra tu archivo CSV aquí, o <span className="text-indigo-400 underline">haz clic para examinar</span>
                          </p>
                          <p className="text-xs text-slate-500 mt-1">
                            Soporta delimitadores estándar de Argentina (comas y punto y coma) y columna de moneda (ARS / USD)
                          </p>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div>
                      <textarea
                        rows={8}
                        value={csvText}
                        onChange={(e) => setCsvText(e.target.value)}
                        placeholder="Pega aquí el contenido de tu archivo CSV (incluyendo encabezados)..."
                        className="w-full p-3 bg-slate-800 border border-slate-700 rounded-2xl text-slate-200 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                  )}

                  {/* CSV Options panel */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 p-4 rounded-2xl bg-slate-800/40 border border-slate-800">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-400 mb-1">
                        Medio de Pago por defecto
                      </label>
                      <input
                        type="text"
                        list="import-payment-methods"
                        value={defaultPaymentMethod}
                        onChange={(e) => setDefaultPaymentMethod(e.target.value)}
                        placeholder="Ej. Visa Santander, Mercado Pago"
                        className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                      <datalist id="import-payment-methods">
                        {paymentMethods.map(pm => (
                          <option key={pm} value={pm} />
                        ))}
                      </datalist>
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-slate-400 mb-1">
                        Moneda por defecto
                      </label>
                      <select
                        value={defaultCurrency}
                        onChange={(e) => setDefaultCurrency(e.target.value)}
                        className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      >
                        <option value="ARS">Pesos (ARS)</option>
                        <option value="USD">Dólares (USD)</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-slate-400 mb-1">
                        Delimitador de columnas
                      </label>
                      <select
                        value={delimiter}
                        onChange={(e) => setDelimiter(e.target.value)}
                        className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      >
                        <option value="auto">Automático (recomendado)</option>
                        <option value=";">Punto y coma (;)</option>
                        <option value=",">Coma (,)</option>
                        <option value="	">Tabulación</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-slate-400 mb-1">
                        Tipo de movimiento
                      </label>
                      <select
                        value={defaultType}
                        onChange={(e) => setDefaultType(e.target.value)}
                        className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      >
                        <option value="auto">Auto (negativos = gastos)</option>
                        <option value="gasto">Forzar todo como Gasto (resumen tarjeta)</option>
                        <option value="ingreso">Forzar todo como Ingreso</option>
                        <option value="nota_credito">Forzar todo como Nota de Crédito / Reintegro</option>
                      </select>
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <p className="text-xs text-slate-400">
                    Sube el archivo <code className="text-indigo-300">.pdf</code> de tu resumen mensual de tarjeta. Detectamos consumos en ARS y USD, cuotas e impuestos automáticamente.
                  </p>

                  <div
                    onDragEnter={handleDrag}
                    onDragLeave={handleDrag}
                    onDragOver={handleDrag}
                    onDrop={handleDrop}
                    onClick={() => fileInputRef.current?.click()}
                    className={`border-2 border-dashed rounded-3xl p-8 sm:p-10 text-center cursor-pointer transition flex flex-col items-center justify-center gap-3 ${
                      dragActive
                        ? 'border-indigo-500 bg-indigo-500/10'
                        : file
                        ? 'border-emerald-500/40 bg-emerald-500/5'
                        : 'border-slate-700 bg-slate-800/40 hover:bg-slate-800/70 hover:border-slate-600'
                    }`}
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".pdf,application/pdf"
                      onChange={handleFileChange}
                      className="hidden"
                    />
                    <div className={`p-4 rounded-2xl ${file ? 'bg-emerald-500/20 text-emerald-400' : 'bg-indigo-500/10 text-indigo-400'}`}>
                      <Upload className="w-8 h-8" />
                    </div>
                    {file ? (
                      <div>
                        <p className="text-sm font-semibold text-emerald-300">{file.name}</p>
                        <p className="text-xs text-slate-400 mt-1">{(file.size / 1024).toFixed(1)} KB • Clic o arrastra para cambiar</p>
                      </div>
                    ) : (
                      <div>
                        <p className="text-sm font-semibold text-slate-200">
                          Arrastra el PDF del resumen aquí, o <span className="text-indigo-400 underline">haz clic para examinar</span>
                        </p>
                        <p className="text-xs text-slate-500 mt-1">
                          Formatos disponibles: {pdfFormats.length > 0 ? pdfFormats.map(f => f.name).join(', ') : 'Tarjeta de Crédito Mercado Pago'}
                        </p>
                      </div>
                    )}
                  </div>

                  {/* PDF Options panel */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-4 rounded-2xl bg-slate-800/40 border border-slate-800">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-400 mb-1">
                        Tarjeta / Medio de Pago
                      </label>
                      <input
                        type="text"
                        list="import-payment-methods-pdf"
                        value={defaultPaymentMethod}
                        onChange={(e) => setDefaultPaymentMethod(e.target.value)}
                        placeholder="Ej. Mercado Pago, Visa Santander"
                        className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                      <datalist id="import-payment-methods-pdf">
                        {paymentMethods.map(pm => (
                          <option key={pm} value={pm} />
                        ))}
                      </datalist>
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-slate-400 mb-1">
                        Formato de resumen
                      </label>
                      <select
                        value={formatId}
                        onChange={(e) => setFormatId(e.target.value)}
                        className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      >
                        <option value="auto">Auto-detectar formato</option>
                        {pdfFormats.map(fmt => (
                          <option key={fmt.id} value={fmt.id}>{fmt.name}</option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-slate-400 mb-1">
                        Año del resumen
                      </label>
                      <input
                        type="number"
                        min={2000}
                        max={2100}
                        value={statementYear}
                        onChange={(e) => setStatementYear(Number(e.target.value) || new Date().getFullYear())}
                        className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                  </div>

                  <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none px-1">
                    <input
                      type="checkbox"
                      checked={useClosingDateForInstallments}
                      onChange={(e) => setUseClosingDateForInstallments(e.target.checked)}
                      className="rounded accent-indigo-600"
                    />
                    <span>Usar fecha de cierre del resumen para las cuotas incluidas (recomendado para que impacten en el mes actual)</span>
                  </label>
                </>
              )}
            </div>
          )}

          {/* STEP 2: Column Mapping (CSV only) */}
          {step === 2 && (
            <div className="space-y-4">
              <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-amber-300 text-xs flex items-center gap-2">
                <Info className="w-4 h-4 shrink-0" />
                <span>
                  Revisa o ajusta qué columna de tu extracto corresponde a la Fecha, Concepto, Importe y Moneda:
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-4 rounded-2xl bg-slate-800/40 border border-slate-800">
                <div>
                  <label className="block text-[11px] font-medium text-slate-300 mb-1">
                    Columna de Fecha <span className="text-rose-400">*</span>
                  </label>
                  <select
                    value={mapping.dateCol}
                    onChange={(e) => setMapping(m => ({ ...m, dateCol: Number(e.target.value) }))}
                    className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value={-1}>-- Seleccionar columna --</option>
                    {headers.map((h, idx) => (
                      <option key={idx} value={idx}>{idx + 1}. {h || `Columna ${idx + 1}`}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-300 mb-1">
                    Columna de Descripción <span className="text-rose-400">*</span>
                  </label>
                  <select
                    value={mapping.descCol}
                    onChange={(e) => setMapping(m => ({ ...m, descCol: Number(e.target.value) }))}
                    className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value={-1}>-- Seleccionar columna --</option>
                    {headers.map((h, idx) => (
                      <option key={idx} value={idx}>{idx + 1}. {h || `Columna ${idx + 1}`}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-300 mb-1">
                    Columna de Monto <span className="text-rose-400">*</span>
                  </label>
                  <select
                    value={mapping.amountCol}
                    onChange={(e) => setMapping(m => ({ ...m, amountCol: Number(e.target.value) }))}
                    className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value={-1}>-- Seleccionar columna --</option>
                    {headers.map((h, idx) => (
                      <option key={idx} value={idx}>{idx + 1}. {h || `Columna ${idx + 1}`}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-4 rounded-2xl bg-slate-800/30 border border-slate-800/80">
                <div>
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">
                    Columna de Moneda (opcional)
                  </label>
                  <select
                    value={mapping.currencyCol ?? -1}
                    onChange={(e) => setMapping(m => ({ ...m, currencyCol: Number(e.target.value) }))}
                    className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value={-1}>-- Por defecto ({defaultCurrency}) --</option>
                    {headers.map((h, idx) => (
                      <option key={idx} value={idx}>{idx + 1}. {h || `Columna ${idx + 1}`}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">
                    Columna Es Nota de Crédito (opcional)
                  </label>
                  <select
                    value={mapping.isCreditNoteCol ?? -1}
                    onChange={(e) => setMapping(m => ({ ...m, isCreditNoteCol: Number(e.target.value) }))}
                    className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value={-1}>-- Ninguna / Auto --</option>
                    {headers.map((h, idx) => (
                      <option key={idx} value={idx}>{idx + 1}. {h || `Columna ${idx + 1}`}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">
                    Columna ID Gasto Origen (opcional)
                  </label>
                  <select
                    value={mapping.parentIdCol ?? -1}
                    onChange={(e) => setMapping(m => ({ ...m, parentIdCol: Number(e.target.value) }))}
                    className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value={-1}>-- Ninguna --</option>
                    {headers.map((h, idx) => (
                      <option key={idx} value={idx}>{idx + 1}. {h || `Columna ${idx + 1}`}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Sample Raw Rows Preview */}
              <div>
                <p className="text-xs font-semibold text-slate-400 mb-2">Primeras filas del archivo cargado:</p>
                <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-slate-950/60 max-h-48 text-[11px]">
                  <table className="w-full text-left">
                    <thead className="bg-slate-900 border-b border-slate-800 text-slate-400 sticky top-0">
                      <tr>
                        {headers.map((h, idx) => (
                          <th key={idx} className="p-2 font-medium whitespace-nowrap">
                            <span className="text-indigo-400 font-bold mr-1">#{idx + 1}</span>
                            {h || `Col ${idx + 1}`}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60 font-mono text-slate-300">
                      {sampleRows.map((r, rIdx) => (
                        <tr key={rIdx} className="hover:bg-slate-800/30">
                          {r.map((cell, cIdx) => (
                            <td key={cIdx} className="p-2 whitespace-nowrap max-w-[200px] truncate">
                              {cell}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* STEP 3: Interactive Preview & Categorization */}
          {step === 3 && (
            <div className="space-y-4">
              {/* PDF Metadata & Reconciliation Banner */}
              {statementMetadata && (
                <div className={`p-3.5 rounded-2xl border text-xs flex flex-wrap items-center justify-between gap-2 ${
                  statementMetadata.reconciled
                    ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-200'
                    : 'bg-amber-500/10 border-amber-500/25 text-amber-200'
                }`}>
                  <div className="flex items-center gap-2 flex-wrap">
                    <Info className="w-4 h-4 shrink-0" />
                    <span className="font-semibold">{detectedFormatName || 'Resumen PDF'}</span>
                    {statementMetadata.periodLabel && (
                      <span>• {statementMetadata.periodLabel} {statementMetadata.statementYear}</span>
                    )}
                    {statementMetadata.closingDate && (
                      <span>• Cierre: <strong>{formatDate(statementMetadata.closingDate)}</strong></span>
                    )}
                    {statementMetadata.dueDate && (
                      <span>• Vence: <strong>{formatDate(statementMetadata.dueDate)}</strong></span>
                    )}
                  </div>
                  <div className="text-[11px] font-medium">
                    {statementMetadata.reconciled ? (
                      <span>
                        ✓ Conciliado con el total del resumen ({formatMoney(statementMetadata.parsedTotals?.total_ars || 0, 'ARS')}
                        {statementMetadata.parsedTotals?.total_usd > 0 ? ` + ${formatMoney(statementMetadata.parsedTotals.total_usd, 'USD')}` : ''})
                      </span>
                    ) : (
                      <span>Revisá los montos detectados antes de confirmar</span>
                    )}
                  </div>
                </div>
              )}

              {/* Summary KPIs bar */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                <div className="p-3 rounded-2xl bg-slate-800/50 border border-slate-800">
                  <span className="text-[10px] text-slate-400 uppercase font-semibold">Total Detectados</span>
                  <p className="text-base font-bold text-white mt-0.5">{transactions.length}</p>
                </div>
                <div className="p-3 rounded-2xl bg-indigo-500/10 border border-indigo-500/20">
                  <span className="text-[10px] text-indigo-300 uppercase font-semibold">Seleccionados</span>
                  <p className="text-base font-bold text-indigo-400 mt-0.5">{selectedCount} / {transactions.length}</p>
                </div>
                <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/20">
                  <span className="text-[10px] text-rose-300 uppercase font-semibold">Total Gastos</span>
                  {(selectedGastosArs > 0 || selectedGastosUsd === 0) && (
                    <p className="text-base font-bold text-rose-400 mt-0.5">{formatMoney(selectedGastosArs, 'ARS')}</p>
                  )}
                  {selectedGastosUsd > 0 && (
                    <p className="text-xs font-bold text-rose-300 mt-0.5">{formatMoney(selectedGastosUsd, 'USD')}</p>
                  )}
                </div>
                <div className="p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/20">
                  <span className="text-[10px] text-emerald-300 uppercase font-semibold">Total Ingresos</span>
                  {(selectedIngresosArs > 0 || selectedIngresosUsd === 0) && (
                    <p className="text-base font-bold text-emerald-400 mt-0.5">{formatMoney(selectedIngresosArs, 'ARS')}</p>
                  )}
                  {selectedIngresosUsd > 0 && (
                    <p className="text-xs font-bold text-emerald-300 mt-0.5">{formatMoney(selectedIngresosUsd, 'USD')}</p>
                  )}
                </div>
                <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/20">
                  <span className="text-[10px] text-amber-300 uppercase font-semibold">Reintegros (NC)</span>
                  <p className="text-base font-bold text-amber-300 mt-0.5">
                    {selectedCreditNotes.length}
                  </p>
                  {selectedCreditNotesArs > 0 && (
                    <p className="text-[11px] font-semibold text-amber-200/90">{formatMoney(selectedCreditNotesArs, 'ARS')}</p>
                  )}
                  {selectedCreditNotesUsd > 0 && (
                    <p className="text-[11px] font-semibold text-amber-200/90">{formatMoney(selectedCreditNotesUsd, 'USD')}</p>
                  )}
                </div>
                <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/20">
                  <span className="text-[10px] text-amber-300 uppercase font-semibold">Duplicados</span>
                  <p className="text-base font-bold text-amber-400 mt-0.5">
                    {transactions.filter(t => t.is_duplicate).length}
                  </p>
                </div>
              </div>

              {/* Actions & AI Bar */}
              <div className="p-3 rounded-2xl bg-slate-800/40 border border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => handleSelectAll(true)}
                    className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700"
                  >
                    Seleccionar todos
                  </button>
                  <button
                    onClick={() => handleSelectAll(false)}
                    className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700"
                  >
                    Desmarcar
                  </button>
                  {transactions.some(t => t.is_duplicate) && (
                    <button
                      onClick={handleExcludeDuplicates}
                      className="px-2.5 py-1.5 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border border-amber-500/30 flex items-center gap-1"
                    >
                      <AlertTriangle className="w-3.5 h-3.5" />
                      <span>Excluir duplicados</span>
                    </button>
                  )}
                </div>

                {/* Bulk Category Assigner */}
                <div className="flex items-center gap-2">
                  <span className="text-slate-400 text-[11px] hidden sm:inline">Asignar a seleccionados:</span>
                  <select
                    value={bulkCategoryId}
                    onChange={(e) => {
                      setBulkCategoryId(e.target.value);
                      setBulkSubdivisionId('');
                    }}
                    className="px-2.5 py-1.5 bg-slate-800 border border-slate-700 rounded-xl text-xs text-white focus:outline-none"
                  >
                    <option value="">Categoría...</option>
                    {(categories || []).map(cat => (
                      <option key={cat.id} value={cat.id}>{cat.name} ({cat.type})</option>
                    ))}
                  </select>

                  {bulkCategoryId && getSubdivisionsForCategory(bulkCategoryId).length > 0 && (
                    <select
                      value={bulkSubdivisionId}
                      onChange={(e) => setBulkSubdivisionId(e.target.value)}
                      className="px-2.5 py-1.5 bg-slate-800 border border-slate-700 rounded-xl text-xs text-white focus:outline-none"
                    >
                      <option value="">Subdivisión (opcional)...</option>
                      {getSubdivisionsForCategory(bulkCategoryId).map(sub => (
                        <option key={sub.id} value={sub.id}>{sub.name}</option>
                      ))}
                    </select>
                  )}

                  <button
                    onClick={handleApplyBulkCategory}
                    disabled={!bulkCategoryId}
                    className="px-2.5 py-1.5 rounded-xl bg-slate-700 hover:bg-slate-600 disabled:opacity-40 text-white font-medium"
                  >
                    Aplicar
                  </button>
                </div>

                {/* AI Classifier Button */}
                <button
                  onClick={handleClassifyWithAi}
                  disabled={isClassifyingAi || selectedCount === 0}
                  className="px-3.5 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white font-semibold transition shadow-md shadow-purple-600/25 flex items-center gap-1.5 ml-auto"
                >
                  {isClassifyingAi ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Clasificando con IA...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Auto-clasificar con IA</span>
                    </>
                  )}
                </button>
              </div>

              {/* AI Notice */}
              {aiNotice && (
                <div className="p-3 rounded-2xl bg-purple-500/10 border border-purple-500/20 text-purple-300 text-xs flex items-center justify-between">
                  <span>{aiNotice}</span>
                  <button onClick={() => setAiNotice(null)} className="text-purple-400 hover:text-white">
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* Interactive Table */}
              <div className="border border-slate-800 rounded-2xl overflow-hidden bg-slate-950/70">
                <div className="overflow-x-auto max-h-[380px]">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-slate-900 border-b border-slate-800 text-slate-400 sticky top-0 z-10">
                      <tr>
                        <th className="p-3 w-10 text-center">
                          <input
                            type="checkbox"
                            checked={selectedCount === transactions.length && transactions.length > 0}
                            onChange={(e) => handleSelectAll(e.target.checked)}
                            className="rounded accent-indigo-600 cursor-pointer"
                          />
                        </th>
                        <th className="p-3 font-semibold">Fecha</th>
                        <th className="p-3 font-semibold">Tipo</th>
                        <th className="p-3 font-semibold">Moneda</th>
                        <th className="p-3 font-semibold min-w-[230px]">Descripción</th>
                        <th className="p-3 font-semibold text-right">Importe</th>
                        <th className="p-3 font-semibold min-w-[150px]">Categoría</th>
                        <th className="p-3 font-semibold min-w-[140px]">Subdivisión</th>
                        <th className="p-3 font-semibold">Estado</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {transactions.map((t, idx) => {
                        const rowCurrency = t.currency || 'ARS';
                        const isLinkedToParent = Boolean(
                          t.is_credit_note &&
                          (t.parent_transaction_id || (t.parent_batch_id !== null && t.parent_batch_id !== undefined))
                        );
                        const currentParentVal = t.parent_batch_id !== null && t.parent_batch_id !== undefined
                          ? `batch:${t.parent_batch_id}`
                          : t.parent_transaction_id
                          ? `db:${t.parent_transaction_id}`
                          : '';
                        const matchingBatchParents = t.is_credit_note
                          ? transactions.filter(
                            p => p.selected && p.type === 'gasto' && !p.is_credit_note &&
                              (p.currency || 'ARS') === rowCurrency &&
                              p.batch_id !== t.batch_id &&
                              (p.amount + 0.01 >= t.amount || p.batch_id === t.parent_batch_id)
                          )
                          : [];
                        const matchingDbParents = t.is_credit_note
                          ? availableParentExpenses.filter(
                            p => (p.currency || 'ARS') === rowCurrency &&
                              (p.remaining_reimbursable + 0.01 >= t.amount || p.id === t.parent_transaction_id)
                          )
                          : [];

                        return (
                        <tr
                          key={idx}
                          className={`transition ${
                            t.is_duplicate
                              ? 'bg-amber-500/5 hover:bg-amber-500/10'
                              : t.selected
                              ? 'hover:bg-slate-800/40'
                              : 'opacity-50 hover:opacity-75 bg-slate-900/30'
                          }`}
                        >
                          <td className="p-3 text-center">
                            <input
                              type="checkbox"
                              checked={t.selected}
                              onChange={() => handleToggleSelect(idx)}
                              className="rounded accent-indigo-600 cursor-pointer"
                            />
                          </td>
                          <td className="p-2 whitespace-nowrap">
                            <input
                              type="date"
                              value={t.date}
                              onChange={(e) => handleRowChange(idx, 'date', e.target.value)}
                              className="bg-slate-800 border border-slate-700 rounded-lg px-2 py-1 text-xs text-white focus:outline-none"
                            />
                            {t.original_date && t.original_date !== t.date && (
                              <div className="text-[10px] text-slate-500 mt-0.5 px-1">
                                Compra: {formatDate(t.original_date)}
                              </div>
                            )}
                          </td>
                          <td className="p-2 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => handleCycleRowKind(idx)}
                              title="Click para alternar entre Gasto, Ingreso y Reintegro (Nota de Crédito)"
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                                t.is_credit_note
                                  ? 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                                  : t.type === 'gasto'
                                  ? 'bg-rose-500/10 border-rose-500/30 text-rose-400'
                                  : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                              }`}
                            >
                              {t.is_credit_note && <RotateCcw className="w-3 h-3" />}
                              <span>{t.is_credit_note ? 'Reintegro' : t.type === 'gasto' ? 'Gasto' : 'Ingreso'}</span>
                            </button>
                          </td>
                          <td className="p-2 whitespace-nowrap">
                            <select
                              value={rowCurrency}
                              disabled={isLinkedToParent}
                              onChange={(e) => handleRowChange(idx, 'currency', e.target.value)}
                              title={isLinkedToParent ? 'Moneda heredada del gasto origen vinculado' : 'Moneda del movimiento'}
                              className="bg-slate-800 border border-slate-700 rounded-lg px-1.5 py-1 text-xs text-white focus:outline-none disabled:opacity-50"
                            >
                              <option value="ARS">ARS</option>
                              <option value="USD">USD</option>
                            </select>
                          </td>
                          <td className="p-2 space-y-1">
                            <input
                              type="text"
                              value={t.description}
                              onChange={(e) => handleRowChange(idx, 'description', e.target.value)}
                              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2 py-1 text-xs text-white focus:outline-none"
                            />
                            {t.section && t.section !== 'consumos' && (
                              <span className="inline-block mt-0.5 text-[10px] text-slate-400">
                                {SECTION_LABELS[t.section] || t.section}
                              </span>
                            )}
                            {Boolean(t.is_credit_note) && (
                              <select
                                value={currentParentVal}
                                onChange={(e) => handleParentSelection(idx, e.target.value)}
                                className="w-full bg-amber-950/40 border border-amber-500/30 rounded-lg px-2 py-1 text-[11px] text-amber-200 focus:outline-none"
                              >
                                <option value="">Sin gasto puntual (reintegro a categoría)</option>
                                {matchingBatchParents.length > 0 && (
                                  <optgroup label="Gastos en este archivo">
                                    {matchingBatchParents.map(p => (
                                      <option key={`batch-${p.batch_id}`} value={`batch:${p.batch_id}`}>
                                        [Lote {p.date}] {p.description} ({formatMoney(p.amount, p.currency || 'ARS')})
                                      </option>
                                    ))}
                                  </optgroup>
                                )}
                                {matchingDbParents.length > 0 && (
                                  <optgroup label="Gastos existentes en tu cuenta">
                                    {matchingDbParents.map(p => (
                                      <option key={`db-${p.id}`} value={`db:${p.id}`}>
                                        [#{p.id} · {p.date}] {p.description} (Disp: {formatMoney(p.remaining_reimbursable, p.currency || 'ARS')})
                                      </option>
                                    ))}
                                  </optgroup>
                                )}
                              </select>
                            )}
                          </td>
                          <td className="p-2 text-right whitespace-nowrap font-mono font-medium">
                            <span className={
                              t.is_credit_note
                                ? 'text-amber-300'
                                : t.type === 'gasto'
                                ? 'text-rose-400'
                                : 'text-emerald-400'
                            }>
                              {t.type === 'gasto' && !t.is_credit_note ? '-' : '+'}{formatMoney(t.amount, rowCurrency)}
                            </span>
                          </td>
                          <td className="p-2">
                            <select
                              value={t.category_id || ''}
                              onChange={(e) => handleRowChange(idx, 'category_id', e.target.value ? Number(e.target.value) : null)}
                              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2 py-1 text-xs text-white focus:outline-none"
                            >
                              <option value="">Sin categoría</option>
                              {(categories || [])
                                .filter(c => c.type === (t.is_credit_note ? 'gasto' : t.type))
                                .map(c => (
                                  <option key={c.id} value={c.id}>{c.name}</option>
                                ))}
                            </select>
                          </td>
                          <td className="p-2">
                            <select
                              value={t.subdivision_id || ''}
                              onChange={(e) => handleRowChange(idx, 'subdivision_id', e.target.value ? Number(e.target.value) : null)}
                              disabled={!t.category_id || getSubdivisionsForCategory(t.category_id).length === 0}
                              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2 py-1 text-xs text-white focus:outline-none disabled:opacity-30"
                            >
                              <option value="">Sin subdivisión</option>
                              {getSubdivisionsForCategory(t.category_id).map(sub => (
                                <option key={sub.id} value={sub.id}>{sub.name}</option>
                              ))}
                            </select>
                          </td>
                          <td className="p-2 whitespace-nowrap">
                            {t.is_duplicate ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-300 text-[10px] font-medium" title={t.duplicate_reason}>
                                <AlertTriangle className="w-3 h-3 text-amber-400" />
                                <span>Posible duplicado</span>
                              </span>
                            ) : isLinkedToParent ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-200 text-[10px] font-medium" title="Reintegro vinculado al gasto origen">
                                <span>↩️ Vinculado</span>
                              </span>
                            ) : t.section === 'previous_balance' || t.section === 'advance_payments' ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-800 text-slate-400 text-[10px] font-medium">
                                <span>Saldo anterior</span>
                              </span>
                            ) : t.categorized_by === 'history' ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-500/20 text-blue-300 text-[10px] font-medium" title="Categorizado por historial local">
                                <span>⚡ Historial</span>
                              </span>
                            ) : t.categorized_by === 'ai' ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-purple-500/20 text-purple-300 text-[10px] font-medium" title="Sugerido por IA">
                                <span>✨ IA</span>
                              </span>
                            ) : (
                              <span className="text-slate-500 text-[10px]">Listo</span>
                            )}
                          </td>
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* STEP 4: Success */}
          {step === 4 && (
            <div className="py-10 text-center flex flex-col items-center justify-center space-y-4">
              <div className="w-16 h-16 rounded-3xl bg-emerald-500/20 border border-emerald-500/30 text-emerald-400 flex items-center justify-center shadow-lg shadow-emerald-500/10">
                <Check className="w-8 h-8" />
              </div>
              <h3 className="text-xl font-bold text-white">¡Importación Exitosa!</h3>
              <p className="text-sm text-slate-300 max-w-md">
                Se han importado <strong className="text-emerald-400 font-bold">{importedCount}</strong> movimientos a tu registro contable de manera atómica y segura.
              </p>
            </div>
          )}
        </div>

        {/* Footer actions */}
        <div className="pt-4 border-t border-slate-800 shrink-0 flex items-center justify-between">
          {step === 1 && (
            <>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-400 hover:text-white hover:bg-slate-800 transition"
              >
                Cancelar
              </button>
              {importMode === 'csv' ? (
                <button
                  type="button"
                  onClick={() => handleProcessCsv()}
                  disabled={isLoading || (!file && (!useTextInput || !csvText.trim()))}
                  className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-bold transition shadow-lg shadow-indigo-600/30 flex items-center gap-2"
                >
                  {isLoading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Procesando CSV...</span>
                    </>
                  ) : (
                    <>
                      <span>Continuar al Mapeo</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleProcessPdf}
                  disabled={isLoading || !file}
                  className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-bold transition shadow-lg shadow-indigo-600/30 flex items-center gap-2"
                >
                  {isLoading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Procesando Resumen PDF...</span>
                    </>
                  ) : (
                    <>
                      <span>Procesar Resumen PDF</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              )}
            </>
          )}

          {step === 2 && (
            <>
              <button
                type="button"
                onClick={() => setStep(1)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-400 hover:text-white hover:bg-slate-800 transition flex items-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Volver a cargar archivo</span>
              </button>
              <button
                type="button"
                onClick={handleApplyMapping}
                disabled={isLoading || mapping.dateCol === -1 || (mapping.amountCol === -1 && mapping.debitCol === -1)}
                className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-bold transition shadow-lg shadow-indigo-600/30 flex items-center gap-2"
              >
                {isLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Aplicando...</span>
                  </>
                ) : (
                  <>
                    <span>Previsualizar Movimientos</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </>
          )}

          {step === 3 && (
            <>
              <button
                type="button"
                onClick={() => setStep(importMode === 'csv' ? 2 : 1)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-400 hover:text-white hover:bg-slate-800 transition flex items-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{importMode === 'csv' ? 'Ajustar Columnas' : 'Volver a subir PDF'}</span>
              </button>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-400 hover:text-white hover:bg-slate-800 transition"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleConfirmImport}
                  disabled={isLoading || selectedCount === 0}
                  className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold transition shadow-lg shadow-emerald-600/30 flex items-center gap-2"
                >
                  {isLoading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Guardando movimientos...</span>
                    </>
                  ) : (
                    <>
                      <Check className="w-4 h-4" />
                      <span>Confirmar e Importar ({selectedCount})</span>
                    </>
                  )}
                </button>
              </div>
            </>
          )}

          {step === 4 && (
            <button
              type="button"
              onClick={onClose}
              className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold transition shadow-lg shadow-indigo-600/30"
            >
              Cerrar y Ver Transacciones
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
