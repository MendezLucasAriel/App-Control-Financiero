import React, { useState, useEffect, useRef } from 'react';
import { 
  Settings, 
  Key, 
  Download, 
  Upload, 
  Check, 
  ExternalLink, 
  AlertCircle, 
  ShieldCheck, 
  Save, 
  Loader2,
  Sliders,
  Send,
  Mic,
  Database,
  LayoutDashboard,
  Receipt,
  Landmark,
  PieChart,
  Pin,
  CreditCard,
  Tags,
  Eye
} from 'lucide-react';
import { 
  fetchSettings, 
  saveSettings, 
  restoreBackup, 
  fetchTelegramBotStatus, 
  testTelegramBotConnection, 
  fetchWhisperDiagnostics,
  fetchLmStudioDiagnostics
} from '../services/api';
import { VIEW_PROFILES, ALL_NAV_TABS } from '../utils/viewModes';

const SETTINGS_SECTIONS = [
  { id: 'interface', label: 'Interfaz y Vista', icon: Sliders, desc: 'Modos de pantalla, pestañas y moneda' },
  { id: 'telegram', label: 'Bot de Telegram', icon: Send, desc: 'Carga rápida por chat de Telegram' },
  { id: 'ai-whisper', label: 'IA y Notas de Voz', icon: Mic, desc: 'Gemini Vision y Whisper local' },
  { id: 'backup', label: 'Copia de Seguridad', icon: Database, desc: 'Exportación y restauración JSON' }
];

