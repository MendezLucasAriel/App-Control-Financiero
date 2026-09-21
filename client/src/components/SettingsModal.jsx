import React, { useState, useEffect } from 'react';
import { 
  X, 
  Settings, 
  Key, 
  Download, 
  Check, 
  ExternalLink, 
  AlertCircle, 
  ShieldCheck, 
  Save 
} from 'lucide-react';
import { fetchSettings, saveSettings } from '../services/api';

export default function SettingsModal({ isOpen, onClose, onSettingsUpdated }) {
  const [apiKey, setApiKey] = useState('');
  const [hasExistingKey, setHasExistingKey] = useState(false);
  const [currencySymbol, setCurrencySymbol] = useState('$');
  const [currencyCode, setCurrencyCode] = useState('ARS');
  const [antThreshold, setAntThreshold] = useState('5000');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [successMsg, setSuccessMsg] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (isOpen) {
      setSuccessMsg(null);
      setError(null);
      loadSettings();
    }
  }, [isOpen]);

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

  const handleDownloadBackup = () => {
    window.location.href = '/api/settings/backup';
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
          <div className="pt-4 border-t border-slate-800">
            <h4 className="text-xs font-bold text-slate-300 mb-1">Copia de Seguridad</h4>
            <p className="text-[11px] text-slate-400 mb-3">
              Descarga una copia completa de tus transacciones, gastos fijos, versiones y categorías en formato JSON local.
            </p>
            <button
              type="button"
              onClick={handleDownloadBackup}
              className="w-full py-2.5 rounded-xl bg-slate-800 hover:bg-slate-750 text-slate-200 border border-slate-700 font-semibold text-xs transition flex items-center justify-center gap-2"
            >
              <Download className="w-4 h-4 text-indigo-400" />
              <span>Exportar Base de Datos (Backup JSON)</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
