import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as Location from 'expo-location';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GlassSurface } from './Glass';
import { Icon } from './Icon';
import { LineBadge, StopRow } from './Transit';
import { api } from '@/lib/api';
import { formatDistance, formatTime, plural, WARSAW_CENTER } from '@/lib/format';
import { Radius, useTheme } from '@/lib/theme';
import type { PlanPart, PlanResponse, PlanRoute, Stop } from '@/lib/types';

type Origin =
  | { mode: 'location'; lat?: number; lon?: number; label: string }
  | { mode: 'stop'; stop: Stop };

type PickerTarget = 'from' | 'to' | null;

export function TripScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [origin, setOrigin] = useState<Origin>({ mode: 'location', label: 'Moja lokalizacja' });
  const [destination, setDestination] = useState<Stop | null>(null);
  const [picker, setPicker] = useState<PickerTarget>(null);
  const [data, setData] = useState<PlanResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestRef = useRef(0);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        let permission = await Location.getForegroundPermissionsAsync();
        if (permission.status !== 'granted') {
          permission = await Location.requestForegroundPermissionsAsync();
        }
        if (permission.status !== 'granted') {
          if (active) setOrigin({ mode: 'location', ...WARSAW_CENTER, label: 'Centrum Wrocławia' });
          return;
        }
        const position = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        });
        if (active) {
          setOrigin({
            mode: 'location',
            lat: position.coords.latitude,
            lon: position.coords.longitude,
            label: 'Moja lokalizacja',
          });
        }
      } catch {
        if (active) setOrigin({ mode: 'location', ...WARSAW_CENTER, label: 'Centrum Wrocławia' });
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const search = useCallback(async () => {
    const to = destination;
    if (!to?.id) return;
    const token = ++requestRef.current;
    setLoading(true);
    setError(null);
    setData(null);
    try {
      const params =
        origin.mode === 'stop'
          ? { fromId: origin.stop.id, toId: to.id, count: 4 }
          : {
              fromLat: origin.lat ?? WARSAW_CENTER.lat,
              fromLon: origin.lon ?? WARSAW_CENTER.lon,
              fromName: origin.label,
              toId: to.id,
              count: 4,
            };
      const response = await api.plan(params);
      if (token === requestRef.current) setData(response);
    } catch (err) {
      if (token === requestRef.current) {
        setError((err as Error).message || 'Nie udało się sprawdzić połączeń');
      }
    } finally {
      if (token === requestRef.current) setLoading(false);
    }
  }, [destination, origin]);

  const pick = useCallback(
    (stop: Stop) => {
      if (picker === 'from') setOrigin({ mode: 'stop', stop });
      if (picker === 'to') setDestination(stop);
      setPicker(null);
    },
    [picker]
  );

  useEffect(() => {
    if (destination) search();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [destination, origin]);

  const originLabel = origin.mode === 'stop' ? origin.stop.name : origin.label;

  return (
    <View style={[styles.root, { backgroundColor: theme.bg, paddingTop: insets.top + 10 }]}>
      <ScrollView
        contentContainerStyle={[
          styles.scroll,
          { paddingBottom: insets.bottom + 96 },
        ]}
        showsVerticalScrollIndicator={false}>
        <View style={styles.head}>
          <Text style={[styles.eyebrow, { color: theme.text2 }]}>WROCŁAW</Text>
          <Text style={[styles.title, { color: theme.text }]}>Dokąd?</Text>
          <Text style={[styles.sub, { color: theme.text2 }]}>
            Wybierz cel. Sprawdzę najszybsze połączenia — bezpośrednie i z przesiadkami.
          </Text>
        </View>

        <View style={[styles.fields, { backgroundColor: theme.card }]}>
          <FieldRow
            label="SKĄD"
            value={originLabel}
            icon={origin.mode === 'stop' ? 'mappin.circle.fill' : 'location.fill'}
            onPress={() => setPicker('from')}
            last={false}
          />
          <FieldRow
            label="DOKĄD"
            value={destination?.name ?? 'Wybierz przystanek'}
            icon="magnifyingglass"
            onPress={() => setPicker('to')}
            last
            muted={!destination}
          />
        </View>

        {loading ? (
          <View style={[styles.status, { backgroundColor: theme.card }]}>
            <ActivityIndicator color={theme.text2} />
            <Text style={[styles.statusText, { color: theme.text2 }]}>Sprawdzam połączenia…</Text>
          </View>
        ) : error ? (
          <View style={[styles.status, { backgroundColor: theme.card }]}>
            <Text style={[styles.statusText, { color: theme.text2 }]}>{error}</Text>
            <Pressable
              onPress={search}
              style={[styles.retry, { backgroundColor: theme.accent }]}>
              <Text style={[styles.retryText, { color: theme.accentInk }]}>Spróbuj ponownie</Text>
            </Pressable>
          </View>
        ) : data ? (
          <TripResults data={data} originLabel={originLabel} />
        ) : destination ? (
          <View style={[styles.status, { backgroundColor: theme.card }]}>
            <Text style={[styles.statusText, { color: theme.text2 }]}>Gotowe do wyszukania</Text>
            <Pressable
              onPress={search}
              style={[styles.retry, { backgroundColor: theme.accent }]}>
              <Text style={[styles.retryText, { color: theme.accentInk }]}>Szukaj połączenia</Text>
            </Pressable>
          </View>
        ) : (
          <View style={[styles.status, { backgroundColor: theme.card }]}>
            <View style={[styles.statusIcon, { backgroundColor: theme.cardMuted }]}>
              <Icon name="arrow.triangle.turn.up.right.diamond.fill" size={22} color={theme.text} />
            </View>
            <Text style={[styles.statusTitle, { color: theme.text }]}>Dokąd jedziesz?</Text>
            <Text style={[styles.statusText, { color: theme.text2 }]}>
              Wybierz przystanek docelowy, żeby zobaczyć propozycje połączeń.
            </Text>
          </View>
        )}
      </ScrollView>

      <StopPickerModal
        visible={picker !== null}
        title={picker === 'from' ? 'Skąd jedziesz?' : 'Dokąd jedziesz?'}
        onClose={() => setPicker(null)}
        onPick={pick}
      />
    </View>
  );
}

function FieldRow({
  label,
  value,
  icon,
  onPress,
  last,
  muted,
}: {
  label: string;
  value: string;
  icon: 'location.fill' | 'magnifyingglass' | 'mappin.circle.fill';
  onPress: () => void;
  last: boolean;
  muted?: boolean;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.fieldRow,
        !last && {
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: theme.separator,
        },
        pressed && { backgroundColor: theme.cardMuted },
      ]}>
      <View style={[styles.fieldIcon, { backgroundColor: theme.cardMuted }]}>
        <Icon name={icon} size={18} color={theme.text} />
      </View>
      <View style={styles.fieldCopy}>
        <Text style={[styles.fieldLabel, { color: theme.text2 }]}>{label}</Text>
        <Text
          style={[styles.fieldValue, { color: muted ? theme.text2 : theme.text }]}
          numberOfLines={1}>
          {value}
        </Text>
      </View>
      <Icon name="chevron.right" size={13} color={theme.text3} weight="semibold" />
    </Pressable>
  );
}