export default function SettingsView({ onSettingsUpdated }) {
  const [activeSection, setActiveSection] = useState('interface');

  // Form states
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
  const [whisperBackend, setWhisperBackend] = useState('auto');
  const [whisperThreads, setWhisperThreads] = useState('4');
  const [whisperEnabled, setWhisperEnabled] = useState(true);
  const [whisperCustomPrompt, setWhisperCustomPrompt] = useState('');
  const [whisperDiag, setWhisperDiag] = useState(null);
  const [diagnosingWhisper, setDiagnosingWhisper] = useState(false);
  const [diagMsg, setDiagMsg] = useState(null);
  const [diagErr, setDiagErr] = useState(null);

  // Vision OCR (Gemini & LM Studio) state
  const [visionProvider, setVisionProvider] = useState('gemini');
  const [lmStudioUrl, setLmStudioUrl] = useState('http://127.0.0.1:1234/v1');
  const [lmStudioModel, setLmStudioModel] = useState('');
  const [visionFallbackEnabled, setVisionFallbackEnabled] = useState(true);
  const [lmStudioAutoLoad, setLmStudioAutoLoad] = useState(true);
  const [lmStudioTtlSeconds, setLmStudioTtlSeconds] = useState('300');
  const [geminiModel, setGeminiModel] = useState('gemini-3.8-flash');
  const [lmDiag, setLmDiag] = useState(null);
  const [diagnosingLm, setDiagnosingLm] = useState(false);
  const [lmDiagErr, setLmDiagErr] = useState(null);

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
        setVisionProvider(res.data.vision_provider || 'gemini');
        setLmStudioUrl(res.data.lmstudio_url || 'http://127.0.0.1:1234/v1');
        setLmStudioModel(res.data.lmstudio_model || '');
        setVisionFallbackEnabled(res.data.vision_fallback_enabled !== undefined ? res.data.vision_fallback_enabled !== '0' : true);
        setLmStudioAutoLoad(res.data.lmstudio_auto_load !== undefined ? res.data.lmstudio_auto_load !== '0' : true);
        setLmStudioTtlSeconds(res.data.lmstudio_ttl_seconds || '300');
        setGeminiModel(res.data.gemini_model || 'gemini-3.8-flash');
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

      fetchLmStudioDiagnostics().then((lRes) => {
        if (lRes?.success) setLmDiag(lRes.data);
      }).catch(() => {});
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    // eslint-disable-next-line react/set-state-in-effect
    loadSettings();
  }, []);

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

  const handleDiagnoseLmStudio = async () => {
    setDiagnosingLm(true);
    setLmDiagErr(null);
    try {
      const res = await fetchLmStudioDiagnostics(lmStudioUrl.trim());
      if (res.success && res.data) {
        setLmDiag(res.data);
        if (!res.data.online && res.data.error) {
          setLmDiagErr(res.data.error);
        }
      } else {
        setLmDiagErr(res.error || 'No se pudo consultar LM Studio.');
      }
    } catch (err) {
      setLmDiagErr(err.message || 'Error al consultar LM Studio.');
    } finally {
      setDiagnosingLm(false);
    }
  };

  const handleSave = async (e) => {
    if (e) e.preventDefault();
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
        vision_provider: visionProvider,
        lmstudio_url: lmStudioUrl.trim() || 'http://127.0.0.1:1234/v1',
        lmstudio_model: lmStudioModel.trim(),
        vision_fallback_enabled: visionFallbackEnabled ? '1' : '0',
        lmstudio_auto_load: lmStudioAutoLoad ? '1' : '0',
        lmstudio_ttl_seconds: String(Math.max(60, Number(lmStudioTtlSeconds) || 300)),
        gemini_model: geminiModel.trim() || 'gemini-3.8-flash',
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

    e.target.value = '';

    if (!file.name.endsWith('.json')) {
      setRestoreErr('Por favor seleccioná un archivo de copia de seguridad con formato .json');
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
    <div className="space-y-6">
      {/* Header General de la Página */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-2 border-b border-slate-800">
        <div>
          <div className="flex items-center gap-2">
            <Settings className="w-6 h-6 text-indigo-400" />
            <h1 className="text-2xl font-bold text-white">Configuración del Sistema</h1>
          </div>
          <p className="text-sm text-slate-400">
            Personalizá la vista de la aplicación, integraciones, servicios de IA y copias de seguridad.
          </p>
        </div>

        {/* Botón de Guardado Global Fijo en la cabecera */}
        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs shadow-md shadow-indigo-600/25 transition disabled:opacity-50 active:scale-95 shrink-0"
        >
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          <span>{saving ? 'Guardando Cambios...' : 'Guardar Todo'}</span>
        </button>
      </div>

      {/* Alertas globales de feedback */}
      {successMsg && (
        <div className="p-3.5 rounded-xl bg-emerald-950/40 border border-emerald-800 text-xs text-emerald-200 flex items-center gap-2 animate-in fade-in">
          <Check className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {error && (
        <div className="p-3.5 rounded-xl bg-red-950/40 border border-red-800 text-xs text-red-200 flex items-center gap-2 animate-in fade-in">
          <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Contenedor Principal con Menú Lateral (Opción A) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Sidebar de Navegación por Grupos */}
        <aside className="lg:col-span-4 xl:col-span-3 space-y-1 bg-slate-900/60 p-2 rounded-2xl border border-slate-800/80">
          <div className="px-3 py-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Grupos de Ajustes
          </div>

          {SETTINGS_SECTIONS.map((sec) => {
            const Icon = sec.icon;
            const isActive = activeSection === sec.id;
            return (
              <button
                key={sec.id}
                type="button"
                onClick={() => setActiveSection(sec.id)}
                className={`w-full flex items-start gap-3 p-3 rounded-xl text-left transition ${
                  isActive
                    ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/20'
                    : 'text-slate-300 hover:bg-slate-800/60 hover:text-white'
                }`}
              >
                <Icon className={`w-5 h-5 shrink-0 mt-0.5 ${isActive ? 'text-white' : 'text-slate-400'}`} />
                <div className="min-w-0">
                  <div className="text-xs font-bold leading-snug">{sec.label}</div>
                  <div className={`text-[11px] leading-tight mt-0.5 truncate ${isActive ? 'text-indigo-100' : 'text-slate-400'}`}>
                    {sec.desc}
                  </div>
                </div>
              </button>
            );
          })}
        </aside>

        {/* Panel de Contenido del Grupo Seleccionado */}
        <div className="lg:col-span-8 xl:col-span-9 bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl space-y-6">
          {/* ==================== GRUPO 1: INTERFAZ Y VISTAS ==================== */}
          {activeSection === 'interface' && (
            <div className="space-y-6">
              <div>
                <h3 className="text-base font-bold text-white flex items-center gap-2">
                  <Sliders className="w-5 h-5 text-indigo-400" />
                  Modo de Vista y Pestañas Visibles
                </h3>
                <p className="text-xs text-slate-400 mt-1">
                  Elegí un perfil rápido para despejar la barra de navegación o seleccioná individualmente las pestañas que usás a diario.
                </p>
              </div>

              {/* Vista Previa en Vivo de la Barra de Navegación */}
              <div className="p-4 rounded-xl bg-slate-950/80 border border-indigo-500/30 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-indigo-300 flex items-center gap-1.5">
                    <Eye className="w-4 h-4 text-indigo-400" />
                    Vista Previa en Vivo (Barra Superior)
                  </span>
                  <span className="text-[10px] text-slate-400 bg-slate-900 px-2 py-0.5 rounded-full border border-slate-800">
                    {customTabs.length} pestañas activas
                  </span>
                </div>

                <div className="p-3.5 bg-slate-900/90 rounded-xl border border-slate-800/80 shadow-inner">
                  <div className="flex flex-wrap items-center justify-center gap-2 max-w-5xl mx-auto">
                    {ALL_NAV_TABS.map((t) => {
                      const isVisible = customTabs.includes(t.id);
                      if (!isVisible) return null;

                      let TabIcon = LayoutDashboard;
                      let iconColor = 'text-slate-300';
                      if (t.id === 'transactions') { TabIcon = Receipt; }
                      else if (t.id === 'accounts') { TabIcon = Landmark; iconColor = 'text-indigo-300'; }
                      else if (t.id === 'distribution') { TabIcon = PieChart; iconColor = 'text-indigo-300'; }
                      else if (t.id === 'fixed-expenses') { TabIcon = Pin; }
                      else if (t.id === 'installments') { TabIcon = CreditCard; iconColor = 'text-purple-300'; }
                      else if (t.id === 'credit-cards') { TabIcon = CreditCard; iconColor = 'text-indigo-300'; }
                      else if (t.id === 'investments') { TabIcon = Landmark; iconColor = 'text-emerald-300'; }
                      else if (t.id === 'categories') { TabIcon = Tags; }

                      return (
                        <div
                          key={t.id}
                          className="flex items-center justify-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800 text-slate-200 border border-slate-700/60 shadow-sm whitespace-nowrap"
                        >
                          <TabIcon className={`w-3.5 h-3.5 ${iconColor}`} />
                          <span>{t.label}</span>
                        </div>
                      );
                    })}

                    <div className="flex items-center justify-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium bg-indigo-600/30 text-indigo-200 border border-indigo-500/40 whitespace-nowrap">
                      <Settings className="w-3.5 h-3.5 text-indigo-300" />
                      <span>Configuración</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Perfiles Rápidos */}
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-2">
                  Perfiles Predefinidos
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {Object.values(VIEW_PROFILES).map((prof) => (
                    <button
                      key={prof.id}
                      type="button"
                      onClick={() => {
                        setViewProfile(prof.id);
                        setCustomTabs([...prof.tabs]);
                      }}
                      className={`p-3.5 rounded-xl border text-left transition flex flex-col justify-between ${
                        viewProfile === prof.id
                          ? 'bg-indigo-600/20 border-indigo-500 text-white shadow-sm ring-1 ring-indigo-500/50'
                          : 'bg-slate-950/60 border-slate-800 text-slate-300 hover:border-slate-700'
                      }`}
                    >
                      <span className="text-xs font-bold flex items-center justify-between">
                        {prof.label}
                        {viewProfile === prof.id && <Check className="w-4 h-4 text-indigo-400" />}
                      </span>
                      <span className="text-[11px] text-slate-400 mt-1.5 leading-relaxed">
                        {prof.description}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Selector Granular */}
              <div className="pt-4 border-t border-slate-800">
                <div className="flex items-center justify-between mb-2">
                  <label className="block text-xs font-semibold text-slate-300">
                    Pestañas Visibles en la Barra Superior
                  </label>
                  {viewProfile === 'custom' && (
                    <span className="text-[10px] text-indigo-300 bg-indigo-950/60 px-2 py-0.5 rounded-full border border-indigo-800">
                      Modo Personalizado Activo
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {ALL_NAV_TABS.map((tab) => {
                    const isChecked = customTabs.includes(tab.id);
                    const isRequired = tab.required;
                    return (
                      <label
                        key={tab.id}
                        className={`flex items-center gap-2.5 p-2.5 rounded-xl text-xs font-medium border cursor-pointer transition select-none ${
                          isChecked
                            ? 'bg-slate-800/90 border-slate-700 text-white'
                            : 'bg-slate-950/40 border-slate-800/80 text-slate-500 hover:text-slate-400'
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
                          className="w-4 h-4 rounded border-slate-700 text-indigo-600 focus:ring-0 bg-slate-900 cursor-pointer"
                        />
                        <span className="truncate">{tab.label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Moneda y Umbrales */}
              <div className="pt-4 border-t border-slate-800 space-y-4">
                <h4 className="text-xs font-bold text-slate-300">Moneda Base y Parámetros</h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                      Símbolo de Moneda
                    </label>
                    <input
                      type="text"
                      value={currencySymbol}
                      onChange={(e) => setCurrencySymbol(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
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
                      className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Umbral sugerido de Gasto Hormiga ($)
                  </label>
                  <input
                    type="number"
                    value={antThreshold}
                    onChange={(e) => setAntThreshold(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  <p className="text-[11px] text-slate-400 mt-1">
                    Compras por debajo de este importe se clasificarán automáticamente como candidatas a gasto hormiga al escanear comprobantes.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* ==================== GRUPO 2: BOT DE TELEGRAM ==================== */}
          {activeSection === 'telegram' && (
            <div className="space-y-6">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-base font-bold text-white flex items-center gap-2">
                    <Send className="w-5 h-5 text-indigo-400" />
                    Bot de Telegram para Celular
                  </h3>
                  <p className="text-xs text-slate-400 mt-1">
                    Registrá gastos e ingresos al instante desde tu teléfono enviando mensajes o fotos de tickets.
                  </p>
                </div>

                {botStatus?.running ? (
                  <span className="inline-flex items-center gap-1.5 text-xs text-emerald-400 font-semibold bg-emerald-950/40 px-3 py-1 rounded-full border border-emerald-800/60">
                    <ShieldCheck className="w-4 h-4" /> Conectado {botStatus.bot_username ? `(@${botStatus.bot_username})` : ''}
                  </span>
                ) : telegramEnabled ? (
                  <span className="text-xs text-amber-400 font-medium bg-amber-950/40 px-3 py-1 rounded-full border border-amber-800">
                    Habilitado (esperando conexión)
                  </span>
                ) : (
                  <span className="text-xs text-slate-400 font-medium bg-slate-800 px-3 py-1 rounded-full">
                    Inactivo
                  </span>
                )}
              </div>

              {/* Link al instructivo PDF */}
              <div className="p-4 rounded-xl bg-indigo-950/30 border border-indigo-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="text-xs text-indigo-200">
                  <span className="font-bold">¿Cómo crear tu bot en 2 minutos?</span>
                  <p className="text-indigo-300/80 text-[11px] mt-0.5">Seguí los pasos simples de la guía oficial en PDF para obtener tu token y Chat ID.</p>
                </div>
                <a
                  href="/instructivo_bot_telegram.pdf"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition shrink-0 shadow-md shadow-indigo-600/20"
                >
                  <span>📄 Abrir Instructivo (PDF)</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>

              {/* Switch de activación */}
              <div className="flex items-center gap-2.5 pt-1">
                <input
                  type="checkbox"
                  id="telegram_enabled_view"
                  checked={telegramEnabled}
                  onChange={(e) => setTelegramEnabled(e.target.checked)}
                  className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 bg-slate-950 border-slate-700 cursor-pointer"
                />
                <label htmlFor="telegram_enabled_view" className="text-xs font-semibold text-slate-200 select-none cursor-pointer">
                  Activar servicio de Bot de Telegram (Long Polling local seguro)
                </label>
              </div>

              {/* Campos de Token y Chat ID */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Token del Bot (provisto por @BotFather)
                  </label>
                  <input
                    type="password"
                    placeholder={hasExistingTelegramToken ? 'Dejar en blanco para mantener token actual' : '7123456789:AAH...'}
                    value={telegramToken}
                    onChange={(e) => setTelegramToken(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white text-xs font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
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
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white text-xs font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              {/* Botón de Test */}
              <div className="flex items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={handleTestBot}
                  disabled={testingBot || (!telegramToken && !hasExistingTelegramToken)}
                  className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold transition disabled:opacity-50 flex items-center gap-2"
                >
                  {testingBot && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>Probar Conexión con Bot</span>
                </button>
                {testBotMsg && (
                  <span className="text-xs text-emerald-400 flex items-center gap-1.5 font-medium">
                    <Check className="w-4 h-4" /> {testBotMsg}
                  </span>
                )}
                {testBotErr && (
                  <span className="text-xs text-rose-400 flex items-center gap-1.5 font-medium">
                    <AlertCircle className="w-4 h-4" /> {testBotErr}
                  </span>
                )}
              </div>
            </div>
          )}

          {/* ==================== GRUPO 3: IA Y NOTAS DE VOZ ==================== */}
          {activeSection === 'ai-whisper' && (
            <div className="space-y-6">
              {/* Sección Visión OCR (Gemini + LM Studio Local) */}
              <div className="space-y-4 pb-6 border-b border-slate-800">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <div>
                    <h3 className="text-base font-bold text-white flex items-center gap-2">
                      <Eye className="w-5 h-5 text-purple-400" />
                      Motor de Visión para Comprobantes (OCR)
                    </h3>
                    <p className="text-xs text-slate-400 mt-1">
                      Elegí analizar tickets y capturas en la nube con Gemini o 100% local con un modelo multimodal cargado en LM Studio.
                    </p>
                  </div>
                  {visionProvider === 'lmstudio' && lmDiag?.online && (
                    <span className="inline-flex items-center gap-1 text-xs text-emerald-400 font-semibold bg-emerald-950/40 px-2.5 py-0.5 rounded-full border border-emerald-800/60 shrink-0">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      {lmDiag.loadedVisionModels?.length > 0
                        ? `En VRAM: ${lmDiag.loadedVisionModels[0].id}`
                        : 'LM Studio Conectado'}
                    </span>
                  )}
                  {visionProvider === 'gemini' && hasExistingKey && (
                    <span className="inline-flex items-center gap-1 text-xs text-emerald-400 font-semibold bg-emerald-950/40 px-2.5 py-0.5 rounded-full border border-emerald-800/60 shrink-0">
                      <ShieldCheck className="w-3.5 h-3.5" /> Gemini Configurado
                    </span>
                  )}
                </div>

                {/* Selector de proveedor primario */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setVisionProvider('gemini')}
                    className={`p-3.5 rounded-xl border text-left transition ${
                      visionProvider === 'gemini'
                        ? 'bg-purple-600/15 border-purple-500 text-white shadow-sm'
                        : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                    }`}
                  >
                    <div className="text-xs font-bold flex items-center justify-between">
                      <span>Google Gemini API (Nube)</span>
                      {visionProvider === 'gemini' && <Check className="w-4 h-4 text-purple-400" />}
                    </div>
                    <p className="text-[11px] text-slate-400 mt-1">
                      Soporta imágenes y facturas PDF directamente con modelos Flash.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setVisionProvider('lmstudio')}
                    className={`p-3.5 rounded-xl border text-left transition ${
                      visionProvider === 'lmstudio'
                        ? 'bg-indigo-600/15 border-indigo-500 text-white shadow-sm'
                        : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                    }`}
                  >
                    <div className="text-xs font-bold flex items-center justify-between">
                      <span>LM Studio (100% Local)</span>
                      {visionProvider === 'lmstudio' && <Check className="w-4 h-4 text-indigo-400" />}
                    </div>
                    <p className="text-[11px] text-slate-400 mt-1">
                      Usa Gemma 4 / VLMs locales con guardia de VRAM y auto-descarga por TTL.
                    </p>
                  </button>
                </div>

                {/* Fallback automático bidireccional */}
                <div className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-950/60 border border-slate-800">
                  <input
                    type="checkbox"
                    id="vision_fallback_enabled_view"
                    checked={visionFallbackEnabled}
                    onChange={(e) => setVisionFallbackEnabled(e.target.checked)}
                    className="w-4 h-4 mt-0.5 rounded text-indigo-600 focus:ring-indigo-500 bg-slate-950 border-slate-700 cursor-pointer"
                  />
                  <label htmlFor="vision_fallback_enabled_view" className="text-xs text-slate-300 select-none cursor-pointer leading-relaxed">
                    <span className="font-semibold text-white block">Respaldo automático entre motores (Fallback)</span>
                    Si LM Studio está apagado, sin VRAM libre o recibís un PDF (que LM Studio no lee directo), salta automáticamente a Gemini. Si Gemini falla o excede cuota, intenta con LM Studio en imágenes.
                  </label>
                </div>

                {/* Configuración de LM Studio */}
                <div className="p-4 rounded-2xl bg-slate-950/60 border border-slate-800 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-xs font-bold text-indigo-300 uppercase tracking-wider">
                      Configuración LM Studio Local
                    </h4>
                    <button
                      type="button"
                      onClick={handleDiagnoseLmStudio}
                      disabled={diagnosingLm}
                      className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-[11px] font-semibold transition disabled:opacity-50 flex items-center gap-1.5"
                    >
                      {diagnosingLm && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>Detectar Modelos y VRAM</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1">
                        URL del Servidor Local
                      </label>
                      <input
                        type="text"
                        placeholder="http://127.0.0.1:1234/v1"
                        value={lmStudioUrl}
                        onChange={(e) => setLmStudioUrl(e.target.value)}
                        className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white text-xs font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1">
                        Modelo con Visión (VLM)
                      </label>
                      <select
                        value={lmStudioModel}
                        onChange={(e) => setLmStudioModel(e.target.value)}
                        className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
                      >
                        <option value="">Automático (usar en VRAM o el mejor que quepa)</option>
                        {(lmDiag?.visionModels || []).map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.displayName || m.id} [{m.state === 'loaded' ? 'En VRAM' : 'En disco'}]
                          </option>
                        ))}
                        {lmStudioModel && !(lmDiag?.visionModels || []).some((m) => m.id === lmStudioModel) && (
                          <option value={lmStudioModel}>{lmStudioModel} (Configurado)</option>
                        )}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div className="flex items-center gap-2.5">
                      <input
                        type="checkbox"
                        id="lmstudio_auto_load_view"
                        checked={lmStudioAutoLoad}
                        onChange={(e) => setLmStudioAutoLoad(e.target.checked)}
                        className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 bg-slate-950 border-slate-700 cursor-pointer"
                      />
                      <label htmlFor="lmstudio_auto_load_view" className="text-xs text-slate-300 select-none cursor-pointer">
                        Auto-cargar si no está en memoria (con chequeo previo de VRAM libre)
                      </label>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1">
                        Auto-descargar tras inactividad (TTL)
                      </label>
                      <select
                        value={lmStudioTtlSeconds}
                        onChange={(e) => setLmStudioTtlSeconds(e.target.value)}
                        className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
                      >
                        <option value="120">2 minutos (120 s)</option>
                        <option value="300">5 minutos (300 s)</option>
                        <option value="600">10 minutos (600 s)</option>
                        <option value="1800">30 minutos (1800 s)</option>
                      </select>
                    </div>
                  </div>

                  {lmDiagErr && (
                    <div className="text-xs text-amber-300 flex items-center gap-1.5">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span>{lmDiagErr}</span>
                    </div>
                  )}

                  {lmDiag && (
                    <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 text-[11px] text-slate-300 space-y-1">
                      <div className="flex justify-between">
                        <span>Servidor LM Studio:</span>
                        <span className={lmDiag.online ? 'text-emerald-400 font-semibold' : 'text-amber-400 font-semibold'}>
                          {lmDiag.online ? `En línea (${lmDiag.baseUrl})` : 'Apagado o no responde'}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>Modelos VLM disponibles:</span>
                        <span className="font-semibold text-slate-200">
                          {lmDiag.visionModels?.length > 0
                            ? lmDiag.visionModels.map((m) => m.displayName || m.id).join(', ')
                            : 'Ninguno detectado'}
                        </span>
                      </div>
                      {lmDiag.vram?.available && (
                        <div className="flex justify-between">
                          <span>GPU / VRAM Libre:</span>
                          <span className="font-semibold text-indigo-300">
                            {lmDiag.vram.gpuName}: {(lmDiag.vram.freeMb / 1024).toFixed(2)} GiB libres de {(lmDiag.vram.totalMb / 1024).toFixed(1)} GiB
                          </span>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Configuración de Google Gemini API */}
                <div className="space-y-3 pt-1">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold text-purple-300 uppercase tracking-wider flex items-center gap-1.5">
                      <Key className="w-4 h-4 text-purple-400" />
                      Google Gemini API (Primario o Respaldo en PDFs)
                    </h4>
                  </div>

                  <p className="text-xs text-slate-400 leading-relaxed">
                    Podés crear una clave gratuita en{' '}
                    <a
                      href="https://aistudio.google.com/app/apikey"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-purple-300 underline inline-flex items-center gap-0.5 hover:text-white"
                    >
                      Google AI Studio <ExternalLink className="w-3 h-3" />
                    </a>.
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <input
                        type="password"
                        placeholder={hasExistingKey ? 'Dejar en blanco para mantener la clave actual' : 'AIzaSy...'}
                        value={apiKey}
                        onChange={(e) => setApiKey(e.target.value)}
                        className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white text-xs font-mono focus:outline-none focus:ring-2 focus:ring-purple-500"
                      />
                    </div>
                    <div>
                      <select
                        value={geminiModel}
                        onChange={(e) => setGeminiModel(e.target.value)}
                        className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white text-xs focus:outline-none focus:ring-2 focus:ring-purple-500 cursor-pointer"
                      >
                        <option value="gemini-3.8-flash">gemini-3.8-flash (Recomendado)</option>
                        <option value="gemini-3.6-flash">gemini-3.6-flash</option>
                        <option value="gemini-3.5-flash-lite">gemini-3.5-flash-lite</option>
                        <option value="gemini-flash-latest">gemini-flash-latest</option>
                      </select>
                    </div>
                  </div>
                </div>
              </div>

              {/* Sección Whisper Local Audio */}
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-base font-bold text-white flex items-center gap-2">
                      <Mic className="w-5 h-5 text-indigo-400" />
                      Whisper.cpp (Notas de Voz 100% Locales)
                    </h3>
                    <p className="text-xs text-slate-400 mt-1">
                      Transcribe audios de Telegram en tu propia placa de video (Vulkan/AMD/NVIDIA) o procesador sin enviar datos a internet.
                    </p>
                  </div>

                  {whisperDiag?.canTranscribe ? (
                    <span className="inline-flex items-center gap-1.5 text-xs text-emerald-400 font-semibold bg-emerald-950/40 px-3 py-1 rounded-full border border-emerald-800/60 shrink-0">
                      <ShieldCheck className="w-4 h-4" /> {whisperDiag.activeMode === 'gpu' ? (whisperDiag.selectedDeviceName || 'GPU Activa') : 'Modo CPU Activo'}
                    </span>
                  ) : whisperEnabled ? (
                    <span className="text-xs text-amber-400 font-medium bg-amber-950/40 px-3 py-1 rounded-full border border-amber-800 shrink-0">
                      Pendiente Diagnóstico
                    </span>
                  ) : (
                    <span className="text-xs text-slate-400 font-medium bg-slate-800 px-3 py-1 rounded-full shrink-0">
                      Inactivo
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2.5">
                  <input
                    type="checkbox"
                    id="whisper_enabled_view"
                    checked={whisperEnabled}
                    onChange={(e) => setWhisperEnabled(e.target.checked)}
                    className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 bg-slate-950 border-slate-700 cursor-pointer"
                  />
                  <label htmlFor="whisper_enabled_view" className="text-xs font-semibold text-slate-200 select-none cursor-pointer">
                    Habilitar transcripción de notas de voz con Whisper
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                      Ruta al ejecutable (whisper-cli.exe)
                    </label>
                    <input
                      type="text"
                      placeholder="C:\...\whisper-cli.exe"
                      value={whisperExePath}
                      onChange={(e) => setWhisperExePath(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white text-xs font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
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
                      className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white text-xs font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </div>

                {/* Modo de backend y opciones de hardware */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                      Aceleración de Hardware
                    </label>
                    <select
                      value={whisperBackend}
                      onChange={(e) => setWhisperBackend(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
                    >
                      <option value="auto">Automático (GPU, fallback CPU)</option>
                      <option value="gpu">Forzar GPU (Vulkan)</option>
                      <option value="cpu">Forzar CPU (-ng)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                      Dispositivo GPU (ID)
                    </label>
                    <input
                      type="text"
                      value={whisperDeviceId}
                      onChange={(e) => setWhisperDeviceId(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                      Hilos de CPU (-t)
                    </label>
                    <input
                      type="text"
                      value={whisperThreads}
                      onChange={(e) => setWhisperThreads(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </div>

                {/* Prompt biasing */}
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Sesgo Fonético Personalizado (In-Context Biasing)
                  </label>
                  <input
                    type="text"
                    placeholder="Por defecto: cuentas activas + categorías + marcas argentinas (YPF, Ualá, Coto, etc.)"
                    value={whisperCustomPrompt}
                    onChange={(e) => setWhisperCustomPrompt(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white text-xs font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  <p className="text-[11px] text-slate-400 mt-1">
                    Whisper prioriza estas palabras fonéticamente para no confundir marcas o modismos rioplatenses.
                  </p>
                </div>

                {/* Botón de Diagnóstico y Telemetría */}
                <div className="pt-2 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={handleDiagnoseWhisper}
                    disabled={diagnosingWhisper}
                    className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold transition disabled:opacity-50 flex items-center gap-2"
                  >
                    {diagnosingWhisper && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>Ejecutar Diagnóstico de Hardware</span>
                  </button>
                  {diagMsg && (
                    <span className="text-xs text-emerald-400 flex items-center gap-1.5 font-medium">
                      <Check className="w-4 h-4" /> {diagMsg}
                    </span>
                  )}
                  {diagErr && (
                    <span className="text-xs text-rose-400 flex items-center gap-1.5 font-medium">
                      <AlertCircle className="w-4 h-4" /> {diagErr}
                    </span>
                  )}
                </div>

                {whisperDiag && (
                  <div className="p-3.5 rounded-xl bg-slate-950/80 border border-slate-800 text-xs text-slate-300 space-y-1.5">
                    <div className="flex justify-between">
                      <span>GPU Detectada:</span>
                      <span className="font-semibold text-indigo-300">
                        {whisperDiag.devices?.length > 0 ? whisperDiag.devices.map(d => `${d.id}: ${d.name}`).join(', ') : 'Ninguna (usará CPU)'}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>Conversor ffmpeg:</span>
                      <span className={whisperDiag.ffmpegAvailable ? 'text-emerald-400 font-semibold' : 'text-rose-400 font-semibold'}>
                        {whisperDiag.ffmpegAvailable ? 'Instalado y disponible' : 'No encontrado'}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>Ejecutable Whisper:</span>
                      <span className={whisperDiag.exeExists ? 'text-emerald-400 font-semibold' : 'text-rose-400 font-semibold'}>
                        {whisperDiag.exeExists ? 'Detectado' : 'No encontrado'}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>Modelo GGML:</span>
                      <span className={whisperDiag.modelExists ? 'text-emerald-400 font-semibold' : 'text-rose-400 font-semibold'}>
                        {whisperDiag.modelExists ? `Presente (${whisperDiag.modelSizeMb} MB)` : 'Archivo no encontrado'}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ==================== GRUPO 4: COPIAS DE SEGURIDAD ==================== */}
          {activeSection === 'backup' && (
            <div className="space-y-6">
              <div>
                <h3 className="text-base font-bold text-white flex items-center gap-2">
                  <Database className="w-5 h-5 text-indigo-400" />
                  Copia de Seguridad y Restauración de Base de Datos
                </h3>
                <p className="text-xs text-slate-400 mt-1">
                  Exportá un backup completo de tus finanzas en formato JSON para guardar en un lugar seguro o restaurá una copia anterior.
                </p>
              </div>

              {restoreMsg && (
                <div className="p-3.5 rounded-xl bg-emerald-950/40 border border-emerald-800 text-xs text-emerald-200 flex items-start gap-2">
                  <Check className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  <span>{restoreMsg}</span>
                </div>
              )}

              {restoreErr && (
                <div className="p-3.5 rounded-xl bg-red-950/40 border border-red-800 text-xs text-red-200 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                  <span>{restoreErr}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                <div className="p-5 rounded-2xl bg-slate-950/60 border border-slate-800 space-y-3 flex flex-col justify-between">
                  <div>
                    <h4 className="text-xs font-bold text-white flex items-center gap-2">
                      <Download className="w-4 h-4 text-indigo-400" />
                      Exportar Copia de Seguridad
                    </h4>
                    <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">
                      Descarga todas tus transacciones, categorías, gastos fijos, planes de cuotas y cuentas en un único archivo JSON estándar.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleDownloadBackup}
                    className="w-full py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-white border border-slate-700 font-semibold text-xs transition flex items-center justify-center gap-2 shadow-sm"
                  >
                    <Download className="w-4 h-4 text-indigo-400" />
                    <span>Descargar Backup JSON</span>
                  </button>
                </div>

                <div className="p-5 rounded-2xl bg-slate-950/60 border border-slate-800 space-y-3 flex flex-col justify-between">
                  <div>
                    <h4 className="text-xs font-bold text-white flex items-center gap-2">
                      <Upload className="w-4 h-4 text-amber-400" />
                      Restaurar Copia Anterior
                    </h4>
                    <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">
                      Sube un archivo de backup previo. Esta acción validará la estructura y reemplazará las tablas correspondientes con confirmación previa.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={restoring}
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full py-2.5 px-4 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border border-amber-500/30 font-semibold text-xs transition flex items-center justify-center gap-2 disabled:opacity-50 shadow-sm"
                  >
                    {restoring ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
                        <span>Restaurando Base...</span>
                      </>
                    ) : (
                      <>
                        <Upload className="w-4 h-4 text-amber-400" />
                        <span>Subir y Restaurar Backup</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Input oculto para subida de archivo */}
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleFileRestore}
                className="hidden"
              />
            </div>
          )}

          {/* Botón inferior secundario de guardado global */}
          <div className="pt-6 border-t border-slate-800 flex items-center justify-end">
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs shadow-md shadow-indigo-600/25 transition disabled:opacity-50"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              <span>{saving ? 'Guardando...' : 'Guardar Todos los Cambios'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
