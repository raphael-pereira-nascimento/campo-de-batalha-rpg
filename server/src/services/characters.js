import { randomUUID } from 'node:crypto';
import { scryptSync, timingSafeEqual } from 'node:crypto';
import { query } from '../db/index.js';
import {
  CLASSES,
  SPELLS,
  EQUIPMENT,
  POTIONS,
  deriveStats,
  applyMaxMults,
  aplicarCrescimentoNivel,
  efeitosDeHabilidades,
  ATTRIBUTE_KEYS,
  ELEMENTOS,
  POINTS_TO_DISTRIBUTE,
  MIN_ATTRIBUTE,
  MAX_ATTRIBUTE,
  MAX_ATTRIBUTE_WITH_BONUS,
  STATUS_KEYS,
} from '../game/data.js';
import { RACES } from '../game/races.js';
import { ALVO_TIPOS, EQUIPAMENTOS_MAGICOS_SLOTS } from '../game/sistema.js';
import { gemIsRaw, getGemById, GEMS, pickGemByWeight, mineGem, rollGemDrop, getInitialGem, MINERA_VEIOS } from '../game/gems.js';
import { getCustomEquipment } from './customContent.js';
import { clampInt, clampFloat } from '../utils.js';
import {
  dedupeSkillIds,
  golpesDisponiveis,
  normalizarMetadadosGolpe,
} from './skillValidation.js';
import {
  CORRUPCAO_MIN,
  CORRUPCAO_MAX,
  CORRUPCAO_GANHOS,
  CORRUPCAO_RECUPERACOES,
  adicionarCorrupcao,
  recuperarCorrupcao,
  calcularEstadoCorrupcao,
} from '../game/corrupcao.js';
import { getElementoRuna, validarRunas } from '../game/runas.js';
import { estadoVivianitaDe } from '../game/vivianita.js';

export function hashPassword(password) {
  const salt = randomUUID().replace(/-/g, '');
  const hash = scryptSync(password, salt, 32).toString('hex');
  return `${salt}$${hash}`;
}

export function verifyPassword(password, stored) {
  if (!stored || !stored.includes('$')) return false;
  const [salt, hash] = stored.split('$');
  const candidate = scryptSync(password, salt, 32).toString('hex');
  return timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(candidate, 'hex'));
}

export async function createPlayer(name, password) {
  const trimmed = String(name || '').trim();
  if (!trimmed) throw new Error('Informe um nome de jogador.');
  if (!password) throw new Error('Informe uma senha.');
  const pw = String(password);
  if (pw.length < 4) throw new Error('A senha precisa de pelo menos 4 caracteres.');
  const existing = await query('SELECT id, password_hash FROM players WHERE name = $1', [trimmed]);
  if (existing.rows.length > 0) {
    const row = existing.rows[0];
    if (!verifyPassword(pw, row.password_hash)) {
      throw new Error('Senha incorreta.');
    }
    const token = randomUUID();
    const { rows } = await query('UPDATE players SET token = $1 WHERE id = $2 RETURNING id, name', [token, row.id]);
    return { ...rows[0], token };
  }
  const token = randomUUID();
  const { rows } = await query(
    `INSERT INTO players (name, password_hash, token) VALUES ($1, $2, $3)
     RETURNING id, name`,
    [trimmed, hashPassword(pw), token],
  );
  return { ...rows[0], token };
}

function isObj(v) {
  return v && typeof v === 'object' && !Array.isArray(v);
}

function sanitizeBonus(bonus) {
  const clean = {};
  for (const key of ATTRIBUTE_KEYS) {
    const v = Number(bonus?.[key]);
    if (!Number.isNaN(v)) clean[key] = Math.max(-3, Math.min(3, v));
  }
  if ('escolha' in (bonus || {})) clean.escolha = Number(bonus.escolha) || 1;
  return clean;
}

const SKILL_TYPES = ['fisico', 'magia', 'cura', 'buff', 'defesa'];

export function normalizeRaceDef(def = {}) {
  const preset = RACES[def.id];
  const base = preset || {};
  const clean = {
    id: String(def.id || 'raca').slice(0, 40),
    nome: String(def.nome || base.nome || 'Raça').slice(0, 40),
    bonus: sanitizeBonus(isObj(def.bonus) ? def.bonus : base.bonus),
    passiva: String(def.passiva ?? base.passiva ?? '').slice(0, 300),
    efeito: isObj(def.efeito) ? def.efeito : base.efeito || {},
  };
  if ('escolha' in clean.bonus) {
    clean.choice = ATTRIBUTE_KEYS.includes(def.choice) ? def.choice : 'forca';
  }
  return clean;
}

export function normalizeClassDef(def = {}) {
  const preset = CLASSES[def.id];
  const arch = def.archetype && CLASSES[def.archetype] ? CLASSES[def.archetype] : null;
  const base = preset || arch || {};
  return {
    id: String(def.id || 'classe').slice(0, 40),
    nome: String(def.nome || base.nome || 'Classe').slice(0, 40),
    bonus: sanitizeBonus(isObj(def.bonus) ? def.bonus : base.bonus),
    hpPerLevel: clampInt(def.hpPerLevel ?? base.hpPerLevel ?? 8, 1, 30),
    mpPerLevel: clampInt(def.mpPerLevel ?? base.mpPerLevel ?? 5, 1, 30),
    levelUp: ATTRIBUTE_KEYS.includes(def.levelUp) ? def.levelUp : base.levelUp || 'forca',
    spellList: Array.isArray(def.spellList) ? def.spellList : base.spellList || [],
    archetype: def.archetype || base.id || 'guerreiro',
    primary: !!def.primary,
  };
}

export function normalizeSkill(s = {}) {
  return {
    ...normalizarMetadadosGolpe(s),
    id: String(s.id || s.nome || 'golpe').slice(0, 40),
    nome: String(s.nome || 'Golpe').slice(0, 40),
    tipo: SKILL_TYPES.includes(s.tipo) ? s.tipo : 'magia',
    poder: clampInt(s.poder ?? 100, 10, 1000),
    custo: clampInt(s.custo ?? 0, 0, 99),
    cooldown: clampInt(s.cooldown ?? 0, 0, 20),
    todos: !!s.todos,
    afetaAliados: !!s.afetaAliados,
    buffTipo: s.buffTipo === 'fisico' || s.buffTipo === 'magico' ? s.buffTipo : null,
    duracao: s.duracao ? clampInt(s.duracao, 1, 8) : null,
    // ALVO_TIPOS é um dicionário de rótulos; a ficha guarda a CHAVE (area, cone...).
    alvo: ALVO_TIPOS[s.alvo] ? s.alvo : null,
    alvos: s.alvos ? clampInt(s.alvos, 2, 10) : null,
    splash: s.splash ? clampFloat(s.splash, 0.1, 1) : null,
    danoMult: s.danoMult ? clampFloat(s.danoMult, 0.1, 1) : null,
    status: normalizeStatus(s.status),
    desc: String(s.desc || '').slice(0, 200),
  };
}

function normalizeStatus(st) {
  if (!isObj(st) || !STATUS_KEYS.includes(st.tipo)) return null;
  return {
    tipo: st.tipo,
    turnos: clampInt(st.turnos ?? 1, 1, 8),
    dano: clampInt(st.dano ?? 0, 0, 999),
    chance: clampFloat(st.chance ?? 1, 0.05, 1),
  };
}

function normalizeCondicao(c) {
  const tipos = ['danoRecebido', 'hpPct', 'kills', 'turnos', 'aliadosCaidos'];
  if (!isObj(c) || !tipos.includes(c.tipo)) return null;
  return { tipo: c.tipo, valor: Math.max(0, Number(c.valor) || 0) };
}

