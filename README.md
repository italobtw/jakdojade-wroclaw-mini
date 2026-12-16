# Jakdojadę Wrocław — Telegram Mini App + iOS (Expo Go)

> **Aplikacja iOS (Expo Go, Liquid Glass):** [mobile/README.md](mobile/README.md)

Minimalna, „cloudy” aplikacja do komunikacji miejskiej we Wrocławiu: tramwaje i autobusy MPK, mapa, lokalizacja, najbliższe przystanki, tablica odjazdów, filtr linii, trasa linii i ulubione.

Cała komunikacja z Jakdojade idzie przez mały backend Node — podpis żądań i sesja anonimowa nie są widoczne w przeglądarce. Backend można postawić na zawsze w chmurze, żeby telefon działał bez włączonego komputera.

**Live (Render Free):** https://jakdojade-wroclaw-mini.onrender.com — keepalive przez GitHub Actions utrzymuje instancję aktywną, a frontend sam budzi serwer po przerwie.

## Co potrafi

- Dolna nawigacja: **Mapa**, **Dokąd**, **Ulubione**; mapa jest stroną główną.
- Zawsze widoczna pozycja użytkownika — także wtedy, gdy w promieniu 3 km nie ma przystanków. Bez sztucznego centrum Wrocławia i bez wymyślonych dystansów.
- Najbliższe **5 przystanków** z lokalizacji; automatyczny zoom i ikony tramwaj/bus (bez numerków).
- Przy oddalaniu mapa pokazuje **wszystkie przystanki w widoku** jako klastry/kropki; przy bliższym zoomie wracają najbliższe przystanki.
- Mapa bazowa to **kafelki Jakdojade** (OSM); tryb ciemny przyciemnia tę samą geometrię, bez zmiany układu ulic.
- Wyszukiwarka to **jeden i ten sam input** na mapie i w trybie szukania — od razu z fokusem, bez przeskoku na inne pole.
- **Dokąd**: prawdziwy planer Jakdojade z przesiadkami; trasa door-to-door, linie, kierunki, przystanki, czasy, przesiadki i spacery.
- Kliknięcie propozycji trasy pokazuje ją **na mapie**: pełna geometria przejazdów i spacerów, start, cel i podgląd w arkuszu.
- **Pociągi**: zakładka „Pociągi” w arkuszu mapy (obok „Przystanki”), najbliższe dworce PKP z odjazdami (Koleo/PKP), numer pociągu, przewoźnik, peron/tor i pinezki dworców na mapie. `/api/trains` zwraca kilka najbliższych stacji (np. Oleśnica, Oleśnica Rataje, Dąbrowa Oleśnicka) oraz **opóźnienia/odwołania/zmianę peronu z tablicy Portal Pasażera** (dopasowane po numerze pociągu; `delaySeconds`, `expectedTime`, `canceled`, `platformChanged`). Indeks stacji kolejowych jest w `seed/koleo-rail-stations.json`, więc pierwsze zapytanie nie pobiera 5 MB z Koleo.
- Start z wybranego przystanku nie dokleja sztucznego „1 min pieszo do tego samego przystanku”.
- Możesz ustawić konkretny przystanek początkowy; przy braku przystanków w pobliżu aplikacja poprosi o wybór startu.
- Podpowiedzi **O tej porze**, **Ostatnio** i **Ulubione** z lokalnej historii.
- Odjazdy live, filtr linii, trasa linii z **polilinią na mapie**. Kliknięcie numeru linii przy odjeździe (np. **106**) od razu otwiera jej trasę.
- Ulubione z podglądem najbliższego odjazdu; automatyczne odświeżanie co 25 s.
- Pozycja użytkownika jest wycentrowana w widocznym fragmencie mapy między górnym paskiem a arkuszem (także po zmianie wysokości arkusza).
- Interfejs: ciepłe tło, karty z cienkim obrysem, akcent limonkowy, szklane (backdrop-filter) pasek wyszukiwania i dolna nawigacja nad mapą.
- Automatyka: pociągi odświeżają się same, lokalizacja jest śledzona (watchPosition) i sama przełącza widok po zmianie miejsca; bez ręcznego resetu.

Architektura i decyzja o braku frameworka: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Szybki start (przeglądarka)

Wymagania: Node.js 20+.

```powershell
npm start
```

Otwórz `http://localhost:8787`.

Gotowy indeks przystanków jest w `seed/stops.json` i przy pierwszym starcie trafia do `data/stops.json`. Dzięki temu lokalny start nie pobiera 140 linii z Jakdojade i nie wywołuje limitu.

## Telegram — szybki test

Mini App w Telegramie **musi** być dostępny przez HTTPS. Do testów na komputerze:

```powershell
cloudflared tunnel --url http://localhost:8787
```

