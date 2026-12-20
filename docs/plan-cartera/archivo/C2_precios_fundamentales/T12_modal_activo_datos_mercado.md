# C2 · Tarea T12: Sección "Datos de mercado", DCF y precio manual en `AssetModal.jsx`

> **Fase:** C2 (Precios, fundamentales y valuación DCF)  
> **Rama de trabajo:** `feat/cartera-c2-precios`  
> **Commit de la tarea:** `feat(cartera-c2): T12 datos de mercado y precio manual en AssetModal`

---

## 1. Prerrequisitos
- [ ] Tarea T11 commiteada (`feat(cartera-c2): T11 columnas de mercado en Catálogo`).
- [ ] `git status` está limpio.

## 2. Archivos permitidos
| Archivo | Acción | Coordenadas |
|---|---|---|
| `client/src/components/cartera/modals/AssetModal.jsx` | MODIFICAR | Imports (`L1-L20`), estados de precio manual y bloque `"Datos de mercado"` antes de `"Sección Cotizaciones"` (`L288-L293`) |

---

## 3. Instrucciones detalladas

### 3.1 Modificar `client/src/components/cartera/modals/AssetModal.jsx`
En [`client/src/components/cartera/modals/AssetModal.jsx`](file:///c:/Users/santi/Documents/GitHub/App-Control-Financiero/client/src/components/cartera/modals/AssetModal.jsx):

1. **Imports adicionales**:
   - Desde `../../../utils/format`: `formatDate`, `formatMoney`, `formatPct`, `formatDecimal`, `normalizeDecimalInput`.
   - Desde `../labels`: `ASSET_CLASSES`, `CALLS`, `COMMON_EXCHANGES`, `PRICE_SOURCE_LABELS`, `VALUATION_SIGNAL_LABELS`, `ageLabel`, `valuationSignalClass`.
   - Desde `../../../services/api`: `setCarteraManualPrice`, `deleteCarteraManualPrice`, `fetchCarteraAsset`.

2. **Estados y handlers para Precio Manual** (de la cotización principal `primaryListing = listings.find((l) => l.is_primary) || listings[0]`):
   - Estado local `assetData` inicializado con `asset` (que se refresca con `fetchCarteraAsset(asset.id)` tras guardar o borrar un precio manual, y notifica al padre llamando también o marcando cambio al cerrar/guardar).
   - `manualPriceInput` (string, inicializado con `asset.manual_price ? String(asset.manual_price.price) : ''`).
   - `manualDateInput` (string, inicializado con `asset.manual_price?.as_of?.slice(0, 10) || new Date().toISOString().slice(0, 10)`).
   - `savingManualPrice` (boolean).
   - Handler `handleSaveManualPrice`: llama a `setCarteraManualPrice(primaryListing.id, { price: normalizeDecimalInput(manualPriceInput), date: manualDateInput })`. Si devuelve `success: true`, recarga el activo con `fetchCarteraAsset(asset.id)` para actualizar `assetData` (`price`, `manual_price`, `fundamentals`).
   - Handler `handleDeleteManualPrice`: confirma con `window.confirm('¿Quitar el precio manual?')` y llama a `deleteCarteraManualPrice(primaryListing.id)`.

3. **Sección `"Datos de mercado"`** (entre los campos del formulario y la sección `"Cotizaciones"`, en `L288`):
   Renderizar una tarjeta `bg-slate-950/40 border border-slate-800 rounded-xl p-4 space-y-4` con:
   - **Precio actual**:
     - Valor (`formatMoney(currentPrice.price, currentPrice.currency, { maxDecimals: currentPrice.price < 1 ? 6 : 2 })`), fuente (`PRICE_SOURCE_LABELS[currentPrice.source]`) y fecha (`formatDate(currentPrice.as_of.slice(0, 10))`), o `"Sin precio"`.
   - **Precio manual (cotización principal)**:
     - Input de monto con `inputMode="decimal"` (normalizado con `normalizeDecimalInput`), input `type="date"` (default hoy) y botón `"Guardar precio manual"` (`secondaryButtonClass`).
     - Si existe `manual_price`, mostrar `"Manual: {formatMoney(manual_price.price, manual_price.currency)} del {formatDate(manual_price.as_of.slice(0, 10))}"` y botón `"Quitar precio manual"`.
   - **Fundamentales** (grilla de 2 o 3 columnas, etiqueta en `text-slate-400` y valor en `text-slate-200`):
     - `"PE forward"` (`formatDecimal(f.pe_forward, 1)`), `"PE trailing"` (`formatDecimal(f.pe_trailing, 1)`), `"PEG"` (`formatDecimal(f.peg, 2)`), `"EV/EBITDA"` (`formatDecimal(f.ev_to_ebitda, 1)`), `"ROE"` (`formatPct(f.roe * 100, { signed: false, decimals: 1 })`), `"ROIC"` (`formatPct(f.roic * 100, { signed: false, decimals: 1 })`), `"Margen bruto"`, `"Margen operativo"`, `"Margen neto"`, `"FCF yield"`, `"Deuda Neta / EBITDA"` (`formatDecimal(f.net_debt_to_ebitda, 2)`), `"Recompra anual (Buyback)"` (`formatPct(f.buyback_yield * 100, { signed: true, decimals: 1 })`), `"Dividend yield"` (`formatPct(f.dividend_yield * 100, { signed: false, decimals: 2 })`), `"Rango 52 sem."` (`f.week_52_low && f.week_52_high ? ... : '—'`), `"Precio objetivo"` (`formatMoney(f.analyst_target, f.target_currency)`), `"Upside"`, `"Market cap"` (`formatMoney(f.market_cap, f.target_currency, { maxDecimals: 0 })`).
   - **Motor de Valuación DCF y Múltiplos** (si `f?.valuation` no es `null`):
     - Sub-bloque compacto mostrando:
       - **Señal Cuantitativa**: `VALUATION_SIGNAL_LABELS[f.valuation.signal]` con `valuationSignalClass(f.valuation.signal)`.
       - **Valor Justo Ponderado (50/50)**: `formatMoney(f.valuation.blended_fair_value, f.target_currency || 'USD')`.
       - **Precio Justo Múltiplos**: `formatMoney(f.valuation.multiples_model.fair_value_multiples, f.target_currency || 'USD')`.
       - **Valor Intrínseco DCF (Salida / Gordon)**: `${formatMoney(f.valuation.dcf_model.dcf_intrinsic_exit_multiple, f.target_currency || 'USD')} / ${formatMoney(f.valuation.dcf_model.dcf_intrinsic_gordon, f.target_currency || 'USD')}`.
       - **Margen de Seguridad (`MoS`)**: `formatPct(f.valuation.margin_of_safety_pct)`.
       - **Zona de Compra (`Buy Zone ≤`)**: `formatMoney(f.valuation.entry_buy_zone_below, f.target_currency || 'USD')`.
       - **WACC estimado**: `formatPct(f.valuation.inputs.wacc * 100, { signed: false, decimals: 1 })`.
   - **Consenso de analistas**:
     - `"Compra fuerte {strong_buy} · Compra {buy} · Mantener {hold} · Venta {sell} · Venta fuerte {strong_sell}"`, o `"Sin datos de analistas"`.
   - **Pie de fuente**:
     - En `text-xs text-slate-500`: `"Fuente: Alpha Vantage · actualizado {ageLabel(f.overview_fetched_at)}"` y, si hay `statements_period`, `"· último balance {formatDate(f.statements_period)}"`.
     - Si `fundamentals` es `null`: `"Todavía no hay fundamentales. Se completan solos en la próxima actualización (hasta 20 consultas por día)."`.

---

## 4. Checks de verificación
```powershell
npm run build ; if ($?) { npm --prefix client run lint }
# Build y lint sin errores nuevos.
```

---

## 5. Commit
```powershell
git add client/src/components/cartera/modals/AssetModal.jsx
git commit -m "feat(cartera-c2): T12 datos de mercado y precio manual en AssetModal"
```

---

## 6. Hand-off Prompt para T13
```text
Continuamos con la fase C2 de Cartera (Precios, fundamentales y valuación DCF).
La tarea T12 ya está finalizada y commiteada con `feat(cartera-c2): T12 datos de mercado y precio manual en AssetModal`.

Ahora implementá la tarea T13 (última de la fase) siguiendo al pie de la letra el archivo:
docs/plan-cartera/C2_precios_fundamentales/T13_documentacion.md

Recordá respetar las reglas de AGENTS.md, tocar únicamente los archivos permitidos, correr todos los checks finales y hacer el commit indicado al finalizar.
```
