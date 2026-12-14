import { useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  Button,
  Host,
  HStack,
  Image,
  TextField,
  useNativeState,
  type TextFieldRef,
} from '@expo/ui/swift-ui';
import {
  autocorrectionDisabled,
  background,
  buttonStyle,
  controlSize,
  cornerRadius,
  font,
  foregroundStyle,
  frame,
  glassEffect,
  padding,
  textFieldStyle,
  textInputAutocapitalization,
  tint,
} from '@expo/ui/swift-ui/modifiers';
import { isLiquidGlassAvailable } from 'expo-glass-effect';
import type { AppColors } from '@/lib/theme';

type NativeSearchBarProps = {
  theme: AppColors;
  value: string;
  onChangeText: (value: string) => void;
  searchOpen: boolean;
  focusToken: number;
  onFocus: () => void;
  onCancel: () => void;
  onClear: () => void;
};

export function NativeSearchBar({
  theme,
  value,
  onChangeText,
  searchOpen,
  focusToken,
  onFocus,
  onCancel,
  onClear,
}: NativeSearchBarProps) {
  const text = useNativeState('');
  const fieldRef = useRef<TextFieldRef>(null);
  const lastReported = useRef('');
  const liquid = isLiquidGlassAvailable();

  useEffect(() => {
    if (value !== lastReported.current) {
      lastReported.current = value;
      fieldRef.current?.setText(value).catch(() => {});
    }
  }, [value]);

  useEffect(() => {
    if (focusToken > 0) {
      fieldRef.current?.focus().catch(() => {});
    }
  }, [focusToken]);

  useEffect(() => {
    if (!searchOpen) {
      fieldRef.current?.blur().catch(() => {});
    }
  }, [searchOpen]);

  const containerModifiers = [
    padding({ horizontal: 14 }),
    frame({ maxWidth: 1000, maxHeight: 48 }),
    ...(liquid
      ? [glassEffect({ shape: 'capsule', glass: { variant: 'regular' } })]
      : [background(theme.glassFallback), cornerRadius(24)]),
  ];

  return (
    <View style={styles.wrap}>
      <Host style={styles.host} colorScheme={theme.scheme}>
        <HStack spacing={8} modifiers={containerModifiers}>
          <Image systemName="magnifyingglass" size={17} color={theme.text2} />
          <TextField
            ref={fieldRef}
            text={text}
            placeholder="Szukaj przystanku"
            onTextChange={(next) => {
              lastReported.current = next;
              onChangeText(next);
            }}
            onFocusChange={(focused) => {
              if (focused) onFocus();
            }}
            modifiers={[
              textFieldStyle('plain'),
              font({ size: 15, weight: 'medium' }),
              foregroundStyle(theme.text),
              autocorrectionDisabled(),
              textInputAutocapitalization('never'),
              frame({ maxWidth: 1000 }),
            ]}
          />
          {value ? (
            <Image
              systemName="xmark.circle.fill"
              size={17}
              color={theme.text3}
              onPress={onClear}
            />
          ) : null}
          {searchOpen ? (
            <Button
              label="Anuluj"
              onPress={onCancel}
              modifiers={[
                buttonStyle('plain'),
                controlSize('small'),
                tint(theme.text),
                font({ size: 13, weight: 'semibold' }),
              ]}
            />
          ) : null}
        </HStack>
      </Host>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flex: 1,
    height: 48,
  },
  host: {
    flex: 1,
  },
});
