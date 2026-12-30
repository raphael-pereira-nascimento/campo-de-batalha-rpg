import { io } from 'socket.io-client';
import { gameData } from './offline/gameData.js';
import { isOffline, setServerStatus, saveOfflinePlayer, getOfflinePlayer, getOfflineCharacters, saveOfflineCharacter, deleteOfflineCharacter, getOfflineWallet, addOfflineCoins, getOfflineGems, addOfflineGem, removeOfflineGem, setOfflineGemEstado, listOfflineCustom, saveOfflineCustom, removeOfflineCustom } from './offline/storage.js';
import { offlineBattle } from './offline/battle.js';
import { MONSTERS } from './game/monsters.js';
import { gemIsRaw, getGemaById, GEM_LIST, GEMS, gemPrice, MINERA_VEIOS, polirPedra, verificarFusao } from './game/gems.js';
import { VEIOS_MATERIAIS, VEIOS_MATERIAIS_LIST, getVeioMaterialById, calcularDropsMonstro, calcularDropsChefe } from './game/mineracao.js';
import { precoEmCents } from './game/tools.js';
import { EQUIPMENT, POTIONS, deriveStats, applyMaxMults, aplicarCrescimentoNivel, efeitosDeHabilidades, TAVERN_DRINKS, TAVERN_FOODS } from './game/data.js';
import {
  CORRUPCAO_MIN,
  CORRUPCAO_MAX,
  CORRUPCAO_GANHOS,
  adicionarCorrupcao,
  recuperarCorrupcao,
  calcularEstadoCorrupcao,
} from './game/corrupcao.js';
import { EQUIPAMENTOS_MAGICOS_SLOTS } from './game/sistema.js';
import { consumivelParaInventario } from './game/customConsumables.js';
import { DUNGEONS } from './game/dungeons.js';
import { golpesDisponiveis } from './game/skillValidation.js';
import {
  estadoMundo,
  avancarDia as avancarDiaLocal,
  setDia as setDiaLocal,
  setTipoEclipse as setTipoEclipseLocal,
} from './game/calendar.js';

// Soma os efeitos mecânicos das raças + passivas extras da ficha.
function efeitosDaFicha(charOrPayload) {
  const out = {};
  for (const r of charOrPayload.races || []) {
    for (const [k, v] of Object.entries(r.efeito || {})) out[k] = (out[k] || 0) + v;
  }
  for (const [k, v] of Object.entries(efeitosDeHabilidades(charOrPayload.habilidades))) {
    out[k] = (out[k] || 0) + v;
  }
  return out;
}

const API = import.meta.env.VITE_API_URL || '';
const SOCKET = import.meta.env.VITE_SOCKET_URL || undefined;

let socket = null;

// Sonda de conexão: chamada uma única vez na inicialização (main.jsx).
// Se o backend não responder, o app inteiro opera em modo offline.
// Duas tentativas porque o Render gratuito pode estar "acordando".
// Funciona também com API na mesma origem (Express servindo o build ou o
// proxy do Vite), sem precisar definir VITE_API_URL.
export function initConnection() {
  const ping = (ms) => {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), ms);
    return fetch(API + '/api/health', { signal: ctrl.signal })
      .then(async (r) => {
        if (!r.ok) return false;
        const body = await r.json().catch(() => null);
        // O servidor só é útil para persistência se o banco estiver de pé.
        return !!body && body.db === 'up';
      })
      .catch(() => false)
      .finally(() => clearTimeout(t));
  };
  const dev = import.meta.env.DEV;
  return ping(dev ? 4000 : 10000)
    // Em produção (Render) uma segunda tentativa cobre o cold start; em dev o
    // servidor é local, então não vale a pena travar a tela esperando.
    .then((ok) => (ok || dev ? ok : ping(20000)))
    .then((ok) => {
      setServerStatus(ok ? 'up' : 'down');
      console.info(`[conexao] servidor ${ok ? 'online' : 'indisponível — modo local ativado'}`);
      return ok;
    });
}

const TOKEN_KEY = 'cbr_token';

export function getToken() {
  return localStorage.getItem(TOKEN_KEY) || '';
}

export function setToken(token) {
  localStorage.setItem(TOKEN_KEY, token);
}

export function clearToken() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem('cbr_player');
  localStorage.removeItem('cbr_player_name');
}

// Cópia local de potionItem (mesma estrutura do servidor).
function potionItem(id) {
  const p = POTIONS[id];
  return { id, nome: p.nome, tipo: 'pocao', cura: p.cura || null, mana: p.mana || null };
}

/* �"?�"?�"? Mock Socket for offline mode �"?�"?�"? */
class MockSocket {
  constructor() {
    this._handlers = {};
    this.connected = true;
  }
  on(event, fn) {
    (this._handlers[event] = this._handlers[event] || []).push(fn);
    return this;
  }
  off(event, fn) {
    if (!this._handlers[event]) return this;
    this._handlers[event] = this._handlers[event].filter((f) => f !== fn);
    return this;
  }
  _emit(event, data) {
    for (const fn of this._handlers[event] || []) fn(data);
  }
  emit(event, payload, ack) {
    if (typeof payload === 'function') { ack = payload; payload = undefined; }

    if (event === 'authenticate' || event === 'setIdentity' || event === 'joinLobby') return;
    if (event === 'joinRoom' || event === 'leaveRoom') return;

    if (event === 'getBattle') {
      const state = offlineBattle.getState();
      if (ack) ack({ ok: true, battle: state });
      return;
    }

    if (event === 'createBattle') {
      try {
        const battleId = offlineBattle.create(
          payload.playerId,
          payload.character,
          payload.mode || 'mestre',
          payload.aiEnabled,
          { dungeonId: payload.dungeonId || null, calendario: payload.calendario || estadoMundo(), name: payload.name },
        );
        if (ack) ack({ ok: true, battleId });
      } catch (e) {
        if (ack) ack({ ok: false, error: e.message });
      }
      return;
    }

    if (event === 'addMonster') {
      try {
        offlineBattle.addMonster(
          payload.monsterId || payload.monsterPick,
          payload.modoChefeDinamico,
          payload.customMonsterId,
        );
        const state = offlineBattle.getState();
        if (ack) ack({ ok: true, battle: state });
      } catch (e) {
        if (ack) ack({ ok: false, error: e.message });
      }
      return;
    }

    if (event === 'toggleDrunk') {
      try {
        offlineBattle.toggleDrunk(payload.participantId || payload.characterId);
        const state = offlineBattle.getState();
        if (ack) ack({ ok: true, battle: state });
      } catch (e) {
        if (ack) ack({ ok: false, error: e.message });
      }
      return;
    }

    if (event === 'aplicarStatus') {
      try {
        offlineBattle.aplicarStatus(payload.participantId, payload.status);
        const state = offlineBattle.getState();
        if (ack) ack({ ok: true, battle: state });
      } catch (e) {
        if (ack) ack({ ok: false, error: e.message });
      }
      return;
    }

    if (event === 'removerStatus') {
      try {
        offlineBattle.removerStatus(payload.participantId, payload.statusId);
        const state = offlineBattle.getState();
        if (ack) ack({ ok: true, battle: state });
      } catch (e) {
        if (ack) ack({ ok: false, error: e.message });
      }
      return;
    }

    if (event === 'startBattle') {
      (async () => {
        try {
          offlineBattle.start();
          const state = offlineBattle.getState();
          if (ack) ack({ ok: true, battle: state });
        } catch (e) {
          if (ack) ack({ ok: false, error: e.message });
        }
      })();
      return;
    }

    if (event === 'battleAction') {
      (async () => {
        try {
          await offlineBattle.playerAction(payload.characterId, payload.action);
          const state = offlineBattle.getState();
          if (ack) ack({ ok: true, battle: state });
        } catch (e) {
          if (ack) ack({ ok: false, error: e.message });
        }
      })();
      return;
    }

    if (event === 'removeMonster') {
      if (ack) ack({ ok: true });
      return;
    }

    if (event === 'quickChat') {
      const charName = 'Jogador';
      const listeners = this._listeners?.quickChatMessage || [];
      for (const fn of listeners) fn({ charName, phrase: payload.phrase });
      if (ack) ack({ ok: true });
      return;
    }

    if (event === 'leaveBattle') {
      if (ack) ack({ ok: true });
      return;
    }

    // �"?�"? Calendário do mundo / Eclipse (mock) �"?�"?
    if (event === 'getCalendario') {
      if (ack) ack({ ok: true, calendario: estadoMundo() });
      return;
    }
    if (event === 'avancarDia') {
      const estado = avancarDiaLocal(payload?.dias || 1);
      this._emit('calendarioUpdate', estado);
      if (ack) ack({ ok: true, calendario: estado });
      return;
    }
    if (event === 'setDia') {
      setDiaLocal(payload?.dia);
      const estado = estadoMundo();
      this._emit('calendarioUpdate', estado);
      if (ack) ack({ ok: true, calendario: estado });
      return;
    }
    if (event === 'setTipoEclipse') {
      setTipoEclipseLocal(payload?.tipo);
      const estado = estadoMundo();
      this._emit('calendarioUpdate', estado);
      if (ack) ack({ ok: true, calendario: estado });
      return;
    }
  }
}