Skopiuj adres `https://....trycloudflare.com`.

1. W BotFather utwórz bota (`/newbot`) i skopiuj token.
2. Utwórz `.env` na podstawie `.env.example`:

```env
PORT=8787
BOT_TOKEN=123456:ABC...
WEBAPP_URL=https://twoj-adres.trycloudflare.com
```

3. Uruchom `npm start`.

Serwer sam ustawi menu button „Jakdojadę” i odpowie na `/start` przyciskiem otwierającym aplikację. Wejdź w czat z botem i kliknij menu obok pola tekstowego.

> Quick tunnel zmienia adres po restarcie cloudflared. Do codziennego używania na telefonie postaw backend w chmurze — poniżej.

## Telefon bez komputera — hosting

Docelowy układ jest taki:

```
Telefon (Telegram)
        │ HTTPS
        ▼
Twój backend Node + bot  ←— jedna sesja Jakdojade i wspólny cache
        │
        ▼
API Jakdojade
```

Telefon nie odpytuje Jakdojade bezpośrednio. Robi to jeden zawsze włączony serwer, który cache’uje odjazdy i dzieli je między wszystkich użytkowników. Dzięki temu komputer nie musi być włączony, a limit API jest wykorzystywany oszczędnie.

**Wdrożone:** Render Free + keepalive. Fly.io, VPS, Oracle Cloud Always Free + `sslip.io` oraz Raspberry Pi / NAS to alternatywy.

### Opcja A — Fly.io (najprostsza, bez własnej domeny)

Fly daje HTTPS `https://<nazwa>.fly.dev`, wolumen na dane i zawsze włączoną maszynę. To najlepszy stosunek wygody do ceny dla tego projektu.

```powershell
# 1. Konto i CLI
fly auth signup        # albo: fly auth login

# 2. Zmień nazwę aplikacji w fly.toml (app = "...").
#    Tej samej nazwy użyj w komendach fly poniżej.

# 3. Aplikacja i trwały wolumen na session/cache
fly apps create jakdojade-wroclaw-mini
fly volumes create data --region waw --size 1

# 4. Sekrety
fly secrets set BOT_TOKEN="123456:ABC..."
# WEBAPP_URL nie jest wymagany na Fly — serwer użyje https://<FLY_APP_NAME>.fly.dev.
# Ustaw go tylko przy własnej domenie.

# 5. Deploy
fly deploy

# 6. Podgląd
fly status
fly logs
fly open
```

Po deployu wejdź w bota, kliknij menu „Jakdojadę”. Na Fly adres jest wykrywany automatycznie z `FLY_APP_NAME` (`https://jakdojade-wroclaw-mini.fly.dev`); `WEBAPP_URL` ustaw tylko, jeśli używasz własnej domeny.

Koszt: jedna maszyna `shared-cpu-1x` 256 MB + wolumen 1 GB to zwykle kilka dolarów miesięcznie. Fly wymaga dodania karty lub kredytu **przed pierwszym deployem** — bez tego `fly apps create` zwróci błąd z linkiem do billing. „Zawsze włączona” jest ważna, bo bot używa long pollingu.

### Opcja A2 — Render Free + keepalive (bez karty)

Render daje 750 h/mies., 512 MB RAM i HTTPS, ale usypia po 15 min bez ruchu. Jeden serwis 24/7 to około 744 h, więc mieści się w limicie. W repo jest workflow `.github/workflows/keepalive.yml`: cron startuje go co 6 h, a pojedynczy przebieg pinguje `/api/status` co 4 min przez ~5 h 50 min (GitHub potrafi opóźniać cron, więc krótki ping co 5 min nie wystarczał). Jeśli serwer mimo to zaśnie, frontend pokazuje „Łączę z serwerem” i automatycznie ponawia próbę do ~90 s.

Render:

1. `New → Web Service`, wybierz repozytorium GitHub.
2. Runtime **Node** (nie Docker), build `npm install`, start `npm start`, plan **Free**.
3. Environment: `WEBAPP_URL=https://twoja-nazwa.onrender.com` (stały adres Render) i opcjonalnie `BOT_TOKEN`; health check `/api/status`.
4. Po deployu ustaw w GitHubie zmienną `RENDER_URL` (Settings → Secrets and variables → Actions → Variables) na adres Render. Workflow sam zacznie pingować.

Na Renderze system plików jest efemeryczny: `data/` znika przy restarcie. `seed/stops.json` jest w repo, więc indeks wróci; sesja i cache odjazdów odtworzą się same. Jeśli chcesz uniknąć rejestracji po restarcie, ustaw `JD_PROFILE_LOGIN` / `JD_PASSWORD_HASH` / `JD_DEVICE_ID` jako env (skopiuj z `data/session.json`). Dla read-only aplikacji nie potrzeba zewnętrznej bazy.

