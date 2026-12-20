# .MEMORY: Arquitectura e Invariantes del Proyecto — App-Control-Financiero

> Resumen ejecutivo de arquitectura e invariantes (< 120 líneas).
> Lectura obligatoria para Orquestador y Subagentes antes de analizar tareas.

---

## 1. CAPA 1: Invariantes de Negocio / Dominio (Inmutables)

1. **Precisión Numérica y Monedas**:
   - Monedas admitidas en ledger, cuentas y saldos: `'ARS' | 'USD' | 'USDT'`.
   - Montos fiduciarios (`amount`, `price_per_unit`, `fees`): `number` redondeados con `roundMoney(val, currency)` (ARS/USD a 2 decimales, USDT a 6).
   - Cantidades de activos (`quantity`): `string` exacto hasta 12 decimales. **PROHIBIDO** `Number(qty)` / `parseFloat(qty)` / `+qty` en backend; usar siempre `server/utils/decimal.js` (`big.js`).
2. **Saldos, Posiciones y Libro Mayor**:
   - **Nunca** guardar saldos ni tenencias calculadas en tablas (`accounts` o `assets`).
   - Saldo líquido = `SUM(account_movements.amount)` (`date <= hoy`) + transacciones vinculadas (excluyendo espejo vía `mirrorIncomeExclusionSql()`).
   - Posiciones, PPP (`avgCost`), costo base y PnL se calculan on-the-fly con `replayPositions()`.
3. **Validaciones Operativas**:
   - Saldo líquido insuficiente **NO bloquea** la operación (retorna 200/201 con `warnings: [...]`).
   - Venta mayor a tenencia (`INSUFFICIENT_QUANTITY`) **SÍ bloquea** con `400 Bad Request` y rollback inmediato.
4. **Seguridad, Privacidad y Archivos Intocables**:
   - **PROHIBIDO** leer, modificar, commitear o borrar `data/finanzas.db` (base personal real), `.env` y `uploads/*`.
   - **PROHIBIDO** modificar `server/routes/analytics.js` (Dashboard/proyecciones).
   - Datos privados nunca se envían a APIs externas ni LLMs; solo tickers públicos o identificadores de activos.

---

## 2. CAPA 2: Invariantes de Stack Tecnológico y Entorno Actual

1. **Entorno y Shell (Windows 11 / PowerShell 5.1)**:
   - **NO existe el operador `&&`**. Encadenar comandos con `;` o `if ($?) { ... }`.
   - Para llamadas HTTP por consola usar `curl.exe` o `Invoke-RestMethod` (`curl` es alias de `Invoke-WebRequest`).
2. **Backend (Node.js >=22.5 + Express 4 + SQLite nativo)**:
   - ES Modules (`"type": "module"`), siempre con extensión `.js` en imports locales. Escucha en `127.0.0.1:3001`.
   - SQLite síncrono nativo (`node:sqlite` -> `DatabaseSync`).
   - Escritura multi-tabla con `withTransaction(() => { ... })` **100% síncrono** (prohibido `async`/`await` adentro).
   - Esquema evoluciona exclusivamente con `addColumnIfMissing()`. **PROHIBIDO** seeds automáticos en `server/db.js`.
   - IDs autoincrementales: `Number(info.lastInsertRowid)`.
   - Rutas Express: literales antes que parametrizadas (`/:id`). Respuestas `{ success: true, data, warnings? }` o `{ success: false, error: '...' }`.
3. **Frontend (React 19 + Vite 8 + Tailwind CSS 4)**:
   - SPA en `localhost:5173`. HTTP exclusivamente vía `client/src/services/api.js`.
   - Formateo con `client/src/utils/format.js` (**prohibido alterar la firma de `formatCurrency`**).
   - Primitivas en `client/src/components/common/ui.jsx`. Íconos permitidos de `lucide-react` listados en `AGENTS.md` §8.
   - Sin librerías nuevas, sin `localStorage`/`sessionStorage` y sin librerías de estado global.
4. **Testing Aislado y Comandos Oficiales**:
   - `npm test` corre sobre base temporal aislada (`process.env.FINANZAS_DB_PATH` y `MARKET_DB_PATH` vía `run-tests.js`). Prohibido `node --test` directo.
   - Suite oficial: `npm test ; npm run build ; npm --prefix client run lint`.
5. **Idioma y Convenciones**:
   - Comentarios de código en inglés. Textos de interfaz y mensajes de error en castellano rioplatense.
