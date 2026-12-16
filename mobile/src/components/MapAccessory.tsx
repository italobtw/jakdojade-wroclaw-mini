import { NativeTabs } from 'expo-router/native-tabs';
import { usePathname } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Icon } from './Icon';
import { useMapPanel, requestOpenPanel } from '@/lib/mapPanel';
import { useTheme } from '@/lib/theme';

export function MapAccessory() {
  const pathname = usePathname();
  const placement = NativeTabs.BottomAccessory.usePlacement();
  const theme = useTheme();
  const { summary, open, searching } = useMapPanel();

  if (pathname !== '/' || !summary || open || searching) return null;

  if (placement === 'inline') {
    return (
      <Pressable onPress={requestOpenPanel} hitSlop={10} style={styles.inline}>
        <View style={[styles.iconSmall, { backgroundColor: theme.accent }]}>
          <Icon name={summary.icon} size={14} color={theme.accentInk} weight="semibold" />
        </View>
      </Pressable>
    );
  }

  return (
    <Pressable
      onPress={requestOpenPanel}
      style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}>
      <View style={[styles.icon, { backgroundColor: theme.card }]}>
        <Icon name={summary.icon} size={17} color={theme.text} weight="semibold" />
      </View>
      <View style={styles.copy}>
        <Text style={[styles.title, { color: theme.text }]} numberOfLines={1}>
          {summary.title}
        </Text>
        <Text style={[styles.subtitle, { color: theme.text2 }]} numberOfLines={1}>
          {summary.subtitle}
        </Text>
      </View>
      <Icon name="chevron.up" size={14} color={theme.text2} weight="semibold" />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingHorizontal: 16,
    paddingVertical: 10,
    minHeight: 56,
  },
  icon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconSmall: {
    width: 26,
    height: 26,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inline: {
    padding: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  copy: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  title: {
    fontSize: 15,
    fontWeight: '600',
    letterSpacing: -0.02,
  },
  subtitle: {
    fontSize: 12,
  },
});
