import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Icon } from './Icon';
import { LineBadge } from './Transit';
import { Radius, Spacing, useTheme } from '@/lib/theme';
import { api } from '@/lib/api';
import { formatDistance, formatTime, countdown, plural } from '@/lib/format';
import { toggleFavoriteStop, useFavorites } from '@/lib/storage';
import type { Departure, LineRouteResponse, Stop, StopResponse } from '@/lib/types';

type StopDetailProps = {
  stop: Stop;
  user: { lat: number; lon: number } | null;
  onBack: () => void;
};

export function StopDetail({ stop, user, onBack }: StopDetailProps) {
  const theme = useTheme();
  const favs = useFavorites();
  const [data, setData] = useState<StopResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lineFilter, setLineFilter] = useState<string | null>(null);
  const [lineRoute, setLineRoute] = useState<LineRouteResponse | null>(null);
  const [lineDir, setLineDir] = useState(0);
  const [loadingLine, setLoadingLine] = useState(false);

  const isFavorite = favs.some((item) => item.id === stop.id);

  const load = useCallback(
    async (silent = false) => {
      if (!silent) {
        setLoading(true);
        setError(null);
        setData(null);
      }
      try {
        const result = await api.stop(stop.id, user?.lat, user?.lon);
        setData(result);
        setError(null);
      } catch (err) {
        if (!silent) setError((err as Error).message || 'Nie udało się pobrać odjazdów');
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [stop.id, user?.lat, user?.lon]
  );

  useEffect(() => {
    setLineFilter(null);
    setLineRoute(null);
    load();
    const timer = setInterval(() => load(true), 25000);
    return () => clearInterval(timer);
  }, [load]);

  const stopInfo = data?.stop ?? stop;
  const lines = stopInfo.lines ?? [];
  const departures = useMemo(() => {
    const list = data?.departures ?? [];
    return lineFilter ? list.filter((item) => item.lineId === lineFilter) : list;
  }, [data?.departures, lineFilter]);

  const openLine = useCallback(async (lineId: string) => {
    if (!lineId) return;
    setLoadingLine(true);
    setLineRoute(null);
    try {
      const result = await api.line(lineId);
      setLineRoute(result);
      setLineDir(0);
    } catch {
      setLineRoute(null);
    } finally {
      setLoadingLine(false);
    }
  }, []);

  if (lineRoute) {
    const direction = lineRoute.directions[lineDir] ?? lineRoute.directions[0];
    return (
      <View>
        <View style={styles.topRow}>
          <Pressable
            onPress={() => setLineRoute(null)}
            style={({ pressed }) => [
              styles.circleBtn,
              { backgroundColor: theme.cardMuted },
              pressed && { opacity: 0.7 },
            ]}>
            <Icon name="chevron.left" size={18} color={theme.text} weight="semibold" />
          </Pressable>
          <View style={styles.lineHeader}>
            <Text style={[styles.eyebrow, { color: theme.text2 }]}>TRASA LINII</Text>
            <View style={styles.lineNameRow}>
              <LineBadge line={{ name: lineRoute.line.name, type: lineRoute.line.type }} />
              <Text style={[styles.lineType, { color: theme.text2 }]}>
                {lineRoute.line.type === 'tram' ? 'tramwaj' : 'autobus'}
              </Text>
            </View>
          </View>
        </View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.dirRow}>
          {lineRoute.directions.map((item, index) => {
            const active = index === lineDir;
            return (
              <Pressable
                key={item.heading + index}
                onPress={() => setLineDir(index)}
                style={[
                  styles.chip,
                  { backgroundColor: active ? theme.text : theme.cardMuted },
                ]}>
                <Text
                  style={[
                    styles.chipText,
                    { color: active ? theme.bg : theme.text },
                  ]}>
                  → {item.heading}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
        <View style={[styles.card, { backgroundColor: theme.card }]}>
          {(direction?.stops ?? []).map((routeStop, index, list) => (
            <View
              key={routeStop.code + index}
              style={[
                styles.routeStop,
                index < list.length - 1 && {
                  borderBottomWidth: StyleSheet.hairlineWidth,
                  borderBottomColor: theme.separator,
                },
              ]}>
              <View
                style={[
                  styles.routeDot,
                  { backgroundColor: routeStop.current ? theme.accent : theme.text3 },
                ]}
              />
              <View style={styles.routeCopy}>
                <Text style={[styles.routeName, { color: theme.text }]}>{routeStop.name}</Text>
                {routeStop.current ? (
                  <Text style={[styles.routeHere, { color: theme.text2 }]}>Tu jesteś</Text>
                ) : null}
              </View>
              <Text style={[styles.routeMin, { color: theme.text2 }]}>
                {Number.isFinite(routeStop.minutes) ? `${routeStop.minutes} min` : ''}
              </Text>
            </View>
          ))}
        </View>
      </View>
    );
  }

  const typeLabel = stopInfo.types?.includes('tram')
    ? stopInfo.types.includes('bus')
      ? 'tramwaje i autobusy'
      : 'tramwaje'
    : 'autobusy';
  const metaParts = [typeLabel, formatDistance(stopInfo.distance)];
  if (lines.length) {
    metaParts.push(`${lines.length} ${plural(lines.length, 'linia', 'linie', 'linii')}`);
  }

  return (
    <View>
      <View style={styles.topRow}>
        <Pressable
          onPress={onBack}
          style={({ pressed }) => [
            styles.circleBtn,
            { backgroundColor: theme.cardMuted },
            pressed && { opacity: 0.7 },
          ]}>
          <Icon name="chevron.left" size={18} color={theme.text} weight="semibold" />
        </Pressable>
        <View style={{ flex: 1 }} />
        <Pressable
          onPress={() => toggleFavoriteStop({ ...stopInfo, distance: stopInfo.distance })}
          style={({ pressed }) => [
            styles.circleBtn,
            { backgroundColor: theme.cardMuted },
            pressed && { opacity: 0.7 },
          ]}>
          <Icon
            name={isFavorite ? 'star.fill' : 'star'}
            size={18}
            color={isFavorite ? theme.text : theme.text2}
            weight="semibold"
          />
        </Pressable>
      </View>

      <View style={styles.header}>
        <Text style={[styles.eyebrow, { color: theme.text2 }]}>PRZYSTANEK</Text>
        <Text style={[styles.title, { color: theme.text }]}>{stopInfo.name}</Text>
        <Text style={[styles.subtitle, { color: theme.text2 }]}>
          {metaParts.filter(Boolean).join(' · ')}
        </Text>
      </View>

      {lines.length ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chips}>
          <Pressable
            onPress={() => setLineFilter(null)}
            style={[
              styles.chip,
              { backgroundColor: !lineFilter ? theme.text : theme.cardMuted },
            ]}>
            <Text style={[styles.chipText, { color: !lineFilter ? theme.bg : theme.text }]}>
              Wszystkie
            </Text>
          </Pressable>
          {lines.map((line) => {
            const active = lineFilter === line.id;
            return (
              <Pressable
                key={line.id}
                onPress={() => setLineFilter(active ? null : line.id)}
                style={[
                  styles.chip,
                  { backgroundColor: active ? theme.text : theme.cardMuted },
                ]}>
                <Text style={[styles.chipText, { color: active ? theme.bg : theme.text }]}>
                  {line.name}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}

      {loading && !data ? (
        <View style={[styles.loading, { backgroundColor: theme.card }]}>
          <ActivityIndicator color={theme.text2} />
        </View>
      ) : error && !data ? (
        <View style={[styles.loading, { backgroundColor: theme.card }]}>
          <Text style={[styles.errorText, { color: theme.text2 }]}>{error}</Text>
          <Pressable
            onPress={() => load()}
            style={[styles.retryBtn, { backgroundColor: theme.accent }]}>
            <Text style={[styles.retryText, { color: theme.accentInk }]}>Spróbuj ponownie</Text>
          </Pressable>
        </View>
      ) : (
        <View style={[styles.card, { backgroundColor: theme.card }]}>
          {departures.length ? (
            departures.map((departure, index) => (
              <DepartureRow
                key={`${departure.lineId}-${departure.at}-${index}`}
                departure={departure}
                isLast={index === departures.length - 1}
                onPress={() => openLine(departure.lineId)}
              />
            ))
          ) : (
            <Text style={[styles.emptyText, { color: theme.text2 }]}>
              Brak najbliższych odjazdów{loadingLine ? '…' : ''}
            </Text>
          )}
        </View>
      )}
      {data?.stale ? (
        <Text style={[styles.warning, { color: theme.text2 }]}>
          {data.warning || 'Ostatnio znane odjazdy'}
        </Text>
      ) : null}
    </View>
  );
}

function DepartureRow({
  departure,
  isLast,
  onPress,
}: {
  departure: Departure;
  isLast: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.depRow,
        !isLast && {
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: theme.separator,
        },
        pressed && { backgroundColor: theme.cardMuted },
      ]}>
      <LineBadge line={{ name: departure.line, type: departure.type }} />
      <View style={styles.depMain}>
        <Text style={[styles.depHeading, { color: theme.text }]} numberOfLines={1}>
          {departure.heading || 'Kierunek'}
        </Text>
        <View style={styles.depSubRow}>
          {departure.live ? (
            <View style={[styles.liveDot, { backgroundColor: theme.live }]} />
          ) : null}
          <Text style={[styles.depSub, { color: theme.text2 }]} numberOfLines={1}>
            {departure.live ? 'na żywo' : 'rozkład'}
            {departure.lowFloor ? ' · niskopodłogowy' : ''}
          </Text>
        </View>
      </View>
      <View style={styles.depTime}>
        <Text style={[styles.depCount, { color: theme.text }]}>{countdown(departure.at)}</Text>
        <Text style={[styles.depClock, { color: theme.text2 }]}>{formatTime(departure.at)}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 14,
  },
  circleBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lineHeader: {
    flex: 1,
    minWidth: 0,
  },
  eyebrow: {
    fontSize: 10,
    fontWeight: '600',
    letterSpacing: 0.8,
  },
  lineNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 3,
  },
  lineType: {
    fontSize: 13,
  },
  header: {
    marginBottom: 14,
  },
  title: {
    fontSize: 28,
    fontWeight: '700',
    letterSpacing: -0.045,
    lineHeight: 33,
    marginTop: 3,
  },
  subtitle: {
    marginTop: 4,
    fontSize: 13,
  },
  chips: {
    gap: 6,
    paddingBottom: 12,
  },
  dirRow: {
    gap: 6,
    paddingBottom: 12,
  },
  chip: {
    height: 34,
    paddingHorizontal: 13,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipText: {
    fontSize: 13,
    fontWeight: '600',
    letterSpacing: -0.01,
  },
  card: {
    borderRadius: Radius.card,
    overflow: 'hidden',
  },
  loading: {
    borderRadius: Radius.card,
    paddingVertical: 34,
    alignItems: 'center',
    gap: 12,
  },
  errorText: {
    fontSize: 13,
    textAlign: 'center',
    paddingHorizontal: 20,
  },
  retryBtn: {
    height: 40,
    paddingHorizontal: 18,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  retryText: {
    fontSize: 13,
    fontWeight: '700',
  },
  emptyText: {
    fontSize: 13,
    textAlign: 'center',
    paddingVertical: 24,
  },
  warning: {
    fontSize: 11,
    marginTop: 8,
    paddingHorizontal: 4,
  },
  depRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  depMain: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  depHeading: {
    fontSize: 15,
    fontWeight: '600',
    letterSpacing: -0.018,
  },
  depSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  depSub: {
    fontSize: 11,
  },
  depTime: {
    alignItems: 'flex-end',
    gap: 1,
  },
  depCount: {
    fontSize: 14,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  depClock: {
    fontSize: 10.5,
    fontVariant: ['tabular-nums'],
  },
  routeStop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  routeDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  routeCopy: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  routeName: {
    fontSize: 14.5,
    fontWeight: '500',
  },
  routeHere: {
    fontSize: 10.5,
    fontWeight: '600',
  },
  routeMin: {
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
});
