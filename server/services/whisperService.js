import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { db } from '../db.js';

const execFileAsync = promisify(execFile);

// Default paths to check if none are saved in DB
const DEFAULT_DND_DIR = 'C:\\Users\\teenc\\Documents\\antigravity\\DND Recorder';
const DEFAULT_EXE = path.join(DEFAULT_DND_DIR, 'bin', 'vulkan', 'whisper-cli.exe');
const DEFAULT_MODEL = fs.existsSync(path.join(DEFAULT_DND_DIR, 'bin', 'vulkan', 'models', 'ggml-medium.bin'))
  ? path.join(DEFAULT_DND_DIR, 'bin', 'vulkan', 'models', 'ggml-medium.bin')
  : path.join(DEFAULT_DND_DIR, 'bin', 'vulkan', 'models', 'ggml-small.bin');

/**
 * Retrieves the current Whisper configuration from SQLite settings,
 * falling back to detected defaults if available.
 */
export function getWhisperConfig() {
  try {
    const rows = db.prepare(`
      SELECT key, value FROM settings
      WHERE key IN (
        'whisper_exe_path',
        'whisper_model_path',
        'whisper_device_id',
        'whisper_backend',
        'whisper_threads',
        'whisper_enabled'
      )
    `).all();

    const map = {};
    for (const r of rows) map[r.key] = r.value;

    let exePath = map.whisper_exe_path ? map.whisper_exe_path.trim() : '';
    if (!exePath && fs.existsSync(DEFAULT_EXE)) {
      exePath = DEFAULT_EXE;
    }

    let modelPath = map.whisper_model_path ? map.whisper_model_path.trim() : '';
    if (!modelPath && fs.existsSync(DEFAULT_MODEL)) {
      modelPath = DEFAULT_MODEL;
    }

    const deviceId = map.whisper_device_id !== undefined ? String(map.whisper_device_id).trim() : '0';
    const backend = (map.whisper_backend || 'auto').toLowerCase().trim(); // 'auto' | 'gpu' | 'cpu'
    const threads = map.whisper_threads ? String(map.whisper_threads).trim() : '4';
    const enabled = map.whisper_enabled !== undefined ? map.whisper_enabled === '1' : true;

    return {
      exePath,
      modelPath,
      deviceId: deviceId || '0',
      backend: ['auto', 'gpu', 'cpu'].includes(backend) ? backend : 'auto',
      threads: threads || '4',
      enabled
    };
  } catch (err) {
    return {
      exePath: fs.existsSync(DEFAULT_EXE) ? DEFAULT_EXE : '',
      modelPath: fs.existsSync(DEFAULT_MODEL) ? DEFAULT_MODEL : '',
      deviceId: '0',
      backend: 'auto',
      threads: '4',
      enabled: false,
      error: err.message
    };
  }
}

/**
 * Check if ffmpeg is available in system PATH
 */
