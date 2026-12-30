import { describe, it, expect, beforeEach } from 'vitest';
import {
  TIPOS_CONSUMIVEL,
  validarEfeitosConsumivel,
  validarCustoConsumivel,
  consumivelParaInventario,
  efeitosConsumivelDescricao,
} from '../src/game/customConsumables.js';
import { validateCustomConsumable } from '../src/services/customContent.js';
import { BattleManager } from '../src/game/battleManager.js';

if (typeof globalThis.localStorage === 'undefined') {
  const mapa = new Map();
  globalThis.localStorage = {
    getItem: (k) => (mapa.has(k) ? mapa.get(k) : null),
    setItem: (k, v) => mapa.set(k, String(v)),
    removeItem: (k) => mapa.delete(k),
    clear: () => mapa.clear(),
  };
}
const { api } = await import('../../src/api.js');

async function esperaRejeicao(promessa, trecho) {
  let erro = null;
  try {
    await promessa;
  } catch (e) {
    erro = e;
  }
  expect(String(erro?.message || erro)).toContain(trecho);
}

const RECEITA = {
  nome: 'Poção de Âmbar',
  tipo: 'pocao',
  emoji: '🧪',
  descricao: 'Cura e restaura mana.',
  custo: 120,
  efeitos: {
    cura: 80,
    mana: 30,
    buffFisico: 0.2,
    buffMagico: 0.1,
    buffTurns: 4,
    status: { tipo: 'regeneracao', turnos: 3, dano: 20 },
    removeStatus: ['veneno', 'statusInexistente'],
    drunk: true,
    drunkTurns: 2,
    efeitoInexistente: 999,
  },
  is_public: false,
};

describe('Receitas de comidas, bebidas e poções (schema reaproveitado)', () => {
  it('aceita só os 3 tipos e limita nome, emoji e descrição', () => {
    expect(TIPOS_CONSUMIVEL).toEqual(['comida', 'bebida', 'pocao']);
    expect(() => validateCustomConsumable({ nome: '' })).toThrow('Informe o nome do consumível.');
    expect(() => validateCustomConsumable({ nome: 'X', tipo: 'arma' })).toThrow('Tipo de consumível inválido.');
    const v = validateCustomConsumable({ ...RECEITA, nome: '  X  '.padEnd(120, 'a'), emoji: '🧪🎨🎨🎨🎨🎨🎨🎨🎨' });
    expect(v.nome).toHaveLength(60);
    expect(v.emoji.length).toBeLessThanOrEqual(8);
    expect(v.custo).toBe(120);
  });

  it('sanitiza efeitos: mantém campos do combate, descarta inventados e aplica limites', () => {
    const e = validarEfeitosConsumivel(RECEITA.efeitos);
    expect(e).toEqual({
      cura: 80,
      mana: 30,
      buffFisico: 0.2,
      buffMagico: 0.1,
      buffTurns: 4,
      removeStatus: 'veneno',
      status: { tipo: 'regeneracao', turnos: 3, dano: 20 },
      drunk: true,
      drunkTurns: 2,
    });
    expect(efeitosConsumivelDescricao(e).join(' | ')).toContain('+80 HP');
    expect(efeitosConsumivelDescricao(e).join(' | ')).toContain('Limpa Veneno');
  });

  it('custo é opcional e clampado, sem inventar preço', () => {
    expect(validarCustoConsumivel(undefined)).toBe(0);
    expect(validarCustoConsumivel(-5)).toBe(0);
    expect(validarCustoConsumivel(999999999)).toBe(1000000);
    expect(validarEfeitosConsumivel({ cura: -50, mana: 'abc' })).toEqual({});
    expect(validarEfeitosConsumivel({ status: { tipo: 'inexistente' }, removeStatus: ['nope'] })).toEqual({});
  });

  it('converte receita em snapshot de inventário no formato do combate', () => {
    const item = consumivelParaInventario({ ...RECEITA, id: 'rec-1' }, 'inv-1');
    expect(item).toMatchObject({
      id: 'inv-1', receitaId: 'rec-1', origemCustom: true,
      nome: 'Poção de Âmbar', tipo: 'pocao', emoji: '🧪', custo: 120,
      cura: 80, mana: 30, buffFisico: 0.2, buffTurns: 4,
    });
    expect(['pocao', 'bebida', 'comida']).toContain(item.tipo);
  });

  it('item preparado funciona no _resolveItem existente sem mudar o motor', () => {
    const manager = new BattleManager({ emit: () => {}, saveBattle: () => {}, onBattleEnd: () => {} });
    const p = {
      charName: 'Hero', alive: true, hp: 100, hpMax: 1000, mp: 0, mpMax: 100,
      statuses: [{ id: 'veneno' }], inventory: [],
      buffPhysical: 1, buffMagic: 1, buffTurns: 0, drunk: false, drunkTurns: 0,
      races: [], classes: [], equipment: {}, voando: false, ultimateMode: false,
    };
    const item = consumivelParaInventario(RECEITA, 'inv-batalha');
    p.inventory.push(item);
    const battle = { log: [] };
    manager._resolveItem(battle, p, item);
    expect(p.hp).toBe(180);
    expect(p.mp).toBe(30);
    expect(p.buffPhysical).toBeCloseTo(1.2);
    expect(p.buffMagic).toBeCloseTo(1.1);
    expect(p.buffTurns).toBe(4);
    expect(p.statuses.some((s) => s.id === 'veneno')).toBe(false);
    expect(p.statuses.some((s) => s.id === 'regeneracao')).toBe(true);
    expect(p.drunk).toBe(true);
    expect(p.inventory).toHaveLength(0);
    expect(battle.log.map((l) => l.text).join(' ')).toContain('Poção de Âmbar');
  });
});

