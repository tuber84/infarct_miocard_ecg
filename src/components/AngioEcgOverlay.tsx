import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { STANDARD_LEADS } from '../core/content/coronaryCases';
import { sampleArtifactMv } from '../core/ecg/artifacts';
import {
  getEffectiveHeartRate,
  getLeadBadge,
  sampleEcgAtTimeMv,
} from '../core/ecg/ecgEngine';
import {
  EcgRenderOptions,
  LeadId,
  LeadShiftProfile,
  StageModifiers,
} from '../core/types';

interface AngioEcgOverlayProps {
  viewMode: 'anatomy' | 'angio';
  leadProfiles: Partial<Record<LeadId, LeadShiftProfile>>;
  stageMods: StageModifiers;
  heartRate: number;
  options: EcgRenderOptions;
  activeLead: LeadId;
  onChangeLead: (lead: LeadId) => void;
  onClose: () => void;
}

export const AngioEcgOverlay: React.FC<AngioEcgOverlayProps> = ({
  viewMode,
  leadProfiles,
  stageMods,
  heartRate,
  options,
  activeLead,
  onChangeLead,
  onClose,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(700);
  const height = width < 420 ? 38 : 54;

  // Отслеживаем ширину контейнера для непрерывной адаптивной развертки
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect && rect.width > 100) {
        setWidth(Math.round(rect.width));
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Сохраняем актуальные клинические параметры в ref для непрерывной анимации без перезапуска canvas
  const liveParamsRef = useRef({
    leadProfiles,
    stageMods,
    heartRate,
    options,
    activeLead,
    viewMode,
  });
  liveParamsRef.current = {
    leadProfiles,
    stageMods,
    heartRate,
    options,
    activeLead,
    viewMode,
  };

  // Анимация луча ЭКГ со стирающим зазором (реалистичное наложение без фоновой плашки)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const pxPerMm = 3.6;
    const speedMmSec = 25; // 25 мм/с
    const pxPerSec = pxPerMm * speedMmSec; // ~90 px/s
    const gainMmMv = 10;
    const pxPerMv = gainMmMv * pxPerMm; // ~36 px/mV
    const gapWidth = 22; // стирающий зазор перед лучом

    const buffer = new Float32Array(width);
    const initialized = new Uint8Array(width);
    let sweepX = 0;
    let simTime = 0;
    let lastTimestamp = performance.now();
    let animId: number;

    const render = (now: number) => {
      const dt = Math.min(0.1, (now - lastTimestamp) / 1000);
      lastTimestamp = now;

      const p = liveParamsRef.current;
      const effHr = getEffectiveHeartRate(p.heartRate, p.options.aivr);
      const beatDuration = 60 / effHr;
      const dx = Math.max(1, Math.round(dt * pxPerSec));

      for (let s = 0; s < dx; s++) {
        simTime += 1 / pxPerSec;
        const xIdx = sweepX % width;
        initialized[xIdx] = 1;

        let mv = sampleEcgAtTimeMv(
          simTime,
          beatDuration,
          p.activeLead,
          p.leadProfiles[p.activeLead],
          p.stageMods,
          p.options
        );
        if (p.options.artifacts) {
          mv += sampleArtifactMv(p.activeLead, simTime);
        }
        buffer[xIdx] = mv;
        sweepX = (sweepX + 1) % width;
      }

      ctx.clearRect(0, 0, width, height);

      // Изолиния по центру
      const baseY = height * 0.58;

      // Лёгкая миллиметровая направляющая с контрастной тенью
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)';
      ctx.lineWidth = 2;
      ctx.setLineDash([2, 5]);
      ctx.beginPath();
      ctx.moveTo(0, baseY);
      ctx.lineTo(width, baseY);
      ctx.stroke();

      ctx.strokeStyle = p.viewMode === 'angio' ? 'rgba(255, 255, 255, 0.25)' : 'rgba(74, 222, 128, 0.25)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.setLineDash([]);

      // Построение пути видимой волны
      const path = new Path2D();
      let drawing = false;

      for (let x = 0; x < width; x++) {
        const distAhead = (x - sweepX + width) % width;
        const inGap = distAhead < gapWidth;
        if (!initialized[x] || inGap) {
          drawing = false;
          continue;
        }
        const y = baseY - buffer[x] * pxPerMv;
        if (!drawing) {
          path.moveTo(x, y);
          drawing = true;
        } else {
          path.lineTo(x, y);
        }
      }

      // Отрисовка луча: двухпроходная (тёмный контрастный контур + яркая линия),
      // чтобы ЭКГ была идеально видна на любом рентгеновском фоне (и на тёмных сосудах, и на светлых тканях)
      if (p.viewMode === 'angio') {
        // 1. Контрастная тёмная окантовка
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.85)';
        ctx.lineWidth = 3.6;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.stroke(path);

        // 2. Яркая белая линия луча ангиографа
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.8;
        ctx.stroke(path);

        // Головка луча
        const headX = (sweepX - 1 + width) % width;
        const headY = baseY - buffer[headX] * pxPerMv;
        ctx.fillStyle = 'rgba(0, 0, 0, 0.9)';
        ctx.beginPath();
        ctx.arc(headX, headY, 3.5, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(headX, headY, 2.2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.8)';
        ctx.lineWidth = 3.4;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.stroke(path);

        ctx.strokeStyle = '#4ade80';
        ctx.lineWidth = 1.8;
        ctx.stroke(path);

        const headX = (sweepX - 1 + width) % width;
        const headY = baseY - buffer[headX] * pxPerMv;
        ctx.fillStyle = 'rgba(0, 0, 0, 0.85)';
        ctx.beginPath();
        ctx.arc(headX, headY, 3.5, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#86efac';
        ctx.beginPath();
        ctx.arc(headX, headY, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }

      animId = requestAnimationFrame(render);
    };

    animId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(animId);
  }, [width, height]);

  const badge = getLeadBadge(leadProfiles[activeLead], stageMods, activeLead);

  return (
    <div
      ref={containerRef}
      className="pointer-events-none absolute bottom-4 left-4 right-4 z-30 mx-auto max-w-5xl"
    >
      {/* Прозрачная информационная строка без фона (чистое OSD с контрастной тенью) */}
      <div className="flex items-center justify-between gap-1.5 pb-0.5 text-[10px] text-white [text-shadow:0_1px_3px_rgba(0,0,0,0.95)] sm:gap-2 sm:pb-1 sm:text-xs">
        <div className="pointer-events-auto flex flex-wrap items-center gap-1.5 sm:gap-2">
          {/* Селектор отведения */}
          <div className="flex items-center gap-1">
            {width >= 540 && (
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-200">
                Отведение:
              </span>
            )}
            <select
              aria-label="Выбор отведения ЭКГ"
              value={activeLead}
              onChange={(e) => onChangeLead(e.target.value as LeadId)}
              className="rounded border border-white/30 bg-black/40 px-1.5 py-0.5 font-mono text-xs font-extrabold text-white shadow-sm backdrop-blur-sm transition hover:border-white/60 focus:outline-none"
            >
              {STANDARD_LEADS.map((lid) => (
                <option key={lid} value={lid} className="bg-slate-900 text-white">
                  {lid}
                </option>
              ))}
            </select>
          </div>

          {/* Клинический бейдж смещения */}
          {badge.text && (
            <span
              className={`whitespace-nowrap rounded border px-1.5 py-0.5 font-mono text-[10.5px] font-bold shadow-sm ${
                badge.tone === 'ste'
                  ? 'border-red-400 bg-red-600/60 text-white'
                  : badge.tone === 'std'
                    ? 'border-sky-400 bg-sky-600/60 text-white'
                    : 'border-amber-400 bg-amber-600/60 text-white'
              }`}
            >
              {badge.text}
            </span>
          )}

          <span className="whitespace-nowrap font-mono text-[11px] font-semibold text-slate-100">
            ЧСС: <strong className="text-white">{heartRate}</strong> уд/мин
          </span>
        </div>

        <div className="pointer-events-auto flex shrink-0 items-center gap-2">
          {width >= 540 && (
            <span className="font-mono text-[10px] text-slate-200">
              25 мм/с · 10 мм/мВ
            </span>
          )}
          <button
            type="button"
            onClick={onClose}
            title="Скрыть мини-ЭКГ"
            className="rounded p-0.5 text-slate-300 transition hover:bg-black/40 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Холст линии ЭКГ прямо поверх ангиографии/3D без фона */}
      <div className="relative">
        <canvas
          ref={canvasRef}
          style={{ width: '100%', height: `${height}px` }}
          className="block"
        />
      </div>
    </div>
  );
};
