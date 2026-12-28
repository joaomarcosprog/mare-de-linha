import { strict as assert } from 'node:assert';
import { build } from 'esbuild';

const { outputFiles } = await build({
  entryPoints: ['src/guide-view.js'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
});
const view = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);

const now = Date.parse('2026-12-28T12:00:00Z');
const fresh = now - 15 * 60_000;
const stale = now - 9 * 60 * 60_000;
const panel = (sources, loading = false) => view.dataHealthPanel(sources, { loading, now });

const freshMarkup = panel([
  { id: 'weather', label: 'Tempo · Open-Meteo', stamp: fresh, failed: false },
  { id: 'marine', label: 'Mar e ondas · Open-Meteo', stamp: fresh, failed: false },
]);
assert.match(freshMarkup, /Estado das previsões/);
assert.match(freshMarkup, /Atualizado há 15 min/);
assert.match(freshMarkup, /Tempo · Open-Meteo/);

const fallbackMarkup = panel([{ id: 'weather', label: 'Tempo', stamp: fresh, failed: true }]);
assert.match(fallbackMarkup, /Falha ao atualizar · usando dado de há 15 min/);

const unavailableMarkup = panel([{ id: 'weather', label: 'Tempo', failed: true }]);
assert.match(unavailableMarkup, /Indisponível · sem previsão carregada/);

const staleMarkup = panel([{ id: 'river', label: 'Rio', stamp: stale, failed: false }]);
assert.match(staleMarkup, /Dado antigo há 9 h · pode estar desatualizado/);

const loadingMarkup = panel([{ id: 'weather', label: 'Tempo', stamp: fresh }], true);
assert.match(loadingMarkup, /Atualizando · último dado há 15 min/);
assert.match(loadingMarkup, /disabled/);
assert.equal(view.dataHealthPanel([]), '');

const method = view.methodology(
  { profile: { label: 'Praia', weights: { wind: 60, lunar: 40 } } },
  { coverage: 60, known: [{ id: 'wind', value: 94 }] },
);
assert.match(method, /não estima a probabilidade de captura/);
assert.match(method, /60 de 100 pontos de peso disponíveis \(1 fator considerado\)/);
assert.match(method, /critérios editoriais/);

console.log('Componentes de interface, estados de dados e metodologia validados com sucesso.');
