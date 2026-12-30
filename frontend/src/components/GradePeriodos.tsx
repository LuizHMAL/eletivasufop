import React, { useMemo } from 'react';
import type {
  Materia,
  MateriaStatus,
  CodigoGrade,
  GradeCustomizada,
} from '../types/materia';
import { expandPrerequisites, removeDependentSubjects } from '../utils/materiaGraph';
import {
  BUILTIN_GRADES,
  getBuiltInGradeMeta,
  ICEA_COURSES,
} from '../utils/iceaGrades';
import styles from './GradePeriodos.module.css';

interface GradePeriodosProps {
  materiasStatusMap: Map<string, MateriaStatus>;
  materiasMap: Map<string, Materia>;
  cursadas: Set<string>;
  planejadas?: Set<string>;
  onToggleMateria: (novoSet: Set<string>) => void;
  onTogglePlanejada?: (codigo: string) => void;
  onSelectMateriaDetalhes?: (materia: MateriaStatus) => void;
  grade?: CodigoGrade;
  customGrades?: GradeCustomizada[];
  onMudarGrade?: (novaGrade: CodigoGrade) => void;
  onImportarPdf?: () => void;
}

export const GradePeriodos: React.FC<GradePeriodosProps> = ({
  materiasStatusMap,
  materiasMap,
  cursadas,
  planejadas,
  onToggleMateria,
  onTogglePlanejada,
  onSelectMateriaDetalhes,
  grade = '2024_1',
  customGrades = [],
  onMudarGrade,
  onImportarPdf,
}) => {
  const [modoClique, setModoClique] = React.useState<'cursada' | 'planejar'>('cursada');
  const { colunasPeriodos, periodosList } = useMemo(() => {
    const colunas: Record<number, MateriaStatus[]> = {};
    let maxPeriodo = 10;

    materiasStatusMap.forEach((m) => {
      if (m.obrigatoria && m.periodo && m.periodo >= 1) {
        if (!colunas[m.periodo]) colunas[m.periodo] = [];
        colunas[m.periodo].push(m);
        if (m.periodo > maxPeriodo) maxPeriodo = m.periodo;
      }
    });

    const keys = Object.keys(colunas).map(Number);
    const highest = keys.length > 0 ? Math.max(...keys) : 10;
    const totalCols = Math.max(highest, 8);
    const list: number[] = [];
    for (let p = 1; p <= totalCols; p++) {
      if (!colunas[p]) colunas[p] = [];
      colunas[p].sort((a, b) => a.codigo.localeCompare(b.codigo));
      list.push(p);
    }

    return { colunasPeriodos: colunas, periodosList: list };
  }, [materiasStatusMap]);

  const handleCardClick = (materia: MateriaStatus) => {
    const isCursada = cursadas.has(materia.codigo);

    if (modoClique === 'planejar' && onTogglePlanejada) {
      if (isCursada) {
        // Permite trocar direto de cursada para planejada sem perder o fluxo
        const atualizado = removeDependentSubjects(materia.codigo, cursadas, materiasMap);
        onToggleMateria(atualizado);
      }
      onTogglePlanejada(materia.codigo);
      if (onSelectMateriaDetalhes) {
        onSelectMateriaDetalhes(materia);
      }
      return;
    }

    if (!isCursada) {
      const novoSet = new Set(cursadas);
      novoSet.add(materia.codigo);
      const expandido = expandPrerequisites(novoSet, materiasMap);
      onToggleMateria(expandido);
    } else {
      const atualizado = removeDependentSubjects(materia.codigo, cursadas, materiasMap);
      onToggleMateria(atualizado);
    }

    if (onSelectMateriaDetalhes) {
      onSelectMateriaDetalhes(materia);
    }
  };

  const marcarPeriodo = (maxPeriodo: number) => {
    const codigosParaMarcar = new Set(cursadas);
    materiasStatusMap.forEach((m) => {
      if (m.obrigatoria && m.periodo && m.periodo <= maxPeriodo) {
        codigosParaMarcar.add(m.codigo);
      }
    });
    const expandido = expandPrerequisites(codigosParaMarcar, materiasMap);
    onToggleMateria(expandido);
  };

  const limparObrigatorias = () => {
    const novoSet = new Set<string>();
    cursadas.forEach((codigo) => {
      const mat = materiasMap.get(codigo);
      if (mat && !mat.obrigatoria) {
        novoSet.add(codigo);
      }
    });
    onToggleMateria(novoSet);
  };

  const totalObrigatorias = useMemo(() => {
    let count = 0;
    materiasMap.forEach((m) => {
      if (m.obrigatoria) count++;
    });
    return count || 1;
  }, [materiasMap]);

  const cursadasObrigatorias = useMemo(() => {
    return Array.from(cursadas).filter((c) => materiasMap.get(c)?.obrigatoria).length;
  }, [cursadas, materiasMap]);

  const [periodoFiltro, setPeriodoFiltro] = React.useState<number | 'todos'>('todos');

  const renderCard = (materia: MateriaStatus) => {
    const isCursada = materia.status === 'cursada';
    const isPlanejada = !isCursada && Boolean(planejadas?.has(materia.codigo));
    const isDisponivel = materia.status === 'disponivel';

    let cardClass = styles.cardBloqueada;
    if (isCursada) cardClass = styles.cardCursada;
    else if (isPlanejada) cardClass = styles.cardPlanejada;
    else if (isDisponivel) cardClass = styles.cardDisponivel;

    const prereqsTitle =
      materia.prerequisitos.length > 0
        ? `Pré-requisitos: ${materia.prerequisitos.join(', ')}`
        : 'Sem pré-requisitos';

    return (
      <div
        key={materia.codigo}
        className={`${styles.materiaCard} ${cardClass}`}
        onClick={() => handleCardClick(materia)}
        onContextMenu={(e) => {
          if (onSelectMateriaDetalhes) {
            e.preventDefault();
            onSelectMateriaDetalhes(materia);
          }
        }}
        title={`${materia.codigo} - ${materia.nome}\n${prereqsTitle}`}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleCardClick(materia);
          }
        }}
      >
        {!isCursada && onTogglePlanejada && (
          <button
            type="button"
            className={`${styles.planQuickBtn} ${isPlanejada ? styles.planQuickBtnActive : ''}`}
            onClick={(e) => {
              e.stopPropagation();
              onTogglePlanejada(materia.codigo);
            }}
            aria-label={isPlanejada ? `Remover ${materia.codigo} do planejamento` : `Planejar ${materia.codigo} para o próximo semestre`}
            title={isPlanejada ? 'Remover do planejamento' : 'Planejar para o próximo semestre'}
          >
            {isPlanejada ? '★' : '☆'}
          </button>
        )}
        {onSelectMateriaDetalhes && (
          <button
            type="button"
            className={styles.infoBtn}
            onClick={(e) => {
              e.stopPropagation();
              onSelectMateriaDetalhes(materia);
            }}
            aria-label={`Detalhes de ${materia.codigo}`}
            title="Inspecionar e planejar disciplina"
          >
            i
          </button>
        )}
        <div className={styles.cardCodigo}>
          {isCursada && <span className={styles.checkIcon}>✓</span>}
          {isPlanejada && <span className={styles.planIcon}>★</span>}
          <span>{materia.codigo}</span>
        </div>
        <div className={styles.cardNome}>{materia.nome}</div>
      </div>
    );
  };

  const builtInMeta = getBuiltInGradeMeta(grade);
  const activeCourseKey: 'ec' | 'enp' | 'ee' | 'si' | 'ia' | 'custom' = builtInMeta
    ? builtInMeta.cursoKey
    : customGrades.some((c) => c.id === grade)
      ? 'custom'
      : 'ec';

  const curriculosDoCurso =
    activeCourseKey === 'custom'
      ? []
      : BUILTIN_GRADES.filter((g) => g.cursoKey === activeCourseKey);

  const handleCourseChange = (newCourseKey: string) => {
    if (!onMudarGrade) return;
    if (newCourseKey === 'custom' && customGrades.length > 0) {
      onMudarGrade(customGrades[0].id);
      return;
    }
    const found = ICEA_COURSES.find((c) => c.key === newCourseKey);
    if (found) {
      onMudarGrade(found.defaultGradeId);
    }
  };

  return (
    <div className={styles.gradeContainer}>
      {/* Barra de Topo */}
      <div className={styles.topBar}>
        <div className={styles.courseSelectorWrapper}>
          {onMudarGrade && (
            <>
              <div className={styles.gradeSelectorWrapper}>
                <label htmlFor="courseSelectGradePeriodos" className={styles.gradeLabel}>
                  Curso:
                </label>
                <select
                  id="courseSelectGradePeriodos"
                  className={styles.gradeSelect}
                  value={activeCourseKey}
                  onChange={(e) => handleCourseChange(e.target.value)}
                  aria-label="Selecionar Curso ICEA"
                >
                  {ICEA_COURSES.map((c) => (
                    <option key={c.key} value={c.key}>
                      {c.label}
                    </option>
                  ))}
                  {customGrades.length > 0 && (
                    <option value="custom">📄 Importadas (PDF)</option>
                  )}
                </select>
              </div>

              <div className={styles.gradeSelectorWrapper}>
                <label htmlFor="gradeSelectGradePeriodos" className={styles.gradeLabel}>
                  Currículo:
                </label>
                <select
                  id="gradeSelectGradePeriodos"
                  className={styles.gradeSelect}
                  value={grade}
                  onChange={(e) => onMudarGrade(e.target.value)}
                  aria-label="Selecionar Grade Curricular"
                >
                  {activeCourseKey === 'custom'
                    ? customGrades.map((cg) => (
                        <option key={cg.id} value={cg.id}>
                          {cg.curso}
                        </option>
                      ))
                    : curriculosDoCurso.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.curriculoLabel}
                        </option>
                      ))}
                </select>
              </div>
            </>
          )}

          {onImportarPdf && (
            <button
              type="button"
              className={styles.importInlineBtn}
              onClick={onImportarPdf}
            >
              + Importar PDF UFOP
            </button>
          )}

          <span className={styles.progressText}>
            {cursadasObrigatorias} de {totalObrigatorias} obrigatórias (
            {Math.round((cursadasObrigatorias / totalObrigatorias) * 100)}%)
          </span>
        </div>
      </div>

      {/* Legenda, Modo de Clique e Ações Rápidas */}
      <div className={styles.actionBar}>
        <div className={styles.modeSwitch} role="group" aria-label="Modo de seleção na grade">
          <button
            type="button"
            className={`${styles.modeBtn} ${modoClique === 'cursada' ? styles.modeBtnActive : ''}`}
            onClick={() => setModoClique('cursada')}
          >
            Marcar Cursadas
          </button>
          <button
            type="button"
            className={`${styles.modeBtn} ${modoClique === 'planejar' ? styles.modeBtnPlanActive : ''}`}
            onClick={() => setModoClique('planejar')}
          >
            Planejar Próximo Semestre
          </button>
        </div>

        <div className={styles.legendList}>
          <div className={styles.legendItem}>
            <span className={`${styles.legendDot} ${styles.dotCursada}`} />
            <span>Cursada</span>
          </div>
          <div className={styles.legendItem}>
            <span className={`${styles.legendDot} ${styles.dotDisponivel}`} />
            <span>Disponível</span>
          </div>
          <div className={styles.legendItem}>
            <span className={`${styles.legendDot} ${styles.dotPlanejada}`} />
            <span>Planejada</span>
          </div>
          <div className={styles.legendItem}>
            <span className={`${styles.legendDot} ${styles.dotBloqueada}`} />
            <span>Bloqueada</span>
          </div>
        </div>

        <div className={styles.quickActions}>
          <button
            type="button"
            className={styles.quickBtn}
            onClick={() => marcarPeriodo(1)}
            title="Marca todas as obrigatórias do 1º período"
          >
            + 1º Período
          </button>
          <button
            type="button"
            className={styles.quickBtn}
            onClick={() => marcarPeriodo(3)}
            title="Marca todas as obrigatórias até o 3º período"
          >
            + Até 3º
          </button>
          <button
            type="button"
            className={styles.quickBtn}
            onClick={() => marcarPeriodo(5)}
            title="Marca todas as obrigatórias até o 5º período"
          >
            + Até 5º
          </button>
          <button
            type="button"
            className={`${styles.quickBtn} ${styles.quickBtnDanger}`}
            onClick={limparObrigatorias}
            title="Limpar seleção das matérias obrigatórias"
          >
            Limpar
          </button>
        </div>
      </div>

      {/* Seletor de Período */}
      <div className={styles.periodSelectorBar}>
        <span className={styles.periodSelectorLabel}>Período:</span>
        <div className={styles.periodPillsWrapper}>
          <button
            type="button"
            className={`${styles.periodPill} ${periodoFiltro === 'todos' ? styles.periodPillActive : ''}`}
            onClick={() => setPeriodoFiltro('todos')}
          >
            Todos
          </button>
          {periodosList.map((p) => (
            <button
              key={p}
              type="button"
              className={`${styles.periodPill} ${periodoFiltro === p ? styles.periodPillActive : ''}`}
              onClick={() => setPeriodoFiltro(p)}
            >
              {p}º
            </button>
          ))}
        </div>
      </div>

      {/* Conteúdo: Período Único ou Grade em Colunas */}
      {periodoFiltro !== 'todos' ? (
        <div>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: '0.65rem',
            }}
          >
            <span style={{ fontSize: '0.9rem', fontWeight: 700, color: 'var(--ufop-text)' }}>
              {periodoFiltro}º Período ({colunasPeriodos[periodoFiltro]?.length || 0} matérias)
            </span>
            <button
              type="button"
              className={styles.quickBtn}
              onClick={() => setPeriodoFiltro('todos')}
            >
              Ver Grade Completa
            </button>
          </div>
          <div className={styles.singlePeriodGrid}>
            {colunasPeriodos[periodoFiltro]?.map((materia) => renderCard(materia))}
          </div>
        </div>
      ) : (
        <div className={styles.gridScrollWrapper}>
          <div className={styles.swipeHint}>← Deslize para navegar pelos períodos →</div>
          <div
            className={styles.gridColumns}
            style={{
              gridTemplateColumns: `repeat(${periodosList.length}, minmax(108px, 1fr))`,
              minWidth: `${periodosList.length * 114}px`,
            }}
          >
            {periodosList.map((periodo) => (
              <div key={periodo} className={styles.column}>
                <div className={styles.columnHeader}>{periodo}º PERÍODO</div>
                {colunasPeriodos[periodo]?.map((materia) => renderCard(materia))}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
