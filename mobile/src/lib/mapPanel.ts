import { useSyncExternalStore } from 'react';
import type { SFSymbol } from 'expo-symbols';

export type PanelSummary = {
  title: string;
  subtitle: string;
  icon: SFSymbol;
};

type State = {
  summary: PanelSummary | null;
  open: boolean;
  searching: boolean;
  openRequest: number;
};

let state: State = { summary: null, open: false, searching: false, openRequest: 0 };
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

export function setPanelSummary(summary: PanelSummary | null) {
  const prev = state.summary;
  if (
    prev?.title === summary?.title &&
    prev?.subtitle === summary?.subtitle &&
    prev?.icon === summary?.icon
  ) {
    return;
  }
  state = { ...state, summary };
  emit();
}

export function requestOpenPanel() {
  state = { ...state, open: true, openRequest: state.openRequest + 1 };
  emit();
}

export function setMapPanelOpen(open: boolean) {
  if (state.open === open) return;
  state = { ...state, open };
  emit();
}

export function setMapPanelSearching(searching: boolean) {
  if (state.searching === searching) return;
  state = { ...state, searching };
  emit();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useMapPanel() {
  return useSyncExternalStore(subscribe, () => state, () => state);
}