const mockSocket = new MockSocket();

// Aplica recompensas de batalha a um personagem offline (espelho do grantRewards do servidor).
export function applyOfflineRewards(charId, xpGained, vitorias = 0) {
  if (!isOffline()) return;
  const chars = getOfflineCharacters();
  const c = chars.find((ch) => ch.id === charId);
  if (!c) return;
  let xp = (c.xp || 0) + xpGained;
  let level = c.level || 1;
  while (xp >= level * 100) { xp -= level * 100; level += 1; }
  const levelsGained = level - (c.level || 1);
  // Estilo FF/Pokémon: todos os atributos sobem juntos a cada nível.
  const attributes = aplicarCrescimentoNivel(c.attributes, levelsGained);
  const stats = applyMaxMults(
    deriveStats(c.classes || [], level, attributes, c.equipment || {}, c.races || []),
    efeitosDaFicha(c),
  );
  c.level = level;
  c.xp = xp;
  c.wins = (c.wins || 0) + vitorias;
  c.hp_max = stats.hpMax;
  c.mp_max = stats.mpMax;
  c.hp_current = Math.min(c.hp_current ?? stats.hpMax, stats.hpMax);
  c.mp_current = Math.min(c.mp_current ?? stats.mpMax, stats.mpMax);
  c.attributes = attributes;
  localStorage.setItem('cbr_offline_chars', JSON.stringify(chars));

  // Drop de gema (espelho do servidor): 10% por vitória. A gema já vem polida.
  if (vitorias > 0 && Math.random() < 0.1) {
    const pool = GEM_LIST.filter((g) => !gemIsRaw(g.id));
    const gema = pool[Math.floor(Math.random() * pool.length)];
    if (gema) addOfflineGem(charId, gema.id, 'polido');
  }
}

/* �"?�"?�"? Socket (online or mock) �"?�"?�"? */
export function getSocket() {
  if (isOffline()) {
    return mockSocket;
  }
  if (!socket) {
    socket = io(SOCKET, {
      reconnectionAttempts: 5,
      reconnectionDelay: 1000,
      timeout: 8000,
    });
    socket.on('disconnect', () => console.warn('[socket] desconectado'));
    socket.on('connect', () => {
      const token = getToken();
      const playerName = localStorage.getItem('cbr_player_name');
      if (token) socket.emit('authenticate', { token });
      if (playerName) socket.emit('setIdentity', { playerName });
    });
  }
  return socket;
}

async function request(url, options = {}) {
  let res;
  try {
    res = await fetch(API + url, {
      headers: { 'Content-Type': 'application/json' },
      ...options,
    });
  } catch {
    throw new Error('Servidor indisponível. Recarregue a página �?" se persistir, o modo local será usado no próximo acesso.');
  }
  const json = await res.json().catch(() => ({ ok: false, error: 'Resposta inválida' }));
  if (!res.ok || json.ok === false) {
    throw new Error(json.error || 'Erro na requisição');
  }
  return json;
}

function auth(url, options = {}) {
  const token = getToken();
  return request(url, {
    ...options,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
  });
}

/* �"?�"?�"? API (online or offline) �"?�"?�"? */
// Mantém `equipment.arma` (primário) e `equipment.armas.<categoria>` em sincronia
// no modo offline, para que trocar de arma não perca as gemas encaixadas.
function syncOfflineArmas(c, equipSlot, item) {
  c.equipment[equipSlot] = item;
  if (equipSlot === 'arma' && c.equipment.armas) {
    for (const cat of Object.keys(c.equipment.armas)) {
      const arma = c.equipment.armas[cat];
      if (arma && arma.id === item.id) {
        c.equipment.armas[cat] = {
          ...arma,
          socketedGems: item.socketedGems,
          socketedGemEstados: item.socketedGemEstados,
        };
      }
    }
  }
}

