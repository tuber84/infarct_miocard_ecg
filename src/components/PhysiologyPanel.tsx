import { useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play, RotateCcw } from 'lucide-react';
import { CORONARY_CASES } from '../core/content/coronaryCases';
import { computeStageModifiers, getBeatTiming, sampleBeatMv } from '../core/ecg/ecgEngine';
import type { LeadShiftProfile, QrsPattern } from '../core/types';

const HEART_RATE = 72;
const RR = 60 / HEART_RATE;
const milliseconds = (seconds: number) => Math.round(seconds * 1000);
const LEADS = ['II', 'V1', 'V6'] as const;
type PhysiologyLead = typeof LEADS[number];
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

function drawEcg(context: CanvasRenderingContext2D, time: number, phase: Phase, dark: boolean,
  signal: number[], timing: Timing) {
  const { pOnset, pEnd, qrsOnset, j, tOnset, tPeak } = timing;
  const x = (seconds: number) => 22 + (seconds / RR) * 536;
  const baseline = 79;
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
  context.strokeStyle = dark ? '#dceeff' : '#102f51';
  context.lineWidth = 2;
  context.lineJoin = 'round';
  context.beginPath();
  signal.forEach((mv, index) => {
    const px = x(RR * index / (signal.length - 1));
    const py = baseline - mv * 38;
    if (index === 0) context.moveTo(px, py);
    else context.lineTo(px, py);
  });
  context.stroke();

  context.strokeStyle = dark ? '#f9d281' : '#9b611a';
  context.lineWidth = 1.4;
  context.beginPath();
  context.moveTo(x(time), 0);
  context.lineTo(x(time), 142);
  context.stroke();

  context.textAlign = 'center';
  context.fillStyle = dark ? '#c9d9ee' : '#253c55';
  context.font = 'bold 15px system-ui';
  context.fillText('P', x((pOnset + pEnd) / 2), 65);
  context.fillText('QRS', x((qrsOnset + j) / 2), 20);
  context.fillText('J', x(j) + 2, 116);
  context.fillText('ST', x((j + tOnset) / 2), 71);
  context.fillText('T', x(tPeak), 55);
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

export function PhysiologyPanel({ isDark }: { isDark: boolean }) {
  const [pattern, setPattern] = useState<QrsPattern>('normal');
  const [lead, setLead] = useState<PhysiologyLead>('II');
  const [cursor, setCursor] = useState(0);
  const [playing, setPlaying] = useState(false);
  const clock = useRef(0);
  const ecg = useRef<HTMLCanvasElement>(null);
  const heart = useRef<HTMLCanvasElement>(null);
  const block = pattern === 'normal' ? undefined : scenarios[pattern];
  const timing = useMemo(() => getBeatTiming(RR, false, pattern), [pattern]);
  const phases = useMemo(() => getPhases(timing, block), [timing, block]);
  const intervals = getIntervals(timing);
  const signal = useMemo(() => {
    const profile = pattern === 'lbbb' ? CORONARY_CASES.lbbb_benign.leads[lead]
      : pattern === 'rbbb' ? rbbbLeads[lead] : undefined;
    return Array.from({ length: 601 }, (_, index) =>
      sampleBeatMv(RR * index / 600, RR, lead, profile, stage, {
        aivr: false, artifacts: false, qrsPattern: pattern,
      }));
  }, [pattern, lead]);
  const phase = phases.find(item => cursor < item.end) ?? phases[phases.length - 1];

  const seek = (time: number) => {
    setPlaying(false);
    clock.current = time;
    setCursor(time);
  };

  useEffect(() => {
    if (!playing) return;
    let previous: number | undefined;
    let frame = 0;
    const animate = (now: number) => {
      if (previous !== undefined) {
        clock.current = (clock.current + Math.min(now - previous, 50) / 5000) % RR;
        setCursor(clock.current);
      }
      previous = now;
      frame = requestAnimationFrame(animate);
    };
    frame = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(frame);
  }, [playing]);

  useEffect(() => {
    const ecgContext = ecg.current?.getContext('2d');
    const heartContext = heart.current?.getContext('2d');
    ecgContext?.setTransform(2, 0, 0, 2, 0, 0);
    heartContext?.setTransform(2, 0, 0, 2, 0, 0);
    if (ecgContext) drawEcg(ecgContext, cursor, phase, isDark, signal, timing);
    if (heartContext) drawHeart(heartContext, phase, (cursor - phase.start) / (phase.end - phase.start), block);
  }, [cursor, isDark, phase, signal, timing, block]);

  return (
    <section aria-labelledby="physiology-title" className="min-h-0 flex-1 overflow-y-auto px-3 py-3 text-slate-900 dark:text-slate-100 sm:px-5 sm:py-4">
      <div className="mx-auto max-w-[1240px]">
        <div className="mb-3">
          <h2 id="physiology-title" className="text-xl font-extrabold sm:text-2xl">{scenarios[pattern].title}</h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Один синусовый цикл при {HEART_RATE} уд/мин. Выберите фазу или запустите замедленный показ.</p>
        </div>

        <div role="group" aria-label="Тип внутрижелудочкового проведения" className="mb-3 flex flex-wrap gap-1.5">
          {PATTERNS.map(item => (
            <button key={item} type="button" aria-pressed={pattern === item}
              className={`min-h-[40px] px-3 text-sm font-bold ${pattern === item ? 'syngo-btn-red' : 'syngo-btn'}`}
              onClick={() => {
                setPattern(item);
                setLead(item === 'normal' ? 'II' : 'V1');
                const selected = getBeatTiming(RR, false, item);
                seek(selected.qrsOnset + (selected.j - selected.qrsOnset) * 0.75);
              }}>
              {scenarios[item].label}
            </button>
          ))}
        </div>

        <div role="group" aria-label="Фазы синусового цикла" className="mb-3 flex flex-wrap gap-1.5">
          {phases.map(item => (
            <button key={item.id} type="button" aria-pressed={phase.id === item.id}
              className={`inline-flex min-h-[40px] items-center gap-1.5 px-2.5 py-1 text-xs font-bold sm:px-3 ${phase.id === item.id ? 'syngo-btn-active' : 'syngo-btn'}`}
              onClick={() => seek(item.start + (item.end - item.start) * (block && item.id === 'qrs' ? 0.75 : 0.5))}>
              <span aria-hidden="true" className="h-2 w-2 rounded-full border border-black/20" style={{ backgroundColor: item.color }} />
              {item.label}
            </button>
          ))}
        </div>

        <div className="grid items-start gap-3 lg:grid-cols-[minmax(280px,2fr)_minmax(0,3fr)]">
          <figure className="overflow-hidden rounded-md border border-slate-700 bg-[#151f33] text-slate-100">
            <figcaption className="border-b border-slate-700 px-3 py-2 text-sm font-semibold">Проводящая система сердца</figcaption>
            <canvas ref={heart} width={700} height={630} role="img" aria-label={'Схема сердца. ' + phase.title}
              className="mx-auto block h-auto w-full max-w-[280px] sm:max-w-[376px]" />
            <p className="border-t border-slate-700 px-3 py-2 text-xs leading-relaxed text-slate-300">
              ПП и ЛП — правое и левое предсердия. ПЖ и ЛЖ — правый и левый желудочки.
              {block && <span className="mt-1 block"><span className="font-bold text-red-300">×</span> — место блокады. <span className="text-amber-300">Жёлтые штрихи</span> — позднее проведение через миокард.</span>}
            </p>
          </figure>

          <div className="min-w-0 space-y-3">
            <figure className="syngo-panel min-w-0 overflow-hidden rounded-md border">
              <figcaption className="flex flex-wrap items-center justify-between gap-1 px-3 py-2 text-sm font-semibold">
                <div className="flex items-center gap-2">
                  <span>ЭКГ</span>
                  <div role="group" aria-label="Отведение ЭКГ" className="flex gap-1">
                    {LEADS.map(item => (
                      <button key={item} type="button" aria-pressed={lead === item}
                        onClick={() => setLead(item)}
                        className={`min-h-[36px] px-2.5 text-xs font-bold ${lead === item ? 'syngo-btn-active' : 'syngo-btn'}`}>
                        {item}
                      </button>
                    ))}
                  </div>
                </div>
                <span className="font-mono text-xs tabular-nums">{milliseconds(cursor)} / {milliseconds(RR)} мс</span>
              </figcaption>
              <canvas ref={ecg} width={1160} height={404} role="img" aria-label={'Синтетическая ЭКГ ' + lead + '. Выделен участок «' + phase.label + '».'}
                className="block h-auto w-full border-y border-slate-400/40" />
              <dl className="grid grid-cols-3 gap-1 px-3 py-2 text-center text-xs">
                {intervals.map(interval => (
                  <div key={interval.label}>
                    <dt className="inline font-semibold">{interval.label}</dt>{' '}
                    <dd className="inline tabular-nums">{milliseconds(interval.end - interval.start)} мс</dd>
                  </div>
                ))}
              </dl>
              <div className="flex flex-wrap items-center gap-2 border-t border-slate-400/40 px-3 py-2 sm:flex-nowrap">
                <div className="flex shrink-0 gap-1.5">
                  <button type="button" onClick={() => setPlaying(value => !value)}
                    className="syngo-btn-red inline-flex min-h-[40px] items-center gap-1.5 px-2.5 text-xs font-bold">
                    {playing ? <Pause aria-hidden="true" size={15} /> : <Play aria-hidden="true" size={15} />}
                    {playing ? 'Пауза' : 'Воспроизвести'}
                  </button>
                  <button type="button" onClick={() => seek(0)} aria-label="Вернуться к началу цикла"
                    className="syngo-btn flex h-10 w-10 items-center justify-center">
                    <RotateCcw aria-hidden="true" size={16} />
                  </button>
                </div>
                <input type="range" aria-label="Время внутри синусового цикла" min={0} max={milliseconds(RR)} step={1}
                  value={milliseconds(cursor)} onChange={event => seek(Number(event.target.value) / 1000)}
                  className="h-8 min-w-[112px] flex-1 cursor-pointer accent-blue-600 dark:accent-sky-400" />
              </div>
            </figure>

            <div className="syngo-panel rounded-md border border-l-4 px-3 py-2.5" style={{ borderLeftColor: phase.color }}>
              <h3 className="text-sm font-bold sm:text-base">{phase.title}</h3>
              <p className="mt-1 text-sm leading-relaxed text-slate-700 dark:text-slate-200">{phase.description}</p>
            </div>
          </div>
        </div>
        <p className="mt-3 pb-2 text-xs text-slate-600 dark:text-slate-300">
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
