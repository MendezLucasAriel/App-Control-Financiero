import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { parseReasoningAndJson } from './llmAdapter.js';

const execFileAsync = promisify(execFile);

export const DEFAULT_LMSTUDIO_URL = 'http://127.0.0.1:1234/v1';
export const DEFAULT_LMSTUDIO_TTL_SECONDS = 300;
export const DEFAULT_LMSTUDIO_CONTEXT = 6144;
export const DEFAULT_VRAM_SAFETY_MARGIN_MB = 768;

/**
 * Normalizes and validates that the LM Studio URL points exclusively to localhost/127.0.0.1.
 * Keeps financial receipt data strictly on the local machine.
 */
export function normalizeLocalLmStudioUrl(rawUrl) {
  const input = (rawUrl && String(rawUrl).trim()) || DEFAULT_LMSTUDIO_URL;
  let parsed;
  try {
    parsed = new URL(input);
  } catch {
    throw new Error('La URL de LM Studio no es válida. Ejemplo esperado: http://127.0.0.1:1234/v1');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('La URL de LM Studio debe usar protocolo http:// o https://');
  }

  const host = parsed.hostname.toLowerCase();
  if (host !== '127.0.0.1' && host !== 'localhost' && host !== '::1' && host !== '[::1]') {
    throw new Error('Por privacidad, LM Studio solo puede apuntar a localhost o 127.0.0.1.');
  }

  // Strip trailing /chat/completions or trailing slashes, and ensure /v1 base
  let cleanPath = parsed.pathname.replace(/\/+$/, '');
  cleanPath = cleanPath.replace(/\/chat\/completions$/i, '');
  cleanPath = cleanPath.replace(/\/models$/i, '');
  if (!cleanPath || cleanPath === '') {
    cleanPath = '/v1';
  }

  return `${parsed.protocol}//${parsed.host}${cleanPath}`;
}

export function getLmStudioRootUrl(v1BaseUrl) {
  return normalizeLocalLmStudioUrl(v1BaseUrl).replace(/\/v1$/i, '');
}

/**
 * Default command runner using child_process.execFile (no shell injection).
 */
export async function defaultExecRunner(cmd, args = [], timeoutMs = 10000) {
  const { stdout, stderr } = await execFileAsync(cmd, args, {
    timeout: timeoutMs,
    windowsHide: true,
    maxBuffer: 4 * 1024 * 1024
  });
  return { stdout: stdout || '', stderr: stderr || '' };
}

/**
 * Resolves the lms executable path on Windows/Linux/macOS.
 */
export function resolveLmsBinary() {
  if (process.env.LMS_CLI_PATH && fs.existsSync(process.env.LMS_CLI_PATH)) {
    return process.env.LMS_CLI_PATH;
  }
  const homeBin = path.join(os.homedir(), '.lmstudio', 'bin', process.platform === 'win32' ? 'lms.exe' : 'lms');
  if (fs.existsSync(homeBin)) {
    return homeBin;
  }
  return process.platform === 'win32' ? 'lms.exe' : 'lms';
}

/**
 * Parses `nvidia-smi --query-gpu=name,memory.total,memory.free,memory.used --format=csv,noheader,nounits`.
 * Returns the GPU with the most free VRAM (useful for multi-GPU rigs).
 */
export function parseNvidiaSmiOutput(stdout) {
  if (!stdout || typeof stdout !== 'string') return null;
  const lines = stdout
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  let best = null;
  for (const line of lines) {
    const parts = line.split(',').map((p) => p.trim());
    if (parts.length < 4) continue;
    const gpuName = parts[0];
    const totalMb = Number(parts[1]);
    const freeMb = Number(parts[2]);
    const usedMb = Number(parts[3]);
    if (!Number.isFinite(totalMb) || !Number.isFinite(freeMb) || totalMb <= 0) continue;
    if (!best || freeMb > best.freeMb) {
      best = {
        available: true,
        gpuName,
        totalMb: Math.round(totalMb),
        freeMb: Math.round(freeMb),
        usedMb: Number.isFinite(usedMb) ? Math.round(usedMb) : Math.round(totalMb - freeMb),
        source: 'nvidia-smi'
      };
    }
  }
  return best;
}

