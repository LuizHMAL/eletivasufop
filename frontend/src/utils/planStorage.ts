import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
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
  gradeId?: string;
  gradeCustomizada?: GradeCustomizada;
  aviso?: string;
}

export function extractImportMetadata(filename: string, rawContent: string): {
  gradeId?: string;
  codigos: string[];
  gradeCustomizada?: GradeCustomizada;
} {
  const lowerName = filename.toLowerCase();
  const trimmed = rawContent.replace(/^\uFEFF/, '').trim();

  if (lowerName.endsWith('.json') || trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return { codigos: parsed.map((c) => String(c).trim().toUpperCase()) };
      }
      const curs = Array.isArray(parsed.cursadas) ? parsed.cursadas : [];
      const plan = Array.isArray(parsed.planejadas) ? parsed.planejadas : [];
      const allCodes = Array.from(
        new Set([...curs, ...plan].map((c) => String(c).trim().toUpperCase()))
      );
      return {
        gradeId: typeof parsed.gradeId === 'string' ? parsed.gradeId : undefined,
        codigos: allCodes,
        gradeCustomizada: parsed.gradeCustomizada,
      };
    } catch {
      return { codigos: [] };
    }
  }

  // CSV / Sheets / XLSX convertido: procura coluna GradeId opcional + todos os códigos UFOP
  const gradeMatch = trimmed.match(/\b(2024_1|2023_2|enp_2023_1|enp_2019_1|ee_2026_2|si_2024_1|si_2023_2|ia_2026_1)\b/i);
  const codeMatches = trimmed.toUpperCase().match(CODE_REGEX) || [];
  return {
    gradeId: gradeMatch ? gradeMatch[1].toLowerCase() : undefined,
    codigos: Array.from(new Set(codeMatches)),
  };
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
  cursoLabel: string,
  gradeId?: string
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
    'GradeId',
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
      gradeId || '',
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

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();

  // Cabeçalho institucional UFOP
  doc.setFillColor(109, 24, 32);
  doc.rect(0, 0, pageW, 28, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text('Planejamento de Matrícula — Eletivas UFOP', 14, 12);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(
    `${cursoLabel} · ${campusLabel} · Gerado em ${new Date().toLocaleDateString('pt-BR')}`,
    14,
    20
  );

  // Cards de resumo (KPIs)
  const kpiY = 34;
  const kpiW = (pageW - 28 - 8) / 3;
  const kpis = [
    { val: String(cursadas.length), lbl: 'Disciplinas Cursadas' },
    { val: String(planList.length), lbl: 'Planejadas p/ Próximo Semestre' },
    { val: String(disponiveis.length), lbl: 'Disponíveis Agora' },
  ];
  kpis.forEach((k, idx) => {
    const x = 14 + idx * (kpiW + 4);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.rect(x, kpiY, kpiW, 17, 'FD');
    doc.setFillColor(109, 24, 32);
    doc.rect(x, kpiY, 2, 17, 'F');
    doc.setTextColor(22, 26, 56);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.text(k.val, x + 5, kpiY + 8);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    doc.text(k.lbl, x + 5, kpiY + 14);
  });

  let curY = 58;
  const addSection = (title: string, list: MateriaStatus[]) => {
    if (curY > 255) {
      doc.addPage();
      curY = 18;
    }
    doc.setTextColor(109, 24, 32);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11.5);
    doc.text(`${title} (${list.length})`, 14, curY);
    curY += 3;

    if (list.length === 0) {
      doc.setTextColor(100, 116, 139);
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(9);
      doc.text('Nenhuma disciplina nesta categoria.', 14, curY + 5);
      curY += 12;
      return;
    }

    autoTable(doc, {
      startY: curY,
      margin: { left: 14, right: 14 },
      head: [['Código', 'Disciplina', 'Tipo', 'CHS', 'Pré-requisitos']],
      body: list.map((m) => [
        m.codigo,
        m.nome,
        m.obrigatoria ? `Obrigatória (${m.periodo || '-'}º)` : 'Eletiva',
        m.chs || '60/0',
        m.prerequisitos.join(', ') || '—',
      ]),
      styles: { fontSize: 8.5, cellPadding: 2.4, textColor: [27, 31, 59] },
      headStyles: { fillColor: [22, 26, 56], textColor: [255, 255, 255], fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      columnStyles: {
        0: { cellWidth: 20, fontStyle: 'bold' },
        2: { cellWidth: 32 },
        3: { cellWidth: 15, halign: 'center' },
        4: { cellWidth: 36 },
      },
    });

    const lastAutoTable = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable;
    curY = (lastAutoTable?.finalY || curY + 20) + 9;
  };

  if (planList.length > 0) {
    addSection('Planejadas para o Próximo Semestre', planList);
  }
  addSection('Disciplinas Disponíveis', disponiveis);
  addSection('Disciplinas Já Cursadas', cursadas);

  const slug = sanitizeSlug(cursoLabel) || 'grade_ufop';
  const datePart = new Date().toISOString().slice(0, 10);
  doc.save(`planejamento_${slug}_${datePart}.pdf`);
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
