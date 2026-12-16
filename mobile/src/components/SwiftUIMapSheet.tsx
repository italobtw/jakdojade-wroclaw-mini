import type { ReactElement } from 'react';
import { StyleSheet } from 'react-native';
import {
  BottomSheet,
  Button,
  Divider,
  Group,
  Host,
  HStack,
  Image,
  Picker,
  ProgressView,
  RNHostView,
  ScrollView,
  Spacer,
  Text,
  VStack,
} from '@expo/ui/swift-ui';
import {
  background,
  buttonStyle,
  controlSize,
  cornerRadius,
  font,
  foregroundStyle,
  frame,
  glassEffect,
  labelsHidden,
  onTapGesture,
  opacity,
  padding,
  pickerStyle,
  presentationBackgroundInteraction,
  presentationDetents,
  presentationDragIndicator,
  tag,
  tint,
  type PresentationDetent,
} from '@expo/ui/swift-ui/modifiers';
import { isLiquidGlassAvailable } from 'expo-glass-effect';
import type { AppColors } from '@/lib/theme';
import { formatDistance, formatTime, countdown, plural } from '@/lib/format';
import type { NearbyState, RailStationBoard, SheetTab, Stop, TrainDeparture, TrainsResponse } from '@/lib/types';

export type SheetDetent = 'small' | 'medium' | 'large';

const SMALL_DETENT: PresentationDetent = { height: 132 };
const MEDIUM_DETENT: PresentationDetent = { fraction: 0.48 };
const LARGE_DETENT: PresentationDetent = 'large';
const SHEET_DETENTS: PresentationDetent[] = [SMALL_DETENT, MEDIUM_DETENT, LARGE_DETENT];

type NativeMapSheetProps = {
  theme: AppColors;
  visible: boolean;
  detent: SheetDetent;
  onVisibleChange: (visible: boolean) => void;
  onDismiss: () => void;
  onDetentChange: (detent: SheetDetent) => void;
  nearby: NearbyState;
  trains: TrainsResponse | null;
  activeTab: SheetTab;
  onTabChange: (tab: SheetTab) => void;
  onOpenStop: (stop: Stop) => void;
  onSearch: () => void;
  onPlan: () => void;
  loadingTrains: boolean;
  loadingNearby?: boolean;
  detail?: ReactElement | null;
};

function detentToValue(detent: SheetDetent): PresentationDetent {
  if (detent === 'small') return SMALL_DETENT;
  if (detent === 'large') return LARGE_DETENT;
  return MEDIUM_DETENT;
}

function valueToDetent(value: PresentationDetent): SheetDetent {
  if (value === 'large') return 'large';
  if (typeof value === 'object' && 'height' in value) return 'small';
  return 'medium';
}

function stationsFrom(trains: TrainsResponse | null): RailStationBoard[] {
  if (!trains?.ok) return [];
  if (Array.isArray(trains.stations) && trains.stations.length) return trains.stations;
  if (trains.station) {
    return [{ ...trains.station, departures: trains.departures ?? [] }];
  }
  return [];
}

export function NativeMapSheet(props: NativeMapSheetProps) {
  const { theme, visible, detent, onVisibleChange, onDismiss, onDetentChange } = props;
  return (
    <Host
      style={styles.host}
      pointerEvents="box-none"
      colorScheme={theme.scheme}>
      <BottomSheet
        isPresented={visible}
        onIsPresentedChange={onVisibleChange}
        onDismiss={onDismiss}>
        <Group
          modifiers={[
            presentationDetents(SHEET_DETENTS, {
              selection: detentToValue(detent),
              onSelectionChange: (value) => onDetentChange(valueToDetent(value)),
            }),
            presentationDragIndicator('visible'),
            presentationBackgroundInteraction({
              type: 'enabledUpThrough',
              detent: MEDIUM_DETENT,
            }),
          ]}>
          <MapPanelContent {...props} />
        </Group>
      </BottomSheet>
    </Host>
  );
}

