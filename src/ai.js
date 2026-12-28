import { compass, format, minuteLabel } from './data.js';

export const DEFAULT_GEMINI_MODEL = 'gemini-helium';
export const GEMINI_MODELS = [
  ['gemini-helium', 'Gemini Helium (rápido)'],
  ['gemini-3.5-flash-lite', 'Gemini 3.5 Flash-Lite (econômico)'],
  ['gemini-4-neon', 'Gemini 4 Neon (avançado)'],
];

const finite = Number.isFinite;
const norm = (value) => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const tierFor = (row, score) => {
  if (row?.hazards?.length) return 'hazard';
  if (!finite(score)) return 'low';
  if (score >= 82) return 'peak';
  if (score >= 72) return 'good';
  if (score >= 58) return 'regular';
  return 'low';
};

export function build24hActivity(forecast, day) {
  const dayHours = typeof forecast?.hours === 'function' ? forecast.hours(day) : [];
  const raw = Array.from({ length: 24 }, (_, hour) => {
    const row = dayHours[hour] || null;
    const baseScore = finite(row?.score)
      ? row.score
      : (row?.hazards?.length ? 22 : (row?.lunar === 'Janela maior' ? 68 : row?.lunar === 'Janela menor' ? 58 : 42));
    const bonus = (row?.lunar === 'Janela maior' ? 5 : row?.lunar === 'Janela menor' ? 2 : 0)
      + (row?.lighting === 'Luz de transição' ? 4 : 0)
      + (Math.abs(row?.tide?.change || 0) >= 0.055 ? 3 : 0);
    const score = row?.hazards?.length ? Math.min(28, Math.max(12, Math.round(baseScore * 0.4))) : Math.max(18, Math.min(98, Math.round(baseScore + bonus)));
    const tier = tierFor(row, finite(row?.score) ? score : null);
    return {
      hour,
      label: `${String(hour).padStart(2, '0')}h`,
      time: row?.time || `${day}T${String(hour).padStart(2, '0')}:00`,
      score,
      tier,
      isPeak: false,
      row,
    };
  });

  // Identify up to 2 contiguous non-overlapping peak spans (2..4 hours each)
  const windows = [];
  for (let start = 0; start < 24; start++) {
    if (raw[start].tier === 'hazard') continue;
    for (let len = 4; len >= 2; len--) {
      const end = start + len - 1;
      if (end > 23) continue;
      const slice = raw.slice(start, end + 1);
      if (slice.some((h) => h.tier === 'hazard' || !finite(h.row?.score) && h.score < 58)) continue;
      const avgScore = Math.round(slice.reduce((sum, h) => sum + h.score, 0) / slice.length);
      if (avgScore < 64) continue;
      const bonusLen = len >= 3 ? 2 : 0;
      windows.push({ startHour: start, endHour: end, avgScore, rank: avgScore + bonusLen });
    }
  }
  windows.sort((a, b) => b.rank - a.rank || a.startHour - b.startHour);

  const peakWindows = [];
  for (const cand of windows) {
    if (peakWindows.length >= 2) break;
    const overlaps = peakWindows.some((w) => !(cand.endHour + 1 < w.startHour || cand.startHour > w.endHour + 1));
    if (overlaps) continue;
    peakWindows.push({
      startHour: cand.startHour,
      endHour: cand.endHour,
      label: `${String(cand.startHour).padStart(2, '0')}:00–${cand.endHour === 23 ? '24:00' : `${String(cand.endHour + 1).padStart(2, '0')}:00`}`,
      avgScore: cand.avgScore,
      tone: cand.avgScore >= 82 ? 'excellent' : 'good',
    });
  }
  peakWindows.sort((a, b) => a.startHour - b.startHour);

  for (const win of peakWindows) {
    for (let h = win.startHour; h <= win.endHour; h++) {
      raw[h].isPeak = true;
      if (raw[h].tier !== 'hazard') raw[h].tier = win.tone === 'excellent' ? 'peak' : 'good';
    }
  }

  return { hours: raw, peakWindows };
}

function tideSummary(forecast, row) {
  const tide = forecast?.tide;
  const move = row?.tide?.name ? row.tide.name.toLowerCase() : 'sem leitura de maré';
  const next = tide?.items?.find((item) => item.minute >= 0);
  const items = tide?.items || [];
  if (!items.length) return move;
  const detail = items.slice(0, 2).map((item) => `${item.type === 'high' ? 'alta' : item.type === 'low' ? 'baixa' : 'extremo'} às ${minuteLabel(item.minute)} (${format(item.value, 2)} m)`).join(' e ');
  return next ? `${move}, com ${detail}` : move;
}

