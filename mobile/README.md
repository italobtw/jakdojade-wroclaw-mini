# Jakdojadę Wrocław — iOS (Expo Go)

Natywna wersja iOS w **Expo SDK 58**, zbudowana pod **Expo Go** i styl z iOS 26: **Liquid Glass** (`expo-glass-effect`), natywne zakładki (`expo-router/native-tabs`) oraz komponenty SwiftUI (`@expo/ui/swift-ui`).

Korzysta z tego samego backendu co Telegram Mini App (`/api/nearby`, `/api/search`, `/api/stop`, `/api/trains`, `/api/plan`, `/api/line`).

## Uruchomienie w Expo Go

Wymagania: Node 20+, iPhone z zainstalowanym **Expo Go** (App Store, SDK 58). Dla pełnego Liquid Glass potrzebny jest iOS 26; na starszym iOS komponenty działają z fallbackiem (BlurView / zwykły View).

```powershell
cd mobile
npm install
npx expo start
```

**Ważne (Expo Go na iOS, SDK 57+):** musisz być zalogowany na **to samo konto Expo** w terminalu i w aplikacji Expo Go — inaczej telefon zatrzymuje się na „Opening project…”.

```powershell
npx expo login
npx expo whoami
```

W Expo Go: Home → awatar w prawym górnym rogu → zaloguj się tym samym kontem. Potem zeskanuj QR. Telefon i komputer powinny być w tej samej sieci (lub użyj `npx expo start --tunnel`).

Domyślnie aplikacja łączy się z produkcyjnym backendem:
`https://jakdojade-wroclaw-mini.onrender.com`. Możesz to zmienić przez `EXPO_PUBLIC_API_URL` (np. w `mobile/.env.local`):

```env
EXPO_PUBLIC_API_URL=http://192.168.1.10:8787
```

## Praca poza domem (Expo Go przez internet)

Expo Go zawsze łączy się z serwerem Metro na komputerze. Poza domem użyj tunelu:

```powershell
cd mobile
npm run tunnel
# czyli: npx expo start --tunnel --clear
```

1. Zostaw komputer włączony i terminal otwarty (wyłącz usypianie).
2. CLI wypisze QR oraz adres `exp://...` / `https://...`. Zeskanuj QR albo skopiuj adres i otwórz go na telefonie w Expo Go (ten sam adres działa na danych komórkowych).
3. Telefon i Expo Go muszą być na tym samym koncie Expo co CLI (`npx expo whoami`).
4. Tunnel działa tylko dopóki terminal żyje; po restarcie adres może się zmienić.

Jeśli komputer jest wyłączony, Expo Go nie ma skąd pobrać JS — wtedy potrzebny jest build aplikacji (EAS Build / TestFlight) albo stale działający komputer/VPS z Metro.

## Co jest zrobione