function MapPanelContent({
  theme,
  nearby,
  trains,
  activeTab,
  onTabChange,
  onOpenStop,
  onSearch,
  onPlan,
  loadingTrains,
  loadingNearby,
  detail,
}: NativeMapSheetProps) {
  if (detail) {
    return (
      <ScrollView showsIndicators={false}>
        <VStack
          spacing={0}
          alignment="leading"
          modifiers={[
            padding({ horizontal: 18, top: 6, bottom: 30 }),
            frame({ maxWidth: 1000, alignment: 'leading' }),
          ]}>
          <RNHostView matchContents={{ vertical: true }}>{detail}</RNHostView>
        </VStack>
      </ScrollView>
    );
  }
  const stations = stationsFrom(trains);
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
    <ScrollView showsIndicators={false}>
      <VStack
        spacing={0}
        alignment="leading"
        modifiers={[
          padding({ horizontal: 18, top: 4, bottom: 30 }),
          frame({ maxWidth: 1000, alignment: 'leading' }),
        ]}>
        <Text
          modifiers={[
            font({ size: 26, weight: 'bold' }),
            foregroundStyle(theme.text),
          ]}>
          {title}
        </Text>
        <Text
          modifiers={[
            font({ size: 13, weight: 'regular' }),
            foregroundStyle(theme.text2),
            padding({ top: 3, bottom: hasTrains ? 12 : 10 }),
          ]}>
          {subtitle}
        </Text>

        {hasTrains ? (
          <Picker
            label=""
            selection={tab}
            onSelectionChange={(next) => onTabChange(next as SheetTab)}
            modifiers={[pickerStyle('segmented'), labelsHidden(), padding({ bottom: 14 })]}>
            <Text modifiers={[tag('stops')]}>Przystanki</Text>
            <Text modifiers={[tag('trains')]}>Pociągi</Text>
          </Picker>
        ) : null}

        {tab === 'trains' ? (
          <SwiftTrains stations={stations} theme={theme} loading={loadingTrains} />
        ) : nearby.mode === 'empty' ? (
          <SwiftEmpty theme={theme} hasTrains={hasTrains} onSearch={onSearch} onPlan={onPlan} />
        ) : loadingNearby && !nearby.stops.length ? (
          <SwiftLoading theme={theme} label="Szukam przystanków…" />
        ) : (
          <SwiftStopList stops={nearby.stops} theme={theme} onOpenStop={onOpenStop} />
        )}
      </VStack>
    </ScrollView>
  );
}

export function SwiftStopList({
  stops,
  theme,
  onOpenStop,
}: {
  stops: Stop[];
  theme: AppColors;
  onOpenStop: (stop: Stop) => void;
}) {
  return (
    <VStack spacing={0} alignment="leading">
      {stops.map((stop, index) => {
        const lines = (stop.lines ?? []).slice(0, 5);
        const extra = (stop.lines?.length ?? 0) - lines.length;
        const hasBorder = index < stops.length - 1;
        return (
          <VStack key={stop.id} spacing={0} alignment="leading">
            <HStack
              spacing={10}
              modifiers={[
                padding({ vertical: 12 }),
                frame({ maxWidth: 1000, alignment: 'leading' }),
                onTapGesture(() => onOpenStop(stop)),
              ]}>
              <VStack spacing={5} alignment="leading">
                <Text
                  modifiers={[
                    font({ size: 16, weight: 'semibold' }),
                    foregroundStyle(theme.text),
                  ]}>
                  {stop.name}
                </Text>
                {lines.length ? (
                  <HStack spacing={4}>
                    {lines.map((line) => (
                      <Text
                        key={line.id}
                        modifiers={[
                          font({ size: 11.5, weight: 'bold' }),
                          foregroundStyle(line.type === 'tram' ? theme.tramFg : '#241B08'),
                          padding({ horizontal: 6, vertical: 2 }),
                          background(line.type === 'tram' ? theme.tramBg : theme.bus),
                          cornerRadius(6),
                        ]}>
                        {line.name}
                      </Text>
                    ))}
                    {extra > 0 ? (
                      <Text
                        modifiers={[
                          font({ size: 11, weight: 'semibold' }),
                          foregroundStyle(theme.text2),
                          padding({ horizontal: 3 }),
                        ]}>
                        +{extra}
                      </Text>
                    ) : null}
                  </HStack>
                ) : null}
              </VStack>
              <Spacer />
              <Text
                modifiers={[
                  font({ size: 12.5, weight: 'medium' }),
                  foregroundStyle(theme.text2),
                ]}>
                {formatDistance(stop.distance)}
              </Text>
              <Image systemName="chevron.right" size={12} color={theme.text3} />
            </HStack>
            {hasBorder ? (
              <Divider modifiers={[opacity(0.5)]} />
            ) : null}
          </VStack>
        );
      })}
    </VStack>
  );
}

