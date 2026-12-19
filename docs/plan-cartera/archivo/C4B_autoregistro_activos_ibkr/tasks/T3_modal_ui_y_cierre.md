# [T3] Interfaz UI en Modal, Actualización de Documentación y Cierre

- **Fase / Plan:** `docs/plan-cartera/C4B_autoregistro_activos_ibkr/`
- **Dificultad:** Baja
- **Modelo Asignado:** `flash`
- **Auditoría Intermedia:** Fast-Check (Baja, luego `auditor_final` de cierre)
- **Archivos Permitidos:** `client/src/components/cartera/modals/IbkrImportModal.jsx`, `PROJECT_INDEX.md`
- **Contrato a Consumir:** Ver `00_CONTEXTO_FASE.md` §1 y §2.
- **Criterio de Aceptación:**
  1. En `client/src/components/cartera/modals/IbkrImportModal.jsx`:
     - Mostrar chip/banner de "Activos a registrar automáticamente" cuando `preview.assets_to_create` tenga elementos.
     - Botón principal de confirmación actualizado: *«Importar {N} operaciones (y registrar {M} activos)»*.
     - Eliminar cualquier advertencia bloqueante respecto a registrar previamente en catálogo.
  2. En `PROJECT_INDEX.md`:
     - Documentar la capacidad de auto-registro de activos desde IBKR Flex Query.
     - Actualizar cabecera a versión 1.9.1 / C4B completada.
- **Smoke Test Local:** `npm run build ; if ($?) { npm --prefix client run lint }`
- **Commit Previsto:** `feat(cartera-c4b): T3 interfaz de auto-registro y cierre en PROJECT_INDEX`
