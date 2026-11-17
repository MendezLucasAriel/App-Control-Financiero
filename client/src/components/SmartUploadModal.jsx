import React, { useState, useEffect, useRef } from 'react';
import { 
  X, 
  UploadCloud, 
  Sparkles, 
  Check, 
  AlertCircle, 
  Loader2,
  Coffee,
  ExternalLink,
  Key
} from 'lucide-react';
import { uploadReceiptFile, createTransaction, saveSettings, fetchCreditCards } from '../services/api';
import { getTodayLocalDate, getCurrentLocalTime } from '../utils/format';
import AccountSelect from './accounts/AccountSelect';

export default function SmartUploadModal({ isOpen, onClose, categories, onTransactionSaved }) {
  const [file, setFile] = useState(null);
  const [imagePreview, setImagePreview] = useState(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [extractedData, setExtractedData] = useState(null);
  const [scanMeta, setScanMeta] = useState(null);
  const [needsApiKey, setNeedsApiKey] = useState(false);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [savingKey, setSavingKey] = useState(false);
  const [error, setError] = useState(null);
  const [isSaving, setIsSaving] = useState(false);
  const [dragActive, setDragActive] = useState(false);

  // Form fields for review & editing
  const [formType, setFormType] = useState('gasto');
  const [formAmount, setFormAmount] = useState('');
  const [formCurrency, setFormCurrency] = useState('ARS');
  const [formDate, setFormDate] = useState(getTodayLocalDate);
  const [formTime, setFormTime] = useState(getCurrentLocalTime);
  const [formDescription, setFormDescription] = useState('');
  const [formPaymentMethod, setFormPaymentMethod] = useState('Mercado Pago');
  const [formAccountId, setFormAccountId] = useState('');
  const [creditCards, setCreditCards] = useState([]);
  const [paymentWarning, setPaymentWarning] = useState(null);
  const [formCategoryId, setFormCategoryId] = useState('');
  const [formSubdivisionId, setFormSubdivisionId] = useState('');
  const [formIsMicroexpense, setFormIsMicroexpense] = useState(false);
  const [receiptUrl, setReceiptUrl] = useState(null);

  const fileInputRef = useRef(null);

  const populateFormFromExtracted = (extracted, savedReceiptUrl) => {
    if (!extracted) return;
    setReceiptUrl(savedReceiptUrl || null);
    setFormType(extracted.type || 'gasto');
    setFormAmount(extracted.amount ? String(extracted.amount) : '');
    setFormCurrency(extracted.currency === 'USD' ? 'USD' : 'ARS');
    setFormDate(extracted.date || getTodayLocalDate());
    setFormTime(extracted.time || getCurrentLocalTime());
    setFormDescription(extracted.description || '');
    const isPaymentIdentified = Boolean(extracted.payment_method_identified && extracted.payment_method);
    if (isPaymentIdentified) {
      setFormPaymentMethod(extracted.payment_method);
      setFormAccountId(extracted.account_id ? String(extracted.account_id) : '');
      setPaymentWarning(null);
    } else {
      setFormPaymentMethod('');
      setFormAccountId('');
      setPaymentWarning(
        extracted.raw_payment_method
          ? `No se pudo identificar una tarjeta o medio de pago registrado (el comprobante decía "${extracted.raw_payment_method}"). Seleccioná tu cuenta o tarjeta:`
          : 'No se pudo identificar la tarjeta o medio de pago del comprobante. Seleccioná tu cuenta o tarjeta:'
      );
    }
    setFormIsMicroexpense(Boolean(extracted.is_microexpense));

    // Match suggested category & subdivision with available categories
    const matchingCat = categories.find(c => 
      c.type === extracted.type && 
      (c.id === extracted.category_id || c.name.toLowerCase().includes((extracted.suggested_category || '').toLowerCase()))
    );

    if (matchingCat) {
      setFormCategoryId(String(matchingCat.id));
      const matchingSub = matchingCat.subdivisions?.find(s => 
        s.id === extracted.subdivision_id || s.name.toLowerCase().includes((extracted.suggested_subdivision || '').toLowerCase())
      );
      if (matchingSub) {
        setFormSubdivisionId(String(matchingSub.id));
      } else if (matchingCat.subdivisions?.length > 0) {
        setFormSubdivisionId(String(matchingCat.subdivisions[0].id));
      }
    } else {
      // Pick default
      const defaultCat = categories.find(c => c.type === (extracted.type || 'gasto'));
      if (defaultCat) {
        setFormCategoryId(String(defaultCat.id));
        if (defaultCat.subdivisions?.length > 0) {
          setFormSubdivisionId(String(defaultCat.subdivisions[0].id));
        }
      }
    }
  };

  const handleProcessFile = async (selectedFile) => {
    if (!selectedFile) return;
    setFile(selectedFile);
    setError(null);
    setIsAnalyzing(true);

    // Create local object URL for instant preview
    const previewUrl = URL.createObjectURL(selectedFile);
    setImagePreview(previewUrl);

    try {
      const formData = new FormData();
      formData.append('receipt', selectedFile);
      if (apiKeyInput.trim()) {
        formData.append('apiKey', apiKeyInput.trim());
      }

      const res = await uploadReceiptFile(formData);

      if (res.needsApiKey) {
        setNeedsApiKey(true);
        setIsAnalyzing(false);
        // Still fill in fallback/mock so user can edit manually
        populateFormFromExtracted(res.extracted, res.receipt_url);
        return;
      }

      if (!res.success) {
        throw new Error(res.message || res.error || 'Error al analizar el comprobante');
      }

      setExtractedData(res.extracted);
      setScanMeta({
        provider: res.provider_used || 'gemini',
        model: res.model_used || '',
        fallbackUsed: Boolean(res.fallback_used)
      });
      populateFormFromExtracted(res.extracted, res.receipt_url);
    } catch (err) {
      console.error(err);
      setError(err.message || 'Error al procesar la imagen con Gemini.');
    } finally {
      setIsAnalyzing(false);
    }
  };

  // Clipboard paste listener
  useEffect(() => {
    if (!isOpen) return;

    const handlePaste = (e) => {
      const items = e.clipboardData?.items;
      if (!items) return;

      for (let i = 0; i < items.length; i++) {
        if (items[i].type.indexOf('image') !== -1) {
          const blob = items[i].getAsFile();
          handleProcessFile(blob);
          break;
        }
      }
    };

    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
    // eslint-disable-next-line react/exhaustive-deps -- listener is registered only when the modal opens; adding the dependency would re-register it on every render
  }, [isOpen]);

  // Reset state when closing/opening
  useEffect(() => {
    if (isOpen) {
      // eslint-disable-next-line react/set-state-in-effect -- reset upload state each time the modal opens
      setFile(null);
      setImagePreview(null);
      setExtractedData(null);
      setScanMeta(null);
      setFormCurrency('ARS');
      setError(null);
      setNeedsApiKey(false);
      setIsAnalyzing(false);
      setFormDate(getTodayLocalDate());
      setFormTime(getCurrentLocalTime());
      setFormAccountId('');
      setPaymentWarning(null);
      fetchCreditCards().then((res) => {
        if (res?.success) {
          setCreditCards((res.data || []).filter((c) => c.is_active !== 0));
        }
      }).catch(() => {});
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSaveApiKey = async () => {
    if (!apiKeyInput.trim()) return;
    setSavingKey(true);
    try {
      await saveSettings({ gemini_api_key: apiKeyInput.trim() });
      setNeedsApiKey(false);
      // Re-trigger analysis if file is loaded
      if (file) {
        handleProcessFile(file);
      }
    } catch (err) {
      setError('Error al guardar la clave API: ' + err.message);
    } finally {
      setSavingKey(false);
    }
  };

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
      handleProcessFile(e.dataTransfer.files[0]);
    }
  };

  const handleSaveTransaction = async (e) => {
    e.preventDefault();
    if (!formAmount || isNaN(formAmount) || Number(formAmount) <= 0) {
      setError('Por favor ingresa un monto válido.');
      return;
    }
    if (!formPaymentMethod || !formPaymentMethod.trim()) {
      setError('No se identificó el medio de pago. Seleccioná una cuenta o tarjeta antes de guardar.');
      return;
    }

    setIsSaving(true);
    setError(null);

    try {
      const res = await createTransaction({
        type: formType,
        amount: Number(formAmount),
        currency: formCurrency,
        date: formDate,
        time: formTime,
        category_id: formCategoryId ? Number(formCategoryId) : null,
        subdivision_id: formSubdivisionId ? Number(formSubdivisionId) : null,
        description: formDescription || 'Movimiento registrado por comprobante',
        payment_method: formPaymentMethod,
        account_id: formAccountId ? Number(formAccountId) : undefined,
        is_microexpense: formIsMicroexpense,
        receipt_url: receiptUrl,
        extracted_data_json: extractedData
      });

      if (!res.success) {
        throw new Error(res.message || 'Error al guardar la transacción');
      }

      onTransactionSaved(res.data);
      onClose();
    } catch (err) {
      setError(err.message || 'Error al guardar');
    } finally {
      setIsSaving(false);
    }
  };

  const currentCategory = categories.find(c => String(c.id) === String(formCategoryId));
  const availableSubdivisions = currentCategory?.subdivisions || [];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-sm overflow-y-auto">
      <div className="relative w-full max-w-4xl bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Modal Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800 bg-slate-900/60">
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-xl bg-gradient-to-tr from-purple-600 to-indigo-600 text-white shadow-md shadow-indigo-500/20">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-white tracking-tight">
                Carga Inteligente con IA
              </h2>
              <p className="text-xs text-slate-400">
                Sube una captura de Mercado Pago, Ualá, banco o factura. La IA (Gemini o LM Studio) extraerá los datos automáticamente.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 overflow-y-auto space-y-6 flex-1">
          {/* API Key Banner if needed */}
          {needsApiKey && (
            <div className="p-4 rounded-xl bg-purple-950/40 border border-purple-800/60 text-sm text-purple-200">
              <div className="flex items-start gap-3">
                <Key className="w-5 h-5 text-purple-400 shrink-0 mt-0.5" />
                <div className="space-y-2 flex-1">
                  <p className="font-semibold text-white">
                    Activa la extracción automática con Gemini AI
                  </p>
                  <p className="text-xs text-slate-300">
                    Para que la IA lea automáticamente el monto, fecha y concepto de tu captura, ingresa tu clave gratuita de Google Gemini.
                    Puedes obtenerla gratis en menos de 1 minuto en{' '}
                    <a
                      href="https://aistudio.google.com/app/apikey"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-purple-300 underline font-medium hover:text-white inline-flex items-center gap-1"
                    >
                      Google AI Studio <ExternalLink className="w-3 h-3" />
                    </a>.
                  </p>
                  <div className="flex gap-2 pt-1">
                    <input
                      type="password"
                      placeholder="Pega tu GEMINI_API_KEY aquí (AIzaSy...)"
                      value={apiKeyInput}
                      onChange={(e) => setApiKeyInput(e.target.value)}
                      className="flex-1 px-3 py-1.5 rounded-lg bg-slate-900 border border-purple-500/40 text-xs text-white placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-purple-400"
                    />
                    <button
                      type="button"
                      onClick={handleSaveApiKey}
                      disabled={savingKey || !apiKeyInput.trim()}
                      className="px-4 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white text-xs font-semibold transition"
                    >
                      {savingKey ? 'Guardando...' : 'Guardar y Escanear'}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-xl bg-red-950/40 border border-red-800 text-xs text-red-200 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-red-400" />
              <span>{error}</span>
            </div>
          )}

          {/* Upload Drop Zone if no image yet */}
          {!imagePreview ? (
            <div
              onDragEnter={handleDrag}
              onDragLeave={handleDrag}
              onDragOver={handleDrag}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              className={`border-2 border-dashed rounded-2xl p-8 sm:p-12 text-center cursor-pointer transition flex flex-col items-center justify-center gap-3 ${
                dragActive 
                  ? 'border-indigo-400 bg-indigo-500/10 scale-[0.99]' 
                  : 'border-slate-700 hover:border-indigo-500/60 hover:bg-slate-800/40 bg-slate-800/20'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*,application/pdf"
                className="hidden"
                onChange={(e) => e.target.files && handleProcessFile(e.target.files[0])}
              />
              <div className="w-16 h-16 rounded-2xl bg-indigo-600/20 text-indigo-400 flex items-center justify-center border border-indigo-500/30">
                <UploadCloud className="w-8 h-8" />
              </div>
              <div>
                <p className="text-sm font-semibold text-white">
                  Arrastra tu comprobante aquí o haz clic para seleccionar
                </p>
                <p className="text-xs text-slate-400 mt-1">
                  También puedes presionar <kbd className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-slate-300 font-mono text-[11px]">Ctrl + V</kbd> para pegar directamente desde el portapapeles
                </p>
              </div>
              <div className="flex items-center gap-2 text-[11px] text-slate-500">
                <span>Mercado Pago</span> • <span>Ualá</span> • <span>Bancos</span> • <span>Facturas AFIP</span>
              </div>
            </div>
          ) : (
            /* Split Review Section */
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Left Column: Image Preview */}
              <div className="lg:col-span-5 flex flex-col gap-3">
                <div className="relative rounded-xl border border-slate-800 bg-slate-950 p-2 overflow-hidden flex items-center justify-center min-h-[260px] max-h-[400px]">
                  <img
                    src={imagePreview}
                    alt="Comprobante"
                    className="max-h-[380px] w-auto object-contain rounded-lg shadow-md"
                  />
                  {isAnalyzing && (
                    <div className="absolute inset-0 bg-slate-950/80 backdrop-blur-sm flex flex-col items-center justify-center text-center p-4">
                      <Loader2 className="w-8 h-8 text-indigo-400 animate-spin mb-2" />
                      <p className="text-sm font-semibold text-white">Analizando comprobante con IA...</p>
                      <p className="text-xs text-slate-400">Detectando monto, fecha, comercio y categoría</p>
                    </div>
                  )}
                </div>

                <div className="flex justify-between items-center text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setImagePreview(null);
                      setFile(null);
                      setExtractedData(null);
                      setScanMeta(null);
                    }}
                    className="text-slate-400 hover:text-red-400 transition"
                  >
                    Cambiar imagen
                  </button>
                  {extractedData && (
                    <span className="inline-flex items-center gap-1.5 text-emerald-400 font-medium">
                      <Check className="w-3.5 h-3.5" />
                      <span>
                        {scanMeta?.provider === 'lmstudio' ? 'LM Studio' : 'Gemini'}
                        {scanMeta?.model ? ` · ${scanMeta.model}` : ''}
                        {scanMeta?.fallbackUsed ? ' (Respaldo)' : ''}
                      </span>
                    </span>
                  )}
                </div>
              </div>

              {/* Right Column: Extracted & Editable Fields */}
              <div className="lg:col-span-7">
                <form onSubmit={handleSaveTransaction} className="space-y-4">
                  {/* Tipo (Gasto vs Ingreso) */}
                  <div className="grid grid-cols-2 gap-2 p-1 bg-slate-800/80 rounded-xl border border-slate-700/60">
                    <button
                      type="button"
                      onClick={() => setFormType('gasto')}
                      className={`py-2 text-xs font-bold rounded-lg transition ${
                        formType === 'gasto'
                          ? 'bg-red-500/20 text-red-300 border border-red-500/40 shadow-sm'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      Gasto / Pago
                    </button>
                    <button
                      type="button"
                      onClick={() => setFormType('ingreso')}
                      className={`py-2 text-xs font-bold rounded-lg transition ${
                        formType === 'ingreso'
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 shadow-sm'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      Ingreso / Cobro
                    </button>
                  </div>

                  {/* Monto & Moneda & Medio de Pago */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1">
                        Monto *
                      </label>
                      <div className="flex gap-2">
                        <div className="relative flex-1">
                          <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-slate-400 text-sm font-bold">
                            {formCurrency === 'USD' ? 'US$' : '$'}
                          </span>
                          <input
                            type="number"
                            step="0.01"
                            required
                            value={formAmount}
                            onChange={(e) => setFormAmount(e.target.value)}
                            placeholder="0.00"
                            className="w-full pl-10 pr-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white font-bold text-base focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          />
                        </div>
                        <select
                          value={formCurrency}
                          onChange={(e) => setFormCurrency(e.target.value)}
                          className="px-2.5 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white text-xs font-bold focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        >
                          <option value="ARS">ARS</option>
                          <option value="USD">USD</option>
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1">
                        Medio / Billetera *
                      </label>
                      <input
                        type="text"
                        required
                        value={formPaymentMethod}
                        onChange={(e) => {
                          setFormPaymentMethod(e.target.value);
                          if (e.target.value.trim()) setPaymentWarning(null);
                        }}
                        placeholder="Seleccioná cuenta o tarjeta..."
                        className={`w-full px-3 py-2 bg-slate-800 border rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 ${
                          paymentWarning ? 'border-amber-500/60' : 'border-slate-700'
                        }`}
                      />
                    </div>
                    <AccountSelect
                      value={formAccountId}
                      onChange={(id, acc) => {
                        setFormAccountId(id);
                        if (acc) {
                          setFormPaymentMethod(acc.name);
                          setPaymentWarning(null);
                        }
                      }}
                      className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                    {creditCards.length > 0 && (
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-semibold text-slate-300 mb-1">
                          Tarjeta de Crédito registrada (opcional)
                        </label>
                        <select
                          value={creditCards.some((c) => c.name === formPaymentMethod) ? formPaymentMethod : ''}
                          onChange={(e) => {
                            const selectedName = e.target.value;
                            if (selectedName) {
                              setFormAccountId('');
                              setFormPaymentMethod(selectedName);
                              setPaymentWarning(null);
                            }
                          }}
                          className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        >
                          <option value="">— Elegir tarjeta de crédito —</option>
                          {creditCards.map((c) => (
                            <option key={c.id} value={c.name}>{c.name}</option>
                          ))}
                        </select>
                      </div>
                    )}
                    {paymentWarning && (
                      <div className="sm:col-span-2 flex items-start gap-2 text-xs text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-xl p-2.5">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
                        <span>{paymentWarning}</span>
                      </div>
                    )}
                  </div>

                  {/* Fecha & Hora */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1">
                        Fecha *
                      </label>
                      <input
                        type="date"
                        required
                        value={formDate}
                        onChange={(e) => setFormDate(e.target.value)}
                        className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1">
                        Hora
                      </label>
                      <input
                        type="time"
                        value={formTime}
                        onChange={(e) => setFormTime(e.target.value)}
                        className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                  </div>

                  {/* Descripción / Concepto */}
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                      Descripción / Comercio / Destinatario
                    </label>
                    <input
                      type="text"
                      value={formDescription}
                      onChange={(e) => setFormDescription(e.target.value)}
                      placeholder="Ej: Farmacity, Transferencia a Juan, Supermercado Día"
                      className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  {/* Categoría & Subdivisión */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1">
                        Categoría
                      </label>
                      <select
                        value={formCategoryId}
                        onChange={(e) => {
                          setFormCategoryId(e.target.value);
                          const cat = categories.find(c => String(c.id) === e.target.value);
                          if (cat?.subdivisions?.length > 0) {
                            setFormSubdivisionId(String(cat.subdivisions[0].id));
                          } else {
                            setFormSubdivisionId('');
                          }
                        }}
                        className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      >
                        <option value="">Seleccionar categoría</option>
                        {categories
                          .filter(c => c.type === formType)
                          .map(c => (
                            <option key={c.id} value={c.id}>{c.name}</option>
                          ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1">
                        Subdivisión
                      </label>
                      <select
                        value={formSubdivisionId}
                        onChange={(e) => setFormSubdivisionId(e.target.value)}
                        className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      >
                        <option value="">Sin subdivisión</option>
                        {availableSubdivisions.map(sub => (
                          <option key={sub.id} value={sub.id}>{sub.name}</option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Toggle Gasto Hormiga */}
                  {formType === 'gasto' && (
                    <div className="flex items-center justify-between p-3 rounded-xl bg-amber-500/10 border border-amber-500/20">
                      <div className="flex items-center gap-2">
                        <Coffee className="w-4 h-4 text-amber-400" />
                        <div>
                          <p className="text-xs font-semibold text-amber-200">¿Es un Gasto Hormiga?</p>
                          <p className="text-[11px] text-slate-400">Micro-gasto del día a día (café, golosina, kiosco, propina)</p>
                        </div>
                      </div>
                      <label className="relative inline-flex items-center cursor-pointer">
                        <input
                          type="checkbox"
                          checked={formIsMicroexpense}
                          onChange={(e) => setFormIsMicroexpense(e.target.checked)}
                          className="sr-only peer"
                        />
                        <div className="w-11 h-6 bg-slate-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-amber-500"></div>
                      </label>
                    </div>
                  )}

                  {/* Submit Button */}
                  <div className="pt-2">
                    <button
                      type="submit"
                      disabled={isSaving || isAnalyzing}
                      className="w-full py-3 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-bold text-sm shadow-lg shadow-emerald-600/25 transition active:scale-[0.99] flex items-center justify-center gap-2 disabled:opacity-50"
                    >
                      {isSaving ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Guardando Transacción...</span>
                        </>
                      ) : (
                        <>
                          <Check className="w-4 h-4" />
                          <span>Guardar Transacción</span>
                        </>
                      )}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
