import { test } from 'node:test';
import assert from 'node:assert';
import {
  getWhisperConfig,
  checkFfmpeg,
  parseVulkanDevices,
  diagnoseWhisper,
  buildDynamicWhisperPrompt
} from './whisperService.js';

test('WhisperService: getWhisperConfig returns expected configuration shape', () => {
  const config = getWhisperConfig();
  assert.ok(typeof config === 'object');
  assert.ok('exePath' in config);
  assert.ok('modelPath' in config);
  assert.ok('deviceId' in config);
  assert.ok(['auto', 'gpu', 'cpu'].includes(config.backend));
  assert.ok(typeof config.enabled === 'boolean');
  assert.ok('customPrompt' in config);
});

test('WhisperService: parseVulkanDevices extracts GPU devices correctly', () => {
  const sampleOutput = `
ggml_vulkan: Found 2 Vulkan devices:
ggml_vulkan: 0 = Radeon (TM) RX 470 Graphics (AMD proprietary driver) | uma: 0 | fp16: 0
ggml_vulkan: 1 = NVIDIA GeForce RTX 3060 (NVIDIA driver) | uma: 0 | fp16: 1
`;
  const devices = parseVulkanDevices(sampleOutput);
  assert.strictEqual(devices.length, 2);
  assert.strictEqual(devices[0].id, 0);
  assert.ok(devices[0].name.includes('Radeon (TM) RX 470'));
  assert.strictEqual(devices[1].id, 1);
  assert.ok(devices[1].name.includes('NVIDIA GeForce RTX 3060'));
});

test('WhisperService: parseVulkanDevices handles empty or non-vulkan text gracefully', () => {
  const empty = parseVulkanDevices('');
  assert.deepStrictEqual(empty, []);

  const noMatch = parseVulkanDevices('Some random error text without vulkan info');
  assert.deepStrictEqual(noMatch, []);
});

test('WhisperService: checkFfmpeg returns boolean', () => {
  const res = checkFfmpeg();
  assert.ok(typeof res === 'boolean');
});

test('WhisperService: parseVulkanDevices handles single device and whitespace', () => {
  const single = 'ggml_vulkan: 0 = Intel(R) Arc(TM) A770 Graphics | uma: 0 | fp16: 1\n';
  const devices = parseVulkanDevices(single);
  assert.strictEqual(devices.length, 1);
  assert.strictEqual(devices[0].id, 0);
  assert.ok(devices[0].name.includes('Intel(R) Arc(TM) A770'));
});

test('WhisperService: buildDynamicWhisperPrompt constructs prompt with core financial terms', () => {
  const prompt = buildDynamicWhisperPrompt();
  assert.ok(typeof prompt === 'string');
  assert.ok(prompt.length > 20);
  assert.ok(prompt.endsWith('.'), 'Prompt must end with period');
  assert.ok(prompt.split(', ').length <= 35, 'Prompt terms must not exceed 35 items');
  // Should include core Argentine vocabulary and key brands
  assert.ok(/Ualá|Mercado Pago|YPF|pesos|efectivo|débito/i.test(prompt));
});

test('WhisperService: diagnoseWhisper returns detailed diagnostics and activePrompt', async () => {
  const diag = await diagnoseWhisper();
  assert.strictEqual(diag.success, true);
  assert.ok(typeof diag.ffmpegAvailable === 'boolean');
  assert.ok(typeof diag.exeExists === 'boolean');
  assert.ok(typeof diag.modelExists === 'boolean');
  assert.ok(Array.isArray(diag.devices));
  assert.ok(['gpu', 'cpu'].includes(diag.activeMode));
  assert.ok(typeof diag.activePrompt === 'string');
  assert.ok(diag.activePrompt.length > 0);
});


