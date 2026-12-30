// ════════════════════════════════════════════════════════════════════════════════════════
// EQUIPAMENTOS CRIADOS NO REGISTRO DO MUNDO — conversão para a Forja e melhorias
// Módulo puro, sem dependência de catálogo de materiais (o material é passado por quem chama).
// Nenhum valor aqui é regra oficial: as melhorias por material são provisórias e configuráveis.
// ═══════════════════════════════════════════════════════════════════════════════════════

export const TIPOS_PERSONALIZAVEIS = [
  'arma', 'armadura', 'acessorio',
  'cajado', 'varinha', 'grimorio', 'orbe', 'catalisador',
];

export const SUBCATEGORIAS_ARMA = ['lâmina', 'impacto', 'fogo'];

export const RARIDADES_EQUIPAMENTO = ['comum', 'incomum', 'rara', 'epica', 'lendaria'];

export const CATEGORIAS_MATERIAL_MELHORIA = ['minerio', 'metal', 'especial', 'magico'];

export const ATRIBUTOS_MELHORIA = ['forca', 'inteligencia', 'resistencia', 'destreza', 'reflexos'];

// Padrão provisório quando a criação não define regra para o material usado.
// Cada categoria de material tende a um atributo; o jogador pode sobrescrever
// por material específico no Registro do Mundo.
export const MELHORIA_PADRAO_POR_CATEGORIA_MATERIAL = {
  minerio: { forca: 1 },
  metal: { resistencia: 1 },
  especial: { destreza: 1 },
  magico: { inteligencia: 1 },
};

const clamp = (valor, min, max, fallback) => {
  const numero = Number(valor);
  if (!Number.isFinite(numero)) return fallback;
  return Math.max(min, Math.min(max, numero));
};

function objetoSimples(valor) {
  return valor && typeof valor === 'object' && !Array.isArray(valor) ? valor : null;
}

function mapaAtributosLimitado(valor, min = -3, max = 3) {
  const entrada = objetoSimples(valor) || {};
  const saida = {};
  for (const attr of ATRIBUTOS_MELHORIA) {
    if (entrada[attr] == null || entrada[attr] === '') continue;
    const numero = Number(entrada[attr]);
    if (!Number.isFinite(numero)) continue;
    const limitado = Math.round(clamp(numero, min, max, 0));
    if (limitado !== 0) saida[attr] = limitado;
  }
  return saida;
}

export function ehChaveMaterialValida(chave, idsMateriais = []) {
  return chave === 'padrao'
    || CATEGORIAS_MATERIAL_MELHORIA.includes(chave)
    || (Array.isArray(idsMateriais) && idsMateriais.includes(chave));
}

/**
 * Normaliza as regras de melhoria por material.
 * Aceita objeto `{ [idOuCategoria]: { atributo: valor } }` (formato salvo) ou
 * lista `[{ material, atributo, valor }]` (formato do formulário).
 * Valores: 1 a 3 por nível de melhoria; chaves inválidas são descartadas.
 */
function numeroOpcional(valor, min, max) {
  if (valor == null || valor === '') return undefined;
  const numero = Number(valor);
  if (!Number.isFinite(numero)) return undefined;
  return Math.round(clamp(numero, min, max, min) * 100) / 100;
}

function extrairConfigMelhoria(mapa = {}) {
  const cfg = {};
  const custoBase = numeroOpcional(mapa.custoBase ?? mapa.custo_base, 1, 999999);
  const custoMult = numeroOpcional(mapa.custoMult ?? mapa.custo_mult, 1, 10);
  const nivelMax = numeroOpcional(mapa.nivelMax ?? mapa.nivel_max, 1, 100);
  if (custoBase != null) cfg.custoBase = Math.round(custoBase);
  if (custoMult != null) cfg.custoMult = Math.round(custoMult * 100) / 100;
  if (nivelMax != null) cfg.nivelMax = Math.round(nivelMax);
  return cfg;
}

export function normalizarRegrasMelhoria(entrada, idsMateriais = []) {
  const saida = {};
  let itens = [];

  if (Array.isArray(entrada)) {
    itens = entrada.map((r) => ({
      material: String(r?.material || '').trim(),
      atributo: String(r?.atributo || '').trim(),
      valor: Number(r?.valor),
      custoBase: r?.custoBase ?? r?.custo_base,
      custoMult: r?.custoMult ?? r?.custo_mult,
      nivelMax: r?.nivelMax ?? r?.nivel_max,
    }));
  } else if (objetoSimples(entrada)) {
    itens = Object.entries(entrada).flatMap(([material, regra]) => {
      const mapa = objetoSimples(regra);
      if (!mapa) return [];
      const attrs = objetoSimples(mapa.atributos) || mapa;
      const cfg = extrairConfigMelhoria(mapa);
      return Object.entries(attrs)
        .filter(([atributo]) => ATRIBUTOS_MELHORIA.includes(atributo))
        .map(([atributo, valor]) => ({ material, atributo, valor, ...cfg }));
    });
  }

  for (const item of itens) {
    if (!ehChaveMaterialValida(item.material, idsMateriais)) continue;
    if (!ATRIBUTOS_MELHORIA.includes(item.atributo)) continue;
    if (!Number.isFinite(item.valor) || item.valor < 1) continue;
    const valor = Math.round(clamp(item.valor, 1, 3, 1));
    if (!saida[item.material]) saida[item.material] = {};
    saida[item.material][item.atributo] = valor;
    Object.assign(saida[item.material], extrairConfigMelhoria(item));
    if (Object.keys(saida).length >= 40) break;
  }
  return saida;
}