- **Mapa**: natywna Apple Maps (`react-native-maps`, `mutedStandard`, ciemny motyw systemowy), markery przystanków, niebieskie markery dworców PKP z **nazwami stacji** (pill z etykietą), niebieska kropka użytkownika.
- **Liquid Glass / SwiftUI**: pasek wyszukiwania to natywny `TextField` w `@expo/ui/swift-ui` z modifierem `glassEffect` (nie RN TextInput); przycisk lokalizacji i dolna nawigacja to natywne szkło (`GlassView` + `NativeTabs` na iOS 26); segmented picker i przyciski to SwiftUI `Picker`/`Button` (`glass`/`glassProminent`).
- **Natywny arkusz** (`@expo/ui/swift-ui` `BottomSheet`): systemowy Liquid Glass, natywny drag indicator i detenty `132 pt` / `46%` / `large`. Arkusz otwiera się sam na starcie i jest jednym, tym samym arkuszem — nie ma drugiego. Treść (nagłówek, przystanki, pociągi, empty state, loader) jest zbudowana z komponentów SwiftUI.
- **Bottom accessory tylko gdy arkusz jest schowany**: dopóki arkusz jest otwarty, accessory jest ukryty (brak dwóch konkurujących powierzchni). Gdy arkusz zostanie zamknięty gestem, nad tab barem pojawia się pasek podsumowania („W pobliżu” / „Pociągi w pobliżu”); dotknięcie otwiera **ten sam** arkusz w tym samym stanie zakładki. Tab bar ma `minimizeBehavior="onScrollDown"`, więc accessory potrafi zejść do wersji inline.
- **Kolory**: neutralna paleta iOS (systemGroupedBackground, białe karty, systemowy niebieski `#007AFF`/`#0A84FF`), bez limonki i ciepłego beżu.
- **Przystanki**: najbliższe 5 przystanków MPK, wyszukiwanie z debounce, szczegóły przystanku z odjazdami na żywo, filtrem linii i trasą linii.
- **Pociągi**: wiele najbliższych dworców PKP (np. Oleśnica + Oleśnica Rataje + Dąbrowa Oleśnicka), bez zbędnej karty „Tablica” — odjazdy są od razu widoczne. Gdy nie ma przystanków MPK, domyślnie otwiera się zakładka Pociągi i nagłówek „Pociągi w pobliżu”.
- **Opóźnienia i real-time**: backend łączy rozkładowe odjazdy Koleo z tablicą stacyjną **Portal Pasażera** (`OpoznienieOdjazdu`, odwołania, zmiana peronu). Wiersz pokazuje czas planowy + opóźnienie (`+X min`), stan „odwołany” i „zmiana peronu”; lista jest sortowana po czasie rzeczywistym.
- **Lokalizacja**: `expo-location` z `watchPositionAsync` (15 s / 35 m) — zmiana miejsca sama przełącza tryb i odświeża dane, bez ręcznego resetu.
- **Dokąd**: planer Jakdojade z przesiadkami, wybór startu i celu, karty tras.
- **Ulubione**: zapis przystanków w AsyncStorage, otwieranie z mapy.

## Struktura

```
mobile/
  src/
    app/
      _layout.tsx      GestureHandlerRootView + splash + NativeTabs
      index.tsx        Mapa (MapScreen)
      trip.tsx         Dokąd (TripScreen)
      favorites.tsx    Ulubione (FavoritesScreen)
    components/
      MapScreen.tsx    mapa, lokalizacja, logika panelu
      SearchBar.tsx    natywny SwiftUI TextField + glassEffect
      SwiftUIMapSheet.tsx  natywny BottomSheet + cała treść arkusza w SwiftUI
      NativeSearchOverlay.tsx  wyniki wyszukiwania w SwiftUI
      MapAccessory.tsx bottom accessory nad tab barem
      StopDetail.tsx   odjazdy, filtr linii, trasa linii, ulubione
      TripScreen.tsx   planer i karty tras
      FavoritesScreen.tsx
      Glass.tsx        GlassView + fallback BlurView (przycisk lokalizacji)
      Icon.tsx         SF Symbols (expo-symbols)
      Transit.tsx      LineBadge, StopRow (ulubione/planer)
    lib/
      api.ts, types.ts, format.ts, theme.ts, storage.ts
```

## Sprawdzone

- `npm run typecheck` (TypeScript strict) — OK
- `npx expo-doctor` — 20/20 (zależności dopasowane przez `expo install --fix`)
- `npx expo export --platform ios` — bundle iOS buduje się poprawnie
- Backend: `/api/nearby` ~4–9 ms (seed indeksu), `/api/trains` ~0.9 s pierwszy raz (pobranie tablicy opóźnień), ~4 ms z cache; opóźnienia/odwołania/peron z Portal Pasażera

Uwaga: na Windowsie nie da się uruchomić symulatora iOS; finalny wygląd na iPhonie sprawdzasz przez Expo Go.

## Logowanie Expo / typowe problemy

- **„Opening project…” w Expo Go**: najczęściej brak logowania w CLI lub w Expo Go (musi być to samo konto). Sprawdź `npx expo whoami`.
- **Nie widzi serwera**: iOS → Ustawienia → Prywatność i bezpieczeństwo → Sieć lokalna → Expo Go = włączone; wyłącz VPN / Private Relay; lub uruchom `npx expo start --tunnel`.
- **Windows Firewall**: zezwól Node.js na sieć prywatną.
- **Expo Go**: w App Store musi być wersja SDK 58 (58.0.9+).
