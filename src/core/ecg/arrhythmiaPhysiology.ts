import { CORONARY_CASES } from '../content/coronaryCases';
import { computeStageModifiers, NORMAL_LEAD_BASE, sampleBeatMv, sampleEcgAtTimeMv } from './ecgEngine';
import type { LeadShiftProfile, QrsPattern, StageModifiers } from '../types';

export type PhysiologyLead = 'II' | 'V1' | 'V6';

export type PhysiologyArrhythmiaId =
  | 'afib'
  | 'aflutter'
  | 'svt'
  | 'wenckebach'
  | 'av_block_3'
  | 'pvc'
  | 'vt'
  | 'vf';

export type ArrhythmiaGroup = 'supraventricular' | 'av-block' | 'ventricular';

export interface ArrhythmiaPhase {
  id: string;
  start: number;
  end: number;
  label: string;
  color: string;
  title: string;
  description: string;
}

export interface ArrhythmiaMarker {
  timeSec: number;
  label: string;
  yFrac?: number;
}

export interface ArrhythmiaHeartState {
  saActive: boolean;
  atrialMode: 'sinus' | 'afib-chaotic' | 'flutter-reentry' | 'retrograde' | 'idle';
  atrialIntensity: number;
  avNodeMode: 'normal' | 'delay' | 'blocked' | 'reentry' | 'filter' | 'idle';
  avIntensity: number;
  ventricleMode: 'his-purkinje' | 'ectopic-lv' | 'vt-reentry' | 'vf-chaotic' | 'escape-wide' | 'repol' | 'idle';
  ventricleProgress: number;
  blockMarker?: { x: number; y: number; active: boolean };
  ectopicOrigin?: { x: number; y: number; intensity: number };
  reentryLoop?: 'flutter-ra' | 'avnrt-av' | 'vt-lv';
  reentryPhase: number;
  activeLabels: ('sa' | 'av' | 'his' | 'branches' | 'purkinje')[];
  legendNote: string;
}

export interface ArrhythmiaScenarioMeta {
  id: PhysiologyArrhythmiaId;
  group: ArrhythmiaGroup;
  label: string;
  shortLabel: string;
  title: string;
  subtitle: string;
  durationSec: number;
  summaryMetrics: { label: string; value: string }[];
  clinicalNote: string;
  phases: ArrhythmiaPhase[];
  markers: ArrhythmiaMarker[];
}

export const ARRHYTHMIA_ORDER: readonly PhysiologyArrhythmiaId[] = [
  'afib',
  'aflutter',
  'svt',
  'wenckebach',
  'av_block_3',
  'pvc',
  'vt',
  'vf',
];

const AFIB_QRS_TIMES = [
  0.24, 0.74, 1.42, 1.86, 2.58,
  3.14, 3.55, 4.33, 4.81, 5.45,
  5.97, 6.71, 7.16, 7.77, 8.27,
  8.97, 9.43, 10.08,
] as const;
const AFLUTTER_RR_SEC = 0.60;
const AFLUTTER_QRS_TIMES = [0.42, 1.02, 1.62, 2.22] as const;
const SVT_RR_SEC = 0.357;
const WENCKEBACH_BEAT_SEC = 0.85;
const AV3_P_TIMES = [0.12, 0.92, 1.72, 2.52] as const;
const AV3_QRS_TIMES = [0.50, 2.06] as const;
const PVC_BEAT_SEC = 0.80;
const PVC_ONSET_SEC = 2 * PVC_BEAT_SEC + Math.max(0.38, 0.66 * PVC_BEAT_SEC); // ~2.128 с
const VT_RR_SEC = 0.364;
const VT_QRS_TIMES = [0.12, 0.484, 0.848, 1.212, 1.576, 1.940] as const;
const VT_P_TIMES = [0.34, 1.16, 1.98] as const;

const NEUTRAL_STAGE: StageModifiers = computeStageModifiers(0, false);
const NO_PR_OPTIONS = { aivr: false, artifacts: false, rhythmDisorder: 'none' as const };

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function gaussian(t: number, center: number, sigma: number): number {
  const z = (t - center) / sigma;
  return Math.exp(-0.5 * z * z);
}

function pulse(t: number, start: number, end: number): number {
  if (t <= start || t >= end) return 0;
  return Math.sin((Math.PI * (t - start)) / (end - start));
}

/** Узкий суправентрикулярный комплекс QRS–T без зубца P (для ФП, трепетания, АВУРТ). */
function sampleNarrowQrsTMv(
  localTimeSec: number,
  lead: PhysiologyLead,
  opts?: { svtRetroP?: boolean; svtAmplitudeScale?: number }
): number {
  const qrsDur = 0.084;
  const tOnset = 0.145;
  const tPeak = 0.228;
  const tEnd = 0.315;
  if (localTimeSec <= -0.005 || localTimeSec >= tEnd) return 0;

  const base = NORMAL_LEAD_BASE[lead];
  const q = base.q * pulse(localTimeSec, 0, qrsDur * 0.30);
  const r = base.r * pulse(localTimeSec, qrsDur * 0.18, qrsDur * 0.68);
  const s = base.s * pulse(localTimeSec, qrsDur * 0.48, qrsDur);

  // Ретроградная активация предсердий при АВУРТ: псевдо-s в II и псевдо-r' в V1 сразу в точке J
  let retroP = 0;
  if (opts?.svtRetroP) {
    const retroStart = qrsDur - 0.005;
    const retroEnd = qrsDur + 0.048;
    const retroAmp = lead === 'II' ? -0.18 : lead === 'V1' ? 0.22 : -0.07;
    retroP = retroAmp * pulse(localTimeSec, retroStart, retroEnd);
  }

  const tWindow =
    smoothstep(tOnset, tOnset + 0.02, localTimeSec) *
    (1 - smoothstep(tEnd - 0.028, tEnd, localTimeSec));
  const tWave = base.t * gaussian(localTimeSec, tPeak, 0.036) * tWindow;
  const scale = opts?.svtAmplitudeScale ?? 1;
  return (q + r + s + tWave) * scale + retroP;
}

/** Широкий эктопический/замещающий желудочковый комплекс с дискордантным зубцом T. */
function sampleWideVentricularBeatMv(
  localTimeSec: number,
  lead: PhysiologyLead,
  qrsDurSec: number,
  polarityByLead: Record<PhysiologyLead, number>,
  amplitude = 1.15
): number {
  const endSec = qrsDurSec + 0.22;
  if (localTimeSec <= 0 || localTimeSec >= endSec) return 0;

  const pol = polarityByLead[lead];
  const rPart = 1.18 * pulse(localTimeSec, 0, qrsDurSec * 0.68);
  const sPart = -0.46 * pulse(localTimeSec, qrsDurSec * 0.44, qrsDurSec);
  const qrs = pol * amplitude * (rPart + sPart);

  const tOnset = qrsDurSec + 0.03;
  const tPeak = qrsDurSec + 0.125;
  const tWindow =
    smoothstep(tOnset, tOnset + 0.02, localTimeSec) *
    (1 - smoothstep(endSec - 0.03, endSec, localTimeSec));
  const tWave = -pol * 0.36 * gaussian(localTimeSec, tPeak, 0.042) * tWindow;
  return qrs + tWave;
}

