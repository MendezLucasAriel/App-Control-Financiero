# F4C · Cotizaciones CCL y Cripto automáticas desde dolarapi.com (OPCIONAL)

**Branch:** `feat/inv-f4c-dolarapi`
**Objetivo (decisión 5):** un botón que trae las cotizaciones **CCL** y **Cripto** del día desde `dolarapi.com` y las guarda en `fx_rates` (`source = 'dolarapi'`). **Sin tareas programadas**: solo se actualiza cuando el usuario toca el botón.
**Se puede implementar en cualquier momento después de F1B.**

## Contexto a leer
- `docs/plan-inversiones/00_FLUJO_DE_TRABAJO.md`
- `server/routes/accounts.js` (endpoints `/fx-rates`)
- `client/src/components/investments/NetWorthPanel.jsx`, `modals/FxRateModal.jsx`

## Archivos permitidos
| Archivo | Acción |
|---|---|
| `server/routes/accounts.js` | MODIFICAR: 1 endpoint |
| `client/src/services/api.js` | MODIFICAR: 1 función |
| `client/src/components/investments/NetWorthPanel.jsx` | MODIFICAR: 1 botón |
| `client/src/components/investments/modals/FxRateModal.jsx` | MODIFICAR: mostrar `source` |
| `PROJECT_INDEX.md` | MODIFICAR |

## Privacidad / seguridad
- La llamada sale **del backend** (no del navegador), es un `GET` sin parámetros y **no envía ningún dato del usuario**.
- No se agregan dependencias: se usa el `fetch` nativo de Node 22.
- Documentar en `PROJECT_INDEX.md` que es la única llamada saliente del módulo.

---

## T1 · Backend: `POST /api/accounts/fx-rates/fetch`
Declararlo junto a las otras rutas `/fx-rates` (antes de las rutas `/:id`). Implementación exacta:

```js
const DOLARAPI_URLS = {
  ccl: 'https://dolarapi.com/v1/dolares/contadoconliqui',
  cripto: 'https://dolarapi.com/v1/dolares/cripto'
};

router.post('/fx-rates/fetch', async (req, res) => {
  try {
    const saved = [];
    const errors = [];
    const upsert = db.prepare(`
      INSERT INTO fx_rates (date, rate_type, ars_per_usd, source) VALUES (?, ?, ?, 'dolarapi')
      ON CONFLICT(date, rate_type) DO UPDATE SET ars_per_usd = excluded.ars_per_usd, source = excluded.source
    `);

    for (const [rateType, url] of Object.entries(DOLARAPI_URLS)) {
      try {
        const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const json = await response.json();
        const value = Number(json.venta);
        const date = String(json.fechaActualizacion || '').slice(0, 10);
        if (!(value > 0) || !isValidDate(date)) throw new Error('respuesta inválida');
        upsert.run(date, rateType, value);
        saved.push(db.prepare('SELECT * FROM fx_rates WHERE date = ? AND rate_type = ?').get(date, rateType));
      } catch (e) {
        errors.push(`${rateType.toUpperCase()}: ${e.message}`);
      }
    }

    if (saved.length === 0) {
      return res.status(502).json({ success: false, error: `No se pudo obtener la cotización. ${errors.join(' · ')}` });
    }
    res.json({ success: true, data: saved, warnings: errors });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});
```
- Se usa el valor **`venta`** (el precio al que comprás dólares).

**Check:** `Invoke-RestMethod -Method Post http://127.0.0.1:3001/api/accounts/fx-rates/fetch` devuelve 2 filas (con internet).
**Commit:** `feat(inv-f4c): T1 endpoint de cotizaciones desde dolarapi`

---

## T2 · Frontend
- `api.js`: `export const fetchRatesFromDolarApi = () => sendJson('POST', `${API_BASE}/accounts/fx-rates/fetch`);`
- `NetWorthPanel.jsx`, en la tira de cotización: agregar un botón secundario con `RotateCcw` y el texto "Actualizar CCL y Cripto". Mientras carga muestra `Loader2` animado. Al terminar:
  - éxito → `onChanged()` y, si hay `warnings`, mostrarlos en un `WarningBox` debajo de la tira.
  - error → `ErrorBox` con `res.error`.
- `FxRateModal.jsx`: en la lista "Últimas cotizaciones", mostrar el `source` como chip chico ("manual" / "dolarapi").

**Commit:** `feat(inv-f4c): T2 botón de actualización de cotizaciones`

---

## T3 · PROJECT_INDEX
Endpoint nuevo + nota de llamada saliente a dolarapi.com.
**Commit:** `docs(inv-f4c): actualizar PROJECT_INDEX`

---

## Verificación manual
- [ ] Con internet: el botón carga CCL y Cripto con la fecha del día y el consolidado se actualiza.
- [ ] Sin internet: se ve el error 502 en el `ErrorBox`, sin crashear.
- [ ] Tocar el botón dos veces el mismo día no duplica filas (upsert).
