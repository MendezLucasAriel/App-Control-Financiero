import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { db } from '../db.js';

const execFileAsync = promisify(execFile);

// Ensure WinGet links (e.g. Gyan.FFmpeg) are in PATH on Windows
if (process.platform === 'win32' && process.env.LOCALAPPDATA) {
  const wingetLinks = path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links');
  if (process.env.PATH && !process.env.PATH.includes(wingetLinks)) {
    process.env.PATH = `${wingetLinks};${process.env.PATH}`;
  }
}

// Default paths to check if none are saved in DB
const WHISPER_CANDIDATE_DIRS = [
  'C:\\whisper',
  'C:\\whisper\\Release',
  'C:\\whisper\\build\\bin\\Release',
  'C:\\Users\\teenc\\Documents\\antigravity\\DND Recorder\\bin\\vulkan'
];

function findDefaultWhisperExe() {
  for (const dir of WHISPER_CANDIDATE_DIRS) {
    for (const exe of ['whisper-cli.exe', 'main.exe']) {
      const candidate = path.join(dir, exe);
      if (fs.existsSync(candidate)) return candidate;
    }
  }
  return '';
}

function findDefaultWhisperModel() {
  const modelNames = ['ggml-medium.bin', 'ggml-small.bin', 'ggml-base.bin', 'ggml-tiny.bin'];
  for (const dir of WHISPER_CANDIDATE_DIRS) {
    for (const name of modelNames) {
      const candidate = path.join(dir, 'models', name);
      if (fs.existsSync(candidate)) return candidate;
    }
  }
  return '';
}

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
        'whisper_enabled',
        'whisper_custom_prompt'
      )
    `).all();

    const map = {};
    for (const r of rows) map[r.key] = r.value;

    let exePath = map.whisper_exe_path ? map.whisper_exe_path.trim() : '';
    if (!exePath || !exePath.toLowerCase().endsWith('.exe')) {
      exePath = findDefaultWhisperExe();
    }

    let modelPath = map.whisper_model_path ? map.whisper_model_path.trim() : '';
    if (!modelPath || !modelPath.toLowerCase().endsWith('.bin')) {
      modelPath = findDefaultWhisperModel();
    }

    const deviceId = map.whisper_device_id !== undefined ? String(map.whisper_device_id).trim() : '0';
    const backend = (map.whisper_backend || 'auto').toLowerCase().trim(); // 'auto' | 'gpu' | 'cpu'
    const threads = map.whisper_threads ? String(map.whisper_threads).trim() : '4';
    const enabled = map.whisper_enabled !== undefined ? map.whisper_enabled === '1' : true;
    const customPrompt = map.whisper_custom_prompt !== undefined ? map.whisper_custom_prompt.trim() : '';

    return {
      exePath,
      modelPath,
      deviceId: deviceId || '0',
      backend: ['auto', 'gpu', 'cpu'].includes(backend) ? backend : 'auto',
      threads: threads || '4',
      enabled,
      customPrompt
    };
  } catch (err) {
    return {
      exePath: findDefaultWhisperExe(),
      modelPath: findDefaultWhisperModel(),
      deviceId: '0',
      backend: 'auto',
      threads: '4',
      enabled: false,
      customPrompt: '',
      error: err.message
    };
  }
}

/**
 * Builds a dynamic in-context biasing prompt for Whisper based on:
 * 1. Active user accounts (Ualá, Mercado Pago, Supervielle, Efectivo, etc.)
 * 2. Categories & subdivisions (Combustible, Supermercado, Almuerzo, etc.)
 * 3. Frequent Argentine commercial and financial vocabulary (YPF, GNC, Coto, etc.)
 * 4. User custom prompt if configured
 */
export function buildDynamicWhisperPrompt() {
  const config = getWhisperConfig();
  if (config.customPrompt) {
    return config.customPrompt;
  }

  const terms = new Set();

  // Core transaction verbs & currency terms
  terms.add('Gastos');
  terms.add('ingresos');
  terms.add('pesos');
  terms.add('mil');
  terms.add('lucas');
  terms.add('efectivo');
  terms.add('débito');
  terms.add('crédito');

  // Accounts
  try {
    const accounts = db.prepare('SELECT name FROM accounts WHERE is_active = 1').all();
    for (const a of accounts) {
      if (a.name) terms.add(a.name.trim());
    }
  } catch (_) {}

  // Common brands & merchants in Argentina
  terms.add('Ualá');
  terms.add('Mercado Pago');
  terms.add('YPF');
  terms.add('GNC');
  terms.add('Coto');
  terms.add('Carrefour');
  terms.add('Día');
  terms.add('SUBE');

  // Popular category / food items
  terms.add('combustible');
  terms.add('almuerzo');
  terms.add('cena');
  terms.add('milanesa');
  terms.add('delivery');
  terms.add('café al paso');
  terms.add('supermercado');
  terms.add('farmacia');

  // Top categories & subdivisions from database
  try {
    const cats = db.prepare('SELECT name FROM categories LIMIT 10').all();
    for (const c of cats) {
      if (c.name && c.name.length < 25) terms.add(c.name.trim());
    }
    const subs = db.prepare('SELECT name FROM subdivisions LIMIT 10').all();
    for (const s of subs) {
      if (s.name && s.name.length < 25) {
        // Strip parenthetical text like '(Netflix, Spotify, etc.)'
        const cleanSub = s.name.replace(/\(.*?\)/g, '').trim();
        if (cleanSub) terms.add(cleanSub);
      }
    }
  } catch (_) {}

  // Join into a clean, comma-separated sentence suitable for Whisper prompt
  const promptList = Array.from(terms).slice(0, 35);
  return promptList.join(', ') + '.';
}

/**
 * Finds the working ffmpeg binary in system PATH or standard install locations (e.g. WinGet)
 */
export function getFfmpegBinary() {
  // 1. Try 'ffmpeg' directly in PATH
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
    return 'ffmpeg';
  } catch {}

  // 2. Check known Windows locations if running on Windows
  if (process.platform === 'win32') {
    const candidates = [];
    if (process.env.LOCALAPPDATA) {
      candidates.push(path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links', 'ffmpeg.exe'));

      // Check inside WinGet Packages directory
      const packagesDir = path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Packages');
      if (fs.existsSync(packagesDir)) {
        try {
          const entries = fs.readdirSync(packagesDir);
          for (const entry of entries) {
            if (entry.toLowerCase().includes('ffmpeg')) {
              const fullEntry = path.join(packagesDir, entry);
              candidates.push(path.join(fullEntry, 'bin', 'ffmpeg.exe'));
              candidates.push(path.join(fullEntry, 'ffmpeg.exe'));
              try {
                const subEntries = fs.readdirSync(fullEntry);
                for (const sub of subEntries) {
                  candidates.push(path.join(fullEntry, sub, 'bin', 'ffmpeg.exe'));
                }
              } catch {}
            }
          }
        } catch {}
      }
    }

    if (process.env.ProgramFiles) {
      candidates.push(path.join(process.env.ProgramFiles, 'ffmpeg', 'bin', 'ffmpeg.exe'));
    }
    if (process.env['ProgramFiles(x86)']) {
      candidates.push(path.join(process.env['ProgramFiles(x86)'], 'ffmpeg', 'bin', 'ffmpeg.exe'));
    }
    candidates.push('C:\\ffmpeg\\bin\\ffmpeg.exe');
    candidates.push('C:\\whisper\\ffmpeg.exe');

    for (const cand of candidates) {
      if (cand && fs.existsSync(cand)) {
        try {
          execFileSync(cand, ['-version'], { stdio: 'ignore' });
          return cand;
        } catch {}
      }
    }
  }

  return null;
}

/**
 * Check if ffmpeg is available
 */
export function checkFfmpeg() {
  return Boolean(getFfmpegBinary());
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
    activePrompt: buildDynamicWhisperPrompt(),
    customPrompt: config.customPrompt,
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

  const ffmpegBin = getFfmpegBinary();
  if (!ffmpegBin) {
    throw new Error('ffmpeg no está disponible en el sistema para convertir el formato de audio.');
  }

  const tempId = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const tempWav = path.join(os.tmpdir(), `tg-whisper-${tempId}.wav`);
  const tempOutBase = path.join(os.tmpdir(), `tg-whisper-out-${tempId}`);
  const expectedJson = `${tempOutBase}.json`;

  try {
    // 1. Convert audio to 16kHz mono WAV using ffmpeg
    await execFileAsync(ffmpegBin, [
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
    const promptToUse = options.prompt || buildDynamicWhisperPrompt();

    const buildArgs = (useCpu) => {
      const args = [
        '-m', config.modelPath,
        '-f', tempWav,
        '-l', lang,
        '--prompt', promptToUse,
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
