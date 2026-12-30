import type { GradeCustomizada } from '../types/materia';

export interface CurriculoBuiltIn {
  id: string;
  cursoKey: 'ec' | 'enp' | 'ee' | 'si' | 'ia';
  cursoNome: string;
  cursoCurto: string;
  curriculoTag: string;
  curriculoLabel: string;
  campus: string;
}

export const BUILTIN_GRADES: CurriculoBuiltIn[] = [
  {
    id: '2024_1',
    cursoKey: 'ec',
    cursoNome: 'Engenharia de Computação',
    cursoCurto: 'Eng. de Computação',
    curriculoTag: '2024/1',
    curriculoLabel: '2024/1 (Novo · Currículo 2)',
    campus: 'Campus João Monlevade (ICEA)',
  },
  {
    id: '2023_2',
    cursoKey: 'ec',
    cursoNome: 'Engenharia de Computação',
    cursoCurto: 'Eng. de Computação',
    curriculoTag: '2023/2',
    curriculoLabel: 'Até 2023/2 (Antigo · Currículo 1)',
    campus: 'Campus João Monlevade (ICEA)',
  },
  {
    id: 'enp_2023_1',
    cursoKey: 'enp',
    cursoNome: 'Engenharia de Produção',
    cursoCurto: 'Eng. de Produção',
    curriculoTag: '2023/1',
    curriculoLabel: '2023/1 (Atual · Currículo 3)',
    campus: 'Campus João Monlevade (ICEA)',
  },
  {
    id: 'enp_2019_1',
    cursoKey: 'enp',
    cursoNome: 'Engenharia de Produção',
    cursoCurto: 'Eng. de Produção',
    curriculoTag: '2019/1',
    curriculoLabel: '2019/1 (Até 2022/2 · Currículo 2)',
    campus: 'Campus João Monlevade (ICEA)',
  },
  {
    id: 'ee_2026_2',
    cursoKey: 'ee',
    cursoNome: 'Engenharia Elétrica',
    cursoCurto: 'Eng. Elétrica',
    curriculoTag: '2026/2',
    curriculoLabel: 'Currículo Vigente (Currículo 2)',
    campus: 'Campus João Monlevade (ICEA)',
  },
  {
    id: 'si_2024_1',
    cursoKey: 'si',
    cursoNome: 'Sistemas de Informação',
    cursoCurto: 'Sistemas de Informação',
    curriculoTag: '2025/2',
    curriculoLabel: 'A partir de 2024/1 (Currículo 3)',
    campus: 'Campus João Monlevade (ICEA)',
  },
  {
    id: 'si_2023_2',
    cursoKey: 'si',
    cursoNome: 'Sistemas de Informação',
    cursoCurto: 'Sistemas de Informação',
    curriculoTag: '2023/2',
    curriculoLabel: 'Até 2023/2 (Antigo · Currículo 2)',
    campus: 'Campus João Monlevade (ICEA)',
  },
  {
    id: 'ia_2026_1',
    cursoKey: 'ia',
    cursoNome: 'Inteligência Artificial',
    cursoCurto: 'Inteligência Artificial',
    curriculoTag: '2026/1',
    curriculoLabel: '2026/1 (Novo Curso · Currículo 1)',
    campus: 'Campus João Monlevade (ICEA)',
  },
];

export const ICEA_COURSES: Array<{
  key: 'ec' | 'enp' | 'ee' | 'si' | 'ia';
  label: string;
  defaultGradeId: string;
}> = [
  { key: 'ec', label: 'Eng. de Computação', defaultGradeId: '2024_1' },
  { key: 'enp', label: 'Eng. de Produção', defaultGradeId: 'enp_2023_1' },
  { key: 'ee', label: 'Eng. Elétrica', defaultGradeId: 'ee_2026_2' },
  { key: 'si', label: 'Sistemas de Informação', defaultGradeId: 'si_2024_1' },
  { key: 'ia', label: 'Inteligência Artificial', defaultGradeId: 'ia_2026_1' },
];

export function isBuiltInGradeId(gradeId: string): boolean {
  return BUILTIN_GRADES.some((g) => g.id === gradeId);
}

export function getBuiltInGradeMeta(gradeId: string): CurriculoBuiltIn | undefined {
  return BUILTIN_GRADES.find((g) => g.id === gradeId);
}

export function resolveActiveGradeSummary(
  gradeId: string,
  customGrade: GradeCustomizada | null
): { cursoLabel: string; curriculoTag: string; campusLabel: string } {
  if (customGrade) {
    return {
      cursoLabel: customGrade.curso,
      curriculoTag: customGrade.curriculo || 'PDF',
      campusLabel: customGrade.campus || 'Campus João Monlevade (ICEA)',
    };
  }
  const builtIn = getBuiltInGradeMeta(gradeId) || BUILTIN_GRADES[0];
  return {
    cursoLabel: `${builtIn.cursoNome} — ${builtIn.curriculoTag}`,
    curriculoTag: builtIn.curriculoTag,
    campusLabel: builtIn.campus,
  };
}
