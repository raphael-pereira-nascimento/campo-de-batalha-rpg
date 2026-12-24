// Runtime da Vivianita — regras aprovadas em um único lugar, configuráveis.
// Este módulo é aditivo: não altera fórmulas nem sistemas já existentes.
// Estado por personagem fica sob a chave `personagem.vivianita`.

export const VIVIANITA_CONFIG = Object.freeze({
  gemId: 'vivianita',
  retornoDosMortos: Object.freeze({
    hpPct: 0.1,
    danoCausadoMult: 0.6,
    resistenciaMult: 0.7,
    atributoMult: 0.7,
    danoRecebidoMult: Object.freeze({
      fogo: 1.65,
      luz: 1.65,
      sagrado: 1.65,
      antimagia: 1.65,
    }),
    duracaoDias: 1,
    recargaDias: 5,
    recargaMultiploMana: 5,
  }),
  reanimado: Object.freeze({
    vulnerabilidadeMult: 2,
    elementos: Object.freeze(['fogo', 'luz', 'sagrado', 'antimagia']),
    imuneVeneno: true,
    bloqueiaCura: true,
  }),
});

const ESTADOS_QUE_NAO_ATIVAM = new Set(['bruta', 'destruida']);
const DIAS_PADRAO = 1;

function textoElemento(valor) {
  return String(valor || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[\s_-]/g, '');
}

export function ehFogo(elemento) {
  return textoElemento(elemento) === 'fogo';
}

export function ehLuz(elemento) {
  const el = textoElemento(elemento);
  return el === 'luz' || el === 'sagrado' || el === 'luzsagrada' || el === 'sagrada';
}

export function ehAntimagia(elemento) {
  const el = textoElemento(elemento);
  return el === 'antimagia' || el === 'antimagica' || el === 'anti-magia';
}

/** Dia do RPG de referência: o da batalha, ou o registrado no participante. */
export function diaAtualDe(battle = null, fallback = null) {
  const bruto = battle?.diaMundo ?? battle?.calendario?.dia ?? fallback ?? DIAS_PADRAO;
  const dia = Number(bruto);
  return Number.isFinite(dia) && dia > 0 ? Math.floor(dia) : DIAS_PADRAO;
}

export function estadoVivianitaPadrao() {
  return {
    manaArmazenada: 0,
    retornoAteDia: null,
    proximoUsoDia: null,
    corpoDestruido: false,
  };
}

function numeroOuNull(valor) {
  if (valor === null || valor === undefined) return null;
  const n = Number(valor);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : null;
}

/** Lê o estado namespaced sem confiar em formato externo. */
export function estadoVivianitaDe(dono) {
  const base = estadoVivianitaPadrao();
  const salvo = dono?.vivianita && typeof dono.vivianita === 'object' ? dono.vivianita : {};
  const mana = Number(salvo.manaArmazenada);
  return {
    manaArmazenada: Number.isFinite(mana) && mana > 0 ? mana : 0,
    retornoAteDia: numeroOuNull(salvo.retornoAteDia),
    proximoUsoDia: numeroOuNull(salvo.proximoUsoDia),
    corpoDestruido: !!salvo.corpoDestruido,
  };
}

// Mesmo conjunto de slots usado por itensComGemas(data.js), sem importar o
// módulo para evitar ciclo. A categoria 'armadura' é a que guarda o Retorno.
function itensComGemasLocal(equipment = {}) {
  const itens = [];
  const armas = equipment.armas && typeof equipment.armas === 'object' ? equipment.armas : {};
  for (const slot of ['perto', 'distancia', 'utilitaria']) {
    if (armas[slot]) itens.push({ categoria: 'arma', item: armas[slot] });
  }
  const legada = equipment.arma;
  if (legada && !itens.some(({ item }) => item === legada || item?.id === legada.id)) {
    itens.push({ categoria: 'arma', item: legada });
  }
  if (equipment.armadura) itens.push({ categoria: 'armadura', item: equipment.armadura });
  if (equipment.acessorio) itens.push({ categoria: 'acessorio', item: equipment.acessorio });
  return itens;
}

/** Retorna onde a Vivianita está encaixada, ou null. Respeita o estado da gema. */
export function vivianitaEquipada(equipment = null, categoriaDesejada = null) {
  if (!equipment || typeof equipment !== 'object') return null;
  for (const { categoria, item } of itensComGemasLocal(equipment)) {
    const gems = item.socketedGems || [];
    const estados = item.socketedGemEstados || [];
    for (let i = 0; i < gems.length; i += 1) {
      const gemId = gems[i];
      if (!gemId) continue;
      const gem = typeof gemId === 'object' ? gemId : null;
      const id = gem?.id || gemId;
      if (id !== VIVIANITA_CONFIG.gemId) continue;
      if (categoriaDesejada && categoria !== categoriaDesejada) continue;
      const estado = estados[i] || gem?.estado || 'polido';
      if (ESTADOS_QUE_NAO_ATIVAM.has(estado)) continue;
      return { categoria, item, estado };
    }
  }
  return null;
}

