import type { GradeCustomizada, Materia, MateriaStatus } from '../types/materia';
import { expandPrerequisites } from './materiaGraph';

const CUSTOM_GRADES_KEY = 'eletivasufop_custom_grades_v1';

export interface PlanejamentoExportado {
  versao: 1;
  exportadoEm: string;
  gradeId: string;
  curso: string;
  campus: string;
  curriculo: string;
  cursadas: string[];
  planejadas: string[];
  gradeCustomizada?: GradeCustomizada;
}

export interface ResultadoImportacaoHistorico {
  cursadas: string[];
  planejadas: string[];
  gradeCustomizada?: GradeCustomizada;
  aviso?: string;
}

export function loadCustomGrades(): GradeCustomizada[] {
  try {
    const raw = localStorage.getItem(CUSTOM_GRADES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCustomGrades(grades: GradeCustomizada[]): void {
  try {
    localStorage.setItem(CUSTOM_GRADES_KEY, JSON.stringify(grades));
  } catch (e) {
    console.error('Erro ao salvar grades importadas no localStorage:', e);
  }
}

export function loadPlanejadas(gradeId: string): Set<string> {
  try {
    const raw = localStorage.getItem(`eletivasufop_planejadas_${gradeId}`);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set<string>(parsed) : new Set();
  } catch {
    return new Set();
  }
}

export function savePlanejadas(gradeId: string, planejadas: Set<string>): void {
  try {
    localStorage.setItem(`eletivasufop_planejadas_${gradeId}`, JSON.stringify(Array.from(planejadas)));
  } catch (e) {
    console.error('Erro ao salvar planejadas:', e);
  }
}

function triggerDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function sanitizeSlug(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 36);
}

export function exportPlanAsJson(payload: PlanejamentoExportado): void {
  const slug = sanitizeSlug(payload.curso || payload.gradeId) || 'grade_ufop';
  const datePart = new Date().toISOString().slice(0, 10);
  triggerDownload(
    `planejamento_${slug}_${datePart}.json`,
    JSON.stringify(payload, null, 2),
    'application/json;charset=utf-8'
  );
}

function escapeCsvCell(value: string): string {
  if (value.includes(';') || value.includes('"') || value.includes('\n')) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function exportPlanAsCsv(
  materiasStatusMap: Map<string, MateriaStatus>,
  planejadas: Set<string>,
  cursoLabel: string
): void {
  const header = [
    'Codigo',
    'Disciplina',
    'Tipo',
    'Periodo',
    'CHS',
    'CHA',
    'Prerequisitos',
    'Situacao',
    'Planejada',
  ].join(';');

  const rows = Array.from(materiasStatusMap.values()).sort((a, b) => {
    if (a.obrigatoria && !b.obrigatoria) return -1;
    if (!a.obrigatoria && b.obrigatoria) return 1;
    return (a.periodo || 99) - (b.periodo || 99) || a.codigo.localeCompare(b.codigo);
  });

  const lines = rows.map((m) => {
    const situacao =
      m.status === 'cursada'
        ? 'Cursada'
        : m.status === 'disponivel'
          ? 'Disponivel'
          : 'Bloqueada';
    const isPlanejada = planejadas.has(m.codigo) ? 'Sim' : 'Nao';
    return [
      m.codigo,
      m.nome,
      m.obrigatoria ? 'Obrigatoria' : 'Eletiva',
      m.periodo ? String(m.periodo) : '',
      m.chs || '',
      m.cha ? String(m.cha) : '',
      m.prerequisitos.join(' '),
      situacao,
      isPlanejada,
    ]
      .map(escapeCsvCell)
      .join(';');
  });

  const slug = sanitizeSlug(cursoLabel) || 'grade_ufop';
  const datePart = new Date().toISOString().slice(0, 10);
  // UTF-8 BOM for clean Excel pt-BR opening
  triggerDownload(
    `planejamento_${slug}_${datePart}.csv`,
    `\uFEFF${[header, ...lines].join('\r\n')}`,
    'text/csv;charset=utf-8'
  );
}

const CODE_REGEX = /\b([A-Z]{3,4}[A-Z0-9]{2,3})\b/g;

export function exportPlanAsPrintablePdf(
  materiasStatusMap: Map<string, MateriaStatus>,
  planejadas: Set<string>,
  cursoLabel: string,
  campusLabel: string
): void {
  const rows = Array.from(materiasStatusMap.values()).sort((a, b) => {
    if (a.obrigatoria && !b.obrigatoria) return -1;
    if (!a.obrigatoria && b.obrigatoria) return 1;
    return (a.periodo || 99) - (b.periodo || 99) || a.codigo.localeCompare(b.codigo);
  });

  const cursadas = rows.filter((m) => m.status === 'cursada');
  const planList = rows.filter((m) => planejadas.has(m.codigo) && m.status !== 'cursada');
  const disponiveis = rows.filter((m) => m.status === 'disponivel');

  const esc = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  const renderRows = (list: MateriaStatus[]) =>
    list
      .map(
        (m) => `
      <tr>
        <td><strong>${esc(m.codigo)}</strong></td>
        <td>${esc(m.nome)}</td>
        <td>${m.obrigatoria ? `Obrigatória (${m.periodo || '-'}º)` : 'Eletiva'}</td>
        <td>${m.chs || '60/0'}</td>
        <td>${m.prerequisitos.join(', ') || '—'}</td>
      </tr>`
      )
      .join('');

  const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <title>Planejamento UFOP — ${esc(cursoLabel)}</title>
  <style>
    body { font-family: "Segoe UI", Arial, sans-serif; color: #1b1f3b; margin: 28px; }
    h1 { color: #7a1c1c; margin: 0 0 4px; font-size: 22px; }
    .sub { color: #555; font-size: 13px; margin-bottom: 18px; }
    .kpis { display: flex; gap: 14px; margin-bottom: 20px; }
    .kpi { flex: 1; border: 1px solid #d5dce8; border-left: 4px solid #7a1c1c; border-radius: 6px; padding: 10px 14px; }
    .kpi strong { display: block; font-size: 20px; color: #1b1f3b; }
    .kpi span { font-size: 12px; color: #555; }
    h2 { font-size: 15px; color: #7a1c1c; border-bottom: 2px solid #7a1c1c; padding-bottom: 4px; margin: 20px 0 8px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; margin-bottom: 12px; }
    th { background: #1b1f3b; color: #fff; text-align: left; padding: 7px 8px; }
    td { border-bottom: 1px solid #e2e8f0; padding: 6px 8px; }
    tr:nth-child(even) td { background: #f8fafc; }
    @media print { body { margin: 14px; } }
  </style>
</head>
<body>
  <h1>Planejamento de Matrícula — Eletivas UFOP</h1>
  <div class="sub">${esc(cursoLabel)} · ${esc(campusLabel)} · Gerado em ${new Date().toLocaleDateString('pt-BR')}</div>
  <div class="kpis">
    <div class="kpi"><strong>${cursadas.length}</strong><span>Disciplinas Cursadas</span></div>
    <div class="kpi"><strong>${planList.length}</strong><span>Planejadas p/ Próximo Semestre</span></div>
    <div class="kpi"><strong>${disponiveis.length}</strong><span>Disponíveis Agora</span></div>
  </div>
  ${planList.length > 0 ? `<h2>Planejadas para o Próximo Semestre (${planList.length})</h2><table><thead><tr><th>Código</th><th>Disciplina</th><th>Tipo</th><th>CHS</th><th>Pré-requisitos</th></tr></thead><tbody>${renderRows(planList)}</tbody></table>` : ''}
  <h2>Disciplinas Disponíveis (${disponiveis.length})</h2>
  <table><thead><tr><th>Código</th><th>Disciplina</th><th>Tipo</th><th>CHS</th><th>Pré-requisitos</th></tr></thead><tbody>${renderRows(disponiveis)}</tbody></table>
  <h2>Disciplinas Já Cursadas (${cursadas.length})</h2>
  <table><thead><tr><th>Código</th><th>Disciplina</th><th>Tipo</th><th>CHS</th><th>Pré-requisitos</th></tr></thead><tbody>${renderRows(cursadas)}</tbody></table>
</body>
</html>`;

  const w = window.open('', '_blank', 'width=960,height=720');
  if (w) {
    w.document.open();
    w.document.write(html);
    w.document.close();
    w.focus();
    setTimeout(() => w.print(), 300);
  }
}

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

export function parseImportedHistoryFile(
  filename: string,
  rawContent: string,
  materiasMap: Map<string, Materia>
): ResultadoImportacaoHistorico {
  const lowerName = filename.toLowerCase();
  const trimmed = rawContent.replace(/^\uFEFF/, '').trim();

  if (lowerName.endsWith('.json') || trimmed.startsWith('{') || trimmed.startsWith('[')) {
    const parsed = JSON.parse(trimmed);
    if (Array.isArray(parsed)) {
      const codes = parsed
        .map((c) => String(c).trim().toUpperCase())
        .filter((c) => materiasMap.has(c));
      return {
        cursadas: Array.from(expandPrerequisites(new Set(codes), materiasMap)),
        planejadas: [],
      };
    }
    const targetMap = parsed.gradeCustomizada?.materias
      ? new Map<string, Materia>(
          (parsed.gradeCustomizada.materias as Materia[]).map((m) => [m.codigo.toUpperCase(), m])
        )
      : materiasMap;

    const rawCursadas: string[] = Array.isArray(parsed.cursadas) ? parsed.cursadas : [];
    const rawPlanejadas: string[] = Array.isArray(parsed.planejadas) ? parsed.planejadas : [];
    const validCursadas = new Set(
      rawCursadas.map((c) => String(c).trim().toUpperCase()).filter((c) => targetMap.has(c))
    );
    const expandedCursadas = expandPrerequisites(validCursadas, targetMap);
    const validPlanejadas = rawPlanejadas
      .map((c) => String(c).trim().toUpperCase())
      .filter((c) => targetMap.has(c) && !expandedCursadas.has(c));

    return {
      cursadas: Array.from(expandedCursadas),
      planejadas: Array.from(new Set(validPlanejadas)),
      gradeCustomizada: parsed.gradeCustomizada,
    };
  }

  // Parse CSV/TSV/plain text spreadsheet
  const lines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) {
    return { cursadas: [], planejadas: [], aviso: 'Arquivo vazio.' };
  }

  const sep = lines[0].includes(';') ? ';' : lines[0].includes('\t') ? '\t' : ',';
  const headerCells = lines[0].split(sep).map((c) => normalizeText(c.replace(/^"|"$/g, '')));
  const hasHeader = headerCells.some(
    (h) => h.includes('codigo') || h.includes('situacao') || h.includes('status')
  );

  const situacaoIdx = headerCells.findIndex(
    (h) => h.includes('situacao') || h.includes('status') || h.includes('cursada')
  );
  const planejadaIdx = headerCells.findIndex(
    (h) => h.includes('planejada') || h.includes('pretende') || h.includes('selecionada')
  );

  const cursadasSet = new Set<string>();
  const planejadasSet = new Set<string>();

  const dataLines = hasHeader ? lines.slice(1) : lines;
  for (const line of dataLines) {
    const cells = line.split(sep).map((c) => c.replace(/^"|"$/g, '').trim());
    const joinedUpper = line.toUpperCase();
    const matches = joinedUpper.match(CODE_REGEX);
    if (!matches || matches.length === 0) continue;

    // If line has a known status column, only mark cursadas/planejadas accordingly
    if (hasHeader && situacaoIdx >= 0) {
      const code = matches[0];
      if (!materiasMap.has(code)) continue;
      const statusNorm = normalizeText(cells[situacaoIdx] || '');
      if (
        statusNorm.includes('cursad') ||
        statusNorm.includes('aprov') ||
        statusNorm.includes('dispens') ||
        statusNorm.includes('conclu') ||
        statusNorm === 'sim' ||
        statusNorm === 'ok' ||
        statusNorm === 'x' ||
        statusNorm === '1'
      ) {
        cursadasSet.add(code);
      }
      if (planejadaIdx >= 0) {
        const planNorm = normalizeText(cells[planejadaIdx] || '');
        if (planNorm === 'sim' || planNorm === 'true' || planNorm === '1' || planNorm === 'x') {
          planejadasSet.add(code);
        }
      } else if (statusNorm.includes('planej') || statusNorm.includes('pretend')) {
        planejadasSet.add(code);
      }
    } else {
      // Plain list or simple spreadsheet without status column: check row keywords or mark codes
      const rowNorm = normalizeText(line);
      const isExplicitNotDone =
        rowNorm.includes('bloquead') || rowNorm.includes('reprov') || rowNorm.includes('trancad');
      if (isExplicitNotDone) continue;

      const isPlanned = rowNorm.includes('planej') || rowNorm.includes('pretend');
      for (const code of matches) {
        if (!materiasMap.has(code)) continue;
        if (isPlanned) planejadasSet.add(code);
        else cursadasSet.add(code);
      }
    }
  }

  const expanded = expandPrerequisites(cursadasSet, materiasMap);
  const filteredPlanejadas = Array.from(planejadasSet).filter((c) => !expanded.has(c));

  return {
    cursadas: Array.from(expanded),
    planejadas: filteredPlanejadas,
  };
}