function SwiftLoading({ theme, label }: { theme: AppColors; label: string }) {
  return (
    <VStack
      spacing={10}
      alignment="center"
      modifiers={[frame({ maxWidth: 1000, alignment: 'center' }), padding({ vertical: 28 })]}>
      <ProgressView />
      <Text modifiers={[font({ size: 13 }), foregroundStyle(theme.text2)]}>{label}</Text>
    </VStack>
  );
}

function SwiftTrains({
  stations,
  theme,
  loading,
}: {
  stations: RailStationBoard[];
  theme: AppColors;
  loading?: boolean;
}) {
  if (!stations.length) {
    return loading ? (
      <SwiftLoading theme={theme} label="Szukam pociągów…" />
    ) : (
      <SwiftEmpty theme={theme} hasTrains={false} onSearch={() => {}} onPlan={() => {}} />
    );
  }
  return (
    <VStack spacing={20} alignment="leading">
      {stations.map((station) => (
        <VStack key={String(station.id)} spacing={10} alignment="leading">
          <HStack spacing={10}>
            <Image systemName="tram.fill" size={16} color={theme.accentInk} />
            <VStack spacing={1} alignment="leading">
              <Text
                modifiers={[
                  font({ size: 17, weight: 'semibold' }),
                  foregroundStyle(theme.text),
                ]}>
                {station.name}
              </Text>
              <Text modifiers={[font({ size: 12 }), foregroundStyle(theme.text2)]}>
                {['Dworzec PKP', formatDistance(station.distance)].filter(Boolean).join(' · ')}
              </Text>
            </VStack>
          </HStack>
          <VStack spacing={0} alignment="leading">
            {station.departures.length ? (
              station.departures.map((departure, index) => (
                <VStack key={`${departure.time}-${departure.train}-${index}`} spacing={0} alignment="leading">
                  <SwiftTrainRow departure={departure} theme={theme} />
                  {index < station.departures.length - 1 ? (
                    <Divider modifiers={[opacity(0.45)]} />
                  ) : null}
                </VStack>
              ))
            ) : (
              <Text
                modifiers={[
                  font({ size: 13 }),
                  foregroundStyle(theme.text2),
                  padding({ vertical: 10 }),
                ]}>
                Brak najbliższych odjazdów
              </Text>
            )}
          </VStack>
        </VStack>
      ))}
      <Text modifiers={[font({ size: 10.5 }), foregroundStyle(theme.text3)]}>
        Dane: Koleo / PKP · odświeżane automatycznie
      </Text>
    </VStack>
  );
}

