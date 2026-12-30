import { query } from '../db/index.js';
import { CLASSES, ATTRIBUTE_KEYS, SPELLS, STATUS_KEYS } from '../game/data.js';
import { SPELLS_ECLIPSE, MONSTER_EFEITOS_NUMERICOS, MAX_MONSTER_GOLPES } from '../game/monsters.js';
import { VARIANTES_ECLIPSE } from '../game/eclipse.js';
import {
  TIPOS_PERSONALIZAVEIS, SUBCATEGORIAS_ARMA, RARIDADES_EQUIPAMENTO,
  normalizarRegrasMelhoria,
} from '../game/customEquipment.js';
import { MATERIAL_IDS } from '../../../src/game/materials.js';
import {
  TIPOS_CONSUMIVEL, validarEfeitosConsumivel, validarCustoConsumivel,
} from '../game/customConsumables.js';
import { clamp } from '../utils.js';
import { validateCustomSkill, decorateCustomSkill } from './skillValidation.js';

export { validateCustomSkill } from './skillValidation.js';

// ---------------------------------------------------------------------------
// Regra de visibilidade do Registro do Mundo:
//  - "Minhas criações": tudo que o jogador criou (independente de publicação).
//  - "Catálogo do mundo": criações marcadas como públicas (is_public = true).
// A listagem padrão (para uso no jogo: FichaForm, CharacterSheet, Battle)
// devolve as públicas de todos + as privadas do próprio jogador.
// ---------------------------------------------------------------------------

function visibilityClause(viewerId, alias = '') {
  const c = alias ? `${alias}.` : '';
  return {
    where: `(${c}is_public = true OR ${c}creator_id = $1)`,
    params: [viewerId || null],
  };
}

export function validateCustomClass(input) {
  const name = String(input.name || '').trim();
  if (!name) throw new Error('Informe o nome da classe.');
  const archetype = String(input.archetype || '').trim();
  if (!CLASSES[archetype]) {
    throw new Error('Arquétipo inválido. Escolha uma das 6 classes mecânicas.');
  }
  return {
    name,
    funcao: String(input.funcao || '').trim(),
    passiva: String(input.passiva || '').trim(),
    forcas: String(input.forcas || '').trim(),
    fraquezas: String(input.fraquezas || '').trim(),
    archetype,
    is_public: !!input.is_public,
  };
}

export async function createCustomClass(creatorId, input) {
  const data = validateCustomClass(input);
  const { rows } = await query(
    `INSERT INTO custom_classes
      (creator_id, name, funcao, passiva, forcas, fraquezas, archetype, is_public)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
     RETURNING *`,
    [
      creatorId,
      data.name,
      data.funcao,
      data.passiva,
      data.forcas,
      data.fraquezas,
      data.archetype,
      data.is_public,
    ],
  );
  return rows[0];
}

export async function listCustomClasses(viewerId) {
  const { where, params } = visibilityClause(viewerId, 'cc');
  const { rows } = await query(
    `SELECT cc.*, p.name AS creator_name
     FROM custom_classes cc
     JOIN players p ON p.id = cc.creator_id
     WHERE ${where}
     ORDER BY cc.created_at DESC`,
    params,
  );
  return rows;
}

export async function getCustomClass(id) {
  const { rows } = await query('SELECT * FROM custom_classes WHERE id = $1', [id]);
  return rows[0] || null;
}

export async function updateCustomClass(id, creatorId, input) {
  const existing = await getCustomClass(id);
  if (!existing) throw new Error('Classe customizada não encontrada.');
  if (existing.creator_id !== creatorId) throw new Error('Apenas o criador pode editar esta classe.');
  const data = validateCustomClass(input);
  const { rows } = await query(
    `UPDATE custom_classes
     SET name = $1, funcao = $2, passiva = $3, forcas = $4, fraquezas = $5, archetype = $6, is_public = $7
     WHERE id = $8 RETURNING *`,
    [data.name, data.funcao, data.passiva, data.forcas, data.fraquezas, data.archetype, data.is_public, id],
  );
  return rows[0];
}