Bot używa long pollingu, więc działa, dopóki serwis nie zaśnie; keepalive to utrzymuje. Jeśli GitHub Actions nie może pingować, użyj UptimeRobot albo cron-job.org co 5 min.

> Render Free jest dobry na start i do osobistego użytku. Jeśli chcesz zero usypiania i nie chcesz keepalive, sprawdź Northflank (jeśli darmowy plan nadal działa stale) albo VPS / Raspberry Pi.

### Opcja B — tani VPS + Docker

Wymagania: VPS (Hetzner, OVH, Oracle itp.), Docker, domena.

```bash
cp .env.example .env
# wpisz BOT_TOKEN i WEBAPP_URL=https://twoja-domena.pl
docker compose up -d --build
```

HTTPS najprościej przez Caddy na hoście:

```bash
sudo apt install caddy
sudo cp Caddyfile.example /etc/caddy/Caddyfile
# zmień domenę w /etc/caddy/Caddyfile
sudo systemctl reload caddy
```

`Caddyfile.example` zawiera gotowy reverse proxy na `127.0.0.1:8787`.

### Opcja C — Oracle Cloud Always Free albo Raspberry Pi / NAS

- **Oracle Cloud Always Free**: darmowa maszyna ARM, Docker + Caddy. Więcej konfiguracji, ale zero abonamentu. HTTPS bez kupowania domeny uzyskasz przez `<publiczny-ip>.sslip.io` — Caddy wystawi darmowy certyfikat Let's Encrypt. Otwórz porty 80/443 w Security List i firewallu, a jako `WEBAPP_URL` ustaw `https://<publiczny-ip>.sslip.io`.
- **Raspberry Pi / NAS**: jeśli masz coś zawsze włączonego w domu, odpal Docker Compose i named Cloudflare Tunnel (albo Tailscale Funnel). To nadal nie komputer — mały serwer pobiera kilka watów.
- **Render / Railway free**: ich darmowe usługi usypiają. Mini app będzie miała zimny start, a bot long-polling przestanie działać. Nie polecam do codziennego użytku.

### Co siedzi na wolumenie `data/`

| Plik | Znaczenie |
| --- | --- |
| `stops.json` | indeks przystanków — kopiowany z `seed/stops.json` przy pierwszym starcie |
| `session.json` | anonimowa sesja Jakdojade (żeby nie rejestrować się co restart) |
| `departures.json` | ostatnie znane odjazdy — fallback, gdy API jest niedostępne |
| `rate-limit.json` | aktywna pauza po `429`, żeby nie dobijać API |

Dzięki `seed/stops.json` serwer w chmurze **nigdy** nie wykonuje masowego pobierania 140 linii. To właśnie ten jednorazowy build wywołał blokadę Cloudflare na domowym IP.

## Limit Jakdojade — co się stało i dlaczego to nie problem

Jednorazowe budowanie indeksu pobrało ~140 odpowiedzi `schedule/line` w krótkim czasie. Cloudflare uznał to za burst i zablokował adres IP na około godzinę (błąd 1015). To nie był brak API key ani błąd aplikacji.

W normalnym działaniu aplikacja robi zupełnie inne rzeczy:

- indeks przystanków jest gotowy (`seed/stops.json`) — zero requestów,
- sesja jest zapisana i używana ponownie,
- po otwarciu przystanku: **jedno** zapytanie `nearest-departures` dla wszystkich platform,
- cache odjazdów 15 s po stronie serwera — wszyscy użytkownicy dzielą wynik,
- automatyczne odświeżanie 25 s tylko dla otwartego przystanku,
- trasa linii cache 6 h,
- globalny odstęp między requestami (300 ms) i kolejka zamiast burstów,
- po `429` serwer zapisuje pauzę i **nie wysyła więcej requestów** do końca blokady,
- jeśli są stare odjazdy, pokazuje je z dopiskiem „Ostatnie znane odjazdy”, zamiast pustego ekranu.

Blokada dotyczy adresu IP, na którym wykonano build. Serwer w chmurze ma inny adres IP, więc tej blokady nie dziedziczy — a i tak nie wykonuje masowego builda. Lokalnie na tym komputerze może być jeszcze widoczna przez około godzinę; deploy w chmurze działa niezależnie. **Nie próbuj obchodzić Cloudflare przez rotację proxy** — to niestabilne, psuje sesję i może naruszać regulamin. Właściwym rozwiązaniem jest cache i wolniejszy ruch, nie walka z WAF-em.

Jeśli kiedyś chcesz całkowicie uniezależnić się od Jakdojade, następnym krokiem jest oficjalne GTFS/GTFS-RT Wrocławia (open data). To większa integracja, ale daje drugie źródło prawdy.

## Jak to działa

Backend `server.mjs`:

