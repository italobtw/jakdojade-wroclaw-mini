import type {
  LineRouteResponse,
  NearbyResponse,
  PlanResponse,
  SearchResponse,
  StopResponse,
  TrainsResponse,
} from './types';

export const API_BASE =
  process.env.EXPO_PUBLIC_API_URL?.replace(/\/$/, '') ||
  'https://jakdojade-wroclaw-mini.onrender.com';

type RequestOptions = {
  signal?: AbortSignal;
  timeoutMs?: number;
};

async function request<T>(path: string, { signal, timeoutMs = 25000 }: RequestOptions = {}): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  const onAbort = () => controller.abort();
  signal?.addEventListener('abort', onAbort);
  try {
    const response = await fetch(API_BASE + path, {
      headers: { accept: 'application/json' },
      signal: controller.signal,
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      const error = new Error(
        (data && typeof data === 'object' && 'error' in data && String(data.error)) ||
          `HTTP ${response.status}`
      ) as Error & { status?: number; data?: unknown };
      error.status = response.status;
      error.data = data;
      throw error;
    }
    return data as T;
  } catch (error) {
    if ((error as Error)?.name === 'AbortError') {
      const timeoutError = new Error('Serwer nie odpowiada') as Error & { status?: number };
      timeoutError.status = 0;
      throw timeoutError;
    }
    throw error;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', onAbort);
  }
}

function qs(params: Record<string, string | number | undefined | null>) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') {
      search.set(key, String(value));
    }
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}

export const api = {
  status: (opts?: RequestOptions) => request<Record<string, unknown>>('/api/status', opts),
  nearby: (lat: number, lon: number, limit = 5, opts?: RequestOptions) =>
    request<NearbyResponse>(`/api/nearby${qs({ lat, lon, limit })}`, opts),
  search: (query: string, lat?: number | null, lon?: number | null, opts?: RequestOptions) =>
    request<SearchResponse>(`/api/search${qs({ q: query, lat: lat ?? undefined, lon: lon ?? undefined })}`, opts),
  stop: (id: string, lat?: number | null, lon?: number | null, opts?: RequestOptions) =>
    request<StopResponse>(`/api/stop${qs({ id, lat: lat ?? undefined, lon: lon ?? undefined })}`, opts),
  line: (id: string, opts?: RequestOptions) =>
    request<LineRouteResponse>(`/api/line${qs({ id })}`, opts),
  trains: (lat: number | null, lon: number | null, limit = 6, opts?: RequestOptions) =>
    request<TrainsResponse>(`/api/trains${qs({ lat: lat ?? undefined, lon: lon ?? undefined, limit })}`, opts),
  plan: (
    params: {
      fromId?: string;
      fromLat?: number;
      fromLon?: number;
      fromName?: string;
      toId?: string;
      count?: number;
    },
    opts?: RequestOptions
  ) => request<PlanResponse>(`/api/plan${qs({ ...params, count: params.count ?? 4 })}`, { timeoutMs: 40000, ...opts }),
};
