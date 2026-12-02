import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Pause, Play, RotateCcw } from 'lucide-react';
import { CORONARY_CASES } from '../core/content/coronaryCases';
import {
  ARRHYTHMIA_ORDER,
  ARRHYTHMIA_SCENARIOS,
  PHYSIOLOGY_KEY_CARDS,
  buildArrhythmiaTrace,
  getArrhythmiaHeartState,
  getArrhythmiaPhase,
  type ArrhythmiaHeartState,
  type ArrhythmiaPhase,
  type ArrhythmiaScenarioMeta,
  type PhysiologyArrhythmiaId,
  type PhysiologyLead,
  type PhysiologyStripSource,
} from '../core/ecg/arrhythmiaPhysiology';
import { PhysiologyEcgStrip } from './PhysiologyEcgStrip';
import { computeStageModifiers, getBeatTiming, sampleBeatMv } from '../core/ecg/ecgEngine';
import type { LeadShiftProfile, QrsPattern } from '../core/types';

const HEART_RATE = 72;
const RR = 60 / HEART_RATE;
const milliseconds = (seconds: number) => Math.round(seconds * 1000);
const LEADS: readonly PhysiologyLead[] = ['II', 'V1', 'V6'] as const;
type PhysiologySection = 'conduction' | 'arrhythmias';
type Timing = ReturnType<typeof getBeatTiming>;

const scenarios = {
  normal: { label: 'Норма', title: 'Норма · Проведение импульса и ЭКГ' },
  rbbb: {
    label: 'Полная БПНПГ', title: 'Полная блокада правой ножки пучка Гиса',
    delayed: 'ПЖ', delayStart: 0.53, blockX: 170, blockY: 159,
    activation: 'Левый желудочек активируется по левой ножке. Правый желудочек возбуждается позже, когда импульс доходит до него через миокард.',
    morphology: 'В V1 виден комплекс rSR′ с поздним положительным R′. В V6 поздняя активация правого желудочка даёт широкий конечный S.',
    repolarization: 'В V1 возможны вторичная депрессия ST и отрицательный T, направленные противоположно позднему R′.',
  },
  lbbb: {
    label: 'Полная БЛНПГ', title: 'Полная блокада левой ножки пучка Гиса',
    delayed: 'ЛЖ', delayStart: 0.32, blockX: 180, blockY: 164,
    activation: 'Правый желудочек активируется по правой ножке. Возбуждение проходит через межжелудочковую перегородку справа налево, затем распространяется по миокарду левого желудочка.',
    morphology: 'В V1 преобладает глубокий S, а в V6 виден широкий зазубренный R без начального q.',
    repolarization: 'В V1 глубокому S могут сопутствовать подъём ST и положительный T, а в V6 широкому R — депрессия ST и отрицательный T.',
  },
} as const;
type Block = typeof scenarios.rbbb | typeof scenarios.lbbb;
const PATTERNS = ['normal', 'rbbb', 'lbbb'] as const;

function getPhases({ pOnset, pEnd, qrsOnset, j, tOnset, tEnd }: Timing, block?: Block) {
  return [
  {
    id: 'sa', start: 0, end: pOnset, label: 'СА-узел', color: '#f5b94e',
    title: 'Синоатриальный узел запускает импульс',
    description: 'СА-узел расположен в правом предсердии у устья верхней полой вены. Его собственная активация не даёт отдельного зубца на поверхностной ЭКГ.',
  },
  {
    id: 'p', start: pOnset, end: pEnd, label: 'P', color: '#42d0c4',
    title: 'Зубец P · деполяризация предсердий',
    description: 'Возбуждение распространяется по правому и левому предсердиям. Суммарная электрическая активность их миокарда образует зубец P.',
  },
  {
    id: 'pr', start: pEnd, end: qrsOnset, label: 'Сегмент PR', color: '#f5b94e',
    title: 'Сегмент PR · задержка в АВ-узле',
    description: 'Проведение замедляется в АВ-узле. За это время предсердия успевают завершить сокращение. Сегмент PR идёт от конца P до начала QRS. Интервал PR начинается с начала P.',
  },
  {
    id: 'qrs', start: qrsOnset, end: j, label: 'QRS', color: '#6daeff',
    title: 'Комплекс QRS · деполяризация желудочков',
    description: block
      ? block.activation + ' ' + block.morphology + ' QRS расширяется из-за задержки активации одного из желудочков.'
      : 'Импульс быстро проходит по пучку Гиса, его правой и левой ножкам и волокнам Пуркинье. Комплекс QRS отражает активацию миокарда желудочков. Q — первый отрицательный зубец перед R, R — первый положительный, S — отрицательный зубец после R. Реполяризация предсердий обычно скрыта внутри QRS.',
  },
  {
    id: 'st', start: j, end: tOnset, label: 'ST', color: '#94a3b8',
    title: 'Сегмент ST · желудочки деполяризованы',
    description: 'Сегмент ST начинается в точке J, где заканчивается QRS, и продолжается до начала T. ' + (block
      ? 'При блокаде изменённая последовательность возбуждения может вызывать вторичные изменения ST и T. ' + block.repolarization
      : 'В это время большая часть миокарда желудочков деполяризована, поэтому суммарный потенциал близок к изолинии.'),
  },
  {
    id: 't', start: tOnset, end: tEnd, label: 'T', color: '#be9aff',
    title: 'Зубец T · реполяризация желудочков',
    description: 'Миокард желудочков восстанавливает мембранный потенциал. Этот процесс формирует зубец T. Интервал QT охватывает деполяризацию и реполяризацию желудочков от начала QRS до конца T.',
  },
  {
    id: 'tp', start: tEnd, end: RR, label: 'TP', color: '#94a3b8',
    title: 'Сегмент TP · между циклами',
    description: 'После окончания T и до начала следующего P кривая возвращается к изолинии. По этому участку удобно ориентироваться при чтении ЭКГ.',
  },
  ] as const;
}

type Phase = ReturnType<typeof getPhases>[number];

const stage = computeStageModifiers(0, false);
const rbbbLeads: Partial<Record<PhysiologyLead, LeadShiftProfile>> = {
  V1: { stMm: -0.7, shape: 'downsloping', fixedSt: true, tDiscordant: -0.25 },
};

function getIntervals({ pOnset, qrsOnset, j, tEnd }: Timing) {
  return [
    { label: 'PR', start: pOnset, end: qrsOnset, y: 154, color: '#b38637' },
    { label: 'QRS', start: qrsOnset, end: j, y: 154, color: '#4489dc' },
    { label: 'QT', start: qrsOnset, end: tEnd, y: 178, color: '#9a70da' },
  ];
}

function buildLeadSignal(pattern: QrsPattern, lead: PhysiologyLead): number[] {
  const profile = pattern === 'lbbb' ? CORONARY_CASES.lbbb_benign.leads[lead]
    : pattern === 'rbbb' ? rbbbLeads[lead] : undefined;
  return Array.from({ length: 601 }, (_, index) =>
    sampleBeatMv(RR * index / 600, RR, lead, profile, stage, {
      aivr: false, artifacts: false, qrsPattern: pattern,
    }));
}