describe('Registro → Taverna (offline): receitas e preparo', () => {
  beforeEach(() => localStorage.clear());

  it('cria, lista, edita e exclui receitas respeitando visibilidade', async () => {
    localStorage.setItem('cbr_offline_player', JSON.stringify({ id: 'p1', name: 'Ana' }));
    const criada = await api.createCustomConsumable(RECEITA);
    expect(criada.ok).toBe(true);
    expect(criada.consumivel.creator_id).toBe('p1');
    expect(criada.consumivel.efeitos.cura).toBe(80);

    const publica = await api.createCustomConsumable({ ...RECEITA, nome: 'Chá Verde', tipo: 'bebida', is_public: true });
    expect(publica.consumivel.is_public).toBe(true);

    const mine = await api.listCustomConsumables({ mine: true });
    expect(mine.consumables).toHaveLength(2);
    const world = await api.listCustomConsumables();
    expect(world.consumables).toHaveLength(2);

    await api.updateCustomConsumable(criada.consumivel.id, { ...RECEITA, nome: 'Poção de Âmbar II', custo: 200 });
    const atual = await api.listCustomConsumables({ mine: true });
    expect(atual.consumables.find((r) => r.id === criada.consumivel.id).nome).toBe('Poção de Âmbar II');

    await api.deleteCustomConsumable(criada.consumivel.id);
    const restantes = await api.listCustomConsumables({ mine: true });
    expect(restantes.consumables).toHaveLength(1);
  });

  it('prepara na Taverna: cobra carteira, guarda no inventário e recusa sem ouro', async () => {
    localStorage.setItem('cbr_offline_player', JSON.stringify({ id: 'p1', name: 'Ana' }));
    localStorage.setItem('cbr_offline_wallet', '500');
    localStorage.setItem('cbr_offline_chars', JSON.stringify([{
      id: 'c1', name: 'Hero', inventory: [], equipment: {},
    }]));
    const { consumivel: rec } = await api.createCustomConsumable({ ...RECEITA, custo: 120 });

    const res = await api.craftConsumable('c1', rec.id);
    expect(res.ok).toBe(true);
    expect(res.walletCents).toBe(380);
    expect(res.item).toMatchObject({ origemCustom: true, nome: 'Poção de Âmbar', cura: 80, mana: 30 });

    const chars = JSON.parse(localStorage.getItem('cbr_offline_chars'));
    expect(chars[0].inventory).toHaveLength(1);
    expect(chars[0].inventory[0].receitaId).toBe(rec.id);
    expect(Number(localStorage.getItem('cbr_offline_wallet'))).toBe(380);

    localStorage.setItem('cbr_offline_wallet', '10');
    await esperaRejeicao(api.craftConsumable('c1', rec.id), 'Ouro insuficiente.');
    await esperaRejeicao(api.craftConsumable('c1', 'inexistente'), 'Receita não encontrada.');
  });
});
