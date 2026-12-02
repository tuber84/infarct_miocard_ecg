import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Download, GitCompare, Printer, Ruler, ScrollText, SlidersHorizontal, Sparkles, ZoomIn, ZoomOut } from 'lucide-react';
import { EXTRA_LEADS, STANDARD_LEADS } from '../core/content/coronaryCases';
import { getEcgMeasurements } from '../core/ecg/ecgEngine';
import { CaseId, ExtraLeadId, LeadId, StandardLeadId } from '../core/types';
import {
  drawEcgGrid,
  drawEcgWaveforms,
  type EcgExportMeta,
  type EcgRecording,
  type EcgSnapshot,
  exportEcgToPng,
  getInitialComparisonLead,
  GRID_3X4,
  GRID_6X2,
} from '../utils/ecgPaperRender';
import { drawPaperWear } from '../utils/ecgPaperTexture';
import EcgStComparison from './EcgStComparison';

interface EcgPaperProps extends EcgRecording {
  lockedClinicalSettings?: boolean;
  hideModelIntervals?: boolean;
  initialScrollToRhythm?: boolean;
  activeCaseId: CaseId;
  onChangeHeartRate: (hr: number) => void;
  onToggleArtifacts: () => void;
  showExtraRow: boolean;
  onToggleExtraRow: () => void;
  snapshotLabel?: string;
  comparisonContext?: string;
  exportMeta?: EcgExportMeta;
  extraLeads?: readonly ExtraLeadId[];
  leadMarking?: {
    marked: readonly StandardLeadId[];
    onToggle?: (lead: StandardLeadId) => void;
  };
  viewportScrollRef?: React.MutableRefObject<{ left: number; top: number }>;
}

interface CaliperBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

const MIN_BASE_PX_PER_MM = 4.2;