function sampleAfibWavesMv(t: number, lead: PhysiologyLead): number {
  const amp = lead === 'V1' ? 0.085 : lead === 'II' ? 0.05 : 0.035;
  const w1 = Math.sin(2 * Math.PI * 6.4 * t + 0.4);
  const w2 = 0.65 * Math.sin(2 * Math.PI * 7.9 * t + 1.9);
  const w3 = 0.45 * Math.sin(2 * Math.PI * 5.3 * t + 3.1);
  return amp * (w1 + w2 + w3) * 0.55;
}

function sampleFlutterWavesMv(t: number, lead: PhysiologyLead): number {
  // Регулярные волны трепетания 300/мин (период 0.20 с): пила в II, острые + в V1
  const period = 0.20;
  const phase = ((t % period) + period) % period / period;
  if (lead === 'II') {
    const saw = phase < 0.72 ? -phase / 0.72 : -1 + (phase - 0.72) / 0.28;
    return (saw + 0.38) * 0.22;
  }
  if (lead === 'V1') {
    return 0.16 * gaussian(phase, 0.22, 0.14) - 0.04;
  }
  return 0.08 * Math.sin(2 * Math.PI * phase - 0.8);
}

function sampleSinusPOnlyMv(localTimeSec: number, lead: PhysiologyLead): number {
  if (localTimeSec <= 0 || localTimeSec >= 0.095) return 0;
  return NORMAL_LEAD_BASE[lead].p * 1.05 * pulse(localTimeSec, 0, 0.095);
}

export function sampleArrhythmiaMv(
  id: PhysiologyArrhythmiaId,
  timeSec: number,
  lead: PhysiologyLead
): number {
  switch (id) {
    case 'afib': {
      let sum = sampleAfibWavesMv(timeSec, lead);
      for (const t0 of AFIB_QRS_TIMES) {
        sum += sampleNarrowQrsTMv(timeSec - t0, lead);
      }
      return sum;
    }
    case 'aflutter': {
      let sum = sampleFlutterWavesMv(timeSec, lead);
      const maxK = Math.max(3, Math.ceil(timeSec / AFLUTTER_RR_SEC) + 1);
      for (let k = 0; k <= maxK; k++) {
        sum += sampleNarrowQrsTMv(timeSec - (0.42 + k * AFLUTTER_RR_SEC), lead);
      }
      return sum;
    }
    case 'svt': {
      let sum = 0;
      const maxK = Math.max(5, Math.ceil(timeSec / SVT_RR_SEC) + 1);
      for (let k = 0; k <= maxK; k++) {
        sum += sampleNarrowQrsTMv(timeSec - (0.16 + k * SVT_RR_SEC), lead, {
          svtRetroP: true,
          svtAmplitudeScale: 0.94,
        });
      }
      return sum;
    }
    case 'wenckebach': {
      return sampleEcgAtTimeMv(timeSec, WENCKEBACH_BEAT_SEC, lead, undefined, NEUTRAL_STAGE, {
        ...NO_PR_OPTIONS,
        rhythmDisorder: 'wenckebach',
      });
    }
    case 'av_block_3': {
      let sum = 0;
      const maxP = Math.max(3, Math.ceil(timeSec / 0.80) + 1);
      for (let k = 0; k <= maxP; k++) {
        sum += sampleSinusPOnlyMv(timeSec - (0.12 + k * 0.80), lead);
      }
      const escPol: Record<PhysiologyLead, number> = { II: 1, V1: -0.9, V6: 0.85 };
      const maxQ = Math.max(1, Math.ceil(timeSec / 1.56) + 1);
      for (let m = 0; m <= maxQ; m++) {
        sum += sampleWideVentricularBeatMv(timeSec - (0.50 + m * 1.56), lead, 0.14, escPol, 1.02);
      }
      return sum;
    }
    case 'pvc': {
      return sampleEcgAtTimeMv(timeSec, PVC_BEAT_SEC, lead, undefined, NEUTRAL_STAGE, {
        ...NO_PR_OPTIONS,
        rhythmDisorder: 'pvc',
      });
    }
    case 'vt': {
      let sum = 0;
      const vtPol: Record<PhysiologyLead, number> = { II: -1, V1: 1.05, V6: -0.95 };
      const maxQ = Math.max(5, Math.ceil(timeSec / VT_RR_SEC) + 1);
      for (let k = 0; k <= maxQ; k++) {
        sum += sampleWideVentricularBeatMv(timeSec - (0.12 + k * VT_RR_SEC), lead, 0.156, vtPol, 1.12);
      }
      // АВ-диссоциация: независимые редкие зубцы P накладываются на цикл
      const maxP = Math.max(2, Math.ceil(timeSec / 0.82) + 1);
      for (let m = 0; m <= maxP; m++) {
        sum += sampleSinusPOnlyMv(timeSec - (0.34 + m * 0.82), lead) * 0.9;
      }
      return sum;
    }
    case 'vf': {
      // Полиморфные хаотичные фибрилляторные осцилляции желудочков без QRS и P
      const gain = lead === 'II' ? 0.56 : lead === 'V1' ? 0.44 : 0.48;
      const env = 0.68 + 0.32 * Math.sin(2 * Math.PI * 0.85 * timeSec + (lead === 'V1' ? 0.9 : 0));
      const a = Math.sin(2 * Math.PI * 4.4 * timeSec + 0.3 * Math.sin(2 * Math.PI * 1.1 * timeSec));
      const b = 0.58 * Math.sin(2 * Math.PI * 5.9 * timeSec + 1.4);
      const c = 0.34 * Math.cos(2 * Math.PI * 3.1 * timeSec + 0.7);
      return gain * env * (a + b + c) * 0.58;
    }
  }
}

export function buildArrhythmiaTrace(
  id: PhysiologyArrhythmiaId,
  lead: PhysiologyLead,
  points = 900
): number[] {
  const dur = ARRHYTHMIA_SCENARIOS[id].durationSec;
  return Array.from({ length: points + 1 }, (_, i) =>
    sampleArrhythmiaMv(id, (dur * i) / points, lead)
  );
}

