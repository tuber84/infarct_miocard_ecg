import type { CaseId } from '../core/types';

export const STEMI_CASES: CaseId[] = [
  'lad_prox',
  'lad_mid',
  'lad_wrap',
  'd1',
  'rca_prox',
  'rca_dist',
  'pda',
  'lcx',
  'posterior',
];

export const NSTEMI_CASES: CaseId[] = [
  'nstemi_antlat',
  'nstemi_inf',
  'nstemi_tinv',
  'wellens_a',
  'wellens_b',
  'de_winter',
  'lmca',
];

export const MIMIC_CASES: CaseId[] = [
  'lbbb_sgarbossa',
  'lbbb_benign',
  'pericarditis',
  'early_repol',
  'takotsubo',
];

export const CHIP_LABELS: Partial<Record<CaseId, string>> = {
  lad_prox: 'ПМЖВ прокс.',
  lad_mid: 'ПМЖВ сред.',
  lad_wrap: 'ПМЖВ дист.',
  d1: 'ДВ1 (D1)',
  rca_prox: 'ПКА прокс.',
  rca_dist: 'ПКА дист.',
  pda: 'ЗМЖВ (PDA)',
  lcx: 'ОВ / ВТК',
  posterior: 'Задний ИМ',
  nstemi_antlat: 'ИМбпST передн.',
  nstemi_inf: 'ИМбпST нижн.',
  nstemi_tinv: 'ИМбпST (T↓)',
  wellens_a: 'Велленс A',
  wellens_b: 'Велленс B',
  de_winter: 'де Винтер',
  lmca: 'Ствол ЛКА',
  lbbb_sgarbossa: 'БЛНПГ + ОИМ (Смит)',
  lbbb_benign: 'БЛНПГ (без ОИМ)',
  pericarditis: 'Перикардит',
  early_repol: 'СРРЖ (J-notch)',
  takotsubo: 'Такоцубо',
  normal: 'Норма',
};