/**
 * Parses `lms load --estimate-only` stdout for `Estimated GPU Memory: 7.49 GiB`.
 */
export function parseEstimatedVramMb(stdout) {
  if (!stdout || typeof stdout !== 'string') return null;
  const match = stdout.match(/Estimated\s+GPU\s+Memory:\s*([0-9]+(?:\.[0-9]+)?)\s*(GiB|GB|MiB|MB)/i);
  if (!match) return null;
  const val = Number(match[1]);
  if (!Number.isFinite(val) || val <= 0) return null;
  const unit = match[2].toLowerCase();
  if (unit === 'gib') return Math.round(val * 1024);
  if (unit === 'gb') return Math.round(val * 953.67);
  return Math.round(val);
}

/**
 * Checks whether the `lms load --estimate-only` text explicitly warns against loading.
 */
export function estimateOutputAllowsLoad(stdout) {
  if (!stdout || typeof stdout !== 'string') return true;
  const lower = stdout.toLowerCase();
  if (lower.includes('may not be loaded') || lower.includes('insufficient') || lower.includes('exceeds')) {
    return false;
  }
  return true;
}

/**
 * Queries current free VRAM on the local machine (NVIDIA via nvidia-smi, AMD ROCm via rocm-smi).
 */
export async function getFreeVramInfo({ execRunner = defaultExecRunner } = {}) {
  // 1. NVIDIA (Windows & Linux)
  try {
    const { stdout } = await execRunner(
      'nvidia-smi',
      ['--query-gpu=name,memory.total,memory.free,memory.used', '--format=csv,noheader,nounits'],
      3000
    );
    const parsed = parseNvidiaSmiOutput(stdout);
    if (parsed) return parsed;
  } catch {
    // nvidia-smi not available (e.g. AMD GPU or CPU-only host)
  }

  // 2. AMD ROCm on Linux (future MI50 rack)
  if (process.platform === 'linux') {
    try {
      const { stdout } = await execRunner('rocm-smi', ['--showmeminfo', 'vram', '--json'], 3000);
      const data = JSON.parse(stdout);
      const firstCard = Object.values(data || {})[0];
      if (firstCard) {
        const totalBytes = Number(firstCard['VRAM Total Memory (B)']);
        const usedBytes = Number(firstCard['VRAM Total Used Memory (B)']);
        if (Number.isFinite(totalBytes) && totalBytes > 0 && Number.isFinite(usedBytes)) {
          const totalMb = Math.round(totalBytes / (1024 * 1024));
          const usedMb = Math.round(usedBytes / (1024 * 1024));
          return {
            available: true,
            gpuName: 'AMD ROCm GPU',
            totalMb,
            usedMb,
            freeMb: Math.max(0, totalMb - usedMb),
            source: 'rocm-smi'
          };
        }
      }
    } catch {
      // Ignore rocm-smi failure
    }
  }

  return {
    available: false,
    gpuName: null,
    totalMb: null,
    freeMb: null,
    usedMb: null,
    source: null
  };
}

/**
 * Lists local models installed via `lms ls --json` as supplemental metadata (e.g., exact sizeBytes & vision flag).
 */
async function listCliInstalledModels(execRunner) {
  try {
    const lmsBin = resolveLmsBinary();
    const { stdout } = await execRunner(lmsBin, ['ls', '--json'], 5000);
    const parsed = JSON.parse(stdout);
    if (!Array.isArray(parsed)) return [];
    return parsed;
  } catch {
    return [];
  }
}

/**
 * Queries LM Studio HTTP endpoints (/api/v0/models and fallback /v1/models) and merges CLI vision metadata.
 */
