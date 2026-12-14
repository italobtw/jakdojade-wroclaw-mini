import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Icon } from './Icon';
import { useTheme } from '@/lib/theme';
import { formatDistance, plural } from '@/lib/format';
import type { Stop, StopLine } from '@/lib/types';

export function LineBadge({ line }: { line: StopLine | { name: string; type?: string } }) {
  const theme = useTheme();
  const isTram = line.type === 'tram';
  const bg = isTram ? theme.tramBg : theme.bus;
  const fg = isTram ? theme.tramFg : '#241B08';
  return (
    <View style={[styles.badge, { backgroundColor: bg }]}>
      <Text style={[styles.badgeText, { color: fg }]}>{line.name}</Text>
    </View>
  );
}

type StopRowProps = {
  stop: Stop;
  onPress: () => void;
  isLast?: boolean;
  showChevron?: boolean;
};

export function StopRow({ stop, onPress, isLast = false, showChevron = true }: StopRowProps) {
  const theme = useTheme();
  const lines = stop.lines ?? [];
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        !isLast && {
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: theme.separator,
        },
        pressed && { backgroundColor: theme.cardMuted },
      ]}>
      <View style={styles.rowMain}>
        <Text style={[styles.stopName, { color: theme.text }]} numberOfLines={1}>
          {stop.name}
        </Text>
        {lines.length ? (
          <View style={styles.lineRow}>
            {lines.slice(0, 5).map((line) => (
              <LineBadge key={line.id + line.name} line={line} />
            ))}
            {lines.length > 5 ? (
              <Text style={[styles.more, { color: theme.text2 }]}>+{lines.length - 5}</Text>
            ) : null}
          </View>
        ) : null}
      </View>
      <Text style={[styles.distance, { color: theme.text2 }]}>{formatDistance(stop.distance)}</Text>
      {showChevron ? <Icon name="chevron.right" size={13} color={theme.text3} weight="semibold" /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  badge: {
    minWidth: 26,
    height: 22,
    paddingHorizontal: 6,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: -0.01,
    fontVariant: ['tabular-nums'],
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 62,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  rowMain: {
    flex: 1,
    minWidth: 0,
    gap: 5,
  },
  stopName: {
    fontSize: 16,
    fontWeight: '600',
    letterSpacing: -0.02,
  },
  lineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 4,
  },
  more: {
    fontSize: 11,
    fontWeight: '600',
    marginLeft: 2,
  },
  distance: {
    fontSize: 12.5,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
  },
});
