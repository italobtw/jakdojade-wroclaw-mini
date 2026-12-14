import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import {
  ActivityIndicator,
  AppState,
  FlatList,
  Keyboard,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import BottomSheet, { BottomSheetScrollView } from '@gorhom/bottom-sheet';
import * as Location from 'expo-location';
import * as Haptics from 'expo-haptics';
import MapView, { Marker, type Region } from 'react-native-maps';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';

import { GlassSurface } from './Glass';
import { Icon } from './Icon';
import { MapSheet, type NearbyState, type SheetTab } from './MapSheet';
import { StopDetail } from './StopDetail';
import { StopRow } from './Transit';
import { api } from '@/lib/api';
import { haversineMeters, NEARBY_MAX_METERS, WARSAW_CENTER } from '@/lib/format';
import { Radius, TAB_BAR_SPACE, useTheme } from '@/lib/theme';
import { useFavorites } from '@/lib/storage';
import type { Stop, TrainsResponse } from '@/lib/types';

const SNAP_POINTS = ['18%', '49%', '88%'];
const SNAP_RATIOS = [0.18, 0.49, 0.88];

type UserPoint = { lat: number; lon: number; accuracy?: number | null };

type MapScreenProps = {
  initialStopId?: string;
};

export function MapScreen({ initialStopId }: MapScreenProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const router = useRouter();
  const favorites = useFavorites();

  const mapRef = useRef<MapView>(null);
  const sheetRef = useRef<BottomSheet>(null);
  const searchRef = useRef<ComponentRef<typeof TextInput>>(null);
  const locationSub = useRef<Location.LocationSubscription | null>(null);
  const loadSeq = useRef(0);
  const modeRef = useRef<NearbyState['mode']>('city');
  const userRef = useRef<UserPoint | null>(null);
  const handledStopParam = useRef<string | null>(null);

  const [mapReady, setMapReady] = useState(false);
  const [sheetIndex, setSheetIndex] = useState(1);
  const [user, setUser] = useState<UserPoint | null>(null);
  const [locating, setLocating] = useState(false);
  const [nearby, setNearby] = useState<NearbyState>({ mode: 'city', stops: [] });
  const [loadingNearby, setLoadingNearby] = useState(true);
  const [trains, setTrains] = useState<TrainsResponse | null>(null);
  const [loadingTrains, setLoadingTrains] = useState(true);
  const [sheetTab, setSheetTab] = useState<SheetTab>('stops');
  const [tabTouched, setTabTouched] = useState(false);
  const [selectedStop, setSelectedStop] = useState<Stop | null>(null);

  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Stop[]>([]);
  const [searching, setSearching] = useState(false);

  const topBarTop = insets.top + 8;
  const topBarHeight = 48;
  const visibleTop = topBarTop + topBarHeight + 12;
  const sheetTop = height * (1 - SNAP_RATIOS[Math.min(2, Math.max(0, sheetIndex))]);

  const stations = useMemo(() => {
    if (!trains?.ok) return [];
    if (Array.isArray(trains.stations) && trains.stations.length) return trains.stations;
    if (trains.station) {
      return [{ ...trains.station, departures: trains.departures ?? [] }];
    }
    return [];
  }, [trains]);
  const hasTrains = stations.length > 0;
  const activeTab: SheetTab = sheetTab === 'trains' && hasTrains ? 'trains' : 'stops';

  const centerMapOn = useCallback(
    (
      lat: number,
      lon: number,
      opts: { delta?: number; animated?: boolean; sheetIndexOverride?: number } = {}
    ) => {
      const map = mapRef.current;
      if (!map) return;
      const index = opts.sheetIndexOverride ?? sheetIndex;
      const ratio = SNAP_RATIOS[Math.min(2, Math.max(0, index))];
      const currentSheetTop = height * (1 - ratio);
      const centerY = (visibleTop + currentSheetTop) / 2;
      const latitudeDelta = opts.delta ?? 0.03;
      const longitudeDelta = latitudeDelta * (width / Math.max(1, height));
      const offsetLat = ((centerY - height / 2) / height) * latitudeDelta;
      const region: Region = {
        latitude: lat + offsetLat,
        longitude: lon,
        latitudeDelta,
        longitudeDelta,
      };
      try {
        map.animateToRegion(region, opts.animated === false ? 0 : 650);
      } catch {}
    },
    [height, width, sheetIndex, visibleTop]
  );

  const fitNearby = useCallback(
    (stops: Stop[], point: UserPoint | null, index = sheetIndex) => {
      const map = mapRef.current;
      if (!map || !stops.length) return;
      const points = stops.map((stop) => ({ latitude: stop.y, longitude: stop.x }));
      if (point) points.push({ latitude: point.lat, longitude: point.lon });
      if (points.length < 2) {
        if (points.length === 1) {
          centerMapOn(points[0].latitude, points[0].longitude, {
            delta: 0.035,
            sheetIndexOverride: index,
          });
        }
        return;
      }
      const ratio = SNAP_RATIOS[Math.min(2, Math.max(0, index))];
      const currentSheetTop = height * (1 - ratio);
      try {
        map.fitToCoordinates(points, {
          edgePadding: {
            top: visibleTop + 8,
            left: 30,
            right: 30,
            bottom: Math.max(130, height - currentSheetTop + 20),
          },
          animated: true,
        });
      } catch {}
    },
    [centerMapOn, height, sheetIndex, visibleTop]
  );

  const loadData = useCallback(async (center: { lat: number; lon: number }, hasUser: boolean) => {
    const seq = ++loadSeq.current;
    setLoadingNearby(true);
    setLoadingTrains(true);
    try {
      const response = await api.nearby(center.lat, center.lon, 10);
      if (seq !== loadSeq.current) return;
      const all = response.stops ?? [];
      let mode: NearbyState['mode'] = 'city';
      let stops = all.slice(0, 5);
      if (hasUser) {
        const nearest = all[0]?.distance;
        if (Number.isFinite(nearest) && (nearest as number) <= NEARBY_MAX_METERS) {
          mode = 'nearby';
        } else {
          mode = 'empty';
          stops = [];
        }
      }
      if (modeRef.current !== mode) {
        modeRef.current = mode;
        setTabTouched(false);
      }
      setNearby({ mode, stops });
    } catch {
      if (seq === loadSeq.current) {
        setNearby((prev) => ({ ...prev, stops: [] }));
      }
    } finally {
      if (seq === loadSeq.current) setLoadingNearby(false);
    }

    api
      .trains(center.lat, center.lon, 6)
      .then((data) => {
        if (seq !== loadSeq.current) return;
        setTrains(data);
      })
      .catch(() => {
        if (seq === loadSeq.current) setTrains(null);
      })
      .finally(() => {
        if (seq === loadSeq.current) setLoadingTrains(false);
      });
  }, []);

  const applyPosition = useCallback((position: Location.LocationObject, force = false) => {
    const next: UserPoint = {
      lat: position.coords.latitude,
      lon: position.coords.longitude,
      accuracy: position.coords.accuracy,
    };
    const prev = userRef.current;
    if (!force && prev) {
      const moved = haversineMeters(prev.lat, prev.lon, next.lat, next.lon);
      if (moved < 35) return;
    }
    userRef.current = next;
    setUser(next);
  }, []);

  const requestLocation = useCallback(async () => {
    try {
      let permission = await Location.getForegroundPermissionsAsync();
      if (permission.status !== 'granted') {
        permission = await Location.requestForegroundPermissionsAsync();
      }
      if (permission.status !== 'granted') return null;
      setLocating(true);
      const position = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      applyPosition(position, true);
      if (!locationSub.current) {
        locationSub.current = await Location.watchPositionAsync(
          {
            accuracy: Location.Accuracy.Balanced,
            timeInterval: 15000,
            distanceInterval: 35,
          },
          (next) => applyPosition(next)
        );
      }
      return userRef.current;
    } catch {
      return null;
    } finally {
      setLocating(false);
    }
  }, [applyPosition]);

  useEffect(() => {
    requestLocation();
    return () => {
      locationSub.current?.remove();
      locationSub.current = null;
    };
  }, [requestLocation]);

  const center = user ? { lat: user.lat, lon: user.lon } : WARSAW_CENTER;
  useEffect(() => {
    loadData(center, Boolean(user));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.lat, user?.lon, loadData]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      const current = userRef.current;
      const point = current ? { lat: current.lat, lon: current.lon } : WARSAW_CENTER;
      api
        .trains(point.lat, point.lon, 6)
        .then((data) => setTrains(data))
        .catch(() => {});
      if (current) setUser({ ...current });
    });
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    const timer = setInterval(() => {
      const current = userRef.current;
      const point = current ? { lat: current.lat, lon: current.lon } : WARSAW_CENTER;
      api
        .trains(point.lat, point.lon, 6)
        .then((data) => setTrains(data))
        .catch(() => {});
    }, 45000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!hasTrains) {
      if (sheetTab === 'trains') setSheetTab('stops');
      return;
    }
    if (!tabTouched) {
      setSheetTab(nearby.mode === 'empty' ? 'trains' : 'stops');
    }
  }, [hasTrains, nearby.mode, sheetTab, tabTouched]);

  useEffect(() => {
    if (!mapReady) return;
    if (nearby.mode === 'empty' && user) {
      centerMapOn(user.lat, user.lon, { delta: 0.026, animated: true });
    } else if (nearby.stops.length) {
      fitNearby(nearby.stops, user, sheetIndex);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapReady, nearby.mode, nearby.stops, user?.lat, user?.lon, sheetIndex]);

  useEffect(() => {
    if (!initialStopId) {
      handledStopParam.current = null;
      return;
    }
    if (handledStopParam.current === initialStopId) return;
    handledStopParam.current = initialStopId;
    const known = favorites.find((stop) => stop.id === initialStopId);
    openStop(known ?? { id: initialStopId, name: 'Przystanek', x: 0, y: 0 });
    router.setParams({ stopId: '' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialStopId, favorites]);

  useEffect(() => {
    if (!searchOpen) return;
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
        const response = await api.search(
          trimmed,
          user?.lat ?? null,
          user?.lon ?? null,
          { signal: controller.signal }
        );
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
  }, [query, searchOpen, user?.lat, user?.lon]);

  const openStop = useCallback(
    (stop: Stop) => {
      Haptics.selectionAsync().catch(() => {});
      Keyboard.dismiss();
      searchRef.current?.blur();
      setSearchOpen(false);
      setQuery('');
      setResults([]);
      setSelectedStop(stop);
      sheetRef.current?.snapToIndex(2);
      setSheetIndex(2);
      if (Number.isFinite(stop.y) && Number.isFinite(stop.x) && stop.y !== 0) {
        centerMapOn(stop.y, stop.x, { delta: 0.012, sheetIndexOverride: 2 });
      }
    },
    [centerMapOn]
  );

  const closeStop = useCallback(() => {
    setSelectedStop(null);
    sheetRef.current?.snapToIndex(1);
    setSheetIndex(1);
  }, []);

  const handleLocate = useCallback(async () => {
    Haptics.selectionAsync().catch(() => {});
    const point = await requestLocation();
    if (!point) return;
    if (nearby.mode === 'empty') {
      centerMapOn(point.lat, point.lon, { delta: 0.026 });
    } else if (nearby.stops.length) {
      fitNearby(nearby.stops, point, sheetIndex);
    } else {
      centerMapOn(point.lat, point.lon, { delta: 0.035 });
    }
  }, [centerMapOn, fitNearby, nearby.mode, nearby.stops, requestLocation, sheetIndex]);

  const openSearch = useCallback(() => {
    setSearchOpen(true);
    setSelectedStop(null);
    setTimeout(() => searchRef.current?.focus(), 60);
  }, []);

  const closeSearch = useCallback(() => {
    Keyboard.dismiss();
    searchRef.current?.blur();
    setSearchOpen(false);
    setQuery('');
    setResults([]);
  }, []);

  const handleQuery = useCallback((text: string) => {
    setQuery(text);
    if (!searchOpen) setSearchOpen(true);
  }, [searchOpen]);

  const sheetContent = selectedStop ? (
    <StopDetail stop={selectedStop} user={user} onBack={closeStop} />
  ) : (
    <MapSheet
      nearby={nearby}
      trains={trains}
      activeTab={activeTab}
      onTabChange={(next) => {
        setTabTouched(true);
        setSheetTab(next);
        Haptics.selectionAsync().catch(() => {});
      }}
      onOpenStop={openStop}
      onSearch={openSearch}
      onPlan={() => router.navigate('/trip')}
      loadingTrains={loadingTrains}
    />
  );

  const overlayStops: Stop[] = query.trim().length >= 2 ? results : favorites;
  const overlayTitle =
    query.trim().length >= 2
      ? searching && !results.length
        ? 'Szukam…'
        : `${results.length} ${results.length === 1 ? 'wynik' : 'wyników'}`
      : overlayStops.length
        ? 'Ulubione'
        : null;

  return (
    <View style={[styles.root, { backgroundColor: theme.bg }]}>
      <MapView
        ref={mapRef}
        style={StyleSheet.absoluteFill}
        mapType="mutedStandard"
        userInterfaceStyle={theme.scheme}
        initialRegion={{
          latitude: WARSAW_CENTER.lat,
          longitude: WARSAW_CENTER.lon,
          latitudeDelta: 0.06,
          longitudeDelta: 0.06 * (width / Math.max(1, height)),
        }}
        showsCompass={false}
        showsScale={false}
        showsUserLocation={false}
        showsPointsOfInterests={false}
        showsBuildings
        showsTraffic={false}
        toolbarEnabled={false}
        onMapReady={() => setMapReady(true)}>
        {user ? (
          <Marker
            coordinate={{ latitude: user.lat, longitude: user.lon }}
            anchor={{ x: 0.5, y: 0.5 }}
            tracksViewChanges={false}
            zIndex={10}>
            <View style={styles.userDot}>
              <View style={[styles.userDotOuter, { backgroundColor: theme.mapPin }]} />
              <View style={styles.userDotInner} />
            </View>
          </Marker>
        ) : null}

        {activeTab === 'stops' && nearby.mode === 'nearby' && !selectedStop
          ? nearby.stops.map((stop) => {
              const type = stop.types?.includes('tram') ? 'tram.fill' : 'bus.fill';
              return (
                <Marker
                  key={stop.id}
                  coordinate={{ latitude: stop.y, longitude: stop.x }}
                  anchor={{ x: 0.5, y: 0.5 }}
                  onPress={() => openStop(stop)}>
                  <View
                    style={[
                      styles.stopPin,
                      { backgroundColor: theme.mapPin },
                    ]}>
                    <Icon name={type} size={16} color={theme.mapPinInk} weight="semibold" />
                  </View>
                </Marker>
              );
            })
          : null}

        {activeTab === 'trains' && hasTrains
          ? stations.map((station) => (
              <Marker
                key={String(station.id)}
                coordinate={{ latitude: station.lat, longitude: station.lon }}
                anchor={{ x: 0.5, y: 0.5 }}
                onPress={() => {
                  if (sheetIndex === 0) {
                    sheetRef.current?.snapToIndex(1);
                    setSheetIndex(1);
                  }
                  centerMapOn(station.lat, station.lon, {
                    delta: 0.018,
                    sheetIndexOverride: Math.max(1, sheetIndex),
                  });
                }}>
                <View style={[styles.trainPin, { backgroundColor: theme.accent }]}>
                  <Icon name="tram.fill" size={17} color={theme.accentInk} weight="semibold" />
                </View>
              </Marker>
            ))
          : null}
      </MapView>

      <View style={[styles.topBar, { top: topBarTop }]} pointerEvents="box-none">
        <GlassSurface style={styles.searchPill} radius={24}>
          <Icon name="magnifyingglass" size={18} color={theme.text2} />
          <TextInput
            ref={searchRef}
            value={query}
            onChangeText={handleQuery}
            onFocus={() => setSearchOpen(true)}
            placeholder="Szukaj przystanku"
            placeholderTextColor={theme.text2}
            style={[styles.searchInput, { color: theme.text }]}
            autoCorrect={false}
            autoCapitalize="none"
            clearButtonMode="never"
            returnKeyType="search"
          />
          {query ? (
            <Pressable onPress={() => setQuery('')} hitSlop={8}>
              <Icon name="xmark.circle.fill" size={18} color={theme.text3} />
            </Pressable>
          ) : null}
          {searchOpen ? (
            <Pressable onPress={closeSearch} hitSlop={8}>
              <Text style={[styles.cancelText, { color: theme.text }]}>Anuluj</Text>
            </Pressable>
          ) : null}
        </GlassSurface>
        {!searchOpen ? (
          <GlassSurface style={styles.locateButton} radius={24} interactive>
            <Pressable onPress={handleLocate} style={styles.locatePress}>
              {locating ? (
                <ActivityIndicator size="small" color={theme.text} />
              ) : (
                <Icon name="location.fill" size={19} color={theme.text} />
              )}
            </Pressable>
          </GlassSurface>
        ) : null}
      </View>

      {searchOpen ? (
        <View
          style={[
            styles.searchPanel,
            {
              top: topBarTop + topBarHeight + 8,
              bottom: insets.bottom + 10,
              backgroundColor: theme.sheet,
            },
          ]}>
          {overlayTitle ? (
            <Text style={[styles.searchLabel, { color: theme.text2 }]}>{overlayTitle}</Text>
          ) : null}
          {overlayStops.length ? (
            <FlatList
              data={overlayStops}
              keyExtractor={(item) => item.id}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.searchList}
              renderItem={({ item, index }) => (
                <StopRow
                  stop={item}
                  onPress={() => openStop(item)}
                  isLast={index === overlayStops.length - 1}
                />
              )}
            />
          ) : (
            <View style={styles.searchEmpty}>
              {searching ? (
                <ActivityIndicator color={theme.text2} />
              ) : (
                <Text style={[styles.searchEmptyText, { color: theme.text2 }]}>
                  {query.trim().length >= 2
                    ? 'Nie znaleziono przystanku'
                    : 'Wpisz nazwę przystanku, żeby wyszukać'}
                </Text>
              )}
            </View>
          )}
        </View>
      ) : null}

      <BottomSheet
        ref={sheetRef}
        index={1}
        snapPoints={SNAP_POINTS}
        enableDynamicSizing={false}
        enablePanDownToClose={false}
        backgroundStyle={{ backgroundColor: theme.sheet }}
        handleIndicatorStyle={{ backgroundColor: theme.text3, width: 38 }}
        onChange={(index) => {
          if (index >= 0) setSheetIndex(Math.min(2, index));
        }}
        style={styles.sheet}>
        <BottomSheetScrollView
          contentContainerStyle={[
            styles.sheetContent,
            { paddingBottom: insets.bottom + TAB_BAR_SPACE + 24 },
          ]}
          showsVerticalScrollIndicator={false}>
          {sheetContent}
          {loadingNearby && !nearby.stops.length && !stations.length ? (
            <View style={styles.loadingRow}>
              <ActivityIndicator color={theme.text2} />
            </View>
          ) : null}
        </BottomSheetScrollView>
      </BottomSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  topBar: {
    position: 'absolute',
    left: 14,
    right: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    zIndex: 20,
  },
  searchPill: {
    flex: 1,
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    fontSize: 15,
    fontWeight: '500',
    letterSpacing: -0.015,
    paddingVertical: 0,
  },
  cancelText: {
    fontSize: 13,
    fontWeight: '600',
  },
  locateButton: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  locatePress: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  userDot: {
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  userDotOuter: {
    position: 'absolute',
    width: 22,
    height: 22,
    borderRadius: 11,
    shadowColor: '#000',
    shadowOpacity: 0.22,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
  },
  userDotInner: {
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: '#0A7CFF',
  },
  stopPin: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.22,
    shadowRadius: 7,
    shadowOffset: { width: 0, height: 3 },
  },
  trainPin: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.22,
    shadowRadius: 7,
    shadowOffset: { width: 0, height: 3 },
  },
  searchPanel: {
    position: 'absolute',
    left: 12,
    right: 12,
    borderRadius: Radius.sheet,
    paddingTop: 12,
    paddingHorizontal: 6,
    zIndex: 19,
    shadowColor: '#000',
    shadowOpacity: 0.16,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 10 },
  },
  searchLabel: {
    fontSize: 10.5,
    fontWeight: '600',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    paddingHorizontal: 12,
    paddingBottom: 6,
  },
  searchList: {
    paddingBottom: 12,
  },
  searchEmpty: {
    paddingVertical: 36,
    alignItems: 'center',
  },
  searchEmptyText: {
    fontSize: 13,
    textAlign: 'center',
    paddingHorizontal: 24,
  },
  sheet: {
    zIndex: 10,
  },
  sheetContent: {
    paddingHorizontal: 18,
    paddingTop: 2,
  },
  loadingRow: {
    paddingVertical: 18,
    alignItems: 'center',
  },
});
