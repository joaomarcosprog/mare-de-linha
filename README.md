# Maré de Linha

![Costa brasileira — Maré de Linha](docs/assets/costa.webp)

Guia de pesca gratuito para Android, em português. Ao abrir o aplicativo, ele busca automaticamente sua localização para exibir o potencial de pesca, as melhores janelas, a curva de maré, o clima e recomendações de espécies, iscas e estratégia — sem conta, anúncios ou assinatura.

**[Página do aplicativo](https://joaomarcosprog.github.io/mare-de-linha/)** · **[Baixar APK v3.1.2](https://github.com/joaomarcosprog/mare-de-linha/releases/download/v3.1.2/Mare-de-Linha-3.1.2.apk)** · **[Releases no GitHub](https://github.com/joaomarcosprog/mare-de-linha/releases)**

<p align="center">
  <img src="docs/assets/app-v3.jpg" alt="Interface real do Maré de Linha v3.1.2" width="320">
</p>

## O que você encontra

- **Localização automática (GPS):** abre direto onde você está (sem cidade fixa), resolve o nome real da cidade/UF com retry e fallback offline para pontos próximos, e alterna automaticamente para a modalidade **Rio** quando você estiver longe do mar.
- **Pontos rápidos da região (Costa do Descobrimento):** acesso rápido a Santa Cruz Cabrália, Coroa Vermelha, Santo André, Porto Seguro, Arraial d'Ajuda, Trancoso, Caraíva, Barrolândia e Belmonte — além da busca livre para qualquer cidade do Brasil.
- **Painel inicial oceânico:** indicador circular de potencial (`%`), checklist rápido de fatores (maré/vazão, vento, pressão, Lua e ondas/chuva), duas melhores janelas do dia, seletor visual para as 7 modalidades, curva de maré inline, mini-calendário e slider de horário 24h.
- **Pesca IA híbrida e catálogo brasileiro:** tela de **Análise de Pesca** com abas `Resumo`, `Condições`, `Espécies`, `Iscas` e `Estratégia`, gráfico de atividade em 24 horas, ilustrações offline de espécies e iscas brasileiras (litoral e água doce separados corretamente) e motor inteligente local gratuito com mini-chat contextual. Quem quiser pode adicionar uma chave opcional do **Gemini** nas Configurações.
- **Previsão completa:** abas `Tempo`, `Marés`, `Sol e Lua` e `7 Dias`, com gráficos, tabelas horárias/mensais e calendário solunar offline.
- **Mapa interativo e Diário:** mapa embutido (Leaflet + OpenStreetMap) com sua posição, pontos cadastrados, favoritos e locais das suas capturas no Diário, além de atalho direto para traçar rota no Google Maps.
- **Alertas e notificações locais:** sininho no topo com contador de riscos e janelas do dia, e notificações locais nativas no Android antes da melhor janela de pesca.

## Privacidade e fontes de dados

| Informação | Fonte / Uso |
| --- | --- |
| Tempo, ondas, correntes e temperatura da água | Previsão de até 7 dias. [Open-Meteo](https://open-meteo.com/en/docs/) · [API marítima](https://open-meteo.com/en/docs/marine-weather-api) |
| Rio | Vazão diária regional do maior rio próximo no modelo GloFAS. [Open-Meteo Flood API](https://open-meteo.com/en/docs/flood-api) |
| Nome da cidade pelo GPS | Consulta reversa opcional com [BigDataCloud](https://www.bigdatacloud.com/free-api/free-reverse-geocode-to-city-api) (fallback offline: *"Minha localização"*) |
| Maré oficial | Tábuas de 2026 incluídas para Salvador, Aratu, Madre de Deus, Ilhéus e Recife. [CHM / Marinha do Brasil](https://www.marinha.mil.br/chm/tabuas-de-mare-6) |
| Sol, Lua e solunar | Cálculo local offline. [Astronomy Engine](https://github.com/cosinekitty/astronomy) |
| Mapa interativo | Biblioteca [Leaflet](https://leafletjs.com/) empacotada localmente + tiles © [OpenStreetMap](https://www.openstreetmap.org/copyright) |
| Pesca IA | Motor local 100% offline/gratuito. Opcionalmente, se o usuário informar uma chave Gemini nas Configurações, ela fica salva apenas no aparelho e envia o contexto da previsão para `generativelanguage.googleapis.com`. |

Favoritos, capturas do Diário, preferências e chave Gemini opcional permanecem armazenados localmente no dispositivo. Antes de navegar, confira as condições do ponto e os [avisos de mau tempo da Marinha](https://www.marinha.mil.br/chm/dados-do-smm-avisos-de-mau-tempo/avisos-de-mau-tempo).

## Desenvolvimento

Interface em HTML, CSS e JavaScript (empacotada com `esbuild` via `node build-web.mjs`) e shell Android nativo em Java puro (`android/`, sem Gradle/AndroidX).

```bash
npm ci
node build-web.mjs
node test-guide.mjs
```

No Windows com PowerShell 7, JDK 17 e Android SDK (`platforms;android-35` e `build-tools;35.0.0`):

```powershell
./build-android.ps1 -SdkPath 'C:/caminho/android-sdk' -JavaPath 'C:/caminho/jdk-17' -OutputApk './Mare-de-Linha.apk'
```

Veja mais detalhes em [docs/desenvolvimento.md](docs/desenvolvimento.md).