export async function deleteCustomClass(id, creatorId) {
  const existing = await getCustomClass(id);
  if (!existing) throw new Error('Classe customizada não encontrada.');
  if (existing.creator_id !== creatorId) throw new Error('Apenas o criador pode excluir esta classe.');
  await query('DELETE FROM custom_classes WHERE id = $1', [id]);
}

// ---------- Monstros customizados ----------

// Deve acompanhar ELEMENTOS em src/game/data.js e server/src/game/data.js.
const ELEMENTOS = ['fisico', 'fogo', 'agua', 'terra', 'ar', 'luz', 'trevas', 'sangue'];

function sanitizeElementList(list) {
  if (!Array.isArray(list)) return [];
  return list.filter((el) => ELEMENTOS.includes(el) && el !== 'fisico');
}

// Golpes e habilidades vêm do catálogo SPELLS (mesma fonte do bestiário e da IA).
function sanitizeMonsterSpells(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const raw of list) {
    const id = String(raw || '').trim();
    if (!SPELLS[id] || out.includes(id)) continue;
    out.push(id);
    if (out.length >= MAX_MONSTER_GOLPES) break;
  }
  return out;
}

// Só aceita efeitos já suportados pelo motor de combate (nada de regra nova).
function sanitizeMonsterEfeitos(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {};
  const out = {};
  for (const [key, [min, max]] of Object.entries(MONSTER_EFEITOS_NUMERICOS)) {
    const raw = Number(input[key]);
    if (Number.isFinite(raw) && raw > 0) {
      out[key] = Math.max(min, Math.min(max, Math.round(raw * 100) / 100));
    }
  }
  if (Array.isArray(input.imune)) {
    const imune = [...new Set(input.imune.filter((s) => STATUS_KEYS.includes(s)))];
    if (imune.length) out.imune = imune;
  }
  if (STATUS_KEYS.includes(input.ataqueStatus)) out.ataqueStatus = input.ataqueStatus;
  if (input.voaNatural === true) out.voaNatural = true;
  return out;
}

export function validateCustomMonster(input) {
  const nome = String(input.nome || '').trim();
  if (!nome) throw new Error('Informe o nome do monstro.');
  const nivel = Math.max(1, Math.min(50, Number(input.nivel) || 1));
  const attributes = {};
  for (const key of ['forca', 'inteligencia', 'resistencia', 'destreza', 'reflexos']) {
    const v = Number(input.attributes?.[key]);
    attributes[key] = Number.isNaN(v) ? 1 : Math.max(1, Math.min(12, v));
  }
  const elemento = ELEMENTOS.includes(input.elemento) && input.elemento !== 'fisico' ? input.elemento : 'fisico';
  const escala_chefe = !!input.escala_chefe;
  const variante_eclipse = escala_chefe && VARIANTES_ECLIPSE[input.variante_eclipse]
    ? input.variante_eclipse
    : null;
  return {
    nome,
    nivel,
    attributes,
    arma: input.arma
      ? {
          nome: String(input.arma.nome || 'Ataque'),
          danoBase: Math.max(1, Number(input.arma.danoBase) || 6),
        }
      : null,
    spells: sanitizeMonsterSpells(input.spells),
    habilidades: sanitizeMonsterSpells(input.habilidades),
    efeitos: sanitizeMonsterEfeitos(input.efeitos),
    // Especial/ultimate são descritivos (como no bestiário): não ativam barras.
    especial: SPELLS[input.especial] ? input.especial : null,
    ultimate: SPELLS[input.ultimate] ? input.ultimate : null,
    passiva: String(input.passiva || '').trim(),
    escala_chefe,
    multiplicador_hp: Math.max(0.5, Number(input.multiplicador_hp) || 3),
    elemento,
    fraquezas: sanitizeElementList(input.fraquezas),
    resistencias: sanitizeElementList(input.resistencias),
    is_eclipse: !!input.is_eclipse,
    variante_eclipse,
    variante_eclipse_spell: variante_eclipse && SPELLS_ECLIPSE.includes(input.variante_eclipse_spell)
      ? input.variante_eclipse_spell
      : null,
    is_public: !!input.is_public,
  };
}