function TripResults({ data, originLabel }: { data: PlanResponse; originLabel: string }) {
  const theme = useTheme();
  if (!data.routes?.length) {
    return (
      <View style={[styles.status, { backgroundColor: theme.card }]}>
        <Text style={[styles.statusTitle, { color: theme.text }]}>Brak połączenia</Text>
        <Text style={[styles.statusText, { color: theme.text2 }]}>
          Spróbuj innego celu albo przystanku startowego.
        </Text>
      </View>
    );
  }
  return (
    <View style={styles.results}>
      <View style={styles.resultsHead}>
        <Text style={[styles.eyebrow, { color: theme.text2 }]}>POŁĄCZENIA</Text>
        <Text style={[styles.resultsTitle, { color: theme.text }]}>{data.to?.name ?? ''}</Text>
        <Text style={[styles.resultsSub, { color: theme.text2 }]}>
          {data.routes.length} {plural(data.routes.length, 'propozycja', 'propozycje', 'propozycji')} · start: {originLabel}
        </Text>
      </View>
      {data.routes.slice(0, 4).map((route, index) => (
        <RouteCard key={route.id || index} route={route} />
      ))}
    </View>
  );
}

function RouteCard({ route }: { route: PlanRoute }) {
  const theme = useTheme();
  const transfers = route.transfers
    ? `${route.transfers} ${plural(route.transfers, 'przesiadka', 'przesiadki', 'przesiadek')}`
    : 'bez przesiadki';
  const meta = [transfers, route.walkMeters ? `${formatDistance(route.walkMeters)} pieszo` : '']
    .filter(Boolean)
    .join(' · ');
  return (
    <View style={[styles.routeCard, { backgroundColor: theme.card }]}>
      <View style={styles.routeHead}>
        <View style={styles.routeWhen}>
          <Text style={[styles.routeTime, { color: theme.text }]}>
            {route.startAt ? formatTime(route.startAt) : '—'}
          </Text>
          <Text style={[styles.routeArrow, { color: theme.text3 }]}>→</Text>
          <Text style={[styles.routeTime, { color: theme.text }]}>
            {route.endAt ? formatTime(route.endAt) : '—'}
          </Text>
        </View>
        <View style={[styles.durationPill, { backgroundColor: theme.cardMuted }]}>
          <Text style={[styles.durationText, { color: theme.text }]}>
            {route.durationMinutes} min
          </Text>
        </View>
      </View>
      <Text style={[styles.routeMeta, { color: theme.text2 }]}>{meta}</Text>
      <View style={styles.legs}>
        {route.parts.map((part, index) => (
          <Leg key={index} part={part} />
        ))}
      </View>
    </View>
  );
}

