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

## Co jest zrobione

- **Mapa**: natywna Apple Maps (`react-native-maps`, `mutedStandard`, ciemny motyw systemowy), własne markery przystanków, limonkowe markery dworców PKP, niebieska kropka użytkownika.
- **Liquid Glass**: szklany pasek wyszukiwania i przycisk lokalizacji (`GlassView`, fallback `BlurView`), systemowa szklana dolna nawigacja (`NativeTabs` na iOS 26), natywny segmented picker SwiftUI i przyciski glass/glassProminent (`@expo/ui`).
- **Arkusz z 3 wysokościami** (`@gorhom/bottom-sheet`): 18% / 49% / 88% — można przeciągnąć w dół do bardzo małego podglądu. Kropka użytkownika jest centrowana w widocznym fragmencie mapy między paskiem a arkuszem i wraca na środek po zmianie wysokości.
- **Przystanki**: najbliższe 5 przystanków MPK, wyszukiwanie z debounce, szczegóły przystanku z odjazdami na żywo, filtrem linii i trasą linii.
- **Pociągi**: wiele najbliższych dworców PKP (np. Oleśnica + Oleśnica Rataje + Dąbrowa Oleśnicka), bez zbędnej karty „Tablica” — odjazdy są od razu widoczne. Gdy nie ma przystanków MPK, domyślnie otwiera się zakładka Pociągi i nagłówek „Pociągi w pobliżu”.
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
      MapScreen.tsx    mapa, lokalizacja, wyszukiwarka, bottom sheet
      MapSheet.tsx     nagłówek, Picker SwiftUI, przystanki, dworce
      StopDetail.tsx   odjazdy, filtr linii, trasa linii, ulubione
      TripScreen.tsx   planer i karty tras
      FavoritesScreen.tsx
      Glass.tsx        GlassView + fallback BlurView
      Icon.tsx         SF Symbols (expo-symbols)
      NativeControls.tsx  SwiftUI Picker + Button (glass)
      Transit.tsx      LineBadge, StopRow
    lib/
      api.ts, types.ts, format.ts, theme.ts, storage.ts
```

## Sprawdzone

- `npm run typecheck` (TypeScript strict) — OK
- `npx expo-doctor` — 20/20
- `npx expo export --platform ios` — bundle iOS buduje się poprawnie (1946 modułów)

Uwaga: na Windowsie nie da się uruchomić symulatora iOS; finalny wygląd na iPhonie sprawdzasz przez Expo Go.

## Logowanie Expo / typowe problemy

- **„Opening project…” w Expo Go**: najczęściej brak logowania w CLI lub w Expo Go (musi być to samo konto). Sprawdź `npx expo whoami`.
- **Nie widzi serwera**: iOS → Ustawienia → Prywatność i bezpieczeństwo → Sieć lokalna → Expo Go = włączone; wyłącz VPN / Private Relay; lub uruchom `npx expo start --tunnel`.
- **Windows Firewall**: zezwól Node.js na sieć prywatną.
- **Expo Go**: w App Store musi być wersja SDK 58 (58.0.9+).
