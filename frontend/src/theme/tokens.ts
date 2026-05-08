// DataLink design tokens - inspired by Linear / Bytebase

export const palette = {
  brand: {
    50: '#eef4ff',
    100: '#dbe6ff',
    200: '#bccfff',
    300: '#8eaeff',
    400: '#5d83ff',
    500: '#3a5cff',
    600: '#2742f0',
    700: '#1f33ce',
    800: '#1d2ea7',
    900: '#1e2c83',
  },
  success: '#16a34a',
  warning: '#f59e0b',
  danger: '#ef4444',
  info: '#0ea5e9',

  // dark sidebar palette (Linear-style)
  sidebar: {
    bg: '#0d0e10',
    bgHover: '#1a1b1f',
    bgActive: '#23252c',
    border: '#1f2024',
    text: '#9ca3af',
    textActive: '#ffffff',
    accent: '#5d83ff',
  },

  // light main area
  surface: {
    bg: '#f8f9fb',
    card: '#ffffff',
    border: '#e6e8ec',
    borderStrong: '#d4d6db',
    text: '#0f1115',
    textSecondary: '#5b6171',
    textTertiary: '#8b91a0',
  },

  chart: ['#5d83ff', '#16a34a', '#f59e0b', '#ef4444', '#a855f7', '#06b6d4', '#ec4899', '#84cc16'],
}

export const radius = {
  sm: 6,
  md: 10,
  lg: 14,
  xl: 18,
}

export const shadow = {
  sm: '0 1px 2px rgba(15,17,21,0.04), 0 1px 1px rgba(15,17,21,0.06)',
  md: '0 4px 12px rgba(15,17,21,0.06), 0 1px 2px rgba(15,17,21,0.06)',
  lg: '0 10px 30px rgba(15,17,21,0.08), 0 2px 6px rgba(15,17,21,0.06)',
  glow: '0 0 0 4px rgba(93,131,255,0.16)',
}

export const space = (n: number) => `${n * 4}px`
