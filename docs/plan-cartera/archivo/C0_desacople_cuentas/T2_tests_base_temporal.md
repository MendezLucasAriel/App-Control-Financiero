# C0 · Tarea T2: Tests sobre base temporal (D19)

> **Fase:** C0 (Desacople de Cuentas)  
> **Rama de trabajo:** `feat/cartera-c0-desacople-cuentas`  
> **Commit de la tarea:** `feat(cartera-c0): T2 correr tests sobre base temporal`

---

## 1. Prerrequisitos
- [ ] Tarea T1 commiteada (`docs(cartera-c0): T1 aplicar cambios a AGENTS.md`).
- [ ] `git status` está limpio.

## 2. Archivos permitidos
| Archivo | Acción |
|---|---|
| `server/db.js` | MODIFICAR (únicamente la línea de `dbPath`) |
| `server/scripts/run-tests.js` | CREAR |
| `package.json` (raíz) | MODIFICAR (únicamente el script `"test"`) |

---

## 3. Instrucciones detalladas

### 2.1 `server/db.js`
En [`server/db.js`](file:///c:/Users/santi/Documents/GitHub/App-Control-Financiero/server/db.js), reemplazar **solo** esta línea:
```js
const dbPath = path.join(dataDir, 'finanzas.db');
```
por **exactamente**:
```js
// FINANZAS_DB_PATH is only set by server/scripts/run-tests.js (throwaway test database).
const dbPath = process.env.FINANZAS_DB_PATH || path.join(dataDir, 'finanzas.db');
```

### 2.2 `server/scripts/run-tests.js`
Crear el archivo [`server/scripts/run-tests.js`](file:///c:/Users/santi/Documents/GitHub/App-Control-Financiero/server/scripts/run-tests.js) con **exactamente** este contenido:
```js
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Runs the backend test suite against a throwaway SQLite file, never data/finanzas.db.
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'finanzas-test-'));
const dbPath = path.join(tmpDir, 'finanzas.test.db');
process.env.FINANZAS_DB_PATH = dbPath;

// Create the schema once, before the test files run in parallel.
const { db, initDatabase } = await import('../db.js');
initDatabase();
db.close();

const result = spawnSync(process.execPath, ['--test', 'server/**/*.test.js'], {
  stdio: 'inherit',
  env: { ...process.env, FINANZAS_DB_PATH: dbPath }
});

fs.rmSync(tmpDir, { recursive: true, force: true });
process.exit(result.status ?? 1);
```

### 2.3 `package.json`
En [`package.json`](file:///c:/Users/santi/Documents/GitHub/App-Control-Financiero/package.json), dentro de `"scripts"`, reemplazar **solo** la línea de `"test"`:
```json
"test": "node --test \"server/**/*.test.js\""
```
por **exactamente**:
```json
"test": "node server/scripts/run-tests.js"
```

---

## 4. Checks de verificación

Ejecutar en PowerShell:
```powershell
# 1. Registrar timestamp de la base real antes de la prueba:
$antes = (Get-Item data\finanzas.db).LastWriteTime

# 2. Correr los tests con el nuevo runner:
npm test

# 3. Confirmar que la base real no fue tocada:
(Get-Item data\finanzas.db).LastWriteTime -eq $antes
# Debe responder True.

# 4. Verificar que no hayan quedado carpetas residuales en TEMP:
Get-ChildItem $env:TEMP -Filter "finanzas-test-*"
# No debe listar ninguna carpeta.
```

> ⚠️ Si un test que pasaba en `main` **falla solo con la base temporal** (por ejemplo, porque dependía de datos reales existentes), **detenerse y avisar** con el nombre del test. No modificarlo.

---

## 5. Commit
```bash
git add server/db.js server/scripts/run-tests.js package.json
git commit -m "feat(cartera-c0): T2 correr tests sobre base temporal"
```

---

## 6. Hand-off Prompt para el siguiente paso (T3)
*(El implementador debe copiar y pegar este prompt para continuar con la tarea siguiente):*

```text
Continuamos con la fase C0 de Cartera (Desacople de Cuentas).
La tarea T2 ya está finalizada y commiteada con `feat(cartera-c0): T2 correr tests sobre base temporal`.

Ahora implementá la tarea T3 siguiendo al pie de la letra el archivo:
docs/plan-cartera/C0_desacople_cuentas/T3_fx_y_account_queries.md

Recordá respetar las reglas de AGENTS.md, tocar únicamente los archivos permitidos, correr los checks y hacer el commit indicado al finalizar. Al terminar, dejame el prompt para T4.
```