function drawTrace(
  context: CanvasRenderingContext2D,
  signal: number[],
  x: (seconds: number) => number,
  durationSec: number,
  baseline: number,
  pxPerMv: number,
  strokeStyle: string,
  lineWidth: number
) {
  context.strokeStyle = strokeStyle;
  context.lineWidth = lineWidth;
  context.lineJoin = 'round';
  context.beginPath();
  signal.forEach((mv, index) => {
    const px = x(durationSec * index / (signal.length - 1));
    const py = baseline - mv * pxPerMv;
    if (index === 0) context.moveTo(px, py);
    else context.lineTo(px, py);
  });
  context.stroke();
}

function drawEcg(
  context: CanvasRenderingContext2D,
  time: number,
  phase: Phase,
  dark: boolean,
  signal: number[],
  timing: Timing,
  comparePair?: { activeLead: PhysiologyLead; v1: number[]; v6: number[] }
) {
  const { pOnset, pEnd, qrsOnset, j, tOnset, tPeak } = timing;
  const x = (seconds: number) => 22 + (seconds / RR) * 536;
  context.clearRect(0, 0, 580, 202);
  context.fillStyle = dark ? '#101a2c' : '#f8fbff';
  context.fillRect(0, 0, 580, 202);
  for (let offset = 0; offset <= 580; offset += 13) {
    context.fillStyle = offset % 65 === 0 ? (dark ? '#2f435d' : '#c6d8ea') : (dark ? '#1d2c42' : '#e3edf7');
    context.fillRect(offset, 0, 1, 142);
    if (offset < 142) context.fillRect(0, offset, 580, 1);
  }
  context.fillStyle = phase.color + (dark ? '42' : '33');
  context.fillRect(x(phase.start), 0, x(phase.end) - x(phase.start), 142);

  if (comparePair) {
    // Разделитель двух синхронных дорожек V1 и V6 на общей временной шкале
    context.strokeStyle = dark ? '#2a3c59' : '#cbd9e8';
    context.lineWidth = 1;
    context.beginPath();
    context.moveTo(0, 74);
    context.lineTo(580, 74);
    context.stroke();

    const v1Active = comparePair.activeLead === 'V1';
    const v6Active = comparePair.activeLead === 'V6';
    drawTrace(
      context,
      comparePair.v1,
      x,
      RR,
      48,
      23,
      v1Active ? (dark ? '#93c5fd' : '#0f3d75') : (dark ? '#64748b' : '#6b8199'),
      v1Active ? 2.3 : 1.5
    );
    drawTrace(
      context,
      comparePair.v6,
      x,
      RR,
      113,
      23,
      v6Active ? (dark ? '#93c5fd' : '#0f3d75') : (dark ? '#64748b' : '#6b8199'),
      v6Active ? 2.3 : 1.5
    );

    context.textAlign = 'left';
    context.font = 'bold 12px system-ui';
    context.fillStyle = v1Active ? (dark ? '#93c5fd' : '#0f3d75') : (dark ? '#94a3b8' : '#53687e');
    context.fillText(v1Active ? 'V1 ●' : 'V1', 6, 17);
    context.fillStyle = v6Active ? (dark ? '#93c5fd' : '#0f3d75') : (dark ? '#94a3b8' : '#53687e');
    context.fillText(v6Active ? 'V6 ●' : 'V6', 6, 90);
  } else {
    drawTrace(context, signal, x, RR, 79, 38, dark ? '#dceeff' : '#102f51', 2);
  }

  context.strokeStyle = dark ? '#f9d281' : '#9b611a';
  context.lineWidth = 1.4;
  context.beginPath();
  context.moveTo(x(time), 0);
  context.lineTo(x(time), 142);
  context.stroke();

  context.textAlign = 'center';
  context.fillStyle = dark ? '#c9d9ee' : '#253c55';
  context.font = 'bold 15px system-ui';
  if (!comparePair) {
    context.fillText('P', x((pOnset + pEnd) / 2), 65);
    context.fillText('QRS', x((qrsOnset + j) / 2), 20);
    context.fillText('J', x(j) + 2, 116);
    context.fillText('ST', x((j + tOnset) / 2), 71);
    context.fillText('T', x(tPeak), 55);
  } else {
    context.font = 'bold 12px system-ui';
    context.fillText('P', x((pOnset + pEnd) / 2), 14);
    context.fillText('QRS', x((qrsOnset + j) / 2), 14);
    context.fillText('T', x(tPeak), 14);
    context.font = 'bold 15px system-ui';
  }
  for (const interval of getIntervals(timing)) {
    const start = x(interval.start);
    const end = x(interval.end);
    context.strokeStyle = interval.color;
    context.lineWidth = 1.5;
    context.beginPath();
    context.moveTo(start, interval.y - 4);
    context.lineTo(start, interval.y);
    context.lineTo(end, interval.y);
    context.lineTo(end, interval.y - 4);
    context.stroke();
    context.fillText(interval.label, (start + end) / 2, interval.y + 16);
  }
}

