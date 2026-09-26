import React, { useState, useEffect, useRef } from 'react';
import { 
  X, 
  Settings, 
  Key, 
  Download, 
  Upload,
  Check, 
  ExternalLink, 
  AlertCircle,
  ShieldCheck,
  Save,
  Loader2
} from 'lucide-react';
import { fetchSettings, saveSettings, restoreBackup } from '../services/api';

export default function SettingsModal({ isOpen, onClose, onSettingsUpdated }) {
  const [apiKey, setApiKey] = useState('');
  const [hasExistingKey, setHasExistingKey] = useState(false);
  const [currencySymbol, setCurrencySymbol] = useState('$');
  const [currencyCode, setCurrencyCode] = useState('ARS');
  const [antThreshold, setAntThreshold] = useState('5000');
  const [, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [successMsg, setSuccessMsg] = useState(null);
  const [error, setError] = useState(null);

  // Restore backup state
  const fileInputRef = useRef(null);
  const [restoring, setRestoring] = useState(false);
  const [restoreMsg, setRestoreMsg] = useState(null);
  const [restoreErr, setRestoreErr] = useState(null);

  const loadSettings = async () => {
    setLoading(true);
    try {
      const res = await fetchSettings();
      if (res.success && res.data) {
        setHasExistingKey(res.data.has_gemini_api_key);
        setApiKey(res.data.gemini_api_key || '');
        setCurrencySymbol(res.data.currency_symbol || '$');
        setCurrencyCode(res.data.currency_code || 'ARS');
        setAntThreshold(res.data.ant_expense_threshold || '5000');
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      // eslint-disable-next-line react/set-state-in-effect -- reset form messages each time the modal opens
      setSuccessMsg(null);
      setError(null);
      loadSettings();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSuccessMsg(null);

    try {
      const res = await saveSettings({
        gemini_api_key: apiKey.trim(),
        currency_symbol: currencySymbol,
        currency_code: currencyCode,
        ant_expense_threshold: antThreshold
      });

      if (!res.success) throw new Error(res.message);

      setSuccessMsg('Configuración guardada exitosamente.');
      await loadSettings();
      if (onSettingsUpdated) onSettingsUpdated();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadBackup = async () => {
    try {
      const res = await fetch('/api/settings/backup');
      if (!res.ok) throw new Error('Error al generar la copia de seguridad');
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `finanzas_backup_${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      console.error('Error al descargar backup:', err);
      window.location.href = '/api/settings/backup';
    }
  };

  const handleFileRestore = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Reset input so user can reselect the same file if needed
    e.target.value = '';

    if (!file.name.endsWith('.json')) {
      setRestoreErr('Por favor selecciona un archivo de copia de seguridad con formato .json');
      return;
    }

    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const text = event.target?.result;
        if (!text) throw new Error('El archivo seleccionado está vacío.');

        let jsonData;
        try {
          jsonData = JSON.parse(text);
        } catch {
          throw new Error('El archivo no contiene un formato JSON válido.');
        }

        if (!jsonData || !Array.isArray(jsonData.categories) || !Array.isArray(jsonData.transactions)) {
          throw new Error('El archivo JSON no corresponde a un backup válido del sistema (faltan tablas requeridas).');
        }

        const confirmMsg = `⚠️ ATENCIÓN: Esta acción reemplazará la totalidad de tus categorías, gastos fijos, cuotas y transacciones actuales con las del archivo "${file.name}".\n\n¿Estás seguro de que deseas continuar?`;
        if (!window.confirm(confirmMsg)) {
          return;
        }

        setRestoring(true);
        setRestoreErr(null);
        setRestoreMsg(null);

        const res = await restoreBackup(jsonData);
        if (!res.success) {
          throw new Error(res.error || 'Error al restaurar la copia de seguridad.');
        }

        const instCount = res.stats?.installments;
        const instText = res.stats?.installments_preserved 
          ? '(planes de cuotas actuales preservados)'
          : `${instCount ?? 0} planes de cuotas`;

        setRestoreMsg(
          `¡Copia de seguridad restaurada exitosamente! Se importaron ${res.stats?.transactions ?? 0} transacciones, ${res.stats?.categories ?? 0} categorías y ${instText}.`
        );

        if (onSettingsUpdated) {
          onSettingsUpdated();
        }
        await loadSettings();
      } catch (err) {
        console.error('Error restaurando backup:', err);
        setRestoreErr(err.message || 'Ocurrió un error inesperado al restaurar.');
      } finally {
        setRestoring(false);
      }
    };

    reader.onerror = () => {
      setRestoreErr('No se pudo leer el archivo seleccionado.');
    };

    reader.readAsText(file);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
      <div className="relative w-full max-w-lg bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800 bg-slate-900/60">
          <div className="flex items-center gap-2">
            <Settings className="w-5 h-5 text-indigo-400" />
            <h2 className="text-base font-bold text-white tracking-tight">
              Configuración de la Aplicación
            </h2>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-6 max-h-[80vh]">
          {successMsg && (
            <div className="p-3 rounded-xl bg-emerald-950/40 border border-emerald-800 text-xs text-emerald-200 flex items-center gap-2">
              <Check className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-xl bg-red-950/40 border border-red-800 text-xs text-red-200 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSave} className="space-y-5">
            {/* Gemini API Key Section */}
            <div className="p-4 rounded-xl bg-slate-800/40 border border-slate-700/60 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Key className="w-4 h-4 text-purple-400" />
                  <span className="text-xs font-bold text-white">Google Gemini API Key</span>
                </div>
                {hasExistingKey && (
                  <span className="inline-flex items-center gap-1 text-[11px] text-emerald-400 font-semibold">
                    <ShieldCheck className="w-3.5 h-3.5" /> Clave configurada
                  </span>
                )}
              </div>

              <p className="text-[11px] text-slate-400">
                Necesaria para la extracción automática de comprobantes de billeteras y facturas. Puedes crear una clave gratis en:{' '}
                <a
                  href="https://aistudio.google.com/app/apikey"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-purple-300 underline inline-flex items-center gap-0.5 hover:text-white"
                >
                  Google AI Studio <ExternalLink className="w-2.5 h-2.5" />
                </a>.
              </p>

              <input
                type="password"
                placeholder={hasExistingKey ? 'Dejar en blanco para mantener la clave actual' : 'AIzaSy...'}
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-white text-xs font-mono focus:outline-none focus:ring-2 focus:ring-purple-500"
              />
            </div>

            {/* Currency settings */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Símbolo de Moneda
                </label>
                <input
                  type="text"
                  value={currencySymbol}
                  onChange={(e) => setCurrencySymbol(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Código de Moneda
                </label>
                <input
                  type="text"
                  value={currencyCode}
                  onChange={(e) => setCurrencyCode(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>

            {/* Ant expense threshold */}
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                Umbral sugerido de Gasto Hormiga ($)
              </label>
              <input
                type="number"
                value={antThreshold}
                onChange={(e) => setAntThreshold(e.target.value)}
                className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              <p className="text-[11px] text-slate-500 mt-1">
                Compras por debajo de este importe se considerarán automáticamente candidatas a gasto hormiga al escanear comprobantes.
              </p>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs shadow-md shadow-indigo-600/25 transition flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              <span>{saving ? 'Guardando...' : 'Guardar Cambios'}</span>
            </button>
          </form>

          {/* Backup Database Section */}
          <div className="pt-4 border-t border-slate-800 space-y-3">
            <div>
              <h4 className="text-xs font-bold text-slate-300 mb-1">Copia de Seguridad y Restauración</h4>
              <p className="text-[11px] text-slate-400">
                Descarga una copia completa de tus transacciones, gastos fijos, cuotas y categorías en formato JSON, o restaura un backup descargado previamente.
              </p>
            </div>

            {restoreMsg && (
              <div className="p-3 rounded-xl bg-emerald-950/40 border border-emerald-800 text-xs text-emerald-200 flex items-start gap-2">
                <Check className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <span>{restoreMsg}</span>
              </div>
            )}

            {restoreErr && (
              <div className="p-3 rounded-xl bg-red-950/40 border border-red-800 text-xs text-red-200 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                <span>{restoreErr}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={handleDownloadBackup}
                className="w-full py-2.5 px-3 rounded-xl bg-slate-800 hover:bg-slate-750 text-slate-200 border border-slate-700 font-semibold text-xs transition flex items-center justify-center gap-2"
              >
                <Download className="w-4 h-4 text-indigo-400" />
                <span>Exportar Backup (JSON)</span>
              </button>

              <button
                type="button"
                disabled={restoring}
                onClick={() => fileInputRef.current?.click()}
                className="w-full py-2.5 px-3 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border border-amber-500/30 font-semibold text-xs transition flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {restoring ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
                    <span>Restaurando...</span>
                  </>
                ) : (
                  <>
                    <Upload className="w-4 h-4 text-amber-400" />
                    <span>Restaurar Copia (Subir JSON)</span>
                  </>
                )}
              </button>
            </div>

            {/* Hidden file input */}
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleFileRestore}
              className="hidden"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