export async function createCustomMonster(creatorId, input) {
  const data = validateCustomMonster(input);
  const { rows } = await query(
    `INSERT INTO custom_monsters
      (creator_id, nome, nivel, attributes, arma, spells, habilidades, efeitos, especial, ultimate,
       passiva, escala_chefe, multiplicador_hp, elemento, fraquezas, resistencias,
       is_eclipse, variante_eclipse, variante_eclipse_spell, is_public)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)
     RETURNING *`,
    [
      creatorId,
      data.nome,
      data.nivel,
      JSON.stringify(data.attributes),
      data.arma ? JSON.stringify(data.arma) : null,
      JSON.stringify(data.spells),
      JSON.stringify(data.habilidades),
      JSON.stringify(data.efeitos),
      data.especial,
      data.ultimate,
      data.passiva,
      data.escala_chefe,
      data.multiplicador_hp,
      data.elemento,
      JSON.stringify(data.fraquezas),
      JSON.stringify(data.resistencias),
      data.is_eclipse,
      data.variante_eclipse,
      data.variante_eclipse_spell,
      data.is_public,
    ],
  );
  return decorateMonster(rows[0]);
}

export async function listCustomMonsters(viewerId) {
  const { where, params } = visibilityClause(viewerId, 'cm');
  const { rows } = await query(
    `SELECT cm.*, p.name AS creator_name
     FROM custom_monsters cm
     JOIN players p ON p.id = cm.creator_id
     WHERE ${where}
     ORDER BY cm.created_at DESC`,
    params,
  );
  return rows.map(decorateMonster);
}

export async function getCustomMonster(id) {
  const { rows } = await query('SELECT * FROM custom_monsters WHERE id = $1', [id]);
  return rows[0] ? decorateMonster(rows[0]) : null;
}

export async function updateCustomMonster(id, creatorId, input) {
  const existing = await getCustomMonster(id);
  if (!existing) throw new Error('Monstro customizado não encontrado.');
  if (existing.creator_id !== creatorId) throw new Error('Apenas o criador pode editar este monstro.');
  const data = validateCustomMonster(input);
  const { rows } = await query(
    `UPDATE custom_monsters
     SET nome = $1, nivel = $2, attributes = $3, arma = $4, spells = $5,
         habilidades = $6, efeitos = $7, especial = $8, ultimate = $9, passiva = $10,
         escala_chefe = $11, multiplicador_hp = $12, elemento = $13, fraquezas = $14,
         resistencias = $15, is_eclipse = $16, variante_eclipse = $17,
         variante_eclipse_spell = $18, is_public = $19
     WHERE id = $20 RETURNING *`,
    [
      data.nome,
      data.nivel,
      JSON.stringify(data.attributes),
      data.arma ? JSON.stringify(data.arma) : null,
      JSON.stringify(data.spells),
      JSON.stringify(data.habilidades),
      JSON.stringify(data.efeitos),
      data.especial,
      data.ultimate,
      data.passiva,
      data.escala_chefe,
      data.multiplicador_hp,
      data.elemento,
      JSON.stringify(data.fraquezas),
      JSON.stringify(data.resistencias),
      data.is_eclipse,
      data.variante_eclipse,
      data.variante_eclipse_spell,
      data.is_public,
      id,
    ],
  );
  return decorateMonster(rows[0]);
}

export async function deleteCustomMonster(id, creatorId) {
  const existing = await getCustomMonster(id);
  if (!existing) throw new Error('Monstro customizado não encontrado.');
  if (existing.creator_id !== creatorId) throw new Error('Apenas o criador pode excluir este monstro.');
  await query('DELETE FROM custom_monsters WHERE id = $1', [id]);
}

