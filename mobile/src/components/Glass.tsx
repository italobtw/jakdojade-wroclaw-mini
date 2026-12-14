import { BlurView } from 'expo-blur';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { Platform, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import type { ReactNode } from 'react';
import { useTheme } from '@/lib/theme';

type GlassSurfaceProps = {
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  interactive?: boolean;
  glassStyle?: 'regular' | 'clear' | 'none';
  tintColor?: string;
  radius?: number;
};

const liquidAvailable = Platform.OS === 'ios' && isLiquidGlassAvailable();

export function GlassSurface({
  children,
  style,
  interactive = false,
  glassStyle = 'regular',
  tintColor,
  radius = 999,
}: GlassSurfaceProps) {
  const theme = useTheme();
  const flat = StyleSheet.flatten(style) || {};
  const borderRadius = typeof flat.borderRadius === 'number' ? flat.borderRadius : radius;

  if (liquidAvailable) {
    return (
      <GlassView
        glassEffectStyle={glassStyle}
        isInteractive={interactive}
        tintColor={tintColor}
        colorScheme={theme.scheme}
        style={[style, { borderRadius }]}>
        {children}
      </GlassView>
    );
  }

  return (
    <BlurView
      intensity={70}
      tint={theme.scheme === 'dark' ? 'dark' : 'light'}
      style={[
        style,
        {
          borderRadius,
          overflow: 'hidden',
          backgroundColor: flat.backgroundColor ?? theme.glassFallback,
        },
      ]}>
      {children}
    </BlurView>
  );
}
