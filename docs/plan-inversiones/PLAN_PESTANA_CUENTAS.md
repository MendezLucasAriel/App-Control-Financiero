# Plan y Especificación: Pestaña Integral de Cuentas (Full Hub)

> **Objetivo:** Consolidar en la pestaña **"Cuentas"** toda la funcionalidad de gestión de liquidez diaria, medios de pago, conversiones cambiarias (FX) e historial operativo antes del eventual retiro del módulo de inversiones, manteniendo por ahora la pestaña *Patrimonio & Inversiones* intacta y sin romper dependencias.

---

## 1. Decisiones de Diseño Tomadas
1. **Navegación:**
   * La pestaña **"Cuentas"** se ubica en el menú principal entre **"Transacciones"** y **"Gastos Fijos"**.
   * En **"Patrimonio & Inversiones"**, la pestaña continúa existiendo y funcionando en paralelo.
2. **Botonera Completa de 5 Acciones:**
   * `+ Nueva cuenta` (`AccountModal`): Creación y edición de cuentas (Bancos, Billeteras, Efectivo, Brokers).
   * `➔ Transferir` (`TransferModal`): Transferencias entre cuentas propias con soporte de comisiones.
   * `⟲ Convertir moneda` (`ConversionModal`): Operaciones FX (compra/venta de USD o USDT entre cuentas).
   * `✎ Ajustar saldo` (`AdjustmentModal`): Corrección manual de saldo para cualquier cuenta.
   * `🏷 Vincular medios de pago` (`PaymentMethodMappingModal`): Asignación de cuenta débito para cada medio de pago.
3. **Métricas de Liquidez Directa:**
   * Saldos líquidos visibles en sus monedas originales: Disponible en Pesos (ARS), Disponible en Dólares (USD) y Disponible en Cripto (USDT).
4. **Tarjetas de Cuentas:**
   * Generadas mediante `AccountCard.jsx` con ícono, tipo, saldos desglosados, botón directo de `Ajustar` y clic para editar.
5. **Historial Operativo en la Misma Pantalla (`AccountsHistory.jsx`):**
   * Integrado al pie de la vista con filtro selector por cuenta y 3 pestañas:
     * **Conversiones FX:** Tabla de compra/venta de divisas + Panel de **Dólar Promedio Ponderado** (`UsdAveragePanel.jsx`).
     * **Transferencias:** Tabla de transferencias entre cuentas.
     * **Movimientos:** Tabla de ajustes y movimientos de cuenta directos.
   * Botón de anular/eliminar operación para cada registro.

---

## 2. Archivos Involucrados
* `client/src/components/AccountsView.jsx`: Vista contenedora principal.
* `client/src/components/AccountsHistory.jsx`: Componente de historial con las 3 pestañas operativas y Dólar Promedio.
* `client/src/components/investments/AccountCard.jsx`: Tarjeta visual de cuenta individual.
* `client/src/components/investments/modals/*`: Modales de operación reutilizados (Opción A).
* `PROJECT_INDEX.md`: Mapa arquitectónico sincronizado.
