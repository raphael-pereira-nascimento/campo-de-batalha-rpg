import { describe, it, expect, afterEach } from 'vitest';
import {
  TIPOS_PERSONALIZAVEIS,
  normalizarRegrasMelhoria,
  regrasMelhoriaParaLista,
  listaParaRegrasMelhoria,
  customEquipmentParaDef,
  resolverBonusMelhoria,
} from '../src/game/customEquipment.js';
import { MATERIAL_IDS, getMaterialById } from '../../src/game/materials.js';
import {
  getEquipamentoById,
  getEquipamentosPorTipo,
  registrarEquipamentosCustomizados,
} from '../../src/game/equipments.js';
import {
  bonusMelhoriaPorNivel,
  calcularAtributosEquipamento,
  calcularCustoFabricacao,
  calcularCustoMelhoria,
  craftarEquipamento,
  melhorarEquipamento,
} from '../../src/game/forge.js';
import {
  validateCustomEquipment,
  decorateEquipment,
} from '../src/services/customContent.js';
import { sanitizarItemCraftado } from '../src/services/characters.js';

const BASE = {
  id: 'custom-lamina-1',
  creator_id: 'player-1',
  nome: 'Lâmina de Cinzas',
  tipo: 'arma',
  subcategoria: 'lâmina',
  raridade: 'rara',
  peso: 2.5,
  slots: 2,
  preco_base: 400,
  dano_base: 8,
  defesa: 0,
  bonus: { destreza: 1 },
  penalidade: { reflexos: -1 },
  maleficio: 'Pesada para iniciantes',
  descricao: 'Forjada sob um eclipse.',
  melhorias_por_material: {
    diamante: { forca: 2 },
    metal: { resistencia: 2 },
    padrao: { destreza: 1 },
  },
  is_public: true,
};

describe('Registro do Mundo — cadastro de equipamentos para a Forja', () => {
  afterEach(() => registrarEquipamentosCustomizados([]));

  it('aceita os 8 tipos personalizáveis e campos aditivos na validação', () => {
    expect(TIPOS_PERSONALIZAVEIS).toHaveLength(8);
    for (const tipo of TIPOS_PERSONALIZAVEIS) {
      const validado = validateCustomEquipment({ ...BASE, id: undefined, tipo });
      expect(validado.tipo).toBe(tipo);
      expect(validado.raridade).toBe('rara');
      expect(validado.peso).toBe(2.5);
      expect(validado.slots).toBe(2);
      expect(validado.preco_base).toBe(400);
      expect(validado.descricao).toContain('eclipse');
    }
  });

  it('rejeita tipo desconhecido e descarta regras de melhoria com material inválido', () => {
    expect(() => validateCustomEquipment({ ...BASE, tipo: 'drone' })).toThrow('Tipo de equipamento inválido.');
    const validado = validateCustomEquipment({
      ...BASE,
      melhorias_por_material: {
        materialInexistente: { forca: 3 },
        diamante: { forca: 9, inteligencia: 2 },
        metal: { resistencia: 0 },
        padrao: { destreza: 1 },
      },
    });
    expect(validado.melhorias_por_material.materialInexistente).toBeUndefined();
    expect(validado.melhorias_por_material.diamante.forca).toBe(3);
    expect(validado.melhorias_por_material.metal).toBeUndefined();
    expect(validado.melhorias_por_material.padrao.destreza).toBe(1);
  });

  it('converte linha do banco em definição da Forja sem alterar o catálogo oficial', () => {
    const def = customEquipmentParaDef(BASE, MATERIAL_IDS);
    expect(def.id).toBe(BASE.id);
    expect(def.nome).toBe(BASE.nome);
    expect(def.tipo).toBe('arma');
    expect(def.subcategoria).toBe('lâmina');
    expect(def.raridade).toBe('rara');
    expect(def.danoBase).toBe(8);
    expect(def.slots).toBe(2);
    expect(def.precoBase).toBe(400);
    expect(def.origem).toBe('custom');
    expect(def.customEquipmentId).toBe(BASE.id);
    expect(def.melhoriasPorMaterial.diamante).toEqual({ forca: 2 });
    expect(def.descricao).toContain('Malefício: Pesada');

    const oficialAntes = getEquipamentoById('espada_longa');
    registrarEquipamentosCustomizados([def]);
    expect(getEquipamentoById(BASE.id)).toBe(def);
    expect(getEquipamentoById('espada_longa')).toBe(oficialAntes);
    expect(getEquipamentosPorTipo('arma').some((e) => e.id === BASE.id)).toBe(true);
    expect(getEquipamentosPorTipo('cajado').some((e) => e.id === BASE.id)).toBe(false);
  });

  it('faz round-trip entre lista do formulário e objeto salvo', () => {
    const lista = [{ material: 'diamante', atributo: 'forca', valor: 2 }, { material: 'metal', atributo: 'resistencia', valor: 3 }];
    const regras = listaParaRegrasMelhoria(lista, MATERIAL_IDS);
    expect(regras).toEqual({ diamante: { forca: 2 }, metal: { resistencia: 3 } });
    expect(regrasMelhoriaParaLista(regras)).toEqual(lista);
    expect(normalizarRegrasMelhoria([{ material: 'ferro', atributo: 'forca', valor: 2 }], MATERIAL_IDS))
      .toEqual({ ferro: { forca: 2 } });
  });

  it('decora melhorias_por_material do banco como objeto', () => {
    const row = decorateEquipment({ ...BASE, melhorias_por_material: '{"metal":{"resistencia":2}}' });
    expect(row.melhorias_por_material).toEqual({ metal: { resistencia: 2 } });
  });
});

