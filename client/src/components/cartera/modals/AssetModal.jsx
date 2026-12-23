import React, { useState, useEffect } from 'react';
import { Trash2, Loader2, Layers, AlertTriangle, Check, X, Copy, RotateCcw, ChevronDown, ChevronRight, Info } from 'lucide-react';
import {
  ModalShell,
  Field,
  inputClass,
  primaryButtonClass,
  secondaryButtonClass,
  ErrorBox,
  SegmentedControl
} from '../../common/ui';
import {
  ASSET_CLASSES,
  CALLS,
  CONVICTION_TIERS,
  RISK_LEVELS,
  riskLevelMeta,
  PRICE_SOURCE_LABELS,
  VALUATION_SIGNAL_LABELS,
  REGIME_LABELS,
  LENS_LABELS,
  COMBINED_RECOMMENDATION_LABELS,
  LLM_VERDICT_LABELS,
  LLM_DISCLAIMER,
  ageLabel,
  valuationSignalClass
} from '../labels';
import {
  formatDate,
  formatMoney,
  formatPct,
  formatDecimal,
  normalizeDecimalInput
} from '../../../utils/format';
import {
  updateCarteraAsset,
  deleteCarteraAsset,
  deleteCarteraListing,
  updateCarteraListing,
  repairCarteraAssetMetadata,
  upsertCedearRatio,
  setCarteraManualPrice,
  deleteCarteraManualPrice,
  fetchCarteraAsset,
  fetchAccounts,
  requestAssetDeepDive,
  fetchCarteraQueueStatus,
  fetchLatestFxRates,
  analyzeCarteraAssetLlm,
  decideCarteraLlmSuggestion
} from '../../../services/api';

const DEFAULT_CEDEAR_RATIOS = {
  AAPL: { ratioCedear: 10, ratioUnderlying: 1 },
  SPY: { ratioCedear: 20, ratioUnderlying: 1 },
  QQQ: { ratioCedear: 20, ratioUnderlying: 1 },
  MELI: { ratioCedear: 60, ratioUnderlying: 1 },
  NVDA: { ratioCedear: 8, ratioUnderlying: 1 },
  MSFT: { ratioCedear: 30, ratioUnderlying: 1 },
  KO: { ratioCedear: 5, ratioUnderlying: 1 },
  AMZN: { ratioCedear: 144, ratioUnderlying: 1 },
  GOOGL: { ratioCedear: 58, ratioUnderlying: 1 },
  TSLA: { ratioCedear: 15, ratioUnderlying: 1 }
};

const isValidExchange = (ex) => typeof ex === 'string' && /^[A-Z0-9]{1,10}$/.test(ex.trim().toUpperCase());