export function regrasMelhoriaParaLista(regras) {
  const entrada = objetoSimples(regras) || {};
  const lista = [];
  for (const [material, regra] of Object.entries(entrada)) {
    const mapa = objetoSimples(regra);
    if (!mapa) continue;
    const cfg = extrairConfigMelhoria(mapa);
    for (const [atributo, valor] of Object.entries(mapa)) {
      if (!ATRIBUTOS_MELHORIA.includes(atributo)) continue;
      lista.push({ material, atributo, valor: Number(valor) || 1, ...cfg });
    }
  }
  return lista;
}

export function listaParaRegrasMelhoria(lista, idsMateriais = []) {
  return normalizarRegrasMelhoria(lista, idsMateriais);
}

/**
 * Converte uma linha de `custom_equipment` (banco ou offline) no formato usado
 * pelo catálogo da Forja (`EQUIPAMENTOS`). Os efeitos dos materiais continuam
 * sendo calculados pelas regras já aprovadas em `materialRules.js`.
 */
export function customEquipmentParaDef(row, idsMateriais = []) {
  if (!row) return null;
  const id = String(row.id || '').trim();
  const nome = String(row.nome || '').trim().slice(0, 80);
  if (!id || !nome) return null;

  const tipo = TIPOS_PERSONALIZAVEIS.includes(row.tipo) ? row.tipo : 'arma';
  const subcategoria = tipo === 'arma'
    ? (SUBCATEGORIAS_ARMA.includes(row.subcategoria) ? row.subcategoria : 'lâmina')
    : null;
  const raridade = RARIDADES_EQUIPAMENTO.includes(row.raridade) ? row.raridade : 'comum';
  const bonus = mapaAtributosLimitado(row.bonus);
  const penalidade = mapaAtributosLimitado(row.penalidade);
  const maleficio = String(row.maleficio || '').trim().slice(0, 200);
  const descricao = String(row.descricao || '').trim().slice(0, 500);

  return {
    id,
    nome,
    tipo,
    ...(subcategoria ? { subcategoria } : {}),
    raridade,
    peso: clamp(row.peso, 0.1, 100, 1),
    precoBase: Math.round(clamp(row.preco_base ?? row.precoBase, 0, 1e6, 0)),
    slots: Math.round(clamp(row.slots, 0, 10, 0)),
    bonus,
    penalidade,
    ...(tipo === 'arma' ? { danoBase: Math.round(clamp(row.dano_base ?? row.danoBase, 1, 30, 6)) } : {}),
    ...(tipo === 'armadura' ? { defesa: Math.round(clamp(row.defesa, 1, 20, 4)) } : {}),
    descricao: [descricao, maleficio ? `Malefício: ${maleficio}` : ''].filter(Boolean).join(' — '),
    // Marca aditiva: só equipamentos criados no Registro usam melhoria por material.
    origem: 'custom',
    customEquipmentId: id,
    melhoriasPorMaterial: normalizarRegrasMelhoria(row.melhorias_por_material ?? row.melhoriasPorMaterial, idsMateriais),
  };
}

/**
 * Resolve o ganho de atributo por nível de melhoria conforme o material
 * primário do equipamento criado. Retorna `null` para equipamentos do catálogo
 * oficial, preservando integralmente a regra já aprovada da Forja.
 */
export function resolverBonusMelhoria(equip, material = null) {
  if (!equip || equip.origem !== 'custom') return null;
  const regras = objetoSimples(equip.melhoriasPorMaterial) || {};
  const chaves = [material?.id, material?.categoria, 'padrao'].filter(Boolean);

  for (const chave of chaves) {
    const regra = objetoSimples(regras[chave]) || {};
    const bonus = mapaAtributosLimitado(regra, 1, 3);
    if (Object.keys(bonus).length) {
      return {
        bonus,
        fonte: chave === 'padrao'
          ? 'padrao'
          : CATEGORIAS_MATERIAL_MELHORIA.includes(chave) ? 'categoria' : 'material',
        ...extrairConfigMelhoria(regra),
      };
    }
  }

  const categoria = material?.categoria;
  if (categoria && MELHORIA_PADRAO_POR_CATEGORIA_MATERIAL[categoria]) {
    return {
      bonus: { ...MELHORIA_PADRAO_POR_CATEGORIA_MATERIAL[categoria] },
      fonte: 'provisorio',
    };
  }
  return null;
}
