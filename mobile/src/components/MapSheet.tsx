import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Icon } from './Icon';
import { SegmentedPicker, NativeActionButtons } from './NativeControls';
import { StopRow } from './Transit';
import { Radius, Spacing, useTheme } from '@/lib/theme';
import { formatDistance, formatTime, countdown, plural } from '@/lib/format';
import type { RailStationBoard, Stop, TrainDeparture, TrainsResponse } from '@/lib/types';

export type SheetTab = 'stops' | 'trains';

export type NearbyState = {
  mode: 'nearby' | 'city' | 'empty';
  stops: Stop[];
};

type MapSheetProps = {
  nearby: NearbyState;
  trains: TrainsResponse | null;
  activeTab: SheetTab;
  onTabChange: (tab: SheetTab) => void;
  onOpenStop: (stop: Stop) => void;
  onSearch: () => void;
  onPlan: () => void;
  loadingTrains?: boolean;
};

function trainStations(trains: TrainsResponse | null): RailStationBoard[] {
  if (!trains?.ok) return [];
  if (Array.isArray(trains.stations) && trains.stations.length) return trains.stations;
  if (trains.station) {
    return [{ ...trains.station, departures: trains.departures ?? [] }];
  }
  return [];
}

export function MapSheet({
  nearby,
  trains,
  activeTab,
  onTabChange,
  onOpenStop,
  onSearch,
  onPlan,
  loadingTrains,
}: MapSheetProps) {
  const theme = useTheme();
  const stations = trainStations(trains);
  const hasTrains = stations.length > 0;
  const tab: SheetTab = activeTab === 'trains' && hasTrains ? 'trains' : 'stops';

  const farthest = nearby.stops[nearby.stops.length - 1]?.distance;
  let title = 'W pobliżu';
  let subtitle = '';
  if (tab === 'trains') {
    title = 'Pociągi w pobliżu';
    subtitle =
      stations.length === 1
        ? ['Najbliższy dworzec PKP', formatDistance(stations[0].distance)]
            .filter(Boolean)
            .join(' · ')
        : `${stations.length} ${plural(stations.length, 'dworzec', 'dworce', 'dworców')} PKP w pobliżu`;
  } else if (nearby.mode === 'empty') {
    title = 'Brak przystanków MPK';
    subtitle = 'W promieniu 3 km';
  } else if (nearby.mode === 'city') {
    title = 'Wrocław';
    subtitle = `Centrum · ${nearby.stops.length} najbliższych`;
  } else {
    title = 'W pobliżu';
    subtitle =
      `${nearby.stops.length} najbliższych` +
      (Number.isFinite(farthest) ? ` · do ${formatDistance(farthest)}` : '');
  }

  return (
    <View>
      <View style={styles.header}>
        <Text style={[styles.title, { color: theme.text }]}>{title}</Text>
        <Text style={[styles.subtitle, { color: theme.text2 }]}>{subtitle}</Text>
      </View>

      {hasTrains ? (
        <View style={styles.tabs}>
          <SegmentedPicker
            value={tab}
            onChange={(next) => onTabChange(next as SheetTab)}
            options={[
              { label: 'Przystanki', value: 'stops' },
              { label: 'Pociągi', value: 'trains' },
            ]}
          />
        </View>
      ) : null}

      {tab === 'trains' ? (
        <TrainsPanel stations={stations} loading={loadingTrains} />
      ) : nearby.mode === 'empty' ? (
        <EmptyStops hasTrains={hasTrains} onSearch={onSearch} onPlan={onPlan} />
      ) : (
        <View style={[styles.card, { backgroundColor: theme.card }]}>
          {nearby.stops.map((stop, index) => (
            <StopRow
              key={stop.id}
              stop={stop}
              onPress={() => onOpenStop(stop)}
              isLast={index === nearby.stops.length - 1}
            />
          ))}
        </View>
      )}
    </View>
  );
}

function EmptyStops({
  hasTrains,
  onSearch,
  onPlan,
}: {
  hasTrains: boolean;
  onSearch: () => void;
  onPlan: () => void;
}) {
  const theme = useTheme();
  return (
    <View style={[styles.empty, { backgroundColor: theme.card }]}>
      <View style={[styles.emptyIcon, { backgroundColor: theme.cardMuted }]}>
        <Icon name={hasTrains ? 'tram.fill' : 'magnifyingglass'} size={24} color={theme.text} />
      </View>
      <Text style={[styles.emptyTitle, { color: theme.text }]}>Brak przystanków MPK w pobliżu</Text>
      <Text style={[styles.emptyText, { color: theme.text2 }]}>
        {hasTrains
          ? 'Najbliższe dworce PKP znajdziesz w zakładce Pociągi.'
          : 'Poszukaj przystanku w innym miejscu albo zaplanuj dojazd.'}
      </Text>
      <NativeActionButtons
        primaryLabel="Zaplanuj dojazd"
        secondaryLabel="Szukaj przystanku"
        onPrimary={onPlan}
        onSecondary={onSearch}
      />
    </View>
  );
}

