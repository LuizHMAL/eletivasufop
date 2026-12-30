import { useEffect, useState, useMemo, useCallback } from 'react';
import axios from 'axios';
import styles from './MateriasTable.module.css';
import type { CodigoGrade } from '../types/materia';
import { BUILTIN_GRADES, getBuiltInGradeMeta, ICEA_COURSES } from '../utils/iceaGrades';

export interface Materia {
  codigo: string;
  nome: string;
  obrigatoria: boolean;
  prerequisitos: string[];
}

interface MateriasResponse {
  materias: Materia[];
}

export interface MateriasTableProps {
  grade?: CodigoGrade;
  onMudarGrade?: (novaGrade: CodigoGrade) => void;
  materiasOverride?: Materia[];
}

export type TipoFiltro = 'todas' | 'obrigatorias' | 'eletivas';
export type CampoOrdenacao = 'codigo' | 'nome' | 'obrigatoria';

const API_BASE_URL = import.meta.env.VITE_API_URL || '';

function normalizarTexto(str: string): string {
  return str
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function MateriasTable({ grade = '2024_1', onMudarGrade, materiasOverride }: MateriasTableProps) {
  const [materias, setMaterias] = useState<Materia[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Estados de filtro e ordenação
  const [filtroTipo, setFiltroTipo] = useState<TipoFiltro>('todas');
  const [busca, setBusca] = useState('');
  const [campoOrdenacao, setCampoOrdenacao] = useState<CampoOrdenacao>('codigo');
  const [ordemAscendente, setOrdemAscendente] = useState(true);

  // Modal de detalhes
  const [materiaSelecionada, setMateriaSelecionada] = useState<Materia | null>(null);

  // Carregar dados da API
  const carregarMaterias = useCallback(async () => {
    if (materiasOverride) {
      setMaterias(materiasOverride);
      setLoading(false);
      setError(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const response = await axios.get<MateriasResponse>(`${API_BASE_URL}/materias`, {
        params: { grade }
      });
      setMaterias(response.data.materias || []);
    } catch (err) {
      console.error('Erro ao buscar matérias:', err);
      // Tenta rota alternativa caso a primeira falhe
      try {
        const fallbackResponse = await axios.get<MateriasResponse>(`${API_BASE_URL}/materias/todas`, {
          params: { grade }
        });
        setMaterias(fallbackResponse.data.materias || []);
      } catch (fallbackErr) {
        console.error('Falha também no endpoint /materias/todas:', fallbackErr);
        setError('Não foi possível carregar as disciplinas. Tente recarregar a página.');
      }
    } finally {
      setLoading(false);
    }
  }, [grade, materiasOverride]);

  useEffect(() => {
    carregarMaterias();
  }, [carregarMaterias]);

  // Contadores
  const contadores = useMemo(() => {
    const total = materias.length;
    const obrigatorias = materias.filter((m) => m.obrigatoria).length;
    const eletivas = total - obrigatorias;
    return { total, obrigatorias, eletivas };
  }, [materias]);

  // Mapa rápido de matérias por código para resolver nomes de pré-requisitos
  const mapaMaterias = useMemo(() => {
    const mapa = new Map<string, Materia>();
    materias.forEach((m) => mapa.set(m.codigo, m));
    return mapa;
  }, [materias]);

  // Filtragem e ordenação
  const materiasFiltradas = useMemo(() => {
    let lista = [...materias];

    // Filtro por tipo
    if (filtroTipo === 'obrigatorias') {
      lista = lista.filter((m) => m.obrigatoria);
    } else if (filtroTipo === 'eletivas') {
      lista = lista.filter((m) => !m.obrigatoria);
    }

    // Busca textual
    if (busca.trim()) {
      const termoNormalizado = normalizarTexto(busca.trim());
      lista = lista.filter((m) => {
        const codigoNorm = normalizarTexto(m.codigo);
        const nomeNorm = normalizarTexto(m.nome);
        const prereqNorm = m.prerequisitos.some((pr) => normalizarTexto(pr).includes(termoNormalizado));
        return codigoNorm.includes(termoNormalizado) || nomeNorm.includes(termoNormalizado) || prereqNorm;
      });
    }

    // Ordenação
    lista.sort((a, b) => {
      let resultado = 0;
      if (campoOrdenacao === 'codigo') {
        resultado = a.codigo.localeCompare(b.codigo);
      } else if (campoOrdenacao === 'nome') {
        resultado = a.nome.localeCompare(b.nome);
      } else if (campoOrdenacao === 'obrigatoria') {
        resultado = Number(b.obrigatoria) - Number(a.obrigatoria);
      }
      return ordemAscendente ? resultado : -resultado;
    });

    return lista;
  }, [materias, filtroTipo, busca, campoOrdenacao, ordemAscendente]);

  const alternarOrdenacao = (campo: CampoOrdenacao) => {
    if (campoOrdenacao === campo) {
      setOrdemAscendente(!ordemAscendente);
    } else {
      setCampoOrdenacao(campo);
      setOrdemAscendente(true);
    }
  };

  // Atalho para fechar modal com tecla ESC
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMateriaSelecionada(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  return (
    <div className={styles.wrapper}>
      {/* Cabeçalho */}
      <header className={styles.header}>
        <div className={styles.titleRow}>
          <div>
            <h1 className={styles.mainTitle}>Grade Curricular de Matérias</h1>
            <p className={styles.subtitle}>
              {materiasOverride
                ? 'Grade Importada via PDF — UFOP'
                : (() => {
                    const meta = getBuiltInGradeMeta(grade);
                    return meta
                      ? `${meta.cursoNome} — UFOP · ${meta.campus} (${meta.curriculoLabel})`
                      : 'Campus João Monlevade (ICEA) — UFOP';
                  })()}
            </p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
            {onMudarGrade && !materiasOverride && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                <span style={{ fontSize: '0.85rem', color: 'var(--ufop-text-muted)', fontWeight: 700 }}>Curso / Currículo:</span>
                <select
                  value={grade}
                  onChange={(e) => onMudarGrade(e.target.value as CodigoGrade)}
                  style={{
                    backgroundColor: 'var(--ufop-surface)',
                    color: 'var(--ufop-text)',
                    border: '1px solid var(--ufop-outline-soft)',
                    borderRadius: '6px',
                    padding: '0.35rem 0.65rem',
                    fontSize: '0.85rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                  aria-label="Selecionar Grade"
                >
                  {ICEA_COURSES.map((course) => (
                    <optgroup key={course.key} label={course.label}>
                      {BUILTIN_GRADES.filter((g) => g.cursoKey === course.key).map((g) => (
                        <option key={g.id} value={g.id}>
                          {course.label} — {g.curriculoLabel}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </div>
            )}

            <div className={styles.statsBar}>
              <span className={styles.statBadge}>
                Total de Disciplinas: {contadores.total}
              </span>
              <span className={styles.statBadge}>
                Obrigatórias: {contadores.obrigatorias}
              </span>
              <span className={styles.statBadge}>
                Eletivas: {contadores.eletivas}
              </span>
            </div>
          </div>
        </div>
      </header>

      {/* Card da Tabela */}
      <div className={styles.card}>
        {/* Barra de Filtros e Busca */}
        <div className={styles.controlsBar}>
          {/* Campo de Busca */}
          <div className={styles.searchContainer}>
            <svg
              className={styles.searchIcon}
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
            <input
              type="text"
              placeholder="Buscar por código ou nome (ex: CSI101, Cálculo)..."
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              className={styles.searchInput}
              aria-label="Buscar matéria por código ou nome"
            />
            {busca && (
              <button
                type="button"
                onClick={() => setBusca('')}
                className={styles.clearButton}
                aria-label="Limpar busca"
              >
                ×
              </button>
            )}
          </div>

          {/* Abas de Filtro */}
          <div className={styles.filterTabs} role="tablist" aria-label="Filtro de matérias">
            <button
              type="button"
              role="tab"
              aria-selected={filtroTipo === 'todas'}
              onClick={() => setFiltroTipo('todas')}
              className={`${styles.tabButton} ${filtroTipo === 'todas' ? styles.tabActive : ''}`}
            >
              Todas
              <span className={styles.tabBadge}>{contadores.total}</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={filtroTipo === 'obrigatorias'}
              onClick={() => setFiltroTipo('obrigatorias')}
              className={`${styles.tabButton} ${filtroTipo === 'obrigatorias' ? styles.tabActive : ''}`}
            >
              Obrigatórias
              <span className={styles.tabBadge}>{contadores.obrigatorias}</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={filtroTipo === 'eletivas'}
              onClick={() => setFiltroTipo('eletivas')}
              className={`${styles.tabButton} ${filtroTipo === 'eletivas' ? styles.tabActive : ''}`}
            >
              Eletivas
              <span className={styles.tabBadge}>{contadores.eletivas}</span>
            </button>
          </div>
        </div>

        {/* Estado de Carregamento */}
        {loading && (
          <div className={styles.centeredState}>
            <div className={styles.spinner} role="status" aria-label="Carregando..."></div>
            <p>Carregando disciplinas da API...</p>
          </div>
        )}

        {/* Estado de Erro */}
        {error && !loading && (
          <div className={styles.errorState}>
            <p><strong>Erro de Conexão:</strong> {error}</p>
            <button type="button" onClick={carregarMaterias} className={styles.retryBtn}>
              Tentar Novamente
            </button>
          </div>
        )}

        {/* Conteúdo da Tabela */}
        {!loading && !error && (
          <>
            {materiasFiltradas.length === 0 ? (
              <div className={styles.centeredState}>
                <p>Nenhuma disciplina encontrada para os critérios selecionados.</p>
                {busca && (
                  <button
                    type="button"
                    onClick={() => setBusca('')}
                    className={styles.viewBtn}
                  >
                    Limpar pesquisa
                  </button>
                )}
              </div>
            ) : (
              <>
                <div className={styles.tableContainer}>
                  <table className={styles.table}>
                    <thead>
                      <tr>
                        <th
                          onClick={() => alternarOrdenacao('codigo')}
                          className={styles.thSortable}
                          title="Clique para ordenar por código"
                        >
                          Código {campoOrdenacao === 'codigo' ? (ordemAscendente ? '▲' : '▼') : ''}
                        </th>
                        <th
                          onClick={() => alternarOrdenacao('nome')}
                          className={styles.thSortable}
                          title="Clique para ordenar por nome"
                        >
                          Nome da Disciplina {campoOrdenacao === 'nome' ? (ordemAscendente ? '▲' : '▼') : ''}
                        </th>
                        <th
                          onClick={() => alternarOrdenacao('obrigatoria')}
                          className={styles.thSortable}
                          title="Clique para ordenar por tipo"
                        >
                          Tipo {campoOrdenacao === 'obrigatoria' ? (ordemAscendente ? '▲' : '▼') : ''}
                        </th>
                        <th>Pré-requisitos</th>
                        <th style={{ textAlign: 'center' }}>Ações</th>
                      </tr>
                    </thead>

                    <tbody>
                      {materiasFiltradas.map((m) => (
                        <tr
                          key={m.codigo}
                          className={styles.tableRow}
                          onClick={() => setMateriaSelecionada(m)}
                        >
                          <td>
                            <span className={styles.codigoBadge}>{m.codigo}</span>
                          </td>
                          <td>
                            <span className={styles.materiaNome}>{m.nome}</span>
                          </td>
                          <td>
                            {m.obrigatoria ? (
                              <span className={styles.badgeObrigatoria}>Obrigatória</span>
                            ) : (
                              <span className={styles.badgeEletiva}>Eletiva</span>
                            )}
                          </td>
                          <td>
                            {m.prerequisitos && m.prerequisitos.length > 0 ? (
                              <div className={styles.prereqList}>
                                {m.prerequisitos.map((pr) => {
                                  const matPr = mapaMaterias.get(pr);
                                  return (
                                    <span
                                      key={pr}
                                      className={styles.prereqTag}
                                      title={matPr ? `${pr} - ${matPr.nome}` : pr}
                                    >
                                      {pr}
                                    </span>
                                  );
                                })}
                              </div>
                            ) : (
                              <span className={styles.emptyPrereq}>Nenhum</span>
                            )}
                          </td>
                          <td style={{ textAlign: 'center' }}>
                            <button
                              type="button"
                              className={styles.viewBtn}
                              onClick={(e) => {
                                e.stopPropagation();
                                setMateriaSelecionada(m);
                              }}
                            >
                              Detalhes
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Lista em Cards para Dispositivos Móveis */}
                <div className={styles.mobileCatalogList}>
                  {materiasFiltradas.map((m) => (
                    <div
                      key={m.codigo}
                      className={styles.mobileCatalogCard}
                      onClick={() => setMateriaSelecionada(m)}
                    >
                      <div className={styles.mobileCatalogTop}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                          <span className={styles.codigoBadge}>{m.codigo}</span>
                          {m.obrigatoria ? (
                            <span className={styles.badgeObrigatoria}>Obrigatória</span>
                          ) : (
                            <span className={styles.badgeEletiva}>Eletiva</span>
                          )}
                        </div>
                        <button
                          type="button"
                          className={styles.viewBtn}
                          onClick={(e) => {
                            e.stopPropagation();
                            setMateriaSelecionada(m);
                          }}
                        >
                          Detalhes
                        </button>
                      </div>

                      <div className={styles.mobileCatalogName}>{m.nome}</div>

                      {m.prerequisitos && m.prerequisitos.length > 0 && (
                        <div className={styles.mobilePrereqs}>
                          {m.prerequisitos.map((pr) => {
                            const matPr = mapaMaterias.get(pr);
                            return (
                              <span
                                key={pr}
                                className={styles.prereqTag}
                                title={matPr ? `${pr} - ${matPr.nome}` : pr}
                              >
                                {pr}
                              </span>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </>
            )}

            {/* Rodapé da tabela */}
            <div className={styles.tableFooter}>
              <span>
                Exibindo <strong>{materiasFiltradas.length}</strong> de <strong>{contadores.total}</strong> disciplinas
              </span>
              <span>Dica: clique em uma linha para ver detalhes completos</span>
            </div>
          </>
        )}
      </div>

      {/* Modal de Detalhes da Matéria */}
      {materiaSelecionada && (
        <div
          className={styles.modalOverlay}
          onClick={() => setMateriaSelecionada(null)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-title"
        >
          <div className={styles.modalContent} onClick={(e) => e.stopPropagation()}>
            <div className={styles.modalHeader}>
              <h2 id="modal-title" className={styles.modalTitle}>
                <span className={styles.codigoBadge}>{materiaSelecionada.codigo}</span>
                {materiaSelecionada.nome}
              </h2>
              <button
                type="button"
                className={styles.modalCloseBtn}
                onClick={() => setMateriaSelecionada(null)}
                aria-label="Fechar modal"
              >
                ×
              </button>
            </div>

            <div className={styles.modalBody}>
              <div className={styles.detailRow}>
                <span className={styles.detailLabel}>Classificação:</span>
                <span className={styles.detailValue}>
                  {materiaSelecionada.obrigatoria ? (
                    <span className={styles.badgeObrigatoria}>Disciplina Obrigatória</span>
                  ) : (
                    <span className={styles.badgeEletiva}>Disciplina Eletiva</span>
                  )}
                </span>
              </div>

              <div className={styles.detailRow}>
                <span className={styles.detailLabel}>Pré-requisitos ({materiaSelecionada.prerequisitos.length}):</span>
                {materiaSelecionada.prerequisitos.length > 0 ? (
                  <div className={styles.prereqList} style={{ marginTop: '0.25rem' }}>
                    {materiaSelecionada.prerequisitos.map((pr) => {
                      const mat = mapaMaterias.get(pr);
                      return (
                        <span
                          key={pr}
                          className={styles.prereqTag}
                          style={{ fontSize: '0.85rem', padding: '0.3rem 0.6rem' }}
                        >
                          <strong>{pr}</strong> {mat ? `— ${mat.nome}` : ''}
                        </span>
                      );
                    })}
                  </div>
                ) : (
                  <span className={styles.emptyPrereq}>Esta disciplina não possui pré-requisitos cadastrados.</span>
                )}
              </div>
            </div>

            <div className={styles.modalFooter}>
              <button
                type="button"
                className={styles.modalPrimaryBtn}
                onClick={() => setMateriaSelecionada(null)}
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
export default MateriasTable;