function SwiftTrainRow({
  departure,
  theme,
}: {
  departure: TrainDeparture;
  theme: AppColors;
}) {
  const meta = [departure.train, departure.name].filter(Boolean).join(' · ');
  const platform = String(departure.platform ?? '').trim();
  const isBus = platform.toUpperCase() === 'BUS';
  const canceled = Boolean(departure.canceled);
  const delayMinutes = Math.max(0, Math.round((departure.delaySeconds ?? 0) / 60));
  const expected = departure.expectedTime ?? departure.time;
  const sub = departure.platformChanged
    ? 'zmiana peronu'
    : departure.track
      ? `tor ${departure.track}`
      : isBus
        ? 'bus'
        : 'peron';
  const timeSub = canceled
    ? 'odwołany'
    : delayMinutes > 0
      ? `+${delayMinutes} min`
      : countdown(expected);
  const delayColor = canceled ? '#FF3B30' : delayMinutes > 0 ? theme.bus : theme.text2;
  return (
    <HStack spacing={10} modifiers={[padding({ vertical: 10 }), frame({ maxWidth: 1000, alignment: 'leading' })]}>
      <VStack spacing={1} alignment="leading" modifiers={[frame({ width: 48, alignment: 'leading' })]}>
        <Text modifiers={[font({ size: 14, weight: 'bold' }), foregroundStyle(theme.text)]}>
          {canceled ? '—' : formatTime(expected)}
        </Text>
        <Text modifiers={[font({ size: 10.5, weight: delayMinutes > 0 || canceled ? 'semibold' : 'regular' }), foregroundStyle(delayColor)]}>
          {timeSub}
        </Text>
      </VStack>
      <Text
        modifiers={[
          font({ size: 10.5, weight: 'bold' }),
          foregroundStyle(departure.brandTextColor || '#FFFFFF'),
          padding({ horizontal: 6, vertical: 4 }),
          background(departure.brandColor || theme.text),
          cornerRadius(7),
        ]}>
        {departure.brand || 'PKP'}
      </Text>
      <VStack spacing={1} alignment="leading">
        <Text
          modifiers={[
            font({ size: 14.5, weight: 'semibold' }),
            foregroundStyle(canceled ? theme.text3 : theme.text),
          ]}>
          {departure.destination || 'Kierunek'}
        </Text>
        {meta ? (
          <Text modifiers={[font({ size: 11 }), foregroundStyle(theme.text2)]}>{meta}</Text>
        ) : null}
      </VStack>
      <Spacer />
      {platform ? (
        <VStack spacing={1} alignment="trailing">
          <Text
            modifiers={[
              font({ size: 12.5, weight: 'bold' }),
              foregroundStyle(departure.platformChanged ? theme.bus : theme.text),
            ]}>
            {platform}
          </Text>
          <Text
            modifiers={[
              font({ size: 9.5 }),
              foregroundStyle(departure.platformChanged ? theme.bus : theme.text2),
            ]}>
            {sub}
          </Text>
        </VStack>
      ) : null}
    </HStack>
  );
}

function SwiftEmpty({
  theme,
  hasTrains,
  onSearch,
  onPlan,
}: {
  theme: AppColors;
  hasTrains: boolean;
  onSearch: () => void;
  onPlan: () => void;
}) {
  const liquid = isLiquidGlassAvailable();
  return (
    <VStack spacing={12} alignment="center" modifiers={[frame({ maxWidth: 1000, alignment: 'center' })]}>
      <Image
        systemName={hasTrains ? 'tram.fill' : 'magnifyingglass'}
        size={26}
        color={theme.text}
        modifiers={[
          padding({ all: 14 }),
          background(theme.cardMuted),
          cornerRadius(16),
        ]}
      />
      <Text
        modifiers={[
          font({ size: 17, weight: 'semibold' }),
          foregroundStyle(theme.text),
        ]}>
        Brak przystanków MPK w pobliżu
      </Text>
      <Text
        modifiers={[
          font({ size: 13 }),
          foregroundStyle(theme.text2),
          frame({ maxWidth: 280, alignment: 'center' }),
        ]}>
        {hasTrains
          ? 'Najbliższe dworce PKP znajdziesz w zakładce Pociągi.'
          : 'Poszukaj przystanku w innym miejscu albo zaplanuj dojazd.'}
      </Text>
      <HStack spacing={10} modifiers={[padding({ top: 4 })]}>
        <Button
          label="Szukaj przystanku"
          systemImage="magnifyingglass"
          onPress={onSearch}
          modifiers={[
            buttonStyle(liquid ? 'glass' : 'bordered'),
            controlSize('large'),
          ]}
        />
        <Button
          label="Zaplanuj dojazd"
          systemImage="arrow.triangle.turn.up.right.diamond.fill"
          onPress={onPlan}
          modifiers={[
            buttonStyle(liquid ? 'glassProminent' : 'borderedProminent'),
            controlSize('large'),
            tint(theme.accent),
          ]}
        />
      </HStack>
    </VStack>
  );
}

const styles = StyleSheet.create({
  host: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
});