export async function fetchLmStudioInventory({
  baseUrl = DEFAULT_LMSTUDIO_URL,
  fetchImpl = fetch,
  execRunner = defaultExecRunner
} = {}) {
  const normalizedBase = normalizeLocalLmStudioUrl(baseUrl);
  const rootUrl = getLmStudioRootUrl(normalizedBase);

  let online = false;
  let httpError = null;
  let v0Models = [];
  let v1ModelIds = [];

  // 1. Query native /api/v0/models (returns both loaded and not-loaded models + type 'vlm')
  try {
    const res = await fetchImpl(`${rootUrl}/api/v0/models`, {
      method: 'GET',
      signal: AbortSignal.timeout(2500)
    });
    if (res.ok) {
      const json = await res.json();
      if (Array.isArray(json?.data)) {
        v0Models = json.data;
        online = true;
      }
    }
  } catch (err) {
    httpError = err.message;
  }

  // 2. Fallback or supplement with OpenAI-compatible /v1/models
  if (!online) {
    try {
      const res = await fetchImpl(`${normalizedBase}/models`, {
        method: 'GET',
        signal: AbortSignal.timeout(2500)
      });
      if (res.ok) {
        const json = await res.json();
        if (Array.isArray(json?.data)) {
          v1ModelIds = json.data.map((m) => m.id).filter(Boolean);
          online = true;
          httpError = null;
        }
      }
    } catch (err) {
      httpError = httpError || err.message;
    }
  }

  // 3. Read local CLI inventory for accurate vision & sizeBytes flags
  const cliModels = await listCliInstalledModels(execRunner);
  const cliByKey = new Map(cliModels.map((m) => [m.modelKey, m]));

  const mergedMap = new Map();

  for (const m of v0Models) {
    const cliMeta = cliByKey.get(m.id);
    const isVision =
      m.type === 'vlm' ||
      Boolean(cliMeta?.vision) ||
      Boolean(m.capabilities?.includes?.('vision'));
    mergedMap.set(m.id, {
      id: m.id,
      displayName: cliMeta?.displayName || m.id,
      type: m.type || (isVision ? 'vlm' : 'llm'),
      vision: isVision,
      state: m.state === 'loaded' ? 'loaded' : 'not-loaded',
      sizeBytes: cliMeta?.sizeBytes || null,
      quantization: m.quantization || cliMeta?.quantization?.name || null
    });
  }

  for (const id of v1ModelIds) {
    if (!mergedMap.has(id)) {
      const cliMeta = cliByKey.get(id);
      const isVision = Boolean(cliMeta?.vision) || /vl|vision|gemma-4|pixtral|llava/i.test(id);
      mergedMap.set(id, {
        id,
        displayName: cliMeta?.displayName || id,
        type: isVision ? 'vlm' : 'llm',
        vision: isVision,
        state: 'loaded',
        sizeBytes: cliMeta?.sizeBytes || null,
        quantization: cliMeta?.quantization?.name || null
      });
    }
  }

  for (const cliMeta of cliModels) {
    if (!mergedMap.has(cliMeta.modelKey)) {
      mergedMap.set(cliMeta.modelKey, {
        id: cliMeta.modelKey,
        displayName: cliMeta.displayName || cliMeta.modelKey,
        type: cliMeta.vision ? 'vlm' : cliMeta.type || 'llm',
        vision: Boolean(cliMeta.vision),
        state: 'not-loaded',
        sizeBytes: cliMeta.sizeBytes || null,
        quantization: cliMeta.quantization?.name || null
      });
    }
  }

  const allModels = Array.from(mergedMap.values());
  const visionModels = allModels.filter((m) => m.vision);
  const loadedVisionModels = visionModels.filter((m) => m.state === 'loaded');

  return {
    online,
    baseUrl: normalizedBase,
    error: online ? null : (httpError || 'El servidor de LM Studio no responde en ' + normalizedBase),
    visionModels,
    loadedVisionModels,
    allModels
  };
}

/**
 * Estimates required VRAM in MB for loading a model using `lms load --estimate-only`,
 * falling back to sizeBytes * 1.15 if CLI estimation is unavailable.
 */
