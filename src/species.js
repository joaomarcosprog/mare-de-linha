const ALL_REGIONS = ['norte', 'nordeste', 'sudeste', 'sul'];
const SALT_PROFILES = ['beach', 'offshore', 'rocks', 'mangrove', 'estuary', 'boat'];

export const BAITS_CATALOG = [
  {
    id: 'camarao',
    name: 'Camarão',
    subtitle: 'Natural · fresco/vivo',
    kind: 'natural',
    img: 'static/baits/camarao.svg',
    profiles: ['beach', 'rocks', 'mangrove', 'estuary', 'boat'],
    water: ['salt', 'brackish'],
    rigging: 'Anzol maruseigo ou circle hook 1/0–3/0 fisgado pela cauda ou cabeça (sem perfurar o saco vital).',
    retrieve: 'Deixar trabalhar na corrente ou com recolhimento lento e pequenos toques no fundo.',
  },
  {
    id: 'isca-artificial',
    name: 'Isca Artificial',
    subtitle: 'Meia-água / plug',
    kind: 'artificial',
    img: 'static/baits/isca-artificial.svg',
    profiles: ['beach', 'rocks', 'estuary', 'mangrove', 'boat', 'river', 'offshore'],
    water: ['salt', 'brackish', 'fresh'],
    rigging: 'Split ring reforçado + líder de fluorcarbono 0,35–0,55 mm com nó rápido.',
    retrieve: 'Toques curtos de ponta de vara (twitching) intercalados com pausas de 1–2 segundos.',
  },
  {
    id: 'jig-soft',
    name: 'Jig Soft',
    subtitle: 'Camarão/shad silicone',
    kind: 'artificial',
    img: 'static/baits/jig-soft.svg',
    profiles: ['beach', 'rocks', 'estuary', 'mangrove', 'boat', 'river'],
    water: ['salt', 'brackish', 'fresh'],
    rigging: 'Jighead 5–20 g ajustado à profundidade e força da correnteza.',
    retrieve: 'Trabalho em dente-de-serra junto ao fundo ou próximo às pedras e galhadas.',
  },
  {
    id: 'metal-jig',
    name: 'Metal Jig',
    subtitle: 'Micro / casting 15–60 g',
    kind: 'artificial',
    img: 'static/baits/metal-jig.svg',
    profiles: ['offshore', 'boat', 'rocks', 'beach'],
    water: ['salt'],
    rigging: 'Assist hook com kevlar na argola superior + líder de fluorcarbono 0,45–0,65 mm.',
    retrieve: 'Deixar afundar até a meia-água/fundo e recolher com arrancadas rítmicas.',
  },
  {
    id: 'tatui',
    name: 'Tatuí',
    subtitle: 'Natural · arrebentação',
    kind: 'natural',
    img: 'static/baits/tatui.svg',
    profiles: ['beach'],
    water: ['salt'],
    rigging: 'Anzol maruseigo nº 10–14 em chicote de praia com duas pernadas.',
    retrieve: 'Isca estática na beira da vala; conferir e renovar a cada 10–15 minutos.',
  },
  {
    id: 'sardinha',
    name: 'Sardinha',
    subtitle: 'Natural · posta ou inteira',
    kind: 'natural',
    img: 'static/baits/sardinha.svg',
    profiles: ['beach', 'rocks', 'offshore', 'boat'],
    water: ['salt'],
    rigging: 'Enrolar bem com elastricot em anzol 1/0–4/0 para segurar no arremesso.',
    retrieve: 'Espera na arrebentação, pedra ou pesca fundeada com chumbada pirâmide.',
  },
  {
    id: 'lula',
    name: 'Lula',
    subtitle: 'Natural · tiras firmes',
    kind: 'natural',
    img: 'static/baits/lula.svg',
    profiles: ['beach', 'rocks', 'offshore', 'boat'],
    water: ['salt'],
    rigging: 'Tiras em formato de seta com anzol 2/0–4/0 e elastricot leve na ponta.',
    retrieve: 'Espera no fundo em canais de areia ou encostas de pedra à noite.',
  },
  {
    id: 'lambari',
    name: 'Lambari',
    subtitle: 'Natural · isca viva/pedaço',
    kind: 'natural',
    img: 'static/baits/lambari.svg',
    profiles: ['river'],
    water: ['fresh'],
    rigging: 'Anzol nº 2–2/0 fisgado pelo dorso (viva) ou na cabeça em água corrente.',
    retrieve: 'Deriva natural em poços, bocas de corredeira e encontro de águas.',
  },
  {
    id: 'minhoca',
    name: 'Minhoca',
    subtitle: 'Natural · minhocuçu/comum',
    kind: 'natural',
    img: 'static/baits/minhoca.svg',
    profiles: ['river'],
    water: ['fresh'],
    rigging: 'Anzol chinu ou maruseigo nº 4–10 preenchendo toda a haste.',
    retrieve: 'Espera calma em margens sombreadas, barrancos e fundos de lama.',
  },
  {
    id: 'massa-milho',
    name: 'Massa / Milho',
    subtitle: 'Natural · farináceos',
    kind: 'natural',
    img: 'static/baits/massa-milho.svg',
    profiles: ['river'],
    water: ['fresh'],
    rigging: 'Anzol chinu nº 5–8 com mola leve ou 2–3 grãos de milho cozido.',
    retrieve: 'Pesca de espera com chumbada leve ou boia de arremesso em água calma.',
  },
];