export const ARRHYTHMIA_SCENARIOS: Record<PhysiologyArrhythmiaId, ArrhythmiaScenarioMeta> = {
  afib: {
    id: 'afib',
    group: 'supraventricular',
    label: 'Фибрилляция предсердий',
    shortLabel: 'ФП',
    title: 'Фибрилляция предсердий (ФП) · Хаотические волны f',
    subtitle: 'Множественные микро-волны re-entry в предсердиях и нерегулярное проведение в АВ-узле',
    durationSec: 3.0,
    summaryMetrics: [
      { label: 'Предсердия', value: 'волны f 380–460/мин' },
      { label: 'Ритм QRS', value: 'абсолютно нерегулярный' },
      { label: 'Зубец P', value: 'отсутствует' },
    ],
    clinicalNote:
      'Отсутствие координированного сокращения предсердий (выпадение зубца P и волны f) снижает предсердный вклад в наполнение ЛЖ и повышает риск тромбоза ушка ЛП.',
    markers: [
      { timeSec: 0.24, label: 'QRS', yFrac: 0.14 },
      { timeSec: 1.06, label: 'волны f', yFrac: 0.72 },
      { timeSec: 1.42, label: 'QRS (узкий)', yFrac: 0.14 },
      { timeSec: 2.24, label: 'пауза RR', yFrac: 0.72 },
    ],
    phases: [
      {
        id: 'afib-f',
        start: 0,
        end: 0.72,
        label: 'Волны f + фильтр АВ',
        color: '#42d0c4',
        title: 'Множественные микро-re-entry в предсердиях',
        description:
          'Вместо импульса из СА-узла по миокарду обоих предсердий циркулируют десятки хаотических волн возбуждения (волны f на изолинии, лучше видны в V1). АВ-узел пропускает лишь часть из них.',
      },
      {
        id: 'afib-short-rr',
        start: 0.72,
        end: 1.80,
        label: 'Короткий и длинный R–R',
        color: '#6daeff',
        title: 'Случайный отбор импульсов АВ-узлом',
        description:
          'Из-за случайного времени рефрактерности АВ-узла интервалы R–R постоянно меняются (500 → 680 → 440 мс). Желудочки возбуждаются по системе Гиса — Пуркинье, поэтому QRS остаётся узким.',
      },
      {
        id: 'afib-pause',
        start: 1.80,
        end: 3.0,
        label: 'Без зубца P',
        color: '#f5b94e',
        title: 'Отсутствие зубцов P на всей ленте',
        description:
          'Между комплексами QRS видны только нерегулярные волны f без изолинии и без зубца P — главное отличие фибрилляции предсердий от частой предсердной экстрасистолии.',
      },
    ],
  },

  aflutter: {
    id: 'aflutter',
    group: 'supraventricular',
    label: 'Трепетание предсердий',
    shortLabel: 'ТП (3:1)',
    title: 'Типичное трепетание предсердий · Проведение 3:1',
    subtitle: 'Единая крупная петля макро-re-entry в правом предсердии 300/мин',
    durationSec: 2.8,
    summaryMetrics: [
      { label: 'Волны F', value: '300/мин (пила в II)' },
      { label: 'Проведение', value: '3:1 · ЧСС 100/мин' },
      { label: 'QRS', value: 'регулярный, узкий' },
    ],
    clinicalNote:
      'Пилообразные волны F (300/мин) лучше всего прослеживаются в отведениях II, III, aVF (отрицательная пила) и V1 (положительные острые зубцы). При проведении 2:1 (150/мин) волны могут прятаться за QRS.',
    markers: [
      { timeSec: 0.16, label: 'F', yFrac: 0.75 },
      { timeSec: 0.42, label: 'QRS', yFrac: 0.14 },
      { timeSec: 0.76, label: 'F · F', yFrac: 0.75 },
      { timeSec: 1.62, label: '3:1', yFrac: 0.14 },
    ],
    phases: [
      {
        id: 'afl-loop',
        start: 0,
        end: 0.95,
        label: 'Петля макро-re-entry (ПП)',
        color: '#42d0c4',
        title: 'Циркуляция фронта по правому предсердию (~300/мин)',
        description:
          'Один устойчивый фронт возбуждения непрерывно вращается в правом предсердии через каво-трикуспидальный перешеек, формируя регулярные пилообразные волны F без плоской изолинии.',
      },
      {
        id: 'afl-3to1',
        start: 0.95,
        end: 1.90,
        label: 'Блок 3:1 в АВ-узле',
        color: '#f5b94e',
        title: 'Физиологический фильтр АВ-узла (3:1)',
        description:
          'АВ-узел не способен проводить 300 импульсов в минуту и пропускает только каждую третью волну F. В результате ритм желудочков составляет ровно 100/мин.',
      },
      {
        id: 'afl-saw',
        start: 1.90,
        end: 2.8,
        label: 'Пилообразные F в II / V1',
        color: '#6daeff',
        title: 'Разная морфология волн F в II и V1',
        description:
          'При типичном трепетании против часовой стрелки в II видны отрицательные пилообразные волны, а в V1 — дискретные положительные волны F.',
      },
    ],
  },

  svt: {
    id: 'svt',
    group: 'supraventricular',
    label: 'АВУРТ (СВТ)',
    shortLabel: 'АВУРТ',
    title: 'АВ-узловая реципрокная тахикардия (АВУРТ / СВТ)',
    subtitle: 'Микро-re-entry внутри АВ-узла (168/мин) с ретроградным зубцом P′',
    durationSec: 2.2,
    summaryMetrics: [
      { label: 'Ритм', value: 'регулярный 168/мин' },
      { label: 'Зубец P′', value: 'ретроградный (псевдо-r′)' },
      { label: 'QRS', value: 'узкий 84 мс' },
    ],
    clinicalNote:
      'Почти одновременная активация желудочков (вниз по Гиса) и предсердий (ретроградно вверх) «прячет» зубец P′ в самом конце QRS: появляется псевдо-s в II и псевдо-r′ в V1.',
    markers: [
      { timeSec: 0.25, label: 'P′', yFrac: 0.72 },
      { timeSec: 0.52, label: '168/мин', yFrac: 0.14 },
      { timeSec: 1.32, label: 'псевдо-r′ (V1)', yFrac: 0.72 },
    ],
    phases: [
      {
        id: 'svt-loop',
        start: 0,
        end: 0.75,
        label: 'Петля в АВ-узле',
        color: '#f5b94e',
        title: 'Медленный и быстрый пути АВ-узла',
        description:
          'Функциональная диссоциация АВ-узла на быстрый (с большим периодом рефрактерности) и медленный путь создаёт устойчивую круговую петлю re-entry частотой 160–180/мин.',
      },
      {
        id: 'svt-retro',
        start: 0.75,
        end: 1.50,
        label: 'Ретроградный P′',
        color: '#42d0c4',
        title: 'Одновременная активация предсердий снизу вверх',
        description:
          'Импульс выходит из петли одновременно вниз к системе Гиса — Пуркинье и вверх к предсердиям, формируя отрицательный P′ (псевдо-s в II) и зазубрину псевдо-r′ в V1.',
      },
      {
        id: 'svt-qrs',
        start: 1.50,
        end: 2.2,
        label: 'Регулярный узкий QRS',
        color: '#6daeff',
        title: 'Строгая регулярность узких комплексов',
        description:
          'Все интервалы R–R одинаковы (357 мс), комплексы QRS узкие — признак наджелудочкового механизма тахикардии.',
      },
    ],
  },

  wenckebach: {
    id: 'wenckebach',
    group: 'av-block',
    label: 'АВ-блокада II (Венкебах)',
    shortLabel: 'Мобитц I',
    title: 'АВ-блокада II степени Мобитц I (периодика Венкебаха)',
    subtitle: 'Утомление АВ-узла: прогрессирующее замедление PR до выпадения QRS',
    durationSec: 3.4,
    summaryMetrics: [
      { label: 'PR подряд', value: '162 → 215 → 268 мс' },
      { label: 'Проведение', value: '4:3 с паузой' },
      { label: 'Уровень', value: 'обычно АВ-узел' },
    ],
    clinicalNote:
      'Ключевой признак — уменьшение интервала PR сразу после паузы по сравнению с циклом до паузы. Часто встречается транзиторно при нижней ишемии или повышенном вагусном тонусе.',
    markers: [
      { timeSec: 0.18, label: 'PR 162', yFrac: 0.14 },
      { timeSec: 1.05, label: 'PR 215', yFrac: 0.14 },
      { timeSec: 1.92, label: 'PR 268', yFrac: 0.14 },
      { timeSec: 2.66, label: 'P без QRS (×)', yFrac: 0.72 },
    ],
    phases: [
      {
        id: 'wb-1',
        start: 0,
        end: 0.85,
        label: '1-й цикл · PR 162 мс',
        color: '#42d0c4',
        title: 'Свежий АВ-узел · нормальный интервал PR',
        description:
          'После паузы АВ-узел успел полностью восстановить возбудимость. Импульс проходит с нормальной задержкой PR 162 мс.',
      },
      {
        id: 'wb-2-3',
        start: 0.85,
        end: 2.55,
        label: 'Удлинение PR 215 → 268 мс',
        color: '#f5b94e',
        title: 'Нарастающее замедление в АВ-узле',
        description:
          'Каждый следующий предсердный импульс застаёт АВ-узел всё менее восстановленным: интервал PR ступенчато удлиняется с 215 мс во втором цикле до 268 мс в третьем.',
      },
      {
        id: 'wb-drop',
        start: 2.55,
        end: 3.4,
        label: 'Блок 4-го P и пауза',
        color: '#ff7676',
        title: 'Полная рефрактерность АВ-узла · выпадение QRS',
        description:
          'Четвёртый синусовый зубец P достигает АВ-узла в абсолютно рефрактерном состоянии (× на схеме) и не проводится на желудочки. За паузой начнётся новый цикл с коротким PR.',
      },
    ],
  },

  av_block_3: {
    id: 'av_block_3',
    group: 'av-block',
    label: 'Полная АВ-блокада III',
    shortLabel: 'АВ-блок III',
    title: 'Полная АВ-блокада III степени (АВ-диссоциация)',
    subtitle: 'Полный перерыв проведения · независимые предсердия и редкий водитель желудочков',
    durationSec: 3.2,
    summaryMetrics: [
      { label: 'Ритм P', value: '75/мин (PP 800 мс)' },
      { label: 'Ритм QRS', value: '38/мин (RR 1560 мс)' },
      { label: 'Связь P–QRS', value: 'отсутствует (×)' },
    ],
    clinicalNote:
      'Ни один импульс от предсердий не проходит к желудочкам (постоянные и не зависящие друг от друга интервалы PP и RR). Широкий редкий замещающий ритм при дистальной блокаде нестабилен и требует ЭКС.',
    markers: [
      { timeSec: 0.14, label: 'P', yFrac: 0.74 },
      { timeSec: 0.53, label: 'QRS (замещ.)', yFrac: 0.14 },
      { timeSec: 0.94, label: 'P', yFrac: 0.74 },
      { timeSec: 1.74, label: 'P', yFrac: 0.74 },
      { timeSec: 2.09, label: 'QRS (замещ.)', yFrac: 0.14 },
    ],
    phases: [
      {
        id: 'av3-block',
        start: 0,
        end: 0.88,
        label: 'Блок × и 1-й замещ. QRS',
        color: '#ff7676',
        title: 'СА-узел (75/мин) заблокирован; сработал нижележащий водитель ритма',
        description:
          'Предсердия сокращаются регулярно от СА-узла (P), но проведение обрывается в АВ-соединении (постоянный ×). Свой редкий ритм генерирует водитель в желудочках.',
      },
      {
        id: 'av3-dissoc',
        start: 0.88,
        end: 1.95,
        label: 'Независимые зубцы P',
        color: '#42d0c4',
        title: 'Предсердно-желудочковая диссоциация',
        description:
          'Зубцы P следуют строго через 800 мс (75/мин) вне всякой связи с комплексами QRS и попадают в случайные участки длинной паузы.',
      },
      {
        id: 'av3-escape',
        start: 1.95,
        end: 3.2,
        label: '2-й замещ. QRS (38/мин)',
        color: '#f5b94e',
        title: 'Редкий идиовентрикулярный замещающий ритм',
        description:
          'Из-за распространения возбуждения из дистального очага по рабочему миокарду замещающий комплекс QRS широк (140 мс), а его частота около 38/мин.',
      },
    ],
  },

  pvc: {
    id: 'pvc',
    group: 'ventricular',
    label: 'ЖЭС (экстрасистолия)',
    shortLabel: 'ЖЭС',
    title: 'Желудочковая экстрасистолия (ЖЭС / PVC)',
    subtitle: 'Преждевременный очаг в желудочке с широким QRS и компенсаторной паузой',
    durationSec: 3.4,
    summaryMetrics: [
      { label: 'Фокус', value: 'очаг в миокарде ЛЖ' },
      { label: 'QRS ЖЭС', value: '144 мс, без P' },
      { label: 'Пауза', value: 'полная компенсаторная' },
    ],
    clinicalNote:
      'Импульс рождается в желудочке раньше срока (без зубца P), идёт в обход ножек Гиса (широкий QRS с дискордантным T) и делает желудочки рефрактерными к очередному синусовому P — возникает полная пауза.',
    markers: [
      { timeSec: 0.28, label: 'синус', yFrac: 0.14 },
      { timeSec: 1.08, label: 'синус', yFrac: 0.14 },
      { timeSec: 2.18, label: 'ЖЭС (без P)', yFrac: 0.14 },
      { timeSec: 2.75, label: 'комп. пауза', yFrac: 0.72 },
    ],
    phases: [
      {
        id: 'pvc-sinus',
        start: 0,
        end: 2.06,
        label: 'Синусовые циклы',
        color: '#42d0c4',
        title: 'Обычное проведение через СА- и АВ-узел',
        description:
          'Первые три сердечных цикла запускаются СА-узлом и проходят обычным путём через АВ-узел и ножки пучка Гиса с нормальной шириной QRS.',
      },
      {
        id: 'pvc-ectopic',
        start: 2.06,
        end: 2.55,
        label: 'Преждевременный очаг ЖЭС',
        color: '#ff7676',
        title: 'Преждевременная деполяризация из миокарда ЛЖ',
        description:
          'Раньше следующего синусового цикла разряжается эктопический очаг в стенке ЛЖ. Возбуждение идёт медленно по рабочему миокарду: нет предшествующего P, QRS широкий (144 мс) с дискордантным T.',
      },
      {
        id: 'pvc-pause',
        start: 2.55,
        end: 3.4,
        label: 'Компенсаторная пауза',
        color: '#f5b94e',
        title: 'Полная компенсаторная пауза и возврат синуса',
        description:
          'Очередной синусовый импульс натыкается на рефрактерный миокард желудочков; синусовый ритм не сбивается, а следующий нормальный QRS возникает строго кратно удвоенному RR.',
      },
    ],
  },

  vt: {
    id: 'vt',
    group: 'ventricular',
    label: 'Желудочковая тахикардия',
    shortLabel: 'ЖТ',
    title: 'Мономорфная желудочковая тахикардия (ЖТ)',
    subtitle: 'Устойчивая петля re-entry вокруг рубца ЛЖ (165/мин) с АВ-диссоциацией',
    durationSec: 2.4,
    summaryMetrics: [
      { label: 'Ритм QRS', value: '165/мин, QRS 156 мс' },
      { label: 'Механизм', value: 're-entry у рубца ЛЖ' },
      { label: 'АВ-диссоц.', value: 'независимые зубцы P' },
    ],
    clinicalNote:
      'Ширококомплексная регулярная тахикардия при ИБС/рубце с вероятностью >80% является ЖТ. АВ-диссоциация (редкие независимые зубцы P) — патогномоничный признак ЖТ.',
    markers: [
      { timeSec: 0.36, label: 'P (диссоц.)', yFrac: 0.74 },
      { timeSec: 0.90, label: 'ЖТ 165/мин', yFrac: 0.14 },
      { timeSec: 1.98, label: 'P (диссоц.)', yFrac: 0.74 },
    ],
    phases: [
      {
        id: 'vt-scar',
        start: 0,
        end: 0.85,
        label: 'Петля re-entry у рубца',
        color: '#ff7676',
        title: 'Круговая циркуляция волны в области постинфарктного рубца ЛЖ',
        description:
          'Участки замедленного проведения на границе рубцовой ткани ЛЖ формируют устойчивый круг re-entry с частотой 165/мин.',
      },
      {
        id: 'vt-dissoc',
        start: 0.85,
        end: 1.65,
        label: 'АВ-диссоциация',
        color: '#f5b94e',
        title: 'Предсердия продолжают редкий независимый синусовый ритм',
        description:
          'СА-узел работает в своём темпе (~73/мин) и не управляет желудочками: редкие зубцы P накладываются на широкие комплексы QRS независимо от них.',
      },
      {
        id: 'vt-wide',
        start: 1.65,
        end: 2.4,
        label: 'Широкие мономорфные QRS',
        color: '#6daeff',
        title: 'Однотипные широкие комплексы (156 мс)',
        description:
          'Каждый виток re-entry активирует желудочки из одной и той же зоны миокарда, поэтому все комплексы QRS широкие и одинаковы по форме.',
      },
    ],
  },

  vf: {
    id: 'vf',
    group: 'ventricular',
    label: 'Фибрилляция желудочков',
    shortLabel: 'ФЖ',
    title: 'Фибрилляция желудочков (ФЖ) · Остановка кровообращения',
    subtitle: 'Хаотические асинхронные волны микро-re-entry в желудочках без выброса крови',
    durationSec: 2.6,
    summaryMetrics: [
      { label: 'Осцилляции', value: '260–380/мин (хаос)' },
      { label: 'QRS / P', value: 'не дифференцируются' },
      { label: 'Гемодинамика', value: 'нет сердечного выброса' },
    ],
    clinicalNote:
      'Электрическая активность желудочков полностью дезорганизована (хаотичное дрожание волокон). Неотложное состояние остановки кровообращения: показаны немедленная СЛР и ранняя дефибрилляция.',
    markers: [
      { timeSec: 0.65, label: 'нет QRS', yFrac: 0.14 },
      { timeSec: 1.55, label: 'волны ФЖ (хаос)', yFrac: 0.74 },
    ],
    phases: [
      {
        id: 'vf-chaos',
        start: 0,
        end: 1.3,
        label: 'Множественные микро-волны',
        color: '#ff7676',
        title: 'Дезорганизация деполяризации желудочков',
        description:
          'Одновременно в правом и левом желудочках блуждают десятки фрагментированных волн re-entry. Единой проводящей последовательности больше нет.',
      },
      {
        id: 'vf-arrest',
        start: 1.3,
        end: 2.6,
        label: 'Полиморфные волны · нет выброса',
        color: '#f5b94e',
        title: 'Исчезновение комплексов QRS и механической систолы',
        description:
          'На ЭКГ видны только беспорядочные волны меняющейся амплитуды и частоты. Миокард не сокращается синхронно, кровоток остановлен — требуется немедленная дефибрилляция.',
      },
    ],
  },
};