export function normalizeMegaSkill(s = null) {
  if (!isObj(s) || !s.nome) return null;
  const def = normalizeSkill(s);
  return {
    ...def,
    condicao: normalizeCondicao(s.condicao),
    modo:
      isObj(s.modo) && s.modo.turnos
        ? {
            turnos: clampInt(s.modo.turnos, 1, 10),
            danoMultPct: clampInt(s.modo.danoMultPct ?? 50, 0, 300),
          }
        : null,
  };
}

export function validateAttributes(attributes) {
  const cleaned = {};
  let total = 0;
  for (const key of ATTRIBUTE_KEYS) {
    const value = Number(attributes[key]);
    if (Number.isNaN(value)) throw new Error(`Atributo ${key} inválido.`);
    cleaned[key] = value;
    total += value;
  }
  if (total > POINTS_TO_DISTRIBUTE) {
    throw new Error(`A soma dos atributos não pode passar de ${POINTS_TO_DISTRIBUTE}. Você distribuiu ${total}.`);
  }
  for (const key of ATTRIBUTE_KEYS) {
    if (cleaned[key] < MIN_ATTRIBUTE || cleaned[key] > MAX_ATTRIBUTE) {
      throw new Error(`${key} deve estar entre ${MIN_ATTRIBUTE} e ${MAX_ATTRIBUTE}.`);
    }
  }
  return cleaned;
}

// Habilidades compradas com pontos excedentes (idiomas, especialização em arma
// e passivas extras). O cliente envia o catálogo pronto; aqui só sanitizamos.
const HABILIDADE_TIPOS = ['idioma', 'especializacao', 'passiva_extra'];
const CATEGORIAS_ARMA = ['corpo', 'distancia', 'fogo', 'magica'];
const MAX_HABILIDADES = 6;

export function normalizeHabilidade(h = {}) {
  const tipo = HABILIDADE_TIPOS.includes(h.tipo) ? h.tipo : null;
  if (!tipo) return null;
  const clean = {
    tipo,
    id: String(h.id || `${tipo}_${Date.now()}`).slice(0, 40),
    nome: String(h.nome || 'Habilidade').slice(0, 60),
    custo: clampInt(h.custo ?? 1, 1, 3),
  };
  if (tipo === 'especializacao') {
    if (!CATEGORIAS_ARMA.includes(h.categoria)) return null;
    clean.categoria = h.categoria;
  }
  if (tipo === 'passiva_extra' && isObj(h.efeito)) {
    const efeito = {};
    for (const [k, v] of Object.entries(h.efeito)) {
      const n = Number(v);
      if (!Number.isNaN(n)) efeito[k] = n;
    }
    clean.efeito = efeito;
  }
  return clean;
}

function normalizeHabilidades(list) {
  const arr = Array.isArray(list) ? list : [];
  if (arr.length > MAX_HABILIDADES) throw new Error(`Máximo de ${MAX_HABILIDADES} habilidades extras.`);
  const custoTotal = arr.reduce((s, h) => s + (Number(h.custo) || 0), 0);
  if (custoTotal > POINTS_TO_DISTRIBUTE) throw new Error('Custo das habilidades excede os pontos disponíveis.');
  return arr.map(normalizeHabilidade).filter(Boolean);
}

// Soma dos efeitos raciais + passivas extras (para multiplicadores de HP/MP).
function efeitosDaFicha(races, habilidades) {
  const out = {};
  for (const r of races || []) {
    for (const [k, v] of Object.entries(r.efeito || {})) out[k] = (out[k] || 0) + v;
  }
  for (const [k, v] of Object.entries(efeitosDeHabilidades(habilidades))) {
    out[k] = (out[k] || 0) + v;
  }
  return out;
}

function presetSkillsFrom(classes) {
  const out = [];
  for (const c of classes) {
    for (const id of c.spellList || []) {
      const s = SPELLS[id];
      if (!s) continue;
      const key = s.nome;
      if (out.some((x) => x.id === key)) continue;
      out.push({
        // Golpes de classe também entram na árvore já com metadados, sem
        // depender de um re-save pelo gerenciador.
        ...normalizarMetadadosGolpe({}),
        id: key,
        nome: s.nome,
        tipo: s.tipo === 'ataque' ? 'magia' : s.tipo,
        poder: Math.round((s.poder || 1) * 100),
        custo: s.custo || 0,
        cooldown: 0,
        todos: s.nome === 'Cura em Massa',
        // Multi-alvo do catálogo (área/cone/explosão).
        alvo: s.alvo || null,
        alvos: s.alvos || null,
        splash: s.splash || null,
        danoMult: s.danoMult || null,
        status: s.status ? { ...s.status } : null,
        desc: s.desc || '',
      });
    }
  }
  return out;
}

export function buildCharacterData(playerId, { name, gender, attributes, races, classes, passiva, desc, skills, ultimate, especial, equipment, habilidades, race, raceChoice, class: legacyClass }) {
  const trimmed = String(name).trim();
  if (!trimmed) throw new Error('Informe o nome do personagem.');

  const rawRaces = Array.isArray(races) && races.length ? races : [{ id: race || 'humano', choice: raceChoice }];
  if (rawRaces.length > 3) throw new Error('Máximo de 3 raças por personagem.');
  const normRaces = rawRaces.map(normalizeRaceDef);

  const rawClasses = Array.isArray(classes) && classes.length ? classes : [{ id: legacyClass || 'guerreiro' }];
  if (rawClasses.length > 2) throw new Error('Máximo de 2 classes por personagem.');
  const normClasses = rawClasses.map(normalizeClassDef);
  if (!normClasses.some((c) => c.primary)) normClasses[0].primary = true;

  const normGender = ['masculino', 'feminino'].includes(gender) ? gender : null;
  const normHabils = normalizeHabilidades(habilidades);

  const attrs = validateAttributes(attributes);
  // Arsenal: até 3 armas, uma por categoria (perto/distancia/utilitaria).
  const armasIn = equipment?.armas && typeof equipment.armas === 'object' ? equipment.armas : {};
  const armas = {
    perto: armasIn.perto ? { ...armasIn.perto } : null,
    distancia: armasIn.distancia ? { ...armasIn.distancia } : null,
    utilitaria: armasIn.utilitaria ? { ...armasIn.utilitaria } : null,
  };
  const armaPrimaria = armas.perto || armas.distancia || armas.utilitaria;
  const equipmentObj = {
    // arma (legado/ativa) aponta para a primária; armas guarda o arsenal.
    arma: armaPrimaria ? { ...armaPrimaria } : null,
    armas,
    armadura: equipment?.armadura ? { ...equipment.armadura } : null,
    acessorio: equipment?.acessorio ? { ...equipment.acessorio } : null,
  };
  for (const slot of EQUIPAMENTOS_MAGICOS_SLOTS) {
    equipmentObj[slot] = equipment?.[slot] ? { ...equipment[slot] } : null;
  }

  const stats = applyMaxMults(
    deriveStats(normClasses, 1, attrs, equipmentObj, normRaces),
    efeitosDaFicha(normRaces, normHabils),
  );
  const hpMax = stats.hpMax;
  const mpMax = stats.mpMax;

  const skillsList = dedupeSkillIds([
    ...presetSkillsFrom(normClasses),
    ...(Array.isArray(skills) ? skills.map(normalizeSkill) : []),
  ]);
  const primary = normClasses.find((c) => c.primary) || normClasses[0];

  return {
    playerId,
    name: trimmed,
    gender: normGender,
    class: primary.archetype || primary.id,
    race: normRaces[0].id,
    custom_class_name: primary.id !== primary.archetype ? primary.nome : null,
    races: normRaces,
    classes: normClasses,
    passiva: String(passiva || '').trim().slice(0, 300),
    desc: String(desc || '').trim().slice(0, 300),
    skills: skillsList,
    ultimate: normalizeMegaSkill(ultimate),
    especial: normalizeMegaSkill(especial),
    habilidades: normHabils,
    level: 1,
    xp: 0,
    hp_current: hpMax,
    hp_max: hpMax,
    mp_current: mpMax,
    mp_max: mpMax,
    attributes: attrs,
    equipment: equipmentObj,
    inventory: [
      potionItem('pocao_cura'),
      potionItem('pocao_cura'),
      potionItem('elixir_mana'),
    ],
    // `spells` é a lista de golpes efetivamente usáveis no combate. Golpes
    // da árvore com nível acima do atual ou bloqueados ficam só em `skills`.
    spells: golpesDisponiveis(skillsList, 1).map((s) => s.id),
  };
}

