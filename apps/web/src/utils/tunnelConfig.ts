export type FlowDirection = 'inward' | 'outward';

export interface LightTunnelConfig {
  cableColor: string;
  pulseColor: string;
  tunnelColor: string;
  tunnelOpacity: number;
  speed: number;
  flowDirection: FlowDirection;
  pulseSpeed: number;
  pulseLength: number;
  pulseBlend: number;
  pulseWidth: number;
  pulseDensity: number;
  cableCount: number;
  thickness: number;
  rimWidth: number;
  waviness: number;
  sway: number;
  bend: number;
  size: number;
  centerX: number;
  centerY: number;
  glow: number;
  fadeNear: number;
  fadeFar: number;
  brightness: number;
  colorVariance: boolean;
  grain: boolean;
  grainIntensity: number;
  opacity: number;
  mouseInteraction: boolean;
  mouseStrength: number;
  clickSurge: boolean;
  intro: boolean;
  variation: number;
  lightMode: boolean;
}

export interface TunnelPreset {
  id: string;
  label: string;
  description: string;
  config: Partial<LightTunnelConfig>;
}

export const DEFAULT_CONFIG: LightTunnelConfig = {
  cableColor: '#ffffff',
  pulseColor: '#ffffff',
  tunnelColor: '#ffffff',
  tunnelOpacity: 0,
  speed: 0.1,
  flowDirection: 'inward',
  pulseSpeed: 2,
  pulseLength: 0.28,
  pulseBlend: 0.6,
  pulseWidth: 1,
  pulseDensity: 0.5,
  cableCount: 56,
  thickness: 0.35,
  rimWidth: 0.15,
  waviness: 0.3,
  sway: 0.5,
  bend: 0.4,
  size: 1,
  centerX: 0,
  centerY: 0,
  glow: 1,
  fadeNear: 0.5,
  fadeFar: 2,
  brightness: 1,
  colorVariance: true,
  grain: false,
  grainIntensity: 0.05,
  opacity: 1,
  mouseInteraction: true,
  mouseStrength: 0.1,
  clickSurge: true,
  intro: true,
  variation: 0,
  lightMode: false,
};

