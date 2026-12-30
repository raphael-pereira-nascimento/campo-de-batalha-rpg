// ════════════════════════════════════════════════════════════════════════════════════════
// CONSUMÍVEIS CRIADOS NO REGISTRO DO MUNDO — comidas, bebidas e poções mágicas
// Módulo puro. Reaproveita exatamente o esquema de efeitos já lido pelo combate
// (`_resolveItem`/`useItem` em battleManager e na Batalha de Mesa), sem criar
// segundo motor de consumo nem alterar itens/aprovados da Taverna.
// Custos, efeitos e nomes aqui são PROVISÓRIOS e configuráveis pelo criador.
// ═══════════════════════════════════════════════════════════════════════════════════════

import { STATUS_DEFS } from './data.js';

export const TIPOS_CONSUMIVEL = ['comida', 'bebida', 'pocao'];

export const CONSUMIVEL_TIPO_INFO = {
  comida: { nome: 'Comida', icon: '🍽️' },
  bebida: { nome: 'Bebida', icon: '🥤' },
  pocao: { nome: 'Poção mágica', icon: '🧪' },
};

export const STATUS_KEYS_CONSUMIVEL = Object.keys(STATUS_DEFS);

function clamp(v, min, max, fallback = min) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function numeroOpcional(v, min, max) {
  if (v == null || v === '') return undefined;
  const n = Number(v);
  if (!Number.isFinite(n)) return undefined;
  return clamp(n, min, max);
}

function objetoSimples(v) {
  return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
}

/**
 * Normaliza os efeitos de um consumível criado para os campos já suportados
 * pelo combate. Campos fora do esquema são descartados (não inventa efeitos
 * novos nem altera regras aprovadas).
 */
export function validarEfeitosConsumivel(entrada = {}) {
  const e = objetoSimples(entrada) || {};
  const out = {};

  const cura = numeroOpcional(e.cura, 0, 100000);
  if (cura != null && cura > 0) out.cura = Math.round(cura);
  const mana = numeroOpcional(e.mana, 0, 100000);
  if (mana != null && mana > 0) out.mana = Math.round(mana);

  const buffFisico = numeroOpcional(e.buffFisico, 0, 2);
  if (buffFisico != null && buffFisico > 0) {
    out.buffFisico = Math.round(buffFisico * 100) / 100;
  }
  const buffMagico = numeroOpcional(e.buffMagico, 0, 2);
  if (buffMagico != null && buffMagico > 0) {
    out.buffMagico = Math.round(buffMagico * 100) / 100;
  }
  const buffTurns = numeroOpcional(e.buffTurns, 0, 30);
  if (buffTurns != null && buffTurns > 0) out.buffTurns = Math.round(buffTurns);

  const removeBruto = Array.isArray(e.removeStatus)
    ? e.removeStatus
    : e.removeStatus ? [e.removeStatus] : [];
  const removeStatus = [...new Set(
    removeBruto.map((s) => String(s || '').trim()).filter((s) => STATUS_KEYS_CONSUMIVEL.includes(s)),
  )].slice(0, STATUS_KEYS_CONSUMIVEL.length);
  if (removeStatus.length) {
    out.removeStatus = removeStatus.length === 1 ? removeStatus[0] : removeStatus;
  }

  const st = objetoSimples(e.status);
  if (st && STATUS_KEYS_CONSUMIVEL.includes(String(st.tipo || '').trim())) {
    const turnos = numeroOpcional(st.turnos, 1, 30);
    const dano = numeroOpcional(st.dano, 0, 10000);
    out.status = {
      tipo: String(st.tipo).trim(),
      turnos: turnos != null ? Math.round(turnos) : 2,
      dano: dano != null ? Math.round(dano) : 0,
    };
  }

  if (e.drunk === true || e.drunk === 'true') {
    out.drunk = true;
    const drunkTurns = numeroOpcional(e.drunkTurns, 1, 30);
    out.drunkTurns = drunkTurns != null ? Math.round(drunkTurns) : 3;
  }

  return out;
}

export function validarCustoConsumivel(v) {
  const custo = numeroOpcional(v ?? 0, 0, 1000000);
  return custo != null ? Math.round(custo) : 0;
}

/** Converte uma receita do Registro em snapshot de inventário (formato Taverna). */
export function consumivelParaInventario(receita, idGerado) {
  const efeitos = validarEfeitosConsumivel(receita.efeitos);
  return {
    id: idGerado,
    receitaId: receita.id || null,
    origemCustom: true,
    nome: String(receita.nome || 'Consumível'),
    tipo: TIPOS_CONSUMIVEL.includes(receita.tipo) ? receita.tipo : 'pocao',
    emoji: String(receita.emoji || '🧪').slice(0, 8),
    desc: String(receita.descricao || '').slice(0, 500),
    custo: validarCustoConsumivel(receita.custo),
    ...efeitos,
  };
}

/** Rótulos legíveis para os efeitos do consumível (mesmo vocabulário da Taverna). */
export function efeitosConsumivelDescricao(efeitos = {}) {
  const e = validarEfeitosConsumivel(efeitos);
  const out = [];
  if (e.cura) out.push(`+${e.cura} HP`);
  if (e.mana) out.push(`+${e.mana} MP`);
  if (e.buffFisico) {
    out.push(`+${Math.round(e.buffFisico * 100)}% dano físico (${e.buffTurns || 3}t)`);
  }
  if (e.buffMagico) {
    out.push(`+${Math.round(e.buffMagico * 100)}% dano mágico (${e.buffTurns || 3}t)`);
  }
  if (e.status) {
    const def = STATUS_DEFS[e.status.tipo];
    out.push(`${def?.icon || '🌿'} ${def?.nome || e.status.tipo} (${e.status.turnos}t${e.status.dano ? ` · ${e.status.dano}/t` : ''})`);
  }
  if (e.removeStatus) {
    const lista = Array.isArray(e.removeStatus) ? e.removeStatus : [e.removeStatus];
    out.push(`Limpa ${lista.map((id) => STATUS_DEFS[id]?.nome || id).join(', ')}`);
  }
  if (e.drunk) out.push(`Embriaga (${e.drunkTurns}t): +1 FOR, −1 DEX/REF`);
  return out;
}