export function getArrhythmiaPhase(
  id: PhysiologyArrhythmiaId,
  timeSec: number
): ArrhythmiaPhase {
  const phases = ARRHYTHMIA_SCENARIOS[id].phases;
  return phases.find((p) => timeSec < p.end) ?? phases[phases.length - 1];
}

function nearestEventOffset(timeSec: number, eventTimes: readonly number[], windowSec: number): number | null {
  for (const t0 of eventTimes) {
    const dt = timeSec - t0;
    if (dt >= 0 && dt <= windowSec) {
      return dt / windowSec;
    }
  }
  return null;
}

export function getArrhythmiaHeartState(
  id: PhysiologyArrhythmiaId,
  timeSec: number
): ArrhythmiaHeartState {
  switch (id) {
    case 'afib': {
      const qrsFrac = nearestEventOffset(timeSec, AFIB_QRS_TIMES, 0.24);
      const inQrs = qrsFrac !== null && qrsFrac < 0.42;
      const inRepol = qrsFrac !== null && qrsFrac >= 0.42;
      return {
        saActive: false,
        atrialMode: 'afib-chaotic',
        atrialIntensity: 0.7 + 0.3 * Math.sin(timeSec * 8),
        avNodeMode: inQrs ? 'normal' : 'filter',
        avIntensity: inQrs ? 0.95 : 0.45,
        ventricleMode: inQrs ? 'his-purkinje' : inRepol ? 'repol' : 'idle',
        ventricleProgress: inQrs ? qrsFrac! / 0.42 : inRepol ? (qrsFrac! - 0.42) / 0.58 : 0,
        reentryPhase: (timeSec * 2.2) % 1,
        activeLabels: inQrs ? ['av', 'his', 'branches', 'purkinje'] : ['av'],
        legendNote: 'Волны микро-re-entry в предсердиях; АВ-узел пропускает импульсы случайно.',
      };
    }
    case 'aflutter': {
      const qrsFrac = nearestEventOffset(timeSec, AFLUTTER_QRS_TIMES, 0.25);
      const inQrs = qrsFrac !== null && qrsFrac < 0.40;
      const inRepol = qrsFrac !== null && qrsFrac >= 0.40;
      return {
        saActive: false,
        atrialMode: 'flutter-reentry',
        atrialIntensity: 0.9,
        avNodeMode: inQrs ? 'normal' : 'filter',
        avIntensity: inQrs ? 0.95 : 0.42,
        ventricleMode: inQrs ? 'his-purkinje' : inRepol ? 'repol' : 'idle',
        ventricleProgress: inQrs ? qrsFrac! / 0.40 : inRepol ? (qrsFrac! - 0.40) / 0.60 : 0,
        reentryLoop: 'flutter-ra',
        reentryPhase: (timeSec / 0.40) % 1,
        activeLabels: inQrs ? ['av', 'his', 'branches', 'purkinje'] : ['av'],
        legendNote: 'Устойчивое кольцо макро-re-entry в правом предсердии (300/мин), проведение 3:1.',
      };
    }
    case 'svt': {
      const cyclePos = (timeSec % SVT_RR_SEC) / SVT_RR_SEC;
      const inQrs = cyclePos >= 0.14 && cyclePos < 0.42;
      const inRetro = cyclePos >= 0.34 && cyclePos < 0.56;
      const inRepol = cyclePos >= 0.42 && cyclePos < 0.88;
      return {
        saActive: false,
        atrialMode: inRetro ? 'retrograde' : 'idle',
        atrialIntensity: inRetro ? 0.88 : 0.2,
        avNodeMode: 'reentry',
        avIntensity: 1.0,
        ventricleMode: inQrs ? 'his-purkinje' : inRepol ? 'repol' : 'idle',
        ventricleProgress: inQrs ? (cyclePos - 0.14) / 0.28 : inRepol ? (cyclePos - 0.42) / 0.46 : 0,
        reentryLoop: 'avnrt-av',
        reentryPhase: cyclePos,
        activeLabels: ['av', 'his', 'branches'],
        legendNote: 'Микро-re-entry внутри АВ-узла (168/мин): импульс идёт вниз к ЛЖ/ПЖ и ретроградно вверх в предсердия.',
      };
    }
    case 'wenckebach': {
      const cycle = Math.floor(timeSec / WENCKEBACH_BEAT_SEC) % 4;
      const local = timeSec - Math.floor(timeSec / WENCKEBACH_BEAT_SEC) * WENCKEBACH_BEAT_SEC;
      const prList = [0.162, 0.215, 0.268];
      if (cycle === 3) {
        // Заблокированный 4-й зубец P на 0.02..0.12
        const blocked = local >= 0.10 && local <= 0.68;
        return {
          saActive: local < 0.04,
          atrialMode: local < 0.16 ? 'sinus' : 'idle',
          atrialIntensity: local < 0.16 ? Math.sin((Math.PI * local) / 0.16) : 0,
          avNodeMode: blocked ? 'blocked' : 'idle',
          avIntensity: blocked ? 1.0 : 0.2,
          ventricleMode: 'idle',
          ventricleProgress: 0,
          blockMarker: { x: 155, y: 129, active: blocked },
          reentryPhase: 0,
          activeLabels: blocked ? ['sa', 'av'] : ['sa'],
          legendNote: '× — 4-й синусовый импульс заблокирован в рефрактерном АВ-узле (выпадение QRS).',
        };
      }
      const pr = prList[cycle];
      const pOn = 0.02;
      const pEnd = 0.12;
      const qrsOn = pOn + pr;
      const jTime = qrsOn + 0.088;
      const tEnd = qrsOn + 0.375;
      if (local < pEnd) {
        return {
          saActive: local < pOn + 0.03,
          atrialMode: 'sinus',
          atrialIntensity: local > pOn ? pulse(local, pOn, pEnd) : 0.7,
          avNodeMode: 'normal',
          avIntensity: 0.3,
          ventricleMode: 'idle',
          ventricleProgress: 0,
          reentryPhase: 0,
          activeLabels: ['sa'],
          legendNote: `Цикл ${cycle + 1} из 3 перед паузой: интервал PR = ${Math.round(pr * 1000)} мс.`,
        };
      }
      if (local < qrsOn) {
        return {
          saActive: false,
          atrialMode: 'idle',
          atrialIntensity: 0,
          avNodeMode: cycle === 0 ? 'normal' : 'delay',
          avIntensity: 0.75 + cycle * 0.1,
          ventricleMode: 'idle',
          ventricleProgress: 0,
          reentryPhase: 0,
          activeLabels: ['av'],
          legendNote: `Задержка проведения в АВ-узле (PR = ${Math.round(pr * 1000)} мс).`,
        };
      }
      if (local < jTime) {
        return {
          saActive: false,
          atrialMode: 'idle',
          atrialIntensity: 0,
          avNodeMode: 'idle',
          avIntensity: 0.2,
          ventricleMode: 'his-purkinje',
          ventricleProgress: (local - qrsOn) / (jTime - qrsOn),
          reentryPhase: 0,
          activeLabels: ['his', 'branches', 'purkinje'],
          legendNote: `Проведение по пучку Гиса после PR ${Math.round(pr * 1000)} мс.`,
        };
      }
      return {
        saActive: false,
        atrialMode: 'idle',
        atrialIntensity: 0,
        avNodeMode: 'idle',
        avIntensity: 0.1,
        ventricleMode: local < tEnd ? 'repol' : 'idle',
        ventricleProgress: local < tEnd ? (local - jTime) / (tEnd - jTime) : 0,
        reentryPhase: 0,
        activeLabels: [],
        legendNote: `Цикл ${cycle + 1} из 3: реполяризация желудочков (PR был ${Math.round(pr * 1000)} мс).`,
      };
    }
    case 'av_block_3': {
      const pFrac = nearestEventOffset(timeSec, AV3_P_TIMES, 0.14);
      const vFrac = nearestEventOffset(timeSec, AV3_QRS_TIMES, 0.42);
      const inQrs = vFrac !== null && vFrac < 0.36;
      const inRepol = vFrac !== null && vFrac >= 0.36;
      return {
        saActive: pFrac !== null && pFrac < 0.35,
        atrialMode: pFrac !== null ? 'sinus' : 'idle',
        atrialIntensity: pFrac !== null ? Math.sin(Math.PI * pFrac) : 0,
        avNodeMode: 'blocked',
        avIntensity: 0.9,
        ventricleMode: inQrs ? 'escape-wide' : inRepol ? 'repol' : 'idle',
        ventricleProgress: inQrs ? vFrac! / 0.36 : inRepol ? (vFrac! - 0.36) / 0.64 : 0,
        blockMarker: { x: 162, y: 141, active: true },
        ectopicOrigin: { x: 186, y: 204, intensity: inQrs ? 1.0 : 0.32 },
        reentryPhase: 0,
        activeLabels: pFrac !== null ? ['sa', 'av'] : ['av'],
        legendNote: '× — полный блок АВ-соединения; предсердия (75/мин) и замещающий очаг (38/мин) работают независимо.',
      };
    }
    case 'pvc': {
      const inPvc = timeSec >= PVC_ONSET_SEC && timeSec <= PVC_ONSET_SEC + 0.42;
      if (inPvc) {
        const dt = timeSec - PVC_ONSET_SEC;
        const inQrs = dt < 0.15;
        return {
          saActive: false,
          atrialMode: 'idle',
          atrialIntensity: 0,
          avNodeMode: 'idle',
          avIntensity: 0.15,
          ventricleMode: inQrs ? 'ectopic-lv' : 'repol',
          ventricleProgress: inQrs ? dt / 0.15 : (dt - 0.15) / 0.27,
          ectopicOrigin: { x: 230, y: 218, intensity: inQrs ? 1.0 : 0.45 },
          reentryPhase: 0,
          activeLabels: [],
          legendNote: 'Эктопический разряд из миокарда ЛЖ: медленное проведение в обход ножек Гиса (широкий QRS 144 мс).',
        };
      }
      if (timeSec > PVC_ONSET_SEC + 0.42 && timeSec < 4 * PVC_BEAT_SEC) {
        return {
          saActive: false,
          atrialMode: 'idle',
          atrialIntensity: 0,
          avNodeMode: 'blocked',
          avIntensity: 0.5,
          ventricleMode: 'idle',
          ventricleProgress: 0,
          ectopicOrigin: { x: 230, y: 218, intensity: 0.2 },
          reentryPhase: 0,
          activeLabels: [],
          legendNote: 'Полная компенсаторная пауза после ЖЭС до следующего синусового цикла.',
        };
      }
      const local = timeSec - Math.floor(timeSec / PVC_BEAT_SEC) * PVC_BEAT_SEC;
      const inAtria = local >= 0.03 && local < 0.13;
      const inAv = local >= 0.13 && local < 0.195;
      const inQrs = local >= 0.195 && local < 0.285;
      const inRepol = local >= 0.285 && local < 0.57;
      return {
        saActive: local < 0.06,
        atrialMode: inAtria ? 'sinus' : 'idle',
        atrialIntensity: inAtria ? pulse(local, 0.03, 0.13) : 0,
        avNodeMode: inAv ? 'normal' : 'idle',
        avIntensity: inAv ? 0.9 : 0.2,
        ventricleMode: inQrs ? 'his-purkinje' : inRepol ? 'repol' : 'idle',
        ventricleProgress: inQrs ? (local - 0.195) / 0.09 : inRepol ? (local - 0.285) / 0.285 : 0,
        reentryPhase: 0,
        activeLabels: inAtria ? ['sa'] : inAv ? ['av'] : inQrs ? ['his', 'branches', 'purkinje'] : [],
        legendNote: 'Обычный синусовый цикл перед и после ЖЭС.',
      };
    }
    case 'vt': {
      const pFrac = nearestEventOffset(timeSec, VT_P_TIMES, 0.14);
      const qrsFrac = nearestEventOffset(timeSec, VT_QRS_TIMES, VT_RR_SEC);
      const inQrs = qrsFrac !== null && qrsFrac < 0.44;
      const inRepol = qrsFrac !== null && qrsFrac >= 0.44;
      return {
        saActive: pFrac !== null && pFrac < 0.3,
        atrialMode: pFrac !== null ? 'sinus' : 'idle',
        atrialIntensity: pFrac !== null ? Math.sin(Math.PI * pFrac) : 0,
        avNodeMode: 'blocked',
        avIntensity: 0.55,
        ventricleMode: inQrs ? 'vt-reentry' : inRepol ? 'repol' : 'vt-reentry',
        ventricleProgress: inQrs ? qrsFrac! / 0.44 : 0.5,
        ectopicOrigin: { x: 224, y: 214, intensity: 0.95 },
        reentryLoop: 'vt-lv',
        reentryPhase: (timeSec / VT_RR_SEC) % 1,
        activeLabels: pFrac !== null ? ['sa'] : [],
        legendNote: 'Петля re-entry вокруг зоны рубца в ЛЖ (165/мин); СА-узел работает независимо (АВ-диссоциация).',
      };
    }
    case 'vf': {
      return {
        saActive: false,
        atrialMode: 'idle',
        atrialIntensity: 0,
        avNodeMode: 'idle',
        avIntensity: 0.15,
        ventricleMode: 'vf-chaotic',
        ventricleProgress: (timeSec * 3.1) % 1,
        reentryPhase: (timeSec * 3.4) % 1,
        activeLabels: [],
        legendNote: 'Хаотические множественные микро-волны возбуждения в обоих желудочках; синхронная систола отсутствует.',
      };
    }
  }
}

