import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { ATTRIBUTES, ATTRIBUTE_NAMES, resumoPoder } from '../config.js';
import { GEM_RARITY, getGemaById } from '../game/gems.js';
import {
  cargaMaxima, VOO, armasDeEquipamento, categoriaDeArma, ARMAS_SLOTS, ARMA_CATEGORIA_INFO, ALVO_LABEL,
  EQUIPAMENTOS_MAGICOS_SLOTS, EQUIPAMENTO_MAGICO_INFO,
} from '../game/sistema.js';
import { deriveStats, skillFromSpell } from '../game/data.js';
import {
  calcularEstadoCorrupcao,
  CORRUPCAO_GANHOS,
  CORRUPCAO_RECUPERACOES,
} from '../game/corrupcao.js';
import StatBar from './StatBar.jsx';

const CLASS_ICONS = {
  guerreiro: '🛡️',
  mago: '🔮',
  arqueiro: '🏹',
  clerigo: '✝️',
  assassino: '🗡️',
  paladino: '⚔️',
};

const SKILL_TYPE_ICONS = { fisico: '⚔️', magia: '✨', cura: '💚', buff: '🔮', defesa: '🛡️' };
const sinal = (v) => (!v ? '—' : v > 0 ? `+${v}` : String(v));

export default function CharacterSheet({ character, gameData, onChanged, statuses, onOpenShop }) {
  const [busy, setBusy] = useState(null);
  const [customEquipment, setCustomEquipment] = useState([]);
  const [characterGems, setCharacterGems] = useState([]);
  const [socketModal, setSocketModal] = useState(null); // { equipSlot, slotIndex }
  const [dragGem, setDragGem] = useState(null); // gemId sendo arrastada
  const [dropSlot, setDropSlot] = useState(null); // { equipSlot, slotIndex } alvo

  // Corrupção do Ruidium (0–100). O estágio é sempre derivado dos pontos.
  const [corrupcaoEstado, setCorrupcaoEstado] = useState(
    () => calcularEstadoCorrupcao(character.corrupcao || 0),
  );
  const [corrupcaoHistorico, setCorrupcaoHistorico] = useState([]);
  const [corrupcaoInput, setCorrupcaoInput] = useState(String(character.corrupcao || 0));
  const [corrupcaoAberto, setCorrupcaoAberto] = useState(false);
  const [avisoCorrupcao, setAvisoCorrupcao] = useState('');

  useEffect(() => {
    api
      .listCustomEquipment()
      .then((d) => setCustomEquipment(d.equipment || []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    api
      .getCharacterGemsDetailed(character.id)
      .then((d) => setCharacterGems(d.gems || []))
      .catch(() => {});
    // Também recarrega quando o equipamento muda: trocar de arma devolve as
    // gemas encaixadas ao inventário, e a lista precisa refletir isso.
  }, [character.id, character.equipment]);

  // Carrega Corrupção persistida e o histórico. O estágio local é recalculado
  // imediatamente para a ficha não exibir um valor desatualizado enquanto a
  // requisição não retorna.
  useEffect(() => {
    setCorrupcaoEstado(calcularEstadoCorrupcao(character.corrupcao || 0));
    setCorrupcaoInput(String(character.corrupcao || 0));
    let ativo = true;
    api
      .getCorrupcao(character.id)
      .then((d) => {
        if (!ativo) return;
        if (d.estado) setCorrupcaoEstado(d.estado);
        if (Array.isArray(d.historico)) setCorrupcaoHistorico(d.historico);
      })
      .catch(() => {});
    return () => {
      ativo = false;
    };
  }, [character.id, character.corrupcao]);

  // Status da batalha atual (via prop; a ficha fora de batalha não guarda status).
  const listaStatus = statuses ?? character.statuses ?? [];
  const cls = character.classes?.[0] ? gameData.classes[character.classes[0].archetype] : gameData.classes[character.class];
  const races = character.races || [];
  const classes = character.classes || [];
  const skills = (character.skills || []).length
    ? character.skills
    : (character.spells || [])
        .map((id) => gameData.spells[id])
        .filter(Boolean)
        .map(skillFromSpell);

  // Recalcula os máximos com as fórmulas atuais para fichas criadas antes da
  // mudança da regra de Mana (INT × 2 + BR + BC).
  const derivados = deriveStats(classes, character.level, character.attributes, character.equipment, races);
  const hpMax = derivados.hpMax || character.hp_max;
  const mpMax = derivados.mpMax || character.mp_max;
  const voa = races.some((r) => (r.vooNatural || gameData.races?.[r.id]?.vooNatural));
  const cargaMax = cargaMaxima(derivados.effectiveAttributes, character.level);

  const equip = async (slot, itemId) => {
    setBusy(slot);
    try {
      const d = await api.equipItem(character.id, slot, itemId);
      onChanged(d.character);
    } catch (e) {
      alert(e.message);
    } finally {
      setBusy(null);
    }
  };

  const levelUp = async () => {
    setBusy('levelup');
    try {
      await api.levelUpCharacter(character.id);
      onChanged();
    } catch (e) {
      alert(e.message);
    } finally {
      setBusy(null);
    }
  };

  const ajustarNivel = async (delta) => {
    setBusy('nivel');
    try {
      await api.setCharacterLevel(character.id, (character.level || 1) + delta);
      onChanged();
    } catch (e) {
      alert(e.message);
    } finally {
      setBusy(null);
    }
  };

  const handleSocket = async (equipSlot, slotIndex, gemId) => {
    setBusy('socket');
    try {
      const d = await api.socketGem(character.id, `${equipSlot}_${slotIndex}`, gemId);
      if (d.character) onChanged(d.character);
      const gems = await api.getCharacterGemsDetailed(character.id);
      setCharacterGems(gems.gems || []);
      setSocketModal(null);
    } catch (e) {
      alert(e.message);
    } finally {
      setBusy(null);
    }
  };

  const handleUnsocket = async (equipSlot, slotIndex) => {
    setBusy('unsocket');
    try {
      const d = await api.unsocketGem(character.id, `${equipSlot}_${slotIndex}`);
      if (d.character) onChanged(d.character);
      const gems = await api.getCharacterGemsDetailed(character.id);
      setCharacterGems(gems.gems || []);
    } catch (e) {
      alert(e.message);
    } finally {
      setBusy(null);
    }
  };

  // Ajuste de Corrupção: ganho, recuperação ou definição direta pelo mestre.
  // Ao mudar de estágio, a ficha avisa — e 100 apenas marca "Consumido",
  // nunca aplica morte automática.
  const alterarCorrupcao = async (payload) => {
    setBusy('corrupcao');
    const anterior = corrupcaoEstado;
    try {
      const d = await api.setCorrupcao(character.id, payload);
      if (d.estado) setCorrupcaoEstado(d.estado);
      if (Array.isArray(d.historico)) setCorrupcaoHistorico(d.historico);
      if (d.corrupcao != null) setCorrupcaoInput(String(d.corrupcao));
      if (d.estado && d.estado.estagio.id !== anterior.estagio.id) {
        setAvisoCorrupcao(
          `Corrupção mudou de estágio: ${anterior.estagio.nome} → ${d.estado.estagio.nome}.`,
        );
      } else {
        setAvisoCorrupcao('');
      }
      if (onChanged) onChanged(d.personagem);
    } catch (e) {
      alert(e.message);
    } finally {
      setBusy(null);
    }
  };

  const equipSummary = (item) =>
    item
      ? ATTRIBUTES.filter((k) => item.bonus?.[k] || item.penalidade?.[k])
          .map((k) => `${ATTRIBUTE_NAMES[k]} ${item.bonus?.[k] > 0 ? '+' : ''}${item.bonus?.[k] || 0}${item.penalidade?.[k] ? ` / -${Math.abs(item.penalidade[k])}` : ''}`)
          .join(', ') || 'sem bônus'
      : '';

  // Só é possível equipar itens comprados (inventário) ou já equipados em
  // fichas antigas. Armas de fogo usam tipo 'arma_fogo'.
  const idsEquipamentosPossuidos = new Set(
    (character.inventory || [])
      .filter((it) => it && [
        'arma', 'arma_fogo', 'armadura', 'acessorio', ...EQUIPAMENTOS_MAGICOS_SLOTS,
      ].includes(it.tipo))
      .map((it) => it.id),
  );

  // Arma primária de fichas antigas: usa a categoria gravada no próprio item.
  const armaPrimaria = character.equipment?.arma;
  const categoriaPrimaria = armaPrimaria
    ? armaPrimaria.categoria || (armaPrimaria.alcance === 'corpo' ? 'perto' : 'distancia')
    : null;
  const armaAtual = (categoria) =>
    character.equipment?.armas?.[categoria]?.id ||
    (categoriaPrimaria === categoria ? armaPrimaria.id : '') ||
    '';

  const armasDaCategoria = (categoria) => {
    const atualId = armaAtual(categoria) || null;
    return [
      ...Object.entries(gameData.equipment.armas)
        .filter(([, it]) => (it.categoria || categoriaDeArma(it)) === categoria)
        .filter(([id]) => idsEquipamentosPossuidos.has(id) || id === atualId)
        .map(([id, it]) => ({ id, label: `${it.nome} (dano ${it.danoBase}${it.usosMax ? ` · ${it.usosMax} usos` : ''})` })),
      ...Object.entries(gameData.equipment.canoes || {})
        .filter(([, it]) => (it.categoria || categoriaDeArma(it)) === categoria)
        .filter(([id]) => idsEquipamentosPossuidos.has(id) || id === atualId)
        .map(([id, it]) => ({ id, label: `${it.nome} (dano ${it.danoBase} · 💣 ${it.alvos || 1} alvos)` })),
      ...customEquipment
        .filter((e) => e.tipo === 'arma')
        .filter((e) => (e.categoria || (e.alcance === 'corpo' ? 'perto' : 'distancia')) === categoria)
        .map((e) => ({ id: e.id, label: `${e.nome} (dano ${e.dano_base}) ✨` })),
    ];
  };
  const armaduras = [
    ...Object.entries(gameData.equipment.armaduras)
      .filter(([id]) => idsEquipamentosPossuidos.has(id) || character.equipment?.armadura?.id === id)
      .map(([id, it]) => ({ id, label: `${it.nome} (def ${it.defesa})` })),
    ...customEquipment
      .filter((e) => e.tipo === 'armadura')
      .map((e) => ({ id: e.id, label: `${e.nome} (def ${e.defesa}) ✨` })),
  ];
  const acessorios = [
    ...Object.entries(gameData.equipment.acessorios || {})
      .filter(([id]) => idsEquipamentosPossuidos.has(id) || character.equipment?.acessorio?.id === id)
      .map(([id, it]) => ({ id, label: `${it.nome} (${equipSummary(it)})` })),
    ...customEquipment
      .filter((e) => e.tipo === 'acessorio')
      .map((e) => ({ id: e.id, label: `${e.nome} (${equipSummary(e)}) ✨` })),
  ];
  const opcoesMagicas = (tipo) => customEquipment
    .filter((e) => e.tipo === tipo)
    .filter((e) => idsEquipamentosPossuidos.has(e.id) || character.equipment?.[tipo]?.id === e.id)
    .map((e) => ({
      id: e.id,
      label: `${e.nome} (${equipSummary(e)}${e.socket_slots ? ` · ${e.socket_slots} slots` : ''}) ✨`,
    }));

  // Estado real (no inventário do personagem) de uma gema: bruta/lapidada/polida.
  const estadoDaGema = (gemId) =>
    characterGems.find((g) => g.gem_id === gemId)?.estado || 'polido';

  // Deltas de atributos vindos das gemas socketadas (por slot de equipamento).
  // Positivo = buff (verde), negativo = debuff (vermelho). Se a gema chegou a
  // ser encaixada, ela já passou pela validação de polimento no servidor.
  const gemAttrDeltas = () => {
    const acc = {};
    for (const equipSlot of ['arma', 'armadura', 'acessorio', ...EQUIPAMENTOS_MAGICOS_SLOTS]) {
      const item = character.equipment?.[equipSlot];
      if (!item) continue;
      const categoriaGema = EQUIPAMENTOS_MAGICOS_SLOTS.includes(equipSlot) ? 'acessorio' : equipSlot;
      for (const gemId of item.socketedGems || []) {
        const gem = getGemaById(gemId);
        if (!gem) continue;
        const fx = gem.efeitos?.[categoriaGema];
        if (!fx?.bonus) continue;
        for (const [k, v] of Object.entries(fx.bonus)) acc[k] = (acc[k] || 0) + v;
      }
    }
    return acc;
  };

  // Total de efeitos de gemas equipadas por slot (para exibição descritiva).
  const gemSlotEffects = (equipSlot) => {
    const item = character.equipment?.[equipSlot];
    if (!item) return [];
    const out = [];
    for (const gemId of item.socketedGems || []) {
      const gem = getGemaById(gemId);
      if (!gem) continue;
      const fx = gem.efeitos?.[equipSlot];
      if (fx?.desc) out.push({ gemId, desc: fx.desc, bonus: fx.bonus || {} });
    }
    return out;
  };

  return (
    <div className="sheet">
      <div className="sheet-head">
        <span className="class-icon">{CLASS_ICONS[classes[0]?.archetype || character.class]}</span>
        <div>
          <h3>{character.name}</h3>
          {character.desc && <p className="muted small">{character.desc}</p>}
          <span className="tag">{character.custom_class_name || cls?.nome}</span>
          {races.map((r) => (
            <span className="tag" key={r.id}>{r.nome}</span>
          ))}
          <span className="tag">Nv. {character.level}</span>
          <button
            className="ghost small"
            onClick={() => ajustarNivel(-1)}
            disabled={busy === 'nivel' || (character.level || 1) <= 1}
            title="Ajuste do Mestre: desce 1 nível (XP zera)"
          >
            −
          </button>
          <button
            className="ghost small"
            onClick={() => ajustarNivel(1)}
            disabled={busy === 'nivel' || (character.level || 1) >= 30}
            title="Ajuste do Mestre: sobe 1 nível sem gastar XP"
          >
            {busy === 'nivel' ? '...' : '+'}
          </button>
          <span className="tag">XP {character.xp}/{character.level * 100}</span>
          <button
            className="ghost small"
            onClick={levelUp}
            disabled={busy === 'levelup' || (character.xp || 0) < (character.level || 1) * 100}
            title={`Subir para o Nv. ${(character.level || 1) + 1} por ${(character.level || 1) * 100} de XP (todos os atributos sobem juntos)`}
          >
            {busy === 'levelup' ? 'Subindo...' : '⬆️ Subir com XP'}
          </button>
        </div>
        <div style={{ marginLeft: 'auto' }}>
          <button type="button" className="ghost small" onClick={() => window.print()} title="Imprimir ou salvar como PDF pelo navegador">
            🖨️ Imprimir / PDF
          </button>
        </div>
      </div>

      <div className="sheet-section">
        <h4>Raças</h4>
        <div className="spell-list">
          {races.map((r) => (
            <div className="spell-chip" key={r.id} title={r.passiva}>
              <span>{r.nome}</span>
              <small>✨ {r.passiva}</small>
            </div>
          ))}
          {races.length === 0 && <p className="muted">Nenhuma raça.</p>}
        </div>
      </div>

      <div className="sheet-section">
        <h4>Classes</h4>
        <div className="spell-list">
          {classes.map((c) => (
            <div className="spell-chip" key={c.id}>
              <span>{c.nome}{c.primary ? ' ★' : ''}</span>
              <small>{gameData.classes[c.archetype]?.nome}{c.primary ? ' · define vida/mana' : ''}</small>
            </div>
          ))}
          {classes.length === 0 && <p className="muted">Nenhuma classe.</p>}
        </div>
      </div>

      {character.passiva && (
        <div className="race-passive-box">
          <strong>Passiva do personagem:</strong> {character.passiva}
        </div>
      )}

      <StatBar label="HP" value={character.hp_current} max={hpMax} color="#e63946" />
      <StatBar label="MP" value={character.mp_current} max={mpMax} color="#4a90e2" />
      <p className="muted small">
        Mana = (INT final) × 10 = <strong>{mpMax}</strong>
        {mpMax !== character.mp_max && character.mp_max ? ` (ficha salva com ${character.mp_max})` : ''}
        {' · '}HP = 500 + (RES final × 10) · <strong>{hpMax}</strong>
        {' · '}Dano = (FOR final + arma) × 10 · <strong>{derivados.dano}</strong>
        {' · '}Carga máxima: <strong>{cargaMax}</strong>
        {voa && <span> · 🕊️ Voo natural (manter no ar custa foco; voo mágico custa {VOO.manaPorTurno} MP/turno)</span>}
      </p>

      {listaStatus.length > 0 && (
        <div className="sheet-section">
          <h4>✨ Status Ativos</h4>
          <div className="spell-list">
            {listaStatus.map((s) => {
              const def = gameData.statuses?.[s.id] || {};
              const dotHot = def.tipo === 'dot' || def.tipo === 'hot';
              return (
                <div className="spell-chip" key={s.id} title={def.desc || s.nome}>
                  <span>{def.icon || '✦'} {def.nome || s.nome}</span>
                  <small>
                    {dotHot ? `${s.dano || 0}/turno · ` : ''}{s.turnos}t restante(s)
                    {def.modificadores ? ` · ${def.modificadores}` : ''}
                  </small>
                </div>
              );
            })}
          </div>
          <p className="muted small">Modificadores temporários da batalha atual — não alteram os atributos da ficha.</p>
        </div>
      )}

      <div className="attr-head">
        <span>Atributo</span><span>Base</span><span>BR</span><span>BC</span><span>Final</span>
      </div>
      <div className="attrs">
        {ATTRIBUTES.map((k) => {
          const br = derivados.attributeBreakdown;
          return (
            <div className="attr-row attr-detailed" key={k}>
              <span className="attr-name">{ATTRIBUTE_NAMES[k]}</span>
              <span className="attr-value static" title="Pontos distribuídos na ficha">{br?.base?.[k] ?? character.attributes[k]}</span>
              <span className="attr-bonus" title="Bônus da raça">{sinal(br?.race?.[k])}</span>
              <span className="attr-bonus" title="Bônus da classe">{sinal(br?.class?.[k])}</span>
              <span className="attr-total" title="Atributo final usado em dano, vida e mana">{br?.final?.[k] ?? character.attributes[k]}</span>
            </div>
          );
        })}
      </div>
      <p className="muted small">
        Base = pontos da ficha · BR = bônus racial · BC = bônus de classe · Final = base + BR + BC + equipamento + gemas.
      </p>

      <div className="sheet-section">
        <h4>☣️ Corrupção do Ruidium</h4>
        <div style={{ display: 'flex', gap: 20, alignItems: 'center', flexWrap: 'wrap', marginBottom: 8 }}>
          <div>
            <div className="muted small">Pontuação</div>
            <strong style={{ fontSize: '1.35em', color: corrupcaoEstado.consumido ? '#ff5c8a' : '#b8a9cf' }}>
              {corrupcaoEstado.pontos}/100
            </strong>
          </div>
          <div>
            <div className="muted small">Estágio</div>
            <strong style={{ color: corrupcaoEstado.consumido ? '#ff5c8a' : '#eee' }}>
              {corrupcaoEstado.estagio.nome}
            </strong>
          </div>
          <div>
            <div className="muted small">Potência mágica</div>
            <strong>
              {corrupcaoEstado.potenciaMagica != null
                ? `+${corrupcaoEstado.potenciaMagica}%`
                : (corrupcaoEstado.potenciaMagicaDescricao || '—')}
            </strong>
          </div>
        </div>

        <div style={{ height: 10, borderRadius: 6, background: '#1e142c', overflow: 'hidden', marginBottom: 8 }}>
          <div style={{
            height: '100%',
            width: `${corrupcaoEstado.pontos}%`,
            background: corrupcaoEstado.consumido ? '#ff5c8a' : '#8b5fbf',
            transition: 'width 200ms ease',
          }} />
        </div>

        <p className="muted small" style={{ margin: '0 0 4px' }}>{corrupcaoEstado.efeito}</p>
        <p className="muted small" style={{ margin: '0 0 4px' }}>
          Penalidades: {Object.keys(corrupcaoEstado.penalidades || {}).length
            ? Object.entries(corrupcaoEstado.penalidades)
                .map(([k, v]) => `-${v}% ${ATTRIBUTE_NAMES[k] || k}`)
                .join(', ')
            : 'nenhuma'}
          {corrupcaoEstado.chanceEfeito > 0
            ? ` · ${corrupcaoEstado.chanceEfeito}% de chance de efeito negativo`
            : ''}
        </p>

        {corrupcaoEstado.consumido && (
          <div style={{ padding: 8, border: '1px solid #ff5c8a', borderRadius: 6, background: '#3a1a2a', color: '#ff5c8a', fontSize: '0.85em', marginBottom: 8 }}>
            ⚠️ <strong>Consumido:</strong> o mestre assume temporariamente o controle do personagem.
            Isto <strong>não</strong> é morte automática.
          </div>
        )}

        {avisoCorrupcao && (
          <div style={{ padding: 8, border: '1px solid #ffd166', borderRadius: 6, background: '#2e2a1d', color: '#ffd166', fontSize: '0.85em', marginBottom: 8 }}>
            {avisoCorrupcao}
          </div>
        )}

        <button className="ghost small" onClick={() => setCorrupcaoAberto((v) => !v)}>
          {corrupcaoAberto ? 'Fechar ajuste do mestre' : '⚙️ Ajuste do mestre'}
        </button>

        {corrupcaoAberto && (
          <div style={{ marginTop: 10, padding: 12, border: '1px solid #444', borderRadius: 8, background: '#1e142c' }}>
            <p className="muted small" style={{ margin: '0 0 8px' }}>
              Ferramenta do mestre. A pontuação fica sempre entre 0 e 100 e cada alteração
              é registrada no histórico.
            </p>

            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 }}>
              <input
                type="number"
                min={0}
                max={100}
                value={corrupcaoInput}
                onChange={(e) => setCorrupcaoInput(e.target.value)}
                style={{ width: 80, padding: '6px 8px', borderRadius: 6, border: '1px solid #444', background: '#120c1d', color: '#eee' }}
              />
              <button
                className="ghost small"
                disabled={busy === 'corrupcao'}
                onClick={() => alterarCorrupcao({ pontos: Number(corrupcaoInput), motivo: 'Ajuste manual do mestre' })}
              >
                Definir pontos
              </button>
              <button
                className="ghost small"
                disabled={busy === 'corrupcao'}
                onClick={() => alterarCorrupcao({ pontos: 100, motivo: 'Mestre marcou Consumido' })}
              >
                Marcar Consumido (100)
              </button>
              <button
                className="ghost small"
                disabled={busy === 'corrupcao'}
                onClick={() => alterarCorrupcao({ pontos: 0, motivo: 'Mestre removeu a Corrupção' })}
              >
                Zerar
              </button>
            </div>

            <div style={{ marginBottom: 10 }}>
              <div className="muted small" style={{ marginBottom: 4 }}>Ganhos oficiais</div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {Object.values(CORRUPCAO_GANHOS).map((g) => (
                  <button
                    key={g.id}
                    className="ghost small"
                    disabled={busy === 'corrupcao'}
                    title={`Adiciona +${g.pontos} ponto(s) de Corrupção`}
                    onClick={() => alterarCorrupcao({ ganho: g.id })}
                  >
                    +{g.pontos} {g.nome}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="muted small" style={{ marginBottom: 4 }}>Recuperação</div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {Object.values(CORRUPCAO_RECUPERACOES).map((r) => (
                  <button
                    key={r.id}
                    className="ghost small"
                    disabled={busy === 'corrupcao'}
                    title={r.reducao === 'total' ? 'Remove toda a Corrupção' : `Reduz ${r.reducao} ponto(s)`}
                    onClick={() => alterarCorrupcao({ recuperacao: r.id })}
                  >
                    {r.nome} ({r.reducao === 'total' ? 'total' : `-${r.reducao}`})
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {corrupcaoHistorico.length > 0 && (
          <details style={{ marginTop: 10 }}>
            <summary className="muted small" style={{ cursor: 'pointer' }}>
              Histórico de Corrupção ({corrupcaoHistorico.length})
            </summary>
            <div style={{ maxHeight: 180, overflowY: 'auto', marginTop: 6 }}>
              {corrupcaoHistorico.map((h) => (
                <div
                  key={h.id}
                  style={{ fontSize: '0.8em', borderBottom: '1px solid #2a1d3e', padding: '4px 0', color: '#b8a9cf' }}
                >
                  <strong style={{ color: h.delta > 0 ? '#ff5c8a' : '#3ddc84' }}>
                    {h.delta > 0 ? '+' : ''}{h.delta}
                  </strong>
                  {' '}{h.pontos_anteriores}→{h.pontos_novos} · {h.tipo}
                  {h.motivo ? ` · ${h.motivo}` : ''}
                  {h.criado_em ? (
                    <span style={{ color: '#666' }}> · {new Date(h.criado_em).toLocaleString()}</span>
                  ) : null}
                </div>
              ))}
            </div>
          </details>
        )}
      </div>

      <div className="sheet-section">
        <h4>Golpes</h4>
        <div className="spell-list">
          {skills.map((s) => (
            <div className="spell-chip" key={s.id} title={s.desc}>
              <span>{SKILL_TYPE_ICONS[s.tipo] || '✨'} {s.nome}</span>
              <small>
                MP {s.custo} · {resumoPoder(s)}
                {s.alvo && s.alvo !== 'unico' ? ` · ◎ ${ALVO_LABEL[s.alvo] || s.alvo}` : ''}
              </small>
            </div>
          ))}
          {skills.length === 0 && <p className="muted">Nenhum golpe.</p>}
        </div>
      </div>

      {(character.ultimate || character.especial) && (
        <div className="sheet-section">
          <h4>Ultimate & Especial</h4>
          <div className="spell-list">
            {character.ultimate && (
              <div className="spell-chip mega" title={character.ultimate.desc}>
                <span>🔥 {character.ultimate.nome}</span>
                <small>
                  {resumoPoder(character.ultimate)}{character.ultimate.modo ? ` · ${character.ultimate.modo.turnos}t +${character.ultimate.modo.danoMultPct}%` : ''}
                </small>
              </div>
            )}
            {character.especial && (
              <div className="spell-chip mega" title={character.especial.desc}>
                <span>💫 {character.especial.nome}</span>
                <small>{resumoPoder(character.especial)}</small>
              </div>
            )}
          </div>
        </div>
      )}

      <div className="sheet-section">
        <h4>Equipamento</h4>
        <div className="equip-row">
          {ARMAS_SLOTS.map((cat) => (
            <label key={cat}>
              {ARMA_CATEGORIA_INFO[cat].icon} {ARMA_CATEGORIA_INFO[cat].nome}
              <select
                value={armaAtual(cat)}
                disabled={busy === `arma_${cat}`}
                onChange={(e) => equip(`arma_${cat}`, e.target.value)}
              >
                <option value="">— Nenhuma —</option>
                {armasDaCategoria(cat).map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.label}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <label>
            🛡️ Armadura
            <select
              value={(character.equipment?.armadura?.id) || ''}
              disabled={busy === 'armadura'}
              onChange={(e) => equip('armadura', e.target.value)}
            >
              <option value="">— Nenhuma —</option>
              {armaduras.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            💍 Acessório
            <select
              value={(character.equipment?.acessorio?.id) || ''}
              disabled={busy === 'acessorio'}
              onChange={(e) => equip('acessorio', e.target.value)}
            >
              <option value="">— Nenhum —</option>
              {acessorios.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
            </select>
          </label>
          {EQUIPAMENTOS_MAGICOS_SLOTS.map((tipo) => (
            <label key={tipo}>
              {EQUIPAMENTO_MAGICO_INFO[tipo].icon} {EQUIPAMENTO_MAGICO_INFO[tipo].nome}
              <select
                value={(character.equipment?.[tipo]?.id) || ''}
                disabled={busy === tipo}
                onChange={(e) => equip(tipo, e.target.value)}
              >
                <option value="">— Nenhum —</option>
                {opcoesMagicas(tipo).map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.label}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
        <div className="equip-shop-hint">
          <span className="muted small">
            Só aparecem equipamentos comprados ou já equipados. Compre novos itens na Loja.
          </span>
          {onOpenShop && (
            <button className="ghost small" onClick={onOpenShop}>🛒 Comprar equipamentos</button>
          )}
        </div>
        {(armasDeEquipamento(character.equipment).length || character.equipment?.armadura
          || character.equipment?.acessorio
          || EQUIPAMENTOS_MAGICOS_SLOTS.some((tipo) => character.equipment?.[tipo])) && (
          <div className="spell-list">
            {armasDeEquipamento(character.equipment).map(({ slot, arma }) => (
              <div className="spell-chip" key={slot}>
                <span>
                  {ARMA_CATEGORIA_INFO[slot].icon} {arma.nome}
                  {arma.usosMax ? ` (${arma.usosMax} usos)` : ''}
                </span>
                <small>
                  dano {arma.danoBase} · {equipSummary(arma)}
                  {arma.maleficio ? ` · ⚠️ ${arma.maleficio}` : ''}
                </small>
              </div>
            ))}
            {character.equipment?.armadura && (
              <div className="spell-chip">
                <span>🛡️ {character.equipment.armadura.nome}</span>
                <small>def {character.equipment.armadura.defesa} · {equipSummary(character.equipment.armadura)}{character.equipment.armadura.maleficio ? ` · ⚠️ ${character.equipment.armadura.maleficio}` : ''}</small>
              </div>
            )}
            {character.equipment?.acessorio && (
              <div className="spell-chip">
                <span>💍 {character.equipment.acessorio.nome}</span>
                <small>{equipSummary(character.equipment.acessorio)}{character.equipment.acessorio.maleficio ? ` · ⚠️ ${character.equipment.acessorio.maleficio}` : ''}</small>
              </div>
            )}
            {EQUIPAMENTOS_MAGICOS_SLOTS.map((tipo) => {
              const item = character.equipment?.[tipo];
              if (!item) return null;
              return (
                <div className="spell-chip" key={tipo}>
                  <span>{EQUIPAMENTO_MAGICO_INFO[tipo].icon} {item.nome}</span>
                  <small>{equipSummary(item)}{item.maleficio ? ` · ⚠️ ${item.maleficio}` : ''}</small>
                </div>
              );
            })}
          </div>
        )}

        {(character.equipment?.arma || character.equipment?.armadura || character.equipment?.acessorio
          || EQUIPAMENTOS_MAGICOS_SLOTS.some((tipo) => character.equipment?.[tipo])) && (
          <div style={{ marginTop: 8 }}>
            {['arma', 'armadura', 'acessorio', ...EQUIPAMENTOS_MAGICOS_SLOTS].map((equipSlot) => {
              const item = character.equipment?.[equipSlot];
              if (!item) return null;
              const slots = item.socketSlots || 0;
              const socketedGems = item.socketedGems || [];
              if (slots === 0) return null;
              return (
                <div key={equipSlot} style={{ marginBottom: 8 }}>
                  <small style={{ color: 'var(--muted)', fontSize: 11 }}>
                    Slots — {item.nome} ({EQUIPAMENTO_MAGICO_INFO[equipSlot]?.nome || (equipSlot === 'arma' ? 'Arma' : equipSlot === 'acessorio' ? 'Acessório' : 'Armadura')})
                  </small>
                  <div className="socket-slots" style={{ marginTop: 4 }}>
                    {Array.from({ length: slots }, (_, i) => {
                      const gemId = socketedGems[i];
                      const gem = gemId ? getGemaById(gemId) : null;
                      const isDropTarget = dropSlot?.equipSlot === equipSlot && dropSlot?.slotIndex === i;
                      return (
                        <div
                          key={i}
                          className={`socket-slot ${gem ? 'filled' : ''} ${gem ? `gem-rarity-${gem?.raridade || 'comum'}` : ''} ${isDropTarget && !gem ? 'drop-target' : ''}`}
                          title={gem ? gem.nome : 'Slot vazio'}
                          onClick={() => {
                            if (gem) return;
                            setSocketModal({ equipSlot, slotIndex: i });
                          }}
                          onDragOver={(e) => {
                            if (gem) return;
                            e.preventDefault();
                            setDropSlot({ equipSlot, slotIndex: i });
                          }}
                          onDragLeave={() =>
                            setDropSlot((s) => (s?.equipSlot === equipSlot && s?.slotIndex === i ? null : s))
                          }
                          onDrop={(e) => {
                            e.preventDefault();
                            setDropSlot(null);
                            if (gem) return;
                            const gid = e.dataTransfer.getData('text/gem-id') || dragGem;
                            if (gid && estadoDaGema(gid) !== 'bruta') handleSocket(equipSlot, i, gid);
                            else if (gid) alert('⚠️ Requer polimento antes de usar');
                            setDragGem(null);
                          }}
                        >
                          {gem ? '💎' : '+'}
                          {gem && (
                            <>
                              <span className="slot-gem-name">{gem.nome}</span>
                              <span
                                className="remove-gem"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleUnsocket(equipSlot, i);
                                }}
                              >
                                ✕
                              </span>
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Efeitos de gemas equipadas — buffs em verde, debuffs em vermelho */}
        {(() => {
          const deltas = gemAttrDeltas();
          const entries = Object.entries(deltas);
          if (entries.length === 0) return null;
          return (
            <div className="sheet-section">
              <h4>Efeitos das Gemas</h4>
              <div className="attr-grid">
                {entries.map(([k, v]) => (
                  <div className={`attr-chip gem-stat ${v >= 0 ? 'gem-buff' : 'gem-debuff'}`} key={k}>
                    <span>{ATTRIBUTE_NAMES[k] || k}</span>
                    <strong>{v > 0 ? '+' : ''}{v}</strong>
                  </div>
                ))}
              </div>
              <div className="gem-effects">
                {['arma', 'armadura', 'acessorio'].map((slot) =>
                  gemSlotEffects(slot).map(({ gemId, desc }) => (
                    <div className="gem-effect" key={slot + gemId}>
                      <span className="gem-effect-type">💎 {getGemaById(gemId)?.nome}</span>
                      <span>{desc}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          );
        })()}
      </div>

      <div className="sheet-section">
        <h4>Itens</h4>
        <div className="item-list">
          {(character.inventory || []).map((it, i) => (
            <span className="item-chip" key={i}>
              {it.nome} ×1
            </span>
          ))}
        </div>
      </div>

      {socketModal && (
        <div className="modal-backdrop" onClick={() => setSocketModal(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h2>💎 Inserir Gema</h2>
            <p className="muted">
              Slot: {socketModal.equipSlot} #{socketModal.slotIndex + 1}
            </p>
            {characterGems.length === 0 ? (
              <p className="muted">Nenhuma gema disponível no inventário.</p>
            ) : (
              <div className="gem-select-grid">
                {characterGems.map((row, idx) => {
                  const gemId = row.gem_id;
                  const gem = getGemaById(gemId);
                  if (!gem) return null;
                  const rid = gem.raridadeId || gem.raridade;
                  const rarity = GEM_RARITY[rid] || GEM_RARITY[gem.raridade] || GEM_RARITY.comum;
                  const estado = row.estado || 'polido';
                  const raw = estado === 'bruta';
                  const estadoLabel =
                    { bruta: '⛓ Bruta', lapidada: '🔷 Lapidada', polido: '✨ Polida', perfeita: '🌟 Perfeita' }[estado] ||
                    estado;
                  const hasEffect = !!gem.efeitos?.[socketModal.equipSlot];
                  return (
                    <div
                      key={row.id || `${gemId}-${idx}`}
                      className={`gem-select-card dark-fantasy ${raw ? 'gem-raw' : ''} ${!hasEffect ? 'gem-incompativel' : ''}`}
                      style={{ borderColor: raw ? '#6b5b3e' : rarity.cor }}
                      draggable={!raw && hasEffect}
                      onDragStart={(e) => {
                        if (raw || !hasEffect) return;
                        e.dataTransfer.setData('text/gem-id', gemId);
                        setDragGem(gemId);
                      }}
                      onDragEnd={() => setDragGem(null)}
                      title={
                        raw
                          ? '⚠️ Requer polimento antes de usar'
                          : !hasEffect
                          ? `Esta gema não se encaixa em ${socketModal.equipSlot}`
                          : `${gem.nome} — clique para equipar ou arraste para um slot`
                      }
                      onClick={() => {
                        if (raw) return alert('⚠️ Requer polimento antes de usar');
                        if (!hasEffect) return alert(`Esta gema não se encaixa em ${socketModal.equipSlot}`);
                        handleSocket(socketModal.equipSlot, socketModal.slotIndex, gemId);
                      }}
                    >
                      <div className="gem-card-head">
                        <span className="gem-icon">💎</span>
                        <div>
                          <div className="gem-name" style={{ color: rarity.cor }}>{gem.nome}</div>
                          <div className="gem-rarity-label">{rarity.nome}</div>
                        </div>
                      </div>
                      <div className="gem-biome">🌍 {Array.isArray(gem.bioma) ? gem.bioma.join(', ') : gem.bioma || '—'}</div>
                      <div className="gem-ef-list">
                        {['arma', 'armadura', 'acessorio', 'golem'].map((slot) => {
                          const fx = gem.efeitos?.[slot];
                          if (!fx?.desc) return null;
                          return (
                            <div className={`gem-ef ${slot === socketModal.equipSlot ? 'gem-ef-ativo' : ''}`} key={slot}>
                              <span className="gem-ef-slot">{slot}</span>
                              <span className="gem-bonus-line">{fx.desc}</span>
                            </div>
                          );
                        })}
                      </div>
                      <div className="gem-fusao">◆ Fusões: {(gem.fusao || gem.fusoesCompativeis || []).length ? (gem.fusao || gem.fusoesCompativeis).join(', ') : '—'}</div>
                      <div className="gem-select-foot">
                        <span className={`estado-badge ${raw ? 'estado-bruta' : 'estado-polida'}`}>
                          {estadoLabel}
                        </span>
                        {raw && <span className="gem-tooltip">⚠️ Requer polimento</span>}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            <div className="modal-actions">
              <button className="ghost" onClick={() => setSocketModal(null)}>Cancelar</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
