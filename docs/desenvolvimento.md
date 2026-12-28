# Desenvolvimento do Maré de Linha

Aplicativo Android de pesca em português (API 24–35, `targetSdkVersion="34"`). A interface é escrita em HTML, CSS e ES modules empacotados com `esbuild` (`node build-web.mjs` → `web/app.js`, `web/leaflet.css`, `web/static/licencas.txt`) dentro de um shell Java nativo puro (`android/`), sem Gradle nem AndroidX.

## Arquitetura dos módulos

- `src/data.js`: pontos de referência, tábuas oficiais CHM 2026, clientes Open-Meteo / GloFAS / BigDataCloud, `distanceKm`, `pressureDelta3h`, marés e cálculos astronômicos.
- `src/location.js`: captura de GPS em 2 estágios com serialização, cache inteligente (`> 1 km` ou `> 30 min`), parser de reverse geocoding brasileiro, snapshot de favorito sem duplicação (`< 500 m`) e alternância reversível para **Rio** (`> 25 km` da grade marítima).
- `src/guide.js`: as 7 modalidades (`beach`, `offshore`, `rocks`, `river`, `mangrove`, `estuary`, `boat`), cálculo do índice 0–100, sinais de risco e planejamento de 7 dias.
- `src/species.js`: catálogo realista brasileiro (18 espécies e 10 iscas com ilustrações SVG offline em `web/static/species/` e `web/static/baits/`), com separação estrita entre litoral e água doce.
- `src/ai.js`: gráfico de atividade de 24h, análise tática local, mini-chat contextual em português e cliente REST opcional da API Gemini Interactions (`POST /v1/interactions`, padrão `gemini-helium`, `store: false`, fallback local automático).
- `src/alerts.js`: agregação de riscos/janelas/badge e wrapper seguro para a ponte nativa `window.MareAndroid`.
- `src/map-view.js`: mapa interativo com Leaflet empacotado localmente, filtro escuro oceânico, marcadores CSS `L.divIcon`, fallback offline e links diretos de rota no Google Maps.
- `android/src/br/maredelinha/pesca/MainActivity.java` e `FishingAlertReceiver.java`: fila FIFO de permissões de GPS serializada com `POST_NOTIFICATIONS`, whitelist segura de assets (`.svg`, `.png`, `.css`, subpastas de `static/`), ponte `@JavascriptInterface` (`window.MareAndroid`) e agendamento local de notificações via `AlarmManager`.

## Política de CSP e segurança

- `web/index.html` mantém `style-src 'self'` (zero atributos HTML `style="..."`). Gráficos, gauges e marcadores usam SVG puro, classes CSS e tokens.
- `connect-src`: `https://*.open-meteo.com`, `https://api.bigdatacloud.net` e `https://generativelanguage.googleapis.com`.
- `img-src`: `'self'`, `data:` e tiles `https://*.tile.openstreetmap.org`.
- Nenhuma chave de API Gemini é embutida no código.

## Testes e build

```bash
npm ci
node build-web.mjs
node test-guide.mjs
node test-ui.mjs
```

Para compilar o APK no Windows (PowerShell 7, JDK 17+, Android SDK 35):

```powershell
./build-android.ps1 -SdkPath 'C:/caminho/android-sdk' -JavaPath 'C:/caminho/jdk-17' -OutputApk './Mare-de-Linha.apk'
```

O script gera o `R.java` com `aapt2 link --java`, compila `android/src` com `javac --release 8`, converte para DEX com `d8 --min-api 24`, alinha e assina o APK.