export type PhysiologyStripSource =
  | { kind: 'conduction'; pattern: QrsPattern }
  | { kind: 'arrhythmia'; id: PhysiologyArrhythmiaId };

const RBBB_PHYSIOLOGY_LEADS: Partial<Record<PhysiologyLead, LeadShiftProfile>> = {
  V1: { stMm: -0.7, shape: 'downsloping', fixedSt: true, tDiscordant: -0.25 },
};

export function buildPhysiologyStripTrace(
  source: PhysiologyStripSource,
  lead: PhysiologyLead,
  durationSec: number,
  sampleRateHz = 125
): number[] {
  const totalSamples = Math.max(1, Math.round(durationSec * sampleRateHz));
  if (source.kind === 'arrhythmia') {
    return Array.from({ length: totalSamples + 1 }, (_, index) =>
      sampleArrhythmiaMv(source.id, (durationSec * index) / totalSamples, lead)
    );
  }
  const rrSec = 60 / 72;
  const profile =
    source.pattern === 'lbbb'
      ? CORONARY_CASES.lbbb_benign.leads[lead]
      : source.pattern === 'rbbb'
        ? RBBB_PHYSIOLOGY_LEADS[lead]
        : undefined;
  return Array.from({ length: totalSamples + 1 }, (_, index) =>
    sampleBeatMv((durationSec * index) / totalSamples, rrSec, lead, profile, NEUTRAL_STAGE, {
      aivr: false,
      artifacts: false,
      qrsPattern: source.pattern,
    })
  );
}

