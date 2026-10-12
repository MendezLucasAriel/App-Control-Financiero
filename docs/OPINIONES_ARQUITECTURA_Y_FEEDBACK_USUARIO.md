# 💬 Evaluaciones de Arquitectura: Agente Especialista FinTech y Feedback Funcional de Usuario

Este documento compila las opiniones técnicas, evaluaciones de alternativas de diseño y el feedback funcional sobre la evolución de la aplicación discutidos en el proyecto.

---

## 1. 🏛️ Evaluación del Especialista FinTech: Predeterminación y Versionado de Medios de Pago

Ante el requerimiento de permitir que cada gasto fijo tenga una cuenta o billetera predeterminada (en lugar de forzar Mercado Pago por defecto) sin alterar el medio de pago utilizado en meses anteriores, el auditor analizó tres alternativas de arquitectura:

### Opción A: Columna simple en la tabla maestra `fixed_expenses`
- **Diagnóstico del Auditor**: ❌ **Descartada**.
- **Justificación**: Si en octubre se cambia el gimnasio de Ualá a Supervielle, cualquier mes pasado que haya quedado sin pagar (o si se desmarca un pago por corrección) cambiaría retroactivamente a Supervielle, violando el principio de inmutabilidad histórica.

### Opción B: Versionado Temporal en `fixed_expense_versions`
- **Diagnóstico del Auditor**: ✅ **Aprobada**.
- **Justificación**: La aplicación ya dispone de un motor de vigencia temporal para los aumentos de precio (`effective_from` / `effective_to`). El medio de pago pactado forma parte del mismo contrato que el precio: de julio a septiembre el acuerdo fue *\$X con Ualá*; desde octubre pasa a ser *\$X con Supervielle*.

### Opción C: Modelo Híbrido (Versionado Temporal + Override en el Momento del Pago)
- **Diagnóstico del Auditor**: 🏆 **Recomendación Máxima**.
- **Justificación**: En la vida cotidiana, un usuario puede tener su gasto fijo configurado por defecto con Supervielle a partir de octubre, pero si en un mes particular la tarjeta rebotó o se abonó en efectivo en mostrador, debe ser posible cambiar el medio de pago **únicamente para ese pago específico**, sin alterar la configuración estructural ni crear una nueva versión de contrato.

### Principio Rector: "Doble Verdad Histórica"
1. **Meses ya pagados**: La verdad contable reside en la fila de `transactions` generada en su momento. No existe alteración retroactiva.
2. **Meses pendientes o futuros**: La verdad reside en la versión activa de `fixed_expense_versions` correspondiente a ese período.

---

## 2. 👤 Feedback Funcional del Usuario (Criterio de Experiencia de Usuario)

El usuario validó la propuesta con las siguientes especificaciones operativas para minimizar la fricción:

1. **Flujo de Pago por Defecto (Un Clic)**:
   - Al presionar el botón de pago mensual, la acción debe comportarse de forma inmediata debitando de la cuenta predeterminada para no añadir pasos innecesarios.
2. **Selector de Excepción (Override Mensual)**:
   - Debe existir un desplegable o selector rápido para que, si en ese mes específico se usó otra cuenta, se pueda cambiar antes de registrar el pago.
3. **Edición Estructural Separada**:
   - Debe existir un botón dedicado de configuración/edición de parámetros para modificar el medio predeterminado a futuro sin confundirlo con la acción de pago del mes.
4. **Impacto en Saldos Patrimoniales**:
   - Cada pago de gasto fijo impacta directamente en el ledger del módulo de patrimonio y cuentas bancarias, reflejando el débito exacto en la cuenta elegida.