export function temRetornoAtivo(p, dia) {
  const estado = estadoVivianitaDe(p);
  return estado.retornoAteDia !== null && dia <= estado.retornoAteDia;
}

/** Criaturas reanimadas recebem uma marca; as propriedades são aditivas. */
export function marcarReanimadoPorVivianita(p) {
  if (p) p.vivianitaReanimado = true;
  return p;
}

export function ehReanimadoPorVivianita(p) {
  return !!p?.vivianitaReanimado;
}

/** Retorno dos Mortos: recarga por 5x a mana máxima OU 5 dias do RPG. */
export function podeUsarRetorno(p, dia) {
  if (!p || p.isMonster) return false;
  if (!vivianitaEquipada(p.equipment, 'armadura')) return false;
  const estado = estadoVivianitaDe(p);
  if (estado.corpoDestruido) return false;
  const cfg = VIVIANITA_CONFIG.retornoDosMortos;
  const manaNecessaria = cfg.recargaMultiploMana * Math.max(0, Number(p.mpMax) || 0);
  const porMana = manaNecessaria > 0 && estado.manaArmazenada >= manaNecessaria;
  const porDias = estado.proximoUsoDia === null || dia >= estado.proximoUsoDia;
  return porMana || porDias;
}

/** Aplica a ressurreição e devolve o estado atualizado para persistência. */
export function aplicarRetornoDosMortos(p, dia) {
  const cfg = VIVIANITA_CONFIG.retornoDosMortos;
  const estado = estadoVivianitaDe(p);
  const hpMax = Math.max(1, Number(p.hpMax) || 1);
  p.hp = Math.max(1, Math.round(hpMax * cfg.hpPct));
  p.alive = true;
  p.defense = false;
  p.dodge = false;
  estado.retornoAteDia = dia + cfg.duracaoDias;
  estado.proximoUsoDia = dia + cfg.recargaDias;
  estado.manaArmazenada = 0;
  p.vivianita = estado;
  return estado;
}

/** Mana gasta em combate é armazenada na própria Vivianita encaixada. */
export function acumularManaNaVivianita(p, custo) {
  if (!p || p.isMonster || !vivianitaEquipada(p.equipment)) return 0;
  const ganho = Math.max(0, Number(custo) || 0);
  if (!ganho) return 0;
  const cfg = VIVIANITA_CONFIG.retornoDosMortos;
  const limite = cfg.recargaMultiploMana * Math.max(0, Number(p.mpMax) || 0);
  const estado = estadoVivianitaDe(p);
  estado.manaArmazenada = Math.min(limite, estado.manaArmazenada + ganho);
  p.vivianita = estado;
  return ganho;
}

/** Causa 40% menos dano enquanto a penalidade estiver ativa. */
export function multiplicadorAtaquePorVivianita(p, dia) {
  if (!temRetornoAtivo(p, dia)) return 1;
  return VIVIANITA_CONFIG.retornoDosMortos.danoCausadoMult;
}

/**
 * Multiplicador de dano recebido. Reanimados: x2 em fogo/luz/antimagia.
 * Retorno dos Mortos: +65% nos mesmos elementos. Multiplicativos.
 */
export function multiplicadorDanoRecebidoPorVivianita(p, elemento, dia) {
  let mult = 1;
  if (ehReanimadoPorVivianita(p)) {
    const cfg = VIVIANITA_CONFIG.reanimado;
    if (cfg.elementos.includes(textoElemento(elemento)) || ehFogo(elemento) || ehLuz(elemento) || ehAntimagia(elemento)) {
      mult *= cfg.vulnerabilidadeMult;
    }
  }
  if (temRetornoAtivo(p, dia)) {
    const tabela = VIVIANITA_CONFIG.retornoDosMortos.danoRecebidoMult;
    if (ehFogo(elemento)) mult *= tabela.fogo;
    else if (ehLuz(elemento)) mult *= tabela.luz;
    else if (ehAntimagia(elemento)) mult *= tabela.antimagia;
  }
  return mult;
}

/** Retorno dos Mortos e reanimados não recuperam vida. */
export function bloqueiaCuraPorVivianita(p, dia) {
  return temRetornoAtivo(p, dia)
    || (ehReanimadoPorVivianita(p) && VIVIANITA_CONFIG.reanimado.bloqueiaCura);
}

/** Reanimados pela Vivianita são imunes a veneno. */
export function bloqueiaVenenoPorVivianita(p) {
  return ehReanimadoPorVivianita(p) && VIVIANITA_CONFIG.reanimado.imuneVeneno;
}