export function potionItem(id) {
  const p = POTIONS[id];
  return { id, nome: p.nome, tipo: 'pocao', cura: p.cura || null, mana: p.mana || null };
}

export async function createCharacter(input) {
  const data = buildCharacterData(input.playerId, input);
  const { rows } = await query(
    `INSERT INTO characters
      (player_id, name, gender, class, race, custom_class_name, races, classes, passiva, skills, ultimate, especial, habilidades,
       level, xp, hp_current, hp_max, mp_current, mp_max,
       attributes, equipment, inventory, spells, descricao)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24)
     RETURNING *`,
    [
      data.playerId,
      data.name,
      data.gender,
      data.class,
      data.race,
      data.custom_class_name,
      JSON.stringify(data.races),
      JSON.stringify(data.classes),
      data.passiva,
      JSON.stringify(data.skills),
      JSON.stringify(data.ultimate),
      JSON.stringify(data.especial),
      JSON.stringify(data.habilidades),
      data.level,
      data.xp,
      data.hp_current,
      data.hp_max,
      data.mp_current,
      data.mp_max,
      JSON.stringify(data.attributes),
      JSON.stringify(data.equipment),
      JSON.stringify(data.inventory),
      JSON.stringify(data.spells),
      data.desc,
    ],
  );
  return decorateCharacter(rows[0]);
}

// ── Editar ficha ────────────────────────────────────────────────────────────
// Reaproveita `buildCharacterData` para validar/normalizar os dados enviados,
// mas preserva o progresso da ficha (nível, XP, Corrupção e inventário). Os
// máximos de HP/MP são recalculados para o nível atual. Golpes da árvore que
// ainda não podem ser usados ficam em `skills`, fora de `spells`.
export function buildCharacterUpdate(existing, input) {
  const dados = buildCharacterData(existing.player_id || existing.playerId, input);
  const level = Math.max(1, Math.min(30, Math.floor(Number(existing.level) || 1)));
  const stats = applyMaxMults(
    deriveStats(dados.classes, level, dados.attributes, dados.equipment, dados.races),
    efeitosDaFicha(dados.races, dados.habilidades),
  );
  const atualOuMaximo = (valor, max) => {
    const n = Number(valor);
    return Number.isFinite(n) ? Math.max(0, Math.min(n, max)) : max;
  };
  return {
    ...existing,
    name: dados.name,
    gender: dados.gender,
    class: dados.class,
    race: dados.race,
    custom_class_name: dados.custom_class_name,
    races: dados.races,
    classes: dados.classes,
    passiva: dados.passiva,
    // Editor antigo não envia `desc`: não apaga a descrição já salva.
    desc: input.desc === undefined ? (existing.desc || '') : dados.desc,
    skills: dados.skills,
    ultimate: dados.ultimate,
    especial: dados.especial,
    habilidades: dados.habilidades,
    attributes: dados.attributes,
    equipment: dados.equipment,
    spells: golpesDisponiveis(dados.skills, level).map((s) => s.id),
    level,
    xp: Number(existing.xp) || 0,
    hp_max: stats.hpMax,
    mp_max: stats.mpMax,
    hp_current: atualOuMaximo(existing.hp_current, stats.hpMax),
    mp_current: atualOuMaximo(existing.mp_current, stats.mpMax),
  };
}

export async function updateCharacter(characterId, playerId, input) {
  const existing = await getCharacter(characterId);
  if (!existing) throw new Error('Personagem não encontrado.');
  if (playerId && existing.player_id && existing.player_id !== playerId) {
    throw new Error('Este personagem não é seu.');
  }
  const c = buildCharacterUpdate(existing, input);
  const { rowCount } = await query(
    `UPDATE characters
        SET name = $1, gender = $2, class = $3, race = $4, custom_class_name = $5,
            races = $6, classes = $7, passiva = $8, skills = $9, ultimate = $10,
            especial = $11, habilidades = $12, attributes = $13, equipment = $14,
            spells = $15, hp_max = $16, mp_max = $17, hp_current = $18, mp_current = $19,
            descricao = $20
      WHERE id = $21 AND player_id = $22`,
    [
      c.name, c.gender, c.class, c.race, c.custom_class_name,
      JSON.stringify(c.races), JSON.stringify(c.classes), c.passiva,
      JSON.stringify(c.skills), JSON.stringify(c.ultimate), JSON.stringify(c.especial),
      JSON.stringify(c.habilidades), JSON.stringify(c.attributes), JSON.stringify(c.equipment),
      JSON.stringify(c.spells), c.hp_max, c.mp_max, c.hp_current, c.mp_current,
      c.desc,
      characterId, playerId,
    ],
  );
  if (!rowCount) throw new Error('Não foi possível editar este personagem.');
  return getCharacter(characterId);
}

// ── Excluir ficha ───────────────────────────────────────────────────────────
// O banco apaga em cascata gemas, cooldowns e histórico de Corrupção; aqui só
// garantimos que o dono da ficha é quem está excluindo.
export async function deleteCharacter(characterId, playerId) {
  const char = await getCharacter(characterId);
  if (!char) throw new Error('Personagem não encontrado.');
  if (playerId && char.player_id && char.player_id !== playerId) {
    throw new Error('Este personagem não é seu.');
  }
  const result = playerId
    ? await query('DELETE FROM characters WHERE id = $1 AND player_id = $2', [characterId, playerId])
    : await query('DELETE FROM characters WHERE id = $1', [characterId]);
  if (!result.rowCount) throw new Error('Não foi possível excluir este personagem.');
  return { ok: true, id: characterId };
}

export async function listCharacters(playerId) {
  const { rows } = await query(
    'SELECT * FROM characters WHERE player_id = $1 ORDER BY created_at DESC',
    [playerId],
  );
  return rows.map(decorateCharacter);
}

export async function getCharacter(id) {
  const { rows } = await query('SELECT * FROM characters WHERE id = $1', [id]);
  return rows[0] ? decorateCharacter(rows[0]) : null;
}

function decorateCharacter(row) {
  return {
    ...row,
    attributes: jsonOrObj(row.attributes),
    equipment: jsonOrObj(row.equipment),
    inventory: jsonOrObj(row.inventory),
    spells: jsonOrObj(row.spells),
    races: jsonOrObj(row.races) || [],
    classes: jsonOrObj(row.classes) || [],
    passiva: row.passiva || '',
    desc: row.descricao || '',
    skills: jsonOrObj(row.skills) || [],
    ultimate: jsonOrObj(row.ultimate) || null,
    especial: jsonOrObj(row.especial) || null,
    habilidades: jsonOrObj(row.habilidades) || [],
    gender: row.gender || null,
    // Corrupção (0–100). Zero quando a coluna ainda não existia (bancos antigos).
    corrupcao: Math.max(
      CORRUPCAO_MIN,
      Math.min(CORRUPCAO_MAX, Number(row.corrupcao) || 0),
    ),
    // Vivianita: estado aditivo por personagem (padrão quando coluna é nova).
    vivianita: estadoVivianitaDe(jsonOrObj(row.vivianita)),
  };
}

/** Persiste o estado da Vivianita ao fim de uma batalha, sem tocar outros campos. */
export async function sincronizarEstadoVivianita(battle) {
  for (const p of battle?.participants || []) {
    if (p.isMonster || !p.characterId || !p.vivianita) continue;
    await query(
      'UPDATE characters SET vivianita = $1 WHERE id = $2',
      [JSON.stringify(estadoVivianitaDe(p)), p.characterId],
    );
  }
}