export function checkFfmpeg() {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/**
 * Parses Vulkan GPU devices from whisper-cli output
 */
export function parseVulkanDevices(text) {
  const devices = [];
  if (!text) return devices;

  // Example match: "0 = Radeon (TM) RX 470 Graphics (AMD proprietary driver) | uma: 0 ..."
  const regex = /(\d+)\s*=\s*([^|\r\n]+)/g;
  let match;
  while ((match = regex.exec(text)) !== null) {
    devices.push({
      id: parseInt(match[1], 10),
      name: match[2].trim()
    });
  }
  return devices;
}

/**
 * Runs a complete hardware and environment diagnostic for Whisper.
 */
export async function diagnoseWhisper(customConfig = null) {
  const config = customConfig || getWhisperConfig();
  const ffmpegAvailable = checkFfmpeg();

  const exeExists = Boolean(config.exePath && fs.existsSync(config.exePath));
  let modelExists = false;
  let modelSizeMb = 0;

  if (config.modelPath && fs.existsSync(config.modelPath)) {
    try {
      const stats = fs.statSync(config.modelPath);
      modelExists = stats.isFile() && stats.size > 1024 * 1024;
      modelSizeMb = Math.round(stats.size / (1024 * 1024));
    } catch (_) {}
  }

  let devices = [];
  let cliError = null;

  if (exeExists) {
    try {
      // whisper-cli outputs Vulkan devices to stderr/stdout even with -h
      const { stdout, stderr } = await execFileAsync(config.exePath, ['-h'], {
        timeout: 6000,
        encoding: 'utf-8'
      }).catch(err => {
        // Even when exiting with code 0 or 1 on -h, grab stdout/stderr
        return { stdout: err.stdout || '', stderr: err.stderr || '' };
      });

      const combined = `${stdout}\n${stderr}`;
      devices = parseVulkanDevices(combined);
    } catch (err) {
      cliError = err.message;
    }
  }

  // Determine active mode (auto fallback logic)
  let activeMode = 'cpu';
  if (config.backend === 'gpu') {
    activeMode = 'gpu';
  } else if (config.backend === 'cpu') {
    activeMode = 'cpu';
  } else {
    // 'auto'
    activeMode = devices.length > 0 ? 'gpu' : 'cpu';
  }

  const selectedDevice = devices.find(d => String(d.id) === String(config.deviceId)) || devices[0] || null;

  const canTranscribe = Boolean(
    config.enabled &&
    ffmpegAvailable &&
    exeExists &&
    modelExists &&
    (!cliError || devices.length > 0)
  );

  return {
    success: true,
    enabled: config.enabled,
    ffmpegAvailable,
    exePath: config.exePath,
    exeExists,
    modelPath: config.modelPath,
    modelExists,
    modelSizeMb,
    backend: config.backend,
    activeMode,
    devices,
    selectedDeviceId: selectedDevice ? selectedDevice.id : (activeMode === 'gpu' ? config.deviceId : null),
    selectedDeviceName: selectedDevice ? selectedDevice.name : (activeMode === 'cpu' ? 'Procesador (CPU)' : 'Desconocido'),
    threads: config.threads,
    canTranscribe,
    error: cliError
  };
}

/**
 * Transcribes an audio file using whisper-cli.
 * Converts input to 16kHz mono WAV first using ffmpeg.
 */
export async function transcribeAudio(inputFilePath, options = {}) {
  const config = getWhisperConfig();
  if (!config.enabled) {
    throw new Error('La transcripción local de audio (Whisper) está desactivada en Configuración.');
  }

  if (!fs.existsSync(inputFilePath)) {
    throw new Error(`El archivo de audio no existe: ${inputFilePath}`);
  }

  if (!config.exePath || !fs.existsSync(config.exePath)) {
    throw new Error(`No se encontró el ejecutable de whisper-cli en: ${config.exePath}`);
  }

  if (!config.modelPath || !fs.existsSync(config.modelPath)) {
    throw new Error(`No se encontró el archivo de modelo Whisper en: ${config.modelPath}`);
  }

  if (!checkFfmpeg()) {
    throw new Error('ffmpeg no está disponible en el sistema para convertir el formato de audio.');
  }

  const tempId = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const tempWav = path.join(os.tmpdir(), `tg-whisper-${tempId}.wav`);
  const tempOutBase = path.join(os.tmpdir(), `tg-whisper-out-${tempId}`);
  const expectedJson = `${tempOutBase}.json`;

  try {
    // 1. Convert audio to 16kHz mono WAV using ffmpeg
    await execFileAsync('ffmpeg', [
      '-y',
      '-i', inputFilePath,
      '-ar', '16000',
      '-ac', '1',
      '-c:a', 'pcm_s16le',
      tempWav
    ]);

    // 2. Prepare whisper-cli arguments
    const lang = options.language || 'es';
    const isCpuMode = config.backend === 'cpu';

    const buildArgs = (useCpu) => {
      const args = [
        '-m', config.modelPath,
        '-f', tempWav,
        '-l', lang,
        '--prompt', options.prompt || 'Gastos, ingresos, compras, almuerzo, milanesa, comida, delivery, café al paso, cena, combustible, supermercado, farmacia, pesos argentinos, pago en efectivo, débito, crédito, Ualá, Mercado Pago.',
        '-oj',
        '-of', tempOutBase,
        '-nt',
        '--no-prints'
      ];

      if (useCpu) {
        args.push('-ng', '-t', String(config.threads || 4));
      } else {
        args.push('-dev', String(config.deviceId || 0), '--flash-attn');
      }

      return args;
    };

    let usedMode = isCpuMode ? 'cpu' : 'gpu';
    let cliArgs = buildArgs(isCpuMode);

    try {
      await execFileAsync(config.exePath, cliArgs, {
        timeout: 45000,
        encoding: 'utf-8'
      });
    } catch (primaryErr) {
      // If GPU execution failed and backend is 'auto', fallback to CPU!
      if (!isCpuMode && config.backend === 'auto') {
        console.warn(`[Whisper] Falló ejecución en GPU (${primaryErr.message}). Reintentando en CPU como fallback...`);
        usedMode = 'cpu';
        cliArgs = buildArgs(true);
        await execFileAsync(config.exePath, cliArgs, {
          timeout: 45000,
          encoding: 'utf-8'
        });
      } else {
        throw primaryErr;
      }
    }

    // 3. Read and parse output JSON
    if (!fs.existsSync(expectedJson)) {
      throw new Error('No se generó el archivo de transcripción JSON.');
    }

    const rawJson = fs.readFileSync(expectedJson, 'utf-8');
    const parsed = JSON.parse(rawJson);

    let text = '';
    if (parsed.transcription && Array.isArray(parsed.transcription)) {
      text = parsed.transcription.map(t => t.text || '').join(' ').trim();
    } else if (parsed.text) {
      text = String(parsed.text).trim();
    }

    // Clean up excessive whitespace
    text = text.replace(/\s+/g, ' ').trim();

    return {
      success: true,
      text,
      modeUsed: usedMode
    };
  } finally {
    // Cleanup temporary files
    try {
      if (fs.existsSync(tempWav)) fs.unlinkSync(tempWav);
      if (fs.existsSync(expectedJson)) fs.unlinkSync(expectedJson);
    } catch (_) {}
  }
}
