// Sistema de Encantamentos / Combinações Elementais (CATÁLOGO CONFIGURÁVEL)
// Estado padrão: provisório (não promover a aprovado sem confirmação explícita).
// Este módulo é dados/configuração; não aplica efeitos automaticamente no motor.

export const ENCHANTMENT_STATUS = {
  aprovado: { id: 'aprovado', nome: 'Aprovado' },
  provisorio: { id: 'provisorio', nome: 'Provisório' },
  sugestao: { id: 'sugestao', nome: 'Sugestão nova' },
};

export const ENCHANTMENT_CATEGORIES = {
  unica: { id: 'unica', nome: 'Afinidade única', elementos: 1, espacosPadrao: 1 },
  dupla: { id: 'dupla', nome: 'Combinação dupla', elementos: 2, espacosPadrao: 2 },
  tripla: { id: 'tripla', nome: 'Combinação tripla', elementos: 3, espacosPadrao: 3 },
};

export const ENCHANTMENT_ELEMENTS = [
  'Fogo', 'Água', 'Gelo', 'Ar', 'Planta', 'Elétrico', 'Luz', 'Sombrio',
  'Psíquico', 'Cura', 'Suporte', 'Dor', 'Veneno', 'Tempo', 'Invocações', 'Sangue', 'Metais', 'Ilusão',
];

export const ENCHANTMENT_LEVELS = {
  I: { id: 'I', nome: 'Nível I', referenciaPotencia: 0.05 },
  II: { id: 'II', nome: 'Nível II', referenciaPotencia: 0.10 },
  III: { id: 'III', nome: 'Nível III', referenciaPotencia: 0.15 },
};

export const FABRICATION_PROFILES = {
  comum: { id: 'comum', nome: 'Encantador comum', podeFabricar: ['unica', 'dupla'] },
  especializado: {
    id: 'especializado', nome: 'Encantador especializado', podeFabricar: ['unica', 'dupla', 'tripla'],
    especializacoesSugeridas: [
      { id: 'elementalista', nome: 'Elementalista', elementos: ['Fogo', 'Água', 'Gelo', 'Ar', 'Planta', 'Elétrico'] },
      { id: 'arcanista', nome: 'Arcanista', elementos: ['Psíquico', 'Ilusão', 'Tempo', 'Invocações'] },
      { id: 'encantador_sagrado', nome: 'Encantador Sagrado', elementos: ['Luz', 'Cura', 'Suporte'] },
      { id: 'necroencantador', nome: 'Necroencantador', elementos: ['Sombrio', 'Sangue', 'Invocações'] },
    ],
  },
};

export const CONDITION_OPERATORS = ['E', 'OU', 'EXCETO'];
export const CONDITION_GROUPS = {
  vida: ['HP cheio', 'HP abaixo de 75%', 'HP abaixo de 50%', 'HP abaixo de 25%'],
  mana: ['Mana cheia', 'Mana abaixo de 75%', 'Mana abaixo de 50%', 'Mana abaixo de 25%', 'Mana zerada'],
  combate: ['Receber um golpe', 'Bloquear um ataque', 'Executar um ataque crítico', 'Derrotar um inimigo', 'Enfrentar um chefe', 'Estar cercado', 'Passar um turno sem atacar'],
  ambiente: ['Dia', 'Noite', 'Subterrâneo', 'Neve', 'Ambiente vulcânico', 'Chuva', 'Eclipse'],
  magia: ['Buff ativo', 'Maldição ativa', 'Veneno ativo', 'Magia sombria ativa', 'Invocação ativa', 'Elemento específico utilizado'],
};

export const ACQUISITION_METHODS = [
  'Fabricação por encantadores', 'Pergaminhos de encantamento', 'Exploração de masmorras', 'Baús e tesouros',
  'Bibliotecas e laboratórios', 'Recompensas de chefes', 'Eventos especiais', 'Comerciantes e NPCs', 'Equipamentos encontrados durante aventuras',
];

