import { StyleSheet } from 'react-native';
import { Host, ScrollView, Text, VStack } from '@expo/ui/swift-ui';
import {
  background,
  cornerRadius,
  font,
  foregroundStyle,
  frame,
  padding,
  textCase,
} from '@expo/ui/swift-ui/modifiers';
import { SwiftStopList } from './SwiftUIMapSheet';
import type { AppColors } from '@/lib/theme';
import type { Stop } from '@/lib/types';

type NativeSearchOverlayProps = {
  theme: AppColors;
  top: number;
  bottom: number;
  title: string | null;
  query: string;
  searching: boolean;
  stops: Stop[];
  onPick: (stop: Stop) => void;
};

export function NativeSearchOverlay({
  theme,
  top,
  bottom,
  title,
  query,
  searching,
  stops,
  onPick,
}: NativeSearchOverlayProps) {
  const emptyText =
    query.trim().length >= 2
      ? searching
        ? 'Szukam…'
        : 'Nie znaleziono przystanku'
      : 'Wpisz nazwę przystanku, żeby wyszukać';
  return (
    <Host
      style={[styles.host, { top, bottom }]}
      colorScheme={theme.scheme}>
      <ScrollView
        showsIndicators={false}
        modifiers={[
          background(theme.sheet),
          cornerRadius(26),
        ]}>
        <VStack
          spacing={0}
          alignment="leading"
          modifiers={[
            padding({ horizontal: 14, top: 14, bottom: 12 }),
            frame({ maxWidth: 1000, alignment: 'leading' }),
          ]}>
          {title ? (
            <Text
              modifiers={[
                textCase('uppercase'),
                font({ size: 10.5, weight: 'semibold' }),
                foregroundStyle(theme.text2),
                padding({ bottom: 4, leading: 4 }),
              ]}>
              {title}
            </Text>
          ) : null}
          {stops.length ? (
            <SwiftStopList stops={stops} theme={theme} onOpenStop={onPick} />
          ) : (
            <Text
              modifiers={[
                font({ size: 13 }),
                foregroundStyle(theme.text2),
                padding({ vertical: 30 }),
                frame({ maxWidth: 1000, alignment: 'center' }),
              ]}>
              {emptyText}
            </Text>
          )}
        </VStack>
      </ScrollView>
    </Host>
  );
}

const styles = StyleSheet.create({
  host: {
    position: 'absolute',
    left: 12,
    right: 12,
    zIndex: 19,
  },
});
