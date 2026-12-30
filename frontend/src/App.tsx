import { useEffect, useState, useMemo, useCallback, useRef } from 'react';
import axios from 'axios';
import './App.css';
import type {
  Materia,
  MateriaStatus,
  CodigoGrade,
  GradeCustomizada,
} from './types/materia';
import { GradePeriodos } from './components/GradePeriodos';
import { EletivasRealizadasTable } from './components/EletivasRealizadasTable';
import { DisponiveisView } from './components/DisponiveisView';
import { MateriasTable } from './components/MateriasTable';
import { expandPrerequisites, removeDependentSubjects } from './utils/materiaGraph';
import { isBuiltInGradeId, resolveActiveGradeSummary } from './utils/iceaGrades';
import {
  exportPlanAsCsv,
  exportPlanAsJson,
  exportPlanAsPrintablePdf,
  extractImportMetadata,
  loadCustomGrades,
  loadPlanejadas,
  parseImportedHistoryFile,
  saveCustomGrades,
  savePlanejadas,
} from './utils/planStorage';
import { ImportHistoryModal } from './components/ImportHistoryModal';
import { FeedbackDownloadModal, type ExportFormat } from './components/FeedbackDownloadModal';
import { AdminFeedbackPanel } from './components/AdminFeedbackPanel';
import { initAnalytics, trackEvent } from './utils/analytics';

const API_BASE_URL = import.meta.env.VITE_API_URL || '';

const getStorageKey = (g: CodigoGrade) => `eletivasufop_cursadas_${g}`;

const carregarCursadasSalvas = (g: CodigoGrade): Set<string> => {
  try {
    const key = getStorageKey(g);
    const salvo = localStorage.getItem(key);
    if (salvo) {
      const parsed = JSON.parse(salvo);
      if (Array.isArray(parsed)) {
        return new Set<string>(parsed);
      }
    }
    if (g === '2024_1') {
      const legadokey = localStorage.getItem('eletivasufop_cursadas');
      if (legadokey) {
        const parsed = JSON.parse(legadokey);
        if (Array.isArray(parsed)) {
          return new Set<string>(parsed);
        }
      }
    }
  } catch (e) {
    console.error('Erro ao ler cursadas do localStorage:', e);
  }
  return new Set<string>();
};

interface ImportPdfResponse {
  id: string;
  curso: string;
  campus: string;
  curriculo: string;
  materias: Materia[];
  atividades?: Array<Record<string, unknown>>;
  integralizacao?: Record<string, number>;
  total_materias: number;
  total_obrigatorias: number;
  total_eletivas: number;
}