function jsonOrObj(value) {
  if (value === null || value === undefined) return null;
  return typeof value === 'string' ? JSON.parse(value) : value;
}

// Slots de arma do arsenal: cada categoria tem o próprio slot (uma arma por vez).
const SLOT_ARMA = {
  arma_perto: 'perto',
  arma_distancia: 'distancia',
  arma_utilitaria: 'utilitaria',
};
// Slots próprios dos equipamentos mágicos (aditivo ao arsenal e aos 2 slots de proteção).
const SLOT_MAGICO = Object.fromEntries(
  EQUIPAMENTOS_MAGICOS_SLOTS.map((tipo) => [tipo, tipo]),
);

export async function equipItem(characterId, slot, itemId) {
  const char = await getCharacter(characterId);
  if (!char) throw new Error('Personagem não encontrado.');

  const categoria = SLOT_ARMA[slot] || (slot === 'arma' ? 'perto' : null);
  const isAcessorio = slot === 'acessorio';
  const isArmadura = slot === 'armadura';
  const tipoMagico = SLOT_MAGICO[slot] || null;
  if (!categoria && !isAcessorio && !isArmadura && !tipoMagico) {
    throw new Error('Slot de equipamento inválido.');
  }
  const inventory = Array.isArray(char.inventory) ? [...char.inventory] : [];
  let item = null;
  let itemFromInventoryIndex = -1;
  if (itemId) {
    // Equipamento craftado: a cópia do inventário é a fonte da verdade e
    // carrega `atributosFinais`, materiais, durabilidade, gemas e slots.
    const wanted = String(itemId);
    const idx = inventory.findIndex((it) => it && String(it.id) === wanted);
    if (idx >= 0) {
      const invItem = inventory[idx];
      const categoriaItem = invItem.categoria
        || (invItem.alcance === 'corpo' ? 'perto' : 'distancia');
      const tipoOk = tipoMagico
        ? invItem.tipo === tipoMagico
        : categoria
          ? (invItem.tipo === 'arma' || invItem.tipo === 'arma_fogo') && categoriaItem === categoria
          : isAcessorio
            ? invItem.tipo === 'acessorio'
            : invItem.tipo === 'armadura';
      if (!tipoOk) throw new Error('Este item não pode ser equipado neste slot.');
      item = { ...invItem };
      itemFromInventoryIndex = idx;
    }
  }
  if (!item && itemId) {
    if (categoria) {
      itemId = String(itemId);
      const preset = EQUIPMENT.canoes?.[itemId] || EQUIPMENT.armas[itemId];
      item =
        preset && preset.categoria === categoria
          ? { id: itemId, ...preset }
          : null;
      if (!item) {
        const custom = await getCustomEquipment(itemId);
        if (custom && custom.tipo === 'arma') {
          const catCustom =
            custom.categoria || (custom.alcance === 'corpo' ? 'perto' : 'distancia');
          if (catCustom !== categoria) {
            throw new Error(`Este item não é uma arma de ${categoria}.`);
          }
          item = {
            id: custom.id,
            nome: custom.nome,
            tipo: 'arma',
            categoria,
            danoBase: custom.dano_base,
            defesa: custom.defesa,
            bonus: custom.bonus || {},
            penalidade: custom.penalidade || {},
            maleficio: custom.maleficio || '',
          };
        }
      }
    } else if (tipoMagico) {
      itemId = String(itemId);
      const custom = await getCustomEquipment(itemId);
      if (custom && custom.tipo === tipoMagico) {
        item = {
          id: custom.id,
          nome: custom.nome,
          tipo: tipoMagico,
          defesa: custom.defesa || 0,
          bonus: custom.bonus || {},
          penalidade: custom.penalidade || {},
          maleficio: custom.maleficio || '',
          socketSlots: custom.socket_slots ?? custom.socketSlots ?? 0,
        };
      }
    } else if (isAcessorio) {
      itemId = String(itemId);
      const preset = EQUIPMENT.acessorios?.[itemId];
      item = preset ? { id: itemId, ...preset } : null;
      if (!item) {
        const custom = await getCustomEquipment(itemId);
        if (custom && custom.tipo === 'acessorio') {
          item = {
            id: custom.id,
            nome: custom.nome,
            tipo: 'acessorio',
            bonus: custom.bonus || {},
            penalidade: custom.penalidade || {},
            maleficio: custom.maleficio || '',
            socketSlots: custom.socket_slots ?? custom.socketSlots ?? 0,
          };
        }
      }
    } else {
      itemId = String(itemId);
      const preset = EQUIPMENT.armaduras[itemId];
      item = preset ? { id: itemId, ...preset } : null;
      if (!item) {
        const custom = await getCustomEquipment(itemId);
        if (custom && custom.tipo === 'armadura') {
          item = {
            id: custom.id,
            nome: custom.nome,
            tipo: 'armadura',
            defesa: custom.defesa,
            bonus: custom.bonus || {},
            penalidade: custom.penalidade || {},
            maleficio: custom.maleficio || '',
          };
        }
      }
    }
    if (!item) throw new Error('Item não existe.');
  }

  // Ao trocar um equipamento, as gemas encaixadas no item antigo voltam para o
  // inventário do personagem (mesmo estado). Sem isso, trocar de arma destruía
  // as gemas equipadas — perda silenciosa e irreversível.
  const oldCategoryItem = categoria ? char.equipment?.armas?.[categoria] : null;
  const oldPrimary = char.equipment?.arma;
  let oldItem = tipoMagico
    ? char.equipment?.[tipoMagico]
    : categoria
      ? oldCategoryItem || (categoria === 'perto' ? oldPrimary : null)
      : isAcessorio
        ? char.equipment?.acessorio
        : char.equipment?.armadura;
  // Fichas antigas podem ter as gemas apenas no objeto `arma` (primário),
  // enquanto `armas.<categoria>` ficou sem elas. Nesse caso, o primário é a
  // fonte da verdade.
  if (
    categoria &&
    oldCategoryItem &&
    oldPrimary &&
    oldCategoryItem.id === oldPrimary.id &&
    (oldPrimary.socketedGems || []).some(Boolean)
  ) {
    oldItem = oldPrimary;
  }
  if (oldItem && item && oldItem.id === item.id) {
    // Reequipar o mesmo item: preserva as gemas já encaixadas.
    item = {
      ...item,
      socketedGems: oldItem.socketedGems || [],
      socketedGemEstados: oldItem.socketedGemEstados || [],
    };
  } else if (oldItem?.socketedGems?.length) {
    const estados = oldItem.socketedGemEstados || [];
    for (let i = 0; i < oldItem.socketedGems.length; i += 1) {
      const gemId = oldItem.socketedGems[i];
      if (!gemId) continue;
      await addGemToInventory(characterId, gemId, estados[i] || 'polido');
    }
  }

  // Fichas antigas (e equipamentos escolhidos na criação) podem ter o item
  // equipado sem uma cópia no inventário. Ao trocar ou remover, devolve o item
  // ao inventário para que ele não desapareça e possa ser equipado de novo.
  if (
    oldItem?.id &&
    (!item || item.id !== oldItem.id) &&
    !inventory.some((it) => it && it.id === oldItem.id)
  ) {
    const { socketedGems: _sg, socketedGemEstados: _sge, ...oldCopy } = oldItem;
    inventory.push(oldCopy);
  }

  // O item que veio do inventário passa a estar equipado, então sai da lista.
  // Ao desequipar/trocar, a cópia é devolvida pelo bloco acima.
  if (itemFromInventoryIndex >= 0) inventory.splice(itemFromInventoryIndex, 1);

  let equipment;
  if (categoria) {
    const armas = { ...((char.equipment && char.equipment.armas) || {}) };
    // Propaga as gemas do primário para a cópia da categoria. Isso protege
    // fichas antigas em que só `equipment.arma` tinha as gemas: ao equipar uma
    // arma de outra categoria, o primário continua equipado e não pode perder
    // as gemas ao ser reconstruído a partir de `armas.<categoria>`.
    const primarioComGemas = char.equipment?.arma;
    if (primarioComGemas?.id && (primarioComGemas.socketedGems || []).some(Boolean)) {
      for (const cat of Object.keys(armas)) {
        if (armas[cat]?.id === primarioComGemas.id) {
          armas[cat] = {
            ...armas[cat],
            socketedGems: primarioComGemas.socketedGems,
            socketedGemEstados: primarioComGemas.socketedGemEstados,
          };
        }
      }
    }
    armas[categoria] = item;
    const armaPrimaria = armas.perto || armas.distancia || armas.utilitaria;
    equipment = { ...(char.equipment || {}), armas, arma: armaPrimaria ? { ...armaPrimaria } : null };
  } else if (tipoMagico) {
    equipment = { ...(char.equipment || {}), [tipoMagico]: item };
  } else if (isAcessorio) {
    equipment = { ...(char.equipment || {}), acessorio: item };
  } else {
    equipment = { ...(char.equipment || {}), armadura: item };
  }

  const stats = applyMaxMults(
    deriveStats(char.classes, char.level, char.attributes, equipment, char.races),
    efeitosDaFicha(char.races, char.habilidades),
  );
  const hpMax = stats.hpMax;
  const mpMax = stats.mpMax;
  await query(
    `UPDATE characters SET equipment = $1, inventory = $2, hp_max = $3, mp_max = $4, hp_current = $5, mp_current = $6 WHERE id = $7`,
    [
      JSON.stringify(equipment),
      JSON.stringify(inventory),
      hpMax,
      mpMax,
      Math.min(char.hp_current, hpMax),
      Math.min(char.mp_current, mpMax),
      characterId,
    ],
  );
  return getCharacter(characterId);
}