function Leg({ part }: { part: PlanPart }) {
  const theme = useTheme();
  if (part.type === 'walk') {
    return (
      <View style={styles.leg}>
        <View style={[styles.legIcon, { backgroundColor: theme.cardMuted }]}>
          <Icon name="figure.walk" size={16} color={theme.text2} />
        </View>
        <View style={styles.legCopy}>
          <Text style={[styles.legTitle, { color: theme.text }]}>{part.minutes} min pieszo</Text>
          <Text style={[styles.legSub, { color: theme.text2 }]}>{formatDistance(part.meters)}</Text>
        </View>
      </View>
    );
  }
  if (part.type === 'transfer') {
    return (
      <View style={styles.transferRow}>
        <Icon name="arrow.left.arrow.right" size={13} color={theme.text2} />
        <Text style={[styles.transferText, { color: theme.text2 }]}>
          Przesiadka · {part.minutes} min{part.meters ? ` pieszo · ${formatDistance(part.meters)}` : ''}
        </Text>
      </View>
    );
  }
  return (
    <View style={styles.leg}>
      <LineBadge line={{ name: part.line ?? '?', type: part.lineType }} />
      <View style={styles.legCopy}>
        <Text style={[styles.legTitle, { color: theme.text }]} numberOfLines={1}>
          {part.from} → {part.to}
        </Text>
        <Text style={[styles.legSub, { color: theme.text2 }]} numberOfLines={1}>
          kier. {part.direction} · {part.stops} {plural(part.stops ?? 0, 'przystanek', 'przystanki', 'przystanków')} · {part.minutes} min
        </Text>
      </View>
      {part.departureAt ? (
        <Text style={[styles.legTime, { color: theme.text2 }]}>{formatTime(part.departureAt)}</Text>
      ) : null}
    </View>
  );
}