function parseJson(value, fallback) {
  if (value == null) return fallback;
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

export function decorateMonster(row) {
  return {
    ...row,
    attributes: parseJson(row.attributes, {}),
    arma: parseJson(row.arma, null),
    spells: parseJson(row.spells, []),
    habilidades: parseJson(row.habilidades, []),
    efeitos: parseJson(row.efeitos, {}),
    fraquezas: parseJson(row.fraquezas, []),
    resistencias: parseJson(row.resistencias, []),
    is_eclipse: !!row.is_eclipse,
    multiplicador_hp: Number(row.multiplicador_hp),
  };
}

// ---------- Raças customizadas ----------

export function validateCustomRace(input) {
  const nome = String(input.nome || '').trim();
  if (!nome) throw new Error('Informe o nome da raça.');
  const bonus = {};
  for (const key of ATTRIBUTE_KEYS) {
    const v = Number(input.bonus?.[key]);
    if (!Number.isNaN(v)) bonus[key] = Math.max(-3, Math.min(3, v));
  }
  if (input.bonus?.escolha !== undefined) bonus.escolha = 1;
  return {
    nome: nome.slice(0, 40),
    bonus,
    passiva: String(input.passiva || '').trim().slice(0, 300),
    efeito: input.efeito && typeof input.efeito === 'object' && !Array.isArray(input.efeito) ? input.efeito : {},
    is_public: !!input.is_public,
  };
}

export async function createCustomRace(creatorId, input) {
  const data = validateCustomRace(input);
  const { rows } = await query(
    `INSERT INTO custom_races (creator_id, nome, bonus, passiva, efeito, is_public)
     VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
    [creatorId, data.nome, JSON.stringify(data.bonus), data.passiva, JSON.stringify(data.efeito), data.is_public],
  );
  return decorateRace(rows[0]);
}

export async function listCustomRaces(viewerId) {
  const { where, params } = visibilityClause(viewerId, 'cr');
  const { rows } = await query(
    `SELECT cr.*, p.name AS creator_name
     FROM custom_races cr
     JOIN players p ON p.id = cr.creator_id
     WHERE ${where}
     ORDER BY cr.created_at DESC`,
    params,
  );
  return rows.map(decorateRace);
}

export async function getCustomRace(id) {
  const { rows } = await query('SELECT * FROM custom_races WHERE id = $1', [id]);
  return rows[0] ? decorateRace(rows[0]) : null;
}

export async function updateCustomRace(id, creatorId, input) {
  const existing = await getCustomRace(id);
  if (!existing) throw new Error('Raça customizada não encontrada.');
  if (existing.creator_id !== creatorId) throw new Error('Apenas o criador pode editar esta raça.');
  const data = validateCustomRace(input);
  const { rows } = await query(
    `UPDATE custom_races SET nome = $1, bonus = $2, passiva = $3, efeito = $4, is_public = $5
     WHERE id = $6 RETURNING *`,
    [data.nome, JSON.stringify(data.bonus), data.passiva, JSON.stringify(data.efeito), data.is_public, id],
  );
  return decorateRace(rows[0]);
}

export async function deleteCustomRace(id, creatorId) {
  const existing = await getCustomRace(id);
  if (!existing) throw new Error('Raça customizada não encontrada.');
  if (existing.creator_id !== creatorId) throw new Error('Apenas o criador pode excluir esta raça.');
  await query('DELETE FROM custom_races WHERE id = $1', [id]);
}

export function decorateRace(row) {
  return {
    ...row,
    bonus: parseJson(row.bonus, {}),
    efeito: parseJson(row.efeito, {}),
  };
}

// ---------- Equipamentos customizados (Registro do Mundo → Forja) ----------
// Reaproveita a tabela `custom_equipment`; os campos aditivos da Forja vêm da
// migração 0017. As regras de composição dos materiais continuam sendo as mesmas
// da Forja oficial; apenas as melhorias por material são configuráveis aqui.

export function validateCustomEquipment(input) {
  const nome = String(input.nome || '').trim();
  if (!nome) throw new Error('Informe o nome do equipamento.');
  if (input.tipo != null && !TIPOS_PERSONALIZAVEIS.includes(input.tipo)) {
    throw new Error('Tipo de equipamento inválido.');
  }
  const tipo = input.tipo || 'arma';
  const subcategoria = tipo === 'arma'
    ? (SUBCATEGORIAS_ARMA.includes(input.subcategoria) ? input.subcategoria : 'lâmina')
    : null;
  const raridade = RARIDADES_EQUIPAMENTO.includes(input.raridade) ? input.raridade : 'comum';
  const bonus = {};
  const penalidade = {};
  for (const key of ATTRIBUTE_KEYS) {
    const b = Number(input.bonus?.[key]);
    if (!Number.isNaN(b)) bonus[key] = Math.max(-3, Math.min(3, b));
    const p = Number(input.penalidade?.[key]);
    if (!Number.isNaN(p)) penalidade[key] = Math.max(-3, Math.min(3, p));
  }
  return {
    nome: nome.slice(0, 40),
    tipo,
    subcategoria,
    raridade,
    peso: Number.isFinite(Number(input.peso)) ? clamp(Number(input.peso), 0.1, 100) : 1,
    slots: Number.isFinite(Number(input.slots)) ? Math.round(clamp(Number(input.slots), 0, 10)) : 0,
    preco_base: Number.isFinite(Number(input.preco_base ?? input.precoBase))
      ? Math.round(clamp(Number(input.preco_base ?? input.precoBase), 0, 1e6))
      : 0,
    dano_base: tipo === 'arma' ? clamp(Number(input.dano_base), 1, 30) : 0,
    defesa: tipo === 'armadura' ? clamp(Number(input.defesa), 1, 20) : 0,
    bonus,
    penalidade,
    maleficio: String(input.maleficio || '').trim().slice(0, 200),
    descricao: String(input.descricao || '').trim().slice(0, 500),
    // Regras provisórias/configuráveis de melhoria por material (id, categoria ou 'padrao').
    melhorias_por_material: normalizarRegrasMelhoria(
      input.melhorias_por_material ?? input.melhoriasPorMaterial,
      MATERIAL_IDS,
    ),
    is_public: !!input.is_public,
  };
}

export async function createCustomEquipment(creatorId, input) {
  const data = validateCustomEquipment(input);
  const { rows } = await query(
    `INSERT INTO custom_equipment
      (creator_id, nome, tipo, subcategoria, raridade, peso, slots, preco_base,
       dano_base, defesa, bonus, penalidade, maleficio, descricao, melhorias_por_material, is_public)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING *`,
    [
      creatorId,
      data.nome,
      data.tipo,
      data.subcategoria,
      data.raridade,
      data.peso,
      data.slots,
      data.preco_base,
      data.dano_base,
      data.defesa,
      JSON.stringify(data.bonus),
      JSON.stringify(data.penalidade),
      data.maleficio,
      data.descricao,
      JSON.stringify(data.melhorias_por_material),
      data.is_public,
    ],
  );
  return decorateEquipment(rows[0]);
}

export async function listCustomEquipment(viewerId) {
  const { where, params } = visibilityClause(viewerId, 'ce');
  const { rows } = await query(
    `SELECT ce.*, p.name AS creator_name
     FROM custom_equipment ce
     JOIN players p ON p.id = ce.creator_id
     WHERE ${where}
     ORDER BY ce.created_at DESC`,
    params,
  );
  return rows.map(decorateEquipment);
}

export async function getCustomEquipment(id) {
  const { rows } = await query('SELECT * FROM custom_equipment WHERE id = $1', [id]);
  return rows[0] ? decorateEquipment(rows[0]) : null;
}

export async function updateCustomEquipment(id, creatorId, input) {
  const existing = await getCustomEquipment(id);
  if (!existing) throw new Error('Equipamento não encontrado.');
  if (existing.creator_id !== creatorId) throw new Error('Apenas o criador pode editar este equipamento.');
  const data = validateCustomEquipment(input);
  const { rows } = await query(
    `UPDATE custom_equipment
     SET nome = $1, tipo = $2, subcategoria = $3, raridade = $4, peso = $5, slots = $6,
         preco_base = $7, dano_base = $8, defesa = $9, bonus = $10, penalidade = $11,
         maleficio = $12, descricao = $13, melhorias_por_material = $14, is_public = $15
     WHERE id = $16 RETURNING *`,
    [
      data.nome,
      data.tipo,
      data.subcategoria,
      data.raridade,
      data.peso,
      data.slots,
      data.preco_base,
      data.dano_base,
      data.defesa,
      JSON.stringify(data.bonus),
      JSON.stringify(data.penalidade),
      data.maleficio,
      data.descricao,
      JSON.stringify(data.melhorias_por_material),
      data.is_public,
      id,
    ],
  );
  return decorateEquipment(rows[0]);
}

export async function deleteCustomEquipment(id, creatorId) {
  const existing = await getCustomEquipment(id);
  if (!existing) throw new Error('Equipamento não encontrado.');
  if (existing.creator_id !== creatorId) throw new Error('Apenas o criador pode excluir este equipamento.');
  await query('DELETE FROM custom_equipment WHERE id = $1', [id]);
}

export function decorateEquipment(row) {
  return {
    ...row,
    bonus: parseJson(row.bonus, {}),
    penalidade: parseJson(row.penalidade, {}),
    melhorias_por_material: parseJson(row.melhorias_por_material, {}),
  };
}

// ---------- Golpes customizados ----------
// A validação vive em `skillValidation.js` (módulo puro, testável sem banco).

export async function createCustomSkill(creatorId, input) {
  const data = validateCustomSkill(input);
  const { rows } = await query(
    `INSERT INTO custom_skills
      (creator_id, nome, tipo, poder, custo, cooldown, todos, descricao, alvo, alvos, splash,
       is_public, status, afeta_aliados, buff_tipo, duracao, elemento, nivel, desbloqueado)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19) RETURNING *`,
    [
      creatorId,
      data.nome,
      data.tipo,
      data.poder,
      data.custo,
      data.cooldown,
      data.todos,
      data.descricao,
      data.alvo,
      data.alvos,
      data.splash,
      data.is_public,
      data.status ? JSON.stringify(data.status) : null,
      data.afeta_aliados,
      data.buff_tipo,
      data.duracao,
      data.elemento,
      data.nivel,
      data.desbloqueado,
    ],
  );
  return decorateCustomSkill(rows[0]);
}

export async function listCustomSkills(viewerId) {
  const { where, params } = visibilityClause(viewerId, 'cs');
  const { rows } = await query(
    `SELECT cs.*, p.name AS creator_name
     FROM custom_skills cs
     JOIN players p ON p.id = cs.creator_id
     WHERE ${where}
     ORDER BY cs.created_at DESC`,
    params,
  );
  return rows.map(decorateCustomSkill);
}

export async function getCustomSkill(id) {
  const { rows } = await query('SELECT * FROM custom_skills WHERE id = $1', [id]);
  return decorateCustomSkill(rows[0] || null);
}

export async function updateCustomSkill(id, creatorId, input) {
  const existing = await getCustomSkill(id);
  if (!existing) throw new Error('Golpe não encontrado.');
  if (existing.creator_id !== creatorId) throw new Error('Apenas o criador pode editar este golpe.');
  const data = validateCustomSkill(input);
  const { rows } = await query(
    `UPDATE custom_skills
     SET nome = $1, tipo = $2, poder = $3, custo = $4, cooldown = $5, todos = $6, descricao = $7,
         alvo = $8, alvos = $9, splash = $10, is_public = $11,
         status = $12, afeta_aliados = $13, buff_tipo = $14, duracao = $15,
         elemento = $16, nivel = $17, desbloqueado = $18
     WHERE id = $19 RETURNING *`,
    [
      data.nome,
      data.tipo,
      data.poder,
      data.custo,
      data.cooldown,
      data.todos,
      data.descricao,
      data.alvo,
      data.alvos,
      data.splash,
      data.is_public,
      data.status ? JSON.stringify(data.status) : null,
      data.afeta_aliados,
      data.buff_tipo,
      data.duracao,
      data.elemento,
      data.nivel,
      data.desbloqueado,
      id,
    ],
  );
  return decorateCustomSkill(rows[0]);
}

export async function deleteCustomSkill(id, creatorId) {
  const existing = await getCustomSkill(id);
  if (!existing) throw new Error('Golpe não encontrado.');
  if (existing.creator_id !== creatorId) throw new Error('Apenas o criador pode excluir este golpe.');
  await query('DELETE FROM custom_skills WHERE id = $1', [id]);
}

// ---------- Consumíveis customizados (Registro do Mundo → Taverna) ----------
// Reaproveita o esquema de efeitos do combate existente. Nenhum preço ou
// efeito é regra oficial: tudo é configurável pelo criador no formulário.

export function validateCustomConsumable(input) {
  const nome = String(input.nome || '').trim();
  if (!nome) throw new Error('Informe o nome do consumível.');
  if (input.tipo != null && !TIPOS_CONSUMIVEL.includes(input.tipo)) {
    throw new Error('Tipo de consumível inválido.');
  }
  return {
    nome: nome.slice(0, 60),
    tipo: input.tipo || 'pocao',
    emoji: String(input.emoji || '🧪').trim().slice(0, 8) || '🧪',
    descricao: String(input.descricao || '').trim().slice(0, 500),
    custo: validarCustoConsumivel(input.custo),
    efeitos: validarEfeitosConsumivel(input.efeitos),
    is_public: !!input.is_public,
  };
}

export function decorateConsumable(row) {
  if (!row) return null;
  return { ...row, efeitos: parseJson(row.efeitos, {}) };
}

export async function createCustomConsumable(creatorId, input) {
  const data = validateCustomConsumable(input);
  const { rows } = await query(
    `INSERT INTO custom_consumables
      (creator_id, nome, tipo, emoji, descricao, custo, efeitos, is_public)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
    [
      creatorId, data.nome, data.tipo, data.emoji, data.descricao,
      data.custo, JSON.stringify(data.efeitos), data.is_public,
    ],
  );
  return decorateConsumable(rows[0]);
}