// ── Forja: item craftado no inventário ─────────────────────────────────────
// O cálculo completo (materiais/composição) acontece no cliente. O servidor
// valida o formato, limita valores e grava o item com um id único, para não
// misturar duas peças iguais no inventário.
const TIPOS_ITEM_CRAFTADO = new Set([
  'arma', 'arma_fogo', 'armadura', 'acessorio',
  'cajado', 'varinha', 'grimorio', 'orbe', 'catalisador',
]);
const CATEGORIAS_ITEM_ARMA = ['perto', 'distancia', 'utilitaria'];
const ALCANCES_ITEM = ['corpo', 'medio', 'longo'];

function textoLimitado(valor, max = 200) {
  if (valor == null) return '';
  return String(valor).trim().slice(0, max);
}

function copiarNumero(destino, chave, item, { min = 0, max = 1e9, inteiro = false } = {}) {
  if (item[chave] == null) return;
  const numero = Number(item[chave]);
  if (!Number.isFinite(numero)) return;
  destino[chave] = Math.max(min, Math.min(max, inteiro ? Math.round(numero) : numero));
}

function mapaAtributos(valor) {
  if (!isObj(valor)) return {};
  const limpo = {};
  for (const [chave, bruto] of Object.entries(valor)) {
    if (!ATTRIBUTE_KEYS.includes(chave)) continue;
    const numero = Number(bruto);
    if (!Number.isFinite(numero)) continue;
    limpo[chave] = Math.max(-99, Math.min(99, Math.round(numero)));
  }
  return limpo;
}

const ESTADOS_GEMA = new Set(['bruta', 'lapidada', 'polido', 'perfeita', 'destruida']);

// `socketedGems` é indexado por slot: posições vazias viram null. Mantemos o
// tamanho para não deslocar as gemas já encaixadas.
function listaGemas(valor, max = 20) {
  if (!Array.isArray(valor)) return [];
  return valor.slice(0, max).map((g) => textoLimitado(g, 60) || null);
}

// Alinha os estados com a lista de gemas; qualquer estado desconhecido vira
// null e o desencaixe cai no fallback 'polido'.
function listaEstadosGema(valor, total, max = 20) {
  const origem = Array.isArray(valor) ? valor : [];
  const limite = Math.max(0, Math.min(Number(total) || 0, max));
  const lista = origem.slice(0, limite).map((e) => (ESTADOS_GEMA.has(e) ? e : null));
  while (lista.length < limite) lista.push(null);
  return lista;
}

function idDeMaterial(valor) {
  if (!valor) return null;
  return typeof valor === 'string' ? valor : valor.id || null;
}

// Runas persistidas: no máximo 2 elementos válidos e diferentes. A regra do
// Aço Rúnico é derivada dos materiais gravados no próprio item, nunca de um
// campo enviado pelo cliente. Efeitos individuais continuam pendentes.
function listaRunasValidadas(item) {
  if (!Array.isArray(item?.runas)) return [];
  const elementos = item.runas
    .slice(0, 2)
    .map((runa) => {
      const bruto = typeof runa === 'string' ? runa : runa?.elemento || runa?.id || null;
      return getElementoRuna(bruto)?.id || null;
    })
    .filter(Boolean);
  const materiais = item?.materiais || {};
  const temAcoRunico = [materiais.primario, materiais.secundario]
    .map(idDeMaterial)
    .includes('acoRunico');
  const validacao = validarRunas(elementos, temAcoRunico);
  if (!validacao.ok) {
    throw new Error(`Runas inválidas: ${validacao.erros.join(' ')}`);
  }
  return elementos.map((elemento) => ({ elemento }));
}

function objetoLimitado(valor, maxJson = 20000) {
  if (!isObj(valor)) return null;
  try {
    return JSON.stringify(valor).length <= maxJson ? valor : null;
  } catch {
    return null;
  }
}

function gerarIdItemCraftado(base, inventario = []) {
  const prefixo = textoLimitado(base, 40).replace(/[^a-zA-Z0-9_-]/g, '') || 'crafted';
  const usados = new Set((inventario || []).map((it) => it && it.id));
  let id = `${prefixo}-${Date.now()}-${randomUUID().slice(0, 8)}`;
  let sufixo = 1;
  while (usados.has(id)) {
    id = `${prefixo}-${Date.now()}-${randomUUID().slice(0, 8)}-${sufixo}`;
    sufixo += 1;
  }
  return id;
}