function drawArrhythmiaEcg(
  context: CanvasRenderingContext2D,
  time: number,
  phase: ArrhythmiaPhase,
  meta: ArrhythmiaScenarioMeta,
  dark: boolean,
  signal: number[],
  comparePair?: { activeLead: PhysiologyLead; v1: number[]; v6: number[] }
) {
  const dur = meta.durationSec;
  const x = (seconds: number) => 22 + (seconds / dur) * 536;
  context.clearRect(0, 0, 580, 202);
  context.fillStyle = dark ? '#101a2c' : '#f8fbff';
  context.fillRect(0, 0, 580, 202);
  for (let offset = 0; offset <= 580; offset += 13) {
    context.fillStyle = offset % 65 === 0 ? (dark ? '#2f435d' : '#c6d8ea') : (dark ? '#1d2c42' : '#e3edf7');
    context.fillRect(offset, 0, 1, 148);
    if (offset < 148) context.fillRect(0, offset, 580, 1);
  }
  context.fillStyle = phase.color + (dark ? '38' : '2c');
  context.fillRect(x(phase.start), 0, x(phase.end) - x(phase.start), 148);

  if (comparePair) {
    context.strokeStyle = dark ? '#2a3c59' : '#cbd9e8';
    context.lineWidth = 1;
    context.beginPath();
    context.moveTo(0, 76);
    context.lineTo(580, 76);
    context.stroke();

    const v1Active = comparePair.activeLead === 'V1';
    const v6Active = comparePair.activeLead === 'V6';
    drawTrace(
      context,
      comparePair.v1,
      x,
      dur,
      46,
      20,
      v1Active ? (dark ? '#93c5fd' : '#0f3d75') : (dark ? '#64748b' : '#6b8199'),
      v1Active ? 2.1 : 1.4
    );
    drawTrace(
      context,
      comparePair.v6,
      x,
      dur,
      115,
      20,
      v6Active ? (dark ? '#93c5fd' : '#0f3d75') : (dark ? '#64748b' : '#6b8199'),
      v6Active ? 2.1 : 1.4
    );

    context.textAlign = 'left';
    context.font = 'bold 12px system-ui';
    context.fillStyle = v1Active ? (dark ? '#93c5fd' : '#0f3d75') : (dark ? '#94a3b8' : '#53687e');
    context.fillText(v1Active ? 'V1 ●' : 'V1', 6, 17);
    context.fillStyle = v6Active ? (dark ? '#93c5fd' : '#0f3d75') : (dark ? '#94a3b8' : '#53687e');
    context.fillText(v6Active ? 'V6 ●' : 'V6', 6, 92);
  } else {
    drawTrace(context, signal, x, dur, 79, 34, dark ? '#dceeff' : '#102f51', 2);
  }

  // Маркеры ключевых феноменов на ленте аритмии
  context.textAlign = 'center';
  context.font = 'bold 11.5px system-ui';
  context.fillStyle = dark ? '#e2e8f0' : '#1e3a5f';
  for (const m of meta.markers) {
    const mx = x(m.timeSec);
    const my = comparePair ? 14 : Math.round((m.yFrac ?? 0.14) * 148);
    context.fillText(m.label, mx, my);
  }

  // Курсор текущего времени
  context.strokeStyle = dark ? '#f9d281' : '#9b611a';
  context.lineWidth = 1.6;
  context.beginPath();
  context.moveTo(x(time), 0);
  context.lineTo(x(time), 148);
  context.stroke();

  // Шкала времени внизу (каждые 0.5 с)
  context.strokeStyle = dark ? '#475569' : '#94a3b8';
  context.lineWidth = 1.2;
  context.beginPath();
  context.moveTo(x(0), 166);
  context.lineTo(x(dur), 166);
  for (let sec = 0; sec <= dur + 0.01; sec += 0.5) {
    const sx = x(Math.min(sec, dur));
    context.moveTo(sx, 162);
    context.lineTo(sx, 170);
  }
  context.stroke();

  context.fillStyle = dark ? '#cbd5e1' : '#334155';
  context.font = 'bold 11.5px system-ui';
  for (let sec = 0; sec <= dur + 0.01; sec += 0.5) {
    const clamped = Math.min(sec, dur);
    context.fillText(`${clamped.toFixed(1)} с`, x(clamped), 186);
  }
}

const chambers = [
  { name: 'ПП', shape: 'M 142 47 C 115 32 80 46 68 72 C 55 98 63 131 84 150 Q 124 152 162 131 C 146 111 150 70 142 47 Z', x: 106, y: 111, base: '#733b58' },
  { name: 'ЛП', shape: 'M 160 55 C 173 30 219 26 246 43 C 274 60 275 105 248 127 Q 206 144 174 131 C 166 109 148 86 160 55 Z', x: 213, y: 95, base: '#8a3e55' },
  { name: 'ПЖ', shape: 'M 83 162 C 62 188 80 225 111 250 C 138 272 162 282 205 286 Q 173 251 161 203 Q 153 170 164 143 C 137 156 109 169 83 162 Z', x: 119, y: 212, base: '#733b58' },
  { name: 'ЛЖ', shape: 'M 180 145 Q 218 148 251 131 C 281 150 283 185 268 220 Q 248 269 223 285 C 201 269 187 242 178 207 Q 166 169 180 145 Z', x: 223, y: 207, base: '#8a3e55' },
].map(chamber => ({ ...chamber, path: new Path2D(chamber.shape) }));

const tracts = [
  { type: 'p', side: null, start: 0, span: 1, length: 155, path: 'M 92 74 Q 116 63 136 91 Q 147 109 155 129 M 92 74 Q 138 49 175 74 Q 206 66 235 86 M 92 74 Q 74 109 106 130' },
  { type: 'qrs', side: null, start: 0, span: 0.12, length: 30, path: 'M 155 129 Q 169 135 168 153' },
  { type: 'qrs', side: 'ПЖ', start: 0.1, span: 0.35, length: 100, path: 'M 168 153 Q 165 212 187 241' },
  { type: 'qrs', side: 'ЛЖ', start: 0.1, span: 0.35, length: 130, path: 'M 168 153 Q 191 181 193 211 Q 200 245 220 261' },
  { type: 'qrs', side: 'ПЖ', start: 0.35, span: 0.65, length: 130, path: 'M 187 241 Q 159 260 133 240 Q 104 221 95 186 M 144 246 Q 137 225 117 222 M 121 232 Q 111 212 110 200' },
  { type: 'qrs', side: 'ЛЖ', start: 0.35, span: 0.65, length: 130, path: 'M 220 261 Q 241 240 253 205 Q 260 187 255 157 M 234 245 Q 234 220 248 213 M 250 210 Q 243 195 248 180' },
].map(tract => ({ ...tract, geometry: new Path2D(tract.path) }));

const vessels = new Path2D('M 86 66 L 78 15 Q 90 9 104 15 L 114 63 Z M 151 65 L 151 35 Q 161 6 194 11 Q 221 12 231 43 L 213 47 Q 201 25 183 29 Q 174 32 174 60 Z M 230 71 L 277 49 L 286 65 L 244 91 Z M 236 96 L 284 84 L 291 99 L 250 111 Z');
const outline = new Path2D('M 141 45 C 113 31 77 42 63 70 C 49 104 60 137 75 157 C 48 196 81 246 120 269 C 148 288 189 298 223 296 C 250 280 274 239 283 208 C 293 170 283 144 264 127 C 284 101 284 66 264 47 C 235 18 183 24 153 49 Z');