export async function estimateModelVramMb(modelKey, sizeBytes = null, { execRunner = defaultExecRunner } = {}) {
  try {
    const lmsBin = resolveLmsBinary();
    const { stdout } = await execRunner(
      lmsBin,
      ['load', '--estimate-only', modelKey, '--gpu', 'max', '-c', String(DEFAULT_LMSTUDIO_CONTEXT)],
      10000
    );
    const estMb = parseEstimatedVramMb(stdout);
    const allowedByGuardrails = estimateOutputAllowsLoad(stdout);
    if (estMb !== null) {
      return { estimatedMb: estMb, allowedByGuardrails, source: 'lms-estimate' };
    }
  } catch {
    // Fallback to file size heuristic
  }

  if (Number.isFinite(sizeBytes) && sizeBytes > 0) {
    return {
      estimatedMb: Math.round((sizeBytes / (1024 * 1024)) * 1.15),
      allowedByGuardrails: true,
      source: 'size-heuristic'
    };
  }

  return { estimatedMb: null, allowedByGuardrails: true, source: null };
}

/**
 * Ensures a Vision model is ready in LM Studio VRAM before sending an inference request.
 * Applies VRAM guardrail checks and auto-loads with --ttl if needed and permitted.
 */
export async function ensureLmStudioVisionModelLoaded({
  baseUrl = DEFAULT_LMSTUDIO_URL,
  preferredModel = '',
  autoLoad = true,
  ttlSeconds = DEFAULT_LMSTUDIO_TTL_SECONDS,
  vramMarginMb = DEFAULT_VRAM_SAFETY_MARGIN_MB,
  fetchImpl = fetch,
  execRunner = defaultExecRunner
} = {}) {
  const inventory = await fetchLmStudioInventory({ baseUrl, fetchImpl, execRunner });

  if (!inventory.online) {
    return {
      ok: false,
      reason: `LM Studio no está ejecutándose o no responde en ${inventory.baseUrl}.`
    };
  }

  const cleanPreferred = (preferredModel || '').trim();

  // 1. If a vision model is already loaded in VRAM, reuse it immediately (0s cold-start)
  if (cleanPreferred) {
    const loadedMatch = inventory.loadedVisionModels.find((m) => m.id === cleanPreferred);
    if (loadedMatch) {
      return { ok: true, model: loadedMatch.id, wasLoadedNow: false, baseUrl: inventory.baseUrl };
    }
  } else if (inventory.loadedVisionModels.length > 0) {
    return {
      ok: true,
      model: inventory.loadedVisionModels[0].id,
      wasLoadedNow: false,
      baseUrl: inventory.baseUrl
    };
  }

  // 2. No matching vision model currently loaded
  if (!autoLoad) {
    return {
      ok: false,
      reason: 'No hay ningún modelo con visión cargado en LM Studio y la auto-carga está desactivada.'
    };
  }

  // 3. Pick candidate(s) installed on disk
  let candidates = [];
  if (cleanPreferred) {
    const found = inventory.visionModels.find((m) => m.id === cleanPreferred) ||
      inventory.allModels.find((m) => m.id === cleanPreferred);
    if (!found) {
      return {
        ok: false,
        reason: `El modelo configurado "${cleanPreferred}" no se encontró en LM Studio.`
      };
    }
    candidates = [found];
  } else {
    if (inventory.visionModels.length === 0) {
      return {
        ok: false,
        reason: 'No tenés modelos con capacidad de visión instalados en LM Studio.'
      };
    }
    // Prefer gemma-4 / qwen-vl models, keeping order; if multiple, try largest capable that fits VRAM
    candidates = [...inventory.visionModels].sort((a, b) => (b.sizeBytes || 0) - (a.sizeBytes || 0));
  }

  const vram = await getFreeVramInfo({ execRunner });
  const lmsBin = resolveLmsBinary();
  const safeTtl = Math.max(60, Number(ttlSeconds) || DEFAULT_LMSTUDIO_TTL_SECONDS);

  let lastGuardrailReason = null;
  for (const candidate of candidates) {
    const est = await estimateModelVramMb(candidate.id, candidate.sizeBytes, { execRunner });
    if (!est.allowedByGuardrails) {
      lastGuardrailReason = `LM Studio rechazó la carga de ${candidate.id} por límites de memoria del sistema.`;
      continue;
    }
    if (vram.available && vram.freeMb !== null && est.estimatedMb !== null) {
      const requiredMb = est.estimatedMb + vramMarginMb;
      if (vram.freeMb < requiredMb) {
        lastGuardrailReason = `VRAM insuficiente para ${candidate.id} (requiere ~${(est.estimatedMb / 1024).toFixed(1)} GiB + margen, libre ${(vram.freeMb / 1024).toFixed(1)} GiB).`;
        continue;
      }
    }

    // Load model via CLI with --ttl so VRAM is freed automatically after inactivity
    try {
      await execRunner(
        lmsBin,
        [
          'load',
          candidate.id,
          '--gpu',
          'max',
          '-c',
          String(DEFAULT_LMSTUDIO_CONTEXT),
          '--ttl',
          String(safeTtl),
          '-y'
        ],
        60000
      );
      return {
        ok: true,
        model: candidate.id,
        wasLoadedNow: true,
        baseUrl: inventory.baseUrl
      };
    } catch (err) {
      lastGuardrailReason = `No se pudo cargar ${candidate.id} en LM Studio: ${err.message}`;
    }
  }

  return {
    ok: false,
    reason: lastGuardrailReason || 'No hay suficiente VRAM libre para auto-cargar un modelo de visión en LM Studio.'
  };
}

