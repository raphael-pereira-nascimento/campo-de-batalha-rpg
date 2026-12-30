import { useEffect, useState } from 'react';
import { api, isOffline } from '../api.js';
import { ATTRIBUTES, ATTRIBUTE_NAMES, SKILL_TYPES, rotuloPoder, ajudaPoder, resumoPoder, rotuloElemento } from '../config.js';
import { ALVO_LABEL } from '../game/sistema.js';
import { STATUS_DEFS, STATUS_KEYS, ELEMENTOS, SPELLS } from '../game/data.js';
import { VARIANTES_ECLIPSE } from '../game/eclipse.js';
import { SPELLS_ECLIPSE, MONSTER_EFEITOS_NUMERICOS, MAX_MONSTER_GOLPES } from '../game/monsters.js';
import { NIVEL_GOLPE_MIN, NIVEL_GOLPE_MAX } from '../game/skillValidation.js';
import { EQUIP_TIPO, EQUIP_RARITY, ARMA_SUBCATEGORIA } from '../game/equipments.js';
import { MATERIAL_LIST, MATERIAL_IDS } from '../game/materials.js';
import {
  CATEGORIAS_MATERIAL_MELHORIA, regrasMelhoriaParaLista, listaParaRegrasMelhoria,
} from '../game/customEquipment.js';
import {
  TIPOS_CONSUMIVEL, CONSUMIVEL_TIPO_INFO, efeitosConsumivelDescricao,
} from '../game/customConsumables.js';
import AlvoSelect from '../components/AlvoSelect.jsx';

// Registro do Mundo: cada jogador cria classes, raças, equipamentos, golpes e
// monstros. As criações ficam SALVAS na conta e aparecem em:
//   - "Minhas criações": só as do jogador logado (editar/excluir).
//   - "Do mundo": as criações públicas de todos (usar/copiar).
// Marcar "tornar público" publica a criação no catálogo do mundo.

const EMPTY = {
  classes: { name: '', funcao: '', passiva: '', forcas: '', fraquezas: '', archetype: 'guerreiro', is_public: false },
  monsters: {
    nome: '', nivel: 1,
    attributes: { forca: 3, inteligencia: 1, resistencia: 3, destreza: 1, reflexos: 1 },
    arma: { nome: '', danoBase: 6 },
    spells: [], habilidades: [], efeitos: {},
    especial: '', ultimate: '', passiva: '',
    escala_chefe: false, multiplicador_hp: 3,
    elemento: 'fisico', fraquezas: [], resistencias: [],
    is_eclipse: false, variante_eclipse: '', variante_eclipse_spell: '',
    is_public: false,
  },
  races: { nome: '', bonus: {}, passiva: '', is_public: false },
  equipment: {
    tipo: 'arma', subcategoria: 'lâmina', nome: '', raridade: 'comum',
    peso: 1, slots: 0, preco_base: 0, dano_base: 6, defesa: 4,
    bonus: {}, penalidade: {}, maleficio: '', descricao: '',
    regrasMelhoria: [], is_public: false,
  },
  skills: {
    nome: '', tipo: 'magia', poder: 150, custo: 5, cooldown: 0,
    todos: false, afetaAliados: false, buffTipo: '', duracao: 3,
    alvo: 'unico', alvos: 3, splash: 0.5,
    statusTipo: '', statusTurnos: 2, statusDano: 50, descricao: '', is_public: false,
    elemento: 'fisico', nivel: NIVEL_GOLPE_MIN, desbloqueado: true,
  },
  consumable: {
    nome: '', tipo: 'pocao', emoji: '🧪', descricao: '', custo: 0,
    efeitos: { cura: 0, mana: 0, buffFisico: 0, buffMagico: 0, buffTurns: 3, status: null, removeStatus: [], drunk: false, drunkTurns: 3 },
    is_public: false,
  },
};

// O banco guarda `status` como objeto; o formulário usa campos separados.
function skillParaForm(s = {}) {
  const { status, ...rest } = s;
  const st = status && typeof status === 'object' ? status : null;
  return {
    ...EMPTY.skills,
    ...rest,
    statusTipo: st?.tipo || '',
    statusTurnos: st?.turnos ?? 2,
    statusDano: st?.dano ?? 50,
  };
}

// O banco guarda `melhorias_por_material` como objeto; o formulário usa linhas.
function equipmentParaForm(item = {}) {
  return {
    ...EMPTY.equipment,
    ...item,
    bonus: { ...(item.bonus || {}) },
    penalidade: { ...(item.penalidade || {}) },
    preco_base: item.preco_base ?? item.precoBase ?? 0,
    regrasMelhoria: regrasMelhoriaParaLista(item.melhorias_por_material || item.melhoriasPorMaterial),
  };
}

// O banco guarda `efeitos` como objeto; o formulário usa campos separados.
function consumivelParaForm(item = {}) {
  const e = item.efeitos || {};
  return {
    ...EMPTY.consumable,
    ...item,
    efeitos: {
      ...EMPTY.consumable.efeitos,
      ...e,
      status: e.status ? { ...e.status } : null,
      removeStatus: Array.isArray(e.removeStatus)
        ? e.removeStatus
        : e.removeStatus ? [e.removeStatus] : [],
    },
  };
}

const SPELL_IDS = Object.keys(SPELLS);
const MONSTER_EFEITO_LABELS = {
  danoFisicoMult: 'Dano físico causado (1 = normal)',
  danoMagicoMult: 'Dano mágico causado (1 = normal)',
  reducaoDanoFisico: 'Redução de dano físico recebido',
  reducaoDanoMagico: 'Redução de dano mágico recebido',
  esquivaBonus: 'Bônus de esquiva',
  rouboVida: 'Roubo de vida',
};

function monstroParaForm(m = {}) {
  return {
    ...EMPTY.monsters,
    ...m,
    arma: m.arma || EMPTY.monsters.arma,
    spells: Array.isArray(m.spells) ? m.spells : [],
    habilidades: Array.isArray(m.habilidades) ? m.habilidades : [],
    efeitos: m.efeitos && typeof m.efeitos === 'object' && !Array.isArray(m.efeitos) ? { ...m.efeitos } : {},
    especial: m.especial || '',
    ultimate: m.ultimate || '',
    is_eclipse: !!m.is_eclipse,
    variante_eclipse: m.variante_eclipse || '',
    variante_eclipse_spell: m.variante_eclipse_spell || '',
  };
}

function resumoEfeitos(efeitos = {}) {
  const itens = [];
  for (const [key, label] of Object.entries(MONSTER_EFEITO_LABELS)) {
    const v = Number(efeitos[key]);
    if (Number.isFinite(v) && v > 0 && (key.includes('Mult') ? v !== 1 : v > 0)) {
      const pct = Math.round(v * 100);
      itens.push(key.includes('Mult') ? `${label}: +${pct}%` : `${label}: ${pct}%`);
    }
  }
  if (efeitos.imune?.length) itens.push(`Imune: ${efeitos.imune.map((s) => STATUS_DEFS[s]?.nome || s).join(', ')}`);
  if (efeitos.ataqueStatus) itens.push(`Ataque aplica: ${STATUS_DEFS[efeitos.ataqueStatus]?.nome || efeitos.ataqueStatus}`);
  if (efeitos.voaNatural) itens.push('Voo natural');
  return itens;
}