- tworzy anonimową sesję Jakdojade (`register-anonymous`) i zapisuje ją w `data/session.json`,
- podpisuje każde żądanie nagłówkami `X-jd-timestamp`, `X-jd-sign` (HMAC-SHA512), `X-jd-param-profile-login` itd. — tak jak ich frontend,
- pobiera listę linii MPK/UM i buduje z niej indeks przystanków (nazwa, współrzędne, linie, kody stop pointów),
- grupuje platformy w przystanki po nazwie i odległości (do 180 m),
- dla wybranego przystanku pobiera `nearest-departures` dla wszystkich platform w jednym zapytaniu,
- cache’uje odjazdy SWR (15 s świeże / 45 s stale) + singleflight, trasy linii (6 h) i zapisuje ostatnie odjazdy na dysk,
- po `429` zapisuje `rate-limit.json` i do końca pauzy nie wysyła requestów.

Frontend `public/` to zwykły HTML/CSS/JS + Telegram WebApp SDK + Leaflet. Zero frameworków i zero `node_modules`. Kafelki mapy pochodzą z `maps.jakdojade.pl`, a rozkład pociągów z publicznego API Koleo (bez klucza).

## Endpointy

| Endpoint | Opis |
| --- | --- |
| `GET /api/status` | stan indeksu, sesji, cache i blokady API |
| `GET /api/nearby?lat=51.11&lon=17.03&limit=14` | najbliższe przystanki |
| `GET /api/search?q=Rynek&lat=51.11&lon=17.03` | wyszukiwanie przystanków |
| `GET /api/stop?id=rynek-10003` | przystanek + odjazdy (z fallbackiem cache) |
| `GET /api/line?id=MPK_WROCLAW-5` | trasa linii w obu kierunkach |
| `GET /api/plan?fromId=...&toId=...` | planer Jakdojade: trasy door-to-door z przesiadkami i geometrią |
| `GET /api/map-stops` | wszystkie przystanki do warstwy mapy |
| `GET /api/trains?lat=51.11&lon=17.03` | najbliższy dworzec PKP i odjazdy pociągów (Koleo) |

## Odświeżanie indeksu przystanków

Gotowy indeks jest w `seed/stops.json`. Aplikacja kopiuje go do `data/stops.json` przy pierwszym uruchomieniu. Rozkłady i odjazdy są zawsze na żywo — indeks to tylko nazwy, współrzędne i kody przystanków.

Jeśli kiedyś chcesz przebudować listę (np. po dużej zmianie siatki połączeń):

```powershell
npm run rebuild-stops
```

To trwa kilka minut i jest celowo wolne. **Nie uruchamiaj tego w pętli.** Po zbyt wielu żądaniach API może zablokować adres IP na około godzinę. W chmurze zostaw `seed/stops.json` — nie ma potrzeby rebuildować przy każdym deployu.

## Konfiguracja

| Zmienna | Domyślnie | Opis |
| --- | --- | --- |
| `PORT` | `8787` | port serwera (Fly ustawia `8080` przez `fly.toml`) |
| `BOT_TOKEN` | — | token bota z BotFather (opcjonalnie) |
| `WEBAPP_URL` | — | publiczny adres HTTPS miniappki (dla menu buttona) |

## Rozwiązywanie problemów

- **429 / „Jakdojade chwilowo ogranicza dostęp”** — serwer zapisuje pauzę i pokazuje ostatnie znane odjazdy. Odczekaj `retryAfter` (widać w `/api/status` jako `api.blockedUntil`). Nie przebudowuj indeksu w pętli.
- **Brak lokalizacji** — Telegram udostępnia geolokalizację tylko po HTTPS; zaakceptuj uprawnienie. Bez niej aplikacja pokazuje centrum Wrocławia.
- **Menu button nie działa** — `WEBAPP_URL` musi zaczynać się od `https://` i być dokładnie adresem aplikacji; zrestartuj serwer po zmianie sekretów.
- **Puste odjazdy** — przystanek może nie mieć kursów w najbliższym oknie (np. nocą) albo API jest chwilowo niedostępne.
- **Mapa się nie ładuje** — sprawdź dostęp do `unpkg.com` i `server.arcgisonline.com` (CDN). Interfejs działa dalej bez mapy.
- **Fly: brak zapisu do wolumenu** — upewnij się, że wolumen `data` istnieje w regionie `waw` i jest zamontowany w `/app/data`.

## Legal / disclaimer

To nieoficjalny projekt hobbystyczny, niepowiązany z Jakdojade. Korzysta z publicznego interfejsu ich strony tak, jak przeglądarka. Używaj go do własnych, niekomercyjnych celów i z rozsądkiem — szanuj limity oraz regulamin serwisu. Dane rozkładowe należą do ich właścicieli.