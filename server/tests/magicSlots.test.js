import { describe, it, expect, beforeEach } from 'vitest';
import {
  ARMAS_SLOTS,
  EQUIPAMENTOS_MAGICOS_SLOTS,
} from '../src/game/sistema.js';
import {
  ARMAS_SLOTS as CLIENT_ARMAS_SLOTS,
  EQUIPAMENTOS_MAGICOS_SLOTS as CLIENT_MAGIC_SLOTS,
} from '../../src/game/sistema.js';
import {
  itensComGemas, gemsAttrs, penalidadesEquipamento, attributeBreakdown, deriveStats,
} from '../src/game/data.js';
import {
  itensComGemas as itensComGemasCliente,
  deriveStats as deriveStatsCliente,
} from '../../src/game/data.js';
import { vivianitaEquipada, VIVIANITA_CONFIG } from '../../src/game/vivianita.js';
import { buildCharacterData } from '../src/services/characters.js';

// localStorage polyfill para rodar também em Vitest/Node (no navegador já existe).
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

// O shim de Vitest do harness não implementa `.rejects`; capturamos a rejeição
// explicitamente para manter o teste compatível com Vitest e com o navegador.
async function esperaRejeicao(promessa, trecho) {
  let erro = null;
  try {
    await promessa;
  } catch (e) {
    erro = e;
  }
  expect(String(erro?.message || erro)).toContain(trecho);
}

const ATTRS = { forca: 8, inteligencia: 4, resistencia: 8, destreza: 5, reflexos: 5 };

function itemMagico(tipo, extra = {}) {
  return {
    id: `mag-${tipo}`,
    nome: `Item de ${tipo}`,
    tipo,
    defesa: 2,
    bonus: { inteligencia: 1 },
    penalidade: { destreza: 1 },
    socketSlots: 1,
    ...extra,
  };
}