function drawHeart(context: CanvasRenderingContext2D, phase: Phase, progress: number, block?: Block) {
  context.clearRect(0, 0, 350, 315);
  context.fillStyle = '#8b6178';
  context.fill(vessels);
  const wall = context.createLinearGradient(63, 40, 270, 268);
  wall.addColorStop(0, '#d38b9b');
  wall.addColorStop(1, '#a35773');
  context.fillStyle = wall;
  context.fill(outline);
  for (const [index, chamber] of chambers.entries()) {
    const atrial = index < 2;
    const active = atrial ? phase.id === 'p' : ['qrs', 'st', 't'].includes(phase.id);
    context.fillStyle = chamber.base;
    context.fill(chamber.path);
    if (active) {
      const delay = phase.id === 'qrs' && block?.delayed === chamber.name ? block.delayStart : 0;
      const activation = Math.max(0, (progress - delay) / (1 - delay));
      context.globalAlpha = phase.id === 't' ? 0.42 * (1 - progress) : 0.42 * activation;
      if (phase.id === 'st') context.globalAlpha = 0.42;
      context.fillStyle = phase.color;
      context.fill(chamber.path);
      context.globalAlpha = 1;
    }
    context.fillStyle = '#ffe9f0';
    context.font = 'bold 17px system-ui';
    context.textAlign = 'center';
    context.fillText(chamber.name, chamber.x, chamber.y);
  }

  context.lineCap = 'round';
  context.lineJoin = 'round';
  for (const tract of tracts) {
    context.lineWidth = 1.8;
    context.strokeStyle = '#edc19c80';
    context.stroke(tract.geometry);
    if (phase.id === tract.type && progress > tract.start && block?.delayed !== tract.side) {
      const extent = Math.min(1, (progress - tract.start) / tract.span);
      context.lineWidth = 3.5;
      context.strokeStyle = phase.color;
      context.setLineDash([tract.length * extent, tract.length]);
      context.stroke(tract.geometry);
      context.setLineDash([]);
    }
  }

  if (block) {
    // Место блока и позднее распространение возбуждения через рабочий миокард.
    context.strokeStyle = '#ff7676';
    context.lineWidth = 3.5;
    context.beginPath();
    context.moveTo(block.blockX - 5, block.blockY - 5);
    context.lineTo(block.blockX + 5, block.blockY + 5);
    context.moveTo(block.blockX + 5, block.blockY - 5);
    context.lineTo(block.blockX - 5, block.blockY + 5);
    context.stroke();
    if (phase.id === 'qrs' && progress > block.delayStart) {
      const direction = block.delayed === 'ПЖ' ? -1 : 1;
      const extent = (progress - block.delayStart) / (1 - block.delayStart);
      context.strokeStyle = '#f5b94e';
      context.lineWidth = 3;
      context.setLineDash([4, 4]);
      for (const y of [185, 209, 233]) {
        context.beginPath();
        context.moveTo(181 - direction * 10, y);
        context.lineTo(181 + direction * (10 + 53 * extent), y + 7);
        context.stroke();
      }
      context.setLineDash([]);
    }
  }

  for (const node of [
    { x: 92, y: 74, active: phase.id === 'sa' || phase.id === 'p' },
    { x: 155, y: 129, active: phase.id === 'pr' },
  ]) {
    if (node.active) {
      context.fillStyle = phase.color + '45';
      context.beginPath();
      context.arc(node.x, node.y, 12 + progress * 5, 0, Math.PI * 2);
      context.fill();
    }
    context.fillStyle = node.active ? phase.color : '#edc19c';
    context.beginPath();
    context.arc(node.x, node.y, 5, 0, Math.PI * 2);
    context.fill();
  }

  const labels = [
    { name: 'СА-узел', x: 12, y: 55, targetX: 85, targetY: 70, endX: 66, active: phase.id === 'sa' || phase.id === 'p' },
    { name: 'АВ-узел', x: 12, y: 140, targetX: 148, targetY: 129, endX: 70, active: phase.id === 'pr' },
    { name: 'Пучок Гиса', x: 250, y: 118, targetX: 170, targetY: 143, endX: 247, active: phase.id === 'qrs' },
    { name: 'Ножки пучка', x: 247, y: 173, targetX: 187, targetY: 180, endX: 244, active: phase.id === 'qrs' },
    { name: 'Волокна Пуркинье', x: 12, y: 295, targetX: 139, targetY: 248, endX: 145, active: phase.id === 'qrs' },
  ];
  context.textAlign = 'left';
  context.font = 'bold 13px system-ui';
  for (const label of labels) {
    context.strokeStyle = label.active ? phase.color : '#a8b4ca';
    context.lineWidth = 1;
    context.beginPath();
    context.moveTo(label.endX, label.y - 5);
    context.lineTo(label.targetX, label.targetY);
    context.stroke();
    context.fillStyle = label.active ? phase.color : '#e3ebf9';
    context.strokeStyle = '#151f33';
    context.lineWidth = 3;
    context.strokeText(label.name, label.x, label.y);
    context.fillText(label.name, label.x, label.y);
  }
}

function drawLoopArrow(
  context: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  phase: number,
  color: string,
  lineWidth = 3
) {
  const angle = phase * Math.PI * 2;
  context.save();
  context.strokeStyle = color;
  context.lineWidth = lineWidth;
  context.beginPath();
  context.arc(cx, cy, r, angle, angle + Math.PI * 1.45);
  context.stroke();

  const tipAngle = angle + Math.PI * 1.45;
  const tx = cx + Math.cos(tipAngle) * r;
  const ty = cy + Math.sin(tipAngle) * r;
  context.fillStyle = '#fff7ed';
  context.beginPath();
  context.arc(tx, ty, 3.8, 0, Math.PI * 2);
  context.fill();
  context.restore();
}