const EcgPaperComponent: React.FC<EcgPaperProps> = ({
  lockedClinicalSettings = false,
  hideModelIntervals = false,
  initialScrollToRhythm = false,
  activeCaseId,
  leadProfiles,
  stageMods,
  heartRate,
  onChangeHeartRate,
  options,
  onToggleArtifacts,
  showExtraRow,
  onToggleExtraRow,
  snapshotLabel,
  comparisonContext,
  exportMeta,
  extraLeads,
  leadMarking,
  viewportScrollRef,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const paperViewportRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const gridCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const textureCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [layout, setLayout] = useState<'3x4' | '6x2'>('3x4');
  const [speedMmSec, setSpeedMmSec] = useState<25 | 50>(25);
  const [gainMmMv, setGainMmMv] = useState<10 | 5>(10);
  const [zoom, setZoom] = useState<number>(1);
  const [paperTexture, setPaperTexture] = useState(true);
  const [caliperEnabled, setCaliperEnabled] = useState(false);
  const [caliper, setCaliper] = useState<CaliperBox | null>(null);
  const [snapshot, setSnapshot] = useState<EcgSnapshot | null>(null);
  const [comparisonLead, setComparisonLead] = useState<LeadId>('II');
  const [viewportWidth, setViewportWidth] = useState<number>(0);
  const [focusedLead, setFocusedLead] = useState<LeadId | null>(null);
  const [showMobileOptions, setShowMobileOptions] = useState(false);
  const pointerIdRef = useRef<number | null>(null);
  const previousCaliperRef = useRef<CaliperBox | null>(null);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const pendingScrollRef = useRef<number | null>(null);
  const pinchActiveRef = useRef(false);

  useEffect(() => {
    const el = paperViewportRef.current;
    if (!el) return;
    const syncWidth = (rawWidth: number) => {
      const next = Math.floor(rawWidth);
      if (next > 0) {
        setViewportWidth((prev) => (Math.abs(next - prev) >= 2 ? next : prev));
        if (viewportScrollRef?.current) {
          const { left, top } = viewportScrollRef.current;
          if (left > 0 && Math.abs(el.scrollLeft - left) > 2) el.scrollLeft = left;
          if (top > 0 && Math.abs(el.scrollTop - top) > 2) el.scrollTop = top;
        }
      }
    };
    syncWidth(el.clientWidth);
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect) syncWidth(rect.width);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [viewportScrollRef]);

  const totalPaperMmX = 264;
  const rowsCount = layout === '3x4' ? 4 : 6;
  const rowHeightMm = layout === '3x4' ? 32 : 28;
  const extraHeightMm = showExtraRow ? 32 : 0;
  const totalPaperMmY = 12 + rowsCount * rowHeightMm + extraHeightMm + 16;

  const basePxPerMm =
    viewportWidth > 0
      ? Math.max(MIN_BASE_PX_PER_MM, (viewportWidth - 1) / totalPaperMmX)
      : MIN_BASE_PX_PER_MM;
  const pxPerMm = basePxPerMm * zoom;
  const scaleRatio = pxPerMm / MIN_BASE_PX_PER_MM;
  const canvasWidth = Math.round(totalPaperMmX * pxPerMm);
  const canvasHeight = Math.round(totalPaperMmY * pxPerMm);

  // Удерживаем под пальцами ту же точку бумаги при изменении ширины canvas.
  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (stage) {
      stage.style.transform = '';
      stage.style.transformOrigin = '';
      stage.style.willChange = '';
    }
    if (pendingScrollRef.current !== null && paperViewportRef.current) {
      paperViewportRef.current.scrollLeft = pendingScrollRef.current;
      pendingScrollRef.current = null;
    }
  }, [zoom]);

  useEffect(() => {
    const viewport = paperViewportRef.current;
    if (!viewport) return;
    let gesture: {
      startDist: number;
      startZoom: number;
      previewZoom: number;
      anchorStageX: number;
      lastCenterX: number;
    } | null = null;
    const measure = (touches: TouchList) => {
      const a = touches[0];
      const b = touches[1];
      return {
        distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
        centerX: (a.clientX + b.clientX) / 2,
      };
    };
    const clearStageTransform = () => {
      const stage = stageRef.current;
      if (stage) {
        stage.style.transform = '';
        stage.style.transformOrigin = '';
        stage.style.willChange = '';
      }
    };
    const start = (event: TouchEvent) => {
      if (event.touches.length !== 2) return;
      const { distance, centerX } = measure(event.touches);
      if (distance < 1) return;
      pinchActiveRef.current = true;
      if (pointerIdRef.current !== null) {
        const activeId = pointerIdRef.current;
        pointerIdRef.current = null;
        if (canvasRef.current?.hasPointerCapture(activeId)) {
          canvasRef.current.releasePointerCapture(activeId);
        }
        setCaliper(previousCaliperRef.current);
      }
      const rect = viewport.getBoundingClientRect();
      gesture = {
        startDist: distance,
        startZoom: zoomRef.current,
        previewZoom: zoomRef.current,
        anchorStageX: viewport.scrollLeft + (centerX - rect.left),
        lastCenterX: centerX,
      };
      const stage = stageRef.current;
      if (stage) {
        stage.style.transformOrigin = '0 0';
        stage.style.willChange = 'transform';
      }
      event.preventDefault();
    };
    const move = (event: TouchEvent) => {
      if (!gesture || event.touches.length !== 2) return;
      event.preventDefault();
      const { distance, centerX } = measure(event.touches);
      const nextZoom = Math.max(
        0.75,
        Math.min(1.6, (gesture.startZoom * distance) / gesture.startDist)
      );
      const scale = nextZoom / gesture.startZoom;
      const rect = viewport.getBoundingClientRect();
      const tx = centerX - rect.left + viewport.scrollLeft - gesture.anchorStageX * scale;
      gesture.previewZoom = nextZoom;
      gesture.lastCenterX = centerX;
      const stage = stageRef.current;
      if (stage) {
        stage.style.transform = `translate3d(${tx.toFixed(2)}px, 0px, 0) scale(${scale.toFixed(4)})`;
      }
    };
    const end = (event: TouchEvent) => {
      if (event.touches.length < 2 && gesture) {
        const finalZoom = gesture.previewZoom;
        const scale = finalZoom / gesture.startZoom;
        const rect = viewport.getBoundingClientRect();
        const targetScroll = Math.max(
          0,
          gesture.anchorStageX * scale - (gesture.lastCenterX - rect.left)
        );
        gesture = null;
        if (Math.abs(finalZoom - zoomRef.current) < 0.001) {
          clearStageTransform();
          viewport.scrollLeft = targetScroll;
        } else {
          pendingScrollRef.current = targetScroll;
          setZoom(finalZoom);
        }
      }
      if (event.touches.length === 0) pinchActiveRef.current = false;
    };
    const cancel = () => {
      gesture = null;
      pinchActiveRef.current = false;
      clearStageTransform();
    };
    const preventSafariGesture = (event: Event) => {
      event.preventDefault();
    };
    viewport.addEventListener('touchstart', start, { passive: false });
    viewport.addEventListener('touchmove', move, { passive: false });
    viewport.addEventListener('touchend', end);
    viewport.addEventListener('touchcancel', cancel);
    viewport.addEventListener('gesturestart', preventSafariGesture, { passive: false });
    viewport.addEventListener('gesturechange', preventSafariGesture, { passive: false });
    return () => {
      viewport.removeEventListener('touchstart', start);
      viewport.removeEventListener('touchmove', move);
      viewport.removeEventListener('touchend', end);
      viewport.removeEventListener('touchcancel', cancel);
      viewport.removeEventListener('gesturestart', preventSafariGesture);
      viewport.removeEventListener('gesturechange', preventSafariGesture);
    };
  }, []);

  // 1. Кэшированная отрисовка миллиметровой сетки и калибровочных импульсов
  useEffect(() => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let gridCanvas = gridCanvasRef.current;
    if (!gridCanvas) {
      gridCanvas = document.createElement('canvas');
      gridCanvasRef.current = gridCanvas;
    }
    const targetW = Math.round(canvasWidth * dpr);
    const targetH = Math.round(canvasHeight * dpr);
    if (gridCanvas.width !== targetW || gridCanvas.height !== targetH) {
      gridCanvas.width = targetW;
      gridCanvas.height = targetH;
    }

    const gctx = gridCanvas.getContext('2d');
    if (!gctx) return;
    gctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    drawEcgGrid(gctx, {
      canvasWidth,
      canvasHeight,
      pxPerMm,
      totalPaperMmX,
      totalPaperMmY,
      layout,
      rowsCount,
      rowHeightMm,
      gainMmMv,
      showExtraRow,
      extraLeads,
    });
  }, [
    canvasWidth,
    canvasHeight,
    pxPerMm,
    totalPaperMmX,
    totalPaperMmY,
    layout,
    gainMmMv,
    showExtraRow,
    extraLeads,
    rowsCount,
    rowHeightMm,
  ]);

  // 1b. Кэшированная текстура термобумаги (косметический слой)
  useEffect(() => {
    if (!paperTexture) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let texCanvas = textureCanvasRef.current;
    if (!texCanvas) {
      texCanvas = document.createElement('canvas');
      textureCanvasRef.current = texCanvas;
    }
    const targetW = Math.round(canvasWidth * dpr);
    const targetH = Math.round(canvasHeight * dpr);
    if (texCanvas.width !== targetW || texCanvas.height !== targetH) {
      texCanvas.width = targetW;
      texCanvas.height = targetH;
    }

    const tctx = texCanvas.getContext('2d');
    if (!tctx) return;
    tctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    tctx.clearRect(0, 0, canvasWidth, canvasHeight);
    drawPaperWear(tctx, { canvasWidth, canvasHeight, pxPerMm });
  }, [canvasWidth, canvasHeight, pxPerMm, paperTexture]);

  // 2. Быстрая отрисовка сигналов поверх кэшированной миллиметровой бумаги
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.round(canvasWidth * dpr);
    const targetH = Math.round(canvasHeight * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (gridCanvasRef.current) {
      ctx.drawImage(gridCanvasRef.current, 0, 0, canvasWidth, canvasHeight);
    }

    drawEcgWaveforms(ctx, {
      pxPerMm,
      scaleRatio,
      layout,
      rowsCount,
      rowHeightMm,
      speedMmSec,
      gainMmMv,
      showExtraRow,
      extraLeads,
      caliperEnabled,
      leadProfiles,
      stageMods,
      heartRate,
      options,
      snapshot,
    });

    if (paperTexture && textureCanvasRef.current) {
      ctx.drawImage(textureCanvasRef.current, 0, 0, canvasWidth, canvasHeight);
    }
  }, [
    canvasWidth,
    canvasHeight,
    pxPerMm,
    zoom,
    layout,
    speedMmSec,
    gainMmMv,
    caliperEnabled,
    leadProfiles,
    stageMods,
    heartRate,
    options,
    snapshot,
    showExtraRow,
    extraLeads,
    rowsCount,
    rowHeightMm,
    paperTexture,
  ]);

  // Координаты измерений хранятся в миллиметрах бумаги и переживают изменение масштаба.
  const getPointerPos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(totalPaperMmX, (e.clientX - rect.left) / rect.width * totalPaperMmX)),
      y: Math.max(0, Math.min(totalPaperMmY, (e.clientY - rect.top) / rect.height * totalPaperMmY)),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!caliperEnabled || pinchActiveRef.current || !e.isPrimary || e.button !== 0 || pointerIdRef.current !== null) return;
    const p = getPointerPos(e);
    previousCaliperRef.current = caliper;
    pointerIdRef.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    setCaliper({ x1: p.x, y1: p.y, x2: p.x, y2: p.y });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!caliperEnabled || pointerIdRef.current !== e.pointerId) return;
    const p = getPointerPos(e);
    setCaliper(prev => prev ? { ...prev, x2: p.x, y2: p.y } : null);
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (pointerIdRef.current !== e.pointerId) return;
    if (e.type === 'pointerup') handlePointerMove(e);
    pointerIdRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };

  // Изменение скорости, усиления или раскладки меняет смысл рамки: начинаем измерение заново.
  useEffect(() => { setCaliper(null); pointerIdRef.current = null; }, [speedMmSec, gainMmMv, layout, showExtraRow, extraLeads, leadProfiles, stageMods, heartRate]);

  const activeExtraLeads = useMemo(
    () => (extraLeads ?? EXTRA_LEADS) as readonly ExtraLeadId[],
    [extraLeads]
  );

  const scrollToFocusedLead = useCallback((lead: LeadId) => {
    const vp = paperViewportRef.current;
    if (!vp) return;
    const grid = layout === '3x4' ? GRID_3X4 : GRID_6X2;
    let targetRow = -1;
    let targetCol = -1;
    let colsInRow = grid[0].length;
    for (let r = 0; r < grid.length; r++) {
      const c = grid[r].indexOf(lead);
      if (c >= 0) {
        targetRow = r;
        targetCol = c;
        colsInRow = grid[r].length;
        break;
      }
    }
    if (targetRow < 0 && showExtraRow) {
      const extraIdx = activeExtraLeads.indexOf(lead as ExtraLeadId);
      if (extraIdx >= 0) {
        targetRow = rowsCount;
        targetCol = extraIdx;
        colsInRow = activeExtraLeads.length;
      }
    }
    if (targetRow < 0 || targetCol < 0) return;
    const leftMm = 14 + targetCol * (250 / colsInRow);
    const topMm = 12 + targetRow * rowHeightMm;
    const nextLeft = Math.max(0, leftMm * pxPerMm - 10);
    const nextTop = Math.max(0, topMm * pxPerMm - 8);
    vp.scrollLeft = nextLeft;
    vp.scrollTop = nextTop;
    if (viewportScrollRef) {
      viewportScrollRef.current = { left: nextLeft, top: nextTop };
    }
  }, [layout, showExtraRow, activeExtraLeads, rowsCount, rowHeightMm, pxPerMm, viewportScrollRef]);

  useEffect(() => {
    if (!focusedLead) return;
    const id = requestAnimationFrame(() => scrollToFocusedLead(focusedLead));
    return () => cancelAnimationFrame(id);
  }, [focusedLead, scrollToFocusedLead]);

  useEffect(() => {
    if (!showExtraRow && focusedLead && !STANDARD_LEADS.includes(focusedLead as StandardLeadId)) {
      setFocusedLead(null);
    }
  }, [showExtraRow, focusedLead]);

  const scrollToRhythmStrip = useCallback(() => {
    const vp = paperViewportRef.current;
    if (!vp || layout !== '3x4') return;
    setFocusedLead(null);
    const rhythmTopMm = 12 + 3 * rowHeightMm;
    const nextTop = Math.max(0, rhythmTopMm * pxPerMm - 8);
    vp.scrollLeft = 0;
    vp.scrollTop = nextTop;
    if (viewportScrollRef) {
      viewportScrollRef.current = { left: 0, top: nextTop };
    }
  }, [layout, rowHeightMm, pxPerMm, viewportScrollRef]);

  const appliedRhythmFocusRef = useRef(false);
  useEffect(() => {
    if (!initialScrollToRhythm || appliedRhythmFocusRef.current) return;
    if (viewportScrollRef?.current && (viewportScrollRef.current.top > 2 || viewportScrollRef.current.left > 2)) {
      appliedRhythmFocusRef.current = true;
      return;
    }
    const id = requestAnimationFrame(() => {
      scrollToRhythmStrip();
      appliedRhythmFocusRef.current = true;
    });
    return () => cancelAnimationFrame(id);
  }, [initialScrollToRhythm, scrollToRhythmStrip, viewportScrollRef]);

  const caliperStats = (() => {
    if (!caliper) return null;
    const dxMm = Math.abs(caliper.x2 - caliper.x1);
    const dyMm = Math.abs(caliper.y2 - caliper.y1);
    const dtMs = Math.round((dxMm / speedMmSec) * 1000);
    const estBpm = dtMs > 120 ? Math.round(60000 / dtMs) : null;
    const dMv = (dyMm / gainMmMv).toFixed(2);
    return { dxMm: dxMm.toFixed(1), dyMm: dyMm.toFixed(1), dtMs, estBpm, dMv };
  })();

  const measurements = getEcgMeasurements(
    heartRate,
    options.aivr,
    options.qrsPattern,
    options.rhythmDisorder
  );
  const recording = useMemo(
    () => ({ leadProfiles, stageMods, heartRate, options }),
    [leadProfiles, stageMods, heartRate, options]
  );

  const captureSnapshot = () => {
    setSnapshot({
      ...recording,
      label: snapshotLabel ?? 'Зафиксированная кривая',
      caseId: activeCaseId,
      comparisonContext,
    });
    setComparisonLead(getInitialComparisonLead(recording));
  };

  const handleExportPng = (mode: 'clean' | 'annotated') => {
    exportEcgToPng({
      mode,
      totalPaperMmX,
      totalPaperMmY,
      layout,
      rowsCount,
      rowHeightMm,
      speedMmSec,
      gainMmMv,
      showExtraRow,
      leadProfiles,
      stageMods,
      heartRate,
      options,
      snapshot,
      exportMeta,
      paperTexture,
    });
  };

  const secondaryToolbarControls = (
    <>
      {!lockedClinicalSettings && (
        <button
          type="button"
          onClick={onToggleExtraRow}
          className={`px-2 py-0.5 font-bold ${
            showExtraRow ? 'syngo-btn-amber' : 'syngo-btn'
          }`}
        >
          + V3R/V4R, V7–V9
        </button>
      )}

      {!lockedClinicalSettings && (
        <button
          type="button"
          onClick={onToggleArtifacts}
          className={`flex items-center gap-1 px-2 py-0.5 font-bold ${
            options.artifacts ? 'syngo-btn-active' : 'syngo-btn'
          }`}
        >
          <Sparkles className="h-3 w-3" />
          Артефакты
        </button>
      )}

      <button
        type="button"
        onClick={() => setPaperTexture((v) => !v)}
        title="Реалистичная термобумага: зерно и неравномерный тон (косметический слой, на измерения не влияет)"
        className={`flex items-center gap-1 px-2 py-0.5 font-bold ${
          paperTexture ? 'syngo-btn-active' : 'syngo-btn'
        }`}
      >
        <ScrollText className="h-3 w-3" />
        Бумага
      </button>

      {!lockedClinicalSettings && (
        <>
          <button
            type="button"
            onClick={captureSnapshot}
            title="Зафиксировать текущую кривую как синий пунктирный контур «Было» для сравнения динамики"
            className={`flex items-center gap-1 px-2 py-0.5 font-bold ${
              snapshot ? 'syngo-btn-blue' : 'syngo-btn'
            }`}
          >
            <GitCompare className="h-3 w-3" />
            {snapshot ? 'Обновить «Было»' : 'Зафиксировать «Было»'}
          </button>

          <button
            type="button"
            onClick={() => handleExportPng('clean')}
            title="Скачать PNG-плёнку высокого разрешения без диагноза (раздатка для обучения)"
            className="syngo-btn flex items-center gap-1 px-2 py-0.5 font-bold"
          >
            <Download className="h-3 w-3" />
            PNG (чистая)
          </button>

          <button
            type="button"
            onClick={() => handleExportPng('annotated')}
            title="Скачать PNG-плёнку с названием сценария, артерией и критериями ЭКГ"
            className="syngo-btn flex items-center gap-1 px-2 py-0.5 font-bold"
          >
            <Download className="h-3 w-3" />
            PNG (разбор)
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            title="Распечатать ленту на лист А4 (альбомная ориентация)"
            className="syngo-btn flex items-center gap-1 px-2 py-0.5 font-bold"
          >
            <Printer className="h-3 w-3" />
            Печать
          </button>
        </>
      )}
    </>
  );

  return (
    <div className="ecg-paper syngo-panel min-w-0 rounded-md border shadow-sm transition-colors">
      {/* Панель инструментов чтения и калипер непосредственно у бумаги */}
      <div className="no-print syngo-panel border-b border-slate-300/60 md:sticky md:top-0 md:z-20 dark:border-slate-700/70">
        <div className="flex flex-wrap items-center justify-between gap-1.5 px-2.5 py-1.5 sm:px-3 sm:py-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="syngo-card flex gap-0.5 p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setSpeedMmSec(25)}
                className={`px-2 py-0.5 font-bold ${
                  speedMmSec === 25 ? 'syngo-btn-red' : 'syngo-btn'
                }`}
              >
                25 мм/с
              </button>
              <button
                type="button"
                onClick={() => setSpeedMmSec(50)}
                className={`px-2 py-0.5 font-bold ${
                  speedMmSec === 50 ? 'syngo-btn-red' : 'syngo-btn'
                }`}
              >
                50 мм/с
              </button>
            </div>

            <div className="syngo-card flex gap-0.5 p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setGainMmMv(10)}
                className={`px-2 py-0.5 font-bold ${
                  gainMmMv === 10 ? 'syngo-btn-red' : 'syngo-btn'
                }`}
              >
                10 мм/мВ
              </button>
              <button
                type="button"
                onClick={() => setGainMmMv(5)}
                className={`px-2 py-0.5 font-bold ${
                  gainMmMv === 5 ? 'syngo-btn-red' : 'syngo-btn'
                }`}
              >
                5 мм/мВ
              </button>
            </div>

            <div className="syngo-card flex items-center gap-0.5 px-1 py-0.5">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.75, +(z - 0.15).toFixed(2)))}
                className="syngo-btn p-0.5"
                title="Уменьшить"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setZoom(1)}
                className="px-1.5 font-mono text-[11px] font-bold text-slate-800 dark:text-slate-100"
              >
                {Math.round(zoom * 100)}%
              </button>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(1.6, +(z + 0.15).toFixed(2)))}
                className="syngo-btn p-0.5"
                title="Увеличить"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                setCaliperEnabled((v) => {
                  if (v) setCaliper(null);
                  return !v;
                });
              }}
              className={`flex items-center gap-1 px-2 py-0.5 text-[11px] font-bold ${
                caliperEnabled ? 'syngo-btn-blue' : 'syngo-btn'
              }`}
            >
              <Ruler className="h-3 w-3" />
              Калипер
            </button>

            <div className="syngo-card flex gap-0.5 p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setLayout('3x4')}
                className={`px-2 py-0.5 font-bold ${
                  layout === '3x4' ? 'syngo-btn-red' : 'syngo-btn'
                }`}
              >
                3×4 + ритм
              </button>
              <button
                type="button"
                onClick={() => setLayout('6x2')}
                className={`px-2 py-0.5 font-bold ${
                  layout === '6x2' ? 'syngo-btn-red' : 'syngo-btn'
                }`}
              >
                6×2
              </button>
            </div>

            <button
              type="button"
              aria-expanded={showMobileOptions}
              onClick={() => setShowMobileOptions((v) => !v)}
              className={`flex items-center gap-1 px-2 py-0.5 text-[11px] font-bold md:hidden ${
                showMobileOptions ? 'syngo-btn-active' : 'syngo-btn'
              }`}
            >
              <SlidersHorizontal className="h-3 w-3" />
              Опции ленты
            </button>
          </div>

          <div className="hidden flex-wrap items-center gap-1.5 text-[11px] md:flex">
            {secondaryToolbarControls}
          </div>
        </div>

        {showMobileOptions && (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-300/60 px-2.5 py-1.5 text-[11px] md:hidden dark:border-slate-700/70">
            {secondaryToolbarControls}
          </div>
        )}

        {caliperEnabled && (
          <div data-caliper-readout role="status" className="mx-2.5 mb-1.5 flex items-center gap-2 rounded-md border border-blue-200 bg-blue-950/95 px-2.5 py-1 text-xs font-medium text-white shadow-sm sm:mx-3">
            <Ruler className="h-3.5 w-3.5 shrink-0 text-blue-300" />
            {caliperStats && (Number(caliperStats.dxMm) > 0.2 || Number(caliperStats.dyMm) > 0.2) ? (
              <span className="font-mono">
                Δt = {caliperStats.dtMs} мс ({caliperStats.dxMm} мм)
                {caliperStats.estBpm ? ` · ~${caliperStats.estBpm} уд/мин` : ''} | ΔU ={' '}
                {caliperStats.dyMm} мм ({caliperStats.dMv} мВ)
              </span>
            ) : (
              <span>P / QRS — начала, J — конец QRS, Tк — конец T. Растяните рамку для измерения.</span>
            )}
          </div>
        )}
      </div>

      {snapshot && (
        <EcgStComparison
          before={snapshot}
          after={recording}
          lead={comparisonLead}
          onChangeLead={setComparisonLead}
          onReset={() => setSnapshot(null)}
          sameScenario={snapshot.caseId === activeCaseId && snapshot.comparisonContext === comparisonContext}
          speedMmSec={speedMmSec}
          gainMmMv={gainMmMv}
        />
      )}

      {/* Мобильная навигация по группам и фокус на выбранном отведении */}
      <div className="no-print space-y-1.5 border-b border-slate-200 bg-slate-50 px-2.5 py-1.5 md:hidden dark:border-slate-800 dark:bg-slate-800/80" aria-label="Переход к отведениям">
        <div className="flex flex-wrap items-center gap-1.5">
          {(layout === '3x4' ? ['I–III', 'aVR–aVF', 'V1–V3', 'V4–V6'] : ['I–aVF', 'V1–V6']).map((label, index) => (
            <button
              key={label}
              type="button"
              className="rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              onClick={() => {
                setFocusedLead(null);
                if (paperViewportRef.current) {
                  const left = index * 250 / (layout === '3x4' ? 4 : 2) * pxPerMm;
                  paperViewportRef.current.scrollLeft = left;
                  if (viewportScrollRef) viewportScrollRef.current.left = left;
                }
              }}
            >
              {label}
            </button>
          ))}
          {layout === '3x4' && (
            <button
              type="button"
              onClick={scrollToRhythmStrip}
              className="rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              Ритм II (10 с)
            </button>
          )}
          {showExtraRow && (
            <button
              type="button"
              className="rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              onClick={() => {
                setFocusedLead(null);
                if (paperViewportRef.current) paperViewportRef.current.scrollLeft = 0;
                stageRef.current?.querySelector('[data-extra-leads-start]')?.scrollIntoView({ block: 'center', inline: 'nearest' });
              }}
            >
              Доп. отведения
            </button>
          )}
          {focusedLead && (
            <button
              type="button"
              onClick={() => {
                setFocusedLead(null);
                if (paperViewportRef.current) {
                  paperViewportRef.current.scrollTop = 0;
                  if (viewportScrollRef) viewportScrollRef.current.top = 0;
                }
              }}
              className="syngo-btn-red ml-auto px-2.5 py-1.5 text-xs font-bold"
            >
              Вся лента
            </button>
          )}
        </div>

        <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
          <span className="shrink-0 text-[10.5px] font-semibold text-slate-500 dark:text-slate-400">
            Фокус:
          </span>
          {[...STANDARD_LEADS, ...(showExtraRow ? activeExtraLeads : [])].map((lid) => {
            const active = focusedLead === lid;
            return (
              <button
                key={lid}
                type="button"
                aria-pressed={active}
                onClick={() => setFocusedLead((prev) => (prev === lid ? null : lid))}
                className={`shrink-0 rounded px-2 py-1 text-[11px] font-bold ${
                  active
                    ? 'syngo-btn-active'
                    : 'border border-slate-300/80 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                }`}
              >
                {lid}
              </button>
            );
          })}
        </div>
      </div>

      <p className="px-3 py-1 text-[11px] text-slate-600 md:hidden dark:text-slate-400">
        {caliperEnabled
          ? 'Проведите пальцем по ЭКГ для измерения. Двумя пальцами меняйте масштаб. Для прокрутки выключите калипер.'
          : 'Листайте ленту по горизонтали. Разведите или сведите два пальца для изменения масштаба.'}
      </p>

      <div
        ref={paperViewportRef}
        data-ecg-viewport
        onScroll={(e) => {
          if (viewportScrollRef) {
            viewportScrollRef.current = {
              left: e.currentTarget.scrollLeft,
              top: e.currentTarget.scrollTop,
            };
          }
        }}
        className={`relative max-w-full bg-slate-100 dark:bg-slate-950/60 ${
          focusedLead ? 'max-md:max-h-[220px] overflow-auto' : 'overflow-x-auto'
        }`}
      >
        <div ref={stageRef} className="relative mx-auto block w-fit bg-[#fff9f9] shadow-sm">
          <canvas
            ref={canvasRef}
            aria-label="Лента ЭКГ"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerEnd}
            onPointerCancel={handlePointerEnd}
            onLostPointerCapture={handlePointerEnd}
            style={{ width: canvasWidth, height: canvasHeight, touchAction: caliperEnabled ? 'none' : 'pan-x pan-y' }}
            className={`block ${caliperEnabled ? 'cursor-crosshair' : 'cursor-default'}`}
          />
          {showExtraRow && <span data-extra-leads-start aria-hidden="true" className="pointer-events-none absolute left-0"
            style={{ top: (12 + rowsCount * rowHeightMm) * pxPerMm }} />}

          {leadMarking && (layout === '3x4' ? GRID_3X4 : GRID_6X2).flatMap((row, rowIndex) =>
            row.map((id, columnIndex) => {
              const lead = id as StandardLeadId;
              const marked = leadMarking.marked.includes(lead);
              if (!leadMarking.onToggle && !marked) return null;
              return <button
                key={lead}
                type="button"
                disabled={!leadMarking.onToggle}
                aria-label={`Отметить отведение ${lead}`}
                aria-pressed={marked}
                onClick={() => leadMarking.onToggle?.(lead)}
                style={{
                  left: (14 + columnIndex * 250 / row.length) * pxPerMm,
                  top: (12 + rowIndex * rowHeightMm + rowHeightMm * 0.6 - 15) * pxPerMm,
                }}
                className={`absolute z-10 min-h-8 min-w-10 rounded border px-1.5 text-xs font-bold shadow-sm ${marked
                  ? 'border-sky-800 bg-sky-700 text-white'
                  : 'border-slate-300 bg-white text-slate-800 hover:border-sky-700'}`}
              >{lead}</button>;
            })
          )}

          {caliperEnabled && caliper && (
            <div
              className="pointer-events-none absolute border-2 border-blue-600 bg-blue-500/15"
              style={{
                left: Math.min(caliper.x1, caliper.x2) * pxPerMm,
                top: Math.min(caliper.y1, caliper.y2) * pxPerMm,
                width: Math.abs(caliper.x2 - caliper.x1) * pxPerMm,
                height: Math.abs(caliper.y2 - caliper.y1) * pxPerMm,
              }}
            />
          )}
        </div>

      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-300">
        {hideModelIntervals ? (
          <div className="text-[11.5px] font-medium text-slate-600 dark:text-slate-300">
            Самостоятельное измерение: используйте калипер и скорость 25/50 мм/с (точные интервалы модели откроются после ответа).
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-4 font-mono text-[11.5px]">
            <span title="Границы волн заданы генератором; это не автоматическое измерение клинической ЭКГ.">Интервалы модели:</span>
            <span>
              <strong className="text-slate-800 dark:text-slate-100">ЧСС:</strong> {measurements.hr} уд/мин
            </span>
            <span>
              <strong className="text-slate-800 dark:text-slate-100">PR:</strong>{' '}
              {options.aivr
                ? '— (РИА)'
                : options.rhythmDisorder === 'wenckebach'
                  ? '162→268 мс (Мобитц I)'
                  : options.rhythmDisorder === 'av_block_1'
                    ? '248 мс (АВ-блок I ст.)'
                    : `${measurements.prMs} мс`}
            </span>
            <span>
              <strong className="text-slate-800 dark:text-slate-100">QRS:</strong> {measurements.qrsMs} мс
            </span>
            <span>
              <strong className="text-slate-800 dark:text-slate-100">QT/QTc (Базетт):</strong> {measurements.qtMs}/
              {measurements.qtcMs} мс
            </span>
            {!options.aivr && options.rhythmDisorder === 'pvc' && (
              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10.5px] font-bold text-amber-900 dark:bg-amber-950/70 dark:text-amber-200">
                + ЖЭС (PVC)
              </span>
            )}
          </div>
        )}

        {!lockedClinicalSettings && <div className="no-print flex items-center gap-2">
          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">ЧСС:</span>
          <input
            type="range"
            min={45}
            max={135}
            step={1}
            value={heartRate}
            onChange={(e) => onChangeHeartRate(Number(e.target.value))}
            className="h-1.5 w-28 cursor-pointer accent-red-700"
          />
          <span className="w-12 font-mono text-[11px] font-bold text-slate-700 dark:text-slate-200">
            {heartRate}
          </span>
        </div>}
      </div>
    </div>
  );
};

export const EcgPaper = React.memo(EcgPaperComponent);