export function buildLocalAnalysis(ctx = {}) {
  const {
    place = { name: 'seu ponto' },
    profile = { label: 'Praia', wave: [0.8, 1.35, 2.3] },
    row = {},
    forecast = {},
    targetSpecies = null,
    rankedSpecies = [],
    baits = [],
    activity24h = { peakWindows: [] },
  } = ctx;

  const isRiver = !profile.wave;
  const primarySpecies = targetSpecies || rankedSpecies[0] || null;
  const topBaits = baits.slice(0, 2).map((b) => b.name).join(' e ') || (isRiver ? 'lambari e isca artificial' : 'camarão e isca artificial');
  const peakText = activity24h.peakWindows.length
    ? activity24h.peakWindows.map((w) => w.label).join(' e ')
    : (forecast?.selectedPlan?.best ? `${forecast.selectedPlan.best.from.slice(11)}–${forecast.selectedPlan.best.end.slice(11)}` : 'início da manhã e fim de tarde');

  const wind = row?.weather?.wind_speed_10m;
  const gust = row?.weather?.wind_gusts_10m;
  const windDir = finite(row?.weather?.wind_direction_10m) ? compass(row.weather.wind_direction_10m) : '';
  const wave = row?.marine?.wave_height;
  const period = row?.marine?.wave_period;
  const rainProb = row?.weather?.precipitation_probability;
  const hazards = row?.hazards || [];

  const headline = hazards.length
    ? `Atenção: ${hazards[0].label.toLowerCase()} em ${place.name}`
    : primarySpecies
      ? `Foco em ${primarySpecies.name} na faixa ${activity24h.peakWindows[0]?.label || peakText}`
      : `Planejamento ${profile.label.toLowerCase()} em ${place.name}`;

  const moveText = isRiver
    ? (finite(row?.river?.value) ? `vazão regional estimada em ${format(row.river.value, 0)} m³/s` : 'monitorando o tempo na margem do rio')
    : `maré ${tideSummary(forecast, row)}`;

  const windText = finite(wind)
    ? `vento de ${format(wind, 0)} km/h${windDir ? ` (${windDir})` : ''}${finite(gust) ? ` com rajadas de ${format(gust, 0)} km/h` : ''}`
    : 'vento sem leitura recente';

  const waterText = isRiver
    ? (finite(rainProb) ? `${format(rainProb, 0)}% de chance de chuva` : 'sem previsão de chuva recente')
    : (finite(wave) ? `ondas de ${format(wave, 1)} m${finite(period) ? ` (${format(period, 0)} s)` : ''}` : 'ondas sem leitura recente');

  const summary = hazards.length
    ? `As condições pedem cautela em ${place.name}: há sinal de ${hazards.map((h) => h.label.toLowerCase()).join(', ')}. Evite áreas expostas e acompanhe os avisos oficiais antes de sair.`
    : `Hoje ${primarySpecies ? `o ${primarySpecies.name}` : 'a atividade'} tende a responder melhor entre ${peakText} em ${place.name} (${profile.label}), com ${moveText}, ${windText} e ${waterText}. Priorize ${topBaits}.`;

  const bullets = [
    `Janelas de maior potencial: ${peakText}.`,
    isRiver
      ? `Ambiente de rio: ${moveText}.`
      : `Maré e mar: ${moveText}; ${waterText}.`,
    `Iscas prioritárias: ${topBaits}.`,
    `Lua ${forecast?.sky?.phase ? forecast.sky.phase.toLowerCase() : 'sem leitura'} · ${row?.lunar || 'sem janela solunar próxima'}.`,
  ];

  const rig = primarySpecies?.rig;
  const strategy = {
    tackle: rig
      ? `Linha ${rig.line}, líder ${rig.leader}, anzol ${rig.hook}${rig.sinker ? ` e ${rig.sinker.toLowerCase()}` : ''}.`
      : (isRiver ? 'Vara média-leve, multifilamento 20–30 lb e líder de fluorcarbono 0,40 mm.' : 'Vara compatível com a modalidade, líder de fluorcarbono 0,40–0,55 mm e anzol reforçado.'),
    tideWindow: isRiver
      ? `Aproveite ${peakText} e observe mudanças de cor e correnteza na margem.`
      : `Concentre os arremessos em ${peakText}, aproveitando a transição de maré (${row?.tide?.name?.toLowerCase() || 'verifique a curva'}).`,
    castZones: primarySpecies?.habitat || (isRiver ? 'Procure galhadas, remansos, margens sombreadas e encontros de água.' : 'Concentre-se em canaletas, bordas de pedra, desembocaduras e espuma.'),
    windAdjustment: finite(wind) && wind >= 20
      ? `Vento moderado/forte (${format(wind, 0)} km/h): use iscas mais densas ou chumbada ligeiramente maior para manter controle da linha.`
      : 'Vento favorável para apresentações leves, naturais e trabalho preciso de iscas artificiais.',
    safety: hazards.length
      ? `${hazards[0].text} Confira os avisos de mau tempo da Marinha antes de ir para a água.`
      : 'Sem alertas graves no horário selecionado. Mantenha atenção às séries de ondas, iluminação de retorno e avisos oficiais.',
  };

  return { headline, summary, bullets, strategy, source: 'local' };
}