export const TUNNEL_PRESETS: readonly TunnelPreset[] = [
  {
    id: 'monochrome',
    label: 'Monochrome',
    description: 'Crisp white fiber optic lines over deep obsidian.',
    config: {
      cableColor: '#ffffff',
      pulseColor: '#ffffff',
      tunnelColor: '#ffffff',
      tunnelOpacity: 0,
      speed: 0.1,
      flowDirection: 'inward',
      pulseSpeed: 2,
      pulseLength: 0.28,
      pulseBlend: 0.6,
      pulseWidth: 1,
      pulseDensity: 0.5,
      cableCount: 56,
      thickness: 0.35,
      rimWidth: 0.15,
      waviness: 0.3,
      sway: 0.5,
      bend: 0.4,
      glow: 1,
      brightness: 1,
      grain: false,
      lightMode: false,
    },
  },
  {
    id: 'glacier',
    label: 'Glacier',
    description: 'Cool steel strands with luminous ice-blue pulses.',
    config: {
      cableColor: '#7cb7ff',
      pulseColor: '#d9f0ff',
      tunnelColor: '#2563eb',
      tunnelOpacity: 0.14,
      speed: 0.12,
      flowDirection: 'inward',
      pulseSpeed: 2.3,
      pulseLength: 0.34,
      pulseBlend: 0.65,
      pulseWidth: 1.05,
      pulseDensity: 0.56,
      cableCount: 68,
      thickness: 0.32,
      rimWidth: 0.22,
      waviness: 0.18,
      sway: 0.38,
      bend: 0.3,
      glow: 1.2,
      brightness: 1.08,
      grain: false,
      lightMode: false,
    },
  },
  {
    id: 'solar',
    label: 'Solar',
    description: 'Warm amber filaments rushing outward in warm arcs.',
    config: {
      cableColor: '#e8a85c',
      pulseColor: '#ffd98a',
      tunnelColor: '#b45309',
      tunnelOpacity: 0.16,
      speed: 0.15,
      flowDirection: 'outward',
      pulseSpeed: 2.4,
      pulseLength: 0.38,
      pulseBlend: 0.72,
      pulseWidth: 1.15,
      pulseDensity: 0.6,
      cableCount: 52,
      thickness: 0.38,
      rimWidth: 0.26,
      waviness: 0.24,
      sway: 0.45,
      bend: 0.34,
      glow: 1.25,
      brightness: 1.05,
      grain: true,
      grainIntensity: 0.04,
      lightMode: false,
    },
  },
  {
    id: 'emerald',
    label: 'Emerald',
    description: 'High-density sage conduits with restrained teal drift.',
    config: {
      cableColor: '#34d399',
      pulseColor: '#a7f3d0',
      tunnelColor: '#047857',
      tunnelOpacity: 0.14,
      speed: 0.09,
      flowDirection: 'inward',
      pulseSpeed: 1.9,
      pulseLength: 0.32,
      pulseBlend: 0.55,
      pulseWidth: 0.95,
      pulseDensity: 0.46,
      cableCount: 84,
      thickness: 0.28,
      rimWidth: 0.2,
      waviness: 0.5,
      sway: 0.35,
      bend: 0.35,
      glow: 1.1,
      brightness: 1.0,
      grain: false,
      lightMode: false,
    },
  },
  {
    id: 'paper',
    label: 'Paper',
    description: 'Architectural ink hairlines drafted on warm studio paper.',
    config: {
      cableColor: '#272a33',
      pulseColor: '#0f172a',
      tunnelColor: '#64748b',
      tunnelOpacity: 0.12,
      speed: 0.08,
      flowDirection: 'inward',
      pulseSpeed: 1.7,
      pulseLength: 0.3,
      pulseBlend: 0.55,
      pulseWidth: 1.15,
      pulseDensity: 0.48,
      cableCount: 60,
      thickness: 0.36,
      rimWidth: 0.18,
      waviness: 0.26,
      sway: 0.42,
      bend: 0.4,
      glow: 0.9,
      brightness: 1,
      grain: true,
      grainIntensity: 0.03,
      lightMode: true,
    },
  },
];

export const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

export const isValidHexColor = (value: string): boolean =>
  /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(value.trim());

export const normalizeHexColor = (value: string, fallback: string): string => {
  const trimmed = value.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(trimmed)) return trimmed;
  if (/^#[0-9a-f]{3}$/.test(trimmed)) {
    const [, r, g, b] = trimmed;
    return `#${r}${r}${g}${g}${b}${b}`;
  }
  return fallback;
};

export function normalizeConfig(input: Partial<LightTunnelConfig>): LightTunnelConfig {
  const merged: LightTunnelConfig = { ...DEFAULT_CONFIG, ...input };
  return {
    ...merged,
    cableColor: normalizeHexColor(merged.cableColor, DEFAULT_CONFIG.cableColor),
    pulseColor: normalizeHexColor(merged.pulseColor, DEFAULT_CONFIG.pulseColor),
    tunnelColor: normalizeHexColor(merged.tunnelColor, DEFAULT_CONFIG.tunnelColor),
    tunnelOpacity: clamp(merged.tunnelOpacity, 0, 1),
    speed: clamp(merged.speed, 0, 1),
    flowDirection: merged.flowDirection === 'outward' ? 'outward' : 'inward',
    pulseSpeed: clamp(merged.pulseSpeed, 0, 6),
    pulseLength: clamp(merged.pulseLength, 0.02, 1),
    pulseBlend: clamp(merged.pulseBlend, 0, 1),
    pulseWidth: clamp(merged.pulseWidth, 0.1, 3),
    pulseDensity: clamp(merged.pulseDensity, 0, 1),
    cableCount: clamp(Math.round(merged.cableCount), 4, 200),
    thickness: clamp(merged.thickness, 0.05, 2),
    rimWidth: clamp(merged.rimWidth, 0, 1),
    waviness: clamp(merged.waviness, 0, 2),
    sway: clamp(merged.sway, 0, 2),
    bend: clamp(merged.bend, 0, 1.5),
    size: clamp(merged.size, 0.2, 2.5),
    centerX: clamp(merged.centerX, -0.5, 0.5),
    centerY: clamp(merged.centerY, -0.5, 0.5),
    glow: clamp(merged.glow, 0, 2.5),
    fadeNear: clamp(merged.fadeNear, 0.01, 2),
    fadeFar: clamp(merged.fadeFar, 0.1, 4),
    brightness: clamp(merged.brightness, 0.1, 2.5),
    grainIntensity: clamp(merged.grainIntensity, 0, 0.2),
    opacity: clamp(merged.opacity, 0, 1),
    mouseStrength: clamp(merged.mouseStrength, 0, 0.5),
    variation: Math.max(0, Math.round(merged.variation)),
  };
}

