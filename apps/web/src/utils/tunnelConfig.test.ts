import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_CONFIG,
  applyPreset,
  buildUsageSnippet,
  clamp,
  detectPresetId,
  isValidHexColor,
  normalizeConfig,
  normalizeHexColor,
} from './tunnelConfig';

test('clamp constrains numbers within bounds', () => {
  assert.equal(clamp(5, 0, 10), 5);
  assert.equal(clamp(-3, 0, 10), 0);
  assert.equal(clamp(22, 0, 10), 10);
});

test('hex color validation and normalization work reliably', () => {
  assert.equal(isValidHexColor('#fff'), true);
  assert.equal(isValidHexColor('#1A2b3c'), true);
  assert.equal(isValidHexColor('not-a-color'), false);
  assert.equal(normalizeHexColor('#ABC', '#000000'), '#aabbcc');
  assert.equal(normalizeHexColor('invalid', '#123456'), '#123456');
});

test('normalizeConfig clamps out-of-range props and rounds cableCount', () => {
  const result = normalizeConfig({
    cableCount: 300.6,
    pulseDensity: -0.4,
    speed: 4,
    cableColor: '#0F0',
    flowDirection: 'outward',
  });
  assert.equal(result.cableCount, 200);
  assert.equal(result.pulseDensity, 0);
  assert.equal(result.speed, 1);
  assert.equal(result.cableColor, '#00ff00');
  assert.equal(result.flowDirection, 'outward');
});

test('applyPreset and detectPresetId stay in sync', () => {
  const paper = applyPreset('paper');
  assert.equal(paper.lightMode, true);
  assert.equal(detectPresetId(paper), 'paper');

  const modified = { ...paper, cableCount: paper.cableCount + 5 };
  assert.equal(detectPresetId(modified), null);
});

test('buildUsageSnippet outputs clean React JSX reflecting custom props', () => {
  const defaultSnippet = buildUsageSnippet(DEFAULT_CONFIG);
  assert.match(defaultSnippet, /<LightTunnel/);
  assert.match(defaultSnippet, /cableCount=\{56\}/);
  assert.match(defaultSnippet, /flowDirection="inward"/);
  assert.match(defaultSnippet, /mouseInteraction/);
  assert.doesNotMatch(defaultSnippet, /lightMode/);

  const customSnippet = buildUsageSnippet({
    ...DEFAULT_CONFIG,
    flowDirection: 'outward',
    lightMode: true,
    grain: true,
    mouseInteraction: false,
  });
  assert.match(customSnippet, /flowDirection="outward"/);
  assert.match(customSnippet, /\blightMode\b/);
  assert.match(customSnippet, /\bgrain\b/);
  assert.match(customSnippet, /mouseInteraction=\{false\}/);
});