export function quickQuestions(ctx = {}) {
  const isRiver = ctx?.profile && !ctx.profile.wave;
  const speciesName = ctx?.targetSpecies?.name || ctx?.rankedSpecies?.[0]?.name || (isRiver ? 'tucunaré' : 'robalo');
  return [
    `Qual a melhor isca para ${speciesName} hoje?`,
    'Qual o melhor horário para pescar hoje?',
    isRiver ? 'Como a vazão do rio afeta a pescaria?' : 'Como está a maré e o mar para sair agora?',
    'Que linha, líder e anzol devo usar?',
    'Tem algum risco de vento ou chuva hoje?',
  ];
}

export function answerLocalQuestion(question, ctx = {}) {
  const q = norm(question);
  const {
    place = { name: 'este ponto' },
    profile = { label: 'Praia', wave: [0.8, 1.35, 2.3] },
    row = {},
    forecast = {},
    targetSpecies = null,
    rankedSpecies = [],
    baits = [],
    activity24h = { peakWindows: [] },
  } = ctx;

  const isRiver = !profile.wave;
  const sp = targetSpecies || rankedSpecies[0] || null;
  const analysis = buildLocalAnalysis(ctx);

  if (!q.trim()) {
    return { text: analysis.summary, source: 'local' };
  }
  if (/isca|camarao|artificial|jig|lambari|minhoca|massa|sardinha|lula|tatui/.test(q)) {
    const list = baits.slice(0, 3).map((b) => `• ${b.name} (${b.subtitle}): ${b.rigging}`).join('\n');
    return {
      text: `Para ${sp ? sp.name : profile.label} em ${place.name}, as melhores iscas hoje são:\n${list || '• Camarão fresco e isca artificial de meia-água.'}\n\nDica de trabalho: ${baits[0]?.retrieve || 'recolhimento cadenciado com pausas curtas.'}`,
      source: 'local',
    };
  }
  if (/linha|lider|anzol|equip|chumb|vara|montagem|rig/.test(q)) {
    const rigText = sp?.rig
      ? `Montagem sugerida para ${sp.name}: ${analysis.strategy.tackle}`
      : analysis.strategy.tackle;
    return {
      text: `${rigText}\n\n${analysis.strategy.windAdjustment}`,
      source: 'local',
    };
  }
  if (/risco|perigo|segur|trov|tempest|chuva|vento|rajad|onda/.test(q)) {
    const hazardText = row?.hazards?.length
      ? `⚠️ Alertas no horário: ${row.hazards.map((h) => `${h.label} — ${h.text}`).join(' ')}`
      : 'Não há sinal de risco crítico no horário atual.';
    const wSpeed = finite(row?.weather?.wind_speed_10m) ? `${format(row.weather.wind_speed_10m, 0)} km/h` : '—';
    const wGust = finite(row?.weather?.wind_gusts_10m) ? `${format(row.weather.wind_gusts_10m, 0)} km/h` : '—';
    const rain = finite(row?.weather?.precipitation_probability) ? `${format(row.weather.precipitation_probability, 0)}%` : '—';
    const wave = finite(row?.marine?.wave_height) ? `${format(row.marine.wave_height, 1)} m` : '—';
    return {
      text: `${hazardText}\n\nResumo agora em ${place.name}: vento ${wSpeed} (rajadas ${wGust}), chuva ${rain}${isRiver ? '' : `, ondas ${wave}`}. ${analysis.strategy.safety}`,
      source: 'local',
    };
  }
  if (/horario|janela|hora|quando|melhor dia|semana|7 dias/.test(q)) {
    const peaks = activity24h.peakWindows.length
      ? activity24h.peakWindows.map((w) => `${w.label} (média ${w.avgScore}%)`).join(' e ')
      : 'sem janela sólida definida para hoje';
    const weekBest = forecast?.best?.best
      ? `Nos próximos 7 dias, o destaque é ${forecast.best.date.slice(8, 10)}/${forecast.best.date.slice(5, 7)} (${forecast.best.best.from.slice(11)}–${forecast.best.best.end.slice(11)}, nota ${forecast.best.best.score}).`
      : '';
    return {
      text: `Melhores janelas previstas hoje em ${place.name}: ${peaks}. ${weekBest}`.trim(),
      source: 'local',
    };
  }
  if (/mare|enchente|vazante|preamar|baixa-mar|tabua/.test(q)) {
    if (isRiver) {
      return {
        text: `No modo Rio não aplicamos maré oceânica. ${finite(row?.river?.value) ? `A vazão regional estimada está em ${format(row.river.value, 0)} m³/s.` : 'Acompanhe chuva na bacia e nível local da água.'}`,
        source: 'local',
      };
    }
    const items = (forecast?.tide?.items || []).map((i) => `${minuteLabel(i.minute)} (${i.type === 'high' ? 'alta' : i.type === 'low' ? 'baixa' : 'extremo'} · ${format(i.value, 2)} m)`).join(', ');
    return {
      text: `Maré agora: ${row?.tide?.name || 'sem leitura'}${items ? `.\nExtremos do dia: ${items}` : ''}.\n${sp ? `Para ${sp.name}, ${sp.tips}` : analysis.strategy.tideWindow}`,
      source: 'local',
    };
  }
  if (/rio|vazao|barragem|agua doce/.test(q)) {
    const flow = finite(row?.river?.value) ? `${format(row.river.value, 0)} m³/s` : 'indisponível agora';
    return {
      text: `Vazão regional estimada (GloFAS): ${flow}. Verifique a cor da água e a chuva a montante — mudanças rápidas costumam diminuir a atividade em trechos rasos.`,
      source: 'local',
    };
  }
  if (/lua|sol|solunar|amanhec|entardec|noite/.test(q)) {
    const sky = forecast?.sky || {};
    const events = (sky.events || []).map((e) => `${e.major ? 'Maior' : 'Menor'} ${e.from}–${e.to}`).join(', ');
    return {
      text: `Sol: nascer ${sky.sunUp || '—'} · pôr ${sky.sunDown || '—'}.\nLua: ${sky.phase || '—'}${finite(sky.illumination) ? ` (${format(sky.illumination, 0)}%)` : ''}.\nJanelas solunares: ${events || 'nenhuma hoje'}.`,
      source: 'local',
    };
  }
  if (/especie|peixe|robalo|pampo|tucunare|corvina|dourado|xareu|garoupa|traira/.test(q)) {
    const list = rankedSpecies.slice(0, 4).map((s) => `• ${s.name} (${s.activityLevel}, ${s.activityScore}%): ${s.tips}`).join('\n');
    return {
      text: `Principais espécies em ${place.name} para ${profile.label}:\n${list || 'Selecione uma modalidade para ver o ranking.'}`,
      source: 'local',
    };
  }
  if (/ponto|onde|local|lugar|arremess|estrutura/.test(q)) {
    return {
      text: `Em ${place.name} (${profile.label}): ${analysis.strategy.castZones} Use o botão "Ver no mapa os melhores pontos" para explorar pontos próximos, favoritos e seus registros do Diário.`,
      source: 'local',
    };
  }

  return {
    text: `${analysis.summary}\n\nSe quiser aprofundar, pergunte sobre iscas, montagem/linha, maré, espécies ou riscos do dia.`,
    source: 'local',
  };
}

