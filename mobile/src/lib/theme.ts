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
  bg: '#F4F3EF',
  sheet: '#F4F3EF',
  card: '#FFFFFF',
  cardMuted: '#ECEBE4',
  text: '#111110',
  text2: '#7C7A73',
  text3: '#B4B1A8',
  accent: '#DEF25A',
  accentInk: '#111110',
  separator: 'rgba(17,17,16,0.09)',
  glassFallback: 'rgba(255,255,255,0.76)',
  mapPin: '#FFFFFF',
  mapPinInk: '#111110',
  bus: '#F2A900',
  tramBg: '#111110',
  tramFg: '#FFFFFF',
  live: '#36C95A',
  toast: 'rgba(17,17,16,0.94)',
  toastText: '#FFFFFF',
};

const dark: AppColors = {
  scheme: 'dark',
  bg: '#0B0B0A',
  sheet: '#121211',
  card: '#1B1B19',
  cardMuted: '#242421',
  text: '#F4F3EF',
  text2: '#A09E96',
  text3: '#66645E',
  accent: '#DEF25A',
  accentInk: '#111110',
  separator: 'rgba(255,255,255,0.09)',
  glassFallback: 'rgba(27,27,25,0.68)',
  mapPin: '#1B1B19',
  mapPinInk: '#F4F3EF',
  bus: '#F6AA1C',
  tramBg: 'rgba(255,255,255,0.16)',
  tramFg: '#F4F3EF',
  live: '#36C95A',
  toast: 'rgba(244,243,239,0.95)',
  toastText: '#111110',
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
