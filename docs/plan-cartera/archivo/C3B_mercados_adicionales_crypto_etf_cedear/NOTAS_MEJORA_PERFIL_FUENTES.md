# Notas de Mejora: Fuentes de Perfil Cualitativo y Alta de Activos

> **Fecha:** 2026-10-19  
> **Objetivo:** Registro de especificación para la siguiente sesión sobre la obtención y distinción de perfiles de negocio en Cartera.

---

## 1. Contexto

Actualmente, la descripción cualitativa del activo (`description`), el `sector` y la `industry` se obtienen mediante la acción manual de **"Investigación exhaustiva"** (Deep Dive), que invoca `getYahooAssetProfile(ticker)` y encola los estados contables de Alpha Vantage.

Dado que **Yahoo Finance** no tiene la severa restricción de cupo diario que tiene Alpha Vantage (25 consultas diarias), se define la siguiente arquitectura de fuentes para el perfil:

---

## 2. Decisiones y Requerimientos

### A. Carga Automática de Yahoo Finance al Crear Activo
- **Momento:** Al dar de alta un activo (`POST /api/cartera/assets` o desde el buscador del catálogo).
- **Comportamiento:** Disparar en segundo plano (o durante el alta) `getYahooAssetProfile(ticker)`.
- **Efecto:** Si Yahoo Finance lo reconoce, completar inmediatamente:
  - `description` (resumen de negocio).
  - `sector` (sector oficial).
  - `industry` (industria oficial).
  - `website` (sitio web de la empresa, si aplica).
- De esta forma, **todos los activos creados tendrán su perfil cualitativo cargado desde el inicio**, sin necesidad de ejecutar un Deep Dive previo.

---

### B. Múltiples Fuentes en el Perfil (`Yahoo Finance` vs `Alpha Vantage Overview` vs `Manual`)
Dentro de la estructura de datos y en la interfaz de usuario (`AssetModal.jsx`):
1. **Yahoo Finance (`yahoo`)**:
   - Resumen cualitativo extenso del negocio y perfil general.
   - Fuente por defecto tras el alta del activo.
2. **Alpha Vantage (`alphavantage` - OVERVIEW)**:
   - Se obtiene **exclusivamente al ejecutar la "Investigación exhaustiva"** (Deep Dive), junto con los 3 estados contables (`INCOME_STATEMENT`, `BALANCE_SHEET`, `CASH_FLOW`).
   - Provee la visión oficial de Alpha Vantage (métricas fundamentales, ratios P/E, EPS, Beta y descripción oficial).
3. **Edición Manual / Tesis Propia (`manual`)**:
   - Siempre editable por el usuario.
   - **Invariante:** Las llamadas a APIs externas nunca deben sobreescribir lo que el usuario haya escrito o editado a mano en su descripción, tesis o notas.

---

### C. Visualización en la UI (`AssetModal.jsx`)
- En la pestaña **Perfil** de `AssetModal.jsx`:
  - Permitir ver las distintas fuentes disponibles mediante pestañas o un `SegmentedControl` / tags (ej: `[Yahoo Finance] [Alpha Vantage] [Manual]`).
  - Mostrar la procedencia y la fecha de última actualización de cada fuente.
  - Ofrecer botón para copiar el texto de la fuente automática al campo de edición manual si el usuario desea editarlo o adaptarlo.

---

## 3. Próximos Pasos para Implementar
1. Integrar `getYahooAssetProfile` en la ruta de creación de activos `server/routes/carteraAssets.js`.
2. Persistir o enlazar los snapshots de `OVERVIEW` de Alpha Vantage y `assetProfile` de Yahoo en `cartera_fundamentals`.
3. Extender la UI del modal de activo con el selector multi-fuente en la pestaña Perfil.
