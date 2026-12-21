import React, { useState, useEffect } from 'react';
import { Loader2, Layers, Check, Info } from 'lucide-react';
import {
  ModalShell,
  Field,
  inputClass,
  primaryButtonClass,
  secondaryButtonClass,
  ErrorBox,
  WarningBox
} from '../../common/ui';
import {
  CARTERA_CURRENCIES,
  ASSET_CLASSES,
  COMMON_EXCHANGES,
  assetClassLabel,
  isTradeableCurrency
} from '../labels';
import { formatMoney } from '../../../utils/format';
import {
  searchCarteraSymbols,
  searchCarteraSymbolsAi,
  createCarteraAsset,
  fetchAccounts,
  fetchCedearRatios
} from '../../../services/api';

const selectClass = inputClass;

const isIsinFormat = (str) => typeof str === 'string' && /^[A-Z]{2}[A-Z0-9]{9}[0-9]$/i.test(str.trim());

function getExchangeBadgeClass(ex) {
  const e = (ex || '').toUpperCase();
  if (['LSE', 'SIX', 'XETRA'].includes(e)) {
    return 'bg-amber-950/60 text-amber-300 border border-amber-800/60';
  }
  if (['US', 'NASDAQ', 'NYSE'].includes(e)) {
    return 'bg-sky-950/60 text-sky-300 border border-sky-800/60';
  }
  if (['BCBA', 'BYMA'].includes(e)) {
    return 'bg-emerald-950/60 text-emerald-300 border border-emerald-800/60';
  }
  return 'bg-slate-800 text-slate-300 border border-slate-700';
}