export default function Registry({ player, gameData, onBack, initialTab = 'classes' }) {
  const [tab, setTab] = useState(initialTab);
  const [scope, setScope] = useState('mine'); // 'mine' | 'world'
  const [data, setData] = useState({
    classes: [], monsters: [], races: [], equipment: [], skills: [], consumable: [],
  });
  const [ranking, setRanking] = useState([]);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');

  const load = async () => {
    try {
      const [c, m, r, e, s, co] = await Promise.all([
        api.listCustomClasses(),
        api.listCustomMonsters(),
        api.listCustomRaces(),
        api.listCustomEquipment(),
        api.listCustomSkills(),
        api.listCustomConsumables(),
      ]);
      setData({
        classes: c.classes || [],
        monsters: m.monsters || [],
        races: r.races || [],
        equipment: e.equipment || [],
        skills: s.skills || [],
        consumable: co.consumables || [],
      });
    } catch (err) {
      setError(err.message);
    }
  };

  useEffect(() => {
    load();
  }, []);

  useEffect(() => {
    if (tab === 'ranking') {
      api.getRanking().then((d) => setRanking(d.ranking || [])).catch(() => {});
    }
  }, [tab]);

  const mine = data[tab] ? data[tab].filter((x) => x.creator_id === player.id) : [];
  // O catálogo do mundo mostra TODAS as criações públicas (inclusive as suas).
  const world = data[tab] ? data[tab].filter((x) => x.is_public) : [];
  const list = scope === 'mine' ? mine : world;
  const termo = search.trim().toLowerCase();
  const filtered = termo
    ? list.filter((item) => {
        const texto = [
          item.name,
          item.nome,
          item.creator_name,
          item.funcao,
          item.passiva,
          item.forcas,
          item.fraquezas,
          item.descricao,
          item.maleficio,
          item.tipo,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return texto.includes(termo);
      })
    : list;

  const onChanged = () => { setError(''); load(); };

  // Copia uma criação pública do mundo para "Minhas criações", como uma cópia
  // privada que o jogador pode editar sem alterar a criação original.
  const copyToMine = async (item) => {
    setError('');
    try {
      const payload = { ...item };
      for (const key of ['id', 'creator_id', 'creator_name', 'created_at', 'updated_at']) {
        delete payload[key];
      }
      payload.is_public = false;
      if (payload.name) payload.name = `${payload.name} (cópia)`;
      if (payload.nome) payload.nome = `${payload.nome} (cópia)`;
      const body = { creatorId: player.id, ...payload };
      if (tab === 'classes') await api.createCustomClass(body);
      else if (tab === 'monsters') await api.createCustomMonster(body);
      else if (tab === 'races') await api.createCustomRace(body);
      else if (tab === 'equipment') await api.createCustomEquipment(body);
      else if (tab === 'skills') await api.createCustomSkill(body);
      else if (tab === 'consumable') await api.createCustomConsumable(body);
      setScope('mine');
      await load();
    } catch (err) {
      setError(err.message);
    }
  };

  const registries = {
    classes: ClassRegistry,
    races: RaceRegistry,
    equipment: EquipmentRegistry,
    skills: SkillRegistry,
    monsters: MonsterRegistry,
    consumable: ConsumableRegistry,
  };
  const Active = registries[tab];

  return (
    <main className="page">
      <header className="topbar">
        <div>
          <h1>📜 Registro do Mundo</h1>
          <span className="player-name">Jogador: {player.name}</span>
        </div>
        <button className="ghost" onClick={onBack}>
          ← Voltar
        </button>
      </header>

      <div className="content">
        <div className="registry-tabs">
          {[
            ['classes', 'Classes'],
            ['races', 'Raças'],
            ['equipment', 'Equipamentos'],
            ['consumable', 'Comidas, bebidas e poções'],
            ['skills', 'Golpes'],
            ['monsters', 'Monstros'],
            ['ranking', '🏆 Ranking'],
          ].map(([key, label]) => (
            <button key={key} className={tab === key ? 'active' : ''} onClick={() => setTab(key)}>
              {label}
            </button>
          ))}
        </div>

        {error && <div className="error">{error}</div>}

        {tab !== 'ranking' && (
          <>
            <div className="registry-intro">
              <strong>Como funciona:</strong> tudo que você cria aqui fica salvo na sua conta.
              Marque <strong>“Tornar público”</strong> para aparecer no catálogo do mundo e poder
              ser copiado por outros jogadores. As criações privadas só aparecem para você.
              {isOffline() && (
                <> No modo offline, as criações ficam apenas neste navegador e não aparecem para outras contas.</>
              )}
            </div>
            <div className="scope-toggle">
              <button className={scope === 'mine' ? 'active' : ''} onClick={() => setScope('mine')}>
                Minhas criações ({mine.length})
              </button>
              <button className={scope === 'world' ? 'active' : ''} onClick={() => setScope('world')}>
                🌍 Do mundo ({world.length})
              </button>
            </div>
            <div className="registry-search-row">
              <input
                className="registry-search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="🔎 Buscar por nome, autor ou descrição..."
                maxLength={80}
              />
              {search && (
                <button className="ghost" onClick={() => setSearch('')}>
                  Limpar busca
                </button>
              )}
            </div>
            <Active
              player={player}
              items={filtered}
              scope={scope}
              searchTerm={search.trim()}
              gameData={gameData}
              onChanged={onChanged}
              onCopy={copyToMine}
              setError={setError}
            />
          </>
        )}

        {tab === 'ranking' && (
          <section className="panel">
            <h2>🏆 Ranking dos Aventureiros</h2>
            {ranking.length === 0 && <p className="muted">Nenhum personagem registrado ainda.</p>}
            {ranking.length > 0 && (
              <div className="table-scroll">
                <table className="ranking-table">
                  <thead>
                    <tr><th>#</th><th>Nome</th><th>Nv.</th><th>XP</th><th>Vitórias</th></tr>
                  </thead>
                  <tbody>
                    {ranking.map((r, i) => (
                      <tr key={r.id}>
                        <td>{i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `${i + 1}.`}</td>
                        <td>{r.name}{r.gender === 'feminino' ? ' ♀' : r.gender === 'masculino' ? ' ♂' : ''}</td>
                        <td>{r.level}</td>
                        <td>{r.xp}</td>
                        <td>{r.wins}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}
      </div>
    </main>
  );
}

// Campo reutilizável: publicar no catálogo do mundo.
function PublicToggle({ form, setForm }) {
  return (
    <label className="check-label">
      <input
        type="checkbox"
        checked={!!form.is_public}
        onChange={(e) => setForm((f) => ({ ...f, is_public: e.target.checked }))}
      />
      🌍 Tornar público (aparece no catálogo do mundo)
    </label>
  );
}

function ClassRegistry({ player, items, scope, searchTerm, gameData, onChanged, setError, onCopy }) {
  const [form, setForm] = useState(EMPTY.classes);
  const [editingId, setEditingId] = useState(null);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const readOnly = scope === 'world';

  const save = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) return setError('Informe o nome da classe.');
    setError('');
    try {
      if (editingId) await api.updateCustomClass(editingId, { creatorId: player.id, ...form });
      else await api.createCustomClass({ creatorId: player.id, ...form });
      setForm(EMPTY.classes);
      setEditingId(null);
      onChanged();
    } catch (err) {
      setError(err.message);
    }
  };

  const remove = async (id) => {
    try { await api.deleteCustomClass(id, player.id); onChanged(); }
    catch (err) { setError(err.message); }
  };

  return (
    <div className="registry-grid">
      {!readOnly && (
        <section className="panel">
          <h2>{editingId ? 'Editar Classe' : 'Nova Classe'}</h2>
          <form onSubmit={save} className="stack">
            <label>Nome da classe<input value={form.name} onChange={set('name')} maxLength={30} placeholder="Ex.: Bárbaro das Feras" /></label>
            <label>Função (papel no combate)<input value={form.funcao} onChange={set('funcao')} maxLength={120} placeholder="Ex.: Tanque que protege o grupo" /></label>
            <label>Passiva natural<input value={form.passiva} onChange={set('passiva')} maxLength={160} placeholder="Ex.: Fica mais forte ao perder HP" /></label>
            <label>Forças<input value={form.forcas} onChange={set('forcas')} maxLength={160} placeholder="Ex.: alta resistência, dano físico" /></label>
            <label>Fraquezas<input value={form.fraquezas} onChange={set('fraquezas')} maxLength={160} placeholder="Ex.: lento, vulnerável a magia" /></label>
            <label>
              Arquétipo mecânico (define as habilidades no combate)
              <select value={form.archetype} onChange={set('archetype')}>
                {Object.values(gameData.classes).map((c) => (<option key={c.id} value={c.id}>{c.nome}</option>))}
              </select>
            </label>
            <PublicToggle form={form} setForm={setForm} />
            <button type="submit">{editingId ? 'Salvar Alterações' : 'Registrar Classe'}</button>
            {editingId && (
              <button type="button" className="ghost" onClick={() => { setEditingId(null); setError(''); setForm(EMPTY.classes); }}>
                Cancelar edição
              </button>
            )}
          </form>
        </section>
      )}

      <section className="panel">
        <h2>{readOnly ? 'Classes do mundo' : 'Minhas classes'} ({items.length})</h2>
        <div className="registry-list">
          {items.map((c) => (
            <div className="registry-card" key={c.id}>
              <div>
                <strong>{c.name}</strong>{' '}
                <span className="tag">arquétipo: {gameData.classes[c.archetype]?.nome}</span>
                {c.is_public && <span className="tag">🌍 público</span>}
                <span className="tag">por {c.creator_name}</span>
                <p className="muted">{c.funcao}</p>
                <p className="muted">✨ {c.passiva}</p>
                <p className="muted">💪 {c.forcas}</p>
                <p className="muted">💔 {c.fraquezas}</p>
              </div>
              {c.creator_id === player.id && !readOnly && (
                <div className="registry-actions">
                  <button className="ghost" onClick={() => { setEditingId(c.id); setForm({ ...EMPTY.classes, ...c }); }}>Editar</button>
                  <button className="ghost danger" onClick={() => remove(c.id)}>Excluir</button>
                </div>
              )}
              {readOnly && (
                <div className="registry-actions">
                  <button className="ghost" onClick={() => onCopy(c)}>📋 Copiar para minhas criações</button>
                </div>
              )}
            </div>
          ))}
          {items.length === 0 && (
            <div className="registry-empty">
              {searchTerm
                ? <>Nenhuma classe encontrada para “{searchTerm}”.</>
                : scope === 'world'
                  ? <>O catálogo do mundo ainda não tem classes. Publique uma criação sua marcando <strong>“Tornar público”</strong>.</>
                  : <>Você ainda não criou nenhuma classe. Use o formulário ao lado para começar.</>}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

function SpellPicker({ label, ids, onChange, hint }) {
  const nomes = ids.map((id) => SPELLS[id]?.nome || id).join(' · ');
  return (
    <details className="monster-picker">
      <summary>
        <strong>{label}</strong> ({ids.length}/{MAX_MONSTER_GOLPES}): {nomes || 'nenhum'}
      </summary>
      <div className="monster-picker-list">
        {hint && <p className="muted small">{hint}</p>}
        {SPELL_IDS.map((id) => (
          <label key={id} className="check-label inline">
            <input
              type="checkbox"
              checked={ids.includes(id)}
              disabled={!ids.includes(id) && ids.length >= MAX_MONSTER_GOLPES}
              onChange={() => onChange(id)}
            />
            {SPELLS[id].nome} <span className="muted">({SPELLS[id].custo} MP)</span>
          </label>
        ))}
      </div>
    </details>
  );
}

function MonsterRegistry({ player, items, scope, searchTerm, gameData, onChanged, setError, onCopy }) {
  const [form, setForm] = useState(EMPTY.monsters);
  const [editingId, setEditingId] = useState(null);
  const readOnly = scope === 'world';
  const toggleList = (key, val) => setForm((f) => ({ ...f, [key]: f[key].includes(val) ? f[key].filter((v) => v !== val) : [...f[key], val] }));
  const toggleSpell = (key, id) => setForm((f) => {
    const cur = f[key] || [];
    if (cur.includes(id)) return { ...f, [key]: cur.filter((v) => v !== id) };
    if (cur.length >= MAX_MONSTER_GOLPES) return f;
    return { ...f, [key]: [...cur, id] };
  });
  const toggleImune = (status) => setForm((f) => {
    const cur = f.efeitos.imune || [];
    const imune = cur.includes(status) ? cur.filter((s) => s !== status) : [...cur, status];
    return { ...f, efeitos: { ...f.efeitos, imune } };
  });
  const setEfeitoNum = (key) => (e) => setForm((f) => {
    const v = e.target.value;
    const efeitos = { ...f.efeitos };
    if (v === '') delete efeitos[key];
    else efeitos[key] = Number(v);
    return { ...f, efeitos };
  });
  const setEfeitoBool = (key, checked) => setForm((f) => {
    const efeitos = { ...f.efeitos };
    if (checked) efeitos[key] = true;
    else delete efeitos[key];
    return { ...f, efeitos };
  });
  const setAttr = (k) => (e) => setForm((f) => ({ ...f, attributes: { ...f.attributes, [k]: Number(e.target.value) } }));

  const save = async (e) => {
    e.preventDefault();
    if (!form.nome.trim()) return setError('Informe o nome do inimigo ou chefe.');
    setError('');
    try {
      const payload = { creatorId: player.id, ...form, arma: form.arma.nome ? form.arma : null };
      if (editingId) await api.updateCustomMonster(editingId, payload);
      else await api.createCustomMonster(payload);
      setForm(EMPTY.monsters);
      setEditingId(null);
      onChanged();
    } catch (err) {
      setError(err.message);
    }
  };

  const remove = async (id) => {
    try { await api.deleteCustomMonster(id, player.id); onChanged(); }
    catch (err) { setError(err.message); }
  };

  return (
    <div className="registry-grid">
      {!readOnly && (
        <section className="panel">
          <h2>{editingId ? 'Editar Inimigo / Chefe' : 'Novo Inimigo / Chefe'}</h2>
          <form onSubmit={save} className="stack">
            <label>Nome<input value={form.nome} onChange={(e) => setForm((f) => ({ ...f, nome: e.target.value }))} maxLength={30} placeholder="Ex.: Fel das Sombras" /></label>
            <div className="form-row">
              <label>Nível<input type="number" min={1} max={50} value={form.nivel} onChange={(e) => setForm((f) => ({ ...f, nivel: Number(e.target.value) }))} /></label>
              <label>Multiplicador de HP (chefe)<input type="number" step={0.5} min={1} max={10} value={form.multiplicador_hp} onChange={(e) => setForm((f) => ({ ...f, multiplicador_hp: Number(e.target.value) }))} /></label>
            </div>
            <label>Arma (nome)<input value={form.arma.nome} onChange={(e) => setForm((f) => ({ ...f, arma: { ...f.arma, nome: e.target.value } }))} placeholder="Ex.: Garras Negras" /></label>
            <div className="form-row">
              <label>Dano base da arma<input type="number" min={1} max={30} value={form.arma.danoBase} onChange={(e) => setForm((f) => ({ ...f, arma: { ...f.arma, danoBase: Number(e.target.value) } }))} /></label>
              <label className="check-label"><input type="checkbox" checked={form.escala_chefe} onChange={(e) => setForm((f) => ({ ...f, escala_chefe: e.target.checked }))} /> É um CHEFE (escalável)</label>
            </div>
            <label>Passiva (descrição)<input value={form.passiva} onChange={(e) => setForm((f) => ({ ...f, passiva: e.target.value }))} maxLength={160} placeholder="Ex.: Regenera HP no início do turno" /></label>
            <div className="attrs mini">
              {ATTRIBUTES.map((k) => (
                <div className="attr-row" key={k}>
                  <span className="attr-name">{ATTRIBUTE_NAMES[k]}</span>
                  <input type="number" min={1} max={12} value={form.attributes[k]} onChange={setAttr(k)} />
                </div>
              ))}
            </div>
            <label>
              Elemento do ataque
              <select value={form.elemento} onChange={(e) => setForm((f) => ({ ...f, elemento: e.target.value }))}>
                {ELEMENTOS.map((el) => (<option key={el} value={el}>{rotuloElemento(el)}</option>))}
              </select>
            </label>
            <div>
              <span className="muted small">Fraquezas (dano ×1.5): </span>
              {ELEMENTOS.filter((e) => e !== 'fisico').map((el) => (
                <label key={el} className="check-label inline"><input type="checkbox" checked={form.fraquezas.includes(el)} onChange={() => toggleList('fraquezas', el)} /> {rotuloElemento(el)}</label>
              ))}
            </div>
            <div>
              <span className="muted small">Resistências (dano ×0.5): </span>
              {ELEMENTOS.filter((e) => e !== 'fisico').map((el) => (
                <label key={el} className="check-label inline"><input type="checkbox" checked={form.resistencias.includes(el)} onChange={() => toggleList('resistencias', el)} /> {rotuloElemento(el)}</label>
              ))}
            </div>

            <div className="monster-section">
              <h3>⚔️ Golpes e Habilidades</h3>
              <SpellPicker
                label="Golpes"
                ids={form.spells}
                onChange={(id) => toggleSpell('spells', id)}
                hint="Golpes do catálogo SPELLS que o inimigo pode usar no combate."
              />
              <SpellPicker
                label="Habilidades"
                ids={form.habilidades}
                onChange={(id) => toggleSpell('habilidades', id)}
                hint="Golpes adicionais do catálogo; somam-se aos golpes do combatente."
              />
              <div className="form-row">
                <label>
                  Especial (descritivo)
                  <select value={form.especial} onChange={(e) => setForm((f) => ({ ...f, especial: e.target.value }))}>
                    <option value="">Nenhum</option>
                    {SPELL_IDS.map((id) => <option key={id} value={id}>{SPELLS[id].nome}</option>)}
                  </select>
                </label>
                <label>
                  Ultimate (descritivo)
                  <select value={form.ultimate} onChange={(e) => setForm((f) => ({ ...f, ultimate: e.target.value }))}>
                    <option value="">Nenhum</option>
                    {SPELL_IDS.map((id) => <option key={id} value={id}>{SPELLS[id].nome}</option>)}
                  </select>
                </label>
              </div>
              <p className="muted small">Especial e ultimate são exibidos como descrição (bestiário e crônica), sem barras nem mudança nas regras de combate aprovadas.</p>
            </div>

            <div className="monster-section">
              <h3>✨ Passivas do motor (efeitos existentes)</h3>
              {Object.entries(MONSTER_EFEITOS_NUMERICOS).map(([key, [min, max]]) => (
                <label key={key}>
                  {MONSTER_EFEITO_LABELS[key]}
                  <input type="number" step={0.05} min={min} max={max} value={form.efeitos[key] ?? ''}
                    placeholder="padrão" onChange={setEfeitoNum(key)} />
                </label>
              ))}
              <label>
                Ataque aplica status
                <select value={form.efeitos.ataqueStatus || ''} onChange={(e) => setForm((f) => ({
                  ...f,
                  efeitos: e.target.value ? { ...f.efeitos, ataqueStatus: e.target.value } : Object.fromEntries(Object.entries(f.efeitos).filter(([k]) => k !== 'ataqueStatus')),
                }))}>
                  <option value="">Nenhum</option>
                  {STATUS_KEYS.map((k) => <option key={k} value={k}>{STATUS_DEFS[k]?.nome || k}</option>)}
                </select>
              </label>
              <div>
                <span className="muted small">Imune a status: </span>
                {STATUS_KEYS.map((k) => (
                  <label key={k} className="check-label inline">
                    <input type="checkbox" checked={(form.efeitos.imune || []).includes(k)} onChange={() => toggleImune(k)} />
                    {STATUS_DEFS[k]?.nome || k}
                  </label>
                ))}
              </div>
              <label className="check-label">
                <input type="checkbox" checked={!!form.efeitos.voaNatural} onChange={(e) => setEfeitoBool('voaNatural', e.target.checked)} />
                Voo natural
              </label>
            </div>

            <div className="monster-section">
              <h3>🌑 Modo Eclipse</h3>
              <label className="check-label">
                <input type="checkbox" checked={form.is_eclipse} onChange={(e) => setForm((f) => ({ ...f, is_eclipse: e.target.checked }))} />
                Forçar Eclipse nesta batalha (como o Kraken)
              </label>
              {form.escala_chefe && (
                <>
                  <label>
                    Variante Eclipse (chefe)
                    <select value={form.variante_eclipse} onChange={(e) => setForm((f) => ({ ...f, variante_eclipse: e.target.value }))}>
                      <option value="">Nenhuma</option>
                      {Object.values(VARIANTES_ECLIPSE).map((v) => <option key={v.id} value={v.id}>{v.nome}</option>)}
                    </select>
                  </label>
                  {form.variante_eclipse && (
                    <label>
                      Golpe da variante no Eclipse
                      <select value={form.variante_eclipse_spell} onChange={(e) => setForm((f) => ({ ...f, variante_eclipse_spell: e.target.value }))}>
                        <option value="">Nenhum</option>
                        {SPELLS_ECLIPSE.map((id) => <option key={id} value={id}>{SPELLS[id]?.nome || id}</option>)}
                      </select>
                    </label>
                  )}
                </>
              )}
              <p className="muted small">Reusa as regras já aprovadas do Eclipse: flag de evento, variantes e golpes do Eclipse — sem números novos.</p>
            </div>

            <p className="muted small">Vida = 500 + Resistência × 10 · Mana = (Inteligência Final) × 10. Chefes ganham mais ações conforme o nº de jogadores.</p>
            <PublicToggle form={form} setForm={setForm} />
            <button type="submit">{editingId ? 'Salvar Alterações' : 'Criar Inimigo / Chefe'}</button>
            {editingId && (
              <button type="button" className="ghost" onClick={() => { setEditingId(null); setError(''); setForm(EMPTY.monsters); }}>Cancelar edição</button>
            )}
          </form>
        </section>
      )}

      <section className="panel">
        <h2>{readOnly ? 'Inimigos e chefes do mundo' : 'Meus inimigos e chefes'} ({items.length})</h2>
        <div className="registry-list">
          {items.map((m) => {
            const efeitos = resumoEfeitos(m.efeitos);
            const golpes = [...new Set([...(m.spells || []), ...(m.habilidades || [])])].map((id) => SPELLS[id]?.nome || id);
            return (
              <div className="registry-card" key={m.id}>
                <div>
                  <strong>{m.nome}</strong>{' '}
                  {m.escala_chefe && <span className="tag boss-tag">☠️ Chefe ×{m.multiplicador_hp}</span>}
                  <span className="tag">Nv. {m.nivel}</span>
                  {m.elemento && m.elemento !== 'fisico' && <span className="tag">{rotuloElemento(m.elemento)}</span>}
                  {m.is_eclipse && <span className="tag">🌑 Eclipse</span>}
                  {m.variante_eclipse && <span className="tag">🌑 {VARIANTES_ECLIPSE[m.variante_eclipse]?.nome || m.variante_eclipse}</span>}
                  {m.is_public && <span className="tag">🌍 público</span>}
                  <span className="tag">por {m.creator_name}</span>
                  <p className="muted">HP {m.attributes.resistencia * 10} · MP {m.attributes.inteligencia * 10} · Arma: {m.arma ? `${m.arma.nome} (${m.arma.danoBase})` : 'sem arma'}</p>
                  {(m.fraquezas?.length > 0 || m.resistencias?.length > 0) && (
                    <p className="muted">
                      {m.fraquezas?.length ? `⚠️ fraco: ${m.fraquezas.map(rotuloElemento).join(', ')}` : ''}
                      {m.fraquezas?.length && m.resistencias?.length ? ' · ' : ''}
                      {m.resistencias?.length ? `🛡️ resiste: ${m.resistencias.map(rotuloElemento).join(', ')}` : ''}
                    </p>
                  )}
                  <p className="muted">✨ {m.passiva || 'Sem passiva'}</p>
                  {golpes.length > 0 && <p className="muted">⚔️ Golpes/habilidades: {golpes.join(' · ')}</p>}
                  {(m.especial || m.ultimate) && (
                    <p className="muted">
                      {m.especial && <>💥 Especial: {SPELLS[m.especial]?.nome || m.especial} </>}
                      {m.ultimate && <>🌟 Ultimate: {SPELLS[m.ultimate]?.nome || m.ultimate}</>}
                    </p>
                  )}
                  {efeitos.length > 0 && <p className="muted">🧬 {efeitos.join(' · ')}</p>}
                </div>
                {m.creator_id === player.id && !readOnly && (
                  <div className="registry-actions">
                    <button className="ghost" onClick={() => { setEditingId(m.id); setForm(monstroParaForm(m)); }}>Editar</button>
                    <button className="ghost danger" onClick={() => remove(m.id)}>Excluir</button>
                  </div>
                )}
                {readOnly && (
                  <div className="registry-actions">
                    <button className="ghost" onClick={() => onCopy(m)}>📋 Copiar para minhas criações</button>
                  </div>
                )}
              </div>
            );
          })}
          {items.length === 0 && (
            <div className="registry-empty">
              {searchTerm
                ? <>Nenhum inimigo ou chefe encontrado para “{searchTerm}”.</>
                : scope === 'world'
                  ? <>O catálogo do mundo ainda não tem inimigos nem chefes. Publique uma criação sua marcando <strong>“Tornar público”</strong>.</>
                  : <>Você ainda não criou nenhum inimigo ou chefe. Use o formulário ao lado para começar.</>}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

function RaceRegistry({ player, items, scope, searchTerm, onChanged, setError, onCopy }) {
  const [form, setForm] = useState(EMPTY.races);
  const [editingId, setEditingId] = useState(null);
  const readOnly = scope === 'world';
  const setBonus = (k, v) => setForm((f) => ({ ...f, bonus: { ...f.bonus, [k]: Number(v) } }));

  const save = async (e) => {
    e.preventDefault();
    if (!form.nome.trim()) return setError('Informe o nome da raça.');
    setError('');
    try {
      const payload = { creatorId: player.id, nome: form.nome, bonus: form.bonus, passiva: form.passiva, is_public: form.is_public };
      if (editingId) await api.updateCustomRace(editingId, payload);
      else await api.createCustomRace(payload);
      setForm(EMPTY.races);
      setEditingId(null);
      onChanged();
    } catch (err) {
      setError(err.message);
    }
  };

  const remove = async (id) => {
    try { await api.deleteCustomRace(id, player.id); onChanged(); }
    catch (err) { setError(err.message); }
  };

  return (
    <div className="registry-grid">
      {!readOnly && (
        <section className="panel">
          <h2>{editingId ? 'Editar Raça' : 'Nova Raça'}</h2>
          <form onSubmit={save} className="stack">
            <label>Nome da raça<input value={form.nome} onChange={(e) => setForm((f) => ({ ...f, nome: e.target.value }))} maxLength={40} placeholder="Ex.: Tribo do Céu" /></label>
            <p className="muted small">Bônus raciais de atributo (valores positivos somam, negativos subtraem).</p>
            <div className="attrs mini">
              {ATTRIBUTES.map((k) => (
                <div className="attr-row" key={k}>
                  <span className="attr-name">{ATTRIBUTE_NAMES[k]}</span>
                  <input type="number" step={1} min={-3} max={3} value={form.bonus[k] ?? 0} onChange={(e) => setBonus(k, e.target.value)} />
                </div>
              ))}
            </div>
            <label>Passiva<textarea value={form.passiva} onChange={(e) => setForm((f) => ({ ...f, passiva: e.target.value }))} rows={2} maxLength={300} placeholder="Ex.: +15% de esquiva em florestas..." /></label>
            <PublicToggle form={form} setForm={setForm} />
            <button type="submit">{editingId ? 'Salvar Alterações' : 'Registrar Raça'}</button>
            {editingId && (
              <button type="button" className="ghost" onClick={() => { setEditingId(null); setError(''); setForm(EMPTY.races); }}>Cancelar edição</button>
            )}
          </form>
        </section>
      )}

      <section className="panel">
        <h2>{readOnly ? 'Raças do mundo' : 'Minhas raças'} ({items.length})</h2>
        <div className="registry-list">
          {items.map((r) => (
            <div className="registry-card" key={r.id}>
              <div>
                <strong>{r.nome}</strong>{' '}
                {r.is_public && <span className="tag">🌍 público</span>}
                <span className="tag">por {r.creator_name}</span>
                <p className="muted">
                  {ATTRIBUTES.filter((k) => r.bonus?.[k]).map((k) => `${ATTRIBUTE_NAMES[k]} ${r.bonus[k] > 0 ? '+' : ''}${r.bonus[k]}`).join(' · ') || 'sem bônus'}
                </p>
                <p className="muted">✨ {r.passiva || 'Sem passiva'}</p>
              </div>
              {r.creator_id === player.id && !readOnly && (
                <div className="registry-actions">
                  <button className="ghost" onClick={() => { setEditingId(r.id); setForm({ nome: r.nome, bonus: r.bonus || {}, passiva: r.passiva || '', is_public: r.is_public }); }}>Editar</button>
                  <button className="ghost danger" onClick={() => remove(r.id)}>Excluir</button>
                </div>
              )}
              {readOnly && (
                <div className="registry-actions">
                  <button className="ghost" onClick={() => onCopy(r)}>📋 Copiar para minhas criações</button>
                </div>
              )}
            </div>
          ))}
          {items.length === 0 && (
            <div className="registry-empty">
              {searchTerm
                ? <>Nenhuma raça encontrada para “{searchTerm}”.</>
                : scope === 'world'
                  ? <>O catálogo do mundo ainda não tem raças. Publique uma criação sua marcando <strong>“Tornar público”</strong>.</>
                  : <>Você ainda não criou nenhuma raça. Use o formulário ao lado para começar.</>}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

const SUGESTAO_ATRIBUTO_POR_CATEGORIA = {
  minerio: 'forca',
  metal: 'resistencia',
  especial: 'destreza',
  magico: 'inteligencia',
};

function sugerirAtributoParaMaterial(chave) {
  if (!chave) return 'forca';
  if (SUGESTAO_ATRIBUTO_POR_CATEGORIA[chave]) return SUGESTAO_ATRIBUTO_POR_CATEGORIA[chave];
  const mat = MATERIAL_LIST.find((m) => m.id === chave);
  return SUGESTAO_ATRIBUTO_POR_CATEGORIA[mat?.categoria] || 'forca';
}

function resumoMelhoriasCustom(melhorias = {}) {
  const linhas = [];
  const rotuloMaterial = (chave) => {
    if (chave === 'padrao') return 'padrão';
    if (CATEGORIAS_MATERIAL_MELHORIA.includes(chave)) return `categoria ${chave}`;
    return MATERIAL_LIST.find((m) => m.id === chave)?.nome || chave;
  };
  for (const [material, bonus] of Object.entries(melhorias || {})) {
    if (!bonus || typeof bonus !== 'object') continue;
    const pares = Object.entries(bonus)
      .filter(([attr]) => ['forca', 'inteligencia', 'resistencia', 'destreza', 'reflexos'].includes(attr))
      .map(([attr, val]) => `${ATTRIBUTE_NAMES[attr] || attr} +${val}`)
      .join(', ');
    const extras = [];
    if (Number.isFinite(Number(bonus.custoBase))) extras.push(`custo base ${bonus.custoBase}`);
    if (Number.isFinite(Number(bonus.custoMult))) extras.push(`mult ${bonus.custoMult}`);
    if (Number.isFinite(Number(bonus.nivelMax))) extras.push(`máx +${bonus.nivelMax}`);
    const detalhe = [pares, extras.join(', ')].filter(Boolean).join(' | ');
    if (detalhe) linhas.push(`${rotuloMaterial(material)} → ${detalhe}`);
  }
  return linhas.join(' · ');
}

function EquipmentRegistry({ player, items, scope, searchTerm, onChanged, setError, onCopy }) {
  const [form, setForm] = useState(equipmentParaForm());
  const [editingId, setEditingId] = useState(null);
  const readOnly = scope === 'world';
  const setBonus = (k, v) => setForm((f) => ({ ...f, bonus: { ...f.bonus, [k]: Number(v) } }));
  const setPenal = (k, v) => setForm((f) => ({ ...f, penalidade: { ...f.penalidade, [k]: Number(v) } }));
  const setRegra = (idx, campo, valor) => setForm((f) => ({
    ...f,
    regrasMelhoria: f.regrasMelhoria.map((r, i) => (i === idx ? { ...r, [campo]: valor } : r)),
  }));

  const save = async (e) => {
    e.preventDefault();
    if (!form.nome.trim()) return setError('Informe o nome do equipamento.');
    setError('');
    try {
      const payload = {
        creatorId: player.id,
        tipo: form.tipo,
        subcategoria: form.tipo === 'arma' ? form.subcategoria : null,
        nome: form.nome.trim(),
        raridade: form.raridade,
        peso: Number(form.peso),
        slots: Number(form.slots),
        preco_base: Number(form.preco_base),
        dano_base: Number(form.dano_base),
        defesa: Number(form.defesa),
        bonus: form.bonus,
        penalidade: form.penalidade,
        maleficio: form.maleficio,
        descricao: form.descricao,
        melhorias_por_material: listaParaRegrasMelhoria(form.regrasMelhoria, MATERIAL_IDS),
        is_public: !!form.is_public,
      };
      if (editingId) await api.updateCustomEquipment(editingId, payload);
      else await api.createCustomEquipment(payload);
      setForm(equipmentParaForm());
      setEditingId(null);
      onChanged();
    } catch (err) {
      setError(err.message);
    }
  };

  const remove = async (id) => {
    try { await api.deleteCustomEquipment(id, player.id); onChanged(); }
    catch (err) { setError(err.message); }
  };

  return (
    <div className="registry-grid">
      {!readOnly && (
        <section className="panel">
          <h2>{editingId ? 'Editar Equipamento' : 'Novo Equipamento'}</h2>
          <form onSubmit={save} className="stack">
            <div className="form-row">
              <label>Tipo
                <select value={form.tipo} onChange={(e) => setForm((f) => ({
                  ...f,
                  tipo: e.target.value,
                  subcategoria: e.target.value === 'arma' ? (f.subcategoria || 'lâmina') : null,
                }))}>
                  {Object.entries(EQUIP_TIPO).map(([id, info]) => (
                    <option key={id} value={id}>{info.icone} {info.nome}</option>
                  ))}
                </select>
              </label>
              <label>Nome<input value={form.nome} onChange={(e) => setForm((f) => ({ ...f, nome: e.target.value }))} maxLength={40} placeholder="Ex.: Espada de Cinzas" /></label>
            </div>
            <div className="form-row">
              {form.tipo === 'arma' && (
                <>
                  <label>Subcategoria
                    <select value={form.subcategoria || 'lâmina'} onChange={(e) => setForm((f) => ({ ...f, subcategoria: e.target.value }))}>
                      {Object.entries(ARMA_SUBCATEGORIA).map(([id, info]) => (
                        <option key={id} value={id}>{info.icone} {info.nome}</option>
                      ))}
                    </select>
                  </label>
                  <label>Dano base<input type="number" min={1} max={30} value={form.dano_base} onChange={(e) => setForm((f) => ({ ...f, dano_base: Number(e.target.value) }))} /></label>
                </>
              )}
              {form.tipo === 'armadura' && (
                <label>Defesa<input type="number" min={1} max={20} value={form.defesa} onChange={(e) => setForm((f) => ({ ...f, defesa: Number(e.target.value) }))} /></label>
              )}
              <label>Raridade
                <select value={form.raridade} onChange={(e) => setForm((f) => ({ ...f, raridade: e.target.value }))}>
                  {Object.entries(EQUIP_RARITY).map(([id, info]) => (
                    <option key={id} value={id}>{info.nome}</option>
                  ))}
                </select>
              </label>
            </div>
            <div className="form-row">
              <label>Peso (kg)<input type="number" min={0.1} max={100} step={0.1} value={form.peso} onChange={(e) => setForm((f) => ({ ...f, peso: e.target.value }))} /></label>
              <label>Slots de gema<input type="number" min={0} max={10} step={1} value={form.slots} onChange={(e) => setForm((f) => ({ ...f, slots: e.target.value }))} /></label>
              <label>Preço-base (provisório)<input type="number" min={0} max={1000000} step={1} value={form.preco_base} onChange={(e) => setForm((f) => ({ ...f, preco_base: e.target.value }))} /></label>
            </div>
            <div className="attrs mini">
              {ATTRIBUTES.map((k) => (
                <div className="attr-row" key={k}>
                  <span className="attr-name">{ATTRIBUTE_NAMES[k]}</span>
                  <label>Bônus<input type="number" step={1} min={-3} max={3} value={form.bonus[k] ?? 0} onChange={(e) => setBonus(k, e.target.value)} /></label>
                  <label>Malefício<input type="number" step={1} min={-3} max={3} value={form.penalidade[k] ?? 0} onChange={(e) => setPenal(k, e.target.value)} /></label>
                </div>
              ))}
            </div>
            <label>Descrição do malefício<input value={form.maleficio} onChange={(e) => setForm((f) => ({ ...f, maleficio: e.target.value }))} maxLength={200} placeholder="Ex.: pesada demais, -1 de reflexos" /></label>
            <label>Descrição<input value={form.descricao} onChange={(e) => setForm((f) => ({ ...f, descricao: e.target.value }))} maxLength={500} placeholder="Aparência, história ou observações da peça" /></label>

            <div className="stack" style={{ gap: 8 }}>
              <strong>Melhorias por material (provisório / configurável)</strong>
              <p className="muted" style={{ margin: 0 }}>
                Define qual atributo aumenta a cada +1 de melhoria na Forja conforme o material
                primário usado. Prioridade: material específico &gt; categoria &gt; padrão &gt;
                padrão provisório (minério → +1 força, metal → +1 resistência, especial →
                +1 destreza, mágico → +1 inteligência). Para peças criadas aqui, você também
                pode configurar custo base, multiplicador e nível máximo por material (campos
                vazios usam a regra atual da Forja). O catálogo oficial não é alterado.
              </p>
              {form.regrasMelhoria.map((regra, idx) => (
                <div className="form-row" key={idx} style={{ alignItems: 'end', gap: 8, flexWrap: 'wrap' }}>
                  <label>Material ou categoria
                    <select
                      value={regra.material}
                      onChange={(e) => {
                        const material = e.target.value;
                        setForm((f) => ({
                          ...f,
                          regrasMelhoria: f.regrasMelhoria.map((r, i) => (
                            i === idx
                              ? { ...r, material, atributo: sugerirAtributoParaMaterial(material) }
                              : r
                          )),
                        }));
                      }}
                    >
                      <option value="padrao">Padrão (qualquer material)</option>
                      {CATEGORIAS_MATERIAL_MELHORIA.map((cat) => (
                        <option key={cat} value={cat}>Categoria: {cat}</option>
                      ))}
                      {MATERIAL_LIST.map((m) => (
                        <option key={m.id} value={m.id}>{m.nome}</option>
                      ))}
                    </select>
                  </label>
                  <label>Atributo
                    <select value={regra.atributo} onChange={(e) => setRegra(idx, 'atributo', e.target.value)}>
                      {ATTRIBUTES.map((attr) => (
                        <option key={attr} value={attr}>{ATTRIBUTE_NAMES[attr]}</option>
                      ))}
                    </select>
                  </label>
                  <label>Ganho por +1<input type="number" min={1} max={3} step={1} value={regra.valor} onChange={(e) => setRegra(idx, 'valor', Number(e.target.value))} /></label>
                  <label>Custo base<input type="number" min={1} max={999999} step={1} value={regra.custoBase ?? ''} placeholder="100" onChange={(e) => setRegra(idx, 'custoBase', e.target.value === '' ? undefined : Number(e.target.value))} /></label>
                  <label>Mult. custo<input type="number" min={1} max={10} step={0.05} value={regra.custoMult ?? ''} placeholder="1.5" onChange={(e) => setRegra(idx, 'custoMult', e.target.value === '' ? undefined : Number(e.target.value))} /></label>
                  <label>Nível máx.<input type="number" min={1} max={100} step={1} value={regra.nivelMax ?? ''} placeholder="sem limite" onChange={(e) => setRegra(idx, 'nivelMax', e.target.value === '' ? undefined : Number(e.target.value))} /></label>
                  <button type="button" className="ghost danger" onClick={() => setForm((f) => ({
                    ...f, regrasMelhoria: f.regrasMelhoria.filter((_, i) => i !== idx),
                  }))}>Remover</button>
                </div>
              ))}
              <button type="button" className="ghost" onClick={() => setForm((f) => ({
                ...f,
                regrasMelhoria: [...f.regrasMelhoria, { material: 'padrao', atributo: 'forca', valor: 1, custoBase: undefined, custoMult: undefined, nivelMax: undefined }],
              }))}>+ Adicionar regra de melhoria</button>
            </div>

            <PublicToggle form={form} setForm={setForm} />
            <button type="submit">{editingId ? 'Salvar Alterações' : 'Registrar Equipamento'}</button>
            {editingId && (
              <button type="button" className="ghost" onClick={() => { setEditingId(null); setError(''); setForm(equipmentParaForm()); }}>Cancelar edição</button>
            )}
          </form>
        </section>
      )}

      <section className="panel">
        <h2>{readOnly ? 'Equipamentos do mundo' : 'Meus equipamentos'} ({items.length})</h2>
        <div className="registry-list">
          {items.map((it) => (
            <div className="registry-card" key={it.id}>
              <div>
                <strong>{EQUIP_TIPO[it.tipo]?.icone || '⚔️'} {it.nome}</strong>{' '}
                <span className="tag">{it.tipo === 'arma' ? `dano ${it.dano_base}` : it.tipo === 'armadura' ? `def ${it.defesa}` : EQUIP_TIPO[it.tipo]?.nome}</span>
                {it.subcategoria && <span className="tag">{ARMA_SUBCATEGORIA[it.subcategoria]?.nome || it.subcategoria}</span>}
                {it.slots ? <span className="tag">{it.slots} slots</span> : null}
                {it.is_public && <span className="tag">🌍 público</span>}
                <span className="tag">por {it.creator_name}</span>
                <p className="muted">
                  {ATTRIBUTES.filter((k) => it.bonus?.[k] || it.penalidade?.[k])
                    .map((k) => `${ATTRIBUTE_NAMES[k]} ${it.bonus?.[k] > 0 ? '+' : ''}${it.bonus?.[k] || 0}${it.penalidade?.[k] ? ` / -${Math.abs(it.penalidade[k])}` : ''}`)
                    .join(' · ') || 'sem bônus'}
                </p>
                {resumoMelhoriasCustom(it.melhorias_por_material || it.melhoriasPorMaterial) && (
                  <p className="muted">✨ Melhoria por material: {resumoMelhoriasCustom(it.melhorias_por_material || it.melhoriasPorMaterial)}</p>
                )}
                {it.descricao && <p className="muted">{it.descricao}</p>}
                {it.maleficio && <p className="muted">⚠️ {it.maleficio}</p>}
              </div>
              {it.creator_id === player.id && !readOnly && (
                <div className="registry-actions">
                  <button className="ghost" onClick={() => { setEditingId(it.id); setForm(equipmentParaForm(it)); }}>Editar</button>
                  <button className="ghost danger" onClick={() => remove(it.id)}>Excluir</button>
                </div>
              )}
              {readOnly && (
                <div className="registry-actions">
                  <button className="ghost" onClick={() => onCopy(it)}>📋 Copiar para minhas criações</button>
                </div>
              )}
            </div>
          ))}
          {items.length === 0 && (
            <div className="registry-empty">
              {searchTerm
                ? <>Nenhum equipamento encontrado para “{searchTerm}”.</>
                : scope === 'world'
                  ? <>O catálogo do mundo ainda não tem equipamentos. Publique uma criação sua marcando <strong>“Tornar público”</strong>.</>
                  : <>Você ainda não criou nenhum equipamento. Use o formulário ao lado para começar.</>}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

function SkillRegistry({ player, items, scope, searchTerm, onChanged, setError, onCopy }) {
  const [form, setForm] = useState({ ...EMPTY.skills });
  const [editingId, setEditingId] = useState(null);
  const readOnly = scope === 'world';
  const isDano = form.tipo === 'fisico' || form.tipo === 'magia';
  const aceitaStatus = isDano || form.tipo === 'cura';
  const statusDef = STATUS_DEFS[form.statusTipo] || null;

  const save = async (e) => {
    e.preventDefault();
    if (!form.nome.trim()) return setError('Informe o nome do golpe.');
    setError('');
    try {
      const payload = {
        creatorId: player.id,
        ...form,
        status: form.statusTipo
          ? { tipo: form.statusTipo, turnos: Number(form.statusTurnos), dano: Number(form.statusDano) }
          : null,
      };
      if (editingId) await api.updateCustomSkill(editingId, payload);
      else await api.createCustomSkill(payload);
      setForm({ ...EMPTY.skills });
      setEditingId(null);
      onChanged();
    } catch (err) {
      setError(err.message);
    }
  };

  const remove = async (id) => {
    try { await api.deleteCustomSkill(id, player.id); onChanged(); }
    catch (err) { setError(err.message); }
  };

  return (
    <div className="registry-grid">
      {!readOnly && (
        <section className="panel">
          <h2>{editingId ? 'Editar Golpe' : 'Novo Golpe'}</h2>
          <form onSubmit={save} className="stack">
            <div className="form-row">
              <label>Nome<input value={form.nome} onChange={(e) => setForm((f) => ({ ...f, nome: e.target.value }))} maxLength={40} placeholder="Ex.: Lâmina Espectral" /></label>
              <label>Tipo
                <select value={form.tipo} onChange={(e) => setForm((f) => ({ ...f, tipo: e.target.value }))}>
                  {Object.entries(SKILL_TYPES).map(([k, v]) => (<option key={k} value={k}>{v}</option>))}
                </select>
              </label>
              <label>
                {rotuloPoder(form.tipo)}
                <input type="number" min={10} max={1000} value={form.poder} disabled={form.tipo === 'defesa'} title={ajudaPoder(form.tipo)} onChange={(e) => setForm((f) => ({ ...f, poder: Number(e.target.value) }))} />
                <small className="muted small field-help">{ajudaPoder(form.tipo)}</small>
              </label>
            </div>
            <div className="form-row">
              <label>Custo de MP<input type="number" min={0} max={99} value={form.custo} onChange={(e) => setForm((f) => ({ ...f, custo: Number(e.target.value) }))} /></label>
              <label>Recarga (turnos)<input type="number" min={0} max={20} value={form.cooldown} onChange={(e) => setForm((f) => ({ ...f, cooldown: Number(e.target.value) }))} /></label>
            </div>
            <div className="form-row">
              <label>Elemento mágico
                <select value={form.elemento} onChange={(e) => setForm((f) => ({ ...f, elemento: e.target.value }))}>
                  {ELEMENTOS.map((el) => (<option key={el} value={el}>{rotuloElemento(el)}</option>))}
                </select>
              </label>
              <label>Nível para adquirir
                <input type="number" min={NIVEL_GOLPE_MIN} max={NIVEL_GOLPE_MAX} value={form.nivel} onChange={(e) => setForm((f) => ({ ...f, nivel: Number(e.target.value) }))} />
              </label>
              <label className="check-label"><input type="checkbox" checked={form.desbloqueado} onChange={(e) => setForm((f) => ({ ...f, desbloqueado: e.target.checked }))} /> Desbloqueado</label>
            </div>
            {isDano && (
              <AlvoSelect alvo={form.alvo} alvos={form.alvos} splash={form.splash} onChange={(patch) => setForm((f) => ({ ...f, ...patch }))} />
            )}
            {form.tipo === 'cura' && (
              <label className="check-label"><input type="checkbox" checked={form.todos} onChange={(e) => setForm((f) => ({ ...f, todos: e.target.checked }))} /> Cura em massa (todos os aliados)</label>
            )}
            {(form.tipo === 'buff' || form.tipo === 'defesa') && (
              <>
                <label className="check-label"><input type="checkbox" checked={form.afetaAliados} onChange={(e) => setForm((f) => ({ ...f, afetaAliados: e.target.checked }))} /> Afeta todos os aliados (inclui você)</label>
                <label>Duração (turnos)<input type="number" min={1} max={8} value={form.duracao} onChange={(e) => setForm((f) => ({ ...f, duracao: Number(e.target.value) }))} /></label>
              </>
            )}
            {form.tipo === 'buff' && (
              <label>Tipo de bônus
                <select value={form.buffTipo} onChange={(e) => setForm((f) => ({ ...f, buffTipo: e.target.value }))}>
                  <option value="">Físico e mágico</option>
                  <option value="fisico">Somente físico</option>
                  <option value="magico">Somente mágico</option>
                </select>
              </label>
            )}
            {aceitaStatus && (
              <>
                <label>Status aplicado
                  <select value={form.statusTipo} onChange={(e) => setForm((f) => ({ ...f, statusTipo: e.target.value }))}>
                    <option value="">Nenhum</option>
                    {STATUS_KEYS.filter((k) => (form.tipo === 'cura' ? STATUS_DEFS[k].tipo === 'hot' : STATUS_DEFS[k].tipo !== 'hot')).map((k) => (
                      <option key={k} value={k}>{STATUS_DEFS[k].nome}</option>
                    ))}
                  </select>
                </label>
                {statusDef && (
                  <div className="form-row">
                    <label>Turnos<input type="number" min={1} max={8} value={form.statusTurnos} onChange={(e) => setForm((f) => ({ ...f, statusTurnos: Number(e.target.value) }))} /></label>
                    <label>Dano/cura por turno<input type="number" min={0} max={999} value={form.statusDano} onChange={(e) => setForm((f) => ({ ...f, statusDano: Number(e.target.value) }))} /></label>
                  </div>
                )}
              </>
            )}
            <label>Descrição<input value={form.descricao} onChange={(e) => setForm((f) => ({ ...f, descricao: e.target.value }))} maxLength={200} placeholder="O que acontece ao usar?" /></label>
            <PublicToggle form={form} setForm={setForm} />
            <button type="submit">{editingId ? 'Salvar Alterações' : 'Registrar Golpe'}</button>
            {editingId && (
              <button type="button" className="ghost" onClick={() => { setEditingId(null); setError(''); setForm(EMPTY.skills); }}>Cancelar edição</button>
            )}
          </form>
        </section>
      )}

      <section className="panel">
        <h2>{readOnly ? 'Golpes do mundo' : 'Meus golpes'} ({items.length})</h2>
        <div className="registry-list">
          {items.map((s) => (
            <div className="registry-card" key={s.id}>
              <div>
                <strong>{s.nome}</strong>{' '}
                <span className="tag">{SKILL_TYPES[s.tipo]}</span>
                <span className="tag">{resumoPoder(s)}</span>
                <span className="tag">MP {s.custo}</span>
                <span className="tag">✦ {rotuloElemento(s.elemento || 'fisico')}</span>
                <span className="tag">Nv {s.nivel || 1}</span>
                {s.desbloqueado === false && <span className="tag">🔒 bloqueado</span>}
                {s.cooldown > 0 && <span className="tag">⏳ {s.cooldown}t</span>}
                {s.alvo && s.alvo !== 'unico' && (<span className="tag">◎ {ALVO_LABEL[s.alvo] || s.alvo}</span>)}
                {s.todos && <span className="tag">✦ Todos</span>}
                {s.afetaAliados && <span className="tag">✦ Aliados</span>}
                {s.buffTipo && <span className="tag">{s.buffTipo === 'fisico' ? '💪 Físico' : '🔮 Mágico'}</span>}
                {s.duracao && (s.tipo === 'buff' || s.tipo === 'defesa') && <span className="tag">{s.duracao}t</span>}
                {s.status && <span className="tag">{STATUS_DEFS[s.status.tipo]?.nome || s.status.tipo}</span>}
                {s.descricao && <span className="tag">📝 {s.descricao}</span>}
                {s.is_public && <span className="tag">🌍 público</span>}
                <span className="tag">por {s.creator_name}</span>
              </div>
              {s.creator_id === player.id && !readOnly && (
                <div className="registry-actions">
                  <button className="ghost" onClick={() => { setEditingId(s.id); setError(''); setForm(skillParaForm(s)); }}>Editar</button>
                  <button className="ghost danger" onClick={() => remove(s.id)}>Excluir</button>
                </div>
              )}
              {readOnly && (
                <div className="registry-actions">
                  <button className="ghost" onClick={() => onCopy(s)}>📋 Copiar para minhas criações</button>
                </div>
              )}
            </div>
          ))}
          {items.length === 0 && (
            <div className="registry-empty">
              {searchTerm
                ? <>Nenhum golpe encontrado para “{searchTerm}”.</>
                : scope === 'world'
                  ? <>O catálogo do mundo ainda não tem golpes. Publique uma criação sua marcando <strong>“Tornar público”</strong>.</>
                  : <>Você ainda não criou nenhum golpe. Use o formulário ao lado para começar.</>}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

function ConsumableRegistry({ player, items, scope, searchTerm, onChanged, setError, onCopy }) {
  const [form, setForm] = useState(consumivelParaForm());
  const [editingId, setEditingId] = useState(null);
  const readOnly = scope === 'world';
  const e = form.efeitos;
  const setEfeito = (campo, valor) =>
    setForm((f) => ({ ...f, efeitos: { ...f.efeitos, [campo]: valor } }));
  const setStatus = (campo, valor) =>
    setForm((f) => ({
      ...f,
      efeitos: {
        ...f.efeitos,
        status: campo === 'tipo' && !valor
          ? null
          : { tipo: '', turnos: 2, dano: 0, ...(f.efeitos.status || {}), [campo]: valor },
      },
    }));
  const toggleRemoveStatus = (id) => setEfeito('removeStatus',
    e.removeStatus.includes(id)
      ? e.removeStatus.filter((s) => s !== id)
      : [...e.removeStatus, id]);

  const save = async (ev) => {
    ev.preventDefault();
    if (!form.nome.trim()) return setError('Informe o nome do consumível.');
    setError('');
    try {
      const payload = {
        creatorId: player.id,
        nome: form.nome.trim(),
        tipo: form.tipo,
        emoji: form.emoji || CONSUMIVEL_TIPO_INFO[form.tipo]?.icon || '🧪',
        descricao: form.descricao,
        custo: Number(form.custo) || 0,
        efeitos: e,
        is_public: !!form.is_public,
      };
      if (editingId) await api.updateCustomConsumable(editingId, payload);
      else await api.createCustomConsumable(payload);
      setForm(consumivelParaForm());
      setEditingId(null);
      onChanged();
    } catch (err) {
      setError(err.message);
    }
  };

  const remove = async (id) => {
    try { await api.deleteCustomConsumable(id); onChanged(); }
    catch (err) { setError(err.message); }
  };

  return (
    <div className="registry-grid">
      {!readOnly && (
        <section className="panel">
          <h2>{editingId ? 'Editar receita' : 'Nova receita de comida, bebida ou poção'}</h2>
          <p className="muted" style={{ marginTop: 0 }}>
            Cadastre aqui e depois prepare na <strong>Taverna → Criar &amp; Preparar</strong>.
            Efeitos e custo são <strong>provisórios e configuráveis</strong>; usamos exatamente
            os efeitos já suportados pela Taverna e pelo combate (sem nova regra oficial).
          </p>
          <form onSubmit={save} className="stack">
            <div className="form-row">
              <label>Tipo
                <select value={form.tipo} onChange={(ev) => setForm((f) => ({ ...f, tipo: ev.target.value }))}>
                  {TIPOS_CONSUMIVEL.map((tipo) => (
                    <option key={tipo} value={tipo}>
                      {CONSUMIVEL_TIPO_INFO[tipo].icon} {CONSUMIVEL_TIPO_INFO[tipo].nome}
                    </option>
                  ))}
                </select>
              </label>
              <label>Emoji<input value={form.emoji} onChange={(ev) => setForm((f) => ({ ...f, emoji: ev.target.value }))} maxLength={8} /></label>
            </div>
            <label>Nome<input value={form.nome} onChange={(ev) => setForm((f) => ({ ...f, nome: ev.target.value }))} maxLength={60} placeholder="Ex.: Poção de Âmbar" /></label>
            <label>Descrição<textarea value={form.descricao} onChange={(ev) => setForm((f) => ({ ...f, descricao: ev.target.value }))} maxLength={500} rows={2} /></label>
            <label>Custo em bronze (provisório, 0 = sem custo)
              <input type="number" min={0} max={1000000} step={1} value={form.custo} onChange={(ev) => setForm((f) => ({ ...f, custo: Number(ev.target.value) || 0 }))} />
            </label>
            <div className="form-row">
              <label>Cura (HP)<input type="number" min={0} max={100000} value={e.cura || 0} onChange={(ev) => setEfeito('cura', Number(ev.target.value) || 0)} /></label>
              <label>Mana (MP)<input type="number" min={0} max={100000} value={e.mana || 0} onChange={(ev) => setEfeito('mana', Number(ev.target.value) || 0)} /></label>
            </div>
            <div className="form-row">
              <label>Buff dano físico (%)<input type="number" min={0} max={200} step={1} value={Math.round((e.buffFisico || 0) * 100)} onChange={(ev) => setEfeito('buffFisico', (Number(ev.target.value) || 0) / 100)} /></label>
              <label>Buff dano mágico (%)<input type="number" min={0} max={200} step={1} value={Math.round((e.buffMagico || 0) * 100)} onChange={(ev) => setEfeito('buffMagico', (Number(ev.target.value) || 0) / 100)} /></label>
              <label>Duração dos buffs (turnos)<input type="number" min={1} max={30} value={e.buffTurns || 3} onChange={(ev) => setEfeito('buffTurns', Number(ev.target.value) || 3)} /></label>
            </div>
            <div className="form-row">
              <label>Status em si
                <select value={e.status?.tipo || ''} onChange={(ev) => setStatus('tipo', ev.target.value)}>
                  <option value="">— Nenhum —</option>
                  {STATUS_KEYS.map((k) => (
                    <option key={k} value={k}>{STATUS_DEFS[k].icon} {STATUS_DEFS[k].nome}</option>
                  ))}
                </select>
              </label>
              {e.status?.tipo && (
                <>
                  <label>Turnos do status<input type="number" min={1} max={30} value={e.status.turnos ?? 2} onChange={(ev) => setStatus('turnos', Number(ev.target.value) || 1)} /></label>
                  <label>Dano/cura por turno<input type="number" min={0} max={10000} value={e.status.dano ?? 0} onChange={(ev) => setStatus('dano', Number(ev.target.value) || 0)} /></label>
                </>
              )}
            </div>
            <label>Remove status (selecione os que deseja limpar ao consumir)
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 4 }}>
                {STATUS_KEYS.map((k) => (
                  <label key={k} style={{ fontWeight: 'normal', fontSize: '0.85em' }}>
                    <input type="checkbox" checked={e.removeStatus.includes(k)} onChange={() => toggleRemoveStatus(k)} />{' '}
                    {STATUS_DEFS[k].icon} {STATUS_DEFS[k].nome}
                  </label>
                ))}
              </div>
            </label>
            <div className="form-row">
              <label style={{ alignSelf: 'end' }}>
                <input type="checkbox" checked={!!e.drunk} onChange={(ev) => setEfeito('drunk', ev.target.checked)} /> Embriaga (+1 FOR, −1 DEX/REF)
              </label>
              {e.drunk && (
                <label>Turnos de embriaguez<input type="number" min={1} max={30} value={e.drunkTurns || 3} onChange={(ev) => setEfeito('drunkTurns', Number(ev.target.value) || 3)} /></label>
              )}
            </div>
            <label><input type="checkbox" checked={!!form.is_public} onChange={(ev) => setForm((f) => ({ ...f, is_public: ev.target.checked }))} /> Tornar público (aparece no catálogo do mundo e na Taverna de todos)</label>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="submit" className="primary">{editingId ? 'Salvar alterações' : 'Criar receita'}</button>
              {editingId && (
                <button type="button" className="ghost" onClick={() => { setEditingId(null); setError(''); setForm(consumivelParaForm()); }}>Cancelar edição</button>
              )}
            </div>
          </form>
        </section>
      )}

      <section className="panel">
        <h2>{readOnly ? 'Receitas do mundo' : 'Minhas receitas'} ({items.length})</h2>
        <div className="registry-list">
          {items.map((it) => {
            const resumo = efeitosConsumivelDescricao(it.efeitos);
            return (
              <div className="registry-card" key={it.id}>
                <div>
                  <strong>{it.emoji || CONSUMIVEL_TIPO_INFO[it.tipo]?.icon || '🧪'} {it.nome}</strong>{' '}
                  <span className="tag">{CONSUMIVEL_TIPO_INFO[it.tipo]?.nome || it.tipo}</span>
                  <span className="tag">{Number(it.custo || 0) === 0 ? 'sem custo' : `${it.custo} bronze`}</span>
                  {it.is_public && <span className="tag">🌍 público</span>}
                  <span className="tag">por {it.creator_name}</span>
                  {resumo.length ? <p className="muted">{resumo.join(' · ')}</p> : <p className="muted">sem efeitos</p>}
                  {it.descricao && <p className="muted">{it.descricao}</p>}
                </div>
                {it.creator_id === player.id && !readOnly && (
                  <div className="registry-actions">
                    <button className="ghost" onClick={() => { setEditingId(it.id); setForm(consumivelParaForm(it)); }}>Editar</button>
                    <button className="ghost danger" onClick={() => remove(it.id)}>Excluir</button>
                  </div>
                )}
                {readOnly && (
                  <div className="registry-actions">
                    <button className="ghost" onClick={() => onCopy(it)}>📋 Copiar para minhas criações</button>
                  </div>
                )}
              </div>
            );
          })}
          {items.length === 0 && (
            <div className="registry-empty">
              {searchTerm
                ? <>Nenhuma receita encontrada para “{searchTerm}”.</>
                : scope === 'world'
                  ? <>O catálogo do mundo ainda não tem receitas. Publique uma criação sua marcando <strong>“Tornar público”</strong>.</>
                  : <>Você ainda não criou nenhuma receita. Use o formulário ao lado para começar.</>}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}