export interface PhysiologyKeyCard {
  mechanismBadge: string;
  criteria: string[];
  differential: string;
}

export const PHYSIOLOGY_KEY_CARDS: Record<QrsPattern | PhysiologyArrhythmiaId, PhysiologyKeyCard> = {
  normal: {
    mechanismBadge: 'Синусовый ритм · нормальное проведение',
    criteria: [
      'Зубец P положителен в II, перед каждым QRS; постоянный PR 120–200 мс (здесь 162 мс).',
      'Узкий QRS < 100 мс (88 мс): rS в V1 и qRs в V6, сегмент ST на изолинии.',
    ],
    differential: 'Синусовая аритмия дыхательного генеза, ускоренный предсердный ритм.',
  },
  rbbb: {
    mechanismBadge: 'Задержка правой ножки пучка Гиса',
    criteria: [
      'Расширенный QRS ≥ 120 мс (136 мс), нормальный интервал PR.',
      'Трёхфазный комплекс rsR′ (M-образный) в V1 и широкий конечный S ≥ 40 мс в I, V6.',
    ],
    differential: 'Синдром Бругада (подъём ST типа «свод» в V1–V2), неполная БПНПГ (QRS < 120 мс).',
  },
  lbbb: {
    mechanismBadge: 'Полная блокада левой ножки пучка Гиса',
    criteria: [
      'QRS ≥ 120 мс (148 мс), глубокий широкий rS/QS в V1–V2 и монофазный R без q в V6.',
      'Пропорциональная вторичная дискордантность ST–T (|ST / S| < 0,25).',
    ],
    differential: 'ОИМ на фоне БЛНПГ (критерии Сгарбосса / Смита), ритм правожелудочкового ЭКС.',
  },
  afib: {
    mechanismBadge: 'Множественное предсердное микро-re-entry',
    criteria: [
      'Отсутствуют зубцы P; вместо изолинии — хаотические волны f (лучше видны в V1).',
      'Абсолютно нерегулярные интервалы R–R при узком комплексе QRS.',
    ],
    differential: 'Частая предсердная экстрасистолия, трепетание предсердий с переменным блоком.',
  },
  aflutter: {
    mechanismBadge: 'Макро-re-entry в правом предсердии (300/мин)',
    criteria: [
      'Регулярные пилообразные волны F ~300/мин в II, III, aVF и положительные пики в V1.',
      'Фиксированное проведение через АВ-узел (здесь 3:1 → 100 уд/мин), плоской изолинии нет.',
    ],
    differential: 'Синусовая тахикардия или АВУРТ (при скрытых волнах F на фоне проведения 2:1).',
  },
  svt: {
    mechanismBadge: 'Re-entry по быстрому/медленному пути АВ-узла',
    criteria: [
      'Строго регулярная тахикардия 150–200/мин (168/мин) с узким QRS.',
      'Ретроградный P′ в конце QRS: псевдо-s в II и зазубрина псевдо-r′ в V1.',
    ],
    differential: 'Ортодромная АВРТ (WPW), трепетание предсердий 2:1, синусовая тахикардия.',
  },
  wenckebach: {
    mechanismBadge: 'АВ-блокада II ст. Мобитц I (уровень АВ-узла)',
    criteria: [
      'Постепенное удлинение PR от цикла к циклу (162 → 215 → 268 мс) до выпадения QRS.',
      'Интервал PR сразу после паузы короче, чем интервал PR перед паузой.',
    ],
    differential: 'АВ-блокада II ст. Мобитц II (постоянный PR до выпадения QRS), блокированная предсердная экстрасистолия.',
  },
  av_block_3: {
    mechanismBadge: 'Полный перерыв АВ-проведения + замещающий очаг',
    criteria: [
      'Полная АВ-диссоциация: предсердия (PP 800 мс) и желудочки (RR 1560 мс) не связаны.',
      'Редкий регулярный замещающий ритм (~38/мин) с широким QRS при дистальном очаге.',
    ],
    differential: 'Высокостепенная АВ-блокада 2:1 / 3:1, узловой ускоренный ритм с интерференционной АВ-диссоциацией.',
  },
  pvc: {
    mechanismBadge: 'Преждевременный эктопический фокус в миокарде ЛЖ',
    criteria: [
      'Внеочередной широкий (> 120 мс) деформированный QRS без предшествующего зубца P.',
      'Дискордантный T и полная компенсаторная пауза (расстояние вокруг ЖЭС ≈ 2 × RR).',
    ],
    differential: 'Предсердная экстрасистола с аберрацией по ПНПГ (обычно виден ранний P′ на предшествующем T).',
  },
  vt: {
    mechanismBadge: 'Устойчивое re-entry вокруг постинфарктного рубца ЛЖ',
    criteria: [
      'Регулярные частые широкие мономорфные комплексы (165/мин, QRS 156 мс).',
      'АВ-диссоциация: редкие независимые зубцы P, не связанные с комплексами QRS.',
    ],
    differential: 'СВТ с аберрантным проведением или на фоне исходной БПНПГ/БЛНПГ (при ИБС трактуют в пользу ЖТ).',
  },
  vf: {
    mechanismBadge: 'Фрагментированная хаотическая активация желудочков',
    criteria: [
      'Беспорядочные полиморфные волны 260–380/мин разной амплитуды и ширины.',
      'Комплексы QRS, зубцы P, T и изолиния не определяются; пульс и выброс отсутствуют.',
    ],
    differential: 'Полиморфная ЖТ типа «пируэт» (torsades de pointes), грубый сетевой/двигательный артефакт (проверить пульс и сознание!).',
  },
};
