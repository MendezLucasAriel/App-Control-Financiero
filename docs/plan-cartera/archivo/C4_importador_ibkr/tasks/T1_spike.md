# [T1] Spike con Export Real de IBKR (Sin Exponer Datos)

- **Fase / Plan:** `docs/plan-cartera/C4_importador_ibkr/`
- **Dificultad:** Baja
- **Modelo Asignado:** `flash`
- **Auditoría Intermedia:** Fast-Check (Baja)
- **Archivos Permitidos:** `docs/plan-cartera/C4_spike.md`
- **Contrato a Consumir:** Ver `00_CONTEXTO_FASE.md` §1 y `docs/plan-cartera/C4_importador_ibkr.md` §T1. Script de inspección estructural sin valores sensibles.
- **Criterio de Aceptación:**
  1. Ejecución del script de inspección en entorno local sobre el archivo CSV real provisto por el usuario fuera del repositorio.
  2. Generación del reporte `docs/plan-cartera/C4_spike.md` conteniendo el recuento de filas, formas de fecha y campos disponibles sin exponer montos, tickers, cuentas ni datos confidenciales.
  3. Verificación de que no existen líneas previas al encabezado que requieran adaptaciones especiales y que las columnas coinciden con `IBKR_COLUMN_ALIASES`.
- **Smoke Test Local:** `Test-Path docs\plan-cartera\C4_spike.md`
- **Commit Previsto:** `docs(cartera-c4): T1 resultado del spike del Flex Query`