export default function AssetSearchModal({ isOpen = true, categories = [], onClose, onSaved, initialQuery = '' }) {
  const [step, setStep] = useState(1);

  // Cuentas broker/exchange, plataforma preferida y ratios CEDEAR
  const [brokerAccounts, setBrokerAccounts] = useState([]);
  const [cedearRatiosMap, setCedearRatiosMap] = useState({});
  const [defaultAccountId, setDefaultAccountId] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    fetchAccounts()
      .then((res) => {
        if (res?.success && Array.isArray(res.data)) {
          setBrokerAccounts(res.data.filter((a) => a.is_active && (a.type === 'broker' || a.type === 'exchange')));
        }
      })
      .catch(() => { });

    fetchCedearRatios()
      .then((res) => {
        if (res?.success && Array.isArray(res.data)) {
          const map = {};
          for (const r of res.data) {
            map[String(r.ticker).toUpperCase()] = r;
          }
          setCedearRatiosMap(map);
        }
      })
      .catch(() => { });
  }, [isOpen]);

  const handleClose = () => {
    setDefaultAccountId('');
    onClose?.();
  };

  // Paso 1: Búsqueda en 2 velocidades (Yahoo determinista + IA verificada)
  const [query, setQuery] = useState(initialQuery || '');
  const [searching, setSearching] = useState(false);
  const [aiSearching, setAiSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [results, setResults] = useState([]);
  const [searchWarnings, setSearchWarnings] = useState([]);
  const [searchError, setSearchError] = useState(null);

  // Paso 2: Formulario de confirmación
  const [isManual, setIsManual] = useState(false);
  const [providerSymbol, setProviderSymbol] = useState(null);
  const [ticker, setTicker] = useState('');
  const [exchange, setExchange] = useState('NASDAQ');
  const [isCustomExchange, setIsCustomExchange] = useState(false);
  const [currency, setCurrency] = useState('USD');
  const [name, setName] = useState('');
  const [assetClass, setAssetClass] = useState('stock');
  const [categoryId, setCategoryId] = useState('');
  const [isin, setIsin] = useState('');
  const [notes, setNotes] = useState('');
  const [matchingAsset, setMatchingAsset] = useState(null);
  const [attachToExisting, setAttachToExisting] = useState(false);
  const [selectedPrice, setSelectedPrice] = useState(null);
  const [cedearUnderlying, setCedearUnderlying] = useState('');
  const [cedearRatioNum, setCedearRatioNum] = useState('');
  const [cedearRatioDen, setCedearRatioDen] = useState('1');

  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState(null);
  const [savedWarnings, setSavedWarnings] = useState(null);

  const handleSearch = async (overrideQuery) => {
    const q = (typeof overrideQuery === 'string' ? overrideQuery : query).trim();
    if (!q) return;

    setSearching(true);
    setSearchError(null);
    setSearchWarnings([]);
    try {
      const res = await searchCarteraSymbols(q);
      setHasSearched(true);
      if (res.success) {
        setResults(res.data || []);
        if (res.warnings && res.warnings.length > 0) {
          setSearchWarnings(res.warnings);
        }
      } else {
        setSearchError(res.error || 'Error al buscar símbolos.');
      }
    } catch (err) {
      setHasSearched(true);
      setSearchError(err.message || 'Error de conexión.');
    } finally {
      setSearching(false);
    }
  };

  const handleAiSearch = async () => {
    const q = query.trim();
    if (!q) return;

    setAiSearching(true);
    setSearchError(null);
    setSearchWarnings([]);
    try {
      const res = await searchCarteraSymbolsAi(q);
      setHasSearched(true);
      if (res.success) {
        setResults(res.data || []);
        if (res.warnings && res.warnings.length > 0) {
          setSearchWarnings(res.warnings);
        }
      } else {
        setSearchError(res.error || 'Error al desambiguar con IA.');
      }
    } catch (err) {
      setHasSearched(true);
      setSearchError(err.message || 'Error de conexión.');
    } finally {
      setAiSearching(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    const trimmed = (initialQuery || '').trim();
    if (trimmed) {
      handleSearch(trimmed);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialQuery]);

  const prefillCedearFields = (cleanTkr) => {
    const known = cedearRatiosMap[(cleanTkr || '').toUpperCase()];
    if (known) {
      setCedearUnderlying(known.underlying_ticker || cleanTkr);
      setCedearRatioNum(String(known.ratio_cedear || ''));
      setCedearRatioDen(String(known.ratio_underlying || 1));
    } else {
      setCedearUnderlying(cleanTkr || '');
      setCedearRatioNum('');
      setCedearRatioDen('1');
    }
  };

  const handleSelectSymbol = (item, linkExisting = false) => {
    const cleanTkr = (item.ticker || item.clean_ticker || item.display_symbol || item.symbol || '').toUpperCase();
    const detectedCur = (item.currency || 'USD').toUpperCase();
    const resolvedCur = CARTERA_CURRENCIES.includes(detectedCur) ? detectedCur : 'USD';
    const nextClass = item.asset_class || item.suggested_asset_class || 'stock';

    setIsManual(false);
    setIsCustomExchange(false);
    setTicker(cleanTkr);
    setProviderSymbol(item.provider_symbol || item.symbol || null);
    setExchange((item.exchange || item.detected_exchange || 'NASDAQ').toUpperCase());
    setCurrency(resolvedCur);
    setName(item.name || item.description || cleanTkr || item.symbol || '');
    setAssetClass(nextClass);
    setCategoryId('');
    setIsin(item.isin || item.detected_isin || (isIsinFormat(query) ? query.trim().toUpperCase() : ''));
    setNotes('');
    setDefaultAccountId('');
    setMatchingAsset(item.matching_existing_asset || null);
    setAttachToExisting(Boolean(linkExisting && item.matching_existing_asset));
    setSelectedPrice(item.price != null && Number.isFinite(Number(item.price)) && Number(item.price) > 0 ? Number(item.price) : null);
    prefillCedearFields(cleanTkr);
    setFormError(null);
    setStep(2);
  };

  const handleManualEntry = () => {
    const cleanTkr = isIsinFormat(query) ? '' : query.trim().toUpperCase();
    setIsManual(true);
    setIsCustomExchange(false);
    setProviderSymbol(null);
    setTicker(cleanTkr);
    setExchange('NASDAQ');
    setCurrency('USD');
    setName('');
    setAssetClass('stock');
    setCategoryId('');
    setIsin(isIsinFormat(query) ? query.trim().toUpperCase() : '');
    setNotes('');
    setDefaultAccountId('');
    setMatchingAsset(null);
    setAttachToExisting(false);
    setSelectedPrice(null);
    prefillCedearFields(cleanTkr);
    setFormError(null);
    setStep(2);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!ticker.trim()) {
      setFormError('El ticker es requerido.');
      return;
    }
    const cleanExchange = exchange.trim().toUpperCase();
    if (!cleanExchange || cleanExchange.length > 10) {
      setFormError('El código de bolsa debe tener entre 1 y 10 caracteres.');
      return;
    }
    if (!name.trim()) {
      setFormError('El nombre es requerido.');
      return;
    }
    if (isin.trim() && !isIsinFormat(isin.trim())) {
      setFormError('El formato de ISIN es inválido (debe tener 12 caracteres alfanuméricos).');
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      const finalTicker = ticker.trim().toUpperCase();
      const finalExchange = cleanExchange;
      const finalProviderSymbol = isManual ? null : (providerSymbol ? providerSymbol.trim() : null);

      const defaultAccId = defaultAccountId ? Number(defaultAccountId) : null;
      const payload = {
        name: name.trim(),
        asset_class: assetClass,
        category_id: categoryId ? Number(categoryId) : null,
        isin: isin.trim() ? isin.trim().toUpperCase() : null,
        notes: notes.trim() || null,
        ticker: finalTicker,
        exchange: finalExchange,
        currency,
        provider_symbol: finalProviderSymbol,
        default_account_id: defaultAccId,
        initial_price: !isManual && selectedPrice ? selectedPrice : undefined,
        attach_to_asset_id: attachToExisting && matchingAsset ? matchingAsset.id : null,
        cedear_ratio: assetClass === 'cedear' && cedearUnderlying.trim() && Number(cedearRatioNum) > 0
          ? {
            underlying_ticker: cedearUnderlying.trim().toUpperCase(),
            ratio_cedear: Number(cedearRatioNum),
            ratio_underlying: Number(cedearRatioDen) > 0 ? Number(cedearRatioDen) : 1
          }
          : undefined,
        initial_listing: {
          ticker: finalTicker,
          exchange: finalExchange,
          currency,
          provider_symbol: finalProviderSymbol,
          default_account_id: defaultAccId
        }
      };

      const res = await createCarteraAsset(payload);
      setSaving(false);

      if (!res.success) {
        setFormError(res.error || 'Error al registrar el activo.');
        return;
      }

      onSaved?.(res.data);
      if (res.warnings && res.warnings.length > 0) {
        setSavedWarnings(res.warnings);
      } else {
        handleClose();
      }
    } catch (err) {
      setSaving(false);
      setFormError(err.message || 'Error de conexión.');
    }
  };

  if (savedWarnings !== null) {
    return (
      <ModalShell title="Agregar activo" onClose={handleClose} maxWidth="max-w-2xl">
        <div className="space-y-4">
          <WarningBox title="Operación guardada con advertencias" items={savedWarnings} />
          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleClose}
              className={primaryButtonClass}
            >
              Entendido
            </button>
          </div>
        </div>
      </ModalShell>
    );
  }

  return (
    <ModalShell title="Agregar activo" onClose={handleClose} maxWidth="max-w-2xl">
      {step === 1 ? (
        <div className="space-y-4">
          <p className="text-xs text-slate-400">
            Buscá por ticker, nombre o ISIN en Yahoo Finance, o usá <span className="text-sky-300 font-medium">Desambiguar con IA</span> para consultas conceptuales o simples (ej. «ETF S&amp;P 500 acumulativo Irlanda USD» o «cocacola»).
          </p>

          <div className="flex flex-wrap sm:flex-nowrap gap-2">
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleSearch();
                }
              }}
              placeholder="Ej: VWRA, AAPL, TSMC, ETF S&P 500 acumulativo Irlanda USD..."
              className={`${inputClass} flex-1 min-w-[200px]`}
              autoFocus
            />
            <button
              type="button"
              onClick={() => handleSearch()}
              disabled={searching || aiSearching || !query.trim()}
              className={primaryButtonClass}
            >
              {searching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
              Buscar
            </button>
            <button
              type="button"
              onClick={handleAiSearch}
              disabled={searching || aiSearching || !query.trim()}
              className={`${secondaryButtonClass} text-sky-300 border-sky-500/40 hover:border-sky-400/60`}
              title="Desambiguar con IA (solo envía el texto buscado y verifica cada ticker en Yahoo Finance)"
            >
              {aiSearching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Layers className="w-3.5 h-3.5 text-sky-400" />}
              Desambiguar con IA
            </button>
          </div>

          {searchError && <ErrorBox message={searchError} />}
          {searchWarnings.length > 0 && <WarningBox items={searchWarnings} />}

          {(searching || aiSearching) && (
            <div className="flex items-center justify-center gap-2 py-8 text-xs text-slate-400">
              <Loader2 className="w-5 h-5 text-emerald-500 animate-spin" />
              <span>{aiSearching ? 'Desambiguando con IA y verificando cotizaciones en Yahoo...' : 'Buscando en Yahoo Finance...'}</span>
            </div>
          )}

          {!searching && !aiSearching && hasSearched && results.length === 0 && (
            <div className="text-center py-6 text-xs text-slate-400 bg-slate-800/30 rounded-xl border border-slate-800">
              No se encontraron resultados para «{query}».
            </div>
          )}

          {!searching && !aiSearching && results.length > 0 && (
            <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
              {results.map((r, idx) => {
                const cleanTicker = r.ticker || r.clean_ticker || r.display_symbol || r.symbol;
                const showProviderSymbol = r.symbol && cleanTicker && r.symbol !== cleanTicker;
                const detectedEx = r.exchange || r.detected_exchange || 'US';
                const itemCur = (r.currency || 'USD').toUpperCase();
                const tradeable = r.is_tradeable_currency !== undefined ? r.is_tradeable_currency : isTradeableCurrency(itemCur);
                const classLabel = r.asset_class || r.suggested_asset_class
                  ? assetClassLabel(r.asset_class || r.suggested_asset_class)
                  : (r.type || null);

                return (
                  <div
                    key={`${r.symbol}-${idx}`}
                    className="flex items-center justify-between p-3 bg-slate-800/50 hover:bg-slate-800 rounded-xl border border-slate-700/50 transition gap-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-bold text-white text-sm font-mono">
                          {cleanTicker}
                        </span>
                        <span
                          className={`text-[11px] px-1.5 py-0.5 rounded font-mono font-medium ${getExchangeBadgeClass(detectedEx)}`}
                        >
                          {detectedEx}
                        </span>
                        <span
                          className={`text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded border ${tradeable
                            ? 'bg-emerald-950/60 text-emerald-300 border-emerald-800/60'
                            : 'bg-amber-950/60 text-amber-300 border-amber-800/60'
                            }`}
                        >
                          {itemCur} · {tradeable ? 'Operable' : 'Solo seguimiento / Backtest'}
                        </span>
                        {classLabel && (
                          <span className="text-[10px] font-semibold bg-slate-700 text-slate-300 px-1.5 py-0.5 rounded border border-slate-600/50">
                            {classLabel}
                          </span>
                        )}
                        {r.source === 'ai_verified' && (
                          <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold bg-sky-950/70 text-sky-300 px-1.5 py-0.5 rounded border border-sky-700/60">
                            <Check className="w-2.5 h-2.5" />
                            IA verificada
                          </span>
                        )}
                        {r.price != null && (
                          <span className="text-xs font-mono text-slate-200 ml-auto">
                            {formatMoney(r.price, itemCur)}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-300 truncate mt-0.5">
                        {r.name || r.description || 'Sin descripción'}
                        {showProviderSymbol && (
                          <span className="text-slate-500 ml-1.5 font-mono text-[11px]">({r.symbol})</span>
                        )}
                      </p>
                      {r.ai_rationale && (
                        <p className="text-[11px] text-sky-300/90 mt-0.5 flex items-start gap-1">
                          <Info className="w-3 h-3 shrink-0 mt-0.5 text-sky-400" />
                          <span>{r.ai_rationale}</span>
                        </p>
                      )}
                      {r.matching_existing_asset && !r.registered_asset_id && (
                        <p className="text-[11px] text-emerald-300/90 mt-0.5">
                          Ya tenés «{r.matching_existing_asset.name}» en otra bolsa: podés vincularlo como otra cotización.
                        </p>
                      )}
                    </div>

                    <div className="flex flex-col gap-1 shrink-0">
                      {r.registered_asset_id ? (
                        <span className="text-xs text-slate-500 font-medium px-2.5 py-1 bg-slate-800 rounded-lg border border-slate-700/40 select-none">
                          Ya en catálogo
                        </span>
                      ) : r.matching_existing_asset ? (
                        <>
                          <button
                            type="button"
                            onClick={() => handleSelectSymbol(r, true)}
                            className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 border border-emerald-500/40 transition"
                          >
                            Vincular plaza
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSelectSymbol(r, false)}
                            className="text-[11px] text-slate-400 hover:text-white underline"
                          >
                            Crear aparte
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleSelectSymbol(r, false)}
                          className={secondaryButtonClass}
                        >
                          Elegir
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <div className="flex items-center justify-between pt-3 border-t border-slate-800">
            <button
              type="button"
              onClick={handleManualEntry}
              className="text-xs text-emerald-400 hover:text-emerald-300 underline font-medium"
            >
              Registrar a mano
            </button>
            <button type="button" onClick={handleClose} className={secondaryButtonClass}>
              Cancelar
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          {formError && <ErrorBox message={formError} />}

          {matchingAsset && (
            <label className="flex items-start gap-2.5 p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-200 cursor-pointer">
              <input
                type="checkbox"
                checked={attachToExisting}
                onChange={(e) => setAttachToExisting(e.target.checked)}
                className="mt-0.5 rounded border-emerald-500/50 bg-slate-900 text-emerald-500"
              />
              <span>
                Vincular como otra cotización de <strong>«{matchingAsset.name}»</strong> (agrupa ambos mercados bajo el mismo activo).
              </span>
            </label>
          )}

          {!isTradeableCurrency(currency) && (
            <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200">
              Esta plaza cotiza en <strong>{currency}</strong>: quedará disponible para seguimiento, watchlist y análisis (las operaciones en cuentas operan en USD, ARS o USDT).
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Ticker" hint={isManual ? 'Símbolo del activo' : 'Ticker limpio'}>
              <input
                type="text"
                value={ticker}
                onChange={(e) => setTicker(e.target.value.toUpperCase())}
                className={`${inputClass} font-mono`}
                placeholder="Ej: AAPL"
                required
              />
            </Field>

            <Field
              label="Bolsa / Exchange"
              hint={isCustomExchange ? 'Código de 1 a 10 caracteres' : 'Mercado de cotización'}
            >
              {isCustomExchange ? (
                <div className="space-y-1.5">
                  <input
                    type="text"
                    value={exchange}
                    onChange={(e) => setExchange(e.target.value.toUpperCase())}
                    className={`${inputClass} font-mono`}
                    placeholder="Ej: TSX, HKEX, B3..."
                    maxLength={10}
                    autoFocus
                    required
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setIsCustomExchange(false);
                      setExchange('US');
                    }}
                    className="text-[11px] text-emerald-400 hover:text-emerald-300 underline font-medium"
                  >
                    Elegir de bolsas frecuentes
                  </button>
                </div>
              ) : (
                <select
                  value={exchange}
                  onChange={(e) => {
                    if (e.target.value === 'OTHER') {
                      setIsCustomExchange(true);
                      setExchange('');
                    } else {
                      setExchange(e.target.value);
                    }
                  }}
                  className={`${inputClass} font-mono`}
                  required
                >
                  {exchange &&
                    !COMMON_EXCHANGES.some((c) => c.id === exchange) &&
                    exchange !== 'OTHER' && (
                      <option value={exchange}>{exchange}</option>
                    )}
                  {COMMON_EXCHANGES.map((ex) => (
                    <option key={ex.id} value={ex.id}>
                      {ex.label}
                    </option>
                  ))}
                </select>
              )}
            </Field>

            <Field label="Nombre del activo">
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className={inputClass}
                placeholder="Nombre o descripción"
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
                  <option key={cls.value} value={cls.value}>{cls.label}</option>
                ))}
              </select>
            </Field>

            <Field label="Moneda de cotización">
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                className={inputClass}
                required
              >
                {CARTERA_CURRENCIES.map((curr) => (
                  <option key={curr} value={curr}>{curr}</option>
                ))}
              </select>
            </Field>

            <Field label="Categoría (opcional)">
              <select
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className={inputClass}
              >
                <option value="">Sin categoría</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </Field>

            <Field label="Plataforma preferida (opcional)">
              <select
                value={defaultAccountId}
                onChange={(e) => setDefaultAccountId(e.target.value)}
                className={selectClass}
              >
                <option value="">Libre (cualquiera)</option>
                {brokerAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name}
                  </option>
                ))}
              </select>
            </Field>

            {providerSymbol && (
              <div className="sm:col-span-2 p-3 bg-slate-800/40 rounded-xl border border-slate-700/50">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-400">Símbolo de proveedor:</span>
                  <span className="font-mono font-bold text-slate-200">{providerSymbol}</span>
                </div>
                <p className="text-[11px] text-slate-400 mt-1">
                  Identificador utilizado por el proveedor de datos para cotizar en tiempo real.
                </p>
              </div>
            )}

            {assetClass === 'cedear' && (
              <div className="sm:col-span-2 p-3 bg-slate-800/40 rounded-xl border border-slate-700/50 space-y-2.5">
                <div className="text-xs font-semibold text-slate-200">
                  Paridad y Fundamentales de CEDEAR (opcional)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <Field label="Ticker subyacente (USD)">
                    <input
                      type="text"
                      value={cedearUnderlying}
                      onChange={(e) => setCedearUnderlying(e.target.value.toUpperCase())}
                      className={`${inputClass} font-mono`}
                      placeholder="Ej: AAPL"
                      maxLength={20}
                    />
                  </Field>
                  <Field label="Ratio CEDEARs">
                    <input
                      type="number"
                      min="1"
                      step="1"
                      value={cedearRatioNum}
                      onChange={(e) => setCedearRatioNum(e.target.value)}
                      className={`${inputClass} font-mono`}
                      placeholder="Ej: 10"
                    />
                  </Field>
                  <Field label="Por acciones subyacentes">
                    <input
                      type="number"
                      min="1"
                      step="1"
                      value={cedearRatioDen}
                      onChange={(e) => setCedearRatioDen(e.target.value)}
                      className={`${inputClass} font-mono`}
                      placeholder="1"
                    />
                  </Field>
                </div>
              </div>
            )}

            <div className="sm:col-span-2">
              <Field label="ISIN (opcional)" hint="DNI internacional único del activo (opcional)">
                <input
                  type="text"
                  value={isin}
                  onChange={(e) => setIsin(e.target.value.toUpperCase())}
                  className={`${inputClass} font-mono`}
                  placeholder="US0378331005"
                  maxLength={12}
                />
              </Field>
            </div>


            <div className="sm:col-span-2">
              <Field label="Notas (opcional)">
                <textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className={`${inputClass} resize-y min-h-[64px]`}
                  placeholder="Observaciones o notas personales..."
                  maxLength={500}
                  rows={2}
                />
              </Field>
            </div>
          </div>

          <div className="flex items-center justify-between pt-4 border-t border-slate-800">
            <button
              type="button"
              onClick={() => {
                setDefaultAccountId('');
                setStep(1);
              }}
              className={secondaryButtonClass}
            >
              Volver a buscar
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleClose}
                className={secondaryButtonClass}
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving || !ticker.trim() || !name.trim()}
                className={primaryButtonClass}
              >
                {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                Registrar activo
              </button>
            </div>
          </div>
        </form>
      )}
    </ModalShell>
  );
}
