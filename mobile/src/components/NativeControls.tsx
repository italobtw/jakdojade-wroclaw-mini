import { Button, Host, HStack, Picker, Text } from '@expo/ui/swift-ui';
import { buttonStyle, controlSize, pickerStyle, tag, tint } from '@expo/ui/swift-ui/modifiers';
import { StyleSheet, View } from 'react-native';
import { useTheme } from '@/lib/theme';

type SegmentOption<T extends string> = {
  label: string;
  value: T;
};

type SegmentedProps<T extends string> = {
  options: SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
};

export function SegmentedPicker<T extends string>({ options, value, onChange }: SegmentedProps<T>) {
  return (
    <Host style={styles.pickerHost}>
      <Picker
        label=""
        selection={value}
        onSelectionChange={(selection) => onChange(selection as T)}
        modifiers={[pickerStyle('segmented')]}>
        {options.map((option) => (
          <Text key={option.value} modifiers={[tag(option.value)]}>
            {option.label}
          </Text>
        ))}
      </Picker>
    </Host>
  );
}

type ActionButtonsProps = {
  primaryLabel: string;
  secondaryLabel?: string;
  onPrimary: () => void;
  onSecondary?: () => void;
};

export function NativeActionButtons({
  primaryLabel,
  secondaryLabel,
  onPrimary,
  onSecondary,
}: ActionButtonsProps) {
  const theme = useTheme();
  return (
    <View style={styles.actionsWrap}>
      <Host matchContents={{ vertical: true }} style={styles.actionsHost}>
        <HStack spacing={10}>
          {secondaryLabel && onSecondary ? (
            <Button
              label={secondaryLabel}
              systemImage="magnifyingglass"
              onPress={onSecondary}
              modifiers={[buttonStyle('glass'), controlSize('large')]}
            />
          ) : null}
          <Button
            label={primaryLabel}
            systemImage="arrow.triangle.turn.up.right.diamond.fill"
            onPress={onPrimary}
            modifiers={[
              buttonStyle('glassProminent'),
              controlSize('large'),
              tint(theme.accent),
            ]}
          />
        </HStack>
      </Host>
    </View>
  );
}

const styles = StyleSheet.create({
  pickerHost: {
    width: '100%',
    height: 44,
  },
  actionsWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
    paddingVertical: 4,
  },
  actionsHost: {
    width: '100%',
  },
});