export const api = {
  createPlayer: (name, password) => {
    if (isOffline()) {
      const player = saveOfflinePlayer(name, password);
      return Promise.resolve({ ok: true, player: { id: player.id, name: player.name }, token: player.token });
    }
    return request('/api/players', { method: 'POST', body: JSON.stringify({ name, password }) });
  },
  listCharacters: (playerId) => {
    if (isOffline()) {
      return Promise.resolve({ ok: true, characters: getOfflineCharacters() });
    }
    return auth(`/api/players/${playerId}/characters`);
  },
  createCharacter: (payload) => {
    if (isOffline()) {
      const chars = getOfflineCharacters();
      const id = 'offline-char-' + Date.now();
      const stats = applyMaxMults(
        deriveStats(payload.classes || [], 1, payload.attributes, payload.equipment || {}, payload.races || []),
        efeitosDaFicha(payload),
      );
      const skills = [...(payload.skills || [])];
      // Mesma regra do servidor: golpes bloqueados/acima do nível ficam só na árvore.
      const spells = golpesDisponiveis(skills, 1).map((s) => s.id);
      const character = {
        id,
        ...payload,
        playerId: payload.playerId || 'offline',
        level: 1,
        xp: 0,
        hp_current: stats.hpMax,
        hp_max: stats.hpMax,
        mp_current: stats.mpMax,
        mp_max: stats.mpMax,
        defesa: stats.defesa,
        inventory: [
          potionItem('pocao_cura'),
          potionItem('pocao_cura'),
          potionItem('elixir_mana'),
        ],
        spells,
      };
      chars.push(character);
      localStorage.setItem('cbr_offline_chars', JSON.stringify(chars));
      // Gema inicial (bruta) para apresentar a Forja ao novo personagem.
      addOfflineGem(id, 'diamante', 'bruta');
      return Promise.resolve({ ok: true, character });
    }
    return auth('/api/characters', { method: 'POST', body: JSON.stringify(payload) });
  },
  // Editar ficha preserva progresso (nível, XP, HP/MP atuais e inventário) e
  // recalcula os máximos. Golpes bloqueados/pendentes de nível ficam fora de
  // `spells`, mas continuam na árvore em `skills`.
  updateCharacter: (id, payload) => {
    if (isOffline()) {
      const chars = getOfflineCharacters();
      const atual = chars.find((c) => c.id === id);
      if (!atual) return Promise.reject(new Error('Personagem não encontrado.'));
      const level = Math.max(1, Math.min(30, Math.floor(Number(atual.level) || 1)));
      const attributes = { ...(payload.attributes || atual.attributes) };
      const classes = Array.isArray(payload.classes) ? payload.classes : atual.classes || [];
      const races = Array.isArray(payload.races) ? payload.races : atual.races || [];
      const equipment = payload.equipment || atual.equipment || {};
      const habilidades = Array.isArray(payload.habilidades) ? payload.habilidades : atual.habilidades || [];
      const skills = Array.isArray(payload.skills) ? payload.skills.map((s) => ({ ...s })) : atual.skills || [];
      const stats = applyMaxMults(
        deriveStats(classes, level, attributes, equipment, races),
        efeitosDaFicha({ races, habilidades }),
      );
      const atualOuMaximo = (valor, max) => {
        const n = Number(valor);
        return Number.isFinite(n) ? Math.max(0, Math.min(n, max)) : max;
      };
      const character = {
        ...atual,
        ...payload,
        id: atual.id,
        playerId: atual.playerId,
        level,
        xp: atual.xp || 0,
        attributes,
        classes,
        races,
        equipment,
        habilidades,
        skills,
        spells: golpesDisponiveis(skills, level).map((s) => s.id),
        hp_max: stats.hpMax,
        mp_max: stats.mpMax,
        hp_current: atualOuMaximo(atual.hp_current, stats.hpMax),
        mp_current: atualOuMaximo(atual.mp_current, stats.mpMax),
      };
      saveOfflineCharacter(character);
      return Promise.resolve({ ok: true, character });
    }
    return auth(`/api/characters/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
  },
  deleteCharacter: (id) => {
    if (isOffline()) {
      if (!deleteOfflineCharacter(id)) {
        return Promise.reject(new Error('Personagem não encontrado.'));
      }
      return Promise.resolve({ ok: true, id });
    }
    return auth(`/api/characters/${id}`, { method: 'DELETE' });
  },
  getCharacter: (id) => {
    if (isOffline()) {
      const chars = getOfflineCharacters();
      return Promise.resolve({ ok: true, character: chars.find((c) => c.id === id) || null });
    }
    return auth(`/api/characters/${id}`);
  },
  // Sobe 1 nível gastando level × 100 de XP (mesma regra do servidor).
  levelUpCharacter: (id) => {
    if (isOffline()) {
      const chars = getOfflineCharacters();
      const c = chars.find((ch) => ch.id === id);
      if (!c) return Promise.reject(new Error('Personagem não encontrado.'));
      const level = c.level || 1;
      const cost = level * 100;
      if ((c.xp || 0) < cost) {
        return Promise.reject(new Error(`XP insuficiente: precisa de ${cost} (tem ${c.xp || 0}).`));
      }
      // Estilo FF/Pokémon: todos os atributos sobem juntos.
      const attributes = aplicarCrescimentoNivel(c.attributes, 1);
      const stats = applyMaxMults(
        deriveStats(c.classes || [], level + 1, attributes, c.equipment || {}, c.races || []),
        efeitosDaFicha(c),
      );
      c.level = level + 1;
      c.xp = (c.xp || 0) - cost;
      c.attributes = attributes;
      c.spells = golpesDisponiveis(c.skills || [], c.level).map((s) => s.id);
      c.hp_max = stats.hpMax;
      c.mp_max = stats.mpMax;
      c.hp_current = Math.min(c.hp_current ?? stats.hpMax, stats.hpMax);
      c.mp_current = Math.min(c.mp_current ?? stats.mpMax, stats.mpMax);
      localStorage.setItem('cbr_offline_chars', JSON.stringify(chars));
      return Promise.resolve({ ok: true, character: c, cost });
    }
    return auth(`/api/characters/${id}/level-up`, { method: 'POST' });
  },
  // Ajuste manual de nível do Mestre (livre, 1..30). Reflete no servidor.
  setCharacterLevel: (id, level) => {
    if (isOffline()) {
      const chars = getOfflineCharacters();
      const c = chars.find((ch) => ch.id === id);
      if (!c) return Promise.reject(new Error('Personagem não encontrado.'));
      const atual = c.level || 1;
      const alvo = Math.max(1, Math.min(30, Math.floor(Number(level) || atual)));
      if (alvo === atual) return Promise.reject(new Error(`O nível já é ${atual}.`));
      const diff = alvo - atual;
      // Estilo FF/Pokémon: todos os atributos sobem/descem juntos.
      const attributes = aplicarCrescimentoNivel(c.attributes, diff);
      const stats = applyMaxMults(
        deriveStats(c.classes || [], alvo, attributes, c.equipment || {}, c.races || []),
        efeitosDaFicha(c),
      );
      c.level = alvo;
      if (diff < 0) c.xp = 0;
      c.attributes = attributes;
      c.spells = golpesDisponiveis(c.skills || [], alvo).map((s) => s.id);
      c.hp_max = stats.hpMax;
      c.mp_max = stats.mpMax;
      c.hp_current = Math.min(c.hp_current ?? stats.hpMax, stats.hpMax);
      c.mp_current = Math.min(c.mp_current ?? stats.mpMax, stats.mpMax);
      localStorage.setItem('cbr_offline_chars', JSON.stringify(chars));
      return Promise.resolve({ ok: true, character: c, diff });
    }
    return auth(`/api/characters/${id}/level`, { method: 'POST', body: JSON.stringify({ level }) });
  },
  equipItem: (id, slot, itemId) => {
    if (isOffline()) {
      const chars = getOfflineCharacters();
      const c = chars.find((ch) => ch.id === id);
      if (c) {
        // Arsenal: uma arma por categoria (perto/distancia/utilitaria) + armadura
        // + acessório + slots próprios dos equipamentos mágicos.
        const SLOT_ARMA = { arma_perto: 'perto', arma_distancia: 'distancia', arma_utilitaria: 'utilitaria' };
        const categoria = SLOT_ARMA[slot] || (slot === 'arma' ? 'perto' : null);
        const isAcessorio = slot === 'acessorio';
        const tipoMagico = EQUIPAMENTOS_MAGICOS_SLOTS.includes(slot) ? slot : null;
        c.equipment = c.equipment || {};
        c.inventory = Array.isArray(c.inventory) ? [...c.inventory] : [];
        let item = null;
        let itemFromInventoryIndex = -1;
        if (itemId) {
          // Equipamento craftado: usa a cópia do inventário, que guarda os
          // atributos finais, materiais, durabilidade, gemas e slots.
          const wanted = String(itemId);
          const idx = c.inventory.findIndex((it) => it && String(it.id) === wanted);
          if (idx >= 0) {
            const invItem = c.inventory[idx];
            const categoriaItem = invItem.categoria
              || (invItem.alcance === 'corpo' ? 'perto' : 'distancia');
            const tipoOk = tipoMagico
              ? invItem.tipo === tipoMagico
              : categoria
                ? (invItem.tipo === 'arma' || invItem.tipo === 'arma_fogo') && categoriaItem === categoria
                : isAcessorio
                  ? invItem.tipo === 'acessorio'
                  : invItem.tipo === 'armadura';
            if (!tipoOk) return Promise.reject(new Error('Este item não pode ser equipado neste slot.'));
            item = JSON.parse(JSON.stringify(invItem));
            itemFromInventoryIndex = idx;
          }
        }
        if (!item && itemId) {
          if (categoria) {
            // Guarda a definição COMPLETA do item (dano/bônus/slots de gema).
            const def = EQUIPMENT.canoes?.[itemId] || EQUIPMENT.armas[itemId];
            const catDef = def && (def.categoria || (def.alcance === 'corpo' ? 'perto' : 'distancia'));
            if (def && catDef === categoria) item = { id: itemId, ...def };
          } else if (tipoMagico) {
            const def = listOfflineCustom('equipment').find(
              (e) => e.id === itemId && e.tipo === tipoMagico,
            );
            item = def
              ? {
                  id: def.id, nome: def.nome, tipo: tipoMagico,
                  defesa: def.defesa || 0, bonus: def.bonus || {},
                  penalidade: def.penalidade || {}, maleficio: def.maleficio || '',
                  socketSlots: def.socket_slots ?? def.socketSlots ?? 0,
                }
              : null;
          } else if (isAcessorio) {
            const def = EQUIPMENT.acessorios?.[itemId];
            item = def ? { id: itemId, ...def } : null;
          } else {
            const def = EQUIPMENT.armaduras[itemId];
            item = def ? { id: itemId, ...def } : null;
          }
        }
        // Trocar de equipamento devolve as gemas encaixadas ao inventário.
        // Reequipar o mesmo item preserva as gemas.
        const oldItem = tipoMagico
          ? c.equipment[tipoMagico]
          : categoria
            ? c.equipment.armas?.[categoria] || (categoria === 'perto' ? c.equipment.arma : null)
            : isAcessorio
              ? c.equipment.acessorio
              : c.equipment.armadura;
        if (oldItem && item && oldItem.id === item.id) {
          item = {
            ...item,
            socketedGems: oldItem.socketedGems || [],
            socketedGemEstados: oldItem.socketedGemEstados || [],
          };
        } else if (oldItem?.socketedGems?.length) {
          const estados = oldItem.socketedGemEstados || [];
          oldItem.socketedGems.forEach((gemId, i) => {
            if (gemId) addOfflineGem(id, gemId, estados[i] || 'polido');
          });
        }
        // Mantém no inventário equipamentos de fichas antigas ao trocar/remover.
        if (oldItem?.id && (!item || item.id !== oldItem.id)) {
          c.inventory = Array.isArray(c.inventory) ? c.inventory : [];
          if (!c.inventory.some((it) => it && it.id === oldItem.id)) {
            const { socketedGems: _sg, socketedGemEstados: _sge, ...oldCopy } = oldItem;
            c.inventory.push(oldCopy);
          }
        }
        // O item equipado sai do inventário; ao desequipar, a cópia volta.
        if (itemFromInventoryIndex >= 0) c.inventory.splice(itemFromInventoryIndex, 1);
        if (categoria) {
          const armas = { ...(c.equipment.armas || {}) };
          armas[categoria] = item;
          const primaria = armas.perto || armas.distancia || armas.utilitaria;
          c.equipment.armas = armas;
          c.equipment.arma = primaria ? { ...primaria } : null;
        } else if (tipoMagico) {
          c.equipment[tipoMagico] = item;
        } else if (isAcessorio) {
          c.equipment.acessorio = item;
        } else {
          c.equipment.armadura = item;
        }
        const stats = applyMaxMults(
          deriveStats(c.classes || [], c.level || 1, c.attributes, c.equipment, c.races || []),
          efeitosDaFicha(c),
        );
        c.hp_max = stats.hpMax;
        c.mp_max = stats.mpMax;
        c.hp_current = Math.min(c.hp_current ?? stats.hpMax, stats.hpMax);
        c.mp_current = Math.min(c.mp_current ?? stats.mpMax, stats.mpMax);
        c.defesa = stats.defesa;
        localStorage.setItem('cbr_offline_chars', JSON.stringify(chars));
      }
      return Promise.resolve({ ok: true, character: c });
    }
    return auth(`/api/characters/${id}/equip`, { method: 'POST', body: JSON.stringify({ slot, itemId }) });
  },
  getGameData: () => {
    if (isOffline()) {
      return Promise.resolve(gameData);
    }
    return request('/api/gamedata');
  },

  // �"?�"? Calendário do mundo / Eclipse �"?�"?
  calendario: () => {
    if (isOffline()) return Promise.resolve(estadoMundo());
    return request('/api/calendario');
  },
  avancarDia: (dias = 1) => {
    if (isOffline()) {
      const estado = avancarDiaLocal(dias);
      return Promise.resolve({ ok: true, ...estado });
    }
    return auth('/api/calendario/avancar', { method: 'POST', body: JSON.stringify({ dias }) });
  },
  setDia: (dia) => {
    if (isOffline()) {
      setDiaLocal(dia);
      return Promise.resolve({ ok: true, ...estadoMundo() });
    }
    return auth('/api/calendario/dia', { method: 'POST', body: JSON.stringify({ dia }) });
  },
  setTipoEclipse: (tipo) => {
    if (isOffline()) {
      setTipoEclipseLocal(tipo);
      return Promise.resolve({ ok: true, ...estadoMundo() });
    }
    return auth('/api/calendario/tipo', { method: 'POST', body: JSON.stringify({ tipo }) });
  },

  // �"?�"? Dungeons �"?�"?
  getDungeons: () => {
    if (isOffline()) {
      return Promise.resolve({ ok: true, dungeons: DUNGEONS, calendario: estadoMundo() });
    }
    return request('/api/dungeons');
  },
  shareCharacter: (payload) => {
    if (isOffline()) return Promise.reject(new Error('Offline'));
    return auth('/api/share/characters', { method: 'POST', body: JSON.stringify(payload) });
  },
  getSharedCharacter: (id) => {
    return request(`/api/share/characters/${id}`);
  },
  // �"?�"? Ranking/Wallet �"?�"?
  getRanking: () => {
    if (isOffline()) {
      const chars = getOfflineCharacters().map((c) => ({
        id: c.id, name: c.name, level: c.level || 1, xp: c.xp || 0, wins: c.wins || 0, gender: c.gender, race: c.race, class: c.class,
      }));
      chars.sort((a, b) => (b.wins - a.wins) || (b.xp - a.xp));
      return Promise.resolve({ ok: true, ranking: chars.slice(0, 20) });
    }
    return request('/api/ranking');
  },
  getWallet: () => {
    if (isOffline()) {
      return Promise.resolve({ ok: true, wallet: getOfflineWallet() });
    }
    return auth('/api/wallet');
  },
  getShop: () => {
    if (isOffline()) {
      return Promise.resolve({ ok: true, items: [], equipment: EQUIPMENT });
    }
    return auth('/api/shop');
  },
  buyItem: (itemId) => {
    if (isOffline()) {
      return Promise.resolve({ ok: true });
    }
    return auth('/api/shop/buy', { method: 'POST', body: JSON.stringify({ itemId }) });
  },
  getTavern: () => {
    if (isOffline()) {
      return Promise.resolve({ ok: true, items: Object.assign({}, TAVERN_DRINKS, TAVERN_FOODS) });
    }
    return auth('/api/tavern');
  },
  buyDrink: (itemId, characterId) => {
    if (isOffline()) {
      const drink = TAVERN_DRINKS[itemId] || TAVERN_FOODS[itemId];
      if (!drink) return Promise.reject(new Error('Bebida inválida.'));
      const wallet = getOfflineWallet();
      if (wallet < drink.preco) return Promise.reject(new Error('Ouro insuficiente.'));
      addOfflineCoins(-drink.preco);
      if (characterId) {
        const chars = getOfflineCharacters();
        const char = chars.find((c) => c.id === characterId);
        if (char) {
          char.inventory = char.inventory || [];
          char.inventory.push({
            id: itemId,
            nome: drink.nome,
            tipo: drink.tipo,
            emoji: drink.emoji || null,
            cura: drink.cura || null,
            mana: drink.mana || null,
            removeStatus: drink.removeStatus || null,
            status: drink.status || null,
            buffFisico: drink.buffFisico || null,
            buffMagico: drink.buffMagico || null,
            buffTurns: drink.buffTurns || null,
            drunk: drink.drunk || false,
            drunkTurns: drink.drunkTurns || 0,
            // Campos exclusivos dos sucos de teste; itens existentes não ganham chaves novas.
            ...(drink.sucoTeste ? {
              sucoTeste: true,
              precoTeste: true,
              qualidade: drink.qualidade || null,
              tier: drink.tier || null,
              curaPctVidaMaxima: drink.curaPctVidaMaxima || null,
              manaPctMaxima: drink.manaPctMaxima || null,
              buffsTeste: drink.buffsTeste || null,
            } : {}),
          });
          saveOfflineCharacter(char);
        }
      }
      return Promise.resolve({ ok: true, item: drink });
    }
    return auth('/api/tavern/buy', {
      method: 'POST',
      body: JSON.stringify({ itemId, characterId }),
    });
  },
  // ── Registro do Mundo (conteúdo customizado) ──────────────────────────
  // Online: backend filtra público + minhas criações (opts.mine = só as minhas).
  // Offline: persistido em localStorage (cbr_offline_custom), com a mesma forma
  // de dados do backend para a tela funcionar igual nos dois modos.
  listCustomClasses: (opts) => {
    if (isOffline()) {
      const player = getOfflinePlayer();
      let classes = listOfflineCustom('classes');
      if (opts?.mine) classes = classes.filter((c) => c.creator_id === player?.id);
      return Promise.resolve({ ok: true, classes });
    }
    return auth('/api/custom-classes' + (opts?.mine ? '?mine=1' : ''));
  },
  createCustomClass: (payload) => {
    if (isOffline()) {
      const cls = saveOfflineCustom('classes', payload, getOfflinePlayer());
      return Promise.resolve({ ok: true, cls });
    }
    return auth('/api/custom-classes', { method: 'POST', body: JSON.stringify(payload) });
  },
  updateCustomClass: (id, payload) => {
    if (isOffline()) {
      const cls = saveOfflineCustom('classes', { ...payload, id }, getOfflinePlayer());
      return Promise.resolve({ ok: true, cls });
    }
    return auth(`/api/custom-classes/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
  },
  deleteCustomClass: (id) => {
    if (isOffline()) {
      removeOfflineCustom('classes', id);
      return Promise.resolve({ ok: true });
    }
    return auth(`/api/custom-classes/${id}`, { method: 'DELETE' });
  },
  listCustomMonsters: (opts) => {
    if (isOffline()) {
      const player = getOfflinePlayer();
      let monsters = listOfflineCustom('monsters');
      if (opts?.mine) monsters = monsters.filter((m) => m.creator_id === player?.id);
      return Promise.resolve({ ok: true, monsters });
    }
    return auth('/api/custom-monsters' + (opts?.mine ? '?mine=1' : ''));
  },
  createCustomMonster: (payload) => {
    if (isOffline()) {
      const monster = saveOfflineCustom('monsters', payload, getOfflinePlayer());
      return Promise.resolve({ ok: true, monster });
    }
    return auth('/api/custom-monsters', { method: 'POST', body: JSON.stringify(payload) });
  },
  updateCustomMonster: (id, payload) => {
    if (isOffline()) {
      const monster = saveOfflineCustom('monsters', { ...payload, id }, getOfflinePlayer());
      return Promise.resolve({ ok: true, monster });
    }
    return auth(`/api/custom-monsters/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
  },
  deleteCustomMonster: (id) => {
    if (isOffline()) {
      removeOfflineCustom('monsters', id);
      return Promise.resolve({ ok: true });
    }
    return auth(`/api/custom-monsters/${id}`, { method: 'DELETE' });
  },
  listCustomRaces: (opts) => {
    if (isOffline()) {
      const player = getOfflinePlayer();
      let races = listOfflineCustom('races');
      if (opts?.mine) races = races.filter((r) => r.creator_id === player?.id);
      return Promise.resolve({ ok: true, races });
    }
    return auth('/api/custom-races' + (opts?.mine ? '?mine=1' : ''));
  },
  createCustomRace: (payload) => {
    if (isOffline()) {
      const race = saveOfflineCustom('races', payload, getOfflinePlayer());
      return Promise.resolve({ ok: true, race });
    }
    return auth('/api/custom-races', { method: 'POST', body: JSON.stringify(payload) });
  },
  updateCustomRace: (id, payload) => {
    if (isOffline()) {
      const race = saveOfflineCustom('races', { ...payload, id }, getOfflinePlayer());
      return Promise.resolve({ ok: true, race });
    }
    return auth(`/api/custom-races/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
  },
  deleteCustomRace: (id) => {
    if (isOffline()) {
      removeOfflineCustom('races', id);
      return Promise.resolve({ ok: true });
    }
    return auth(`/api/custom-races/${id}`, { method: 'DELETE' });
  },
  listCustomEquipment: (opts) => {
    if (isOffline()) {
      const player = getOfflinePlayer();
      let equipment = listOfflineCustom('equipment');
      if (opts?.mine) equipment = equipment.filter((e) => e.creator_id === player?.id);
      return Promise.resolve({ ok: true, equipment });
    }
    return auth('/api/custom-equipment' + (opts?.mine ? '?mine=1' : ''));
  },
  createCustomEquipment: (payload) => {
    if (isOffline()) {
      const item = saveOfflineCustom('equipment', payload, getOfflinePlayer());
      return Promise.resolve({ ok: true, item });
    }
    return auth('/api/custom-equipment', { method: 'POST', body: JSON.stringify(payload) });
  },
  updateCustomEquipment: (id, payload) => {
    if (isOffline()) {
      const item = saveOfflineCustom('equipment', { ...payload, id }, getOfflinePlayer());
      return Promise.resolve({ ok: true, item });
    }
    return auth(`/api/custom-equipment/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
  },
  deleteCustomEquipment: (id) => {
    if (isOffline()) {
      removeOfflineCustom('equipment', id);
      return Promise.resolve({ ok: true });
    }
    return auth(`/api/custom-equipment/${id}`, { method: 'DELETE' });
  },
  listCustomConsumables: (opts) => {
    if (isOffline()) {
      const player = getOfflinePlayer();
      let lista = listOfflineCustom('consumable');
      if (opts?.mine) lista = lista.filter((r) => r.creator_id === player?.id);
      return Promise.resolve({ ok: true, consumables: lista });
    }
    return auth('/api/custom-consumable' + (opts?.mine ? '?mine=1' : ''));
  },
  createCustomConsumable: (payload) => {
    if (isOffline()) {
      const item = saveOfflineCustom('consumable', payload, getOfflinePlayer());
      return Promise.resolve({ ok: true, consumivel: item });
    }
    return auth('/api/custom-consumable', { method: 'POST', body: JSON.stringify(payload) });
  },
  updateCustomConsumable: (id, payload) => {
    if (isOffline()) {
      const item = saveOfflineCustom('consumable', { ...payload, id }, getOfflinePlayer());
      return Promise.resolve({ ok: true, consumivel: item });
    }
    return auth(`/api/custom-consumable/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
  },
  deleteCustomConsumable: (id) => {
    if (isOffline()) {
      removeOfflineCustom('consumable', id);
      return Promise.resolve({ ok: true });
    }
    return auth(`/api/custom-consumable/${id}`, { method: 'DELETE' });
  },
  craftConsumable: (characterId, receitaId) => {
    if (isOffline()) {
      const receita = listOfflineCustom('consumable').find(
        (r) => r.id === receitaId && (r.is_public || r.creator_id === getOfflinePlayer()?.id),
      );
      if (!receita) return Promise.reject(new Error('Receita não encontrada.'));
      const custo = Number(receita.custo || 0);
      const carteira = getOfflineWallet();
      if (carteira < custo) return Promise.reject(new Error('Ouro insuficiente.'));
      if (custo > 0) addOfflineCoins(-custo);
      const chars = getOfflineCharacters();
      const c = chars.find((ch) => ch.id === characterId);
      if (!c) return Promise.reject(new Error('Personagem não encontrado.'));
      c.inventory = Array.isArray(c.inventory) ? c.inventory : [];
      const item = consumivelParaInventario(receita, `consumivel_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`);
      c.inventory.push(item);
      localStorage.setItem('cbr_offline_chars', JSON.stringify(chars));
      return Promise.resolve({ ok: true, item, walletCents: carteira - custo });
    }
    return auth('/api/consumables/craft', {
      method: 'POST',
      body: JSON.stringify({ characterId, receitaId }),
    });
  },
  listCustomSkills: (opts) => {
    if (isOffline()) {
      const player = getOfflinePlayer();
      let skills = listOfflineCustom('skills');
      if (opts?.mine) skills = skills.filter((s) => s.creator_id === player?.id);
      return Promise.resolve({ ok: true, skills });
    }
    return auth('/api/custom-skills' + (opts?.mine ? '?mine=1' : ''));
  },
  createCustomSkill: (payload) => {
    if (isOffline()) {
      const skill = saveOfflineCustom('skills', payload, getOfflinePlayer());
      return Promise.resolve({ ok: true, skill });
    }
    return auth('/api/custom-skills', { method: 'POST', body: JSON.stringify(payload) });
  },
  updateCustomSkill: (id, payload) => {
    if (isOffline()) {
      const skill = saveOfflineCustom('skills', { ...payload, id }, getOfflinePlayer());
      return Promise.resolve({ ok: true, skill });
    }
    return auth(`/api/custom-skills/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
  },
  deleteCustomSkill: (id) => {
    if (isOffline()) {
      removeOfflineCustom('skills', id);
      return Promise.resolve({ ok: true });
    }
    return auth(`/api/custom-skills/${id}`, { method: 'DELETE' });
  },

  // �"?�"? Gemas �"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?�"?

  // ── Gemas ──────────────────────────────────────────────────────────────

  getGemsCatalog: () => {
    if (isOffline()) {
      // Catálogo embutido (mesma fonte do jogo) para a loja/mineração
      // funcionarem sem servidor.
      const gems = GEM_LIST.map((g) => ({
        id: g.id,
        nome: g.nome,
        descricao: g.descricao,
        tipo: g.tipo,
        raridade: g.raridade,
        estado: g.estado || 'polido',
        bruta: gemIsRaw(g.id),
        bioma: g.bioma,
        dropWeight: g.dropWeight,
        efeitos: g.efeitos,
        preco: gemPrice(g),
      }));
      return Promise.resolve({ ok: true, gems, veios: MINERA_VEIOS });
    }
    return request('/api/gems/catalog');
  },
  getCharacterGemsDetailed: (characterId) => {
    if (isOffline()) {
      return Promise.resolve({ ok: true, gems: getOfflineGems(characterId) || [] });
    }
    return auth(`/api/characters/${characterId}/gems/detailed`);
  },
  grantInitialGem: (characterId) => {
    if (isOffline()) {
      const gems = getOfflineGems(characterId) || [];
      if (gems.length === 0) addOfflineGem(characterId, 'diamante', 'bruta');
      return Promise.resolve({ ok: true });
    }
    return auth('/api/gems/initial', { method: 'POST', body: JSON.stringify({ characterId }) });
  },
  getMiningCooldowns: (characterId) => {
    if (isOffline()) {
      const chave = `cbr_offline_mining_${characterId}`;
      const minas = JSON.parse(localStorage.getItem(chave) || '{}');
      const agora = Date.now();
      const cooldowns = MINERA_VEIOS.map((veio) => {
        const ultima = Number(minas[veio.id] || 0);
        const cooldownMs = (veio.cooldownMin || 0) * 60_000;
        const restante = ultima ? Math.max(0, cooldownMs - (agora - ultima)) : 0;
        return {
          veioId: veio.id,
          lastMinedAt: ultima || null,
          restanteSeg: Math.ceil(restante / 1000),
        };
      });
      return Promise.resolve({ ok: true, cooldowns });
    }
    return auth(`/api/characters/${characterId}/mining`);
  },
  mineGem: (characterId, veioId) => {
    if (isOffline()) {
      const veio = MINERA_VEIOS.find((v) => v.id === veioId) || MINERA_VEIOS[0];
      const chave = `cbr_offline_mining_${characterId}`;
      const minas = JSON.parse(localStorage.getItem(chave) || '{}');
      const cooldownMs = (veio.cooldownMin || 0) * 60_000;
      const ultima = Number(minas[veio.id] || 0);
      const passado = Date.now() - ultima;
      if (cooldownMs > 0 && ultima && passado < cooldownMs) {
        const restam = Math.ceil((cooldownMs - passado) / 1000);
        return Promise.reject(
          new Error(
            `Este veio ainda está se recuperando. Aguarde ${Math.floor(restam / 60)}min ${restam % 60}s.`,
          ),
        );
      }
      const carteira = getOfflineWallet();
      if (carteira < (veio.custoCents || 0)) {
        return Promise.reject(
          new Error(`Ouro insuficiente. Custo: ${veio.custoCents} moedas.`),
        );
      }

      // Sorteio local: prefere gemas do bioma do veio; nunca devolve bruta.
      const doBioma = GEM_LIST.filter(
        (g) => !gemIsRaw(g.id) && g.bioma && veio.biomas.includes(g.bioma),
      );
      const pool = doBioma.length ? doBioma : GEM_LIST.filter((g) => !gemIsRaw(g.id));
      const gema = pool[Math.floor(Math.random() * pool.length)] || GEM_LIST[0];

      if ((veio.custoCents || 0) > 0) addOfflineCoins(-veio.custoCents);
      addOfflineGem(characterId, gema.id, 'lapidada');
      minas[veio.id] = Date.now();
      localStorage.setItem(chave, JSON.stringify(minas));

      return Promise.resolve({
        ok: true,
        gemId: gema.id,
        estado: 'lapidada',
        veio: veio.nome,
        veioId: veio.id,
        cooldownMin: veio.cooldownMin || 0,
        walletCents: carteira - (veio.custoCents || 0),
        offline: true,
      });
    }
    return auth('/api/gems/mine', { method: 'POST', body: JSON.stringify({ characterId, veioId }) });
  },
  // ── Mineração de Materiais ─────────────────────────────────────────────────
  getMaterialMiningCooldowns: (characterId) => {
    if (isOffline()) {
      const chave = `cbr_offline_mining_material_${characterId}`;
      const minas = JSON.parse(localStorage.getItem(chave) || '{}');
      const agora = Date.now();
      const cooldowns = VEIOS_MATERIAIS_LIST.map((veio) => {
        const ultima = Number(minas[veio.id] || 0);
        const cooldownMs = (veio.cooldownMin || 0) * 60_000;
        const restante = ultima ? Math.max(0, cooldownMs - (agora - ultima)) : 0;
        return {
          veioId: veio.id,
          lastMinedAt: ultima || null,
          restanteSeg: Math.ceil(restante / 1000),
        };
      });
      return Promise.resolve({ ok: true, cooldowns });
    }
    return auth(`/api/materials/${characterId}/mining`);
  },
  mineMaterial: (characterId, veioId) => {
    if (isOffline()) {
      const veio = getVeioMaterialById(veioId);
      if (!veio) return Promise.reject(new Error('Veio de material inválido.'));
      const chave = `cbr_offline_mining_material_${characterId}`;
      const minas = JSON.parse(localStorage.getItem(chave) || '{}');
      const cooldownMs = (veio.cooldownMin || 0) * 60_000;
      const ultima = Number(minas[veio.id] || 0);
      const passado = Date.now() - ultima;
      if (cooldownMs > 0 && ultima && passado < cooldownMs) {
        const restam = Math.ceil((cooldownMs - passado) / 1000);
        return Promise.reject(
          new Error(
            `Este veio ainda está se recuperando. Aguarde ${Math.floor(restam / 60)}min ${restam % 60}s.`,
          ),
        );
      }
      const carteira = getOfflineWallet();
      if (carteira < (veio.custoCents || 0)) {
        return Promise.reject(
          new Error(`Ouro insuficiente. Custo: ${veio.custoCents} moedas.`),
        );
      }

      // Adiciona o material ao inventário do personagem
      addOfflineCoins(-veio.custoCents);
      const chars = getOfflineCharacters();
      const c = chars.find((ch) => ch.id === characterId);
      if (c) {
        c.inventory = Array.isArray(c.inventory) ? c.inventory : [];
        c.inventory.push({
          id: veio.material,
          nome: veio.nome.replace('Veio de ', ''),
          tipo: 'material',
          materialId: veio.material,
          quantidade: veio.quantidade,
          raridade: 'comum',
        });
        localStorage.setItem('cbr_offline_chars', JSON.stringify(chars));
      }
      minas[veio.id] = Date.now();
      localStorage.setItem(chave, JSON.stringify(minas));

      return Promise.resolve({
        ok: true,
        material: veio.material,
        quantidade: veio.quantidade,
        veio: veio.nome,
        veioId: veio.id,
        cooldownMin: veio.cooldownMin || 0,
        walletCents: carteira - (veio.custoCents || 0),
        offline: true,
      });
    }
    return auth('/api/materials/mine', {
      method: 'POST',
      body: JSON.stringify({ characterId, veioId }),
    });
  },
  buyGem: (characterId, gemId) => {
    if (isOffline()) {
      const preco = gemPrice(GEMS[gemId]);
      const carteira = getOfflineWallet();
      if (carteira < preco) {
        return Promise.reject(new Error(`Ouro insuficiente: a gema custa ${preco} e você tem ${carteira}.`));
      }
      addOfflineCoins(-preco);
      addOfflineGem(characterId, gemId, 'lapidada');
      return Promise.resolve({
        ok: true,
        gemId,
        estado: 'lapidada',
        preco,
        walletCents: carteira - preco,
        offline: true,
      });
    }
    return auth('/api/gems/shop/buy', { method: 'POST', body: JSON.stringify({ characterId, gemId }) });
  },
  fuseGems: (characterId, gemA, gemB, resultado) => {
    if (isOffline()) {
      // Usa a MESMA regra da Forja (receitas explícitas + pares compatíveis +
      // mesmo tipo), para qualquer gema do inventário poder ser fundida.
      const a = getGemaById(gemA.id);
      const b = getGemaById(gemB.id);
      if (!a || !b) return Promise.reject(new Error('Gema desconhecida.'));
      const check = verificarFusao(
        { ...a, estado: gemA.estado },
        { ...b, estado: gemB.estado },
      );
      if (!check.ok) {
        return Promise.reject(new Error(check.motivo || 'Combinação de fusão inválida.'));
      }
      const custoMana = Number(check.resultado.custoManaTotal || 0);
      const resultadoId = check.resultado.id;
      const chars = getOfflineCharacters();
      const char = chars.find((c) => c.id === characterId);
      const inventario = getOfflineGems(characterId) || [];
      const temA = inventario.some((g) => g.gem_id === gemA.id && g.estado === gemA.estado);
      const temB = inventario.some((g) => g.gem_id === gemB.id && g.estado === gemB.estado);
      if (!temA || !temB) {
        return Promise.reject(new Error('Gemas não encontradas no inventário.'));
      }
      if (char && Number(char.mp_current || 0) < custoMana) {
        return Promise.reject(new Error(`Mana insuficiente: a fusão custa ${custoMana}.`));
      }
      removeOfflineGem(characterId, gemA.id, gemA.estado);
      removeOfflineGem(characterId, gemB.id, gemB.estado);
      addOfflineGem(characterId, resultadoId, 'polido');
      if (char) {
        char.mp_current = Math.max(0, Number(char.mp_current || 0) - custoMana);
        localStorage.setItem('cbr_offline_chars', JSON.stringify(chars));
      }
      return Promise.resolve({ ok: true, resultadoId, custoMana, offline: true });
    }
    return auth('/api/gems/fuse', { method: 'POST', body: JSON.stringify({ characterId, gemA, gemB }) });
  },
  buyTool: (characterId, ferramenta) => {
    if (isOffline()) {
      if (!characterId) return Promise.reject(new Error('Escolha um personagem.'));
      const preco = precoEmCents(ferramenta.preco || {});
      const carteira = getOfflineWallet();
      if (carteira < preco) return Promise.reject(new Error('Ouro insuficiente.'));
      const chars = getOfflineCharacters();
      const c = chars.find((ch) => ch.id === characterId);
      if (!c) return Promise.reject(new Error('Personagem não encontrado.'));
      const item = {
        id: ferramenta.id,
        nome: ferramenta.nome,
        tipo: 'ferramenta',
        raridade: ferramenta.raridade,
        peso: ferramenta.peso || 0,
        espacos: ferramenta.espacos || 0,
        usos: ferramenta.usos || 0,
      };
      c.inventory = [...(c.inventory || []), item];
      localStorage.setItem('cbr_offline_chars', JSON.stringify(chars));
      addOfflineCoins(-preco);
      return Promise.resolve({ ok: true, item, walletCents: carteira - preco });
    }
    return auth('/api/shop/buy-tool', {
      method: 'POST',
      body: JSON.stringify({ characterId, toolId: ferramenta.id }),
    });
  },
  buyEquipment: (characterId, equipamento) => {
    if (isOffline()) {
      if (!characterId) return Promise.reject(new Error('Escolha um personagem.'));
      const id = equipamento?.id;
      if (!id) return Promise.reject(new Error('Equipamento inválido.'));
      const preco = Number(equipamento.preco || 0);
      if (preco <= 0) return Promise.reject(new Error('Equipamento sem preço definido.'));
      const carteira = getOfflineWallet();
      if (carteira < preco) return Promise.reject(new Error('Ouro insuficiente.'));
      const chars = getOfflineCharacters();
      const c = chars.find((ch) => ch.id === characterId);
      if (!c) return Promise.reject(new Error('Personagem não encontrado.'));
      const equipamentoAtual = c.equipment || {};
      const possui =
        (c.inventory || []).some((it) => it.id === id) ||
        equipamentoAtual.arma?.id === id ||
        equipamentoAtual.armadura?.id === id ||
        equipamentoAtual.acessorio?.id === id ||
        Object.values(equipamentoAtual.armas || {}).some((a) => a?.id === id);
      if (possui) return Promise.reject(new Error('Você já possui este equipamento.'));
      const item = { ...equipamento, id };
      c.inventory = [...(c.inventory || []), item];
      localStorage.setItem('cbr_offline_chars', JSON.stringify(chars));
      addOfflineCoins(-preco);
      return Promise.resolve({ ok: true, item, walletCents: carteira - preco });
    }
    return auth('/api/shop/buy-equipment', {
      method: 'POST',
      body: JSON.stringify({ characterId, itemId: equipamento?.id }),
    });
  },
  polishGem: (characterId, gemId, fromEstado) => {
    if (isOffline()) {
      // Sem servidor: aplica a mesma regra local e persiste no navegador.
      const gems = getOfflineGems(characterId);
      if (!gems.some((g) => g.gem_id === gemId && g.estado === fromEstado)) {
        return Promise.reject(new Error('Gema não encontrada no inventário.'));
      }
      const chars = getOfflineCharacters();
      const char = chars.find((c) => c.id === characterId);
      const carteira = getOfflineWallet();
      const mp = Number(char?.mp_current ?? 0);
      const res = polirPedra({ id: gemId, estado: fromEstado }, carteira, {}, mp);
      if (!res.ok) return Promise.reject(new Error(res.motivo || 'Não foi possível polir.'));

      addOfflineCoins(-res.custoOuro);
      if (char) {
        char.mp_current = Math.max(0, mp - res.custoMana);
        localStorage.setItem('cbr_offline_chars', JSON.stringify(chars));
      }
      setOfflineGemEstado(characterId, gemId, fromEstado, res.estadoNovo);
      return Promise.resolve({
        ok: true,
        ...res,
        estadoNovo: res.estadoNovo === 'destruida' ? null : res.estadoNovo,
        destruida: res.estadoNovo === 'destruida',
        walletCents: carteira - res.custoOuro,
        mpCurrent: Math.max(0, mp - res.custoMana),
        offline: true,
      });
    }
    return auth('/api/gems/polish', { method: 'POST', body: JSON.stringify({ characterId, gemId, fromEstado }) });
  },
  getCharacterGems: (characterId) => {
    if (isOffline()) {
      return Promise.resolve({ ok: true, gems: getOfflineGems(characterId).map((g) => g.gem_id) });
    }
    return auth(`/api/characters/${characterId}/gems`);
  },
  // ── Forja: salvar equipamento craftado no inventário ──────────────────────
  craftItem: (characterId, item) => {
    if (isOffline()) {
      if (!characterId) return Promise.reject(new Error('Escolha um personagem.'));
      const chars = getOfflineCharacters();
      const c = chars.find((ch) => ch.id === characterId);
      if (!c) return Promise.reject(new Error('Personagem não encontrado.'));
      if (!item || typeof item !== 'object') return Promise.reject(new Error('Item inválido.'));

      c.inventory = Array.isArray(c.inventory) ? [...c.inventory] : [];
      const { modo, ...dados } = item;
      const atualizar = modo === 'atualizar';
      const indice = atualizar
        ? c.inventory.findIndex((it) => it && String(it.id) === String(item.id))
        : -1;
      if (atualizar && indice < 0) return Promise.reject(new Error('Item não encontrado no inventário.'));

      let salvo;
      if (indice >= 0) {
        salvo = { ...dados, id: c.inventory[indice].id };
        c.inventory[indice] = salvo;
      } else {
        // Duas peças do mesmo equipamento não podem compartilhar o mesmo id.
        const base = String(dados.id || 'crafted').replace(/[^a-zA-Z0-9_-]/g, '') || 'crafted';
        let novoId = `${base}-${Date.now()}`;
        let sufixo = 1;
        while (c.inventory.some((it) => it && it.id === novoId)) {
          novoId = `${base}-${Date.now()}-${sufixo}`;
          sufixo += 1;
        }
        salvo = { ...dados, id: novoId };
        c.inventory.push(salvo);
      }

      localStorage.setItem('cbr_offline_chars', JSON.stringify(chars));
      return Promise.resolve({ ok: true, item: salvo, offline: true });
    }
    return auth('/api/characters/craft', {
      method: 'POST',
      body: JSON.stringify({ characterId, item }),
    });
  },

  // ── Corrupção do Ruidium (0–100) ──────────────────────────────────────────
  // O estágio e as penalidades são derivados; o histórico registra cada
  // ganho, recuperação ou ajuste manual. Nada causa morte automática.
  getCorrupcao: (characterId) => {
    if (isOffline()) {
      const c = getOfflineCharacters().find((ch) => ch.id === characterId);
      if (!c) return Promise.reject(new Error('Personagem não encontrado.'));
      return Promise.resolve({
        ok: true,
        corrupcao: Number(c.corrupcao) || 0,
        estado: calcularEstadoCorrupcao(c.corrupcao || 0),
        historico: Array.isArray(c.corrupcaoHistorico) ? c.corrupcaoHistorico : [],
        offline: true,
      });
    }
    return auth(`/api/characters/${characterId}/corrupcao`);
  },
  setCorrupcao: (characterId, payload = {}) => {
    if (isOffline()) {
      const chars = getOfflineCharacters();
      const c = chars.find((ch) => ch.id === characterId);
      if (!c) return Promise.reject(new Error('Personagem não encontrado.'));

      const anterior = Math.max(CORRUPCAO_MIN, Math.min(CORRUPCAO_MAX, Math.trunc(Number(c.corrupcao) || 0)));
      let novo = anterior;
      let tipo = 'ajuste';
      let motivo = payload.motivo || 'Ajuste manual do mestre';

      if (payload.recuperacao) {
        const r = recuperarCorrupcao(anterior, payload.recuperacao);
        if (!r.ok) return Promise.reject(new Error(r.motivo));
        novo = r.pontos;
        tipo = 'recuperacao';
        motivo = r.recuperacao.nome;
      } else if (payload.ganho != null) {
        const r = adicionarCorrupcao(anterior, payload.ganho);
        if (!r.ok) return Promise.reject(new Error(r.motivo));
        novo = r.pontos;
        tipo = 'ganho';
        motivo = typeof payload.ganho === 'number'
          ? `Ganho manual de ${payload.ganho} ponto(s)`
          : (CORRUPCAO_GANHOS[payload.ganho]?.nome || 'Ganho de Corrupção');
      } else {
        novo = Math.max(
          CORRUPCAO_MIN,
          Math.min(CORRUPCAO_MAX, Math.trunc(Number(payload.pontos) || 0)),
        );
      }

      c.corrupcao = novo;
      const estado = calcularEstadoCorrupcao(novo);
      if (novo !== anterior) {
        const entrada = {
          id: `offline-${Date.now()}`,
          pontos_anteriores: anterior,
          pontos_novos: novo,
          delta: novo - anterior,
          tipo,
          motivo,
          criado_em: new Date().toISOString(),
        };
        c.corrupcaoHistorico = [entrada, ...(Array.isArray(c.corrupcaoHistorico) ? c.corrupcaoHistorico : [])]
          .slice(0, 50);
      }
      localStorage.setItem('cbr_offline_chars', JSON.stringify(chars));
      return Promise.resolve({
        ok: true,
        corrupcao: novo,
        personagem: c,
        estado,
        historico: c.corrupcaoHistorico || [],
        offline: true,
      });
    }
    return auth(`/api/characters/${characterId}/corrupcao`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  gastarCarteira: (cents) => {
    if (isOffline()) {
      const carteira = getOfflineWallet();
      if (carteira < cents) return Promise.reject(new Error('Ouro insuficiente.'));
      addOfflineCoins(-cents);
      return Promise.resolve({ ok: true, walletCents: carteira - cents, offline: true });
    }
    return auth('/api/wallet/spend', {
      method: 'POST',
      body: JSON.stringify({ cents }),
    });
  },

  socketGem: (characterId, slot, gemId) => {
    if (isOffline()) {
      const chars = getOfflineCharacters();
      const c = chars.find((ch) => ch.id === characterId);
      if (!c) return Promise.reject(new Error('Personagem não encontrado.'));
      const [equipSlot, slotIndexStr] = slot.split('_');
      const slotIndex = parseInt(slotIndexStr, 10);
      const item = c.equipment?.[equipSlot];
      if (!item) return Promise.reject(new Error('Nenhum equipamento.'));
      const socketedGems = item.socketedGems || [];
      if (socketedGems[slotIndex]) return Promise.reject(new Error('Slot ocupado.'));
      const gems = getOfflineGems(characterId);
      const gema =
        gems.find((g) => g.gem_id === gemId && g.estado !== 'bruta') ||
        gems.find((g) => g.gem_id === gemId);
      if (!gema) return Promise.reject(new Error('Gema não encontrada.'));
      if (gema.estado === 'bruta' || gema.estado === 'destruida') {
        return Promise.reject(new Error('💎 Requer polimento antes de usar'));
      }
      removeOfflineGem(characterId, gemId, gema.estado);
      socketedGems[slotIndex] = gemId;
      const socketedGemEstados = Array.isArray(item.socketedGemEstados)
        ? [...item.socketedGemEstados]
        : [];
      socketedGemEstados[slotIndex] = gema.estado;
      syncOfflineArmas(c, equipSlot, { ...item, socketedGems, socketedGemEstados });
      localStorage.setItem('cbr_offline_chars', JSON.stringify(chars));
      return Promise.resolve({ ok: true, character: c });
    }
    return auth(`/api/characters/${characterId}/socket`, { method: 'POST', body: JSON.stringify({ slot, gemId }) });
  },
  unsocketGem: (characterId, slot) => {
    if (isOffline()) {
      const chars = getOfflineCharacters();
      const c = chars.find((ch) => ch.id === characterId);
      if (!c) return Promise.reject(new Error('Personagem não encontrado.'));
      const [equipSlot, slotIndexStr] = slot.split('_');
      const slotIndex = parseInt(slotIndexStr, 10);
      const item = c.equipment?.[equipSlot];
      if (!item) return Promise.reject(new Error('Nenhum equipamento.'));
      const socketedGems = item.socketedGems || [];
      const gemId = socketedGems[slotIndex];
      if (!gemId) return Promise.reject(new Error('Slot vazio.'));
      const estadoVolta = item.socketedGemEstados?.[slotIndex] || 'polido';
      addOfflineGem(characterId, gemId, estadoVolta);
      socketedGems[slotIndex] = null;
      const socketedGemEstados = Array.isArray(item.socketedGemEstados)
        ? [...item.socketedGemEstados]
        : [];
      socketedGemEstados[slotIndex] = null;
      syncOfflineArmas(c, equipSlot, { ...item, socketedGems, socketedGemEstados });
      localStorage.setItem('cbr_offline_chars', JSON.stringify(chars));
      return Promise.resolve({ ok: true, character: c });
    }
    return auth(`/api/characters/${characterId}/socket`, { method: 'DELETE', body: JSON.stringify({ slot }) });
  },
};

// Funções de autenticação da sessão atual.
export function getPlayer() {
  const raw = localStorage.getItem('cbr_player');
  return raw ? JSON.parse(raw) : null;
}

export function setPlayerSession(player, token) {
  localStorage.setItem('cbr_player', JSON.stringify(player));
  localStorage.setItem('cbr_player_name', player.name);
  setToken(token);
}

export function logout() {
  clearToken();
}

const ACK_TIMEOUT_MS = 10000;

export function emitAck(event, payload) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error('O servidor demorou para responder. Verifique a conexão e tente novamente.'));
    }, ACK_TIMEOUT_MS);

    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn(value);
    };

    try {
      getSocket().emit(event, payload, (ack) => {
        if (ack && ack.ok) finish(resolve, ack);
        else finish(reject, new Error((ack && ack.error) || 'Erro no servidor'));
      });
    } catch (err) {
      finish(reject, err);
    }
  });
}

export { isOffline };







