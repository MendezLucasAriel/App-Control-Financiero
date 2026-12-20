import { useState, useEffect } from 'react';
import {
  ModalShell,
  inputClass,
  primaryButtonClass,
  secondaryButtonClass,
  ErrorBox
} from '../../common/ui';
import { Check, Loader2, Save, Layers, Info } from 'lucide-react';
import { fetchCarteraLlmFramework, updateCarteraLlmFramework } from '../../../services/api';

const PROVIDER_OPTIONS = [
  { id: 'gemini', label: 'Google Gemini (Nube - gemini-3.5-flash)', desc: 'Recomendado. Rápido, gratuito y sin consumo de hardware local.' },
  { id: 'llama-server', label: 'llama-server / llama.cpp (Local :8080)', desc: 'Servidor local OpenAI-compatible. Extrae razonamiento <think>.' },
  { id: 'ollama', label: 'Ollama (Local :11434)', desc: 'Instancia local de Ollama en puerto 11434.' },
  { id: 'openrouter', label: 'OpenRouter (Nube multi-modelo)', desc: 'Conexión a DeepSeek-R1, Qwen u otros modelos remotos.' }
];

export default function LlmFrameworkModal({ isOpen, onClose }) {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(false);

  const [provider, setProvider] = useState('gemini');
  const [principlesText, setPrinciplesText] = useState('');
  const [version, setVersion] = useState('1.0');

  useEffect(() => {
    let active = true;
    if (isOpen) {
      setLoading(true);
      fetchCarteraLlmFramework()
        .then((res) => {
          if (!active) return;
          if (res?.success && res?.data) {
            const fw = res.data.framework || {};
            const cfg = res.data.config || {};
            setProvider(cfg.primary_provider || 'gemini');
            setVersion(fw.version || '1.0');
            if (Array.isArray(fw.principles)) {
              setPrinciplesText(fw.principles.join('\n'));
            }
          }
        })
        .catch((err) => {
          if (active) setError(err.message);
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }
    return () => {
      active = false;
    };
  }, [isOpen]);

  const handleSave = async (e) => {
    e?.preventDefault();
    setError(null);
    setSuccess(false);
    setSaving(true);

    try {
      const principles = principlesText
        .split('\n')
        .map((p) => p.trim())
        .filter(Boolean);

      const payload = {
        provider,
        framework: {
          principles,
          version
        }
      };

      const res = await updateCarteraLlmFramework(payload);
      if (!res?.success) {
        throw new Error(res?.error || 'No se pudo guardar el marco de análisis');
      }

      setSuccess(true);
      setTimeout(() => setSuccess(false), 3000);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  if (!isOpen) return null;

  return (
    <ModalShell title="Marco de Análisis IA y Proveedor" onClose={onClose} maxWidth="max-w-2xl">
      <div className="space-y-4">
        {error && <ErrorBox message={error} />}

        {success && (
          <div className="rounded-xl p-3 bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs flex items-center gap-2">
            <Check className="w-4 h-4 shrink-0 text-emerald-400" />
            <span>Marco de análisis actualizado correctamente.</span>
          </div>
        )}

        {loading ? (
          <div className="py-12 flex flex-col items-center justify-center text-slate-400 gap-2">
            <Loader2 className="w-6 h-6 animate-spin text-sky-400" />
            <span className="text-xs">Cargando configuración...</span>
          </div>
        ) : (
          <form onSubmit={handleSave} className="space-y-4">
            {/* Selector de Proveedor */}
            <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-4 space-y-3">
              <div className="flex items-center gap-2 border-b border-slate-800 pb-2">
                <Layers className="w-4 h-4 text-sky-400" />
                <h4 className="text-xs font-semibold text-slate-200 uppercase tracking-wider">
                  Proveedor de Inferencia LLM
                </h4>
              </div>

              <div className="space-y-2">
                {PROVIDER_OPTIONS.map((opt) => (
                  <label
                    key={opt.id}
                    className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition ${
                      provider === opt.id
                        ? 'bg-sky-950/30 border-sky-600/60 text-slate-100'
                        : 'bg-slate-900/60 border-slate-800/80 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <input
                      type="radio"
                      name="llm_provider"
                      value={opt.id}
                      checked={provider === opt.id}
                      onChange={(e) => setProvider(e.target.value)}
                      className="mt-0.5 text-sky-500 focus:ring-sky-500 bg-slate-900 border-slate-700"
                    />
                    <div className="text-xs space-y-0.5">
                      <div className="font-semibold">{opt.label}</div>
                      <div className="text-[11px] text-slate-400">{opt.desc}</div>
                    </div>
                  </label>
                ))}
              </div>

              <div className="text-[11px] text-slate-500 flex items-start gap-1.5 pt-1">
                <Info className="w-3.5 h-3.5 shrink-0 text-slate-400 mt-0.5" />
                <span>
                  El proveedor activo se configura en tu archivo <code className="text-slate-300 font-mono">.env</code> con <code className="text-slate-300 font-mono">LLM_PROVIDER</code>. Si el servidor local no responde, se activa el fallback automático a Gemini.
                </span>
              </div>
            </div>

            {/* Principios Rectores */}
            <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-4 space-y-2.5">
              <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                <div className="flex items-center gap-2">
                  <h4 className="text-xs font-semibold text-slate-200 uppercase tracking-wider">
                    Principios Rectores de Inversión
                  </h4>
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700">
                    v{version}
                  </span>
                </div>
              </div>

              <p className="text-xs text-slate-400">
                Estas directrices guían la auditoría cualitativa y la prueba de estrés de la IA (Pasada 2). Escribe un principio por línea:
              </p>

              <textarea
                rows={5}
                value={principlesText}
                onChange={(e) => setPrinciplesText(e.target.value)}
                placeholder="Ejemplo: Priorizar empresas con ROIC sostenible superior al WACC..."
                className={`${inputClass} font-sans text-xs leading-relaxed`}
              />
            </div>

            {/* Botones de acción */}
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={onClose}
                disabled={saving}
                className={secondaryButtonClass}
              >
                Cerrar
              </button>

              <button
                type="submit"
                disabled={saving}
                className={`${primaryButtonClass} flex items-center gap-1.5`}
              >
                {saving ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Save className="w-4 h-4" />
                )}
                <span>Guardar marco</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </ModalShell>
  );
}
