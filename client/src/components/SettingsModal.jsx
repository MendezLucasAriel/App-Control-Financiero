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
import { fetchSettings, saveSettings, restoreBackup, fetchTelegramBotStatus, testTelegramBotConnection, fetchWhisperDiagnostics } from '../services/api';
import { VIEW_PROFILES, ALL_NAV_TABS } from '../utils/viewModes';

export default function SettingsModal({ isOpen, onClose, onSettingsUpdated }) {
  const [apiKey, setApiKey] = useState('');
  const [hasExistingKey, setHasExistingKey] = useState(false);
  const [currencySymbol, setCurrencySymbol] = useState('$');
  const [currencyCode, setCurrencyCode] = useState('ARS');
  const [antThreshold, setAntThreshold] = useState('5000');
  const [viewProfile, setViewProfile] = useState('pro');
  const [customTabs, setCustomTabs] = useState(() => VIEW_PROFILES.pro.tabs);
  const [, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [successMsg, setSuccessMsg] = useState(null);
  const [error, setError] = useState(null);

  // Telegram bot state
  const [telegramToken, setTelegramToken] = useState('');
  const [hasExistingTelegramToken, setHasExistingTelegramToken] = useState(false);
  const [telegramChatId, setTelegramChatId] = useState('');
  const [telegramEnabled, setTelegramEnabled] = useState(false);
  const [botStatus, setBotStatus] = useState(null);
  const [testingBot, setTestingBot] = useState(false);
  const [testBotMsg, setTestBotMsg] = useState(null);
  const [testBotErr, setTestBotErr] = useState(null);

  // Whisper / Voice notes state
  const [whisperExePath, setWhisperExePath] = useState('');
  const [whisperModelPath, setWhisperModelPath] = useState('');
  const [whisperDeviceId, setWhisperDeviceId] = useState('0');
  const [whisperBackend, setWhisperBackend] = useState('auto'); // 'auto' | 'gpu' | 'cpu'
  const [whisperThreads, setWhisperThreads] = useState('4');
  const [whisperEnabled, setWhisperEnabled] = useState(true);
  const [whisperCustomPrompt, setWhisperCustomPrompt] = useState('');
  const [whisperDiag, setWhisperDiag] = useState(null);
  const [diagnosingWhisper, setDiagnosingWhisper] = useState(false);
  const [diagMsg, setDiagMsg] = useState(null);
  const [diagErr, setDiagErr] = useState(null);

  // Restore backup state
  const fileInputRef = useRef(null);
  const [restoring, setRestoring] = useState(false);
  const [restoreMsg, setRestoreMsg] = useState(null);
  const [restoreErr, setRestoreErr] = useState(null);

  const loadSettings = async () => {
    setLoading(true);
    try {
      const [res, botRes] = await Promise.all([
        fetchSettings(),
        fetchTelegramBotStatus().catch(() => ({ success: false }))
      ]);

      if (res.success && res.data) {
        setHasExistingKey(res.data.has_gemini_api_key);
        setApiKey(res.data.gemini_api_key || '');
        setHasExistingTelegramToken(res.data.has_telegram_bot_token || false);
        setTelegramToken(res.data.telegram_bot_token || '');
        setTelegramChatId(res.data.telegram_chat_id || '');
        setTelegramEnabled(res.data.telegram_bot_enabled === '1');
        setCurrencySymbol(res.data.currency_symbol || '$');
        setCurrencyCode(res.data.currency_code || 'ARS');
        setAntThreshold(res.data.ant_expense_threshold || '5000');
        setWhisperExePath(res.data.whisper_exe_path || '');
        setWhisperModelPath(res.data.whisper_model_path || '');
        setWhisperDeviceId(res.data.whisper_device_id || '0');
        setWhisperBackend(res.data.whisper_backend || 'auto');
        setWhisperThreads(res.data.whisper_threads || '4');
        setWhisperEnabled(res.data.whisper_enabled !== undefined ? res.data.whisper_enabled === '1' : true);
        setWhisperCustomPrompt(res.data.whisper_custom_prompt || '');
        if (res.data.ui_view_profile) {
          setViewProfile(res.data.ui_view_profile);
        }
        if (res.data.ui_custom_tabs) {
          try {
            const parsed = JSON.parse(res.data.ui_custom_tabs);
            if (Array.isArray(parsed)) setCustomTabs(parsed);
          } catch {
            // ignore malformed custom tabs json
          }
        }
      }

      if (botRes?.success && botRes?.data) {
        setBotStatus(botRes.data);
      }

      fetchWhisperDiagnostics().then((dRes) => {
        if (dRes?.success) setWhisperDiag(dRes.data);
      }).catch(() => {});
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

  const handleTestBot = async () => {
    setTestingBot(true);
    setTestBotMsg(null);
    setTestBotErr(null);
    try {
      const res = await testTelegramBotConnection(telegramToken);
      if (res.success && res.data) {
        setTestBotMsg(`¡Conexión exitosa! Bot: @${res.data.username || res.data.first_name}`);
      } else {
        setTestBotErr(res.error || 'No se pudo conectar con Telegram.');
      }
    } catch (err) {
      setTestBotErr(err.message || 'Error al probar conexión.');
    } finally {
      setTestingBot(false);
    }
  };

  const handleDiagnoseWhisper = async () => {
    setDiagnosingWhisper(true);
    setDiagMsg(null);
    setDiagErr(null);
    try {
      const res = await fetchWhisperDiagnostics();
      if (res.success && res.data) {
        setWhisperDiag(res.data);
        if (res.data.canTranscribe) {
          const deviceLabel = res.data.activeMode === 'gpu' ? (res.data.selectedDeviceName || 'GPU Vulkan') : 'Modo CPU (-ng)';
          setDiagMsg(`¡Hardware listo! Transcripción activa en: ${deviceLabel}`);
        } else {
          setDiagErr('Faltan dependencias o archivos (verifique ejecutable/modelo/ffmpeg).');
        }
      } else {
        setDiagErr(res.error || 'Error al ejecutar diagnóstico de Whisper.');
      }
    } catch (err) {
      setDiagErr(err.message || 'Error de conexión con el servicio de diagnóstico.');
    } finally {
      setDiagnosingWhisper(false);
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSuccessMsg(null);

    try {
      const res = await saveSettings({
        gemini_api_key: apiKey.trim(),
        telegram_bot_token: telegramToken.trim(),
        telegram_chat_id: telegramChatId.trim(),
        telegram_bot_enabled: telegramEnabled ? '1' : '0',
        whisper_exe_path: whisperExePath.trim(),
        whisper_model_path: whisperModelPath.trim(),
        whisper_device_id: String(whisperDeviceId).trim(),
        whisper_backend: whisperBackend,
        whisper_threads: String(whisperThreads).trim(),
        whisper_enabled: whisperEnabled ? '1' : '0',
        whisper_custom_prompt: whisperCustomPrompt.trim(),
        currency_symbol: currencySymbol,
        currency_code: currencyCode,
        ant_expense_threshold: antThreshold,
        ui_view_profile: viewProfile,
        ui_custom_tabs: JSON.stringify(customTabs)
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
            {/* View Mode & Tab Customization Section */}
            <div className="p-4 rounded-xl bg-slate-800/40 border border-slate-700/60 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="text-base">🖥️</span>
                  <span className="text-xs font-bold text-white">Modo de Vista y Pestañas Visibles</span>
                </div>
                <span className="text-[10px] text-slate-400 bg-slate-800 px-2 py-0.5 rounded-full border border-slate-700">
                  Reduce sobrecarga visual
                </span>
              </div>

              <p className="text-[11px] text-slate-400 leading-relaxed">
                Elegí un perfil rápido predefinido o personalizá individualmente qué pestañas querés tener a la vista en la barra superior.
              </p>

              {/* Profiles Pills */}
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 pt-1">
                {Object.values(VIEW_PROFILES).map((prof) => (
                  <button
                    key={prof.id}
                    type="button"
                    onClick={() => {
                      setViewProfile(prof.id);
                      setCustomTabs([...prof.tabs]);
                    }}
                    className={`p-2.5 rounded-xl border text-left transition flex flex-col justify-between ${
                      viewProfile === prof.id
                        ? 'bg-indigo-600/20 border-indigo-500 text-white shadow-sm'
                        : 'bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <span className="text-xs font-bold flex items-center justify-between">
                      {prof.label}
                      {viewProfile === prof.id && <Check className="w-3.5 h-3.5 text-indigo-400" />}
                    </span>
                    <span className="text-[10px] text-slate-400 mt-1 line-clamp-2">
                      {prof.description}
                    </span>
                  </button>
                ))}

                <button
                  type="button"
                  onClick={() => setViewProfile('custom')}
                  className={`p-2.5 rounded-xl border text-left transition flex flex-col justify-between ${
                    viewProfile === 'custom'
                      ? 'bg-indigo-600/20 border-indigo-500 text-white shadow-sm'
                      : 'bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  <span className="text-xs font-bold flex items-center justify-between">
                    Personalizado
                    {viewProfile === 'custom' && <Check className="w-3.5 h-3.5 text-indigo-400" />}
                  </span>
                  <span className="text-[10px] text-slate-400 mt-1 line-clamp-2">
                    Elegí manualmente las pestañas activas.
                  </span>
                </button>
              </div>

              {/* Granular tab switches */}
              <div className="pt-2 border-t border-slate-800/80">
                <span className="block text-[11px] font-semibold text-slate-300 mb-2">
                  Pestañas visibles en la barra:
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {ALL_NAV_TABS.map((tab) => {
                    const isChecked = customTabs.includes(tab.id);
                    const isRequired = tab.required;
                    return (
                      <label
                        key={tab.id}
                        className={`flex items-center gap-2 p-2 rounded-lg text-xs font-medium border cursor-pointer transition select-none ${
                          isChecked
                            ? 'bg-slate-800/80 border-slate-700 text-slate-200'
                            : 'bg-slate-900/40 border-slate-800/60 text-slate-500 hover:text-slate-400'
                        }`}
                      >
                        <input
                          type="checkbox"
                          disabled={isRequired}
                          checked={isChecked}
                          onChange={(e) => {
                            setViewProfile('custom');
                            if (e.target.checked) {
                              setCustomTabs((prev) => [...prev, tab.id]);
                            } else {
                              setCustomTabs((prev) => prev.filter((id) => id !== tab.id));
                            }
                          }}
                          className="rounded border-slate-700 text-indigo-600 focus:ring-0 bg-slate-900"
                        />
                        <span className="truncate">{tab.label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>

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

            {/* Telegram Bot Section */}
            <div className="p-4 rounded-xl bg-slate-800/40 border border-slate-700/60 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="text-base">🤖</span>
                  <span className="text-xs font-bold text-white">Bot de Telegram para Celular</span>
                </div>
                {botStatus?.running ? (
                  <span className="inline-flex items-center gap-1 text-[11px] text-emerald-400 font-semibold bg-emerald-950/40 px-2 py-0.5 rounded-full border border-emerald-800/60">
                    <ShieldCheck className="w-3.5 h-3.5" /> Conectado {botStatus.bot_username ? `(@${botStatus.bot_username})` : ''}
                  </span>
                ) : telegramEnabled ? (
                  <span className="text-[11px] text-amber-400 font-medium">Habilitado (esperando conexión)</span>
                ) : (
                  <span className="text-[11px] text-slate-500 font-medium">Inactivo</span>
                )}
              </div>

              <p className="text-[11px] text-slate-400 leading-relaxed">
                Permite registrar gastos e ingresos al instante desde tu teléfono enviando mensajes de texto o fotos de tickets y comprobantes mediante Long Polling local.
              </p>

              {/* Link to embedded PDF guide */}
              <div className="pt-0.5 pb-0.5">
                <a
                  href="/instructivo_bot_telegram.pdf"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-indigo-600/20 hover:bg-indigo-600/30 text-indigo-300 border border-indigo-500/30 text-xs font-semibold transition"
                >
                  <span>📄 Ver instructivo paso a paso (PDF)</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <input
                  type="checkbox"
                  id="telegram_enabled"
                  checked={telegramEnabled}
                  onChange={(e) => setTelegramEnabled(e.target.checked)}
                  className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 bg-slate-900 border-slate-700 cursor-pointer"
                />
                <label htmlFor="telegram_enabled" className="text-xs font-medium text-slate-300 select-none cursor-pointer">
                  Habilitar Bot de Telegram (Long Polling local)
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Token del Bot (de @BotFather)
                  </label>
                  <input
                    type="password"
                    placeholder={hasExistingTelegramToken ? 'Dejar en blanco para mantener token' : '7123456789:AAH...'}
                    value={telegramToken}
                    onChange={(e) => setTelegramToken(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-white text-xs font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Tu Telegram Chat ID (de @userinfobot)
                  </label>
                  <input
                    type="text"
                    placeholder="Ej: 987654321"
                    value={telegramChatId}
                    onChange={(e) => setTelegramChatId(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-white text-xs font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              {/* Bot test button & feedback */}
              <div className="flex items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={handleTestBot}
                  disabled={testingBot || (!telegramToken && !hasExistingTelegramToken)}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-750 text-slate-200 border border-slate-700 text-xs font-medium transition disabled:opacity-50 flex items-center gap-1.5"
                >
                  {testingBot && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Probar Conexión con Bot</span>
                </button>
                {testBotMsg && (
                  <span className="text-[11px] text-emerald-400 flex items-center gap-1">
                    <Check className="w-3.5 h-3.5" /> {testBotMsg}
                  </span>
                )}
                {testBotErr && (
                  <span className="text-[11px] text-rose-400 flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5" /> {testBotErr}
                  </span>
                )}
              </div>
            </div>

            {/* Whisper Local Audio Transcription Section */}
            <div className="p-4 rounded-xl bg-slate-800/40 border border-slate-700/60 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="text-base">🎙️</span>
                  <span className="text-xs font-bold text-white">Notas de Voz & Whisper (GPU/CPU Local)</span>
                </div>
                {whisperDiag?.canTranscribe ? (
                  <span className="inline-flex items-center gap-1 text-[11px] text-emerald-400 font-semibold bg-emerald-950/40 px-2 py-0.5 rounded-full border border-emerald-800/60">
                    <ShieldCheck className="w-3.5 h-3.5" /> {whisperDiag.activeMode === 'gpu' ? (whisperDiag.selectedDeviceName || 'GPU Activa') : 'Modo CPU Activo'}
                  </span>
                ) : whisperEnabled ? (
                  <span className="text-[11px] text-amber-400 font-medium">Configurar paths / Diagnosticar</span>
                ) : (
                  <span className="text-[11px] text-slate-500 font-medium">Inactivo</span>
                )}
              </div>

              <p className="text-[11px] text-slate-400 leading-relaxed">
                Permite enviarle audios y notas de voz al Bot de Telegram. Transcribe en menos de 1 segundo de forma 100% local y privada usando Whisper en tu placa de video (Vulkan/AMD/NVIDIA) o por procesador (CPU).
              </p>

              <div className="flex items-center gap-2 pt-1">
                <input
                  type="checkbox"
                  id="whisper_enabled"
                  checked={whisperEnabled}
                  onChange={(e) => setWhisperEnabled(e.target.checked)}
                  className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 bg-slate-900 border-slate-700 cursor-pointer"
                />
                <label htmlFor="whisper_enabled" className="text-xs font-medium text-slate-300 select-none cursor-pointer">
                  Habilitar transcripción de notas de voz con Whisper
                </label>
              </div>

              {/* Hardware backend selector */}
              <div className="pt-1">
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Modo de Aceleración de Hardware
                </label>
                <select
                  value={whisperBackend}
                  onChange={(e) => setWhisperBackend(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-white text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
                >
                  <option value="auto">Automático (Detecta GPU Vulkan, fallback a CPU)</option>
                  <option value="gpu">Forzar GPU (Vulkan / AMD Radeon / NVIDIA / Intel)</option>
                  <option value="cpu">Forzar CPU (-ng / No utiliza tarjeta gráfica)</option>
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Ruta al ejecutable (whisper-cli.exe)
                  </label>
                  <input
                    type="text"
                    placeholder="C:\...\whisper-cli.exe"
                    value={whisperExePath}
                    onChange={(e) => setWhisperExePath(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-white text-xs font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Ruta al modelo (.bin)
                  </label>
                  <input
                    type="text"
                    placeholder="C:\...\ggml-medium.bin"
                    value={whisperModelPath}
                    onChange={(e) => setWhisperModelPath(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-white text-xs font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              {whisperBackend !== 'cpu' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                      ID Dispositivo GPU
                    </label>
                    <input
                      type="text"
                      placeholder="0"
                      value={whisperDeviceId}
                      onChange={(e) => setWhisperDeviceId(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-white text-xs font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                      Hilos CPU para fallback (-t)
                    </label>
                    <input
                      type="number"
                      min="1"
                      max="32"
                      value={whisperThreads}
                      onChange={(e) => setWhisperThreads(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-white text-xs font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </div>
              )}

              {/* Diagnose button & status feedback */}
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={handleDiagnoseWhisper}
                  disabled={diagnosingWhisper}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-750 text-slate-200 border border-slate-700 text-xs font-medium transition disabled:opacity-50 flex items-center gap-1.5"
                >
                  {diagnosingWhisper && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Diagnosticar Hardware y Detectar GPU</span>
                </button>

                {diagMsg && (
                  <span className="text-[11px] text-emerald-400 flex items-center gap-1">
                    <Check className="w-3.5 h-3.5" /> {diagMsg}
                  </span>
                )}
                {diagErr && (
                  <span className="text-[11px] text-rose-400 flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5" /> {diagErr}
                  </span>
                )}
              </div>

              {/* Whisper prompt biasing configuration */}
              <div className="pt-2 border-t border-slate-800">
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-semibold text-slate-300">
                    Prompt de Sesgo / Palabras Clave (In-Context Biasing)
                  </label>
                  <span className="text-[10px] text-slate-400">
                    Opcional (guía la fonética de marcas y cuentas)
                  </span>
                </div>
                <input
                  type="text"
                  placeholder="Por defecto: cuentas activas + categorías + YPF, GNC, Ualá, Coto, etc."
                  value={whisperCustomPrompt}
                  onChange={(e) => setWhisperCustomPrompt(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-white text-xs font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">
                  Whisper prioriza estas palabras fonéticamente para evitar confundir marcas o medios de pago (ej. <em>Ualá</em>, <em>YPF</em>, <em>GNC</em>). Si lo dejás en blanco, se genera dinámicamente según tus cuentas y categorías reales.
                </p>
                {whisperDiag?.activePrompt && !whisperCustomPrompt && (
                  <div className="mt-1.5 p-2 bg-slate-900/40 border border-slate-800 rounded-lg text-[10px] text-indigo-300/80 font-mono break-words">
                    <span className="font-semibold text-slate-400">Prompt dinámico activo: </span>
                    {whisperDiag.activePrompt}
                  </div>
                )}
              </div>

              {whisperDiag && (
                <div className="p-2.5 rounded-lg bg-slate-900/60 border border-slate-700/60 text-[11px] text-slate-300 space-y-1">
                  <div className="flex items-center justify-between">
                    <span>GPU Detectada:</span>
                    <span className="font-semibold text-indigo-300">
                      {whisperDiag.devices?.length > 0 ? whisperDiag.devices.map(d => `${d.id}: ${d.name}`).join(', ') : 'Ninguna (usará CPU)'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span>Conversor ffmpeg:</span>
                    <span className={whisperDiag.ffmpegAvailable ? 'text-emerald-400 font-semibold' : 'text-rose-400 font-semibold'}>
                      {whisperDiag.ffmpegAvailable ? 'Instalado y disponible' : 'No encontrado en PATH'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span>Modelo GGML:</span>
                    <span className={whisperDiag.modelExists ? 'text-emerald-400 font-semibold' : 'text-rose-400 font-semibold'}>
                      {whisperDiag.modelExists ? `Presente (${whisperDiag.modelSizeMb} MB)` : 'Archivo no encontrado'}
                    </span>
                  </div>
                </div>
              )}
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
