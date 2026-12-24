import { useMemo, useState } from 'react';
import {
  COMBINACOES_ELEMENTAIS,
  ENCHANTMENT_CATEGORIES,
  ENCHANTMENT_ELEMENTS,
  ENCHANTMENT_STATUS,
  FABRICATION_PROFILES,
} from '../game/enchantments.js';

const card = {
  border: '1px solid var(--border, #3a2e54)',
  borderRadius: 8,
  padding: 12,
  background: 'var(--panel, #241a3a)',
};

const tag = {
  display: 'inline-block',
  fontSize: '0.78em',
  padding: '2px 7px',
  borderRadius: 999,
  border: '1px solid var(--border, #4a3c68)',
  margin: '0 4px 4px 0',
};

const STATUS_LABEL = {
  aprovado: '✅ Aprovado',
  provisorio: '⏳ Provisório',
  sugestao: '💡 Sugestão nova',
};

function elementosDe(item) {
  return [item.elementoPrincipal, ...(item.elementosSecundarios || [])].filter(Boolean);
}

export default function Encantamentos({ onBack }) {
  const [busca, setBusca] = useState('');
  const [categoria, setCategoria] = useState('todas');
  const [status, setStatus] = useState('todos');
  const [elemento, setElemento] = useState('todos');
  const [aberto, setAberto] = useState(null);

  const resultados = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    return COMBINACOES_ELEMENTAIS.filter((item) => {
      if (categoria !== 'todas' && item.categoria !== categoria) return false;
      if (status !== 'todos' && item.estadoAprovacao !== status) return false;
      if (elemento !== 'todos' && !elementosDe(item).includes(elemento)) return false;
      if (!termo) return true;
      return [item.id, item.nome, item.descricao, ...elementosDe(item), ...(item.efeitosPositivos || [])]
        .join(' ')
        .toLowerCase()
        .includes(termo);
    });
  }, [busca, categoria, status, elemento]);

  const limpar = () => {
    setBusca('');
    setCategoria('todas');
    setStatus('todos');
    setElemento('todos');
  };

  return (
    <div className="page">
      <header className="topbar">
        <h1>✨ Encantamentos e Combinações Elementais</h1>
        <button className="ghost" onClick={onBack}>← Voltar</button>
      </header>

      <div className="content">
        <p className="subtitle">
          Catálogo configurável de afinidades únicas (1 espaço), combinações duplas (2) e triplas (3),
          limitadas aos 18 elementos do mundo. Todos os registros abaixo são <strong>provisórios</strong>:
          efeitos, nomes, receitas, percentuais e custos não são definitivos e não são aplicados automaticamente
          no combate. A magia Dor segue suas regras de lore já aprovadas.
        </p>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 14 }}>
          <button type="button" onClick={limpar}>Limpar filtros</button>
          <button type="button" className="ghost" onClick={() => setCategoria('unica')}>Única</button>
          <button type="button" className="ghost" onClick={() => setCategoria('dupla')}>Dupla</button>
          <button type="button" className="ghost" onClick={() => setCategoria('tripla')}>Tripla</button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 8, marginBottom: 16 }}>
          <input
            type="search"
            placeholder="Buscar por nome, ID, elemento ou efeito..."
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            aria-label="Buscar encantamento"
          />
          <select value={categoria} onChange={(e) => setCategoria(e.target.value)} aria-label="Filtrar por categoria">
            <option value="todas">Todas as categorias</option>
            {Object.values(ENCHANTMENT_CATEGORIES).map((c) => (
              <option key={c.id} value={c.id}>{c.nome}</option>
            ))}
          </select>
          <select value={elemento} onChange={(e) => setElemento(e.target.value)} aria-label="Filtrar por elemento">
            <option value="todos">Todos os elementos</option>
            {ENCHANTMENT_ELEMENTS.map((el) => <option key={el} value={el}>{el}</option>)}
          </select>
          <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filtrar por status">
            <option value="todos">Qualquer status</option>
            {Object.values(ENCHANTMENT_STATUS).map((s) => (
              <option key={s.id} value={s.id}>{s.nome}</option>
            ))}
          </select>
        </div>

        <p className="muted" style={{ marginBottom: 12 }}>
          {resultados.length} de {COMBINACOES_ELEMENTAIS.length} encantamentos ·
          Máximo de 3 elementos por combinação · Obtenção: fabricação (comum/especializada), pergaminhos,
          exploração, baús, bibliotecas, chefes, eventos, comerciantes e equipamentos encontrados.
        </p>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 12 }}>
          {resultados.map((item) => {
            const isOpen = aberto === item.id;
            return (
              <article key={item.id} style={card}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'baseline' }}>
                  <strong>{item.nome}</strong>
                  <small className="muted">{item.id}</small>
                </div>
                <div style={{ margin: '8px 0' }}>
                  <span style={tag}>{STATUS_LABEL[item.estadoAprovacao] || item.estadoAprovacao}</span>
                  <span style={tag}>{ENCHANTMENT_CATEGORIES[item.categoria]?.nome || item.categoria}</span>
                  <span style={tag}>{item.espacosOcupados} espaço(s)</span>
                </div>
                <div style={{ marginBottom: 8 }}>
                  {elementosDe(item).map((el, i) => (
                    <span key={`${el}-${i}`} style={{ ...tag, borderColor: '#8b5fbf' }}>
                      {i === 0 ? '◆ ' : '+ '}{el}
                    </span>
                  ))}
                </div>
                <p style={{ margin: '0 0 8px', fontSize: '0.9em' }}>{item.descricao}</p>
                <button type="button" className="ghost" onClick={() => setAberto(isOpen ? null : item.id)}>
                  {isOpen ? 'Ocultar detalhes' : 'Ver detalhes'}
                </button>

                {isOpen ? (
                  <div style={{ marginTop: 10, borderTop: '1px solid var(--border, #3a2e54)', paddingTop: 10, fontSize: '0.86em' }}>
                    <div><strong>Equipamentos:</strong> {(item.equipamentosCompativeis || []).join(', ') || 'configurável'}</div>
                    {item.efeitosPositivos?.length ? (
                      <div style={{ marginTop: 6 }}>
                        <strong>Efeitos positivos:</strong>
                        <ul style={{ margin: '4px 0', paddingLeft: 18 }}>
                          {item.efeitosPositivos.map((t, i) => <li key={`p-${i}`}>{t}</li>)}
                        </ul>
                      </div>
                    ) : null}
                    {item.efeitosNegativos?.length ? (
                      <div style={{ marginTop: 6 }}>
                        <strong>Efeitos negativos / contrapartidas:</strong>
                        <ul style={{ margin: '4px 0', paddingLeft: 18 }}>
                          {item.efeitosNegativos.map((t, i) => <li key={`n-${i}`}>{t}</li>)}
                        </ul>
                      </div>
                    ) : null}
                    {item.condicoesAtivacao?.itens?.length ? (
                      <div style={{ marginTop: 6 }}>
                        <strong>Condições ({item.condicoesAtivacao.operador}):</strong> {item.condicoesAtivacao.itens.join(' / ')}
                      </div>
                    ) : null}
                    {item.requisitos?.length ? (
                      <div style={{ marginTop: 6 }}><strong>Requisitos:</strong> {item.requisitos.join(' ')}</div>
                    ) : null}
                    {item.limitacoes?.length ? (
                      <div style={{ marginTop: 6 }}><strong>Limitações:</strong> {item.limitacoes.join(' ')}</div>
                    ) : null}
                    <div style={{ marginTop: 6 }}>
                      <strong>Profissão:</strong> {(item.profissaoNecessaria || []).join(' / ') || 'configurável'}
                    </div>
                    <div style={{ marginTop: 6 }}>
                      <strong>Fabricação:</strong> {item.receitaFabricacao?.observacao || 'Configurável'}
                      {item.riscosFabricacao?.niveisAltosPodemFalhar
                        ? ' Níveis altos podem falhar (sem destruição automática do equipamento).'
                        : ''}
                    </div>
                    <div style={{ marginTop: 6 }}>
                      <strong>Perfis:</strong> {Object.values(FABRICATION_PROFILES).map((p) => p.nome).join(' / ')}
                    </div>
                    <div style={{ marginTop: 6 }}>
                      <strong>Obtenção:</strong> {(item.metodosObtencao || []).join('; ')}
                    </div>
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      </div>
    </div>
  );
}
