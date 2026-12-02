import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Ruler } from 'lucide-react';
import {
  buildPhysiologyStripTrace,
  type PhysiologyLead,
  type PhysiologyStripSource,
} from '../core/ecg/arrhythmiaPhysiology';

interface PhysiologyEcgStripProps {
  source: PhysiologyStripSource;
  title: string;
  cursorSec: number;
  windowDurationSec: number;
  onSeek: (timeSec: number) => void;
}

interface RulerBoxMm {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

const PX_PER_MM = 4.2;
const LEFT_MARGIN_MM = 4;
const SIGNAL_START_MM = 14;
const RIGHT_MARGIN_MM = 6;
const TOP_MARGIN_MM = 8;
const BOTTOM_MARGIN_MM = 10;
const GAIN_MM_PER_MV = 10;

export const PhysiologyEcgStrip: React.FC<PhysiologyEcgStripProps> = ({
  source,
  title,
  cursorSec,
  windowDurationSec,
  onSeek,
}) => {
  const [layout, setLayout] = useState<'3ch' | 'rhythm10s'>('3ch');
  const [speedMmSec, setSpeedMmSec] = useState<25 | 50>(25);
  const [rulerEnabled, setRulerEnabled] = useState(false);
  const [ruler, setRuler] = useState<RulerBoxMm | null>(null);
  const pointerIdRef = useRef<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  const sourceKey =
    source.kind === 'conduction' ? `cond:${source.pattern}` : `arr:${source.id}`;

  useEffect(() => {
    setRuler(null);
    pointerIdRef.current = null;
  }, [sourceKey, layout, speedMmSec]);

  const durationSec = layout === '3ch' ? 6 : 10;
  const leads: readonly PhysiologyLead[] = layout === '3ch' ? ['II', 'V1', 'V6'] : ['II'];
  const rowHeightMm = layout === '3ch' ? 26 : 34;

  const totalWidthMm = SIGNAL_START_MM + durationSec * speedMmSec + RIGHT_MARGIN_MM;
  const totalHeightMm = TOP_MARGIN_MM + leads.length * rowHeightMm + BOTTOM_MARGIN_MM;
  const svgWidthPx = Math.round(totalWidthMm * PX_PER_MM);
  const svgHeightPx = Math.round(totalHeightMm * PX_PER_MM);

  const traces = useMemo(() => {
    const sampleRateHz = speedMmSec === 50 ? 200 : 125;
    return leads.map((lead, idx) => {
      const samples = buildPhysiologyStripTrace(source, lead, durationSec, sampleRateHz);
      const baselineMm = TOP_MARGIN_MM + idx * rowHeightMm + rowHeightMm * 0.62;
      const pts: string[] = [];
      for (let i = 0; i < samples.length; i++) {
        const tSec = (durationSec * i) / (samples.length - 1);
        const xMm = SIGNAL_START_MM + tSec * speedMmSec;
        const yMm = baselineMm - samples[i] * GAIN_MM_PER_MV;
        pts.push(`${i === 0 ? 'M' : 'L'}${xMm.toFixed(2)},${yMm.toFixed(2)}`);
      }
      const calPath = [
        `M${LEFT_MARGIN_MM},${baselineMm}`,
        `h1.5`,
        `v-${GAIN_MM_PER_MV}`,
        `h5`,
        `v${GAIN_MM_PER_MV}`,
        `h1.5`,
      ].join(' ');
      return {
        lead,
        baselineMm,
        rowTopMm: TOP_MARGIN_MM + idx * rowHeightMm,
        signalPath: pts.join(' '),
        calPath,
      };
    });
  }, [source, leads, durationSec, speedMmSec, rowHeightMm]);

  const secondMarks = useMemo(
    () => Array.from({ length: durationSec + 1 }, (_, sec) => sec),
    [durationSec]
  );

  const activeWindowWidthMm = Math.min(durationSec, windowDurationSec) * speedMmSec;
  const clampedCursorMm =
    SIGNAL_START_MM + Math.max(0, Math.min(durationSec, cursorSec)) * speedMmSec;

  const getPosMm = (e: React.PointerEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const rect = svg.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(totalWidthMm, ((e.clientX - rect.left) / rect.width) * totalWidthMm)),
      y: Math.max(0, Math.min(totalHeightMm, ((e.clientY - rect.top) / rect.height) * totalHeightMm)),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!e.isPrimary || e.button !== 0) return;
    const p = getPosMm(e);
    if (!rulerEnabled) {
      const clickedSec = (p.x - SIGNAL_START_MM) / speedMmSec;
      if (clickedSec >= 0 && clickedSec <= windowDurationSec) {
        onSeek(clickedSec);
      }
      return;
    }
    pointerIdRef.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    setRuler({ x1: p.x, y1: p.y, x2: p.x, y2: p.y });
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!rulerEnabled || pointerIdRef.current !== e.pointerId) return;
    const p = getPosMm(e);
    setRuler((prev) => (prev ? { ...prev, x2: p.x, y2: p.y } : null));
  };

  const handlePointerEnd = (e: React.PointerEvent<SVGSVGElement>) => {
    if (pointerIdRef.current !== e.pointerId) return;
    if (e.type === 'pointerup') handlePointerMove(e);
    pointerIdRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const rulerStats = useMemo(() => {
    if (!ruler) return null;
    const dxMm = Math.abs(ruler.x2 - ruler.x1);
    const dyMm = Math.abs(ruler.y2 - ruler.y1);
    const dtMs = Math.round((dxMm / speedMmSec) * 1000);
    const estBpm = dtMs > 120 ? Math.round(60000 / dtMs) : null;
    const dMv = (dyMm / GAIN_MM_PER_MV).toFixed(2);
    return { dxMm: dxMm.toFixed(1), dyMm: dyMm.toFixed(1), dtMs, estBpm, dMv };
  }, [ruler, speedMmSec]);

  return (
    <section
      data-physiology-ecg-strip="true"
      aria-label="Синхронная миллиметровая ЭКГ-плёнка"
      className="syngo-panel overflow-hidden rounded-md border shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-300/60 px-3 py-2 dark:border-slate-700/70">
        <div className="min-w-0">
          <h3 className="text-xs font-extrabold text-slate-900 sm:text-sm dark:text-slate-100">
            ЭКГ-плёнка на миллиметровой бумаге · {title}
          </h3>
          <p className="text-[11px] text-slate-600 dark:text-slate-400">
            {speedMmSec} мм/с · {GAIN_MM_PER_MV} мм/мВ ·{' '}
            {rulerEnabled
              ? 'Протяните рамку для измерения интервалов и вольтажа'
              : 'Кликните по подсвеченному окну, чтобы переставить курсор схемы сердца'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <div className="syngo-card flex gap-0.5 p-0.5">
            <button
              type="button"
              aria-pressed={layout === '3ch'}
              onClick={() => setLayout('3ch')}
              className={`px-2 py-1 text-[11px] font-bold ${layout === '3ch' ? 'syngo-btn-red' : 'syngo-btn'}`}
            >
              3 канала (II · V1 · V6, 6 с)
            </button>
            <button
              type="button"
              aria-pressed={layout === 'rhythm10s'}
              onClick={() => setLayout('rhythm10s')}
              className={`px-2 py-1 text-[11px] font-bold ${layout === 'rhythm10s' ? 'syngo-btn-red' : 'syngo-btn'}`}
            >
              Полоса ритма II (10 с)
            </button>
          </div>

          <div className="syngo-card flex gap-0.5 p-0.5">
            {([25, 50] as const).map((spd) => (
              <button
                key={spd}
                type="button"
                aria-pressed={speedMmSec === spd}
                onClick={() => setSpeedMmSec(spd)}
                className={`px-2 py-1 text-[11px] font-bold ${speedMmSec === spd ? 'syngo-btn-active' : 'syngo-btn'}`}
              >
                {spd} мм/с
              </button>
            ))}
          </div>

          <button
            type="button"
            aria-pressed={rulerEnabled}
            onClick={() => setRulerEnabled((v) => !v)}
            className={`flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold ${
              rulerEnabled ? 'syngo-btn-blue' : 'syngo-btn'
            }`}
          >
            <Ruler className="h-3.5 w-3.5" />
            Линейка
          </button>
        </div>
      </div>

      {rulerEnabled && (
        <div
          data-strip-ruler-readout="true"
          role="status"
          className="mx-3 mt-2 flex items-center gap-2 rounded border border-blue-200 bg-blue-950/95 px-2.5 py-1 text-xs font-medium text-white shadow-sm"
        >
          <Ruler className="h-3.5 w-3.5 shrink-0 text-blue-300" />
          {rulerStats && (Number(rulerStats.dxMm) > 0.2 || Number(rulerStats.dyMm) > 0.2) ? (
            <span className="font-mono">
              Δt = {rulerStats.dtMs} мс ({rulerStats.dxMm} мм)
              {rulerStats.estBpm ? ` · ~${rulerStats.estBpm} уд/мин` : ''} | ΔU = {rulerStats.dyMm} мм ({rulerStats.dMv} мВ)
            </span>
          ) : (
            <span>Протяните рамку по миллиметровой сетке для измерения длительности (мс) и амплитуды (мВ).</span>
          )}
        </div>
      )}

      <div className="w-full min-w-0 overflow-x-auto bg-[#fffaf6] p-2">
        <svg
          ref={svgRef}
          width={svgWidthPx}
          height={svgHeightPx}
          viewBox={`0 0 ${totalWidthMm} ${totalHeightMm}`}
          role="img"
          aria-label={`Миллиметровая ЭКГ-плёнка: ${title}`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerEnd}
          className={`block select-none ${rulerEnabled ? 'cursor-crosshair touch-none' : 'cursor-pointer touch-pan-x'}`}
        >
          <defs>
            <pattern id="phys-strip-mm" width="1" height="1" patternUnits="userSpaceOnUse">
              <path d="M 1 0 L 0 0 0 1" fill="none" stroke="#f8d4d4" strokeWidth="0.14" />
            </pattern>
            <pattern id="phys-strip-5mm" width="5" height="5" patternUnits="userSpaceOnUse">
              <rect width="5" height="5" fill="url(#phys-strip-mm)" />
              <path d="M 5 0 L 0 0 0 5" fill="none" stroke="#e5a0a0" strokeWidth="0.24" />
            </pattern>
          </defs>

          <rect width={totalWidthMm} height={totalHeightMm} fill="#fffaf6" />
          <rect width={totalWidthMm} height={totalHeightMm} fill="url(#phys-strip-5mm)" />

          {/* Подсветка синхронного с диаграммой окна времени */}
          <rect
            x={SIGNAL_START_MM}
            y={TOP_MARGIN_MM - 2}
            width={activeWindowWidthMm}
            height={leads.length * rowHeightMm + 2}
            fill="#0284c7"
            fillOpacity="0.06"
            stroke="#0284c7"
            strokeOpacity="0.32"
            strokeWidth="0.3"
            strokeDasharray="1.5 1.2"
          />

          {/* Дорожки отведений */}
          {traces.map((tr) => (
            <g key={tr.lead}>
              <path
                d={tr.calPath}
                fill="none"
                stroke="#111827"
                strokeWidth="0.4"
                strokeLinejoin="miter"
              />
              <path
                d={tr.signalPath}
                fill="none"
                stroke="#0f172a"
                strokeWidth="0.42"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              <rect
                x={SIGNAL_START_MM + 1}
                y={tr.rowTopMm + 1.2}
                width={layout === '3ch' ? 8 : 34}
                height={5.2}
                rx="0.8"
                fill="#fffaf6"
                fillOpacity="0.88"
              />
              <text
                x={SIGNAL_START_MM + 2.2}
                y={tr.rowTopMm + 4.9}
                fontSize="3.6"
                fontWeight="700"
                fill="#0f172a"
                fontFamily="system-ui, sans-serif"
              >
                {layout === 'rhythm10s' ? 'II · ритм (10 с)' : tr.lead}
              </text>
            </g>
          ))}

          {/* Временные метки секунд по нижней кромке */}
          {secondMarks.map((sec) => {
            const xMm = SIGNAL_START_MM + sec * speedMmSec;
            const yBase = TOP_MARGIN_MM + leads.length * rowHeightMm + 1.5;
            return (
              <g key={sec}>
                <line
                  x1={xMm}
                  y1={yBase - 1.5}
                  x2={xMm}
                  y2={yBase + 1}
                  stroke="#475569"
                  strokeWidth="0.35"
                />
                <text
                  x={xMm}
                  y={yBase + 5.2}
                  textAnchor="middle"
                  fontSize="3.2"
                  fontWeight="600"
                  fill="#475569"
                  fontFamily="ui-monospace, monospace"
                >
                  {sec} с
                </text>
              </g>
            );
          })}

          {/* Синхронный курсор схемы сердца */}
          <line
            x1={clampedCursorMm}
            y1={TOP_MARGIN_MM - 2}
            x2={clampedCursorMm}
            y2={TOP_MARGIN_MM + leads.length * rowHeightMm}
            stroke="#b45309"
            strokeWidth="0.55"
          />

          {/* Рамка измерительной линейки */}
          {rulerEnabled && ruler && (
            <rect
              x={Math.min(ruler.x1, ruler.x2)}
              y={Math.min(ruler.y1, ruler.y2)}
              width={Math.abs(ruler.x2 - ruler.x1)}
              height={Math.abs(ruler.y2 - ruler.y1)}
              fill="#2563eb"
              fillOpacity="0.16"
              stroke="#1d4ed8"
              strokeWidth="0.45"
            />
          )}
        </svg>
      </div>
    </section>
  );
};