export function applyPreset(presetId: string): LightTunnelConfig {
  const preset = TUNNEL_PRESETS.find((item) => item.id === presetId);
  if (!preset) return { ...DEFAULT_CONFIG };
  return normalizeConfig(preset.config);
}

const compareKeys: readonly (keyof LightTunnelConfig)[] = [
  'cableColor',
  'pulseColor',
  'tunnelColor',
  'tunnelOpacity',
  'speed',
  'flowDirection',
  'pulseSpeed',
  'pulseLength',
  'pulseBlend',
  'pulseWidth',
  'pulseDensity',
  'cableCount',
  'thickness',
  'rimWidth',
  'waviness',
  'sway',
  'bend',
  'glow',
  'brightness',
  'grain',
  'lightMode',
];

export function detectPresetId(config: LightTunnelConfig): string | null {
  for (const preset of TUNNEL_PRESETS) {
    const candidate = normalizeConfig(preset.config);
    const matches = compareKeys.every((key) => {
      const a = candidate[key];
      const b = config[key];
      if (typeof a === 'number' && typeof b === 'number') {
        return Math.abs(a - b) < 0.001;
      }
      return a === b;
    });
    if (matches) return preset.id;
  }
  return null;
}

const formatNum = (value: number): string => {
  const rounded = Math.round(value * 100) / 100;
  return String(rounded);
};

export function buildUsageSnippet(config: LightTunnelConfig): string {
  const alwaysInclude = new Set<keyof LightTunnelConfig>([
    'cableColor',
    'pulseColor',
    'cableCount',
    'pulseDensity',
    'flowDirection',
    'mouseInteraction',
    'clickSurge',
  ]);

  const orderedKeys: readonly (keyof LightTunnelConfig)[] = [
    'cableColor',
    'pulseColor',
    'tunnelColor',
    'tunnelOpacity',
    'cableCount',
    'pulseDensity',
    'flowDirection',
    'speed',
    'pulseSpeed',
    'pulseLength',
    'pulseBlend',
    'pulseWidth',
    'thickness',
    'rimWidth',
    'waviness',
    'sway',
    'bend',
    'glow',
    'brightness',
    'grain',
    'grainIntensity',
    'size',
    'opacity',
    'colorVariance',
    'mouseInteraction',
    'mouseStrength',
    'clickSurge',
    'lightMode',
    'variation',
  ];

  const lines: string[] = [];
  for (const key of orderedKeys) {
    const value = config[key];
    const def = DEFAULT_CONFIG[key];
    const changed =
      typeof value === 'number' && typeof def === 'number'
        ? Math.abs(value - def) >= 0.001
        : value !== def;

    if (!alwaysInclude.has(key) && !changed) continue;

    if (typeof value === 'boolean') {
      lines.push(value ? `  ${key}` : `  ${key}={false}`);
    } else if (typeof value === 'string') {
      lines.push(`  ${key}="${value}"`);
    } else {
      lines.push(`  ${key}={${formatNum(value)}}`);
    }
  }

  return `<LightTunnel\n${lines.join('\n')}\n/>`;
}