export const BAITS_BY_ID = Object.fromEntries(BAITS_CATALOG.map((bait) => [bait.id, bait]));

export const SPECIES_CATALOG = [
  {
    id: 'robalo',
    name: 'Robalo',
    scientific: 'Centropomus spp.',
    water: 'brackish',
    regions: ALL_REGIONS,
    profiles: ['beach', 'rocks', 'estuary', 'mangrove', 'boat'],
    img: 'static/species/robalo.svg',
    habitat: 'Desembocaduras, estuários, manguezais, pedras e beiras de canal.',
    preferredTide: 'moving',
    preferredLight: 'transition',
    tempRange: [22, 29],
    baits: ['camarao', 'jig-soft', 'isca-artificial'],
    rig: { line: 'Multifilamento 15–20 lb', leader: 'Fluorcarbono 0,40 mm', hook: 'Jighead 7–14 g / 2/0', sinker: 'Opcional 10–30 g' },
    tips: 'Ataca melhor com água em movimento perto de estruturas e sombras.',
  },
  {
    id: 'pampo',
    name: 'Pampo',
    scientific: 'Trachinotus carolinus',
    water: 'salt',
    regions: ALL_REGIONS,
    profiles: ['beach'],
    img: 'static/species/pampo.svg',
    habitat: 'Canaletas e arrebentação rasa de praias de areia limpa.',
    preferredTide: 'rising',
    preferredLight: 'day',
    tempRange: [21, 28],
    baits: ['tatui', 'camarao', 'lula'],
    rig: { line: 'Monofilamento 0,25–0,30 mm', leader: 'Fluorcarbono 0,30 mm', hook: 'Maruseigo nº 10–14', sinker: 'Pirâmide 60–100 g' },
    tips: 'Arremesse nas valas logo após a primeira espuma; procure água com cor mais leitosa.',
  },
  {
    id: 'betara',
    name: 'Betara',
    scientific: 'Menticirrhus spp.',
    water: 'salt',
    regions: ALL_REGIONS,
    profiles: ['beach'],
    img: 'static/species/betara.svg',
    habitat: 'Fundo arenoso bem próximo à rebentação das ondas.',
    preferredTide: 'moving',
    preferredLight: 'day',
    tempRange: [20, 27],
    baits: ['tatui', 'camarao', 'sardinha'],
    rig: { line: 'Monofilamento 0,25–0,30 mm', leader: 'Nylon 0,30 mm', hook: 'Maruseigo nº 10–12', sinker: 'Bolinha ou pirâmide 50–90 g' },
    tips: 'Costuma comer rente ao fundo na primeira vala; evite arremessar longe demais.',
  },
  {
    id: 'corvina',
    name: 'Corvina',
    scientific: 'Micropogonias furnieri',
    water: 'brackish',
    regions: ['nordeste', 'sudeste', 'sul'],
    profiles: ['beach', 'estuary', 'boat'],
    img: 'static/species/corvina.svg',
    habitat: 'Fundos de areia e lama em praias, canais fundos e baías.',
    preferredTide: 'moving',
    preferredLight: 'night',
    tempRange: [19, 27],
    baits: ['camarao', 'sardinha', 'lula'],
    rig: { line: 'Multifilamento 20 lb', leader: 'Fluorcarbono 0,40 mm', hook: 'Maruseigo nº 14–16', sinker: 'Chumbada 60–120 g' },
    tips: 'Rende bem no entardecer, noite e dias de água mais turva.',
  },
  {
    id: 'bagre',
    name: 'Bagre-marinho',
    scientific: 'Genidens / Sciades spp.',
    water: 'brackish',
    regions: ALL_REGIONS,
    profiles: ['beach', 'estuary', 'mangrove', 'boat'],
    img: 'static/species/bagre.svg',
    habitat: 'Fundos lodosos e valas profundas em estuários e praias calmas.',
    preferredTide: 'falling',
    preferredLight: 'night',
    tempRange: [21, 29],
    baits: ['sardinha', 'camarao', 'lula'],
    rig: { line: 'Monofilamento 0,35 mm', leader: 'Fluorcarbono 0,45 mm', hook: 'Circle hook 2/0–4/0', sinker: 'Chumbada 70–120 g' },
    tips: 'Cuidado ao manusear os espinhos dorsais e peitorais ao soltar do anzol.',
  },
  {
    id: 'barracuda',
    name: 'Barracuda',
    scientific: 'Sphyraena barracuda',
    water: 'salt',
    regions: ['norte', 'nordeste', 'sudeste'],
    profiles: ['beach', 'rocks', 'offshore', 'boat'],
    img: 'static/species/barracuda.svg',
    habitat: 'Costões, piers, ilhas e canais de água limpa perto da superfície.',
    preferredTide: 'rising',
    preferredLight: 'transition',
    tempRange: [23, 30],
    baits: ['isca-artificial', 'metal-jig', 'sardinha'],
    rig: { line: 'Multifilamento 25–30 lb', leader: 'Fluorcarbono 0,60 mm ou aço', hook: 'Garateia reforçada 2/0', sinker: 'Sem chumbo' },
    tips: 'Recolhimento rápido e errático próximo à superfície provoca ataques explosivos.',
  },
  {
    id: 'xareu',
    name: 'Xaréu',
    scientific: 'Caranx hippos / latus',
    water: 'salt',
    regions: ALL_REGIONS,
    profiles: ['beach', 'rocks', 'offshore', 'boat', 'estuary'],
    img: 'static/species/xareu.svg',
    habitat: 'Costões batidos, bocas de barra, recifes e cardumes na arrebentação.',
    preferredTide: 'rising',
    preferredLight: 'transition',
    tempRange: [22, 29],
    baits: ['isca-artificial', 'metal-jig', 'sardinha'],
    rig: { line: 'Multifilamento 30 lb', leader: 'Fluorcarbono 0,55–0,62 mm', hook: 'Anzol / assist 3/0–5/0', sinker: 'Sem chumbo ou jig 30 g' },
    tips: 'Ajuste o freio com folga moderada; a primeira corrida costuma ser longa e forte.',
  },
  {
    id: 'garoupa',
    name: 'Garoupa',
    scientific: 'Epinephelus marginatus / spp.',
    water: 'salt',
    regions: ['nordeste', 'sudeste', 'sul'],
    profiles: ['rocks', 'offshore', 'boat'],
    img: 'static/species/garoupa.svg',
    habitat: 'Fendas de costões rochosos, parcéis e lajes submersas.',
    preferredTide: 'slack',
    preferredLight: 'day',
    tempRange: [20, 27],
    baits: ['jig-soft', 'lula', 'sardinha'],
    rig: { line: 'Multifilamento 30–40 lb', leader: 'Fluorcarbono 0,62–0,70 mm', hook: 'Jighead 20–40 g / 4/0', sinker: 'Chumbada oliva 30–80 g' },
    tips: 'Ao fisgar, tire o peixe rapidamente da toca para evitar que corte a linha nas pedras.',
  },
  {
    id: 'dourado-mar',
    name: 'Dourado-do-mar',
    scientific: 'Coryphaena hippurus',
    water: 'salt',
    regions: ['nordeste', 'sudeste', 'sul'],
    profiles: ['offshore', 'boat'],
    img: 'static/species/dourado-mar.svg',
    habitat: 'Águas azuis abertas, correntes quentes e objetos flutuantes.',
    preferredTide: 'any',
    preferredLight: 'day',
    tempRange: [23, 30],
    baits: ['isca-artificial', 'sardinha', 'metal-jig'],
    rig: { line: 'Multifilamento 30–40 lb', leader: 'Fluorcarbono 0,60 mm', hook: 'Assist / garateia 4/0–6/0', sinker: 'Sem chumbo' },
    tips: 'Procure linhas de correnteza, sargaços ou aves mergulhando em alto-mar.',
  },
  {
    id: 'cavala',
    name: 'Cavala',
    scientific: 'Scomberomorus cavalla',
    water: 'salt',
    regions: ['norte', 'nordeste', 'sudeste'],
    profiles: ['offshore', 'boat', 'rocks'],
    img: 'static/species/cavala.svg',
    habitat: 'Canais externos, lajes e bordas de plataforma em água clara.',
    preferredTide: 'moving',
    preferredLight: 'transition',
    tempRange: [23, 29],
    baits: ['metal-jig', 'sardinha', 'isca-artificial'],
    rig: { line: 'Multifilamento 30 lb', leader: 'Aço flexível 30–40 lb', hook: 'Garateia / assist 3/0–5/0', sinker: 'Jig 30–60 g' },
    tips: 'Use empate de aço curto por conta da dentição afiada; recolha em alta velocidade.',
  },
  {
    id: 'enchova',
    name: 'Enchova',
    scientific: 'Pomatomus saltatrix',
    water: 'salt',
    regions: ['sudeste', 'sul'],
    profiles: ['rocks', 'beach', 'offshore', 'boat'],
    img: 'static/species/enchova.svg',
    habitat: 'Espuma de costões, arrebentação mais forte e cardumes próximos à costa.',
    preferredTide: 'rising',
    preferredLight: 'transition',
    tempRange: [17, 24],
    baits: ['sardinha', 'isca-artificial', 'metal-jig'],
    rig: { line: 'Multifilamento 25 lb', leader: 'Aço fino ou fluoro 0,60 mm', hook: 'Anzol 3/0–5/0', sinker: 'Opcional 30–80 g' },
    tips: 'Mais ativa em mar mexido e águas mais frescas, especialmente no amanhecer.',
  },
  {
    id: 'carapeba',
    name: 'Carapeba',
    scientific: 'Diapterus rhombeus',
    water: 'brackish',
    regions: ALL_REGIONS,
    profiles: ['mangrove', 'estuary', 'beach'],
    img: 'static/species/carapeba.svg',
    habitat: 'Raízes de mangue, canais rasos e praias protegidas de baía.',
    preferredTide: 'rising',
    preferredLight: 'day',
    tempRange: [22, 30],
    baits: ['camarao', 'jig-soft', 'lula'],
    rig: { line: 'Monofilamento 0,20–0,25 mm', leader: 'Fluorcarbono 0,25 mm', hook: 'Chinu nº 4–7', sinker: 'Chumbada leve 10–25 g' },
    tips: 'Iscas pequenas e sensibilidade na ponta da vara aumentam muito o índice de fisgada.',
  },
  // Freshwater river species (strictly excluded from coastal saltwater profiles)
  {
    id: 'tucunare',
    name: 'Tucunaré',
    scientific: 'Cichla spp.',
    water: 'fresh',
    regions: ['norte', 'nordeste', 'sudeste', 'sul'],
    profiles: ['river'],
    img: 'static/species/tucunare.svg',
    habitat: 'Margens com galhadas, estruturas, ilhas e remansos de água limpa.',
    preferredTide: 'any',
    preferredLight: 'day',
    tempRange: [24, 31],
    baits: ['isca-artificial', 'jig-soft', 'lambari'],
    rig: { line: 'Multifilamento 20–30 lb', leader: 'Fluorcarbono 0,40–0,50 mm', hook: 'Garateia reforçada nº 4–2', sinker: 'Sem chumbo' },
    tips: 'Acompanhe a claridade da água e prefira arremessos precisos junto às estruturas.',
  },
  {
    id: 'traira',
    name: 'Traíra',
    scientific: 'Hoplias malabaricus',
    water: 'fresh',
    regions: ALL_REGIONS,
    profiles: ['river'],
    img: 'static/species/traira.svg',
    habitat: 'Vegetação aquática, aguapés, margens rasas e poços calmos.',
    preferredTide: 'any',
    preferredLight: 'transition',
    tempRange: [20, 30],
    baits: ['isca-artificial', 'lambari', 'minhoca'],
    rig: { line: 'Multifilamento 30 lb', leader: 'Empate aço 20 lb', hook: 'Offset anti-enrosco 3/0–5/0', sinker: 'Sem chumbo' },
    tips: 'Faça pausas longas após cair na água; o ataque geralmente vem parado ou no início do toque.',
  },
  {
    id: 'dourado-rio',
    name: 'Dourado',
    scientific: 'Salminus brasiliensis / franciscanus',
    water: 'fresh',
    regions: ['nordeste', 'sudeste', 'sul'],
    profiles: ['river'],
    img: 'static/species/dourado-rio.svg',
    habitat: 'Corredeiras, bocas de barra, pilares e trechos de corrente oxigenada.',
    preferredTide: 'any',
    preferredLight: 'transition',
    tempRange: [21, 29],
    baits: ['lambari', 'isca-artificial', 'jig-soft'],
    rig: { line: 'Multifilamento 30 lb', leader: 'Empate aço 30–40 lb', hook: 'Anzol 4/0–6/0', sinker: 'Chumbada deslizante 20–50 g' },
    tips: 'Durante os saltos, abaixe a ponta da vara para manter tensão constante na linha.',
  },
  {
    id: 'tambaqui',
    name: 'Tambaqui',
    scientific: 'Colossoma macropomum',
    water: 'fresh',
    regions: ['norte', 'nordeste', 'sudeste'],
    profiles: ['river'],
    img: 'static/species/tambaqui.svg',
    habitat: 'Poços calmos, lagos marginais e rios com árvores frutíferas na margem.',
    preferredTide: 'any',
    preferredLight: 'day',
    tempRange: [24, 31],
    baits: ['massa-milho', 'minhoca', 'lambari'],
    rig: { line: 'Monofilamento 0,35–0,40 mm', leader: 'Fluorcarbono 0,45 mm', hook: 'Chinu nº 7–9', sinker: 'Chumbada leve ou boia' },
    tips: 'Em rios amazônicos e bacias quentes, procure remansos sob galhos e margens sombreadas.',
  },
  {
    id: 'pintado',
    name: 'Pintado / Surubim',
    scientific: 'Pseudoplatystoma spp.',
    water: 'fresh',
    regions: ['norte', 'nordeste', 'sudeste', 'sul'],
    profiles: ['river'],
    img: 'static/species/pintado.svg',
    habitat: 'Canais profundos, poços de curva de rio e encontros de água.',
    preferredTide: 'any',
    preferredLight: 'night',
    tempRange: [22, 30],
    baits: ['lambari', 'minhoca', 'jig-soft'],
    rig: { line: 'Multifilamento 40–50 lb', leader: 'Fluorcarbono 0,60–0,70 mm', hook: 'Circle hook 5/0–8/0', sinker: 'Chumbada 40–100 g' },
    tips: 'Excelente no anoitecer e madrugada; espere o peixe correr antes de firmar a fisgada.',
  },
  {
    id: 'tilapia',
    name: 'Tilápia',
    scientific: 'Oreochromis niloticus',
    water: 'fresh',
    regions: ALL_REGIONS,
    profiles: ['river'],
    img: 'static/species/tilapia.svg',
    habitat: 'Margens rasas, represas, canais lentos e áreas com vegetação.',
    preferredTide: 'any',
    preferredLight: 'day',
    tempRange: [20, 30],
    baits: ['massa-milho', 'minhoca', 'jig-soft'],
    rig: { line: 'Monofilamento 0,18–0,22 mm', leader: 'Fluorcarbono 0,20 mm', hook: 'Chinu nº 2–5', sinker: 'Chumbada arroz 2–5 g' },
    tips: 'Use material bem leve e faça pequena ceva de milho para atrair o cardume.',
  },
];