function StopPickerModal({
  visible,
  title,
  onClose,
  onPick,
}: {
  visible: boolean;
  title: string;
  onClose: () => void;
  onPick: (stop: Stop) => void;
}) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Stop[]>([]);
  const [searching, setSearching] = useState(false);
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);

  useEffect(() => {
    if (!visible) {
      setQuery('');
      setResults([]);
      return;
    }
    const timer = setTimeout(() => inputRef.current?.focus(), 250);
    return () => clearTimeout(timer);
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setSearching(false);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const response = await api.search(trimmed, null, null, { signal: controller.signal });
        setResults(response.stops ?? []);
      } catch (error) {
        if ((error as Error)?.name !== 'AbortError') setResults([]);
      } finally {
        setSearching(false);
      }
    }, 220);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, visible]);

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={[styles.modalRoot, { backgroundColor: theme.bg, paddingTop: 14 }]}>
        <View style={styles.modalHead}>
          <Text style={[styles.modalTitle, { color: theme.text }]}>{title}</Text>
          <Pressable onPress={onClose} hitSlop={10}>
            <Text style={[styles.modalCancel, { color: theme.text2 }]}>Anuluj</Text>
          </Pressable>
        </View>
        <GlassSurface style={styles.modalSearch} radius={24}>
          <Icon name="magnifyingglass" size={18} color={theme.text2} />
          <TextInput
            ref={inputRef}
            value={query}
            onChangeText={setQuery}
            placeholder="Szukaj przystanku"
            placeholderTextColor={theme.text2}
            style={[styles.modalInput, { color: theme.text }]}
            autoCorrect={false}
            autoCapitalize="none"
            returnKeyType="search"
          />
        </GlassSurface>
        {searching && !results.length ? (
          <ActivityIndicator color={theme.text2} style={{ marginTop: 28 }} />
        ) : results.length ? (
          <FlatList
            data={results}
            keyExtractor={(item) => item.id}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={[styles.modalList, { paddingBottom: insets.bottom + 20 }]}
            renderItem={({ item, index }) => (
              <StopRow
                stop={item}
                onPress={() => {
                  onPick(item);
                  setQuery('');
                  setResults([]);
                }}
                isLast={index === results.length - 1}
              />
            )}
          />
        ) : (
          <View style={styles.modalEmpty}>
            <Text style={[styles.statusText, { color: theme.text2 }]}>
              {query.trim().length >= 2 ? 'Nie znaleziono przystanku' : 'Wpisz nazwę przystanku'}
            </Text>
          </View>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: { paddingHorizontal: 18 },
  head: { paddingTop: 8, paddingBottom: 18 },
  eyebrow: { fontSize: 10.5, fontWeight: '600', letterSpacing: 0.9 },
  title: {
    fontSize: 34,
    fontWeight: '700',
    letterSpacing: -0.05,
    lineHeight: 39,
    marginTop: 3,
  },
  sub: { fontSize: 14, lineHeight: 20, marginTop: 6, maxWidth: 330 },
  fields: { borderRadius: Radius.card, overflow: 'hidden', marginBottom: 16 },
  fieldRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    minHeight: 66,
  },
  fieldIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fieldCopy: { flex: 1, minWidth: 0, gap: 1 },
  fieldLabel: { fontSize: 10, fontWeight: '600', letterSpacing: 0.8 },
  fieldValue: { fontSize: 15.5, fontWeight: '600', letterSpacing: -0.02 },
  status: {
    borderRadius: Radius.card,
    padding: 28,
    alignItems: 'center',
    gap: 10,
  },
  statusIcon: {
    width: 52,
    height: 52,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  statusTitle: { fontSize: 17, fontWeight: '600', letterSpacing: -0.025 },
  statusText: { fontSize: 13, lineHeight: 19, textAlign: 'center', maxWidth: 280 },
  retry: {
    height: 42,
    paddingHorizontal: 20,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  retryText: { fontSize: 13.5, fontWeight: '700' },
  results: { gap: 10 },
  resultsHead: { paddingHorizontal: 2, paddingBottom: 4 },
  resultsTitle: { fontSize: 24, fontWeight: '700', letterSpacing: -0.04, marginTop: 2 },
  resultsSub: { fontSize: 12.5, marginTop: 2 },
  routeCard: {
    borderRadius: Radius.card,
    padding: 15,
    marginBottom: 2,
  },
  routeHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  routeWhen: { flexDirection: 'row', alignItems: 'baseline', gap: 5 },
  routeTime: { fontSize: 21, fontWeight: '700', letterSpacing: -0.04, fontVariant: ['tabular-nums'] },
  routeArrow: { fontSize: 15, fontWeight: '500' },
  durationPill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: Radius.pill },
  durationText: { fontSize: 11.5, fontWeight: '600', fontVariant: ['tabular-nums'] },
  routeMeta: { fontSize: 11.5, marginTop: 2 },
  legs: { marginTop: 10, gap: 2 },
  leg: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
  legIcon: {
    width: 34,
    height: 34,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  legCopy: { flex: 1, minWidth: 0, gap: 1 },
  legTitle: { fontSize: 14.5, fontWeight: '600', letterSpacing: -0.018 },
  legSub: { fontSize: 11 },
  legTime: { fontSize: 12, fontVariant: ['tabular-nums'] },
  transferRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6, paddingLeft: 10 },
  transferText: { fontSize: 11.5, fontWeight: '500' },
  modalRoot: { flex: 1, paddingHorizontal: 16 },
  modalHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingBottom: 12 },
  modalTitle: { fontSize: 24, fontWeight: '700', letterSpacing: -0.04 },
  modalCancel: { fontSize: 14, fontWeight: '600' },
  modalSearch: {
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    marginBottom: 10,
  },
  modalInput: { flex: 1, fontSize: 15, fontWeight: '500', paddingVertical: 0 },
  modalList: { paddingTop: 4 },
  modalEmpty: { paddingTop: 36, alignItems: 'center' },
});