export function sanitizarItemCraftado(item, inventario = [], { atualizar = false } = {}) {
  if (!isObj(item)) throw new Error('Item craftado inválido.');
  const nome = textoLimitado(item.nome, 120);
  if (!nome) throw new Error('O item craftado precisa de nome.');
  const tipo = TIPOS_ITEM_CRAFTADO.has(item.tipo) ? item.tipo : null;
  if (!tipo) throw new Error('Tipo de item craftado inválido.');
  const categoria = CATEGORIAS_ITEM_ARMA.includes(item.categoria) ? item.categoria : null;
  if ((tipo === 'arma' || tipo === 'arma_fogo') && !categoria) {
    throw new Error('Categoria de arma inválida.');
  }

  const socketedGems = listaGemas(item.socketedGems);
  const socketedGemEstados = listaEstadosGema(item.socketedGemEstados, socketedGems.length);
  const runas = listaRunasValidadas(item);

  const salvo = {
    id: atualizar
      ? textoLimitado(item.id, 80)
      : gerarIdItemCraftado(item.id, inventario),
    nome,
    tipo,
    raridade: textoLimitado(item.raridade, 30) || null,
    bonus: mapaAtributos(item.bonus),
    penalidade: mapaAtributos(item.penalidade),
    materiais: objetoLimitado(item.materiais),
    gemasSlotadas: Array.isArray(item.gemasSlotadas)
      ? item.gemasSlotadas.slice(0, 20).map((g) => ({
        slot: Math.max(0, Math.round(Number(g?.slot) || 0)),
        gemaId: textoLimitado(g?.gemaId, 60) || null,
      }))
      : [],
    socketedGems,
    socketedGemEstados,
    runas,
    descricao: textoLimitado(item.descricao, 2000) || null,
    subcategoria: textoLimitado(item.subcategoria, 30) || null,
    categoria,
    honrineoAplicado: item.honrineoAplicado === true,
  };

  // `atributosFinais` só entra quando tem conteúdo: se ficasse vazio, o
  // cálculo de atributos ignoraria o bônus-base do equipamento.
  const atributosFinais = mapaAtributos(item.atributosFinais);
  if (Object.keys(atributosFinais).length) salvo.atributosFinais = atributosFinais;

  copiarNumero(salvo, 'peso', item, { max: 1000 });
  copiarNumero(salvo, 'slots', item, { max: 20, inteiro: true });
  copiarNumero(salvo, 'socketSlots', item, { max: 20, inteiro: true });
  copiarNumero(salvo, 'custo', item, { max: 1e9 });
  copiarNumero(salvo, 'usosMax', item, { max: 99, inteiro: true });
  copiarNumero(salvo, 'recargaTurnos', item, { max: 99, inteiro: true });
  copiarNumero(salvo, 'danoBase', item, { max: 999 });
  // Campos de combate do equipamento-base. Sem eles a armadura craftada perde
  // a defesa e a arma craftada perde alcance, elemento, efeito e área.
  copiarNumero(salvo, 'defesa', item, { max: 999, inteiro: true });
  copiarNumero(salvo, 'alvos', item, { min: 1, max: 10, inteiro: true });
  copiarNumero(salvo, 'splash', item, { min: 0, max: 1 });
  copiarNumero(salvo, 'recarga', item, { min: 0, max: 99, inteiro: true });
  if (ALCANCES_ITEM.includes(item.alcance)) salvo.alcance = item.alcance;
  if (ELEMENTOS.includes(item.elemento)) salvo.elemento = item.elemento;
  if (typeof item.alvo === 'string' && Object.prototype.hasOwnProperty.call(ALVO_TIPOS, item.alvo)) {
    salvo.alvo = item.alvo;
  }
  const efeito = objetoLimitado(item.efeito, 5000);
  if (efeito) salvo.efeito = efeito;
  // Perfil mecânico normalizado da forja (bônus/resistência/chance/status).
  // Preservado para que o combate online use as mesmas regras do offline.
  const perfilMecanico = objetoLimitado(item.perfilMecanico, 20000);
  if (perfilMecanico) salvo.perfilMecanico = perfilMecanico;
  copiarNumero(salvo, 'durabilidade', item, { max: 1e6, inteiro: true });
  copiarNumero(salvo, 'durabilidadeMax', item, { max: 1e6, inteiro: true });
  copiarNumero(salvo, 'melhoriaNivel', item, { max: 100, inteiro: true });
  copiarNumero(salvo, 'custoMelhoria', item, { max: 1e9 });
  // Metadados aditivos de equipamentos criados no Registro: preservam as regras
  // configuráveis de melhoria por material após o craft e a melhoria (+N).
  if (item.origem === 'custom') salvo.origem = 'custom';
  if (item.customEquipmentId) salvo.customEquipmentId = textoLimitado(item.customEquipmentId, 80);
  const melhoriasPorMaterial = objetoLimitado(item.melhoriasPorMaterial, 8000);
  if (melhoriasPorMaterial) salvo.melhoriasPorMaterial = melhoriasPorMaterial;

  if (atualizar && !salvo.id) throw new Error('Item a atualizar sem id.');
  return salvo;
}

export async function craftItem(characterId, playerId, item) {
  const char = await getCharacter(characterId);
  if (!char) throw new Error('Personagem não encontrado.');
  if (playerId && char.player_id && char.player_id !== playerId) {
    throw new Error('Acesso negado.');
  }

  const inventory = Array.isArray(char.inventory) ? [...char.inventory] : [];
  const atualizar = item?.modo === 'atualizar';
  let indice = -1;
  if (atualizar) {
    indice = inventory.findIndex((it) => it && String(it.id) === String(item.id));
    if (indice < 0) throw new Error('Item não encontrado no inventário.');
  }

  const salvo = sanitizarItemCraftado(item, inventory, { atualizar });
  if (indice >= 0) inventory[indice] = salvo;
  else inventory.push(salvo);

  await query('UPDATE characters SET inventory = $1 WHERE id = $2', [
    JSON.stringify(inventory),
    characterId,
  ]);
  return salvo;
}

export async function grantRewards(battle) {
  for (const p of battle.participants) {
    if (p.xpGained <= 0) continue;
    const char = await getCharacter(p.characterId);
    if (!char) continue;

    const xp = char.xp + p.xpGained;
    let level = char.level;
    let newXp = xp;
    while (newXp >= level * 100) {
      newXp -= level * 100;
      level += 1;
    }

    const levelsGained = level - char.level;
    // Estilo FF/Pokémon: todos os atributos sobem juntos a cada nível.
    const attributes = aplicarCrescimentoNivel(char.attributes, levelsGained);
    // `spells` é derivado da árvore: subir de nível pode liberar golpes.
    const spells = levelsGained > 0
      ? golpesDisponiveis(char.skills, level).map((s) => s.id)
      : char.spells;

    const stats = applyMaxMults(
      deriveStats(char.classes, level, attributes, char.equipment, char.races),
      efeitosDaFicha(char.races, char.habilidades),
    );
    const hpMax = stats.hpMax;
    const mpMax = stats.mpMax;

    const coins = 100 + (p.kills || 0) * 25;
    const playerId = char.player_id;

    // Drop de gema ao final da batalha (somente personagens de jogadores).
    if (!p.isMonster && playerId) {
      try {
        const dificuldade = battle.dungeonId ? 'masmorra' : 'normal';
        const drop = rollGemDrop(dificuldade);
        if (drop) {
          await addGemToInventory(p.characterId, drop.gemId, drop.estado || 'polido');
        }
      } catch (e) {
        // Um drop falho nunca deve bloquear XP/moedas.
        console.error('[gems] falha ao conceder drop:', e.message);
      }
    }

    await query(
      `UPDATE characters
       SET xp = $1, level = $2, hp_max = $3, mp_max = $4, hp_current = $5, mp_current = $6,
           attributes = $7, spells = $8, wins = wins + 1
       WHERE id = $9`,
      [
        newXp,
        level,
        hpMax,
        mpMax,
        Math.min(char.hp_current + (hpMax - char.hp_max), hpMax),
        Math.min(char.mp_current + (mpMax - char.mp_max), mpMax),
        JSON.stringify(attributes),
        JSON.stringify(spells),
        p.characterId,
      ],
    );
    if (playerId && coins > 0) {
      await query('UPDATE players SET wallet_cents = (wallet_cents + $1) WHERE id = $2', [coins, playerId]);
    }
  }
}

// ── Subir de nível manualmente (mesma regra do grantRewards) ───────────
// Custa level × 100 de XP, dá +1 nível e +1 no atributo da classe primária.
// Função pura (sem banco) para reuso e testes; o UPDATE fica no levelUpCharacter.
export function aplicarLevelUpManual(char) {
  const level = char.level || 1;
  const xp = char.xp || 0;
  const cost = level * 100;
  if (xp < cost) {
    return { ok: false, error: `XP insuficiente: precisa de ${cost} (tem ${xp}).`, cost };
  }
  // Estilo FF/Pokémon: todos os atributos sobem juntos.
  const attributes = aplicarCrescimentoNivel(char.attributes, 1);
  const stats = applyMaxMults(
    deriveStats(char.classes || [], level + 1, attributes, char.equipment || {}, char.races || []),
    efeitosDaFicha(char.races, char.habilidades),
  );
  return {
    ok: true,
    cost,
    character: {
      ...char,
      level: level + 1,
      xp: xp - cost,
      attributes,
      // Árvore: o cache `spells` acompanha o nível, como em create/update.
      spells: golpesDisponiveis(char.skills, level + 1).map((s) => s.id),
      hp_max: stats.hpMax,
      mp_max: stats.mpMax,
      hp_current: Math.min(char.hp_current ?? stats.hpMax, stats.hpMax),
      mp_current: Math.min(char.mp_current ?? stats.mpMax, stats.mpMax),
    },
  };
}

