import React, { useState, useEffect } from 'react';
import { Plus } from 'lucide-react';
import { ModalShell, Field, inputClass, primaryButtonClass, secondaryButtonClass, ErrorBox, WarningBox, SegmentedControl, amountColor } from '../ui';
import { todayISO, QTY_REGEX } from '../labels';
import { formatMoney, formatQuantity, normalizeDecimalInput } from '../../../utils/format';
import { fetchPositions, createTrade } from '../../../services/api';
import AssetModal from './AssetModal';

export default function TradeModal({ accounts = [], assets = [], defaults = {}, onClose, onSaved, onAssetsChanged }) {
  const activeAccounts = accounts.filter((a) => a.is_active !== 0 && a.is_active !== false);

  const [tradeType, setTradeType] = useState(defaults.trade_type || 'buy');
  const [accountId, setAccountId] = useState(
    defaults.account_id
      ? String(defaults.account_id)
      : activeAccounts[0]?.id
      ? String(activeAccounts[0].id)
      : accounts[0]?.id
      ? String(accounts[0].id)
      : ''
  );
  const [assetId, setAssetId] = useState(
    defaults.asset_id
      ? String(defaults.asset_id)
      : assets[0]?.id
      ? String(assets[0].id)
      : ''
  );

  const [quantity, setQuantity] = useState('');
  const [price, setPrice] = useState('');
  const [montoCobrado, setMontoCobrado] = useState('');
  const [fee, setFee] = useState('0');
  const [date, setDate] = useState(todayISO());
  const [notes, setNotes] = useState('');

  const [pos, setPos] = useState(null);
  const [isAssetModalOpen, setIsAssetModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [savedWarnings, setSavedWarnings] = useState(null);

  const selectedAccount = accounts.find((a) => String(a.id) === String(accountId));
  const selectedAsset = assets.find((a) => String(a.id) === String(assetId));

  const isPlazoFijo = selectedAsset?.asset_type === 'plazo_fijo';
  const isBond = selectedAsset?.asset_type === 'bond';
  const currency = selectedAsset?.currency || 'USD';
  const divisor = selectedAsset?.price_divisor || 1;

  // Load current position when asset and account are chosen
  useEffect(() => {
    let cancelled = false;
    if (!assetId || !accountId) {
      Promise.resolve().then(() => {
        if (!cancelled) setPos(null);
      });
      return () => {
        cancelled = true;
      };
    }
    fetchPositions({ asset_id: assetId, account_id: accountId, include_closed: '1' })
      .then((res) => {
        if (cancelled) return;
        if (res?.success && res.data?.length > 0) {
          setPos(res.data[0]);
        } else {
          setPos(null);
        }
      })
      .catch(() => {
        if (!cancelled) setPos(null);
      });
    return () => {
      cancelled = true;
    };
  }, [assetId, accountId]);

  // For plazo fijo sell: precarga cantidad con toda la tenencia
  useEffect(() => {
    if (isPlazoFijo && tradeType === 'sell' && pos?.quantity) {
      Promise.resolve().then(() => {
        setQuantity(pos.quantity);
      });
    }
  }, [isPlazoFijo, tradeType, pos?.quantity]);

  // Derived values for preview and validation
  const normQty = normalizeDecimalInput(quantity);
  const qtyNum = Number(normQty) || 0;
  const isQtyValid = normQty !== '' && QTY_REGEX.test(normQty) && qtyNum > 0;
  const showQtyInlineError = quantity.trim() !== '' && !isQtyValid;

  let priceNum = 0;
  if (isPlazoFijo) {
    if (tradeType === 'buy') {
      priceNum = 1;
    } else {
      const normCobrado = normalizeDecimalInput(montoCobrado);
      priceNum = qtyNum > 0 ? (Number(normCobrado) || 0) / qtyNum : 0;
    }
  } else {
    priceNum = Number(normalizeDecimalInput(price)) || 0;
  }

  const feeNum = Number(normalizeDecimalInput(fee)) || 0;
  const gross = (qtyNum * priceNum) / divisor;

  const currentHoldingQty = Number(pos?.quantity || 0);
  const isSellOverLimit = tradeType === 'sell' && qtyNum > currentHoldingQty;

  const availCash = selectedAccount?.balances?.[currency] ?? 0;
  const totalDebit = gross + feeNum;
  const isLiquidityWarning = tradeType === 'buy' && selectedAccount && totalDebit > availCash;

  const posCostBasis = Number(pos?.cost_basis || 0);
  const costBasisOut = currentHoldingQty > 0 ? (posCostBasis * qtyNum) / currentHoldingQty : 0;
  const estimatedPnl = (gross - feeNum) - costBasisOut;

  const showPreview =
    selectedAsset &&
    selectedAccount &&
    isQtyValid &&
    (isPlazoFijo
      ? tradeType === 'buy' || (tradeType === 'sell' && Number(normalizeDecimalInput(montoCobrado)) > 0)
      : priceNum > 0 || (tradeType === 'buy' && price.trim() === '0'));

  const isPriceValid = isPlazoFijo
    ? tradeType === 'buy' || (tradeType === 'sell' && Number(normalizeDecimalInput(montoCobrado)) > 0)
    : tradeType === 'buy'
    ? normalizeDecimalInput(price) !== '' && Number(normalizeDecimalInput(price)) >= 0
    : normalizeDecimalInput(price) !== '' && Number(normalizeDecimalInput(price)) > 0;

  const isFormInvalid =
    !assetId ||
    !accountId ||
    !isQtyValid ||
    !isPriceValid ||
    isSellOverLimit;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isFormInvalid) return;

    setError(null);
    setSaving(true);

    try {
      let finalPrice;
      if (isPlazoFijo) {
        if (tradeType === 'buy') {
          finalPrice = 1;
        } else {
          const normCobrado = normalizeDecimalInput(montoCobrado);
          finalPrice = Number(normCobrado) / Number(normQty);
        }
      } else {
        finalPrice = Number(normalizeDecimalInput(price));
      }

      const res = await createTrade({
        asset_id: Number(assetId),
        account_id: Number(accountId),
        trade_type: tradeType,
        quantity: normQty, // STRING, never Number
        price: finalPrice,
        fee: feeNum,
        date,
        notes: notes.trim() || null
      });

      setSaving(false);
      if (!res.success) {
        setError(res.error || 'No se pudo registrar la operación.');
        return;
      }

      onSaved();
      if (res.warnings && res.warnings.length > 0) {
        setSavedWarnings(res.warnings);
      } else {
        onClose();
      }
    } catch (err) {
      setSaving(false);
      setError(err.message || 'Error de conexión.');
    }
  };

  if (savedWarnings !== null) {
    return (
      <ModalShell title="Registrar operación" onClose={onClose}>
        <div className="space-y-4">
          <WarningBox title="Operación guardada con advertencias" items={savedWarnings} />
          <div className="flex justify-end">
            <button type="button" onClick={onClose} className={primaryButtonClass}>
              Entendido
            </button>
          </div>
        </div>
      </ModalShell>
    );
  }

  return (
    <>
      <ModalShell title="Registrar operación" onClose={onClose} maxWidth="max-w-xl">
        <form onSubmit={handleSubmit} className="space-y-4">
          <ErrorBox message={error} />

          <div className="flex justify-center pb-1">
            <SegmentedControl
              options={[
                { value: 'buy', label: 'Compra' },
                { value: 'sell', label: 'Venta' }
              ]}
              value={tradeType}
              onChange={setTradeType}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field
              label="Cuenta"
              hint={
                selectedAccount && selectedAsset
                  ? `Liquidez disponible: ${formatMoney(availCash, currency)}`
                  : undefined
              }
            >
              <select
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
                className={inputClass}
              >
                {activeAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </Field>

            <Field label="Activo">
              <div className="flex gap-2">
                <select
                  value={assetId}
                  onChange={(e) => setAssetId(e.target.value)}
                  className={inputClass}
                >
                  {assets.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.ticker} · {a.exchange || 'Bolsa'} ({a.currency})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => setIsAssetModalOpen(true)}
                  className={secondaryButtonClass}
                  title="Crear nuevo activo"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field
              label={isPlazoFijo && tradeType === 'buy' ? 'Capital invertido' : 'Cantidad'}
              hint={showQtyInlineError ? undefined : isBond ? 'VN (valores nominales)' : undefined}
            >
              <input
                type="text"
                inputMode="decimal"
                required
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                className={`${inputClass} ${showQtyInlineError ? 'border-rose-500 focus:ring-rose-500/50' : ''}`}
                placeholder={isPlazoFijo && tradeType === 'buy' ? 'Monto en pesos' : 'Ej: 10 o 0.000045123987'}
              />
              {showQtyInlineError && (
                <span className="block text-[11px] text-rose-400 mt-1">
                  Cantidad inválida (hasta 12 decimales)
                </span>
              )}
            </Field>

            {!isPlazoFijo && (
              <Field
                label="Precio unitario"
                hint={isBond ? 'cada 100 VN' : undefined}
              >
                <input
                  type="text"
                  inputMode="decimal"
                  required
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  className={inputClass}
                  placeholder={selectedAsset?.current_price ? String(selectedAsset.current_price) : '0.00'}
                />
              </Field>
            )}

            {isPlazoFijo && tradeType === 'sell' && (
              <Field label="Monto total cobrado" hint="Capital invertido + intereses percibidos">
                <input
                  type="text"
                  inputMode="decimal"
                  required
                  value={montoCobrado}
                  onChange={(e) => setMontoCobrado(e.target.value)}
                  className={inputClass}
                  placeholder="Ej: 1030000"
                />
              </Field>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Comisión" hint="En la misma moneda de la operación">
              <input
                type="text"
                inputMode="decimal"
                value={fee}
                onChange={(e) => setFee(e.target.value)}
                className={inputClass}
                placeholder="0"
              />
            </Field>

            <Field label="Fecha">
              <input
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className={inputClass}
              />
            </Field>
          </div>

          <Field label="Notas">
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className={inputClass}
              placeholder="Observaciones opcionales..."
            />
          </Field>

          {showPreview && (
            <div className="bg-slate-800/50 rounded-xl p-3 text-xs space-y-1.5 border border-slate-700/40">
              <p className="font-semibold text-slate-300">Vista previa (estimado)</p>
              {tradeType === 'buy' ? (
                <>
                  <div className="flex justify-between text-slate-300">
                    <span>Total a debitar:</span>
                    <span className="font-medium text-white">{formatMoney(gross + feeNum, currency)}</span>
                  </div>
                  <div className="flex justify-between text-slate-300">
                    <span>Nueva cantidad:</span>
                    <span className="font-medium text-white">
                      {formatQuantity(String(currentHoldingQty + qtyNum))}
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-300">
                    <span>PPP estimado:</span>
                    <span className="font-medium text-white">
                      {currentHoldingQty + qtyNum > 0
                        ? formatMoney(
                            ((posCostBasis + gross + feeNum) * divisor) / (currentHoldingQty + qtyNum),
                            currency,
                            { maxDecimals: 8 }
                          )
                        : '—'}
                    </span>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex justify-between text-slate-300">
                    <span>Tenencia disponible:</span>
                    <span className="font-medium text-white">{formatQuantity(pos?.quantity || '0')}</span>
                  </div>
                  <div className="flex justify-between text-slate-300">
                    <span>Neto a acreditar:</span>
                    <span className="font-medium text-white">{formatMoney(gross - feeNum, currency)}</span>
                  </div>
                  <div className="flex justify-between text-slate-300">
                    <span>PnL realizado estimado:</span>
                    <span className={`font-medium ${amountColor(estimatedPnl)}`}>
                      {formatMoney(estimatedPnl, currency)}
                    </span>
                  </div>
                </>
              )}
            </div>
          )}

          {isSellOverLimit && (
            <ErrorBox message="No podés vender más de lo que tenés en esta cuenta." />
          )}

          {isLiquidityWarning && (
            <WarningBox
              items={[
                `Liquidez insuficiente: ${selectedAccount.name} tiene ${formatMoney(availCash, currency)}; quedará en ${formatMoney(availCash - totalDebit, currency)}. Podés guardar igual.`
              ]}
            />
          )}

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-800">
            <button type="button" onClick={onClose} disabled={saving} className={secondaryButtonClass}>
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving || isFormInvalid}
              className={primaryButtonClass}
            >
              {saving ? 'Guardando...' : tradeType === 'buy' ? 'Registrar compra' : 'Registrar venta'}
            </button>
          </div>
        </form>
      </ModalShell>

      {isAssetModalOpen && (
        <AssetModal
          asset={null}
          onClose={() => setIsAssetModalOpen(false)}
          onSaved={(createdAsset) => {
            setIsAssetModalOpen(false);
            onAssetsChanged?.();
            if (createdAsset?.id) {
              setAssetId(String(createdAsset.id));
            }
          }}
        />
      )}
    </>
  );
}