function TrainsPanel({
  stations,
  loading,
}: {
  stations: RailStationBoard[];
  loading?: boolean;
}) {
  const theme = useTheme();
  if (!stations.length) {
    return (
      <View style={[styles.empty, { backgroundColor: theme.card }]}>
        {loading ? (
          <ActivityIndicator color={theme.text2} />
        ) : (
          <>
            <View style={[styles.emptyIcon, { backgroundColor: theme.cardMuted }]}>
              <Icon name="tram.fill" size={24} color={theme.text} />
            </View>
            <Text style={[styles.emptyTitle, { color: theme.text }]}>Brak pociągów w pobliżu</Text>
            <Text style={[styles.emptyText, { color: theme.text2 }]}>
              Najbliższy dworzec PKP jest poza zasięgiem.
            </Text>
          </>
        )}
      </View>
    );
  }
  return (
    <View style={styles.stationList}>
      {stations.map((station) => (
        <View key={String(station.id)} style={styles.stationBlock}>
          <View style={styles.stationHead}>
            <View style={[styles.stationIcon, { backgroundColor: theme.accent }]}>
              <Icon name="tram.fill" size={16} color={theme.accentInk} weight="semibold" />
            </View>
            <View style={styles.stationCopy}>
              <Text style={[styles.stationName, { color: theme.text }]} numberOfLines={1}>
                {station.name}
              </Text>
              <Text style={[styles.stationMeta, { color: theme.text2 }]}>
                {['Dworzec PKP', formatDistance(station.distance)].filter(Boolean).join(' · ')}
              </Text>
            </View>
          </View>
          <View style={[styles.card, { backgroundColor: theme.card }]}>
            {station.departures.length ? (
              station.departures.map((departure, index) => (
                <TrainRow
                  key={`${departure.time}-${departure.train}-${index}`}
                  departure={departure}
                  isLast={index === station.departures.length - 1}
                />
              ))
            ) : (
              <Text style={[styles.noTrains, { color: theme.text2 }]}>Brak najbliższych odjazdów</Text>
            )}
          </View>
        </View>
      ))}
      <Text style={[styles.footnote, { color: theme.text3 }]}>Dane: Koleo / PKP · odświeżane automatycznie</Text>
    </View>
  );
}

function TrainRow({ departure, isLast }: { departure: TrainDeparture; isLast: boolean }) {
  const theme = useTheme();
  const meta = [departure.train, departure.name].filter(Boolean).join(' · ');
  const platform = String(departure.platform ?? '').trim();
  const isBus = platform.toUpperCase() === 'BUS';
  return (
    <View
      style={[
        styles.trainRow,
        !isLast && {
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: theme.separator,
        },
      ]}>
      <View style={styles.trainWhen}>
        <Text style={[styles.trainTime, { color: theme.text }]}>{formatTime(departure.time)}</Text>
        <Text style={[styles.trainCount, { color: theme.text2 }]}>{countdown(departure.time)}</Text>
      </View>
      <View
        style={[
          styles.brand,
          { backgroundColor: departure.brandColor || theme.text },
        ]}>
        <Text
          style={[
            styles.brandText,
            { color: departure.brandTextColor || '#FFFFFF' },
          ]}>
          {departure.brand || 'PKP'}
        </Text>
      </View>
      <View style={styles.trainInfo}>
        <Text style={[styles.trainDest, { color: theme.text }]} numberOfLines={1}>
          {departure.destination || 'Kierunek'}
        </Text>
        {meta ? (
          <Text style={[styles.trainMeta, { color: theme.text2 }]} numberOfLines={1}>
            {meta}
          </Text>
        ) : null}
      </View>
      {platform ? (
        <View style={styles.platform}>
          <Text style={[styles.platformMain, { color: theme.text }]}>{platform}</Text>
          <Text style={[styles.platformSub, { color: theme.text2 }]}>
            {departure.track
              ? `tor ${departure.track}`
              : isBus
                ? 'bus'
                : 'peron'}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    paddingTop: 2,
    paddingBottom: 12,
  },
  title: {
    fontSize: 27,
    fontWeight: '700',
    letterSpacing: -0.045,
    lineHeight: 31,
  },
  subtitle: {
    marginTop: 3,
    fontSize: 13,
    fontWeight: '400',
  },
  tabs: {
    marginBottom: 14,
  },
  card: {
    borderRadius: Radius.card,
    overflow: 'hidden',
  },
  empty: {
    borderRadius: Radius.card,
    paddingHorizontal: Spacing[5],
    paddingVertical: Spacing[8],
    alignItems: 'center',
  },
  emptyIcon: {
    width: 54,
    height: 54,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  emptyTitle: {
    fontSize: 17,
    fontWeight: '600',
    letterSpacing: -0.025,
    textAlign: 'center',
  },
  emptyText: {
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
    marginTop: 5,
    marginBottom: 16,
    maxWidth: 270,
  },
  stationList: {
    gap: 18,
  },
  stationBlock: {
    gap: 8,
  },
  stationHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 2,
  },
  stationIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stationCopy: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  stationName: {
    fontSize: 17,
    fontWeight: '600',
    letterSpacing: -0.025,
  },
  stationMeta: {
    fontSize: 12,
  },
  trainRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  trainWhen: {
    width: 46,
    gap: 1,
  },
  trainTime: {
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: -0.02,
    fontVariant: ['tabular-nums'],
  },
  trainCount: {
    fontSize: 10.5,
    fontVariant: ['tabular-nums'],
  },
  brand: {
    minWidth: 34,
    height: 24,
    paddingHorizontal: 6,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandText: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  trainInfo: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  trainDest: {
    fontSize: 14.5,
    fontWeight: '600',
    letterSpacing: -0.018,
  },
  trainMeta: {
    fontSize: 11,
  },
  platform: {
    minWidth: 34,
    alignItems: 'flex-end',
    gap: 1,
  },
  platformMain: {
    fontSize: 12.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  platformSub: {
    fontSize: 9.5,
    fontWeight: '500',
  },
  noTrains: {
    fontSize: 13,
    textAlign: 'center',
    paddingVertical: 18,
  },
  footnote: {
    fontSize: 10.5,
    paddingHorizontal: 4,
    marginTop: -6,
  },
});