export const SPECIES_BY_ID = Object.fromEntries(SPECIES_CATALOG.map((sp) => [sp.id, sp]));

export function classifyBrazilRegion(lat, lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return 'nordeste';
  if (lat > -5.5 && lon < -45.5) return 'norte';
  if (lat > -18.5 && lon >= -46) return 'nordeste';
  if (lat > -25.0) return 'sudeste';
  return 'sul';
}

const isCoastalProfile = (profileId) => SALT_PROFILES.includes(profileId);

function scoreSpeciesActivity(species, { region, profileId, row, forecast }) {
  let score = 56;

  if (species.regions.includes(region)) score += 12;
  else score -= 18;

  if (species.profiles.includes(profileId)) score += 10;
  else score -= 10;

  if (Number.isFinite(row?.score)) {
    score += Math.round((row.score - 65) * 0.36);
  }

  const tideName = row?.tide?.name || '';
  const tideRate = Math.abs(row?.tide?.change || 0);
  if (species.preferredTide === 'rising') {
    score += tideName === 'Enchendo' ? 9 : tideName === 'Vazando' ? -2 : -1;
  } else if (species.preferredTide === 'falling') {
    score += tideName === 'Vazando' ? 9 : tideName === 'Enchendo' ? 1 : -1;
  } else if (species.preferredTide === 'moving') {
    score += tideRate >= 0.055 ? 8 : -2;
  } else if (species.preferredTide === 'slack') {
    score += tideRate < 0.055 ? 8 : -2;
  } else {
    score += 3;
  }

  const lighting = row?.lighting || '';
  if (species.preferredLight === 'transition') {
    score += lighting === 'Luz de transição' ? 8 : lighting === 'Com luz do dia' ? 2 : 0;
  } else if (species.preferredLight === 'day') {
    score += lighting === 'Com luz do dia' ? 6 : lighting === 'Luz de transição' ? 4 : -4;
  } else if (species.preferredLight === 'night') {
    score += lighting === 'À noite' ? 8 : lighting === 'Luz de transição' ? 5 : -2;
  }

  const waterTemp = row?.marine?.sea_surface_temperature;
  if (species.water !== 'fresh' && Number.isFinite(waterTemp)) {
    const [minT, maxT] = species.tempRange;
    if (waterTemp >= minT && waterTemp <= maxT) score += 5;
    else score -= 6;
  }

  if (row?.lunar === 'Janela maior') score += 5;
  else if (row?.lunar === 'Janela menor') score += 3;

  if (row?.hazards?.length) score -= 14;
  if (forecast?.profile?.longSwell && species.id === 'garoupa') score -= 4;

  const clamped = Math.max(28, Math.min(96, Math.round(score)));
  const activityLevel = clamped >= 76 ? 'Alta' : clamped >= 58 ? 'Boa' : 'Média';
  const signalBars = clamped >= 80 ? 4 : clamped >= 66 ? 3 : clamped >= 50 ? 2 : 1;
  return { ...species, activityScore: clamped, activityLevel, signalBars };
}