export default function AssetModal({ asset, categories = [], onClose, onSaved }) {
  const [assetData, setAssetData] = useState(asset);

  const [name, setName] = useState(asset.name || '');
  const [assetClass, setAssetClass] = useState(asset.asset_class || 'stock');
  const [categoryId, setCategoryId] = useState(asset.category_id ?? '');
  const [isin, setIsin] = useState(asset.isin || '');
  const [country, setCountry] = useState(asset.country || '');
  const [sector, setSector] = useState(asset.sector || '');
  const [industry, setIndustry] = useState(asset.industry || '');
  const [description, setDescription] = useState(asset.description || '');
  const [myCall, setMyCall] = useState(asset.my_call || '');
  const [myThesis, setMyThesis] = useState(asset.my_thesis || '');
  const [convictionTier, setConvictionTier] = useState(asset.conviction_tier || '');
  const [riskLevel, setRiskLevel] = useState(asset.risk_level || '');
  const [exitRule, setExitRule] = useState(asset.exit_rule || '');
  const [notes, setNotes] = useState(asset.notes || '');
  const [isActive, setIsActive] = useState(Boolean(asset.is_active));

  // Optional ETF sector look-through weights (C6-E2)
  const [sectorWeightsRows, setSectorWeightsRows] = useState(() => {
    const sw = asset.sector_weights;
    if (sw && typeof sw === 'object') {
      return Object.entries(sw).map(([s, p]) => ({ sector: s, pct: String(p) }));
    }
    return [];
  });

  const [listings, setListings] = useState(asset.listings || []);
  const [deletingListingId, setDeletingListingId] = useState(null);

  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState(null);

  const [activeTab, setActiveTab] = useState('general');
  const [deepDiveLoading, setDeepDiveLoading] = useState(false);
  const [repairLoading, setRepairLoading] = useState(false);
  const [deepDiveFeedback, setDeepDiveFeedback] = useState(null);
  const [queueStatus, setQueueStatus] = useState(null);
  const [cclRate, setCclRate] = useState(null);
  const [copiedSource, setCopiedSource] = useState(null);

  // Editable CEDEAR ratio state
  const [cedearUnderlyingInput, setCedearUnderlyingInput] = useState(
    asset.cedear_ratio?.underlying_ticker || asset.listings?.[0]?.ticker || ''
  );
  const [cedearRatioNumInput, setCedearRatioNumInput] = useState(
    asset.cedear_ratio?.ratio_cedear ? String(asset.cedear_ratio.ratio_cedear) : ''
  );
  const [cedearRatioDenInput, setCedearRatioDenInput] = useState(
    asset.cedear_ratio?.ratio_underlying ? String(asset.cedear_ratio.ratio_underlying) : '1'
  );
  const [savingCedearRatio, setSavingCedearRatio] = useState(false);

  // Estados y handlers para IA / LLM (C5 Bloque B4)
  const [llmSuggestion, setLlmSuggestion] = useState(asset.llm_suggestion || null);
  const [llmLoading, setLlmLoading] = useState(false);
  const [llmError, setLlmError] = useState(null);
  const [decisionLoading, setDecisionLoading] = useState(false);
  const [showReasoning, setShowReasoning] = useState(false);

  const handleAnalyzeLlm = async () => {
    setLlmLoading(true);
    setLlmError(null);
    try {
      const res = await analyzeCarteraAssetLlm(assetData.id);
      if (res.success && res.data?.llm_suggestion) {
        setLlmSuggestion(res.data.llm_suggestion);
        setAssetData((prev) => ({
          ...prev,
          llm_suggestion: res.data.llm_suggestion
        }));
        onSaved?.();
      } else {
        setLlmError(res.details ? `${res.error}: ${res.details}` : (res.error || 'No se pudo completar el análisis de IA.'));
      }
    } catch (err) {
      setLlmError(err.message || 'Error de conexión con el servicio de IA.');
    } finally {
      setLlmLoading(false);
    }
  };

  const handleLlmDecision = async (action) => {
    if (!llmSuggestion?.id) return;
    setDecisionLoading(true);
    setLlmError(null);
    try {
      const res = await decideCarteraLlmSuggestion({
        suggestion_id: llmSuggestion.id,
        action
      });
      if (res.success) {
        const newStatus = action === 'adopt_call' ? 'adopted_call' : 'dismissed';
        setLlmSuggestion((prev) => ({
          ...prev,
          status: newStatus,
          decided_at: new Date().toISOString()
        }));
        if (action === 'adopt_call') {
          const rec = llmSuggestion.final_recommendation || llmSuggestion.verdict;
          if (rec) {
            setMyCall(rec);
          }
        }
        onSaved?.();
      } else {
        setLlmError(res.error || 'Error al procesar la decisión.');
      }
    } catch (err) {
      setLlmError(err.message || 'Error de conexión.');
    } finally {
      setDecisionLoading(false);
    }
  };

  const handleCopyToManual = (text, source) => {
    if (!text) return;
    setDescription(text);
    setCopiedSource(source);
    setTimeout(() => {
      setCopiedSource((curr) => (curr === source ? null : curr));
    }, 2500);
  };

  const [brokerAccounts, setBrokerAccounts] = useState([]);
  useEffect(() => {
    fetchAccounts()
      .then((res) => {
        if (res?.success && Array.isArray(res.data)) {
          setBrokerAccounts(res.data.filter((a) => a.is_active && (a.type === 'broker' || a.type === 'exchange')));
        }
      })
      .catch(() => {});

    fetchCarteraQueueStatus()
      .then((res) => {
        if (res?.success && res.data) {
          setQueueStatus(res.data);
        }
      })
      .catch(() => {});

    fetchLatestFxRates()
      .then((res) => {
        if (res?.success && res.data) {
          const rate = res.data.ccl?.rate || res.data.mep?.rate;
          if (rate) setCclRate(Number(rate));
        }
      })
      .catch(() => {});
  }, []);

  const handleRepairMetadata = async () => {
    setRepairLoading(true);
    setDeepDiveFeedback(null);
    try {
      const res = await repairCarteraAssetMetadata(assetData.id);
      if (res?.success && res.data) {
        const updated = res.data;
        setAssetData(updated);
        if (updated.sector) setSector(updated.sector);
        if (updated.industry) setIndustry(updated.industry);
        if (updated.country) setCountry(updated.country);
        if (updated.description) setDescription(updated.description);
        if (updated.listings) setListings(updated.listings);
        if (updated.sector_weights && typeof updated.sector_weights === 'object') {
          setSectorWeightsRows(Object.entries(updated.sector_weights).map(([s, p]) => ({ sector: s, pct: String(p) })));
        }
        const changesList = Array.isArray(res.changes) && res.changes.length > 0
          ? ` (${res.changes.join(', ')})`
          : '';
        const warnsText = Array.isArray(res.warnings) && res.warnings.length > 0
          ? ` · Avisos: ${res.warnings.join(' ')}`
          : '';
        setDeepDiveFeedback({
          type: 'success',
          message: `Ficha reparada y sincronizada con Yahoo Finance${changesList}.${warnsText}`
        });
        onSaved?.();
      } else {
        setDeepDiveFeedback({
          type: 'error',
          message: res?.error || 'No se pudo reparar la ficha del activo.'
        });
      }
    } catch (err) {
      setDeepDiveFeedback({
        type: 'error',
        message: err.message || 'Error de conexión al reparar la ficha.'
      });
    } finally {
      setRepairLoading(false);
    }
  };

  const handleSaveCedearRatio = async () => {
    if (!primaryListing?.ticker) return;
    if (!cedearUnderlyingInput.trim() || !(Number(cedearRatioNumInput) > 0)) {
      setDeepDiveFeedback({ type: 'error', message: 'Completá ticker subyacente y ratio CEDEAR entero positivo.' });
      return;
    }
    setSavingCedearRatio(true);
    setDeepDiveFeedback(null);
    try {
      const res = await upsertCedearRatio(primaryListing.ticker, {
        underlying_ticker: cedearUnderlyingInput.trim().toUpperCase(),
        ratio_cedear: Number(cedearRatioNumInput),
        ratio_underlying: Number(cedearRatioDenInput) > 0 ? Number(cedearRatioDenInput) : 1
      });
      if (res?.success) {
        const refreshed = await fetchCarteraAsset(assetData.id);
        if (refreshed?.success && refreshed.data) {
          setAssetData(refreshed.data);
        }
        setDeepDiveFeedback({ type: 'success', message: `Ratio CEDEAR guardado (${res.data.ratio_cedear}:${res.data.ratio_underlying} vs ${res.data.underlying_ticker}).` });
        onSaved?.();
      } else {
        setDeepDiveFeedback({ type: 'error', message: res?.error || 'No se pudo guardar el ratio CEDEAR.' });
      }
    } catch (err) {
      setDeepDiveFeedback({ type: 'error', message: err.message || 'Error de conexión.' });
    } finally {
      setSavingCedearRatio(false);
    }
  };

  const handleDeepDive = async () => {
    setDeepDiveLoading(true);
    setDeepDiveFeedback(null);
    try {
      const res = await requestAssetDeepDive(asset.id);
      if (res?.success) {
        const refreshed = await fetchCarteraAsset(asset.id);
        if (refreshed?.success && refreshed.data) {
          setAssetData(refreshed.data);
          if (refreshed.data.description) {
            setDescription(refreshed.data.description);
          }
          if (refreshed.data.sector) {
            setSector(refreshed.data.sector);
          }
          if (refreshed.data.industry) {
            setIndustry(refreshed.data.industry);
          }
          if (refreshed.data.listings) {
            setListings(refreshed.data.listings);
          }
        }
        if (res.data?.queueStatus) {
          setQueueStatus(res.data.queueStatus);
        } else {
          const qRes = await fetchCarteraQueueStatus();
          if (qRes?.success && qRes.data) {
            setQueueStatus(qRes.data);
          }
        }
        let feedbackMessage;
        if (res.data?.cached) {
          feedbackMessage = res.data?.message || 'Datos actualizados con la información reciente (últimos 7 días) sin consumir consultas adicionales.';
        } else if (res.data?.descriptionUpdated) {
          feedbackMessage = 'Investigación completada: descripción cualitativa actualizada y balances encolados.';
        } else {
          feedbackMessage = 'Investigación iniciada: balances encolados para valuación DCF.';
        }
        setDeepDiveFeedback({
          type: 'success',
          message: feedbackMessage
        });
        onSaved?.();
      } else {
        setDeepDiveFeedback({
          type: 'error',
          message: res?.error || 'Error al iniciar investigación exhaustiva.'
        });
      }
    } catch (err) {
      setDeepDiveFeedback({
        type: 'error',
        message: err.message || 'Error de conexión.'
      });
    } finally {
      setDeepDiveLoading(false);
    }
  };

  const handleDefaultAccountChange = async (listingId, newAccountId) => {
    try {
      const val = newAccountId ? Number(newAccountId) : null;
      const res = await updateCarteraListing(listingId, { default_account_id: val });
      if (res?.success) {
        setListings((prev) =>
          prev.map((l) => (l.id === listingId ? { ...l, default_account_id: val } : l))
        );
      } else {
        setError(res?.error || 'Error al actualizar la plataforma preferida.');
      }
    } catch (err) {
      setError(err.message || 'Error de red.');
    }
  };

  // Primary listing & Manual price state
  const primaryListing = listings.find((l) => Boolean(l.is_primary)) || listings[0] || null;
  const [manualPriceInput, setManualPriceInput] = useState(
    asset.manual_price ? String(asset.manual_price.price) : ''
  );
  const [manualDateInput, setManualDateInput] = useState(
    asset.manual_price?.as_of?.slice(0, 10) || new Date().toISOString().slice(0, 10)
  );
  const [savingManualPrice, setSavingManualPrice] = useState(false);
  const [manualPriceError, setManualPriceError] = useState(null);

  const handleSaveManualPrice = async () => {
    if (!primaryListing) return;
    const normalizedPrice = normalizeDecimalInput(manualPriceInput);
    if (!normalizedPrice || Number(normalizedPrice) <= 0) {
      setManualPriceError('Ingresá un precio numérico mayor a cero.');
      return;
    }
    setSavingManualPrice(true);
    setManualPriceError(null);
    try {
      const res = await setCarteraManualPrice(primaryListing.id, {
        price: normalizedPrice,
        date: manualDateInput || undefined
      });
      if (res.success) {
        const refreshed = await fetchCarteraAsset(asset.id);
        if (refreshed.success && refreshed.data) {
          setAssetData(refreshed.data);
          if (refreshed.data.listings) {
            setListings(refreshed.data.listings);
          }
          if (refreshed.data.manual_price) {
            setManualPriceInput(String(refreshed.data.manual_price.price));
            setManualDateInput(
              refreshed.data.manual_price.as_of?.slice(0, 10) || new Date().toISOString().slice(0, 10)
            );
          }
        }
        onSaved?.();
      } else {
        setManualPriceError(res.error || 'Error al guardar el precio manual.');
      }
    } catch (err) {
      setManualPriceError(err.message || 'Error de conexión.');
    } finally {
      setSavingManualPrice(false);
    }
  };

  const handleDeleteManualPrice = async () => {
    if (!primaryListing) return;
    if (!window.confirm('¿Quitar el precio manual?')) return;
    setSavingManualPrice(true);
    setManualPriceError(null);
    try {
      const res = await deleteCarteraManualPrice(primaryListing.id);
      if (res.success) {
        const refreshed = await fetchCarteraAsset(asset.id);
        if (refreshed.success && refreshed.data) {
          setAssetData(refreshed.data);
          if (refreshed.data.listings) {
            setListings(refreshed.data.listings);
          }
          setManualPriceInput('');
        }
        onSaved?.();
      } else {
        setManualPriceError(res.error || 'Error al quitar el precio manual.');
      }
    } catch (err) {
      setManualPriceError(err.message || 'Error de conexión.');
    } finally {
      setSavingManualPrice(false);
    }
  };

  const handleDeleteListing = async (listingId) => {
    if (!window.confirm('¿Eliminar esta cotización?')) return;

    setDeletingListingId(listingId);
    setError(null);
    try {
      const res = await deleteCarteraListing(listingId);
      if (res.success) {
        setListings((prev) => prev.filter((l) => l.id !== listingId));
        const refreshed = await fetchCarteraAsset(asset.id);
        if (refreshed.success && refreshed.data) {
          setAssetData(refreshed.data);
        }
        onSaved?.();
      } else {
        setError(res.error || 'Error al eliminar la cotización.');
      }
    } catch (err) {
      setError(err.message || 'Error de conexión.');
    } finally {
      setDeletingListingId(null);
    }
  };

  const handleDeleteAsset = async () => {
    if (
      !window.confirm(
        '¿Eliminar este activo del catálogo? Se eliminarán también sus cotizaciones y seguimiento en watchlists.'
      )
    ) {
      return;
    }

    setDeleting(true);
    setError(null);
    try {
      const res = await deleteCarteraAsset(asset.id);
      if (res.success) {
        onSaved?.();
        onClose();
      } else {
        setError(res.error || 'Error al eliminar el activo.');
      }
    } catch (err) {
      setError(err.message || 'Error de conexión.');
    } finally {
      setDeleting(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('El nombre del activo es obligatorio.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      let sectorWeightsPayload = null;
      if (assetClass === 'etf') {
        const cleaned = {};
        let sumSw = 0;
        for (const row of sectorWeightsRows) {
          const sec = (row.sector || '').trim();
          const val = Number(normalizeDecimalInput(row.pct));
          if (!sec) continue;
          if (!Number.isFinite(val) || val < 0 || val > 100) {
            setError(`Porcentaje sectorial inválido para "${sec}".`);
            setSaving(false);
            return;
          }
          if (val > 0) {
            cleaned[sec] = Math.round(val * 100) / 100;
            sumSw += cleaned[sec];
          }
        }
        if (sumSw > 100.01) {
          setError(`La suma del look-through sectorial (${sumSw.toFixed(1)}%) no puede superar 100%.`);
          setSaving(false);
          return;
        }
        sectorWeightsPayload = Object.keys(cleaned).length > 0 ? cleaned : null;
      }

      const payload = {
        name: name.trim(),
        asset_class: assetClass,
        category_id: categoryId ? Number(categoryId) : null,
        isin: isin.trim() ? isin.trim().toUpperCase() : null,
        country: country.trim() || null,
        sector: sector.trim() || null,
        industry: industry.trim() || null,
        description: description.trim() || null,
        my_call: myCall || null,
        my_thesis: myThesis.trim() || null,
        conviction_tier: convictionTier || null,
        risk_level: riskLevel || null,
        exit_rule: exitRule.trim() || null,
        notes: notes.trim() || null,
        is_active: isActive ? 1 : 0,
        ...(assetClass === 'etf' ? { sector_weights: sectorWeightsPayload } : {})
      };

      const res = await updateCarteraAsset(asset.id, payload);
      setSaving(false);

      if (res.success) {
        onSaved?.();
        onClose();
      } else {
        setError(res.error || 'Error al guardar el activo.');
      }
    } catch (err) {
      setSaving(false);
      setError(err.message || 'Error de conexión.');
    }
  };

  const currentPrice = assetData.price || primaryListing?.price || null;
  const manualPrice = assetData.manual_price || null;
  const f = assetData.fundamentals || null;

  // Multi-source qualitative descriptions
  const yahooDescription = assetData.description_yahoo || assetData.description || f?.longBusinessSummary || null;

  // CEDEAR parity detection & calculation
  const candidateTickers = [
    assetData.ticker,
    primaryListing?.ticker,
    ...listings.map((l) => l.ticker)
  ].filter(Boolean);

  let detectedRatio = null;
  for (const t of candidateTickers) {
    const clean = t.replace(/\.BA$/i, '').toUpperCase();
    if (DEFAULT_CEDEAR_RATIOS[clean]) {
      detectedRatio = DEFAULT_CEDEAR_RATIOS[clean];
      break;
    }
  }
  if (!detectedRatio && (assetData.ratio_cedear || assetData.cedear_ratio)) {
    detectedRatio = {
      ratioCedear: Number(assetData.ratio_cedear || assetData.cedear_ratio),
      ratioUnderlying: Number(assetData.ratio_underlying || 1)
    };
  }

  const isCedear =
    assetClass === 'cedear' ||
    Boolean(detectedRatio) ||
    listings.some((l) => l.currency === 'ARS' || l.ticker?.toUpperCase().endsWith('.BA') || l.exchange === 'BCBA');

  const ratioCedear = detectedRatio?.ratioCedear || (isCedear ? 10 : null);
  const ratioUnderlying = detectedRatio?.ratioUnderlying || 1;

  const arsListing = listings.find(
    (l) => l.currency === 'ARS' || l.ticker?.toUpperCase().endsWith('.BA') || l.exchange === 'BCBA'
  );
  const usdListing = listings.find(
    (l) => l.currency === 'USD' && !l.ticker?.toUpperCase().endsWith('.BA') && l.exchange !== 'BCBA'
  );

  const cedearPriceArs =
    (arsListing?.price?.price != null ? Number(arsListing.price.price) : null) ||
    (currentPrice?.currency === 'ARS' && currentPrice?.price != null ? Number(currentPrice.price) : null) ||
    (manualPrice?.currency === 'ARS' && manualPrice?.price != null ? Number(manualPrice.price) : null);

  const underlyingPriceUsd =
    (usdListing?.price?.price != null ? Number(usdListing.price.price) : null) ||
    (currentPrice?.currency === 'USD' && currentPrice?.price != null ? Number(currentPrice.price) : null) ||
    (manualPrice?.currency === 'USD' && manualPrice?.price != null ? Number(manualPrice.price) : null);

  let theoreticalPriceArs = null;
  let implicitUsd = null;
  let parityPct = null;
  let spreadPct = null;

  if (ratioCedear && ratioCedear > 0 && ratioUnderlying > 0) {
    if (underlyingPriceUsd && underlyingPriceUsd > 0 && cclRate && cclRate > 0) {
      theoreticalPriceArs = (underlyingPriceUsd * cclRate * ratioUnderlying) / ratioCedear;
    }
    if (cedearPriceArs && cedearPriceArs > 0 && underlyingPriceUsd && underlyingPriceUsd > 0) {
      implicitUsd = (cedearPriceArs * ratioCedear) / (underlyingPriceUsd * ratioUnderlying);
    }
    if (cedearPriceArs && theoreticalPriceArs && theoreticalPriceArs > 0) {
      parityPct = (cedearPriceArs / theoreticalPriceArs) * 100;
    }
    if (implicitUsd && cclRate && cclRate > 0) {
      spreadPct = ((implicitUsd - cclRate) / cclRate) * 100;
    }
  }

  return (
    <ModalShell title="Editar activo" onClose={onClose} maxWidth="max-w-2xl">
      <form noValidate onSubmit={handleSubmit} className="space-y-4">
        {error && <ErrorBox message={error} />}

        {/* Barra superior de pestañas y Deep Dive */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-800">
          <SegmentedControl
            options={[
              { value: 'general', label: 'General' },
              { value: 'profile', label: 'Perfil' },
              { value: 'market', label: 'Mercado' },
              { value: 'ia', label: 'IA' },
              { value: 'listings', label: `Cotizaciones (${listings.length})` }
            ]}
            value={activeTab}
            onChange={setActiveTab}
          />

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleRepairMetadata}
              disabled={repairLoading || deepDiveLoading}
              className={`${secondaryButtonClass} text-xs font-medium text-emerald-300 hover:text-emerald-200 hover:border-emerald-500/40`}
              title="Re-sincronizar bolsa, símbolo proveedor, sector, país, pesos ETF y cotización con Yahoo Finance"
            >
              {repairLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5 inline" />
              ) : (
                <RotateCcw className="w-3.5 h-3.5 mr-1.5 inline text-emerald-400" />
              )}
              Reparar ficha
            </button>

            <button
              type="button"
              onClick={handleDeepDive}
              disabled={deepDiveLoading || repairLoading}
              className={`${secondaryButtonClass} text-xs font-medium text-sky-300 hover:text-sky-200 hover:border-sky-500/40`}
              title="Obtener resumen cualitativo de Yahoo Finance y encolar balances contables"
            >
              {deepDiveLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5 inline" />
              ) : (
                <Layers className="w-3.5 h-3.5 mr-1.5 inline text-sky-400" />
              )}
              Investigación exhaustiva
            </button>
          </div>
        </div>

        {/* Feedback de Deep Dive */}
        {deepDiveFeedback && (
          <div
            className={`rounded-xl p-3 text-xs flex items-center justify-between gap-2 ${
              deepDiveFeedback.type === 'success'
                ? 'bg-emerald-500/10 border border-emerald-500/30 text-emerald-300'
                : 'bg-rose-500/10 border border-rose-500/30 text-rose-300'
            }`}
          >
            <div className="flex items-center gap-2">
              {deepDiveFeedback.type === 'success' ? (
                <Check className="w-4 h-4 shrink-0 text-emerald-400" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400" />
              )}
              <span>{deepDiveFeedback.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setDeepDiveFeedback(null)}
              className="text-slate-400 hover:text-white"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Badge de balances encolados (cupo diario alcanzado) */}
        {queueStatus?.isPaused && (
          <div className="bg-amber-500/10 border border-amber-500/30 text-amber-300 rounded-xl p-3 text-xs flex items-center gap-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400" />
            <div className="flex-1">
              <p className="font-medium">
                Balances encolados (cupo diario alcanzado). Se calculará automáticamente mañana.
              </p>
              {queueStatus.callsLast24h != null && (
                <p className="text-[11px] text-amber-400/80 mt-0.5">
                  Consultas últimas 24h: {queueStatus.callsLast24h} / {queueStatus.dailyBudget || 25} · Pendientes en cola: {queueStatus.pendingCount || 0}
                </p>
              )}
            </div>
          </div>
        )}

        {/* Pestaña General */}
        <div className={activeTab === 'general' ? 'space-y-4' : 'hidden'}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">

          <Field label="Nombre del activo">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={inputClass}
              maxLength={120}
              required
            />
          </Field>

          <Field label="Clase de activo">
            <select
              value={assetClass}
              onChange={(e) => setAssetClass(e.target.value)}
              className={inputClass}
              required
            >
              {ASSET_CLASSES.map((cls) => (
                <option key={cls.value} value={cls.value}>
                  {cls.label}
                </option>
              ))}
            </select>
          </Field>

          <Field label="Bloque / Categoría">
            <select
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className={inputClass}
            >
              <option value="">Sin categoría</option>
              {categories
                .filter((c) => !c.parent_id)
                .map((parent) => {
                  const kids = categories.filter((ch) => ch.parent_id === parent.id);
                  return (
                    <React.Fragment key={parent.id}>
                      <option value={parent.id}>{parent.name}</option>
                      {kids.map((ch) => (
                        <option key={ch.id} value={ch.id}>
                          &nbsp;&nbsp;↳ {parent.name} · {ch.name}
                        </option>
                      ))}
                    </React.Fragment>
                  );
                })}
            </select>
          </Field>

          <Field label="ISIN" hint="Código de 12 caracteres">
            <input
              type="text"
              value={isin}
              onChange={(e) => setIsin(e.target.value.toUpperCase())}
              className={`${inputClass} font-mono`}
              placeholder="US0378331005"
              maxLength={12}
            />
          </Field>

          <Field label="País">
            <input
              type="text"
              value={country}
              onChange={(e) => setCountry(e.target.value)}
              className={inputClass}
              maxLength={80}
            />
          </Field>

          <Field label="Sector">
            <input
              type="text"
              value={sector}
              onChange={(e) => setSector(e.target.value)}
              className={inputClass}
              maxLength={80}
            />
          </Field>

          <Field label="Industria">
            <input
              type="text"
              value={industry}
              onChange={(e) => setIndustry(e.target.value)}
              className={inputClass}
              maxLength={80}
            />
          </Field>

          {assetClass === 'cedear' && (
            <div className="sm:col-span-2 rounded-xl border border-slate-800 bg-slate-900/60 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <span className="text-xs font-semibold text-slate-200">
                    Ratio CEDEAR y subyacente USD
                  </span>
                  <p className="text-[11px] text-slate-400">
                    Permite heredar fundamentales y valuación DCF desde el subyacente en USD.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleSaveCedearRatio}
                  disabled={savingCedearRatio}
                  className={`${secondaryButtonClass} text-xs`}
                >
                  {savingCedearRatio ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                  Guardar ratio
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <Field label="Ticker subyacente">
                  <input
                    type="text"
                    value={cedearUnderlyingInput}
                    onChange={(e) => setCedearUnderlyingInput(e.target.value.toUpperCase())}
                    className={`${inputClass} font-mono`}
                    placeholder="AAPL"
                  />
                </Field>
                <Field label="Ratio CEDEARs">
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={cedearRatioNumInput}
                    onChange={(e) => setCedearRatioNumInput(e.target.value)}
                    className={`${inputClass} font-mono`}
                    placeholder="10"
                  />
                </Field>
                <Field label="Subyacente">
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={cedearRatioDenInput}
                    onChange={(e) => setCedearRatioDenInput(e.target.value)}
                    className={`${inputClass} font-mono`}
                    placeholder="1"
                  />
                </Field>
              </div>
              {assetData.fundamentals?.cedear_valuation && (
                <div className="text-[11px] text-emerald-300 bg-emerald-950/40 border border-emerald-800/40 rounded-lg px-2.5 py-1.5 flex flex-wrap items-center gap-3">
                  <span>
                    Fair Value {assetData.fundamentals.cedear_valuation.underlying_ticker}:{' '}
                    <strong className="font-mono">
                      {formatMoney(assetData.fundamentals.cedear_valuation.underlying_fair_value_usd, 'USD')}
                    </strong>
                  </span>
                  {assetData.fundamentals.cedear_valuation.cedear_fair_value_ars != null && (
                    <span>
                      Equivalente CEDEAR:{' '}
                      <strong className="font-mono">
                        {formatMoney(assetData.fundamentals.cedear_valuation.cedear_fair_value_ars, 'ARS')}
                      </strong>
                    </span>
                  )}
                </div>
              )}
            </div>
          )}

          {assetClass === 'etf' && (
            <div className="sm:col-span-2 rounded-xl border border-slate-800 bg-slate-900/60 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <span className="text-xs font-semibold text-slate-200">
                    % sectorial del ETF (Look-through opcional)
                  </span>
                  <p className="text-[11px] text-slate-400">
                    Se suma a tus acciones directas para estimar exposición sectorial real en Estrategia.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSectorWeightsRows((prev) => [...prev, { sector: '', pct: '' }])}
                  className="text-xs px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-emerald-300 border border-slate-700 transition"
                >
                  + Agregar sector
                </button>
              </div>
              {sectorWeightsRows.length > 0 && (
                <div className="space-y-1.5">
                  {sectorWeightsRows.map((row, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <input
                        type="text"
                        value={row.sector}
                        onChange={(e) =>
                          setSectorWeightsRows((prev) =>
                            prev.map((r, i) => (i === idx ? { ...r, sector: e.target.value } : r))
                          )
                        }
                        className={`${inputClass} text-xs py-1.5 flex-1 min-w-0`}
                        placeholder="Ej. Technology, Financials..."
                        maxLength={80}
                      />
                      <input
                        type="text"
                        inputMode="decimal"
                        value={row.pct}
                        onChange={(e) =>
                          setSectorWeightsRows((prev) =>
                            prev.map((r, i) => (i === idx ? { ...r, pct: e.target.value } : r))
                          )
                        }
                        className={`${inputClass} text-xs py-1.5 !w-24 shrink-0 text-right font-mono`}
                        placeholder="25"
                      />
                      <span className="text-xs text-slate-500">%</span>
                      <button
                        type="button"
                        onClick={() => setSectorWeightsRows((prev) => prev.filter((_, i) => i !== idx))}
                        className="p-1 text-slate-500 hover:text-rose-400"
                        title="Quitar fila"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                  <div className="text-[11px] font-mono text-slate-400 text-right">
                    Suma:{' '}
                    {sectorWeightsRows
                      .reduce((acc, r) => acc + (Number(normalizeDecimalInput(r.pct)) || 0), 0)
                      .toFixed(1)}
                    %
                  </div>
                </div>
              )}
            </div>
          )}

          <Field label="Call propio">
            <div className="space-y-1">
              <select
                value={myCall}
                onChange={(e) => setMyCall(e.target.value)}
                className={inputClass}
              >
                <option value="">Sin call</option>
                {CALLS.map((call) => (
                  <option key={call.value} value={call.value}>
                    {call.label}
                  </option>
                ))}
              </select>
              {asset.my_call_updated_at && (
                <span className="block text-[11px] text-slate-500">
                  Actualizado el {formatDate(asset.my_call_updated_at.slice(0, 10))}
                </span>
              )}
            </div>
          </Field>

          <Field label="Nivel de convicción" hint="Ortogonal a Tu Call">
            <select
              value={convictionTier}
              onChange={(e) => setConvictionTier(e.target.value)}
              className={inputClass}
            >
              <option value="">Sin definir</option>
              {CONVICTION_TIERS.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </Field>

          <Field
            label="Nivel de riesgo"
            hint="Dejalo en heredar para usar el default del bloque"
          >
            {(() => {
              const selCat = categories.find((c) => String(c.id) === String(categoryId)) || null;
              const parentCat = selCat?.parent_id
                ? categories.find((c) => c.id === selCat.parent_id) || null
                : null;
              const inheritedCode = selCat?.default_risk_level || parentCat?.default_risk_level || null;
              const inheritedLabel = inheritedCode
                ? (riskLevelMeta(inheritedCode)?.label || inheritedCode)
                : 'Sin clasificar';
              return (
                <select
                  value={riskLevel}
                  onChange={(e) => setRiskLevel(e.target.value)}
                  className={inputClass}
                >
                  <option value="">Heredar del bloque ({inheritedLabel})</option>
                  {RISK_LEVELS.map((rl) => (
                    <option key={rl.value} value={rl.value}>
                      {rl.label} (override propio)
                    </option>
                  ))}
                </select>
              );
            })()}
          </Field>

          <div className="sm:col-span-2">
            <Field label="Regla de salida / recorte" hint="Criterio objetivo para reducir o cerrar la posición">
              <input
                type="text"
                value={exitRule}
                onChange={(e) => setExitRule(e.target.value)}
                className={inputClass}
                placeholder="Ej. Recortar si supera 15% de cartera o si el ROIC cae por debajo del 18%"
                maxLength={1000}
              />
            </Field>
          </div>

          <div className="sm:col-span-2">
            <Field label="Descripción de la empresa / activo">
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className={`${inputClass} resize-y min-h-[60px]`}
                rows={2}
                maxLength={2000}
              />
            </Field>
          </div>

          <div className="sm:col-span-2">
            <Field label="Tesis propia">
              <textarea
                value={myThesis}
                onChange={(e) => setMyThesis(e.target.value)}
                className={`${inputClass} resize-y min-h-[80px]`}
                placeholder="Argumentos de inversión, catalizadores y riesgos..."
                rows={3}
                maxLength={4000}
              />
            </Field>
          </div>

          <div className="sm:col-span-2">
            <Field label="Notas">
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className={`${inputClass} resize-y min-h-[50px]`}
                placeholder="Notas u observaciones breves..."
                rows={2}
                maxLength={500}
              />
            </Field>
          </div>

          <div className="sm:col-span-2">
            <label className="flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="rounded border-slate-700 bg-slate-800 text-emerald-500 focus:ring-emerald-500/50"
              />
              <span className="text-xs font-medium text-slate-200">Activo (visible en operaciones)</span>
            </label>
          </div>
        </div>
      </div>

        {/* Pestaña: Perfil / Descripción */}
        <div className={activeTab === 'profile' ? 'space-y-4' : 'hidden'}>
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h4 className="text-xs font-semibold text-slate-300 uppercase tracking-wider">
                  Perfil del activo
                </h4>
                <p className="text-[11px] text-slate-400">
                  Resumen de la compañía obtenido automáticamente y descripción manual propia.
                </p>
              </div>
              <span className="text-[11px] text-slate-400 font-mono bg-slate-800/80 px-2 py-0.5 rounded border border-slate-700/60">
                {primaryListing?.ticker || assetData.ticker || ''}
              </span>
            </div>

            {/* 1. Fuente: Yahoo Finance (Automático) */}
            <div className="bg-slate-950/50 border border-slate-800 rounded-xl p-4 space-y-2.5">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 text-[10px] font-semibold tracking-wide uppercase bg-sky-500/10 text-sky-400 border border-sky-500/20 rounded">
                    Yahoo Finance
                  </span>
                  <span className="text-[11px] text-slate-400">Perfil automático</span>
                </div>
                {yahooDescription && (
                  <button
                    type="button"
                    onClick={() => handleCopyToManual(yahooDescription, 'yahoo')}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-sky-400 hover:text-sky-300 bg-sky-950/40 hover:bg-sky-900/40 border border-sky-800/60 rounded-lg transition-colors"
                  >
                    {copiedSource === 'yahoo' ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                        <span className="text-emerald-400 font-semibold">¡Copiado!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copiar a descripción manual</span>
                      </>
                    )}
                  </button>
                )}
              </div>

              {yahooDescription ? (
                <p className="text-xs text-slate-200 leading-relaxed whitespace-pre-line max-h-56 overflow-y-auto pr-1">
                  {yahooDescription}
                </p>
              ) : (
                <div className="bg-slate-900/30 border border-dashed border-slate-800/80 rounded-lg p-3.5 text-center space-y-1">
                  <p className="text-xs text-slate-400">
                    Todavía no hay descripción cualitativa registrada desde Yahoo Finance.
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Se obtiene automáticamente al crear el activo o al presionar <span className="text-sky-300 font-medium">"Investigación exhaustiva"</span>.
                  </p>
                </div>
              )}
            </div>

            {/* 2. Descripción Manual / Personalizada */}
            <Field label="Descripción manual / notas de síntesis">
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className={`${inputClass} resize-y min-h-[90px]`}
                rows={3}
                maxLength={4000}
                placeholder="Podés redactar o ajustar tu propia descripción del negocio a partir del perfil automático..."
              />
            </Field>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 text-xs">
              <div className="bg-slate-900/60 p-2 rounded-lg border border-slate-800/60">
                <span className="text-[11px] text-slate-400 block truncate">Sector</span>
                <span className="font-semibold text-slate-200 block truncate mt-0.5">{sector || '—'}</span>
              </div>
              <div className="bg-slate-900/60 p-2 rounded-lg border border-slate-800/60">
                <span className="text-[11px] text-slate-400 block truncate">Industria</span>
                <span className="font-semibold text-slate-200 block truncate mt-0.5">{industry || '—'}</span>
              </div>
              <div className="bg-slate-900/60 p-2 rounded-lg border border-slate-800/60">
                <span className="text-[11px] text-slate-400 block truncate">País</span>
                <span className="font-semibold text-slate-200 block truncate mt-0.5">{country || '—'}</span>
              </div>
              <div className="bg-slate-900/60 p-2 rounded-lg border border-slate-800/60">
                <span className="text-[11px] text-slate-400 block truncate">ISIN</span>
                <span className="font-semibold text-slate-200 font-mono block truncate mt-0.5">{isin || '—'}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Pestaña: Mercado */}
        <div className={activeTab === 'market' ? 'space-y-4' : 'hidden'}>
          {/* Soporte para CEDEARs: Paridad & Spread */}
          {isCedear && (
            <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-2.5">
                <div className="flex items-center gap-2">
                  <h4 className="text-xs font-semibold text-slate-300 uppercase tracking-wider">
                    Paridad y Ratios de CEDEAR
                  </h4>
                  <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full bg-indigo-500/10 text-indigo-400 border border-indigo-500/30">
                    Ratio {ratioCedear}:{ratioUnderlying}
                  </span>
                  {parityPct != null && (
                    <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700">
                      Paridad {formatPct(parityPct, { signed: false, decimals: 1 })}
                    </span>
                  )}
                </div>
                {cclRate && (
                  <span className="text-[11px] text-slate-400 font-mono">
                    CCL ref: {formatMoney(cclRate, 'ARS')}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="bg-slate-900/70 p-2.5 rounded-lg border border-slate-800/80">
                  <span className="text-[11px] text-slate-400 block truncate">Cotización ARS</span>
                  <span className="text-xs font-bold text-white font-mono mt-0.5 block truncate">
                    {cedearPriceArs ? formatMoney(cedearPriceArs, 'ARS') : '—'}
                  </span>
                </div>

                <div className="bg-slate-900/70 p-2.5 rounded-lg border border-slate-800/80">
                  <span className="text-[11px] text-slate-400 block truncate">Precio Teórico ARS</span>
                  <span className="text-xs font-semibold text-slate-200 font-mono mt-0.5 block truncate">
                    {theoreticalPriceArs != null ? formatMoney(theoreticalPriceArs, 'ARS') : '—'}
                  </span>
                </div>

                <div className="bg-slate-900/70 p-2.5 rounded-lg border border-slate-800/80">
                  <span className="text-[11px] text-slate-400 block truncate">Dólar Implícito</span>
                  <span className="text-xs font-bold text-amber-300 font-mono mt-0.5 block truncate">
                    {implicitUsd != null ? `${formatMoney(implicitUsd, 'ARS')}` : '—'}
                  </span>
                </div>

                <div className="bg-slate-900/70 p-2.5 rounded-lg border border-slate-800/80">
                  <span className="text-[11px] text-slate-400 block truncate">Spread vs CCL</span>
                  <span
                    className={`text-xs font-bold font-mono mt-0.5 block truncate ${
                      spreadPct == null
                        ? 'text-slate-400'
                        : Math.abs(spreadPct) < 0.5
                        ? 'text-emerald-400'
                        : spreadPct > 0
                        ? 'text-amber-400'
                        : 'text-sky-400'
                    }`}
                  >
                    {spreadPct != null ? formatPct(spreadPct, { signed: true, decimals: 2 }) : '—'}
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Sección Datos de mercado */}
          <div className="pt-2">
            <div className="bg-slate-950/40 border border-slate-800 rounded-xl p-4 space-y-4">
              {/* Encabezado: Precio actual */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-3">
              <div>
                <h4 className="text-xs font-semibold text-slate-300 uppercase tracking-wider">
                  Datos de mercado
                </h4>
                <div className="flex items-center gap-2 mt-1">
                  {currentPrice ? (
                    <>
                      <span className="text-lg font-bold text-white font-mono">
                        {formatMoney(currentPrice.price, currentPrice.currency, {
                          maxDecimals: currentPrice.price < 1 ? 6 : 2
                        })}
                      </span>
                      <span className="text-xs text-slate-400">
                        · {PRICE_SOURCE_LABELS[currentPrice.source] || currentPrice.source}
                        {currentPrice.as_of ? ` (${formatDate(currentPrice.as_of.slice(0, 10))})` : ''}
                        {currentPrice.fetched_at ? ` · ${ageLabel(currentPrice.fetched_at)}` : ''}
                      </span>
                    </>
                  ) : (
                    <span className="text-xs text-slate-400">Sin precio</span>
                  )}
                </div>
              </div>
            </div>

            {/* Carga de precio manual */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-medium text-slate-300">
                  Precio manual {primaryListing ? `(${primaryListing.ticker})` : ''}
                </label>
                {manualPrice && (
                  <div className="flex items-center gap-2 text-xs">
                    <span className="text-amber-300 font-mono">
                      Manual: {formatMoney(manualPrice.price, manualPrice.currency, {
                        maxDecimals: manualPrice.price < 1 ? 6 : 2
                      })}
                      {manualPrice.as_of ? ` del ${formatDate(manualPrice.as_of.slice(0, 10))}` : ''}
                    </span>
                    <button
                      type="button"
                      onClick={handleDeleteManualPrice}
                      disabled={savingManualPrice}
                      className="text-rose-400 hover:text-rose-300 text-xs font-semibold underline underline-offset-2 transition disabled:opacity-40"
                    >
                      Quitar precio manual
                    </button>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                <div className="flex-1 min-w-[120px]">
                  <input
                    type="text"
                    inputMode="decimal"
                    placeholder="0.00"
                    value={manualPriceInput}
                    onChange={(e) => setManualPriceInput(e.target.value)}
                    className={`${inputClass} font-mono text-sm`}
                    disabled={savingManualPrice || !primaryListing}
                  />
                </div>
                <div className="w-full sm:w-40">
                  <input
                    type="date"
                    value={manualDateInput}
                    onChange={(e) => setManualDateInput(e.target.value)}
                    className={`${inputClass} text-xs`}
                    disabled={savingManualPrice || !primaryListing}
                  />
                </div>
                <button
                  type="button"
                  onClick={handleSaveManualPrice}
                  disabled={savingManualPrice || !manualPriceInput.trim() || !primaryListing}
                  className={`${secondaryButtonClass} whitespace-nowrap text-xs`}
                >
                  {savingManualPrice ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin mr-1 inline" />
                  ) : null}
                  Guardar precio manual
                </button>
              </div>
              {manualPriceError && <ErrorBox message={manualPriceError} />}
            </div>

            {/* Fundamentales o aviso de pendientes */}
            {f ? (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 pt-2 border-t border-slate-800/80">
                  <div className="bg-slate-900/60 p-2 rounded-lg border border-slate-800/60">
                    <div className="text-[11px] text-slate-400 truncate">PE forward</div>
                    <div className="text-xs font-semibold text-slate-200 font-mono mt-0.5 truncate">
                      {formatDecimal(f.pe_forward, 1)}
                    </div>
                  </div>
                  <div className="bg-slate-900/60 p-2 rounded-lg border border-slate-800/60">
                    <div className="text-[11px] text-slate-400 truncate">PE trailing</div>
                    <div className="text-xs font-semibold text-slate-200 font-mono mt-0.5 truncate">
                      {formatDecimal(f.pe_trailing, 1)}
                    </div>
                  </div>
                  <div className="bg-slate-900/60 p-2 rounded-lg border border-slate-800/60">
                    <div className="text-[11px] text-slate-400 truncate">PEG</div>
                    <div className="text-xs font-semibold text-slate-200 font-mono mt-0.5 truncate">
                      {formatDecimal(f.peg, 2)}
                    </div>
                  </div>
                  <div className="bg-slate-900/60 p-2 rounded-lg border border-slate-800/60">
                    <div className="text-[11px] text-slate-400 truncate">EV/EBITDA</div>
                    <div className="text-xs font-semibold text-slate-200 font-mono mt-0.5 truncate">
                      {formatDecimal(f.ev_to_ebitda, 1)}
                    </div>
                  </div>
                  <div className="bg-slate-900/60 p-2 rounded-lg border border-slate-800/60">
                    <div className="text-[11px] text-slate-400 truncate">ROE</div>
                    <div className="text-xs font-semibold text-slate-200 font-mono mt-0.5 truncate">
                      {f.roe != null ? formatPct(f.roe * 100, { signed: false, decimals: 1 }) : '—'}
                    </div>
                  </div>
                  <div className="bg-slate-900/60 p-2 rounded-lg border border-slate-800/60">
                    <div className="text-[11px] text-slate-400 truncate">ROIC</div>
                    <div className="text-xs font-semibold text-slate-200 font-mono mt-0.5 truncate">
                      {f.roic != null ? formatPct(f.roic * 100, { signed: false, decimals: 1 }) : '—'}
                    </div>
                  </div>
                  <div className="bg-slate-900/60 p-2 rounded-lg border border-slate-800/60">
                    <div className="text-[11px] text-slate-400 truncate">Margen bruto</div>
                    <div className="text-xs font-semibold text-slate-200 font-mono mt-0.5 truncate">
                      {f.gross_margin != null
                        ? formatPct(f.gross_margin * 100, { signed: false, decimals: 1 })
                        : '—'}
                    </div>
                  </div>
                  <div className="bg-slate-900/60 p-2 rounded-lg border border-slate-800/60">
                    <div className="text-[11px] text-slate-400 truncate">Margen operativo</div>
                    <div className="text-xs font-semibold text-slate-200 font-mono mt-0.5 truncate">
                      {f.operating_margin != null
                        ? formatPct(f.operating_margin * 100, { signed: false, decimals: 1 })
                        : '—'}
                    </div>
                  </div>
                  <div className="bg-slate-900/60 p-2 rounded-lg border border-slate-800/60">
                    <div className="text-[11px] text-slate-400 truncate">Margen neto</div>
                    <div className="text-xs font-semibold text-slate-200 font-mono mt-0.5 truncate">
                      {f.net_margin != null
                        ? formatPct(f.net_margin * 100, { signed: false, decimals: 1 })
                        : '—'}
                    </div>
                  </div>
                  <div className="bg-slate-900/60 p-2 rounded-lg border border-slate-800/60">
                    <div className="text-[11px] text-slate-400 truncate">FCF yield</div>
                    <div className="text-xs font-semibold text-slate-200 font-mono mt-0.5 truncate">
                      {f.fcf_yield != null
                        ? formatPct(f.fcf_yield * 100, { signed: false, decimals: 1 })
                        : '—'}
                    </div>
                  </div>
                  <div className="bg-slate-900/60 p-2 rounded-lg border border-slate-800/60">
                    <div className="text-[11px] text-slate-400 truncate">Deuda Neta / EBITDA</div>
                    <div className="text-xs font-semibold text-slate-200 font-mono mt-0.5 truncate">
                      {formatDecimal(f.net_debt_to_ebitda, 2)}
                    </div>
                  </div>
                  <div className="bg-slate-900/60 p-2 rounded-lg border border-slate-800/60">
                    <div className="text-[11px] text-slate-400 truncate">Recompra anual (Buyback)</div>
                    <div className="text-xs font-semibold text-slate-200 font-mono mt-0.5 truncate">
                      {f.buyback_yield != null
                        ? formatPct(f.buyback_yield * 100, { signed: true, decimals: 1 })
                        : '—'}
                    </div>
                  </div>
                  <div className="bg-slate-900/60 p-2 rounded-lg border border-slate-800/60">
                    <div className="text-[11px] text-slate-400 truncate">Dividend yield</div>
                    <div className="text-xs font-semibold text-slate-200 font-mono mt-0.5 truncate">
                      {f.dividend_yield != null
                        ? formatPct(f.dividend_yield * 100, { signed: false, decimals: 2 })
                        : '—'}
                    </div>
                  </div>
                  <div className="bg-slate-900/60 p-2 rounded-lg border border-slate-800/60">
                    <div className="text-[11px] text-slate-400 truncate">Rango 52 sem.</div>
                    <div className="text-xs font-semibold text-slate-200 font-mono mt-0.5 truncate">
                      {f.week_52_low && f.week_52_high
                        ? `${formatMoney(f.week_52_low, f.target_currency)} - ${formatMoney(
                            f.week_52_high,
                            f.target_currency
                          )}`
                        : '—'}
                    </div>
                  </div>
                  <div className="bg-slate-900/60 p-2 rounded-lg border border-slate-800/60">
                    <div className="text-[11px] text-slate-400 truncate">Precio objetivo</div>
                    <div className="text-xs font-semibold text-slate-200 font-mono mt-0.5 truncate">
                      {formatMoney(f.analyst_target, f.target_currency)}
                    </div>
                  </div>
                  <div className="bg-slate-900/60 p-2 rounded-lg border border-slate-800/60">
                    <div className="text-[11px] text-slate-400 truncate">Upside</div>
                    <div className="text-xs font-semibold text-slate-200 font-mono mt-0.5 truncate">
                      {f.upside != null ? formatPct(f.upside * 100, { signed: true, decimals: 1 }) : '—'}
                    </div>
                  </div>
                  <div className="bg-slate-900/60 p-2 rounded-lg border border-slate-800/60 sm:col-span-2">
                    <div className="text-[11px] text-slate-400 truncate">Market cap</div>
                    <div className="text-xs font-semibold text-slate-200 font-mono mt-0.5 truncate">
                      {formatMoney(f.market_cap, f.target_currency, { maxDecimals: 0 })}
                    </div>
                  </div>
                </div>

                {/* Sub-bloque Motor de Valuación DCF y Múltiplos */}
                {f.valuation && (
                  <div className="bg-slate-900/80 border border-slate-700/60 rounded-xl p-3 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-semibold text-slate-300 uppercase tracking-wider">
                          Valuación DCF & Múltiplos
                        </span>
                        {f.valuation.regime && (
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-indigo-500/10 text-indigo-300 border border-indigo-500/30">
                            {REGIME_LABELS[f.valuation.regime] || f.valuation.regime}
                          </span>
                        )}
                        {f.valuation.primary_lens && (
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
                            {LENS_LABELS[f.valuation.primary_lens]?.label || f.valuation.primary_lens}
                          </span>
                        )}
                      </div>
                      <span
                        className={`text-xs font-bold px-2 py-0.5 rounded-full bg-slate-800 border border-slate-700 ${valuationSignalClass(
                          f.valuation.signal
                        )}`}
                      >
                        {VALUATION_SIGNAL_LABELS[f.valuation.signal] || f.valuation.signal}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                      <div>
                        <span className="text-[11px] text-slate-400 block">Valor Justo Ponderado</span>
                        <span className="font-bold text-white font-mono">
                          {formatMoney(f.valuation.blended_fair_value, f.target_currency || 'USD')}
                        </span>
                      </div>

                      <div>
                        <span className="text-[11px] text-slate-400 block">Precio Justo Múltiplos</span>
                        <span className="font-semibold text-slate-200 font-mono">
                          {formatMoney(
                            f.valuation.multiples_model?.fair_value_multiples,
                            f.target_currency || 'USD'
                          )}
                        </span>
                      </div>

                      <div>
                        <span className="text-[11px] text-slate-400 block">DCF (Salida / Gordon)</span>
                        <span className="font-semibold text-slate-200 font-mono text-[11px]">
                          {formatMoney(
                            f.valuation.dcf_model?.dcf_intrinsic_exit_multiple,
                            f.target_currency || 'USD'
                          )}{' '}
                          /{' '}
                          {formatMoney(
                            f.valuation.dcf_model?.dcf_intrinsic_gordon,
                            f.target_currency || 'USD'
                          )}
                        </span>
                      </div>

                      <div>
                        <span className="text-[11px] text-slate-400 block">Margen de Seguridad (MoS)</span>
                        <span
                          className={`font-semibold font-mono ${
                            (f.valuation.margin_of_safety_pct || 0) >= 0
                              ? 'text-emerald-400'
                              : 'text-rose-400'
                          }`}
                        >
                          {formatPct(f.valuation.margin_of_safety_pct)}
                        </span>
                      </div>

                      <div>
                        <span className="text-[11px] text-slate-400 block">Zona de Compra (≤)</span>
                        <span className="font-semibold text-emerald-400 font-mono">
                          {formatMoney(f.valuation.entry_buy_zone_below, f.target_currency || 'USD')}
                        </span>
                      </div>

                      <div>
                        <span className="text-[11px] text-slate-400 block">WACC estimado</span>
                        <span className="font-semibold text-slate-200 font-mono">
                          {f.valuation.inputs?.wacc != null
                            ? formatPct(f.valuation.inputs.wacc * 100, {
                                signed: false,
                                decimals: 1
                              })
                            : '—'}
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                {/* Consenso de analistas */}
                <div className="pt-2 border-t border-slate-800/80 text-xs">
                  <span className="text-slate-400 block text-[11px] font-medium mb-1">
                    Consenso de analistas:
                  </span>
                  {f.recommendations ? (
                    <div className="text-slate-300 font-mono text-xs">
                      Compra fuerte{' '}
                      <span className="text-emerald-400 font-semibold">
                        {f.recommendations.strong_buy}
                      </span>{' '}
                      · Compra{' '}
                      <span className="text-emerald-300 font-semibold">{f.recommendations.buy}</span> ·{' '}
                      Mantener <span className="text-sky-300 font-semibold">{f.recommendations.hold}</span>{' '}
                      · Venta{' '}
                      <span className="text-amber-300 font-semibold">{f.recommendations.sell}</span> ·{' '}
                      Venta fuerte{' '}
                      <span className="text-rose-400 font-semibold">
                        {f.recommendations.strong_sell}
                      </span>
                    </div>
                  ) : (
                    <span className="text-slate-500 italic">Sin datos de analistas</span>
                  )}
                </div>

                {/* Pie de fuente */}
                <div className="text-xs text-slate-500 pt-1">
                  Fuente: Alpha Vantage · actualizado {ageLabel(f.overview_fetched_at)}
                  {f.statements_period ? ` · último balance ${formatDate(f.statements_period)}` : ''}
                </div>
              </>
            ) : (
              <div className="text-xs text-slate-500 pt-2 border-t border-slate-800/80">
                Todavía no hay fundamentales. Se completan solos en la próxima actualización (hasta 20 consultas por día).
              </div>
            )}
          </div>
        </div>
      </div>

        {/* Pestaña: IA (Auditoría de Inversión y DCF Estresado) */}
        <div className={activeTab === 'ia' ? 'space-y-4' : 'hidden'}>
          {llmError && <ErrorBox message={llmError} />}

          {!llmSuggestion ? (
            <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-6 text-center space-y-3">
              <div className="inline-flex items-center justify-center w-12 h-12 rounded-xl bg-sky-500/10 border border-sky-500/20 text-sky-400">
                <Layers className="w-6 h-6" />
              </div>
              <h4 className="text-sm font-semibold text-slate-200">
                Sin auditoría de IA aún para este activo
              </h4>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                Ejecutá un análisis de 3 pasadas: auditoría contable (SEC EDGAR / Yahoo), tesis de inversión,
                estrés de parámetros (crecimiento, WACC, horizonte CAP) y recomendación combinada.
              </p>
              <div className="pt-2">
                <button
                  type="button"
                  onClick={handleAnalyzeLlm}
                  disabled={llmLoading}
                  className={`${primaryButtonClass} text-xs flex items-center gap-2 mx-auto`}
                >
                  {llmLoading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Layers className="w-4 h-4" />
                  )}
                  {llmLoading ? 'Analizando en 3 pasadas...' : 'Analizar con IA'}
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Tarjeta de Recomendación y Metadatos */}
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
                  <div className="flex flex-wrap items-center gap-2">
                    {(() => {
                      const recKey =
                        llmSuggestion.final_recommendation || llmSuggestion.verdict;
                      const recInfo = COMBINED_RECOMMENDATION_LABELS[recKey] ||
                        LLM_VERDICT_LABELS[recKey] || {
                          label: recKey,
                          badgeClass: 'text-slate-300 bg-slate-800 border-slate-700'
                        };
                      return (
                        <span
                          className={`px-3 py-1 rounded-lg text-xs font-bold uppercase tracking-wider border ${
                            recInfo.badgeClass || 'text-slate-300 bg-slate-800 border-slate-700'
                          }`}
                        >
                          {recInfo.label}
                        </span>
                      );
                    })()}

                    {llmSuggestion.status === 'adopted_call' && (
                      <span className="text-[11px] font-semibold text-emerald-400 bg-emerald-950/80 border border-emerald-700/60 px-2 py-0.5 rounded-full flex items-center gap-1">
                        <Check className="w-3 h-3" />
                        Adoptada como Mi Call
                      </span>
                    )}

                    {llmSuggestion.status === 'dismissed' && (
                      <span className="text-[11px] font-semibold text-slate-400 bg-slate-900 border border-slate-800 px-2 py-0.5 rounded-full line-through">
                        Descartada
                      </span>
                    )}

                    {llmSuggestion.status === 'pending' && (
                      <span className="text-[11px] font-semibold text-amber-300 bg-amber-950/80 border border-amber-700/60 px-2 py-0.5 rounded-full">
                        Pendiente
                      </span>
                    )}
                  </div>

                  <div className="text-right text-[11px] text-slate-400 font-mono">
                    <span>
                      {llmSuggestion.provider} · {llmSuggestion.model}
                    </span>
                    {llmSuggestion.confidence != null && (
                      <span className="ml-2">
                        · Confianza {formatPct(llmSuggestion.confidence * 100, { decimals: 0 })}
                      </span>
                    )}
                  </div>
                </div>

                {/* Acciones del usuario */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="text-xs text-slate-400">
                    Horizonte CAP recomendado:{' '}
                    <strong className="text-slate-200 font-mono">
                      {llmSuggestion.cap_years || llmSuggestion.time_horizon_years || 5} años
                    </strong>
                  </div>

                  <div className="flex items-center gap-2">
                    {llmSuggestion.status !== 'adopted_call' && (
                      <button
                        type="button"
                        onClick={() => handleLlmDecision('adopt_call')}
                        disabled={decisionLoading}
                        className="px-3 py-1.5 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg transition flex items-center gap-1.5 disabled:opacity-50"
                        title="Fijar esta recomendación en tu Call del activo"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Adoptar como Mi Call
                      </button>
                    )}

                    {llmSuggestion.status !== 'dismissed' && (
                      <button
                        type="button"
                        onClick={() => handleLlmDecision('dismiss')}
                        disabled={decisionLoading}
                        className="px-3 py-1.5 text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg transition flex items-center gap-1.5 disabled:opacity-50"
                        title="Descartar esta sugerencia de IA"
                      >
                        <X className="w-3.5 h-3.5" />
                        Descartar
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={handleAnalyzeLlm}
                      disabled={llmLoading}
                      className="px-3 py-1.5 text-xs font-medium text-sky-300 hover:text-sky-200 bg-sky-950/60 border border-sky-800/60 rounded-lg transition flex items-center gap-1.5 disabled:opacity-50"
                    >
                      {llmLoading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <RotateCcw className="w-3.5 h-3.5" />
                      )}
                      Re-analizar
                    </button>
                  </div>
                </div>
              </div>

              {/* Tarjetas comparativas: Base vs Estresado */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {/* DCF Base (Pasada 1) */}
                <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-3.5 space-y-2">
                  <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                    <span className="text-xs font-semibold text-slate-300 uppercase tracking-wider">
                      DCF Base (Puro Cuantitativo)
                    </span>
                    <span className="text-[10px] text-slate-500">Pasada 1</span>
                  </div>
                  <div>
                    <span className="text-[11px] text-slate-400 block">Valor Intrínseco Base</span>
                    <span className="text-lg font-bold text-white font-mono">
                      {formatMoney(
                        llmSuggestion.base_intrinsic_value ||
                          f?.valuation?.dcf_model?.dcf_intrinsic_exit_multiple,
                        f?.target_currency || 'USD'
                      )}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs pt-1 border-t border-slate-800/60 font-mono">
                    <div>
                      <span className="text-[10px] text-slate-400 block font-sans">g 5 años</span>
                      <span className="text-slate-200">
                        {f?.valuation?.inputs?.growth_next_5y != null
                          ? formatPct(f.valuation.inputs.growth_next_5y * 100, { decimals: 1 })
                          : '—'}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 block font-sans">WACC Base</span>
                      <span className="text-slate-200">
                        {f?.valuation?.inputs?.wacc != null
                          ? formatPct(f.valuation.inputs.wacc * 100, { decimals: 1 })
                          : '—'}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 block font-sans">CAP Base</span>
                      <span className="text-slate-200">
                        {f?.valuation?.inputs?.cap_years || 5} años
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 block font-sans">MoS Base</span>
                      <span
                        className={`${
                          (f?.valuation?.margin_of_safety_pct || 0) >= 0
                            ? 'text-emerald-400'
                            : 'text-rose-400'
                        }`}
                      >
                        {formatPct(f?.valuation?.margin_of_safety_pct)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* DCF Estresado (Pasada 3) */}
                <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-3.5 space-y-2">
                  <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                    <span className="text-xs font-semibold text-slate-300 uppercase tracking-wider">
                      DCF Estresado (IA Auditada)
                    </span>
                    <span className="text-[10px] text-sky-400 font-semibold">Pasada 3</span>
                  </div>
                  <div>
                    <span className="text-[11px] text-slate-400 block">Valor Justo Estresado</span>
                    <div className="flex items-baseline gap-2">
                      <span className="text-lg font-bold text-sky-400 font-mono">
                        {formatMoney(
                          llmSuggestion.stressed_intrinsic_value,
                          f?.target_currency || 'USD'
                        )}
                      </span>
                      {currentPrice && llmSuggestion.stressed_intrinsic_value && (
                        <span
                          className={`text-xs font-mono font-semibold ${
                            llmSuggestion.stressed_intrinsic_value >= currentPrice.price
                              ? 'text-emerald-400'
                              : 'text-rose-400'
                          }`}
                        >
                          {formatPct(
                            ((llmSuggestion.stressed_intrinsic_value - currentPrice.price) /
                              currentPrice.price) *
                              100
                          )}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-xs pt-1 border-t border-slate-800/60 font-mono">
                    <div>
                      <span className="text-[10px] text-slate-400 block font-sans">Δ g 5a</span>
                      <span
                        className={`${
                          (llmSuggestion.delta_g5y_bps || 0) >= 0
                            ? 'text-emerald-400'
                            : 'text-rose-400'
                        }`}
                      >
                        {(llmSuggestion.delta_g5y_bps || 0) > 0 ? '+' : ''}
                        {llmSuggestion.delta_g5y_bps || 0} bps
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 block font-sans">Δ WACC</span>
                      <span
                        className={`${
                          (llmSuggestion.delta_wacc_bps || 0) > 0
                            ? 'text-rose-400'
                            : 'text-emerald-400'
                        }`}
                      >
                        {(llmSuggestion.delta_wacc_bps || 0) > 0 ? '+' : ''}
                        {llmSuggestion.delta_wacc_bps || 0} bps
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 block font-sans">CAP Final</span>
                      <span className="text-slate-200">
                        {llmSuggestion.cap_years || 5} años
                      </span>
                    </div>
                  </div>
                  {llmSuggestion.adjustment_rationale && (
                    <p className="text-[11px] text-slate-400 pt-1 border-t border-slate-800/60 italic leading-relaxed">
                      "{llmSuggestion.adjustment_rationale}"
                    </p>
                  )}
                </div>
              </div>

              {/* Reverse DCF (Expectativas de Mercado) */}
              {f?.valuation?.reverse_dcf && (
                <div className="bg-slate-900/50 border border-slate-800 rounded-2xl p-3.5 space-y-2">
                  <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                    <span className="text-xs font-semibold text-slate-300 uppercase tracking-wider">
                      Expectativas Implícitas del Mercado (Reverse DCF)
                    </span>
                    <span className="text-[10px] text-slate-500">Framework Mauboussin</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs font-mono">
                    <div className="bg-slate-950/60 p-2 rounded-xl border border-slate-800/60">
                      <span className="text-[10px] text-slate-400 block font-sans">
                        Crecimiento implícito 5a
                      </span>
                      <span className="text-sm font-bold text-white mt-0.5 block">
                        {formatPct(f.valuation.reverse_dcf.implied_growth_next_5y * 100, {
                          decimals: 1
                        })}
                      </span>
                    </div>
                    <div className="bg-slate-950/60 p-2 rounded-xl border border-slate-800/60">
                      <span className="text-[10px] text-slate-400 block font-sans">
                        Años ventaja competitiva (T)
                      </span>
                      <span className="text-sm font-bold text-white mt-0.5 block">
                        {formatDecimal(
                          f.valuation.reverse_dcf.implied_competitive_advantage_period_years,
                          1
                        )}{' '}
                        años
                      </span>
                    </div>
                    <div className="bg-slate-950/60 p-2 rounded-xl border border-slate-800/60">
                      <span className="text-[10px] text-slate-400 block font-sans">
                        Brecha de expectativas
                      </span>
                      <span
                        className={`text-sm font-bold mt-0.5 block ${
                          f.valuation.reverse_dcf.expectations_gap_pct > 0
                            ? 'text-amber-400'
                            : 'text-emerald-400'
                        }`}
                      >
                        {formatPct(f.valuation.reverse_dcf.expectations_gap_pct * 100, {
                          decimals: 1
                        })}
                      </span>
                    </div>
                  </div>
                  <div className="text-[11px] text-slate-400 pt-1 flex flex-wrap gap-x-4 gap-y-1">
                    <span>
                      Steady State:{' '}
                      <strong className="text-slate-200 font-mono">
                        {formatMoney(
                          f.valuation.reverse_dcf.steady_state_value,
                          f.target_currency || 'USD'
                        )}
                      </strong>
                    </span>
                    <span>
                      PVGO:{' '}
                      <strong className="text-slate-200 font-mono">
                        {formatMoney(f.valuation.reverse_dcf.pvgo, f.target_currency || 'USD')}
                      </strong>{' '}
                      ({formatPct(f.valuation.reverse_dcf.pvgo_pct_of_price * 100, { decimals: 1 })} del precio)
                    </span>
                  </div>
                </div>
              )}

              {/* Tesis Bull & Bear */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                <div className="bg-emerald-950/20 border border-emerald-900/40 rounded-2xl p-3.5 space-y-1.5">
                  <span className="text-[11px] font-bold text-emerald-400 uppercase tracking-wider block">
                    Tesis Bull (Catalizadores)
                  </span>
                  <p className="text-slate-300 leading-relaxed text-xs">
                    {llmSuggestion.bull_case || llmSuggestion.bull_thesis || '—'}
                  </p>
                </div>

                <div className="bg-rose-950/20 border border-rose-900/40 rounded-2xl p-3.5 space-y-1.5">
                  <span className="text-[11px] font-bold text-rose-400 uppercase tracking-wider block">
                    Antítesis Bear (Riesgos)
                  </span>
                  <p className="text-slate-300 leading-relaxed text-xs">
                    {llmSuggestion.bear_case || llmSuggestion.bear_thesis || '—'}
                  </p>
                </div>
              </div>

              {/* 3 Riesgos de Ruina / Cisnes Negros */}
              <div className="bg-slate-900/70 border border-amber-900/40 rounded-2xl p-3.5 space-y-2">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                  <span className="text-xs font-semibold text-amber-300 uppercase tracking-wider">
                    3 Riesgos de Ruina / Cisnes Negros Identificados
                  </span>
                </div>
                {(() => {
                  let risks = [];
                  if (Array.isArray(llmSuggestion.riesgos_ruina_json)) {
                    risks = llmSuggestion.riesgos_ruina_json;
                  } else if (typeof llmSuggestion.riesgos_ruina_json === 'string') {
                    try {
                      risks = JSON.parse(llmSuggestion.riesgos_ruina_json);
                    } catch {
                      risks = [llmSuggestion.riesgos_ruina_json];
                    }
                  } else if (Array.isArray(llmSuggestion.risks_json)) {
                    risks = llmSuggestion.risks_json;
                  }
                  if (!risks.length) {
                    return (
                      <p className="text-xs text-slate-500 italic">
                        No se registraron riesgos de ruina en este análisis.
                      </p>
                    );
                  }
                  return (
                    <ul className="space-y-1.5 text-xs text-slate-300">
                      {risks.map((r, i) => (
                        <li key={i} className="flex items-start gap-2">
                          <span className="text-amber-400 font-bold shrink-0">•</span>
                          <span className="leading-relaxed">
                            {typeof r === 'string' ? r : JSON.stringify(r)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  );
                })()}
              </div>

              {/* Auditoría de Razonamiento (<think>) */}
              {llmSuggestion.reasoning_audit && (
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => setShowReasoning(!showReasoning)}
                    className="flex items-center gap-1.5 text-xs text-slate-400 hover:text-slate-200 transition font-medium"
                  >
                    {showReasoning ? (
                      <ChevronDown className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5" />
                    )}
                    Auditoría de razonamiento del modelo (&lt;think&gt;)
                  </button>
                  {showReasoning && (
                    <pre className="mt-2 p-3 bg-slate-950 border border-slate-800 rounded-xl text-[11px] font-mono text-slate-400 whitespace-pre-wrap max-h-60 overflow-y-auto leading-relaxed">
                      {llmSuggestion.reasoning_audit}
                    </pre>
                  )}
                </div>
              )}

              {/* Disclaimer */}
              <div className="pt-2 border-t border-slate-800/80 flex items-center gap-2 text-[11px] text-slate-500 italic">
                <Info className="w-4 h-4 shrink-0 text-slate-600" />
                <span>{LLM_DISCLAIMER}</span>
              </div>
            </div>
          )}
        </div>

        {/* Pestaña: Cotizaciones */}
        <div className={activeTab === 'listings' ? 'space-y-4' : 'hidden'}>
          <div className="space-y-2">
            <h4 className="text-xs font-semibold text-slate-300 uppercase tracking-wider">
              Cotizaciones ({listings.length})
            </h4>

          <div className="space-y-1.5">
            {listings.map((l) => (
              <div
                key={l.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 bg-slate-800/40 rounded-xl border border-slate-700/50"
              >
                <div className="flex items-center gap-2">
                  <span className="font-bold text-white text-sm font-mono">{l.ticker}</span>
                  <span className="text-[10px] font-semibold tracking-wider px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700">
                    {isValidExchange(l.exchange) ? l.exchange : (l.exchange || 'US')}
                  </span>
                  <span className="text-xs text-slate-400">· {l.currency}</span>
                  {Boolean(l.is_primary) && (
                    <span className="text-[10px] font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 px-2 py-0.5 rounded-full">
                      Principal
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                    <span className="text-[11px] text-slate-400">Plataforma:</span>
                    <select
                      value={l.default_account_id ?? ''}
                      onChange={(e) => handleDefaultAccountChange(l.id, e.target.value)}
                      className="bg-slate-900 border border-slate-700 text-slate-200 text-xs rounded-lg px-2 py-1 focus:outline-none focus:border-indigo-500"
                    >
                      <option value="">Libre (cualquiera)</option>
                      {brokerAccounts.map((acc) => (
                        <option key={acc.id} value={acc.id}>
                          {acc.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  {listings.length > 1 && !l.is_primary && (
                    <button
                      type="button"
                      onClick={() => handleDeleteListing(l.id)}
                      disabled={deletingListingId === l.id}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-slate-700/60 transition disabled:opacity-40"
                      title="Eliminar cotización"
                    >
                      {deletingListingId === l.id ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Trash2 className="w-4 h-4" />
                      )}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

        {/* Botones de acción */}
        <div className="flex items-center justify-between pt-4 border-t border-slate-800">
          <button
            type="button"
            onClick={handleDeleteAsset}
            disabled={deleting || saving}
            className="inline-flex items-center gap-1.5 bg-rose-600/20 hover:bg-rose-600 text-rose-300 hover:text-white border border-rose-500/30 rounded-xl px-3.5 py-2 text-xs font-semibold transition disabled:opacity-50"
          >
            {deleting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
            Eliminar activo
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className={secondaryButtonClass}
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving || deleting || !name.trim()}
              className={primaryButtonClass}
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
              Guardar
            </button>
          </div>
        </div>
      </form>
    </ModalShell>
  );
}
