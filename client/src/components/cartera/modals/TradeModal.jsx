import React, { useState, useEffect, useMemo } from 'react';
import { Loader2, Check } from 'lucide-react';
import {
  ModalShell,
  Field,
  WarningBox,
  ErrorBox,
  SegmentedControl,
  primaryButtonClass,
  secondaryButtonClass,
  inputClass
} from '../../common/ui';
import {
  formatMoney,
  formatQuantity,
  getTodayLocalDate,
  normalizeDecimalInput
} from '../../../utils/format';
import {
  createCarteraTrade,
  updateCarteraTrade,
  fetchCarteraPositions
} from '../../../services/api';

const todayISO = getTodayLocalDate;

/**
 * Modal to create or edit an investment operation (trade) in Cartera.
 * Props:
 * - isOpen: boolean
 * - onClose: () => void
 * - onSaved: (tradeData) => void
 * - initialTrade: object | null
 * - accounts: Array
 * - assets: Array
 */
export default function TradeModal({
  isOpen,
  onClose,
  onSaved,
  initialTrade = null,
  accounts = [],
  assets = []
}) {
  const isEditing = Boolean(initialTrade?.id);

  // Form state
  const [listingId, setListingId] = useState('');
  const [accountId, setAccountId] = useState('');
  const [tradeType, setTradeType] = useState('buy');
  const [date, setDate] = useState(todayISO());
  const [time, setTime] = useState('');
  const [quantity, setQuantity] = useState('');
  const [price, setPrice] = useState('');
  const [fee, setFee] = useState('0');
  const [notes, setNotes] = useState('');

  // UI state
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [savedWarnings, setSavedWarnings] = useState(null);
  const [savedData, setSavedData] = useState(null);

  // Position querying for selected account
  const [positions, setPositions] = useState([]);

  // Flattened options for active listings of active assets
  const listingOptions = useMemo(() => {
    const list = [];
    for (const asset of assets) {
      if (asset.is_active === false || asset.is_active === 0) continue;
      for (const listing of asset.listings || []) {
        if (listing.is_active === false || listing.is_active === 0) continue;
        list.push({
          value: listing.id,
          label: `${listing.ticker} · ${asset.name} (${listing.exchange} · ${listing.currency})`,
          listing
        });
      }
    }
    // In edit mode, ensure the initial listing appears even if inactive
    if (initialTrade?.listing_id && !list.some((o) => o.value === initialTrade.listing_id)) {
      list.unshift({
        value: initialTrade.listing_id,
        label: `${initialTrade.ticker || 'Activo'} · ${initialTrade.asset_name || ''} (${initialTrade.exchange || ''} · ${initialTrade.currency || ''})`,
        listing: {
          id: initialTrade.listing_id,
          currency: initialTrade.currency,
          ticker: initialTrade.ticker
        }
      });
    }
    return list;
  }, [assets, initialTrade]);

  // Options for active broker and exchange accounts
  const accountOptions = useMemo(() => {
    const list = accounts
      .filter(
        (a) =>
          (a.is_active === true || a.is_active === 1 || a.is_active === undefined) &&
          (a.type === 'broker' || a.type === 'exchange')
      )
      .map((a) => ({
        value: a.id,
        label: `${a.name} (${a.currency})`,
        account: a
      }));
    // In edit mode, ensure the initial account appears even if inactive
    if (initialTrade?.account_id && !list.some((o) => o.value === initialTrade.account_id)) {
      list.unshift({
        value: initialTrade.account_id,
        label: `${initialTrade.account_name || 'Cuenta'} (${initialTrade.currency || ''})`,
        account: { id: initialTrade.account_id, currency: initialTrade.currency }
      });
    }
    return list;
  }, [accounts, initialTrade]);

  // Initialize or reset form values
  useEffect(() => {
    if (!isOpen) {
      setSavedWarnings(null);
      setError(null);
      setSavedData(null);
      return;
    }

    if (initialTrade) {
      setListingId(initialTrade.listing_id ? String(initialTrade.listing_id) : '');
      setAccountId(initialTrade.account_id ? String(initialTrade.account_id) : '');
      setTradeType(initialTrade.trade_type || 'buy');
      setDate(initialTrade.date || todayISO());
      setTime(initialTrade.time || '');
      setQuantity(initialTrade.quantity != null ? String(initialTrade.quantity) : '');
      setPrice(initialTrade.price != null ? String(initialTrade.price) : '');
      setFee(initialTrade.fee != null ? String(initialTrade.fee) : '0');
      setNotes(initialTrade.notes || '');
    } else {
      const firstListingOpt = listingOptions[0];
      const initialListingId = firstListingOpt?.value ? String(firstListingOpt.value) : '';
      setListingId(initialListingId);

      const preferredAccId = firstListingOpt?.listing?.default_account_id;
      const matchingPrefAcc = preferredAccId && accountOptions.some((o) => String(o.value) === String(preferredAccId));
      if (matchingPrefAcc) {
        setAccountId(String(preferredAccId));
      } else {
        setAccountId(accountOptions[0]?.value ? String(accountOptions[0].value) : '');
      }
      setTradeType('buy');
      setDate(todayISO());
      setTime('');
      setQuantity('');
      setPrice('');
      setFee('0');
      setNotes('');
    }
    setError(null);
    setSavedWarnings(null);
    setSavedData(null);
  }, [isOpen, initialTrade, listingOptions, accountOptions]);

  // Fetch open positions for the selected account to check holding
  useEffect(() => {
    if (!isOpen || !accountId) {
      setPositions([]);
      return;
    }

    let cancelled = false;
    fetchCarteraPositions({ account_id: accountId })
      .then((res) => {
        if (!cancelled && res?.success && Array.isArray(res.data)) {
          setPositions(res.data);
        }
      })
      .catch(() => {
        if (!cancelled) setPositions([]);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, accountId]);

  // Selected listing info and currency
  const selectedListing = useMemo(() => {
    return listingOptions.find((o) => String(o.value) === String(listingId))?.listing || null;
  }, [listingOptions, listingId]);

  // Current holding for selected listing in selected account
  const currentPos = useMemo(() => {
    if (!listingId || !positions.length) return null;
    return (
      positions.find(
        (p) => String(p.listing_id) === String(listingId) && !p.is_closed
      ) || null
    );
  }, [listingId, positions]);

  const currency = selectedListing?.currency || currentPos?.currency || 'USD';
  const hasOpenHolding = Boolean(currentPos && Number(currentPos.quantity) > 0);

  // Real-time estimated total
  const estimatedTotal = useMemo(() => {
    const normQty = normalizeDecimalInput(quantity);
    const normPrice = normalizeDecimalInput(price);
    const normFee = normalizeDecimalInput(fee === '' ? '0' : fee);

    const q = normQty !== '' ? Number(normQty) : null;
    const p = normPrice !== '' ? Number(normPrice) : null;
    const f = normFee !== '' ? Number(normFee) : 0;

    if (q === null || p === null || isNaN(q) || isNaN(p) || q <= 0 || p <= 0 || isNaN(f)) {
      return null;
    }
    return tradeType === 'buy' ? q * p + f : q * p - f;
  }, [quantity, price, fee, tradeType]);

  // Early return if modal is not open (AFTER all hooks)
  if (!isOpen) return null;

  // Warn if selling more than current holdings
  const normQty = normalizeDecimalInput(quantity);
  const qNum = normQty !== '' ? Number(normQty) : 0;
  const posQtyNum = currentPos ? Number(currentPos.quantity) : 0;
  const isOverSelling = tradeType === 'sell' && qNum > 0 && qNum > posQtyNum;

  // Form submission
  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!listingId) {
      setError('Debés seleccionar un activo.');
      return;
    }

    if (!accountId) {
      setError('Debés seleccionar una cuenta.');
      return;
    }

    const normalizedQty = normalizeDecimalInput(quantity);
    if (!normalizedQty || !/^\d+(\.\d{1,12})?$/.test(normalizedQty) || Number(normalizedQty) <= 0) {
      setError('La cantidad debe ser un número positivo (hasta 12 decimales).');
      return;
    }

    const normalizedPrice = normalizeDecimalInput(price);
    const priceNum = normalizedPrice !== '' ? Number(normalizedPrice) : null;
    if (priceNum === null || isNaN(priceNum) || priceNum <= 0) {
      setError('El precio debe ser un número mayor a cero.');
      return;
    }

    const normalizedFee = normalizeDecimalInput(fee === '' ? '0' : fee);
    const feeNum = normalizedFee !== '' ? Number(normalizedFee) : null;
    if (feeNum === null || isNaN(feeNum) || feeNum < 0) {
      setError('La comisión no puede ser negativa.');
      return;
    }

    if (!date) {
      setError('La fecha es obligatoria.');
      return;
    }
    if (date > todayISO()) {
      setError('La fecha no puede ser futura.');
      return;
    }

    let parsedTime = null;
    if (time && time.trim()) {
      const trimmed = time.trim();
      if (!/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(trimmed)) {
        setError('La hora debe tener formato HH:MM.');
        return;
      }
      parsedTime = trimmed;
    }

    const payload = {
      listing_id: Number(listingId),
      account_id: Number(accountId),
      trade_type: tradeType,
      quantity: normalizedQty,
      price: priceNum,
      fee: feeNum,
      date,
      time: parsedTime,
      notes: notes ? notes.trim() : null
    };

    setLoading(true);
    setError(null);

    try {
      const res = isEditing
        ? await updateCarteraTrade(initialTrade.id, payload)
        : await createCarteraTrade(payload);

      if (res?.success) {
        if (Array.isArray(res.warnings) && res.warnings.length > 0) {
          setSavedData(res.data);
          setSavedWarnings(res.warnings);
        } else {
          if (onSaved) onSaved(res.data);
          onClose();
        }
      } else {
        setError(res?.error || 'Error al guardar la operación.');
      }
    } catch (err) {
      setError(err.message || 'Error de conexión.');
    } finally {
      setLoading(false);
    }
  };

  // If saved with warnings, show confirmation view
  if (savedWarnings) {
    return (
      <ModalShell
        title="Operación guardada"
        onClose={() => {
          if (onSaved) onSaved(savedData);
          onClose();
        }}
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <WarningBox
            title="Operación guardada con advertencias"
            items={savedWarnings}
          />
          <div className="flex justify-end pt-2 border-t border-slate-800">
            <button
              type="button"
              onClick={() => {
                if (onSaved) onSaved(savedData);
                onClose();
              }}
              className={primaryButtonClass}
            >
              <Check className="w-4 h-4" />
              Entendido
            </button>
          </div>
        </div>
      </ModalShell>
    );
  }

  return (
    <ModalShell
      title={isEditing ? 'Editar operación' : 'Nueva operación'}
      onClose={onClose}
      maxWidth="max-w-lg"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && <ErrorBox message={error} />}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Activo">
            <select
              value={listingId}
              onChange={(e) => {
                const nextListingId = e.target.value;
                setListingId(nextListingId);
                const nextOpt = listingOptions.find((o) => String(o.value) === String(nextListingId));
                const prefAccId = nextOpt?.listing?.default_account_id;
                if (prefAccId && accountOptions.some((o) => String(o.value) === String(prefAccId))) {
                  setAccountId(String(prefAccId));
                }
              }}
              disabled={isEditing || loading}
              className={inputClass}
            >
              {listingOptions.length === 0 ? (
                <option value="">Sin cotizaciones disponibles</option>
              ) : (
                listingOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))
              )}
            </select>
          </Field>

          <Field label="Cuenta">
            <select
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
              disabled={isEditing || loading}
              className={inputClass}
            >
              {accountOptions.length === 0 ? (
                <option value="">Sin cuentas broker/exchange disponibles</option>
              ) : (
                accountOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))
              )}
            </select>
          </Field>
        </div>

        <div>
          <Field label="Tipo de operación">
            <SegmentedControl
              options={[
                { value: 'buy', label: 'Compra' },
                { value: 'sell', label: 'Venta' }
              ]}
              value={tradeType}
              onChange={setTradeType}
            />
          </Field>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Fecha">
            <input
              type="date"
              value={date}
              max={todayISO()}
              onChange={(e) => setDate(e.target.value)}
              required
              className={inputClass}
            />
          </Field>

          <Field label="Hora" hint="Opcional (HH:MM)">
            <input
              type="time"
              value={time}
              onChange={(e) => setTime(e.target.value)}
              className={inputClass}
            />
          </Field>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Field label="Cantidad" hint="Hasta 12 decimales">
            <input
              type="text"
              inputMode="decimal"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              placeholder="0"
              required
              className={inputClass}
            />
          </Field>

          <Field label={`Precio (${currency})`}>
            <input
              type="text"
              inputMode="decimal"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              placeholder="0.00"
              required
              className={inputClass}
            />
          </Field>

          <Field label={`Comisión (${currency})`}>
            <input
              type="text"
              inputMode="decimal"
              value={fee}
              onChange={(e) => setFee(e.target.value)}
              placeholder="0"
              className={inputClass}
            />
          </Field>
        </div>

        {/* Live preview */}
        <div className="bg-slate-800/60 border border-slate-700/60 rounded-xl p-3 text-xs text-slate-400 space-y-1">
          <div className="flex flex-wrap items-center justify-between gap-1">
            <span>
              {hasOpenHolding
                ? `Tenencia actual: ${formatQuantity(currentPos.quantity)} · PPP ${formatMoney(currentPos.avg_price, currency)}`
                : 'Sin tenencia en esta cuenta'}
            </span>
            <span>
              Total estimado: {estimatedTotal !== null ? formatMoney(estimatedTotal, currency) : '—'}
            </span>
          </div>
          {isOverSelling && (
            <p className="text-amber-400 text-xs mt-1">
              Estás vendiendo más de lo que tenés: el servidor la va a rechazar.
            </p>
          )}
        </div>

        <Field label="Notas" hint="Opcional (máximo 500 caracteres)">
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            maxLength={500}
            placeholder="Notas de la operación"
            className={inputClass}
          />
        </Field>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            className={secondaryButtonClass}
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={loading}
            className={primaryButtonClass}
          >
            {loading && <Loader2 className="w-4 h-4 animate-spin" />}
            Guardar
          </button>
        </div>
      </form>
    </ModalShell>
  );
}
