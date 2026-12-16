import { useColorScheme } from 'react-native';
import { Platform } from 'react-native';

export type AppColors = {
  scheme: 'light' | 'dark';
  bg: string;
  sheet: string;
  card: string;
  cardMuted: string;
  text: string;
  text2: string;
  text3: string;
  accent: string;
  accentInk: string;
  separator: string;
  glassFallback: string;
  mapPin: string;
  mapPinInk: string;
  bus: string;
  tramBg: string;
  tramFg: string;
  live: string;
  toast: string;
  toastText: string;
};

const light: AppColors = {
  scheme: 'light',
  bg: '#F2F2F7',
  sheet: '#F2F2F7',
  card: '#FFFFFF',
  cardMuted: '#E5E5EA',
  text: '#000000',
  text2: '#6C6C70',
  text3: '#AEAEB2',
  accent: '#007AFF',
  accentInk: '#FFFFFF',
  separator: 'rgba(60,60,67,0.18)',
  glassFallback: 'rgba(255,255,255,0.76)',
  mapPin: '#FFFFFF',
  mapPinInk: '#1C1C1E',
  bus: '#FF9F0A',
  tramBg: '#1C1C1E',
  tramFg: '#FFFFFF',
  live: '#34C759',
  toast: 'rgba(28,28,30,0.94)',
  toastText: '#FFFFFF',
};

const dark: AppColors = {
  scheme: 'dark',
  bg: '#000000',
  sheet: '#1C1C1E',
  card: '#1C1C1E',
  cardMuted: '#2C2C2E',
  text: '#FFFFFF',
  text2: '#98989F',
  text3: '#5E5E63',
  accent: '#0A84FF',
  accentInk: '#FFFFFF',
  separator: 'rgba(84,84,88,0.65)',
  glassFallback: 'rgba(28,28,30,0.72)',
  mapPin: '#1C1C1E',
  mapPinInk: '#FFFFFF',
  bus: '#FF9F0A',
  tramBg: 'rgba(255,255,255,0.16)',
  tramFg: '#FFFFFF',
  live: '#30D158',
  toast: 'rgba(242,242,247,0.96)',
  toastText: '#000000',
};

export const Colors = { light, dark };

export function useTheme(): AppColors {
  const scheme = useColorScheme();
  return scheme === 'dark' ? dark : light;
}

export const Fonts = Platform.select({
  ios: {
    sans: 'system-ui',
    rounded: 'ui-rounded',
    mono: 'ui-monospace',
  },
  default: {
    sans: 'System',
    rounded: 'System',
    mono: 'monospace',
  },
})!;

export const Radius = {
  sheet: 30,
  card: 18,
  small: 12,
  pill: 999,
};

export const Spacing = {
  1: 4,
  2: 8,
  3: 12,
  4: 16,
  5: 20,
  6: 24,
  8: 32,
};

export const TAB_BAR_SPACE = 64;