const NIVEL_BASE = (efeito) => ({
  I: { efeito: `${efeito} (Nível I — referência +5%, configurável).`, custo: null, requisitos: [] },
  II: { efeito: `${efeito} (Nível II — referência +10%, configurável).`, custo: null, requisitos: [] },
  III: { efeito: `${efeito} (Nível III — referência +15%, configurável).`, custo: null, requisitos: [] },
});

const BASE_ENCHANTMENT = {
  estadoAprovacao: 'provisorio',
  raridade: null,
  nivel: 'I',
  espacosOcupados: null,
  equipamentosCompativeis: [],
  efeitosPositivos: [],
  efeitosNegativos: [],
  operacao: null,
  condicoesAtivacao: { operador: 'E', itens: [] },
  requisitos: [],
  interacoes: [],
  materiaisNecessarios: [],
  receitaFabricacao: { ingredientes: [], custo: null, observacao: 'Receita/custos configuráveis; não usar como preço definitivo.' },
  profissaoNecessaria: [],
  metodosObtencao: [...ACQUISITION_METHODS],
  riscosFabricacao: {
    configuravel: true,
    niveisBaixosSemRisco: true,
    niveisIntermediariosSemRisco: true,
    niveisAltosPodemFalhar: true,
    consequenciasPossiveis: ['Perda de materiais', 'Pergaminho inutilizado', 'Encantamento incompleto', 'Necessidade de repetir a fabricação'],
    destruicaoEquipamentoAutomatica: false,
    probabilidade: null,
  },
  metodosRemocao: [],
  niveis: null,
  limitacoes: [],
  configuravel: true,
};

const e = (obj) => ({
  ...BASE_ENCHANTMENT,
  ...obj,
  metodosObtencao: obj.metodosObtencao || [...ACQUISITION_METHODS],
  riscosFabricacao: { ...BASE_ENCHANTMENT.riscosFabricacao, ...(obj.riscosFabricacao || {}) },
  receitaFabricacao: { ...BASE_ENCHANTMENT.receitaFabricacao, ...(obj.receitaFabricacao || {}) },
  niveis: obj.niveis || NIVEL_BASE(obj.efeitoBase || obj.descricao || ''),
});

