export type LineType = 'tram' | 'bus' | 'other';

export type StopLine = {
  id: string;
  name: string;
  type: LineType;
};

export type Stop = {
  id: string;
  name: string;
  x: number;
  y: number;
  types?: string[];
  lines?: StopLine[];
  lineCount?: number;
  codes?: string[];
  aliases?: string[];
  distance?: number | null;
};

export type NearbyResponse = {
  stops: Stop[];
  center: { lat: number; lon: number };
  city: string;
};

export type SearchResponse = {
  stops: Stop[];
  query: string;
};

export type Departure = {
  line: string;
  lineId: string;
  type: LineType;
  heading: string;
  at: number;
  scheduledAt?: number | null;
  live?: boolean;
  lowFloor?: boolean;
  note?: string | null;
  stopCode?: string | null;
};

export type StopResponse = {
  stop: Stop;
  departures: Departure[];
  updatedAt?: number;
  nextRefreshAt?: number;
  stale?: boolean;
  warning?: string | null;
};

export type TrainDeparture = {
  time: number;
  expectedTime?: number;
  delaySeconds?: number;
  canceled?: boolean;
  platformChanged?: boolean;
  category?: string;
  train: string;
  name: string;
  brand: string;
  brandColor: string | null;
  brandTextColor?: string;
  destination: string;
  destinationSlug?: string;
  platform: string;
  track: string;
};

export type RailStation = {
  id: number | string;
  name: string;
  slug?: string;
  lat: number;
  lon: number;
  distance: number | null;
};

export type RailStationBoard = RailStation & {
  departures: TrainDeparture[];
};

export type TrainsResponse = {
  ok: boolean;
  station: RailStation | null;
  departures: TrainDeparture[];
  stations?: RailStationBoard[];
  fetchedAt?: number;
  attribution?: string;
  warning?: string;
};

export type PlanPart = {
  type: 'walk' | 'transfer' | 'transit';
  line?: string;
  lineId?: string;
  lineType?: LineType;
  direction?: string;
  from?: string;
  to?: string;
  minutes: number;
  meters?: number;
  stops?: number;
  live?: boolean;
  departureAt?: number | null;
  arrivalAt?: number | null;
  shape?: [number, number][];
};

export type PlanRoute = {
  id: string;
  description: string;
  transfers: number;
  transitParts: number;
  durationMinutes: number;
  walkMeters: number;
  walkMinutes: number;
  startAt: number | null;
  endAt: number | null;
  parts: PlanPart[];
  realtimeStatus?: string | null;
};

export type PlanResponse = {
  from: { lat: number; lon: number; name: string; id?: string };
  to: { lat: number; lon: number; name: string; id?: string };
  routes: PlanRoute[];
  fetchedAt?: number;
  warning?: string | null;
};

export type LineRouteStop = {
  code: string;
  name: string;
  x: number;
  y: number;
  minutes?: number;
  current?: boolean;
};

export type LineRouteResponse = {
  line: { id: string; name: string; type: LineType };
  directions: { heading: string; stops: LineRouteStop[] }[];
};

export type NearbyState = {
  mode: 'nearby' | 'city' | 'empty';
  stops: Stop[];
};

export type SheetTab = 'stops' | 'trains';