function buildContextPrompt(ctx = {}) {
  const place = ctx.place?.name || 'Local desconhecido';
  const profile = ctx.profile?.label || 'Praia';
  const row = ctx.row || {};
  const species = ctx.targetSpecies?.name || ctx.rankedSpecies?.[0]?.name || 'variadas';
  const baits = (ctx.baits || []).slice(0, 3).map((b) => b.name).join(', ') || 'camarão, isca artificial';
  const peaks = (ctx.activity24h?.peakWindows || []).map((w) => w.label).join(', ') || 'indefinidas';
  const tideItems = (ctx.forecast?.tide?.items || []).map((i) => `${minuteLabel(i.minute)} ${i.type === 'high' ? 'alta' : 'baixa'} ${format(i.value, 2)}m`).join('; ');
  return [
    `Local: ${place} | Modalidade: ${profile} | Espécie-alvo: ${species}`,
    `Pontuação: ${row.score ?? 'sem nota'}/100 | Vento: ${row.weather?.wind_speed_10m ?? '—'} km/h | Rajadas: ${row.weather?.wind_gusts_10m ?? '—'} km/h | Chuva: ${row.weather?.precipitation_probability ?? '—'}%`,
    `Mar: ondas ${row.marine?.wave_height ?? '—'} m, período ${row.marine?.wave_period ?? '—'} s | Maré: ${row.tide?.name || '—'} (${tideItems || 'sem extremos'})`,
    `Lua: ${ctx.forecast?.sky?.phase || '—'} | Solunar: ${row.lunar || '—'} | Janelas de pico: ${peaks}`,
    `Iscas sugeridas: ${baits}`,
    `Alertas: ${(row.hazards || []).map((h) => h.label).join(', ') || 'nenhum'}`,
  ].join('\n');
}