export function getSpeciesForContext({ place, profileId = 'beach', row = null, forecast = null, limit = 4 } = {}) {
  const region = classifyBrazilRegion(place?.lat, place?.lon);
  const wantFresh = profileId === 'river';
  const pool = SPECIES_CATALOG.filter((sp) => {
    if (wantFresh) return sp.water === 'fresh';
    return sp.water === 'salt' || sp.water === 'brackish';
  });

  const profileMatched = pool.filter((sp) => sp.profiles.includes(profileId));
  const candidates = profileMatched.length >= Math.min(limit, pool.length) ? profileMatched : pool;

  const ranked = candidates
    .map((sp) => scoreSpeciesActivity(sp, { region, profileId, row, forecast }))
    .sort((a, b) => b.activityScore - a.activityScore || a.name.localeCompare(b.name, 'pt-BR'));

  return Number.isFinite(limit) && limit > 0 ? ranked.slice(0, limit) : ranked;
}

export function getBaitsForContext({ profileId = 'beach', speciesId = null, rankedSpecies = [], row = null, limit = 3 } = {}) {
  const wantFresh = profileId === 'river';
  const allowedWater = wantFresh ? 'fresh' : 'salt';
  const target = speciesId ? SPECIES_BY_ID[speciesId] : null;
  const effectiveTarget = target && (wantFresh ? target.water === 'fresh' : target.water !== 'fresh')
    ? target
    : null;

  const scores = new Map();
  const bump = (id, delta, reason) => {
    const bait = BAITS_BY_ID[id];
    if (!bait) return;
    if (wantFresh && !bait.water.includes('fresh')) return;
    if (!wantFresh && !bait.water.includes('salt') && !bait.water.includes('brackish')) return;
    const prev = scores.get(id) || { bait, score: 0, reason: '' };
    prev.score += delta;
    if (reason && !prev.reason) prev.reason = reason;
    scores.set(id, prev);
  };

  for (const bait of BAITS_CATALOG) {
    if (!bait.water.includes(allowedWater) && !(allowedWater === 'salt' && bait.water.includes('brackish'))) continue;
    if (bait.profiles.includes(profileId)) bump(bait.id, 30, `Indicada para ${wantFresh ? 'água doce' : 'a modalidade atual'}.`);
    else bump(bait.id, 8, '');
  }

  if (effectiveTarget) {
    effectiveTarget.baits.forEach((id, idx) => {
      bump(id, 45 - idx * 10, `Preferida para ${effectiveTarget.name}.`);
    });
  } else {
    rankedSpecies.slice(0, 3).forEach((sp, sIdx) => {
      (sp.baits || []).forEach((id, bIdx) => {
        bump(id, Math.max(4, 24 - sIdx * 6 - bIdx * 4), `Boa opção para ${sp.name}.`);
      });
    });
  }

  const windSpeed = row?.weather?.wind_speed_10m;
  const waveHeight = row?.marine?.wave_height;
  if (!wantFresh && Number.isFinite(windSpeed) && windSpeed >= 22) {
    bump('metal-jig', 10, 'Mantém alcance mesmo com vento mais forte.');
    bump('tatui', 6, 'Boa firmeza no fundo com vento.');
  }
  if (!wantFresh && Number.isFinite(waveHeight) && waveHeight >= 1.1) {
    bump('sardinha', 8, 'Cheiro forte ajuda em água mais batida.');
    bump('lula', 8, 'Segura bem no anzol em arrebentação forte.');
  }
  if (row?.lighting === 'À noite') {
    bump('camarao', 7, 'Natural se destaca em baixa luz.');
    bump('lula', 7, 'Muito eficiente em pescarias noturnas.');
  }

  const ranked = [...scores.values()]
    .sort((a, b) => b.score - a.score || a.bait.name.localeCompare(b.bait.name, 'pt-BR'))
    .map(({ bait, score, reason }) => ({
      ...bait,
      matchScore: Math.min(99, score),
      reason: reason || (isCoastalProfile(profileId) ? 'Boa adaptação costeira.' : 'Boa opção para o rio.'),
    }));

  return Number.isFinite(limit) && limit > 0 ? ranked.slice(0, limit) : ranked;
}
