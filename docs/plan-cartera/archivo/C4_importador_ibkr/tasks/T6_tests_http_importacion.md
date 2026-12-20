# [T6] Batería de Tests HTTP de Integración (`carteraImport.test.js`)

- **Fase / Plan:** `docs/plan-cartera/C4_importador_ibkr/`
- **Dificultad:** Media
- **Modelo Asignado:** `flash`
- **Auditoría Intermedia:** Requerida (`auditor_intermediate`)
- **Archivos Permitidos:** `server/routes/carteraImport.test.js`
- **Contrato a Consumir:** Ver `00_CONTEXTO_FASE.md` §1 y §2 (Rutas en `/api/cartera/import`, `/api/cartera/trades`, `/api/accounts`, test runner nativo `node:test`).
- **Criterio de Aceptación:**
  1. Crear `server/routes/carteraImport.test.js` con datos 100% sintéticos e inventados (sin datos reales de IBKR ni cuentas del usuario).
  2. Cubrir los 8 casos de prueba obligatorios:
     - **Caso 1 (Preview):** Con activo registrado (`ZZI1`) y no registrado (`ZZI2`) → filas marcadas como `new`, `unmapped`, `invalid` (por tipo de activo no STK o moneda no coincidente).
     - **Caso 2 (Confirm sin cuenta destino):** Intento de confirmación con `account_map: {}` devuelve HTTP 400.
     - **Caso 3 (Confirmación exitosa):** Importación de compra exitosa, verificación de `source = 'ibkr'` en trade, impacto negativo en saldo de cuenta y asignación de `ibkr_conid` en listing.
     - **Caso 4 (Idempotencia y duplicados):** Segundo preview detecta filas como `duplicate`; segundo confirm rechaza con 400 al no haber nuevas.
     - **Caso 5 (Reconocimiento por conid):** Reconocimiento de activo incluso si el ticker fue modificado en catálogo mientras mantenga el `Conid`.
     - **Caso 6 (Sobreventa y bloqueo):** Venta sin compra previa es rechazada con 400 (`INSUFFICIENT_QUANTITY`) y la base no registra lotes corruptos.
     - **Caso 7 (Deshacer lotes):** `DELETE /batches/:id` revierte movimientos y trades; segundo DELETE responde 404; si existe venta manual posterior que depende del lote, responde 400 impidiendo inconsistencias.
     - **Caso 8 (Validación de payload):** Rechazo de strings vacíos o CSV sin cabeceras Trades con HTTP 400.
  3. Limpieza de datos en bloque `finally` para no contaminar la base de pruebas.
- **Smoke Test Local:** `node --test server/routes/carteraImport.test.js`
- **Commit Previsto:** `test(cartera-c4): T6 tests HTTP del importador`