function extractInteractionText(payload) {
  if (!payload || typeof payload !== 'object') return '';
  if (typeof payload.output_text === 'string' && payload.output_text.trim()) {
    return payload.output_text.trim();
  }
  const steps = Array.isArray(payload.steps) ? payload.steps : [];
  const chunks = [];
  for (let i = steps.length - 1; i >= 0; i--) {
    const step = steps[i];
    if (step?.type !== 'model_output') {
      if (chunks.length) break;
      continue;
    }
    const content = Array.isArray(step.content) ? step.content : [];
    const stepText = content
      .filter((item) => item?.type === 'text' && typeof item.text === 'string')
      .map((item) => item.text)
      .join('');
    if (stepText) chunks.unshift(stepText);
  }
  return chunks.join('\n').trim();
}

export async function generateGeminiResponse({
  apiKey,
  model = DEFAULT_GEMINI_MODEL,
  prompt = '',
  mode = 'analysis',
  ctx = {},
  history = [],
  fetchImpl = globalThis.fetch,
  timeoutMs = 12000,
} = {}) {
  const localFallback = (fallbackReason) => {
    if (mode === 'chat') {
      const reply = answerLocalQuestion(prompt, ctx);
      return { text: reply.text, source: 'local', fallbackReason };
    }
    const analysis = buildLocalAnalysis(ctx);
    return { text: analysis.summary, analysis, source: 'local', fallbackReason };
  };

  const cleanKey = typeof apiKey === 'string' ? apiKey.trim() : '';
  if (!cleanKey) return localFallback('no-key');
  if (typeof fetchImpl !== 'function') return localFallback('no-fetch');

  const safeModel = typeof model === 'string' && /^[a-zA-Z0-9._-]+$/.test(model.trim())
    ? model.trim()
    : DEFAULT_GEMINI_MODEL;

  const systemInstruction = 'Você é a Pesca IA do aplicativo brasileiro Maré de Linha. Responda sempre em português do Brasil, de forma objetiva, prática e segura (no máximo 2 parágrafos curtos). Nunca invente dados meteorológicos ou espécies de água doce em mar aberto. Reforce segurança em caso de trovoadas, ondas altas ou vento forte.';
  const recentHistory = Array.isArray(history)
    ? history.slice(-4).map((m) => `${m.role === 'user' ? 'Pescador' : 'Pesca IA'}: ${String(m.text || '').slice(0, 300)}`).join('\n')
    : '';
  const taskLine = mode === 'chat'
    ? `Pergunta do pescador: ${String(prompt || '').trim()}`
    : 'Faça uma análise inteligente concisa para o dia de pesca com base nos dados abaixo, citando horários, maré, espécie-alvo e iscas.';
  const input = [
    'Dados reais do aplicativo:',
    buildContextPrompt(ctx),
    recentHistory ? `Contexto recente:\n${recentHistory}` : '',
    taskLine,
  ].filter(Boolean).join('\n\n');

  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), timeoutMs);
  try {
    const response = await fetchImpl('https://generativelanguage.googleapis.com/v1/interactions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': cleanKey,
      },
      body: JSON.stringify({
        model: safeModel,
        system_instruction: systemInstruction,
        input,
        store: false,
      }),
      signal: abort.signal,
    });
    if (!response?.ok) {
      return localFallback(`http-${response?.status ?? 'error'}`);
    }
    const payload = await response.json();
    const text = extractInteractionText(payload);
    if (!text) return localFallback('empty-response');
    return { text, source: 'gemini' };
  } catch (err) {
    return localFallback(err?.name === 'AbortError' ? 'timeout' : 'network-error');
  } finally {
    clearTimeout(timer);
  }
}