// Catálogo inicial (provisório/configurável). IDs reservados: EN-CB-001..016, EN-CC-001..004.
export const COMBINACOES_ELEMENTAIS = [
  e({ id: 'EN-CB-001', nome: 'Tempestade Ígnea', descricao: 'Aumenta a propagação e o alcance de efeitos de fogo.', categoria: 'dupla', elementoPrincipal: 'Fogo', elementosSecundarios: ['Ar'], espacosOcupados: 2, equipamentosCompativeis: ['Armas', 'Equipamentos mágicos'], efeitosPositivos: ['Aumenta a propagação e o alcance de efeitos de fogo.'], efeitoBase: 'Aumenta propagação e alcance de efeitos de fogo', metodosObtencao: [...ACQUISITION_METHODS], profissaoNecessaria: ['Encantador comum', 'Encantador especializado (Elementalista)'] }),
  e({ id: 'EN-CB-002', nome: 'Prisão Glacial', descricao: 'Facilita o congelamento de inimigos molhados e melhora efeitos de lentidão ou congelamento.', categoria: 'dupla', elementoPrincipal: 'Água', elementosSecundarios: ['Gelo'], espacosOcupados: 2, equipamentosCompativeis: ['Armas', 'Equipamentos mágicos'], efeitosPositivos: ['Facilita congelamento de inimigos molhados.', 'Melhora efeitos de lentidão ou congelamento.'], condicoesAtivacao: { operador: 'E', itens: ['Alvo molhado (quando aplicável)'] }, efeitoBase: 'Facilita congelamento de alvos molhados e melhora lentidão/congelamento', profissaoNecessaria: ['Encantador comum', 'Encantador especializado (Elementalista)'] }),
  e({ id: 'EN-CB-003', nome: 'Condutor Tempestuoso', descricao: 'Aumenta a eficiência de ataques elétricos contra alvos molhados.', categoria: 'dupla', elementoPrincipal: 'Água', elementosSecundarios: ['Elétrico'], espacosOcupados: 2, equipamentosCompativeis: ['Armas', 'Equipamentos mágicos'], efeitosPositivos: ['Aumenta a eficiência de ataques elétricos contra alvos molhados.'], condicoesAtivacao: { operador: 'E', itens: ['Alvo molhado (quando aplicável)'] }, efeitoBase: 'Aumenta eficiência de ataques elétricos contra alvos molhados', profissaoNecessaria: ['Encantador comum', 'Encantador especializado (Elementalista)'] }),
  e({ id: 'EN-CB-004', nome: 'Raízes Condutoras', descricao: 'Permite que raízes e vinhas conduzam efeitos elétricos, atingindo inimigos presos ou em contato com elas.', categoria: 'dupla', elementoPrincipal: 'Planta', elementosSecundarios: ['Elétrico'], espacosOcupados: 2, equipamentosCompativeis: ['Armas', 'Equipamentos mágicos'], efeitosPositivos: ['Raízes/vinhas conduzem efeitos elétricos a inimigos presos ou em contato.'], efeitoBase: 'Conduz efeitos elétricos por raízes/vinhas', profissaoNecessaria: ['Encantador comum', 'Encantador especializado (Elementalista)'] }),
  e({ id: 'EN-CB-005', nome: 'Ruptura Térmica', descricao: 'Cria um efeito adicional quando um alvo sofre interação entre fogo e gelo.', categoria: 'dupla', elementoPrincipal: 'Fogo', elementosSecundarios: ['Gelo'], espacosOcupados: 2, equipamentosCompativeis: ['Armas', 'Equipamentos mágicos'], efeitosPositivos: ['Cria efeito adicional na interação entre fogo e gelo.'], limitacoes: ['Não permitir acúmulo infinito de dano.'], efeitoBase: 'Efeito adicional na interação fogo + gelo', profissaoNecessaria: ['Encantador comum', 'Encantador especializado (Elementalista)'] }),
  e({ id: 'EN-CB-006', nome: 'Dança das Folhas', descricao: 'Melhora movimentação e esquiva em ambientes naturais.', categoria: 'dupla', elementoPrincipal: 'Ar', elementosSecundarios: ['Planta'], espacosOcupados: 2, equipamentosCompativeis: ['Armaduras', 'Acessórios', 'Equipamentos mágicos'], efeitosPositivos: ['Melhora movimentação e esquiva em ambientes naturais.'], condicoesAtivacao: { operador: 'E', itens: ['Ambiente natural (quando aplicável)'] }, efeitoBase: 'Melhora movimentação e esquiva em ambientes naturais', profissaoNecessaria: ['Encantador comum', 'Encantador especializado (Elementalista)'] }),
  e({ id: 'EN-CB-007', nome: 'Graça Celestial', descricao: 'Melhora a cura recebida.', categoria: 'dupla', elementoPrincipal: 'Luz', elementosSecundarios: ['Cura'], espacosOcupados: 2, equipamentosCompativeis: ['Armaduras', 'Acessórios', 'Equipamentos mágicos'], efeitosPositivos: ['Melhora a cura recebida.'], limitacoes: ['Não pode ignorar imunidades naturais.'], efeitoBase: 'Melhora a cura recebida', profissaoNecessaria: ['Encantador comum', 'Encantador especializado (Encantador Sagrado)'] }),
  e({ id: 'EN-CB-008', nome: 'Pacto Carmesim', descricao: 'Consome parte da vida do portador para aumentar temporariamente o dano mágico.', categoria: 'dupla', elementoPrincipal: 'Sombrio', elementosSecundarios: ['Sangue'], espacosOcupados: 2, equipamentosCompativeis: ['Armas', 'Acessórios', 'Equipamentos mágicos'], efeitosPositivos: ['Aumenta temporariamente o dano mágico.'], efeitosNegativos: ['Consome parte da vida do portador.'], limitacoes: ['O custo de vida deve ser respeitado.'], efeitoBase: 'Consome vida para aumentar temporariamente dano mágico', profissaoNecessaria: ['Encantador comum', 'Encantador especializado (Necroencantador)'] }),
  e({ id: 'EN-CB-009', nome: 'Mente Espelhada', descricao: 'Fortalece ilusões e dificulta sua identificação.', categoria: 'dupla', elementoPrincipal: 'Psíquico', elementosSecundarios: ['Ilusão'], espacosOcupados: 2, equipamentosCompativeis: ['Acessórios', 'Equipamentos mágicos'], efeitosPositivos: ['Fortalece ilusões.', 'Dificulta identificação de ilusões.'], efeitoBase: 'Fortalece ilusões e dificulta identificação', profissaoNecessaria: ['Encantador comum', 'Encantador especializado (Arcanista)'] }),
  e({ id: 'EN-CB-010', nome: 'Bastião Sagrado', descricao: 'Melhora proteções mágicas concedidas por aliados.', categoria: 'dupla', elementoPrincipal: 'Luz', elementosSecundarios: ['Suporte'], espacosOcupados: 2, equipamentosCompativeis: ['Armaduras', 'Acessórios', 'Equipamentos mágicos'], efeitosPositivos: ['Melhora proteções mágicas concedidas por aliados.'], efeitoBase: 'Melhora proteções mágicas concedidas por aliados', profissaoNecessaria: ['Encantador comum', 'Encantador especializado (Encantador Sagrado)'] }),
  e({ id: 'EN-CB-011', nome: 'Legião Espectral', descricao: 'Fortalece invocações sombrias.', categoria: 'dupla', elementoPrincipal: 'Sombrio', elementosSecundarios: ['Invocações'], espacosOcupados: 2, equipamentosCompativeis: ['Armas', 'Acessórios', 'Equipamentos mágicos'], efeitosPositivos: ['Fortalece invocações sombrias.'], efeitoBase: 'Fortalece invocações sombrias', profissaoNecessaria: ['Encantador comum', 'Encantador especializado (Necroencantador/Arcanista)'] }),
  e({ id: 'EN-CB-012', nome: 'Instante Mental', descricao: 'Melhora a duração de habilidades psíquicas.', categoria: 'dupla', elementoPrincipal: 'Tempo', elementosSecundarios: ['Psíquico'], espacosOcupados: 2, equipamentosCompativeis: ['Acessórios', 'Equipamentos mágicos'], efeitosPositivos: ['Melhora a duração de habilidades psíquicas.'], limitacoes: ['Não concede ações ou turnos extras.'], efeitoBase: 'Melhora duração de habilidades psíquicas', profissaoNecessaria: ['Encantador comum', 'Encantador especializado (Arcanista)'] }),
  e({ id: 'EN-CB-013', nome: 'Jardim Tóxico', descricao: 'Melhora a aplicação de venenos de origem vegetal.', categoria: 'dupla', elementoPrincipal: 'Veneno', elementosSecundarios: ['Planta'], espacosOcupados: 2, equipamentosCompativeis: ['Armas', 'Equipamentos mágicos'], efeitosPositivos: ['Melhora a aplicação de venenos de origem vegetal.'], efeitoBase: 'Melhora aplicação de venenos de origem vegetal', profissaoNecessaria: ['Encantador comum', 'Encantador especializado (Elementalista)'] }),
  e({ id: 'EN-CB-014', nome: 'Sangue Cristalizado', descricao: 'Fortalece o congelamento contra inimigos feridos e sangrando.', categoria: 'dupla', elementoPrincipal: 'Sangue', elementosSecundarios: ['Gelo'], espacosOcupados: 2, equipamentosCompativeis: ['Armas', 'Equipamentos mágicos'], efeitosPositivos: ['Fortalece o congelamento contra inimigos feridos e sangrando.'], condicoesAtivacao: { operador: 'E', itens: ['Alvo ferido/sangrando (quando aplicável)'] }, requisitos: ['Exige que o alvo esteja sob os efeitos necessários.'], efeitoBase: 'Fortalece congelamento contra alvos feridos/sangrando', profissaoNecessaria: ['Encantador comum', 'Encantador especializado (Necroencantador/Elementalista)'] }),
  e({ id: 'EN-CB-015', nome: 'Névoa da Decomposição', descricao: 'Amplifica efeitos de veneno e magia sombria.', categoria: 'dupla', elementoPrincipal: 'Sombrio', elementosSecundarios: ['Veneno'], espacosOcupados: 2, equipamentosCompativeis: ['Armas', 'Equipamentos mágicos'], efeitosPositivos: ['Amplifica efeitos de veneno e magia sombria.'], efeitoBase: 'Amplifica efeitos de veneno e magia sombria', profissaoNecessaria: ['Encantador comum', 'Encantador especializado (Necroencantador)'] }),
  e({ id: 'EN-CB-016', nome: 'Forja Incandescente', descricao: 'Melhora propriedades térmicas e ofensivas de metais compatíveis.', categoria: 'dupla', elementoPrincipal: 'Fogo', elementosSecundarios: ['Metais'], espacosOcupados: 2, equipamentosCompativeis: ['Armas', 'Armaduras', 'Equipamentos mágicos'], efeitosPositivos: ['Melhora propriedades térmicas e ofensivas de metais compatíveis.'], limitacoes: ['Respeitar as propriedades originais de cada material.'], efeitoBase: 'Melhora propriedades térmicas e ofensivas de metais compatíveis', profissaoNecessaria: ['Encantador comum', 'Encantador especializado (Elementalista)'] }),

  e({ id: 'EN-CC-001', nome: 'Santuário Radiante', descricao: 'Quando o personagem recebe cura estando abaixo de 50% de HP, pode gerar uma barreira protetora.', categoria: 'tripla', elementoPrincipal: 'Luz', elementosSecundarios: ['Cura', 'Suporte'], espacosOcupados: 3, equipamentosCompativeis: ['Armaduras', 'Acessórios', 'Equipamentos mágicos'], efeitosPositivos: ['Ao receber cura abaixo de 50% de HP, pode gerar barreira protetora.'], condicoesAtivacao: { operador: 'E', itens: ['HP abaixo de 50%', 'Receber cura'] }, efeitoBase: 'Cura abaixo de 50% de HP pode gerar barreira protetora', profissaoNecessaria: ['Encantador especializado (Encantador Sagrado)'] }),
  e({ id: 'EN-CC-002', nome: 'Pacto dos Condenados', descricao: 'Sacrifica parte da vida do usuário para fortalecer uma criatura invocada.', categoria: 'tripla', elementoPrincipal: 'Sombrio', elementosSecundarios: ['Sangue', 'Invocações'], espacosOcupados: 3, equipamentosCompativeis: ['Armas', 'Acessórios', 'Equipamentos mágicos'], efeitosPositivos: ['Fortalece uma criatura invocada.'], efeitosNegativos: ['Sacrifica parte da vida do usuário.'], condicoesAtivacao: { operador: 'E', itens: ['Invocação ativa'] }, limitacoes: ['O custo de vida deve ser respeitado.'], efeitoBase: 'Sacrifica vida para fortalecer criatura invocada', profissaoNecessaria: ['Encantador especializado (Necroencantador)'] }),
  e({ id: 'EN-CC-003', nome: 'Tempestade Glacial', descricao: 'Um ataque contra um alvo molhado pode produzir uma descarga elétrica e um efeito de congelamento.', categoria: 'tripla', elementoPrincipal: 'Água', elementosSecundarios: ['Gelo', 'Elétrico'], espacosOcupados: 3, equipamentosCompativeis: ['Armas', 'Equipamentos mágicos'], efeitosPositivos: ['Contra alvo molhado, pode produzir descarga elétrica e efeito de congelamento.'], condicoesAtivacao: { operador: 'E', itens: ['Alvo molhado'] }, limitacoes: ['Cada efeito possui suas próprias resistências e condições.'], efeitoBase: 'Ataque em alvo molhado pode causar descarga elétrica + congelamento', profissaoNecessaria: ['Encantador especializado (Elementalista)'] }),
  e({ id: 'EN-CC-004', nome: 'Chama da Agonia', descricao: 'Converte parte do dano recebido em energia para ataques de fogo sombrio.', categoria: 'tripla', elementoPrincipal: 'Fogo', elementosSecundarios: ['Sombrio', 'Dor'], espacosOcupados: 3, equipamentosCompativeis: ['Armas', 'Armaduras', 'Equipamentos mágicos'], efeitosPositivos: ['Converte parte do dano recebido em energia para ataques de fogo sombrio.'], condicoesAtivacao: { operador: 'E', itens: ['Receber um golpe'] }, limitacoes: ['Respeitar integralmente as regras da magia Dor (inclusive autorização real da lore).'], requisitos: ['Uso do elemento Dor exige respeitar regras/lore já aprovadas.'], efeitoBase: 'Converte parte do dano recebido em energia para ataques de fogo sombrio', profissaoNecessaria: ['Encantador especializado (Necroencantador/Elementalista)'] }),

  // Afinidades únicas (EN-FO-001..018): um elemento cada, 1 espaço, provisórias.
  ...[
    ['Fogo', 'Afinidade Ígnea'],
    ['Água', 'Afinidade Aquática'],
    ['Gelo', 'Afinidade Glacial'],
    ['Ar', 'Afinidade Aérea'],
    ['Planta', 'Afinidade Vegetal'],
    ['Elétrico', 'Afinidade Elétrica'],
    ['Luz', 'Afinidade Luminosa'],
    ['Sombrio', 'Afinidade Sombria'],
    ['Psíquico', 'Afinidade Psíquica'],
    ['Cura', 'Afinidade Restauradora'],
    ['Suporte', 'Afinidade Protetora'],
    ['Dor', 'Afinidade da Dor'],
    ['Veneno', 'Afinidade Tóxica'],
    ['Tempo', 'Afinidade Temporal'],
    ['Invocações', 'Afinidade Invocatória'],
    ['Sangue', 'Afinidade Sanguínea'],
    ['Metais', 'Afinidade Metálica'],
    ['Ilusão', 'Afinidade Ilusória'],
  ].map(([elemento, nome], idx) => {
    const suporte = elemento === 'Cura' || elemento === 'Suporte';
    const descricao = `Afinidade única do elemento ${elemento}: reforça as propriedades deste elemento no equipamento compatível (efeitos e percentuais configuráveis).`;
    const extraDor = elemento === 'Dor'
      ? {
          limitacoes: ['Respeitar integralmente as regras da magia Dor (inclusive autorização real da lore).'],
          requisitos: ['Uso do elemento Dor exige respeitar regras/lore já aprovadas.'],
        }
      : {};
    return e({
      id: `EN-FO-${String(idx + 1).padStart(3, '0')}`,
      nome,
      descricao,
      categoria: 'unica',
      elementoPrincipal: elemento,
      elementosSecundarios: [],
      espacosOcupados: 1,
      equipamentosCompativeis: suporte
        ? ['Armaduras', 'Acessórios', 'Equipamentos mágicos']
        : ['Armas', 'Equipamentos mágicos'],
      efeitosPositivos: [descricao],
      efeitoBase: `Reforça propriedades do elemento ${elemento}`,
      profissaoNecessaria: ['Encantador comum', 'Encantador especializado'],
      ...extraDor,
    });
  }),
];

export function listarEncantamentos() {
  return COMBINACOES_ELEMENTAIS.slice();
}

export function getEncantamentoById(id) {
  return COMBINACOES_ELEMENTAIS.find((e) => e.id === id) || null;
}

export function listarEncantamentosPorCategoria(categoria) {
  return COMBINACOES_ELEMENTAIS.filter((e) => e.categoria === categoria);
}