function drawArrhythmiaHeart(
  context: CanvasRenderingContext2D,
  state: ArrhythmiaHeartState,
  phaseColor: string
) {
  context.clearRect(0, 0, 350, 315);
  context.fillStyle = '#8b6178';
  context.fill(vessels);
  const wall = context.createLinearGradient(63, 40, 270, 268);
  wall.addColorStop(0, '#d38b9b');
  wall.addColorStop(1, '#a35773');
  context.fillStyle = wall;
  context.fill(outline);

  const atrialActive = state.atrialMode !== 'idle' && state.atrialIntensity > 0.05;
  const ventActive = state.ventricleMode !== 'idle';
  for (const [index, chamber] of chambers.entries()) {
    const atrial = index < 2;
    context.fillStyle = chamber.base;
    context.fill(chamber.path);
    if (atrial && atrialActive) {
      context.globalAlpha = 0.35 * state.atrialIntensity;
      context.fillStyle = state.atrialMode === 'retrograde' ? '#2dd4bf' : '#42d0c4';
      context.fill(chamber.path);
      context.globalAlpha = 1;
    } else if (!atrial && ventActive) {
      context.globalAlpha =
        state.ventricleMode === 'repol'
          ? 0.34 * (1 - state.ventricleProgress)
          : state.ventricleMode === 'vf-chaotic'
            ? 0.36
            : 0.38 * Math.max(0.25, state.ventricleProgress);
      context.fillStyle =
        state.ventricleMode === 'repol'
          ? '#be9aff'
          : state.ventricleMode === 'his-purkinje'
            ? '#6daeff'
            : '#f59e0b';
      context.fill(chamber.path);
      context.globalAlpha = 1;
    }
    context.fillStyle = '#ffe9f0';
    context.font = 'bold 17px system-ui';
    context.textAlign = 'center';
    context.fillText(chamber.name, chamber.x, chamber.y);
  }

  // Базовые проводящие тракты и активация Гиса–Пуркинье
  context.lineCap = 'round';
  context.lineJoin = 'round';
  for (const tract of tracts) {
    context.lineWidth = 1.8;
    context.strokeStyle = '#edc19c80';
    context.stroke(tract.geometry);

    if (tract.type === 'p' && state.atrialMode === 'sinus' && state.atrialIntensity > 0.05) {
      context.lineWidth = 3.2;
      context.strokeStyle = '#42d0c4';
      context.setLineDash([tract.length * Math.min(1, state.atrialIntensity + 0.15), tract.length]);
      context.stroke(tract.geometry);
      context.setLineDash([]);
    }
    if (tract.type === 'qrs' && state.ventricleMode === 'his-purkinje' && state.ventricleProgress > tract.start) {
      const extent = Math.min(1, (state.ventricleProgress - tract.start) / tract.span);
      context.lineWidth = 3.4;
      context.strokeStyle = '#6daeff';
      context.setLineDash([tract.length * extent, tract.length]);
      context.stroke(tract.geometry);
      context.setLineDash([]);
    }
  }

  // Механизм ФП: хаотические микро-волны в обоих предсердиях
  if (state.atrialMode === 'afib-chaotic') {
    const foci = [
      { cx: 100, cy: 84, r: 16, speed: 1 },
      { cx: 124, cy: 108, r: 13, speed: -1.3 },
      { cx: 192, cy: 76, r: 17, speed: 1.4 },
      { cx: 224, cy: 96, r: 15, speed: -1.1 },
      { cx: 204, cy: 112, r: 12, speed: 1.7 },
    ];
    for (const f of foci) {
      drawLoopArrow(context, f.cx, f.cy, f.r, state.reentryPhase * f.speed, '#2dd4bf', 2.2);
    }
  }

  // Макро-re-entry в правом предсердии (трепетание предсердий)
  if (state.reentryLoop === 'flutter-ra') {
    drawLoopArrow(context, 108, 102, 24, state.reentryPhase, '#2dd4bf', 3.4);
  }

  // Микро-re-entry в АВ-узле (АВУРТ) + ретроградная волна вверх по предсердиям
  if (state.reentryLoop === 'avnrt-av') {
    drawLoopArrow(context, 155, 129, 13, state.reentryPhase, '#f5b94e', 3);
    if (state.atrialMode === 'retrograde') {
      context.strokeStyle = '#2dd4bf';
      context.lineWidth = 2.6;
      context.setLineDash([4, 4]);
      for (const tx of [124, 155, 194]) {
        context.beginPath();
        context.moveTo(155, 122);
        context.lineTo(tx, 76);
        context.stroke();
      }
      context.setLineDash([]);
    }
  }

  // Рубец и петля re-entry ЖТ в стенке ЛЖ
  if (state.reentryLoop === 'vt-lv') {
    context.fillStyle = '#4c1d24';
    context.beginPath();
    context.ellipse(224, 214, 15, 10, 0.35, 0, Math.PI * 2);
    context.fill();
    context.strokeStyle = '#fca5a5';
    context.lineWidth = 1.2;
    context.stroke();
    drawLoopArrow(context, 224, 214, 24, state.reentryPhase, '#fbbf24', 3.2);
  }

  // Хаотические волны фибрилляции желудочков
  if (state.ventricleMode === 'vf-chaotic') {
    const vfLoops = [
      { cx: 118, cy: 198, r: 18, speed: 1.2 },
      { cx: 146, cy: 235, r: 16, speed: -1.5 },
      { cx: 205, cy: 190, r: 19, speed: 1.4 },
      { cx: 234, cy: 222, r: 17, speed: -1.3 },
      { cx: 214, cy: 248, r: 14, speed: 1.8 },
    ];
    for (const f of vfLoops) {
      drawLoopArrow(context, f.cx, f.cy, f.r, state.reentryPhase * f.speed, '#fb923c', 2.5);
    }
  }

  // Очаг ЖЭС или идиовентрикулярного замещающего ритма и медленное миокардиальное проведение
  if (state.ectopicOrigin && state.reentryLoop !== 'vt-lv') {
    const { x: ox, y: oy, intensity } = state.ectopicOrigin;
    context.fillStyle = `rgba(251, 191, 36, ${(0.35 * intensity).toFixed(2)})`;
    context.beginPath();
    context.arc(ox, oy, 10 + intensity * 6, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = '#fbbf24';
    context.beginPath();
    context.arc(ox, oy, 4.5, 0, Math.PI * 2);
    context.fill();

    if (state.ventricleMode === 'ectopic-lv' || state.ventricleMode === 'escape-wide') {
      const span = Math.max(0.15, state.ventricleProgress);
      context.strokeStyle = '#f5b94e';
      context.lineWidth = 2.8;
      context.setLineDash([4, 4]);
      for (const [dx, dy] of [[-58, -22], [-72, 6], [-48, 32], [22, -26], [24, 18]]) {
        context.beginPath();
        context.moveTo(ox, oy);
        context.lineTo(ox + dx * span, oy + dy * span);
        context.stroke();
      }
      context.setLineDash([]);
    }
  }

  // СА- и АВ-узел
  const saColor = state.saActive ? '#42d0c4' : '#edc19c';
  if (state.saActive) {
    context.fillStyle = '#42d0c445';
    context.beginPath();
    context.arc(92, 74, 13, 0, Math.PI * 2);
    context.fill();
  }
  context.fillStyle = saColor;
  context.beginPath();
  context.arc(92, 74, 5, 0, Math.PI * 2);
  context.fill();

  const avColor =
    state.avNodeMode === 'blocked'
      ? '#ff7676'
      : state.avNodeMode === 'delay' || state.avNodeMode === 'reentry' || state.avNodeMode === 'filter'
        ? '#f5b94e'
        : state.avNodeMode === 'normal'
          ? '#42d0c4'
          : '#edc19c';
  if (state.avIntensity > 0.35) {
    context.fillStyle = avColor + '45';
    context.beginPath();
    context.arc(155, 129, 10 + state.avIntensity * 5, 0, Math.PI * 2);
    context.fill();
  }
  context.fillStyle = avColor;
  context.beginPath();
  context.arc(155, 129, 5, 0, Math.PI * 2);
  context.fill();

  // Красный крест блока проведения
  if (state.blockMarker?.active) {
    const { x: bx, y: by } = state.blockMarker;
    context.strokeStyle = '#ff7676';
    context.lineWidth = 3.8;
    context.beginPath();
    context.moveTo(bx - 6, by - 6);
    context.lineTo(bx + 6, by + 6);
    context.moveTo(bx + 6, by - 6);
    context.lineTo(bx - 6, by + 6);
    context.stroke();
  }

  const labelDefs = [
    { id: 'sa' as const, name: 'СА-узел', x: 12, y: 55, targetX: 85, targetY: 70, endX: 66 },
    { id: 'av' as const, name: 'АВ-узел', x: 12, y: 140, targetX: 148, targetY: 129, endX: 70 },
    { id: 'his' as const, name: 'Пучок Гиса', x: 250, y: 118, targetX: 170, targetY: 143, endX: 247 },
    { id: 'branches' as const, name: 'Ножки пучка', x: 247, y: 173, targetX: 187, targetY: 180, endX: 244 },
    { id: 'purkinje' as const, name: 'Волокна Пуркинье', x: 12, y: 295, targetX: 139, targetY: 248, endX: 145 },
  ];
  context.textAlign = 'left';
  context.font = 'bold 13px system-ui';
  for (const label of labelDefs) {
    const active = state.activeLabels.includes(label.id);
    context.strokeStyle = active ? phaseColor : '#a8b4ca';
    context.lineWidth = 1;
    context.beginPath();
    context.moveTo(label.endX, label.y - 5);
    context.lineTo(label.targetX, label.targetY);
    context.stroke();
    context.fillStyle = active ? phaseColor : '#e3ebf9';
    context.strokeStyle = '#151f33';
    context.lineWidth = 3;
    context.strokeText(label.name, label.x, label.y);
    context.fillText(label.name, label.x, label.y);
  }
}

export function PhysiologyPanel({ isDark }: { isDark: boolean }) {
  const [section, setSection] = useState<PhysiologySection>('conduction');
  const [pattern, setPattern] = useState<QrsPattern>('normal');
  const [arrhythmiaId, setArrhythmiaId] = useState<PhysiologyArrhythmiaId>('afib');
  const [lead, setLead] = useState<PhysiologyLead>('II');
  const [compareV1V6, setCompareV1V6] = useState(false);
  const [showMobileExplanation, setShowMobileExplanation] = useState(false);
  const [cursor, setCursor] = useState(0);
  const [playing, setPlaying] = useState(false);
  const clock = useRef(0);
  const ecg = useRef<HTMLCanvasElement>(null);
  const heart = useRef<HTMLCanvasElement>(null);

  const isArrhythmia = section === 'arrhythmias';
  const arrhythmiaMeta = ARRHYTHMIA_SCENARIOS[arrhythmiaId];
  const totalDurationSec = isArrhythmia ? arrhythmiaMeta.durationSec : RR;
  const keyCard = PHYSIOLOGY_KEY_CARDS[isArrhythmia ? arrhythmiaId : pattern];
  const stripSource: PhysiologyStripSource = useMemo(
    () =>
      isArrhythmia
        ? { kind: 'arrhythmia', id: arrhythmiaId }
        : { kind: 'conduction', pattern },
    [isArrhythmia, arrhythmiaId, pattern]
  );

  const block = pattern === 'normal' ? undefined : scenarios[pattern];
  const timing = useMemo(() => getBeatTiming(RR, false, pattern), [pattern]);
  const conductionPhases = useMemo(() => getPhases(timing, block), [timing, block]);
  const intervals = getIntervals(timing);

  const conductionSignal = useMemo(() => buildLeadSignal(pattern, lead), [pattern, lead]);
  const conductionV1 = useMemo(() => buildLeadSignal(pattern, 'V1'), [pattern]);
  const conductionV6 = useMemo(() => buildLeadSignal(pattern, 'V6'), [pattern]);

  const arrhythmiaSignal = useMemo(
    () => (isArrhythmia ? buildArrhythmiaTrace(arrhythmiaId, lead) : []),
    [isArrhythmia, arrhythmiaId, lead]
  );
  const arrhythmiaV1 = useMemo(
    () => (isArrhythmia && compareV1V6 ? buildArrhythmiaTrace(arrhythmiaId, 'V1') : []),
    [isArrhythmia, arrhythmiaId, compareV1V6]
  );
  const arrhythmiaV6 = useMemo(
    () => (isArrhythmia && compareV1V6 ? buildArrhythmiaTrace(arrhythmiaId, 'V6') : []),
    [isArrhythmia, arrhythmiaId, compareV1V6]
  );

  const clampedCursor = Math.min(cursor, totalDurationSec);
  const conductionPhase =
    conductionPhases.find(item => clampedCursor < item.end) ?? conductionPhases[conductionPhases.length - 1];
  const arrhythmiaPhase = getArrhythmiaPhase(arrhythmiaId, clampedCursor);
  const activePhase = isArrhythmia ? arrhythmiaPhase : conductionPhase;
  const activePhases = isArrhythmia ? arrhythmiaMeta.phases : conductionPhases;
  const arrhythmiaHeartState = useMemo(
    () => (isArrhythmia ? getArrhythmiaHeartState(arrhythmiaId, clampedCursor) : null),
    [isArrhythmia, arrhythmiaId, clampedCursor]
  );

  const seek = (time: number) => {
    setPlaying(false);
    clock.current = time;
    setCursor(time);
  };

  useEffect(() => {
    if (!playing) return;
    let previous: number | undefined;
    let frame = 0;
    const slowdown = isArrhythmia ? 2400 : 5000;
    const animate = (now: number) => {
      if (previous !== undefined) {
        clock.current = (clock.current + Math.min(now - previous, 50) / slowdown) % totalDurationSec;
        setCursor(clock.current);
      }
      previous = now;
      frame = requestAnimationFrame(animate);
    };
    frame = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(frame);
  }, [playing, isArrhythmia, totalDurationSec]);

  useEffect(() => {
    const ecgContext = ecg.current?.getContext('2d');
    const heartContext = heart.current?.getContext('2d');
    ecgContext?.setTransform(2, 0, 0, 2, 0, 0);
    heartContext?.setTransform(2, 0, 0, 2, 0, 0);

    if (isArrhythmia && arrhythmiaHeartState) {
      if (ecgContext) {
        drawArrhythmiaEcg(
          ecgContext,
          clampedCursor,
          arrhythmiaPhase,
          arrhythmiaMeta,
          isDark,
          arrhythmiaSignal,
          compareV1V6 ? { activeLead: lead, v1: arrhythmiaV1, v6: arrhythmiaV6 } : undefined
        );
      }
      if (heartContext) {
        drawArrhythmiaHeart(heartContext, arrhythmiaHeartState, arrhythmiaPhase.color);
      }
    } else {
      if (ecgContext) {
        drawEcg(
          ecgContext,
          clampedCursor,
          conductionPhase,
          isDark,
          conductionSignal,
          timing,
          compareV1V6 ? { activeLead: lead, v1: conductionV1, v6: conductionV6 } : undefined
        );
      }
      if (heartContext) {
        drawHeart(
          heartContext,
          conductionPhase,
          (clampedCursor - conductionPhase.start) / (conductionPhase.end - conductionPhase.start),
          block
        );
      }
    }
  }, [
    isArrhythmia,
    clampedCursor,
    isDark,
    conductionPhase,
    conductionSignal,
    conductionV1,
    conductionV6,
    timing,
    block,
    arrhythmiaHeartState,
    arrhythmiaPhase,
    arrhythmiaMeta,
    arrhythmiaSignal,
    arrhythmiaV1,
    arrhythmiaV6,
    compareV1V6,
    lead,
  ]);

  return (
    <section aria-labelledby="physiology-title" className="min-h-0 flex-1 overflow-y-auto px-2.5 py-2 text-slate-900 dark:text-slate-100 sm:px-5 sm:py-3.5">
      <div className="mx-auto max-w-[1260px] space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <div role="tablist" aria-label="Раздел физиологии" className="mb-1 inline-flex max-w-full flex-wrap gap-1 rounded border border-slate-300/70 bg-slate-100/80 p-0.5 dark:border-slate-700 dark:bg-slate-800/80">
              <button
                type="button"
                role="tab"
                aria-selected={!isArrhythmia}
                onClick={() => {
                  setSection('conduction');
                  setPlaying(false);
                  clock.current = 0;
                  setCursor(0);
                }}
                className={`px-2.5 py-0.5 text-[11px] font-bold sm:text-xs ${!isArrhythmia ? 'syngo-btn-active' : 'syngo-btn'}`}
              >
                Проведение
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={isArrhythmia}
                onClick={() => {
                  setSection('arrhythmias');
                  setCompareV1V6(false);
                  setLead('II');
                  seek(0.25);
                }}
                className={`px-2.5 py-0.5 text-[11px] font-bold sm:text-xs ${isArrhythmia ? 'syngo-btn-red' : 'syngo-btn'}`}
              >
                Аритмии и АВ-блокады
              </button>
            </div>
            <h2 id="physiology-title" className="text-base font-extrabold sm:text-2xl">
              {isArrhythmia ? arrhythmiaMeta.title : scenarios[pattern].title}
            </h2>
            <p className="hidden text-sm text-slate-600 sm:block dark:text-slate-300">
              {isArrhythmia
                ? arrhythmiaMeta.subtitle
                : `Один синусовый цикл при ${HEART_RATE} уд/мин. Выберите фазу или запустите замедленный показ.`}
            </p>
          </div>

          {!isArrhythmia ? (
            <div role="group" aria-label="Тип внутрижелудочкового проведения" className="flex flex-wrap gap-1.5">
              {PATTERNS.map(item => (
                <button key={item} type="button" aria-pressed={pattern === item}
                  className={`min-h-[36px] px-2.5 text-xs font-bold sm:min-h-[40px] sm:px-3 sm:text-sm ${pattern === item ? 'syngo-btn-red' : 'syngo-btn'}`}
                  onClick={() => {
                    setPattern(item);
                    setLead(item === 'normal' ? 'II' : 'V1');
                    const isWideScreen = typeof window !== 'undefined' && window.innerWidth >= 1024;
                    setCompareV1V6(item !== 'normal' && isWideScreen);
                    const selected = getBeatTiming(RR, false, item);
                    seek(selected.qrsOnset + (selected.j - selected.qrsOnset) * 0.75);
                  }}>
                  {scenarios[item].label}
                </button>
              ))}
            </div>
          ) : (
            <div role="group" aria-label="Выбор аритмии или АВ-блокады" className="flex w-full min-w-0 max-w-full flex-nowrap gap-1.5 overflow-x-auto pb-1 lg:w-auto lg:flex-wrap lg:pb-0">
              {ARRHYTHMIA_ORDER.map(id => {
                const item = ARRHYTHMIA_SCENARIOS[id];
                const active = arrhythmiaId === id;
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setArrhythmiaId(id);
                      seek(item.phases[0].start + (item.phases[0].end - item.phases[0].start) * 0.35);
                    }}
                    className={`min-h-[36px] shrink-0 px-2.5 text-xs font-bold sm:min-h-[38px] ${active ? 'syngo-btn-red' : 'syngo-btn'}`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Единая рабочая станция: схема проведения + ЭКГ на общей шкале времени */}
        <div className="syngo-panel overflow-hidden rounded-md border shadow-sm">
          {/* Верхняя общая панель фаз и шкалы времени */}
          <div className="border-b border-slate-300/60 px-2.5 py-2 dark:border-slate-700/70">
            <div role="group" aria-label={isArrhythmia ? 'Фазы механизма аритмии' : 'Фазы синусового цикла'} className="flex flex-nowrap gap-1 overflow-x-auto pb-1 sm:flex-wrap sm:pb-0">
              {activePhases.map(item => (
                <button key={item.id} type="button" aria-pressed={activePhase.id === item.id}
                  className={`inline-flex min-h-[36px] shrink-0 items-center gap-1.5 px-2.5 py-1 text-xs font-bold sm:min-h-[38px] sm:px-3 ${activePhase.id === item.id ? 'syngo-btn-active' : 'syngo-btn'}`}
                  onClick={() => seek(item.start + (item.end - item.start) * (!isArrhythmia && block && item.id === 'qrs' ? 0.75 : 0.5))}>
                  <span aria-hidden="true" className="h-2 w-2 rounded-full border border-black/20" style={{ backgroundColor: item.color }} />
                  {item.label}
                </button>
              ))}
            </div>

            <div className="mt-2 flex flex-wrap items-center gap-2">
              <div className="flex shrink-0 gap-1.5">
                <button type="button" onClick={() => setPlaying(value => !value)}
                  className="syngo-btn-red inline-flex min-h-[38px] items-center gap-1.5 px-2.5 text-xs font-bold">
                  {playing ? <Pause aria-hidden="true" size={15} /> : <Play aria-hidden="true" size={15} />}
                  {playing ? 'Пауза' : 'Воспроизвести'}
                </button>
                <button type="button" onClick={() => seek(0)} aria-label="Вернуться к началу цикла"
                  className="syngo-btn flex h-[38px] w-[38px] items-center justify-center">
                  <RotateCcw aria-hidden="true" size={16} />
                </button>
              </div>
              <input type="range" aria-label="Время внутри цикла" min={0} max={milliseconds(totalDurationSec)} step={1}
                value={milliseconds(clampedCursor)} onChange={event => seek(Number(event.target.value) / 1000)}
                className="h-7 min-w-[120px] flex-1 cursor-pointer accent-blue-600 dark:accent-sky-400" />
              <span className="font-mono text-xs font-bold tabular-nums">{milliseconds(clampedCursor)} / {milliseconds(totalDurationSec)} мс</span>
            </div>
          </div>

          <div className="grid items-stretch lg:grid-cols-[minmax(280px,2fr)_minmax(0,3fr)]">
            <figure className="flex flex-col justify-between bg-[#151f33] text-slate-100 lg:border-r lg:border-slate-700">
              <figcaption className="flex items-center justify-between gap-2 border-b border-slate-700 px-3 py-1.5 text-xs font-semibold sm:text-sm">
                <span className="truncate">{isArrhythmia ? 'Механизм на схеме сердца' : 'Проводящая система сердца'}</span>
                <span className="shrink-0 rounded bg-slate-800 px-1.5 py-0.5 text-[10.5px] font-bold" style={{ color: activePhase.color }}>
                  {activePhase.label}
                </span>
              </figcaption>
              <canvas ref={heart} width={700} height={630} role="img" aria-label={'Схема сердца. ' + activePhase.title}
                className="mx-auto block h-auto max-h-[156px] w-auto max-w-full sm:max-h-none sm:w-full sm:max-w-[360px]" />
              <p className="hidden border-t border-slate-700 px-3 py-2 text-xs leading-relaxed text-slate-300 sm:block">
                {isArrhythmia && arrhythmiaHeartState
                  ? arrhythmiaHeartState.legendNote
                  : (
                    <>
                      ПП и ЛП — правое и левое предсердия. ПЖ и ЛЖ — правый и левый желудочки.
                      {block && <span className="mt-1 block"><span className="font-bold text-red-300">×</span> — место блокады. <span className="text-amber-300">Жёлтые штрихи</span> — позднее проведение через миокард.</span>}
                    </>
                  )}
              </p>
            </figure>

            <div className="flex min-w-0 flex-col justify-between">
              <figure className="min-w-0 overflow-hidden">
                <figcaption className="flex flex-wrap items-center justify-between gap-1.5 px-3 py-1.5 text-xs font-semibold sm:py-2 sm:text-sm">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span>ЭКГ</span>
                    <div role="group" aria-label="Отведение ЭКГ" className="flex flex-wrap gap-1">
                      {LEADS.map(item => (
                        <button key={item} type="button" aria-pressed={lead === item}
                          onClick={() => {
                            setLead(item);
                            if (item === 'II') setCompareV1V6(false);
                          }}
                          className={`min-h-[34px] px-2.5 text-xs font-bold ${lead === item ? 'syngo-btn-active' : 'syngo-btn'}`}>
                          {item}
                        </button>
                      ))}
                      <button
                        type="button"
                        aria-pressed={compareV1V6}
                        onClick={() => {
                          setCompareV1V6((prev) => {
                            const next = !prev;
                            if (next && lead === 'II') setLead('V1');
                            return next;
                          });
                        }}
                        className={`hidden min-h-[34px] px-2.5 text-xs font-bold sm:inline-flex sm:items-center ${
                          compareV1V6 ? 'syngo-btn-red' : 'syngo-btn'
                        }`}
                      >
                        V1 + V6
                      </button>
                    </div>
                  </div>
                  {compareV1V6 && (
                    <span className="text-[11px] font-bold text-sky-800 dark:text-sky-300">
                      Синхронно V1 и V6 (активно: {lead})
                    </span>
                  )}
                </figcaption>
                <canvas
                  ref={ecg}
                  width={1160}
                  height={404}
                  role="img"
                  aria-label={'Синтетическая ЭКГ ' + lead + (compareV1V6 ? ' (синхронное сравнение пары)' : '') + '. Выделен участок «' + activePhase.label + '».'}
                  className="block h-auto w-full border-y border-slate-400/40"
                />
                {isArrhythmia ? (
                  <dl className="grid grid-cols-1 gap-1 px-3 py-1.5 text-center text-xs sm:grid-cols-3">
                    {arrhythmiaMeta.summaryMetrics.map(metric => (
                      <div key={metric.label}>
                        <dt className="inline font-semibold">{metric.label}:</dt>{' '}
                        <dd className="inline font-mono font-bold text-slate-800 dark:text-slate-100">{metric.value}</dd>
                      </div>
                    ))}
                  </dl>
                ) : (
                  <dl className="grid grid-cols-3 gap-1 px-3 py-1.5 text-center text-xs">
                    {intervals.map(interval => (
                      <div key={interval.label}>
                        <dt className="inline font-semibold">{interval.label}</dt>{' '}
                        <dd className="inline tabular-nums">{milliseconds(interval.end - interval.start)} мс</dd>
                      </div>
                    ))}
                  </dl>
                )}
              </figure>

              {/* Шпаргалка ключевых признаков на широком экране (выравнивает высоту со схемой сердца) */}
              <div
                data-physiology-key-card="true"
                className="hidden border-t border-slate-300/60 bg-slate-50/70 px-3 py-2.5 text-xs lg:block dark:border-slate-700/70 dark:bg-slate-900/50"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5">
                  <span className="font-bold text-slate-900 dark:text-slate-100">
                    Ключевые признаки на ЭКГ
                  </span>
                  <span className="syngo-inset px-2 py-0.5 text-[10.5px] font-bold text-sky-900 dark:text-sky-300">
                    {keyCard.mechanismBadge}
                  </span>
                </div>
                <ul className="list-disc space-y-1 pl-4 text-slate-700 dark:text-slate-200">
                  {keyCard.criteria.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
                <p className="mt-1.5 text-[11px] text-slate-600 dark:text-slate-300">
                  <strong>Дифдиагноз:</strong> {keyCard.differential}
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Пояснение фазы: на телефоне раскрывается под схемой и ЭКГ, на ПК всегда открыто */}
        <div className="syngo-panel rounded-md border border-l-4 px-3 py-2 sm:py-2.5" style={{ borderLeftColor: activePhase.color }}>
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold sm:text-base">{activePhase.title}</h3>
            <button
              type="button"
              aria-expanded={showMobileExplanation}
              onClick={() => setShowMobileExplanation((v) => !v)}
              className="syngo-btn flex shrink-0 items-center gap-1 px-2 py-1 text-[11px] font-semibold md:hidden"
            >
              {showMobileExplanation ? 'Скрыть' : 'Пояснение'}
              {showMobileExplanation ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            </button>
          </div>
          <div className={`${showMobileExplanation ? 'block' : 'hidden'} mt-1 space-y-1.5 text-sm leading-relaxed text-slate-700 md:block dark:text-slate-200`}>
            <p>{activePhase.description}</p>
            {isArrhythmia && (
              <p className="border-t border-slate-300/60 pt-1 text-xs font-medium text-slate-600 dark:border-slate-700/70 dark:text-slate-300">
                <strong>Клинический акцент:</strong> {arrhythmiaMeta.clinicalNote}
              </p>
            )}
          </div>
        </div>

        <PhysiologyEcgStrip
          source={stripSource}
          title={isArrhythmia ? arrhythmiaMeta.shortLabel : scenarios[pattern].label}
          cursorSec={clampedCursor}
          windowDurationSec={totalDurationSec}
          onSeek={seek}
        />

        <p className="pb-2 text-xs text-slate-600 dark:text-slate-300">
          Учебная схема и синтетическая ЭКГ.{' '}
          <a className="font-medium underline underline-offset-2" href="https://openstax.org/books/anatomy-and-physiology-2e/pages/19-2-cardiac-muscle-and-electrical-activity" target="_blank" rel="noreferrer">
            Источник по физиологии · OpenStax
          </a>{' · '}
          <a className="font-medium underline underline-offset-2" href="https://doi.org/10.1161/CIRCULATIONAHA.108.191095" target="_blank" rel="noreferrer">
            Внутрижелудочковое проведение · AHA/ACCF/HRS
          </a>
        </p>
      </div>
    </section>
  );
}