describe('Slots próprios dos equipamentos mágicos (aditivos)', () => {
  it('mantém o arsenal de 3 armas e define exatamente os 5 slots mágicos em cliente e servidor', () => {
    const esperado = ['cajado', 'varinha', 'grimorio', 'orbe', 'catalisador'];
    expect(ARMAS_SLOTS).toEqual(['perto', 'distancia', 'utilitaria']);
    expect(CLIENT_ARMAS_SLOTS).toEqual(['perto', 'distancia', 'utilitaria']);
    expect(EQUIPAMENTOS_MAGICOS_SLOTS).toEqual(esperado);
    expect(CLIENT_MAGIC_SLOTS).toEqual(esperado);
  });

  it('itensComGemas inclui os 5 slots mágicos com categoria de gema acessorio', () => {
    const equipment = Object.fromEntries(
      EQUIPAMENTOS_MAGICOS_SLOTS.map((tipo) => [tipo, itemMagico(tipo)]),
    );
    const lista = itensComGemas(equipment);
    expect(lista).toHaveLength(5);
    expect(lista.every((e) => e.categoria === 'acessorio')).toBe(true);
    expect(itensComGemasCliente(equipment)).toHaveLength(5);
  });

  it('gemas em slots mágicos somam bônus pela categoria acessorio', () => {
    const equipment = { cajado: itemMagico('cajado', { socketedGems: ['gemaTesteMagica'] }) };
    const gemas = {
      gemaTesteMagica: { id: 'gemaTesteMagica', efeitos: { acessorio: { bonus: { inteligencia: 2 } }, arma: { bonus: { forca: 9 } } } },
    };
    expect(gemsAttrs(equipment, gemas)).toEqual({ inteligencia: 2 });
  });

  it('bônus, penalidades e defesa dos slots mágicos entram nos atributos e deriveStats', () => {
    const equipment = {
      armas: { perto: { id: 'espada', tipo: 'arma', bonus: { forca: 1 }, defesa: 0 } },
      cajado: itemMagico('cajado', { bonus: { inteligencia: 3 }, penalidade: { reflexos: 2 }, defesa: 4 }),
      grimorio: itemMagico('grimorio', { bonus: { resistencia: 2 }, defesa: 3 }),
    };
    const br = attributeBreakdown(ATTRS, equipment);
    expect(br.equipment.inteligencia).toBe(3);
    expect(br.equipment.resistencia).toBe(2);
    expect(br.penalties.reflexos).toBe(2);
    expect(penalidadesEquipamento(equipment)).toEqual({ reflexos: 2, destreza: 1 });
    const stats = deriveStats([], 1, ATTRS, equipment);
    // (4 + 3) * 10 de mana; 500 + (8 + 2) * 10 de vida; (4 + 3) * 10 de defesa.
    expect(stats.mpMax).toBe(70);
    expect(stats.hpMax).toBe(600);
    expect(stats.defesa).toBe(70);
    expect(deriveStatsCliente([], 1, ATTRS, equipment).defesa).toBe(70);
  });

  it('buildCharacterData preserva os 5 slots mágicos na normalização', () => {
    const equipment = Object.fromEntries(
      EQUIPAMENTOS_MAGICOS_SLOTS.map((tipo) => [tipo, itemMagico(tipo)]),
    );
    const dados = buildCharacterData('p1', {
      name: 'Maga', attributes: ATTRS, races: [], classes: [], equipment,
    });
    for (const tipo of EQUIPAMENTOS_MAGICOS_SLOTS) {
      expect(dados.equipment[tipo]?.id).toBe(`mag-${tipo}`);
    }
  });

  it('Vivianita não é ativada por gemas em slots mágicos (regra aprovada intacta)', () => {
    const equipment = {
      armadura: { id: 'armadura', tipo: 'armadura', socketedGems: [] },
      cajado: itemMagico('cajado', { socketedGems: [VIVIANITA_CONFIG.gemId] }),
    };
    expect(vivianitaEquipada(equipment)).toBeNull();
    const naArmadura = {
      ...equipment,
      armadura: { ...equipment.armadura, socketedGems: [VIVIANITA_CONFIG.gemId] },
    };
    expect(vivianitaEquipada(naArmadura)?.categoria).toBe('armadura');
  });

  it('offline: equipa, troca, desequipa e recusa tipo incompatível nos slots mágicos', async () => {
    localStorage.clear();
    const c = {
      id: 'char-slots',
      name: 'Maga',
      level: 1,
      attributes: { ...ATTRS },
      classes: [],
      races: [],
      equipment: {},
      inventory: [
        itemMagico('cajado', { id: 'cajado-a', bonus: { inteligencia: 2 } }),
        itemMagico('cajado', { id: 'cajado-b', bonus: { inteligencia: 4 } }),
        itemMagico('varinha', { id: 'varinha-a' }),
      ],
    };
    localStorage.setItem('cbr_offline_chars', JSON.stringify([c]));
    localStorage.setItem('cbr_offline_player', JSON.stringify({ id: 'p1', name: 'Jogador' }));

    await esperaRejeicao(api.equipItem('char-slots', 'cajado', 'varinha-a'),
      'Este item não pode ser equipado neste slot.');

    let res = await api.equipItem('char-slots', 'cajado', 'cajado-a');
    expect(res.character.equipment.cajado.id).toBe('cajado-a');
    expect(res.character.inventory.some((it) => it.id === 'cajado-a')).toBe(false);

    res = await api.equipItem('char-slots', 'cajado', 'cajado-b');
    expect(res.character.equipment.cajado.id).toBe('cajado-b');
    expect(res.character.inventory.some((it) => it.id === 'cajado-a')).toBe(true);

    res = await api.equipItem('char-slots', 'varinha', 'varinha-a');
    expect(res.character.equipment.varinha.id).toBe('varinha-a');
    expect(res.character.equipment.cajado.id).toBe('cajado-b');

    res = await api.equipItem('char-slots', 'cajado', '');
    expect(res.character.equipment.cajado).toBeNull();
    expect(res.character.inventory.some((it) => it.id === 'cajado-b')).toBe(true);
  });

  it('offline: encaixa gema em slot mágico e o bônus aparece nos atributos', async () => {
    localStorage.clear();
    const c = {
      id: 'char-gemas',
      name: 'Maga',
      level: 1,
      attributes: { ...ATTRS },
      classes: [],
      races: [],
      equipment: { orbe: itemMagico('orbe', { id: 'orbe-1', socketSlots: 1 }) },
      inventory: [],
    };
    localStorage.setItem('cbr_offline_chars', JSON.stringify([c]));
    localStorage.setItem('cbr_offline_gems', JSON.stringify({ 'char-gemas': [{ gem_id: 'gemaTesteMagica', estado: 'polido' }] }));

    const res = await api.socketGem('char-gemas', 'orbe_0', 'gemaTesteMagica');
    expect(res.character.equipment.orbe.socketedGems[0]).toBe('gemaTesteMagica');
    const gemas = { gemaTesteMagica: { id: 'gemaTesteMagica', efeitos: { acessorio: { bonus: { inteligencia: 2 } } } } };
    expect(gemsAttrs(res.character.equipment, gemas)).toEqual({ inteligencia: 2 });
  });
});
