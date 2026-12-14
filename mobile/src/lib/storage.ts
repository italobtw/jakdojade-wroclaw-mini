import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';
import type { Stop } from './types';

const FAVORITES_KEY = 'jd.mobile.favs.v1';

let cache: Stop[] = [];
let loaded = false;
const listeners = new Set<(favs: Stop[]) => void>();

function emit(next: Stop[]) {
  cache = next;
  for (const listener of listeners) listener(next);
}

export async function loadFavorites(): Promise<Stop[]> {
  if (loaded) return cache;
  try {
    const raw = await AsyncStorage.getItem(FAVORITES_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    cache = Array.isArray(parsed) ? (parsed as Stop[]) : [];
  } catch {
    cache = [];
  }
  loaded = true;
  return cache;
}

async function persist(next: Stop[]) {
  emit(next);
  try {
    await AsyncStorage.setItem(FAVORITES_KEY, JSON.stringify(next));
  } catch {}
}

export async function toggleFavoriteStop(stop: Stop): Promise<Stop[]> {
  await loadFavorites();
  const exists = cache.some((item) => item.id === stop.id);
  const next = exists
    ? cache.filter((item) => item.id !== stop.id)
    : [
        {
          id: stop.id,
          name: stop.name,
          x: stop.x,
          y: stop.y,
          types: stop.types ?? [],
          lines: stop.lines ?? [],
          aliases: stop.aliases ?? [stop.id],
        },
        ...cache,
      ].slice(0, 40);
  await persist(next);
  return next;
}

export async function isFavoriteStop(id: string): Promise<boolean> {
  await loadFavorites();
  return cache.some((item) => item.id === id);
}

export function useFavorites() {
  const [favs, setFavs] = useState<Stop[]>(cache);
  useEffect(() => {
    let active = true;
    loadFavorites().then((value) => {
      if (active) setFavs(value);
    });
    const listener = (next: Stop[]) => setFavs(next);
    listeners.add(listener);
    return () => {
      active = false;
      listeners.delete(listener);
    };
  }, []);
  return favs;
}