/**
 * Calls LM Studio's OpenAI-compatible Vision endpoint (/v1/chat/completions) with an image in base64.
 */
export async function callLmStudioVision({
  baseUrl = DEFAULT_LMSTUDIO_URL,
  model,
  systemPrompt,
  base64Data,
  mimeType = 'image/jpeg',
  timeoutMs = 45000,
  fetchImpl = fetch
}) {
  const normalizedBase = normalizeLocalLmStudioUrl(baseUrl);
  const url = `${normalizedBase}/chat/completions`;
  const effectiveMime = mimeType && mimeType.startsWith('image/') ? mimeType : 'image/jpeg';

  const buildBody = (includeReasoningEffort) => {
    const payload = {
      model,
      temperature: 0.1,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: systemPrompt },
            {
              type: 'image_url',
              image_url: {
                url: `data:${effectiveMime};base64,${base64Data}`
              }
            }
          ]
        }
      ]
    };
    // Prevent reasoning models (e.g. Gemma 4) from burning context window tokens before emitting JSON
    if (includeReasoningEffort) {
      payload.reasoning_effort = 'none';
    }
    return payload;
  };

  const postCompletion = (payload) => fetchImpl(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(timeoutMs)
  });

  let response = await postCompletion(buildBody(true));
  if (!response.ok && response.status === 400) {
    const firstErrText = await response.text().catch(() => '');
    if (/reasoning/i.test(firstErrText)) {
      response = await postCompletion(buildBody(false));
    } else {
      throw new Error(`LM Studio HTTP 400: ${firstErrText || response.statusText}`);
    }
  }

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`LM Studio HTTP ${response.status}: ${errText || response.statusText}`);
  }

  const data = await response.json();
  const choice = data?.choices?.[0] || {};
  const msg = choice.message || {};
  const rawText = msg.content || msg.reasoning_content || msg.reasoning || '';
  if (!rawText) {
    if (choice.finish_reason === 'length') {
      throw new Error('LM Studio agotó los tokens de contexto antes de emitir el JSON. Aumentá Context Length a 6144+.');
    }
    throw new Error('LM Studio devolvió una respuesta vacía.');
  }

  const { parsed } = parseReasoningAndJson(rawText);
  return parsed;
}

/**
 * Returns full diagnostics of LM Studio & GPU VRAM for SettingsView.
 */
export async function diagnoseLmStudio({
  baseUrl = DEFAULT_LMSTUDIO_URL,
  fetchImpl = fetch,
  execRunner = defaultExecRunner
} = {}) {
  const [inventory, vram] = await Promise.all([
    fetchLmStudioInventory({ baseUrl, fetchImpl, execRunner }),
    getFreeVramInfo({ execRunner })
  ]);

  return {
    online: inventory.online,
    baseUrl: inventory.baseUrl,
    error: inventory.error,
    visionModels: inventory.visionModels,
    loadedVisionModels: inventory.loadedVisionModels,
    vram
  };
}