describe('Forja — melhoria por material só em equipamentos criados no Registro', () => {
  afterEach(() => registrarEquipamentosCustomizados([]));

  it('resolve prioridade: material específico > categoria > padrão > provisório', () => {
    const def = customEquipmentParaDef(BASE, MATERIAL_IDS);
    expect(resolverBonusMelhoria(def, getMaterialById('diamante'))).toEqual({ bonus: { forca: 2 }, fonte: 'material' });
    expect(resolverBonusMelhoria(def, getMaterialById('ferro'))).toEqual({ bonus: { resistencia: 2 }, fonte: 'categoria' });
    expect(resolverBonusMelhoria(def, getMaterialById('minerioFerro'))).toEqual({ bonus: { destreza: 1 }, fonte: 'padrao' });
    expect(resolverBonusMelhoria(
      customEquipmentParaDef({ ...BASE, melhorias_por_material: { minerio: { reflexos: 2 }, padrao: { destreza: 1 } } }, MATERIAL_IDS),
      getMaterialById('minerioFerro'),
    )).toEqual({ bonus: { reflexos: 2 }, fonte: 'categoria' });
    expect(resolverBonusMelhoria(customEquipmentParaDef({ ...BASE, melhorias_por_material: {} }, MATERIAL_IDS), getMaterialById('ferro')))
      .toEqual({ bonus: { resistencia: 1 }, fonte: 'provisorio' });
    expect(resolverBonusMelhoria(customEquipmentParaDef({ ...BASE, melhorias_por_material: {} }, MATERIAL_IDS), getMaterialById('pedraDaAlma')))
      .toEqual({ bonus: { inteligencia: 1 }, fonte: 'provisorio' });
    expect(resolverBonusMelhoria(getEquipamentoById('espada_longa'), getMaterialById('diamante'))).toBeNull();
  });

  it('mantém a regra aprovada do catálogo oficial intacta', () => {
    const espada = { ...getEquipamentoById('espada_longa'), melhoriaNivel: 2 };
    expect(bonusMelhoriaPorNivel({ ...espada, materiais: { primario: getMaterialById('diamante') } }))
      .toEqual({ forca: 1 });
    const resultado = melhorarEquipamento({
      ...espada,
      materiais: { primario: getMaterialById('diamante') },
      atributosFinais: { forca: 5 },
    });
    expect(resultado.nivelNovo).toBe(3);
    expect(resultado.atributosAdicionados).toEqual({ forca: 1 });
    expect(resultado.equip.atributosFinais.forca).toBe(6);
  });

  it('aumenta o atributo definido para o material na peça criada e preserva custo padrão quando não configurado', () => {
    registrarEquipamentosCustomizados([customEquipmentParaDef(BASE, MATERIAL_IDS)]);
    const craftedDiamante = craftarEquipamento(BASE.id, 'diamante');
    const craftedFerro = craftarEquipamento(BASE.id, 'ferro');
    expect(craftedDiamante.ok).toBe(true);
    expect(craftedFerro.ok).toBe(true);
    expect(craftedDiamante.equip.origem).toBe('custom');
    expect(craftedDiamante.custo).toBe(calcularCustoFabricacao(BASE.id, 'diamante'));

    const melhoriaDiamante = melhorarEquipamento(craftedDiamante.equip);
    const melhoriaFerro = melhorarEquipamento(craftedFerro.equip);
    expect(melhoriaDiamante.atributosAdicionados).toEqual({ forca: 2 });
    expect(melhoriaFerro.atributosAdicionados).toEqual({ resistencia: 2 });
    expect(melhoriaDiamante.custo).toBe(melhoriaFerro.custo);
    expect(melhoriaDiamante.nivelNovo).toBe(melhoriaFerro.nivelNovo);
    expect(melhoriaDiamante.equip.atributosFinais.forca)
      .toBe((craftedDiamante.equip.atributosFinais.forca || 0) + 2);
    expect(melhoriaFerro.equip.atributosFinais.resistencia)
      .toBe((craftedFerro.equip.atributosFinais.resistencia || 0) + 2);
  });

  it('permite custo/limite configuráveis por material apenas em peças criadas', () => {
    const custom = customEquipmentParaDef({
      ...BASE,
      melhorias_por_material: {
        diamante: { forca: 2, custoBase: 50, custoMult: 2, nivelMax: 2 },
        padrao: { destreza: 1 },
      },
    }, MATERIAL_IDS);
    registrarEquipamentosCustomizados([custom]);
    const crafted = craftarEquipamento(BASE.id, 'diamante');
    expect(calcularCustoMelhoria(0, crafted.equip)).toBe(50);
    expect(calcularCustoMelhoria(1, crafted.equip)).toBe(100);
    const m1 = melhorarEquipamento(crafted.equip);
    expect(m1.ok).toBe(true);
    const m2 = melhorarEquipamento(m1.equip);
    expect(m2.ok).toBe(true);
    const m3 = melhorarEquipamento(m2.equip);
    expect(m3.ok).toBe(false);
    expect(m3.motivo).toMatch(/nível máximo/i);

    // Catálogo oficial continua sem limite/custo custom.
    const espada = { ...getEquipamentoById('espada_longa'), melhoriaNivel: 2 };
    expect(calcularCustoMelhoria(2, espada)).toBe(calcularCustoMelhoria(2));
  });

  it('continua aplicando a composição oficial de materiais na criação', () => {
    registrarEquipamentosCustomizados([customEquipmentParaDef(BASE, MATERIAL_IDS)]);
    const comPrimario = calcularAtributosEquipamento(BASE.id, 'diamante');
    const comPrimarioESecundario = calcularAtributosEquipamento(BASE.id, 'diamante', 'ferro');
    expect(comPrimario.ok).toBe(true);
    expect(comPrimarioESecundario.ok).toBe(true);
    expect(comPrimario.categoriaEfeito).toBe('armaLamina');
    expect(comPrimarioESecundario.composicao.bonusFinal).toEqual(comPrimario.composicao.bonusFinal);
  });
});

describe('Persistência — item craftado criado no Registro', () => {
  it('preserva origem, customEquipmentId e melhoriasPorMaterial e aceita tipos mágicos', () => {
    const salvo = sanitizarItemCraftado({
      nome: 'Cajado de Cinzas',
      tipo: 'cajado',
      origem: 'custom',
      customEquipmentId: 'custom-cajado-1',
      melhoriasPorMaterial: { magico: { inteligencia: 2 } },
      atributosFinais: { inteligencia: 4 },
    });
    expect(salvo.tipo).toBe('cajado');
    expect(salvo.origem).toBe('custom');
    expect(salvo.customEquipmentId).toBe('custom-cajado-1');
    expect(salvo.melhoriasPorMaterial).toEqual({ magico: { inteligencia: 2 } });
  });
});