export async function levelUpCharacter(characterId, playerId) {
  const char = await getCharacter(characterId);
  if (!char) throw new Error('Personagem não encontrado.');
  if (playerId && char.player_id && char.player_id !== playerId) {
    throw new Error('Este personagem não é seu.');
  }
  const r = aplicarLevelUpManual(char);
  if (!r.ok) throw new Error(r.error);
  const c = r.character;
  await query(
    `UPDATE characters
     SET xp = $1, level = $2, hp_max = $3, mp_max = $4, hp_current = $5, mp_current = $6,
         attributes = $7, spells = $8
     WHERE id = $9`,
    [c.xp, c.level, c.hp_max, c.mp_max, c.hp_current, c.mp_current, JSON.stringify(c.attributes), JSON.stringify(c.spells), characterId],
  );
  return getCharacter(characterId);
}

// ── Corrupção do Ruidium (persistida, 0–100) ────────────────────────────
// O estágio e as penalidades são sempre derivados de `game/corrupcao.js`.
// Não existe recuperação automática: cada ganho/perda exige um motivo oficial.
async function registrarHistoricoCorrupcao(characterId, pontosAnteriores, pontosNovos, tipo, motivo) {
  const delta = pontosNovos - pontosAnteriores;
  if (delta === 0) return;
  await query(
    `INSERT INTO character_corruption_history
       (character_id, pontos_anteriores, pontos_novos, delta, tipo, motivo)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [characterId, pontosAnteriores, pontosNovos, delta, tipo, motivo || null],
  );
}

export async function setCorrupcao(characterId, pontos, { tipo = 'ajuste', motivo = 'Ajuste manual do mestre' } = {}) {
  const char = await getCharacter(characterId);
  if (!char) throw new Error('Personagem não encontrado.');
  const anterior = Number(char.corrupcao) || 0;
  const valor = Math.max(
    CORRUPCAO_MIN,
    Math.min(CORRUPCAO_MAX, Math.trunc(Number(pontos) || 0)),
  );
  if (valor !== anterior) {
    await query('UPDATE characters SET corrupcao = $1 WHERE id = $2', [valor, characterId]);
    await registrarHistoricoCorrupcao(characterId, anterior, valor, tipo, motivo);
  }
  return getCharacter(characterId);
}

export async function ganharCorrupcao(characterId, motivoOuPontos) {
  const char = await getCharacter(characterId);
  if (!char) throw new Error('Personagem não encontrado.');
  const r = adicionarCorrupcao(char.corrupcao || 0, motivoOuPontos);
  if (!r.ok) throw new Error(r.motivo);
  const motivoNome = typeof motivoOuPontos === 'number'
    ? `Ganho manual de ${motivoOuPontos} ponto(s)`
    : (CORRUPCAO_GANHOS[motivoOuPontos]?.nome || 'Ganho de Corrupção');
  return {
    personagem: await setCorrupcao(characterId, r.pontos, {
      tipo: 'ganho',
      motivo: `${motivoNome} (+${r.ganho})`,
    }),
    estado: r.estado,
    mudouEstagio: r.mudouEstagio,
    ganho: r.ganho,
  };
}

export async function recuperarCorrupcaoPersonagem(characterId, metodo) {
  const char = await getCharacter(characterId);
  if (!char) throw new Error('Personagem não encontrado.');
  const r = recuperarCorrupcao(char.corrupcao || 0, metodo);
  if (!r.ok) throw new Error(r.motivo);
  return {
    personagem: await setCorrupcao(characterId, r.pontos, {
      tipo: 'recuperacao',
      motivo: r.recuperacao.nome,
    }),
    estado: r.estado,
    mudouEstagio: r.mudouEstagio,
    recuperacao: r.recuperacao,
  };
}

export function estadoCorrupcaoDoPersonagem(char) {
  return calcularEstadoCorrupcao(char?.corrupcao || 0);
}

export async function getHistoricoCorrupcao(characterId, limite = 50) {
  const max = Math.max(1, Math.min(200, Math.trunc(Number(limite) || 50)));
  const { rows } = await query(
    `SELECT id, pontos_anteriores, pontos_novos, delta, tipo, motivo, criado_em
       FROM character_corruption_history
      WHERE character_id = $1
      ORDER BY criado_em DESC
      LIMIT $2`,
    [characterId, max],
  );
  return rows;
}

// ── Ajuste manual de nível do Mestre (PROVISÓRIO) ───────────────────────
// Sobe ou desce livremente (1..30): cada nível soma/d subtrai 1 no atributo
// da classe primária. Ao descer, o XP zera para não gerar nível grátis.
export const NIVEL_MANUAL_MIN = 1;
export const NIVEL_MANUAL_MAX = 30;

export function definirNivelManual(char, novoNivel) {
  const atual = char.level || 1;
  const alvo = Math.max(
    NIVEL_MANUAL_MIN,
    Math.min(NIVEL_MANUAL_MAX, Math.floor(Number(novoNivel) || atual)),
  );
  if (alvo === atual) return { ok: false, error: `O nível já é ${atual}.` };
  const diff = alvo - atual;
  // Estilo FF/Pokémon: todos os atributos sobem/descem juntos.
  const attributes = aplicarCrescimentoNivel(char.attributes, diff);
  const stats = applyMaxMults(
    deriveStats(char.classes || [], alvo, attributes, char.equipment || {}, char.races || []),
    efeitosDaFicha(char.races, char.habilidades),
  );
  return {
    ok: true,
    diff,
    character: {
      ...char,
      level: alvo,
      xp: diff < 0 ? 0 : char.xp || 0,
      attributes,
      // Ao descer de nível, golpes acima do novo nível voltam para a árvore.
      spells: golpesDisponiveis(char.skills, alvo).map((s) => s.id),
      hp_max: stats.hpMax,
      mp_max: stats.mpMax,
      hp_current: Math.min(char.hp_current ?? stats.hpMax, stats.hpMax),
      mp_current: Math.min(char.mp_current ?? stats.mpMax, stats.mpMax),
    },
  };
}

export async function setCharacterLevel(characterId, playerId, novoNivel) {
  const char = await getCharacter(characterId);
  if (!char) throw new Error('Personagem não encontrado.');
  if (playerId && char.player_id && char.player_id !== playerId) {
    throw new Error('Este personagem não é seu.');
  }
  const r = definirNivelManual(char, novoNivel);
  if (!r.ok) throw new Error(r.error);
  const c = r.character;
  await query(
    `UPDATE characters
     SET xp = $1, level = $2, hp_max = $3, mp_max = $4, hp_current = $5, mp_current = $6,
         attributes = $7, spells = $8
     WHERE id = $9`,
    [c.xp, c.level, c.hp_max, c.mp_max, c.hp_current, c.mp_current, JSON.stringify(c.attributes), JSON.stringify(c.spells), characterId],
  );
  return getCharacter(characterId);
}

export async function getWallet(playerId) {
  const { rows } = await query('SELECT wallet_cents, name FROM players WHERE id = $1', [playerId]);
  if (!rows.length) throw new Error('Jogador não encontrado.');
  return { cents: Number(rows[0].wallet_cents) || 0 };
}

export async function addWalletCents(playerId, cents) {
  await query('UPDATE players SET wallet_cents = wallet_cents + $1 WHERE id = $2', [cents, playerId]);
  return getWallet(playerId);
}

// Formata centavos (ℛ) para as moedas do jogo.
// 1 Prata = 100 ℛ | 1 Ouro = 1.000 ℛ | 1 Ouropla = 10.000 ℛ | 1 Platina = 100.000 ℛ
export function formatCoins(cents) {
  const c = Math.max(0, Number(cents) || 0);
  const platina = Math.floor(c / 100000);
  const ouropla = Math.floor((c % 100000) / 10000);
  const ouro = Math.floor((c % 10000) / 1000);
  const prata = Math.floor((c % 1000) / 100);
  const cobre = c % 100;
  const parts = [];
  if (platina) parts.push(`${platina} 🪙`);
  if (ouropla) parts.push(`${ouropla} 🟪`);
  if (ouro) parts.push(`${ouro} 🟡`);
  if (prata) parts.push(`${prata} ⚪`);
  if (cobre || parts.length === 0) parts.push(`${cobre} ℛ`);
  return parts.join(' ');
}

// Preços da loja (em cobre ℛ).
export const SHOP_ITEMS = {
  antidoto: { nome: 'Antídoto', tipo: 'item', preco: 50, removeStatus: 'veneno', desc: 'Remove o veneno.' },
  balsamo_de_fogo: { nome: 'Bálsamo de Fogo', tipo: 'item', preco: 60, removeStatus: 'queimadura', desc: 'Apaga queimaduras.' },
  kit_de_curativo: { nome: 'Kit de Curativo', tipo: 'item', preco: 50, removeStatus: 'sangramento', desc: 'Para o sangramento.' },
  elixir_antigelo: { nome: 'Elixir Antigelo', tipo: 'item', preco: 80, removeStatus: 'congelamento', desc: 'Rompe o gelo.' },
  pocao_cura_grande: { nome: 'Poção de Cura Grande', tipo: 'item', preco: 120, cura: 600, desc: 'Restaura 600 de HP.' },
  elixir_mana_grande: { nome: 'Elixir de Mana Grande', tipo: 'item', preco: 100, mana: 50, desc: 'Restaura 50 de MP.' },
};

// ── Sistema de Gemas ──────────────────────────────────

export async function getCharacterGems(characterId) {
  const { rows } = await query(
    'SELECT gem_id, estado FROM character_gems WHERE character_id = $1 ORDER BY created_at ASC',
    [characterId],
  );
  return rows.map((r) => r.gem_id);
}

export async function getCharacterGemsDetailed(characterId) {
  const { rows } = await query(
    'SELECT id, gem_id, estado FROM character_gems WHERE character_id = $1 ORDER BY created_at ASC',
    [characterId],
  );
  return rows;
}

// Adiciona gema ao inventário e retorna o id do registro
export async function addGemToInventory(characterId, gemId, estado = 'polido') {
  const { rows } = await query(
    'INSERT INTO character_gems (character_id, gem_id, estado) VALUES ($1, $2, $3) RETURNING id, gem_id, estado',
    [characterId, gemId, estado],
  );
  return rows[0];
}

export async function removeGemFromInventory(characterId, gemId, estado) {
  if (estado) {
    await query(
      'DELETE FROM character_gems WHERE id = (SELECT id FROM character_gems WHERE character_id = $1 AND gem_id = $2 AND estado = $3 ORDER BY created_at ASC LIMIT 1)',
      [characterId, gemId, estado],
    );
    return;
  }
  await query(
    'DELETE FROM character_gems WHERE id = (SELECT id FROM character_gems WHERE character_id = $1 AND gem_id = $2 ORDER BY created_at ASC LIMIT 1)',
    [characterId, gemId],
  );
}

// Mantém `equipment.arma` (primário, usado pela ficha) e `equipment.armas.<cat>`
// sincronizados. Sem isso, encaixar uma gema no primário deixava a cópia da
// categoria sem a gema, e trocar de arma perdia a gema.
export function syncArmasComGemas(equipment, equipSlot, item) {
  const updated = { ...(equipment || {}), [equipSlot]: item };
  if (equipSlot === 'arma' && equipment?.armas) {
    const armas = { ...equipment.armas };
    for (const cat of Object.keys(armas)) {
      const arma = armas[cat];
      if (arma && arma.id === item.id) {
        armas[cat] = {
          ...arma,
          socketedGems: item.socketedGems,
          socketedGemEstados: item.socketedGemEstados,
        };
      }
    }
    updated.armas = armas;
  }
  return updated;
}

export async function socketGem(characterId, slotKey, gemId) {
  const char = await getCharacter(characterId);
  if (!char) throw new Error('Personagem não encontrado.');

  const [equipSlot, slotIndexStr] = slotKey.split('_');
  const slotIndex = parseInt(slotIndexStr, 10);
  const item = char.equipment?.[equipSlot];
  if (!item) throw new Error('Nenhum equipamento neste slot.');
  const maxSlots = item.socketSlots || 0;
  if (slotIndex < 0 || slotIndex >= maxSlots) throw new Error('Slot inválido.');

  // Check gem is in inventory (prefere uma cópia já polida, se houver).
  const { rows: gemRows } = await query(
    `SELECT id, estado FROM character_gems
     WHERE character_id = $1 AND gem_id = $2
     ORDER BY (estado = 'bruta') ASC, created_at ASC
     LIMIT 1`,
    [characterId, gemId],
  );
  const gemaInv = gemRows[0];
  if (!gemaInv) throw new Error('Gema não encontrada no inventário.');
  if (gemaInv.estado === 'bruta') throw new Error('⚠️ Requer polimento antes de usar');

  // Check slot is empty
  const socketedGems = item.socketedGems || [];
  if (socketedGems[slotIndex]) throw new Error('Slot já possui uma gema.');

  // Remove a linha exata que foi usada.
  await query('DELETE FROM character_gems WHERE id = $1', [gemaInv.id]);

  // Add to socketed gems (guardando o estado para devolver igual ao desencaixar)
  socketedGems[slotIndex] = gemId;
  const socketedGemEstados = Array.isArray(item.socketedGemEstados)
    ? [...item.socketedGemEstados]
    : [];
  socketedGemEstados[slotIndex] = gemaInv.estado;
  const updatedEquipment = syncArmasComGemas(char.equipment, equipSlot, {
    ...item,
    socketedGems,
    socketedGemEstados,
  });
  await query(
    'UPDATE characters SET equipment = $1 WHERE id = $2',
    [JSON.stringify(updatedEquipment), characterId],
  );

  return getCharacter(characterId);
}

export async function unsocketGem(characterId, slotKey) {
  const char = await getCharacter(characterId);
  if (!char) throw new Error('Personagem não encontrado.');

  const [equipSlot, slotIndexStr] = slotKey.split('_');
  const slotIndex = parseInt(slotIndexStr, 10);
  const item = char.equipment?.[equipSlot];
  if (!item) throw new Error('Nenhum equipamento neste slot.');

  const socketedGems = item.socketedGems || [];
  const gemId = socketedGems[slotIndex];
  if (!gemId) throw new Error('Slot vazio.');

  // Devolve a gema ao inventário com o estado que ela tinha ao ser encaixada.
  const { rows: gemRows } = await query(
    'SELECT estado FROM character_gems WHERE character_id = $1 AND gem_id = $2 ORDER BY created_at DESC LIMIT 1',
    [characterId, gemId],
  );
  const estadoVolta =
    item.socketedGemEstados?.[slotIndex] ||
    gemRows[0]?.estado ||
    (gemIsRaw(gemId) ? 'bruta' : 'polido');
  await addGemToInventory(characterId, gemId, estadoVolta);

  // Remove from socketed gems
  socketedGems[slotIndex] = null;
  const socketedGemEstados = Array.isArray(item.socketedGemEstados)
    ? [...item.socketedGemEstados]
    : [];
  socketedGemEstados[slotIndex] = null;
  const updatedEquipment = syncArmasComGemas(char.equipment, equipSlot, {
    ...item,
    socketedGems,
    socketedGemEstados,
  });
  await query(
    'UPDATE characters SET equipment = $1 WHERE id = $2',
    [JSON.stringify(updatedEquipment), characterId],
  );

  return getCharacter(characterId);
}
