# Plan de Implementación: Pestaña Independiente de Cuentas (Modo Simplificado)

> **Objetivo:** Ofrecer una experiencia ágil y directa para usuarios no técnicos centrada en sus cuentas y saldos diarios, manteniendo a su vez la vista integrada dentro de Patrimonio & Inversiones.

---

## 1. Decisiones Tomadas con el Usuario
1. **Navegación:**
   - La nueva pestaña se llamará **"Cuentas"** y se ubicará en el menú principal entre **"Transacciones"** y **"Gastos Fijos"**.
   - En **"Patrimonio & Inversiones"**, la primera subpestaña continuará existiendo y funcionando exactamente igual (vista completa con acceso a cotizaciones, portafolio y detalle avanzado).
2. **Nivel de Funcionalidad para Cuentas:**
   - Modo simplificado y accesible para el día a día:
     - Tarjetas de cuentas agrupadas por tipo (Bancos, Billeteras, Efectivo, Brokers) con sus saldos en ARS/USD.
     - Botón y modal de **Nueva Cuenta**.
     - Botón y modal de **Transferencia** entre cuentas.
     - Botón y modal de **Ajuste de Saldo**.
     - Edición rápida de cuentas.
     - Se omiten deliberadamente en la vista simplificada los botones de alta complejidad técnica que no corresponden al día a día (ej. reconfiguración técnica de cotizaciones FX manuales o mapeo avanzado de medios de pago).

---

## 2. Archivos Afectados (Solo Frontend)
- `client/src/components/AccountsView.jsx` *(Nuevo)*: Vista limpia y enfocada que consume los servicios de cuentas ya existentes.
- `client/src/components/Header.jsx`:
  - Agregar botón de navegación "Cuentas" con ícono `Landmark` o `Wallet` entre Transacciones y Gastos Fijos.
- `client/src/App.jsx`:
  - Registrar estado `activeTab === 'accounts'`.
  - Importar y renderizar `<AccountsView />` con soporte de `refreshKey` y eventos en vivo (SSE).
- `PROJECT_INDEX.md`:
  - Actualizar el árbol de componentes frontend y el mapa de navegación.

---

## 3. Plan de Tareas Paso a Paso

### Tarea 1: Crear `AccountsView.jsx`
- Reutilizar la lógica y modales de `NetWorthPanel.jsx` (`AccountCard`, `AccountModal`, `TransferModal`, `AdjustmentModal`).
- Presentar un encabezado amigable con selector de moneda (ARS/USD), saldo líquido total, y accesos rápidos: **Transferir**, **Ajustar Saldo**, **Nueva Cuenta**.
- Listado visual de cuentas activas y archivadas (con toggle para ver archivadas).

### Tarea 2: Integrar navegación en `Header.jsx` y `App.jsx`
- En `Header.jsx`: insertar el botón `Cuentas` inmediatamente después de `Transacciones`.
- En `App.jsx`: agregar el caso en la vista principal (`activeTab === 'accounts'`), pasando props de refresco y sincronización.

### Tarea 3: Verificación y Pruebas
- Ejecutar `npm test` para asegurar que ningún test unitario se vea afectado.
- Ejecutar `npm run build` para garantizar cero errores de transpilación/Vite.
- Ejecutar `npm --prefix client run lint` para validar que cumple con las reglas de linter de React.
- Verificación manual del funcionamiento de transferencias, creación y ajustes de saldo.

### Tarea 4: Actualizar `PROJECT_INDEX.md`
- Documentar la nueva pestaña y el componente en el índice de arquitectura.