export async function listCustomConsumables(viewerId) {
  const { where, params } = visibilityClause(viewerId, 'cc');
  const { rows } = await query(
    `SELECT cc.*, p.name AS creator_name
     FROM custom_consumables cc
     JOIN players p ON p.id = cc.creator_id
     WHERE ${where}
     ORDER BY cc.created_at DESC`,
    params,
  );
  return rows.map(decorateConsumable);
}

export async function getCustomConsumable(id) {
  const { rows } = await query('SELECT * FROM custom_consumables WHERE id = $1', [id]);
  return decorateConsumable(rows[0] || null);
}

export async function updateCustomConsumable(id, creatorId, input) {
  const existing = await getCustomConsumable(id);
  if (!existing) throw new Error('Consumível não encontrado.');
  if (existing.creator_id !== creatorId) throw new Error('Apenas o criador pode editar este consumível.');
  const data = validateCustomConsumable(input);
  const { rows } = await query(
    `UPDATE custom_consumables
     SET nome = $1, tipo = $2, emoji = $3, descricao = $4, custo = $5,
         efeitos = $6, is_public = $7, updated_at = now()
     WHERE id = $8 RETURNING *`,
    [
      data.nome, data.tipo, data.emoji, data.descricao, data.custo,
      JSON.stringify(data.efeitos), data.is_public, id,
    ],
  );
  return decorateConsumable(rows[0]);
}

export async function deleteCustomConsumable(id, creatorId) {
  const existing = await getCustomConsumable(id);
  if (!existing) throw new Error('Consumível não encontrado.');
  if (existing.creator_id !== creatorId) throw new Error('Apenas o criador pode excluir este consumível.');
  await query('DELETE FROM custom_consumables WHERE id = $1', [id]);
}
