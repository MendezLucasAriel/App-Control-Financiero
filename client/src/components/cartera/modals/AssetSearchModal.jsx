import React, { useState, useEffect } from 'react';
import { Loader2 } from 'lucide-react';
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
  assetClassLabel
} from '../labels';
import {
  searchCarteraSymbols,
  createCarteraAsset,
  fetchAccounts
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

  // Cuentas broker/exchange y plataforma preferida
  const [brokerAccounts, setBrokerAccounts] = useState([]);
  const [defaultAccountId, setDefaultAccountId] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    fetchAccounts()
      .then((res) => {
        if (res?.success && Array.isArray(res.data)) {
          setBrokerAccounts(res.data.filter((a) => a.is_active && (a.type === 'broker' || a.type === 'exchange')));
        }
      })
      .catch(() => {});
  }, [isOpen]);

  const handleClose = () => {
    setDefaultAccountId('');
    onClose?.();
  };

  // Paso 1: Búsqueda
  const [query, setQuery] = useState(initialQuery || '');
  const [searching, setSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [results, setResults] = useState([]);
  const [searchWarnings, setSearchWarnings] = useState([]);
  const [searchError, setSearchError] = useState(null);

  // Paso 2: Formulario de confirmación
  const [isManual, setIsManual] = useState(false);
  const [providerSymbol, setProviderSymbol] = useState(null);
  const [ticker, setTicker] = useState('');
  const [exchange, setExchange] = useState('US');
  const [isCustomExchange, setIsCustomExchange] = useState(false);
  const [currency, setCurrency] = useState('USD');
  const [name, setName] = useState('');
  const [assetClass, setAssetClass] = useState('stock');
  const [categoryId, setCategoryId] = useState('');
  const [isin, setIsin] = useState('');
  const [notes, setNotes] = useState('');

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

  useEffect(() => {
    if (!isOpen) return;
    const trimmed = (initialQuery || '').trim();
    if (trimmed) {
      handleSearch(trimmed);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialQuery]);

  const handleSelectSymbol = (item) => {
    setIsManual(false);
    setIsCustomExchange(false);
    setTicker((item.clean_ticker || item.display_symbol || item.symbol || '').toUpperCase());
    setProviderSymbol(item.provider_symbol || item.symbol || null);
    setExchange((item.detected_exchange || 'US').toUpperCase());
    setCurrency('USD');
    setName(item.description || item.clean_ticker || item.symbol || '');
    setAssetClass(item.suggested_asset_class || 'stock');
    setCategoryId('');
    setIsin(item.detected_isin || (isIsinFormat(query) ? query.trim().toUpperCase() : ''));
    setNotes('');
    setDefaultAccountId('');
    setFormError(null);
    setStep(2);
  };

  const handleManualEntry = () => {
    setIsManual(true);
    setIsCustomExchange(false);
    setProviderSymbol(null);
    setTicker(isIsinFormat(query) ? '' : query.trim().toUpperCase());
    setExchange('US');
    setCurrency('USD');
    setName('');
    setAssetClass('stock');
    setCategoryId('');
    setIsin(isIsinFormat(query) ? query.trim().toUpperCase() : '');
    setNotes('');
    setDefaultAccountId('');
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
            Buscá un activo en los mercados globales por ticker, nombre de empresa o código ISIN.
          </p>

          <div className="flex gap-2">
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
              placeholder="Buscar por ticker, nombre o ISIN (ej: AAPL, MercadoLibre, US0378331005)..."
              className={`${inputClass} flex-1`}
              autoFocus
            />
            <button
              type="button"
              onClick={handleSearch}
              disabled={searching || !query.trim()}
              className={primaryButtonClass}
            >
              {searching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
              Buscar
            </button>
          </div>

          {searchError && <ErrorBox message={searchError} />}
          {searchWarnings.length > 0 && <WarningBox items={searchWarnings} />}

          {searching && (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="w-6 h-6 text-emerald-500 animate-spin" />
            </div>
          )}

          {!searching && hasSearched && results.length === 0 && (
            <div className="text-center py-6 text-xs text-slate-400 bg-slate-800/30 rounded-xl border border-slate-800">
              No se encontraron resultados para «{query}».
            </div>
          )}

          {!searching && results.length > 0 && (
            <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
              {results.map((r, idx) => {
                const cleanTicker = r.clean_ticker || r.display_symbol || r.symbol;
                const showProviderSymbol = r.symbol && cleanTicker && r.symbol !== cleanTicker;
                const detectedEx = r.detected_exchange || 'US';
                const classLabel = r.suggested_asset_class
                  ? assetClassLabel(r.suggested_asset_class)
                  : (r.type || null);

                return (
                  <div
                    key={`${r.symbol}-${idx}`}
                    className="flex items-center justify-between p-3 bg-slate-800/50 hover:bg-slate-800 rounded-xl border border-slate-700/50 transition gap-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-white text-sm font-mono">
                          {cleanTicker}
                        </span>
                        <span
                          className={`text-xs px-2 py-0.5 rounded font-mono font-medium ${getExchangeBadgeClass(detectedEx)}`}
                        >
                          {detectedEx}
                        </span>
                        {classLabel && (
                          <span className="text-[10px] font-semibold bg-slate-700 text-slate-300 px-1.5 py-0.5 rounded border border-slate-600/50">
                            {classLabel}
                          </span>
                        )}
                        {showProviderSymbol && (
                          <span className="text-xs text-slate-500">
                            (Símbolo proveedor: {r.symbol})
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-300 truncate mt-0.5">
                        {r.description || 'Sin descripción'}
                      </p>
                    </div>

                    <div>
                      {r.registered_asset_id ? (
                        <span className="text-xs text-slate-500 font-medium px-2.5 py-1 bg-slate-800 rounded-lg border border-slate-700/40 select-none">
                          Ya en catálogo
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleSelectSymbol(r)}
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
