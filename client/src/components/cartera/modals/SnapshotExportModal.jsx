import React, { useState, useEffect, useCallback } from 'react';
import { Loader2, Check, AlertTriangle, Info, ArrowDownLeft, Layers } from 'lucide-react';
import {
  ModalShell,
  SegmentedControl,
  ErrorBox,
  primaryButtonClass,
  secondaryButtonClass
} from '../../common/ui';
import { fetchCarteraSnapshot } from '../../../services/api';

export default function SnapshotExportModal({
  base = 'USD',
  rateType = 'ccl',
  profileId = null,
  profileName = null,
  excludeTactical = false,
  includeDiscarded = false,
  onClose
}) {
  const [sourceMode, setSourceMode] = useState('real'); // 'real' | 'model'
  const [includeAmounts, setIncludeAmounts] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [data, setData] = useState(null);
  const [copied, setCopied] = useState(false);

  const loadSnapshot = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchCarteraSnapshot({
        base,
        rate_type: rateType,
        profile_id: profileId || undefined,
        source_mode: sourceMode,
        exclude_tactical: excludeTactical,
        include_discarded: includeDiscarded,
        include_amounts: sourceMode === 'model' ? false : includeAmounts
      });
      if (res.success) {
        setData(res.data);
      } else {
        setError(res.error || 'No se pudo generar el snapshot.');
      }
    } catch (err) {
      setError(err.message || 'Error de conexión.');
    } finally {
      setLoading(false);
    }
  }, [base, rateType, profileId, sourceMode, excludeTactical, includeDiscarded, includeAmounts]);

  useEffect(() => {
    loadSnapshot();
  }, [loadSnapshot]);

  const handleCopy = async () => {
    if (!data?.markdown) return;
    try {
      await navigator.clipboard.writeText(data.markdown);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setError('No se pudo copiar al portapapeles.');
    }
  };

  const handleDownload = () => {
    if (!data?.markdown) return;
    const blob = new Blob([data.markdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = data.filename || 'cartera-snapshot.md';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <ModalShell
      title={profileName ? `Exportar Snapshot (.md) · ${profileName}` : 'Exportar Snapshot de Cartera (.md)'}
      onClose={onClose}
      maxWidth="max-w-3xl"
    >
      <div className="space-y-4">
        {error && <ErrorBox message={error} />}

        {/* Source Mode Toggle: Real Portfolio under this Profile vs Pure Model Strategy */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SegmentedControl
            value={sourceMode}
            onChange={setSourceMode}
            options={[
              { value: 'real', label: 'Cartera Real (bajo este perfil)' },
              { value: 'model', label: 'Estrategia Modelo pura' }
            ]}
          />
        </div>

        {/* Privacy Mode Control */}
        <div className="rounded-xl border border-slate-800 bg-slate-800/40 p-3.5 space-y-2.5">
          {sourceMode === 'model' ? (
            <div className="rounded-lg bg-sky-500/10 border border-sky-500/25 px-3 py-2 text-[11px] text-sky-200 flex items-start gap-2">
              <Info className="w-3.5 h-3.5 text-sky-400 shrink-0 mt-0.5" />
              <span>
                Exporta la arquitectura teórica de <strong>{profileName || 'este perfil'}</strong>: bloques objetivo, activos asignados con su <strong>Peso Modelo %</strong>, múltiplos ponderados y su Playbook propio. Sin tenencias ni montos reales.
              </span>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-white">
                  <Layers className="w-4 h-4 text-emerald-400" />
                  <span>
                    {includeAmounts ? 'Modo Completo (incluye montos y cantidades)' : 'Modo Privado (solo % y ratios · Recomendado)'}
                  </span>
                </div>
                <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={includeAmounts}
                    onChange={(e) => setIncludeAmounts(e.target.checked)}
                    className="rounded border-slate-600 bg-slate-800 text-amber-500 focus:ring-amber-500/40"
                  />
                  <span>Incluir montos en {base} y cantidades</span>
                </label>
              </div>

              {includeAmounts ? (
                <div className="rounded-lg bg-amber-500/10 border border-amber-500/30 px-3 py-2 text-[11px] text-amber-200 flex items-start gap-2">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                  <span>
                    Este archivo incluirá montos reales en <strong>{base}</strong> y cantidades exactas. Revisalo antes de compartirlo con servicios externos. (La custodia de terceros sigue excluida).
                  </span>
                </div>
              ) : (
                <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/25 px-3 py-2 text-[11px] text-emerald-200 flex items-start gap-2">
                  <Info className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                  <span>
                    Seguro para pegar en chats de IA o el futuro Comité Macro: solo incluye porcentajes, bandas, convicción, calls, reglas de salida, exposición sectorial y Playbook. Sin montos, sin cantidades, sin brokers ni terceros.
                  </span>
                </div>
              )}
            </>
          )}
        </div>

        {/* Markdown Preview */}
        <div className="rounded-xl border border-slate-800 bg-slate-950 overflow-hidden">
          <div className="px-3.5 py-2 bg-slate-900 border-b border-slate-800 flex items-center justify-between text-[11px] text-slate-400">
            <span className="font-mono">{data?.filename || 'cartera-snapshot.md'}</span>
            {data?.markdown && <span>{data.markdown.length.toLocaleString('es-AR')} caracteres</span>}
          </div>
          {loading ? (
            <div className="flex items-center justify-center py-16">
              <Loader2 className="w-6 h-6 text-emerald-400 animate-spin" />
            </div>
          ) : (
            <pre className="p-4 text-xs font-mono text-slate-300 overflow-auto max-h-[380px] whitespace-pre-wrap leading-relaxed">
              {data?.markdown || 'Sin contenido.'}
            </pre>
          )}
        </div>

        {/* Actions */}
        <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-800">
          <button type="button" onClick={onClose} className={secondaryButtonClass}>
            Cerrar
          </button>
          <button
            type="button"
            onClick={handleCopy}
            disabled={loading || !data?.markdown}
            className={secondaryButtonClass}
          >
            {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Layers className="w-4 h-4 text-sky-400" />}
            {copied ? 'Copiado' : 'Copiar Markdown'}
          </button>
          <button
            type="button"
            onClick={handleDownload}
            disabled={loading || !data?.markdown}
            className={primaryButtonClass}
          >
            <ArrowDownLeft className="w-4 h-4" />
            Descargar .md
          </button>
        </div>
      </div>
    </ModalShell>
  );
}