export function App() {
  const [materias, setMaterias] = useState<Materia[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [importingPdf, setImportingPdf] = useState(false);
  const [feedback, setFeedback] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [pendingExportFormat, setPendingExportFormat] = useState<ExportFormat | null>(null);
  const [isAdminRoute, setIsAdminRoute] = useState(() => {
    const path = window.location.pathname.toLowerCase();
    const hash = window.location.hash.toLowerCase();
    return path.startsWith('/admin-avaliacoes') || hash === '#admin';
  });

  const [customGrades, setCustomGrades] = useState<GradeCustomizada[]>(() => loadCustomGrades());

  const [grade, setGrade] = useState<CodigoGrade>(() => {
    try {
      const salvo = localStorage.getItem('eletivasufop_grade');
      if (salvo) return salvo;
    } catch (e) {
      console.error('Erro ao ler grade do localStorage:', e);
    }
    return '2024_1';
  });

  const [cursadas, setCursadas] = useState<Set<string>>(() => {
    const savedGrade = localStorage.getItem('eletivasufop_grade') || '2024_1';
    return carregarCursadasSalvas(savedGrade);
  });

  const [planejadas, setPlanejadas] = useState<Set<string>>(() => {
    const savedGrade = localStorage.getItem('eletivasufop_grade') || '2024_1';
    return loadPlanejadas(savedGrade);
  });

  const [codigoSelecionado, setCodigoSelecionado] = useState<string | null>(null);
  const [mobileBarOpen, setMobileBarOpen] = useState(false);
  const [abaPrincipal, setAbaPrincipal] = useState<'planejador' | 'catalogo'>('planejador');

  const pdfInputRef = useRef<HTMLInputElement | null>(null);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);
  const mobileBarRef = useRef<HTMLDivElement | null>(null);
  const pointerDownPosRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const syncRoute = () => {
      const path = window.location.pathname.toLowerCase();
      const hash = window.location.hash.toLowerCase();
      setIsAdminRoute(path.startsWith('/admin-avaliacoes') || hash === '#admin');
    };
    window.addEventListener('hashchange', syncRoute);
    window.addEventListener('popstate', syncRoute);
    return () => {
      window.removeEventListener('hashchange', syncRoute);
      window.removeEventListener('popstate', syncRoute);
    };
  }, []);

  const activeCustomGrade = useMemo(
    () => customGrades.find((g) => g.id === grade) || null,
    [customGrades, grade]
  );

  // Fechar menu de exportação ao clicar fora
  useEffect(() => {
    const handleClickOutside = (ev: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(ev.target as Node)) {
        setExportMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Fechar barra mobile ao tocar/clicar fora (sem fechar quando o usuário apenas arrasta/rola a tela)
  useEffect(() => {
    if (!mobileBarOpen) return;
    const onPointerDown = (ev: PointerEvent) => {
      pointerDownPosRef.current = { x: ev.clientX, y: ev.clientY };
    };
    const onPointerUp = (ev: PointerEvent) => {
      const start = pointerDownPosRef.current;
      pointerDownPosRef.current = null;
      if (!start) return;
      const dist = Math.hypot(ev.clientX - start.x, ev.clientY - start.y);
      if (dist > 8) return; // foi arraste/scroll, não clique

      const target = ev.target as HTMLElement | null;
      if (!target) return;
      if (mobileBarRef.current?.contains(target)) return;
      if (target.closest('[role="button"]')) return;
      setMobileBarOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('pointerup', onPointerUp, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('pointerup', onPointerUp, true);
    };
  }, [mobileBarOpen]);

  const carregarMaterias = useCallback(
    async (gradeParam?: CodigoGrade, customListOverride?: GradeCustomizada[]) => {
      const targetGrade = gradeParam || grade;
      const customSource = customListOverride || customGrades;
      const foundCustom = customSource.find((g) => g.id === targetGrade);

      if (foundCustom) {
        setMaterias(foundCustom.materias);
        setLoading(false);
        setError(null);
        return;
      }

      const apiGrade = isBuiltInGradeId(targetGrade) ? targetGrade : '2024_1';
      if (targetGrade !== apiGrade) {
        setGrade('2024_1');
      }

      setLoading(true);
      setError(null);
      try {
        const res = await axios.get<{ materias: Materia[] }>(`${API_BASE_URL}/materias`, {
          params: { grade: apiGrade },
        });
        setMaterias(res.data.materias || []);
      } catch (err) {
        console.error('Erro ao carregar matérias:', err);
        setError('Não foi possível carregar as disciplinas. Tente recarregar a página.');
      } finally {
        setLoading(false);
      }
    },
    [grade, customGrades]
  );

  useEffect(() => {
    carregarMaterias(grade);
    initAnalytics();
    if (!isAdminRoute) {
      trackEvent('page_view', { curso: resolveActiveGradeSummary(grade, activeCustomGrade).cursoLabel });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleMudarGrade = (novaGrade: CodigoGrade) => {
    if (novaGrade === grade) return;
    try {
      localStorage.setItem(getStorageKey(grade), JSON.stringify(Array.from(cursadas)));
      savePlanejadas(grade, planejadas);
      localStorage.setItem('eletivasufop_grade', novaGrade);
    } catch (e) {
      console.error('Erro ao salvar no localStorage:', e);
    }
    setGrade(novaGrade);
    setCursadas(carregarCursadasSalvas(novaGrade));
    setPlanejadas(loadPlanejadas(novaGrade));
    setCodigoSelecionado(null);
    carregarMaterias(novaGrade);
    trackEvent('troca_curso', {
      curso: resolveActiveGradeSummary(novaGrade, customGrades.find((g) => g.id === novaGrade) || null).cursoLabel,
    });
  };

  useEffect(() => {
    try {
      localStorage.setItem(getStorageKey(grade), JSON.stringify(Array.from(cursadas)));
    } catch (e) {
      console.error('Erro ao salvar cursadas:', e);
    }
  }, [cursadas, grade]);

  useEffect(() => {
    savePlanejadas(grade, planejadas);
  }, [planejadas, grade]);

  const materiasMap = useMemo(() => {
    const map = new Map<string, Materia>();
    materias.forEach((m) => map.set(m.codigo, m));
    return map;
  }, [materias]);

  const materiasStatusMap = useMemo(() => {
    const statusMap = new Map<string, MateriaStatus>();
    materias.forEach((m) => {
      const prereqs = m.prerequisitos || [];
      const cumpridos = prereqs.filter((pr) => cursadas.has(pr));
      const faltantes = prereqs.filter((pr) => !cursadas.has(pr));

      let status: 'cursada' | 'disponivel' | 'bloqueada';
      if (cursadas.has(m.codigo)) {
        status = 'cursada';
      } else if (faltantes.length === 0) {
        status = 'disponivel';
      } else {
        status = 'bloqueada';
      }

      statusMap.set(m.codigo, {
        ...m,
        status,
        prerequisitos_cumpridos: cumpridos,
        prerequisitos_faltantes: faltantes,
      });
    });
    return statusMap;
  }, [materias, cursadas]);

  // Matéria selecionada no painel lateral (padrão: primeira disponível ou primeira da grade)
  const materiaDetalhes = useMemo(() => {
    if (codigoSelecionado && materiasStatusMap.has(codigoSelecionado)) {
      return materiasStatusMap.get(codigoSelecionado) || null;
    }
    for (const m of materiasStatusMap.values()) {
      if (m.status === 'disponivel') return m;
    }
    return materiasStatusMap.values().next().value || null;
  }, [codigoSelecionado, materiasStatusMap]);

  // Sincronização opcional com backend
  useEffect(() => {
    if (materias.length === 0) return;
    axios
      .post(`${API_BASE_URL}/materias/disponiveis`, {
        cursadas: Array.from(cursadas),
        grade,
        auto_incluir_prerequisitos: false,
        materias_custom: activeCustomGrade ? activeCustomGrade.materias : undefined,
      })
      .catch(() => {
        // Cálculo local já garante consistência offline
      });
  }, [cursadas, materias.length, grade, activeCustomGrade]);

  const estatisticas = useMemo(() => {
    let cursadasObrig = 0;
    let cursadasElet = 0;
    let disponiveisObrig = 0;
    let disponiveisElet = 0;
    let chaPlanejada = 0;

    materiasStatusMap.forEach((m) => {
      if (m.status === 'cursada') {
        if (m.obrigatoria) cursadasObrig++;
        else cursadasElet++;
      } else if (m.status === 'disponivel') {
        if (m.obrigatoria) disponiveisObrig++;
        else disponiveisElet++;
      }
      if (planejadas.has(m.codigo) && !cursadas.has(m.codigo)) {
        chaPlanejada += m.cha || 72;
      }
    });

    const totalPlanejadas = Array.from(planejadas).filter((c) => !cursadas.has(c) && materiasMap.has(c)).length;

    return {
      totalCursadas: cursadas.size,
      cursadasObrig,
      cursadasElet,
      disponiveisTotal: disponiveisObrig + disponiveisElet,
      disponiveisObrig,
      disponiveisElet,
      totalPlanejadas,
      chaPlanejada,
    };
  }, [materiasStatusMap, cursadas, planejadas, materiasMap]);

  const handleToggleMateria = (novoSet: Set<string>) => {
    setCursadas(novoSet);
    // Remove das planejadas o que acabou de ser marcado como cursada
    setPlanejadas((prev) => {
      const next = new Set(prev);
      novoSet.forEach((c) => next.delete(c));
      return next;
    });
  };

  const handleTogglePlanejada = (codigo: string) => {
    // Se estava marcada como cursada, desmarca automaticamente e move para planejada
    if (cursadas.has(codigo)) {
      const atualizado = removeDependentSubjects(codigo, cursadas, materiasMap);
      setCursadas(atualizado);
      setPlanejadas((prev) => {
        const next = new Set(prev);
        next.add(codigo);
        return next;
      });
      trackEvent('planejar_materia', { curso: activeGradeLabel, alvo: codigo });
      return;
    }
    setPlanejadas((prev) => {
      const next = new Set(prev);
      if (next.has(codigo)) next.delete(codigo);
      else {
        next.add(codigo);
        trackEvent('planejar_materia', { curso: activeGradeLabel, alvo: codigo });
      }
      return next;
    });
  };

  const handleAlternarCursadaNoDrawer = (materia: MateriaStatus) => {
    if (cursadas.has(materia.codigo)) {
      handleToggleMateria(removeDependentSubjects(materia.codigo, cursadas, materiasMap));
    } else {
      const novoSet = new Set(cursadas);
      novoSet.add(materia.codigo);
      handleToggleMateria(expandPrerequisites(novoSet, materiasMap));
    }
  };

  const {
    cursoLabel: activeGradeLabel,
    curriculoTag: activeCurriculoTag,
    campusLabel: activeCampusLabel,
  } = resolveActiveGradeSummary(grade, activeCustomGrade);

  // Upload de PDF UFOP (reutilizável tanto pelo input quanto pelo modal unificado)
  const processPdfFile = async (file: File) => {
    setImportingPdf(true);
    setFeedback(null);
    try {
      const arrayBuf = await file.arrayBuffer();
      const bytes = new Uint8Array(arrayBuf);
      let binary = '';
      for (let i = 0; i < bytes.length; i += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      }
      const base64 = btoa(binary);

      const res = await axios.post<ImportPdfResponse>(`${API_BASE_URL}/api/grades/importar-pdf`, {
        filename: file.name,
        content_base64: base64,
      });

      const imported: GradeCustomizada = {
        id: res.data.id,
        curso: res.data.curso,
        campus: res.data.campus,
        curriculo: res.data.curriculo,
        materias: res.data.materias,
        atividades: res.data.atividades,
        integralizacao: res.data.integralizacao,
        criadoEm: new Date().toISOString(),
      };

      const nextCustom = [
        ...customGrades.filter((g) => g.id !== imported.id),
        imported,
      ];
      setCustomGrades(nextCustom);
      saveCustomGrades(nextCustom);

      localStorage.setItem('eletivasufop_grade', imported.id);
      setGrade(imported.id);
      setCursadas(carregarCursadasSalvas(imported.id));
      setPlanejadas(loadPlanejadas(imported.id));
      setCodigoSelecionado(null);
      setMaterias(imported.materias);
      setFeedback({
        tipo: 'ok',
        texto: `Grade importada: ${imported.curso} (${res.data.total_obrigatorias} obrigatórias, ${res.data.total_eletivas} eletivas).`,
      });
      trackEvent('importacao', { curso: imported.curso, formato: 'pdf' });
    } catch (err: unknown) {
      const msg =
        axios.isAxiosError(err) && err.response?.data?.detail
          ? String(err.response.data.detail)
          : 'Não foi possível ler o PDF enviado. Verifique se é uma matriz curricular oficial da PROGRAD/UFOP.';
      setFeedback({ tipo: 'erro', texto: msg });
    } finally {
      setImportingPdf(false);
    }
  };

  const handlePdfUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await processPdfFile(file);
  };

  // Importação inteligente: detecta automaticamente o curso/currículo correto (Sheets, XLSX, CSV ou JSON)
  const handleParsedHistoryContent = async (filename: string, rawContent: string) => {
    try {
      const meta = extractImportMetadata(filename, rawContent);

      let targetGrade = grade;
      let targetMateriasMap = materiasMap;
      let nextCustomGrades = customGrades;
      let switchedCourseLabel = '';

      if (meta.gradeCustomizada) {
        nextCustomGrades = [
          ...customGrades.filter((g) => g.id !== meta.gradeCustomizada!.id),
          meta.gradeCustomizada,
        ];
        setCustomGrades(nextCustomGrades);
        saveCustomGrades(nextCustomGrades);
        targetGrade = meta.gradeCustomizada.id;
        targetMateriasMap = new Map(meta.gradeCustomizada.materias.map((m) => [m.codigo.toUpperCase(), m]));
        setGrade(targetGrade);
        localStorage.setItem('eletivasufop_grade', targetGrade);
        setMaterias(meta.gradeCustomizada.materias);
        switchedCourseLabel = meta.gradeCustomizada.curso;
      } else {
        // Detecta automaticamente a grade correta no backend (pelo gradeId ou pelos códigos das disciplinas)
        const detectRes = await axios.post<{
          grade_id: string;
          matched_count: number;
          total_codes: number;
          materias: Materia[];
        }>(`${API_BASE_URL}/api/historico/detectar-grade`, {
          codigos: meta.codigos,
          grade_id: meta.gradeId || '',
          grade_atual: grade,
        });

        const detectedId = detectRes.data.grade_id;
        const detectedMats = detectRes.data.materias || [];
        if (detectedId && detectedMats.length > 0) {
          targetGrade = detectedId;
          targetMateriasMap = new Map(detectedMats.map((m) => [m.codigo.toUpperCase(), m]));
          if (detectedId !== grade) {
            setGrade(detectedId);
            localStorage.setItem('eletivasufop_grade', detectedId);
            setMaterias(detectedMats);
            setCodigoSelecionado(null);
            switchedCourseLabel = resolveActiveGradeSummary(detectedId, null).cursoLabel;
          }
        }
      }

      const result = parseImportedHistoryFile(filename, rawContent, targetMateriasMap);
      const nextCursadas = new Set(result.cursadas);
      const nextPlanejadas = new Set(result.planejadas);
      setCursadas(nextCursadas);
      setPlanejadas(nextPlanejadas);
      localStorage.setItem(getStorageKey(targetGrade), JSON.stringify(Array.from(nextCursadas)));
      savePlanejadas(targetGrade, nextPlanejadas);

      const prefix = switchedCourseLabel ? `Curso detectado: ${switchedCourseLabel} · ` : '';
      trackEvent('importacao', {
        curso: switchedCourseLabel || activeGradeLabel,
        formato: filename.split('.').pop()?.toLowerCase() || 'planilha',
      });
      setFeedback({
        tipo: 'ok',
        texto:
          result.aviso ||
          `${prefix}Histórico importado (${filename}): ${nextCursadas.size} cursada(s) e ${nextPlanejadas.size} planejada(s) marcadas automaticamente.`,
      });
    } catch (err: unknown) {
      const detail =
        axios.isAxiosError(err) && err.response?.data?.detail
          ? String(err.response.data.detail)
          : 'Não foi possível interpretar o histórico. Verifique se a planilha/JSON contém códigos válidos da UFOP.';
      setFeedback({ tipo: 'erro', texto: detail });
    }
  };

  const requestExport = (formato: ExportFormat) => {
    setExportMenuOpen(false);
    setPendingExportFormat(formato);
  };

  const executeExportDownload = (formato: ExportFormat) => {
    trackEvent('download', { curso: activeGradeLabel, formato });
    if (formato === 'json') {
      exportPlanAsJson({
        versao: 1,
        exportadoEm: new Date().toISOString(),
        gradeId: grade,
        curso: activeGradeLabel,
        campus: activeCampusLabel,
        curriculo: activeCurriculoTag,
        cursadas: Array.from(cursadas),
        planejadas: Array.from(planejadas),
        gradeCustomizada: activeCustomGrade || undefined,
      });
      setFeedback({ tipo: 'ok', texto: 'Obrigado pela avaliação! Backup JSON baixado com sucesso.' });
    } else if (formato === 'csv') {
      exportPlanAsCsv(materiasStatusMap, planejadas, activeGradeLabel, grade);
      setFeedback({ tipo: 'ok', texto: 'Obrigado pela avaliação! Planilha CSV baixada com sucesso.' });
    } else {
      exportPlanAsPrintablePdf(materiasStatusMap, planejadas, activeGradeLabel, activeCampusLabel);
      setFeedback({ tipo: 'ok', texto: 'Obrigado pela avaliação! Arquivo PDF baixado automaticamente.' });
    }
  };

  if (isAdminRoute) {
    return (
      <AdminFeedbackPanel
        apiBaseUrl={API_BASE_URL}
        onExit={() => {
          window.history.pushState({}, '', '/');
          setIsAdminRoute(false);
        }}
      />
    );
  }

  return (
    <div className="appContainer">
      {/* Input oculto de upload de PDF de matriz UFOP */}
      <input
        ref={pdfInputRef}
        type="file"
        accept="application/pdf,.pdf"
        style={{ display: 'none' }}
        onChange={handlePdfUpload}
      />

      <ImportHistoryModal
        open={importModalOpen}
        apiBaseUrl={API_BASE_URL}
        importingPdf={importingPdf}
        onClose={() => setImportModalOpen(false)}
        onParsedContent={handleParsedHistoryContent}
        onSelectPdfFile={processPdfFile}
      />

      <FeedbackDownloadModal
        open={pendingExportFormat !== null}
        formato={pendingExportFormat || 'pdf'}
        cursoLabel={activeGradeLabel}
        totalCursadas={estatisticas.totalCursadas}
        totalPlanejadas={estatisticas.totalPlanejadas}
        apiBaseUrl={API_BASE_URL}
        onClose={() => setPendingExportFormat(null)}
        onCompleteDownload={executeExportDownload}
      />

      {/* Top Navbar UFOP */}
      <header className="navbar">
        <div className="navTopRow">
          <div className="navBrand">
            <div className="brandLogoWrapper">
              <img
                src="/ufop-logo.png"
                alt="Universidade Federal de Ouro Preto"
                className="brandLogoImg"
              />
            </div>
            <div className="brandText">
              <div className="brandTitleRow">
                <span className="brandTitle">Eletivas UFOP</span>
                <span className="brandTag">{activeCurriculoTag}</span>
              </div>
              <span className="brandSubtitle">
                {activeGradeLabel.replace(/\s*[—-]\s*\d{4}\/\d\s*$/, '')} · {activeCampusLabel}
              </span>
            </div>
          </div>
        </div>

        <div className="navRightActions">
          <nav className="navTabs" aria-label="Navegação Principal">
            <button
              type="button"
              className={`navTabBtn ${abaPrincipal === 'planejador' ? 'navTabBtnActive' : ''}`}
              onClick={() => setAbaPrincipal('planejador')}
            >
              Simulador de Matrícula
            </button>
            <button
              type="button"
              className={`navTabBtn ${abaPrincipal === 'catalogo' ? 'navTabBtnActive' : ''}`}
              onClick={() => setAbaPrincipal('catalogo')}
            >
              Catálogo Geral
            </button>
          </nav>

          <button
            type="button"
            className="navActionBtn"
            onClick={() => setImportModalOpen(true)}
            disabled={importingPdf}
            title="Importar do Google Sheets, Excel (.xlsx), CSV, JSON ou PDF da UFOP"
          >
            {importingPdf ? 'Lendo PDF...' : 'Importar (Sheets / JSON / PDF)'}
          </button>

          <div className="exportWrapper" ref={exportMenuRef}>
            <button
              type="button"
              className="navActionBtn navActionBtnPrimary"
              onClick={() => setExportMenuOpen((prev) => !prev)}
            >
              Baixar Grade ▾
            </button>
            {exportMenuOpen && (
              <div className="exportMenu">
                <button type="button" className="exportMenuItem" onClick={() => requestExport('pdf')}>
                  <span className="exportMenuTitle">Baixar Planejamento em PDF (.pdf)</span>
                  <span className="exportMenuDesc">
                    Download automático em PDF com cursadas, planejadas e disponíveis.
                  </span>
                </button>
                <button type="button" className="exportMenuItem" onClick={() => requestExport('csv')}>
                  <span className="exportMenuTitle">Planilha Google Sheets / Excel (.csv)</span>
                  <span className="exportMenuDesc">
                    Abre direto no Google Sheets ou Excel e permite reimportação.
                  </span>
                </button>
                <button type="button" className="exportMenuItem" onClick={() => requestExport('json')}>
                  <span className="exportMenuTitle">Exportar Backup Completo (.json)</span>
                  <span className="exportMenuDesc">
                    Salva grade importada, matérias cursadas e planejadas.
                  </span>
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      <main className="mainContent">
        {feedback && (
          <div
            className={`feedbackBanner ${
              feedback.tipo === 'ok' ? 'feedbackSuccess' : 'feedbackError'
            }`}
            role="status"
          >
            <span>{feedback.texto}</span>
            <button
              type="button"
              className="feedbackClose"
              onClick={() => setFeedback(null)}
              aria-label="Fechar aviso"
            >
              ×
            </button>
          </div>
        )}

        {loading && (
          <div style={{ textAlign: 'center', padding: '4rem 1rem' }}>
            <div className="spinner" style={{ margin: '0 auto 1rem' }} />
            <p>Carregando disciplinas da UFOP...</p>
          </div>
        )}

        {error && !loading && (
          <div style={{ textAlign: 'center', padding: '3rem 1rem', color: 'var(--ufop-error)' }}>
            <p><strong>Erro:</strong> {error}</p>
            <button
              type="button"
              className="drawerPrimaryBtn"
              style={{ maxWidth: '220px', margin: '0.75rem auto 0' }}
              onClick={() => carregarMaterias()}
            >
              Tentar Novamente
            </button>
          </div>
        )}

        {!loading && !error && abaPrincipal === 'planejador' && (
          <>
            {/* 4 Cards de Resumo (Design UFOP) */}
            <section className="kpiGrid" aria-label="Resumo do planejamento">
              <div className="kpiCard">
                <div className="kpiTop">
                  <span>Cursadas</span>
                </div>
                <div className="kpiValueRow">
                  <span className="kpiValue" style={{ color: 'var(--ufop-success)' }}>
                    {estatisticas.totalCursadas}
                  </span>
                  <span className="kpiSub">
                    ({estatisticas.cursadasObrig} obrig. · {estatisticas.cursadasElet} elet.)
                  </span>
                </div>
              </div>

              <div className="kpiCard">
                <div className="kpiTop">
                  <span>Disponíveis</span>
                </div>
                <div className="kpiValueRow">
                  <span className="kpiValue" style={{ color: 'var(--ufop-warning)' }}>
                    {estatisticas.disponiveisTotal}
                  </span>
                  <span className="kpiSub">
                    ({estatisticas.disponiveisObrig} obrig. · {estatisticas.disponiveisElet} elet.)
                  </span>
                </div>
              </div>

              <div className="kpiCard">
                <div className="kpiTop">
                  <span>Planejadas</span>
                </div>
                <div className="kpiValueRow">
                  <span className="kpiValue" style={{ color: 'var(--ufop-primary)' }}>
                    {estatisticas.totalPlanejadas}
                  </span>
                  <span className="kpiSub">
                    {estatisticas.chaPlanejada}h/a estimadas
                  </span>
                </div>
              </div>

              <div className="kpiCard">
                <div className="kpiTop">
                  <span>Grade & Histórico Local</span>
                </div>
                <div className="kpiValueRow">
                  <span className="kpiValue" style={{ fontSize: '1.15rem' }}>
                    {materias.length} disciplinas
                  </span>
                </div>
                <div className="kpiActions">
                  <button
                    type="button"
                    className="kpiMiniBtn"
                    onClick={() => pdfInputRef.current?.click()}
                  >
                    + PDF UFOP
                  </button>
                  <button
                    type="button"
                    className="kpiMiniBtn"
                    onClick={() => setImportModalOpen(true)}
                  >
                    + Sheets/JSON
                  </button>
                </div>
              </div>
            </section>

            {/* Master-Detail: Grade por Períodos + Painel Lateral de Detalhes */}
            <section className="plannerWorkspace">
              <GradePeriodos
                materiasStatusMap={materiasStatusMap}
                materiasMap={materiasMap}
                cursadas={cursadas}
                planejadas={planejadas}
                onToggleMateria={handleToggleMateria}
                onSelectMateriaDetalhes={(m) => {
                  setCodigoSelecionado(m.codigo);
                  setMobileBarOpen(true);
                }}
                grade={grade}
                customGrades={customGrades}
                onMudarGrade={handleMudarGrade}
                onImportarPdf={() => setImportModalOpen(true)}
              />

              {/* Painel Lateral de Detalhes */}
              <aside className="detailDrawer" aria-label="Detalhes da disciplina selecionada">
                {materiaDetalhes ? (
                  <>
                    <div className="drawerHeader">
                      <div>
                        <span className="drawerCode">{materiaDetalhes.codigo}</span>
                        <h3 className="drawerTitle">{materiaDetalhes.nome}</h3>
                      </div>
                      <span className="drawerBadge">
                        {materiaDetalhes.obrigatoria
                          ? `Obrigatória · ${materiaDetalhes.periodo || '—'}º`
                          : 'Eletiva'}
                      </span>
                    </div>

                    <div className="drawerInfoBox">
                      <div>
                        <div className="drawerInfoLabel">Situação</div>
                        <div className="drawerInfoVal">
                          {materiaDetalhes.status === 'cursada'
                            ? 'Cursada'
                            : planejadas.has(materiaDetalhes.codigo)
                              ? 'Planejada'
                              : materiaDetalhes.status === 'disponivel'
                                ? 'Disponível'
                                : 'Bloqueada'}
                        </div>
                      </div>
                      <div>
                        <div className="drawerInfoLabel">Carga Horária</div>
                        <div className="drawerInfoVal">
                          {materiaDetalhes.chs ? `${materiaDetalhes.chs}h` : '60h'}
                          {materiaDetalhes.cha ? ` · ${materiaDetalhes.cha} h/a` : ''}
                        </div>
                      </div>
                      {materiaDetalhes.horas_minimas && (
                        <div style={{ gridColumn: '1 / -1' }}>
                          <div className="drawerInfoLabel">Exigência de Horas</div>
                          <div className="drawerInfoVal">
                            Mínimo {materiaDetalhes.horas_minimas} horas cursadas
                          </div>
                        </div>
                      )}
                    </div>

                    <div>
                      <div className="drawerSectionTitle">
                        Pré-requisitos ({materiaDetalhes.prerequisitos.length})
                      </div>
                      {materiaDetalhes.prerequisitos.length === 0 ? (
                        <div style={{ fontSize: '0.8rem', color: 'var(--ufop-text-muted)', fontStyle: 'italic' }}>
                          Nenhum pré-requisito cadastrado.
                        </div>
                      ) : (
                        <div className="prereqChipList">
                          {materiaDetalhes.prerequisitos.map((pr) => {
                            const ok = cursadas.has(pr);
                            const matPr = materiasMap.get(pr);
                            return (
                              <span
                                key={pr}
                                className={`prereqChip ${ok ? 'prereqChipDone' : 'prereqChipMissing'}`}
                                title={matPr ? `${pr} - ${matPr.nome}` : pr}
                              >
                                {ok ? '✓' : '✗'} {pr}
                              </span>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    <div>
                      <div className="drawerSectionTitle">Em Breve · Horários e Professores</div>
                      <div className="horarioCard">
                        <strong>Novidade em desenvolvimento:</strong> assim que a PROGRAD publicar o próximo semestre
                        no <strong>HorarioAulas ICEA</strong>, você verá aqui os <strong>horários, turmas e professores</strong>,
                        além de sugestões automáticas de matrícula filtradas pelo turno desejado (manhã, tarde ou noite).
                      </div>
                    </div>

                    <div className="drawerBtnGroup">
                      <button
                        type="button"
                        className="drawerPrimaryBtn"
                        onClick={() => handleAlternarCursadaNoDrawer(materiaDetalhes)}
                      >
                        {cursadas.has(materiaDetalhes.codigo)
                          ? 'Desmarcar como Cursada'
                          : 'Marcar como Cursada'}
                      </button>

                      <button
                        type="button"
                        className={`drawerSecondaryBtn ${
                          !cursadas.has(materiaDetalhes.codigo) && planejadas.has(materiaDetalhes.codigo)
                            ? 'drawerSecondaryBtnActive'
                            : ''
                        }`}
                        onClick={() => handleTogglePlanejada(materiaDetalhes.codigo)}
                      >
                        {!cursadas.has(materiaDetalhes.codigo) && planejadas.has(materiaDetalhes.codigo)
                          ? 'Remover do Planejamento'
                          : 'Planejar para o Próximo Semestre'}
                      </button>
                    </div>
                  </>
                ) : (
                  <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--ufop-text-muted)' }}>
                    Clique em uma disciplina da grade para inspecionar pré-requisitos e planejar.
                  </p>
                )}
              </aside>
            </section>

            {/* Tabela de Eletivas Realizadas */}
            <section>
              <EletivasRealizadasTable
                materiasStatusMap={materiasStatusMap}
                materiasMap={materiasMap}
                cursadas={cursadas}
                onToggleMateria={handleToggleMateria}
              />
            </section>

            {/* Matérias e Eletivas Disponíveis (Tabela & Grafo) */}
            <section>
              <DisponiveisView
                materiasStatusMap={materiasStatusMap}
                materiasMap={materiasMap}
                cursadas={cursadas}
                planejadas={planejadas}
                onToggleMateria={handleToggleMateria}
              />
            </section>
          </>
        )}

        {!loading && !error && abaPrincipal === 'catalogo' && (
          <section>
            <MateriasTable
              grade={grade}
              onMudarGrade={handleMudarGrade}
              materiasOverride={activeCustomGrade ? activeCustomGrade.materias : undefined}
            />
          </section>
        )}
      </main>

      <footer className="appFooter">
        <span>
          <strong>Eletivas UFOP</strong> — Desenvolvido por{' '}
          <a href="https://mypage-ivory.vercel.app/" target="_blank" rel="noopener noreferrer">
            Luiz Henrique Meira
          </a>
        </span>
        <span className="footerLinks">
          <a href="https://mypage-ivory.vercel.app/" target="_blank" rel="noopener noreferrer">
            Portfólio
          </a>
          {' · '}
          <a
            href="https://www.linkedin.com/in/luiz-henrique-meira-andrade-leite-23a9b1205"
            target="_blank"
            rel="noopener noreferrer"
          >
            LinkedIn
          </a>
          {' · '}
          <a href="https://github.com/LuizHMAL" target="_blank" rel="noopener noreferrer">
            GitHub
          </a>
        </span>
      </footer>

      {/* Barra fixa inferior exclusiva para mobile (<= 1120px) — abre ao tocar na disciplina e fecha ao clicar fora ou no X */}
      {!loading && !error && abaPrincipal === 'planejador' && mobileBarOpen && materiaDetalhes && (
        <div
          ref={mobileBarRef}
          className="mobileActionBar"
          role="region"
          aria-label="Ações rápidas da disciplina"
        >
          <div className="mobileActionMeta">
            <span className="mobileActionCode">{materiaDetalhes.codigo}</span>
            <span className="mobileActionName">{materiaDetalhes.nome}</span>
            <button
              type="button"
              className="mobileActionClose"
              onClick={() => setMobileBarOpen(false)}
              aria-label="Fechar barra da disciplina"
            >
              ×
            </button>
          </div>
          <div className="mobileActionBtns">
            <button
              type="button"
              className={`mobileActionBtn ${
                cursadas.has(materiaDetalhes.codigo) ? 'mobileActionBtnDone' : ''
              }`}
              onClick={() => handleAlternarCursadaNoDrawer(materiaDetalhes)}
            >
              {cursadas.has(materiaDetalhes.codigo) ? 'Cursada ✓' : 'Marcar Cursada'}
            </button>
            <button
              type="button"
              className={`mobileActionBtn mobileActionBtnPlan ${
                !cursadas.has(materiaDetalhes.codigo) && planejadas.has(materiaDetalhes.codigo)
                  ? 'mobileActionBtnPlanActive'
                  : ''
              }`}
              onClick={() => handleTogglePlanejada(materiaDetalhes.codigo)}
            >
              {!cursadas.has(materiaDetalhes.codigo) && planejadas.has(materiaDetalhes.codigo)
                ? 'Planejada ★'
                : 'Planejar Próx. Sem.'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
