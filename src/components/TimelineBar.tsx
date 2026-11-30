import React from 'react';
import { Activity, Clock, HeartPulse } from 'lucide-react';
import {
  DE_WINTER_STAGE_SUMMARIES,
  getNearestStagePreset,
  LBBB_SGARBOSSA_STAGE_SUMMARIES,
  NSTEMI_STAGE_SUMMARIES,
  PERICARDITIS_STAGE_SUMMARIES,
  STAGE_PRESETS,
  TAKOTSUBO_STAGE_SUMMARIES,
} from '../core/ecg/ecgEngine';
import { CaseId, LesionType, SyndromeCategory } from '../core/types';

interface TimelineBarProps {
  caseId: CaseId;
  timeline: number;
  onChangeTimeline: (val: number) => void;
  reperfused: boolean;
  onToggleReperfused: () => void;
  isPathological: boolean;
  category: SyndromeCategory;
  lesionType: LesionType;
  dock?: boolean;
}

const TimelineBarComponent: React.FC<TimelineBarProps> = ({
  caseId,
  timeline,
  onChangeTimeline,
  reperfused,
  onToggleReperfused,
  isPathological,
  category,
  lesionType,
  dock = false,
}) => {
  const nearest = getNearestStagePreset(timeline);
  const canCompareReperfusion = isPathological && lesionType !== 'none';
  const stageSource =
    caseId === 'de_winter'
      ? DE_WINTER_STAGE_SUMMARIES[nearest.id]
      : caseId === 'pericarditis'
        ? PERICARDITIS_STAGE_SUMMARIES[nearest.id]
        : caseId === 'takotsubo'
          ? TAKOTSUBO_STAGE_SUMMARIES[nearest.id]
          : caseId === 'lbbb_sgarbossa'
            ? LBBB_SGARBOSSA_STAGE_SUMMARIES[nearest.id]
            : category === 'nstemi' && lesionType !== 'occlusion'
              ? NSTEMI_STAGE_SUMMARIES[nearest.id]
              : nearest;
  const stageText = canCompareReperfusion && reperfused
    ? stageSource.reperfusionSummary
    : stageSource.summary;

  const pciButtonLabel =
    isPathological && lesionType === 'none'
      ? 'ЧКВ не показано (КА интактны)'
      : reperfused
        ? 'После ранней успешной реперфузии · TIMI 3'
        : 'Сравнить с ранней успешной реперфузией';

  if (dock) {
    return (
      <div className="syngo-panel shrink-0 border-t px-2.5 py-1.5 shadow-sm transition-colors sm:px-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-1">
            <span className="hidden items-center gap-1 pr-1 text-[10.5px] font-bold uppercase tracking-wider text-slate-700 xl:flex dark:text-slate-200">
              <Clock className="h-3 w-3 text-red-700 dark:text-red-400" />
              Этап:
            </span>
            {STAGE_PRESETS.map((stage) => {
              const isActive = stage.id === nearest.id;
              return (
                <button
                  key={stage.id}
                  type="button"
                  disabled={!isPathological}
                  title={`${stage.label} (${stage.timeRange})`}
                  onClick={() => onChangeTimeline(stage.timelineValue)}
                  className={`px-2 py-0.5 text-[11px] font-bold ${
                    isActive && isPathological ? 'syngo-btn-red' : 'syngo-btn'
                  }`}
                >
                  {stage.label}
                </button>
              );
            })}
          </div>

          <div className="hidden min-w-0 flex-1 items-center gap-2 sm:flex sm:max-w-[260px]">
            <span className="hidden text-[10px] font-semibold text-slate-500 sm:inline dark:text-slate-400">
              0 мин
            </span>
            <input
              type="range"
              aria-label="Шкала времени инфаркта"
              min={0}
              max={1}
              step={0.01}
              disabled={!isPathological}
              value={timeline}
              onChange={(e) => onChangeTimeline(parseFloat(e.target.value))}
              className="h-1.5 min-w-[80px] flex-1 cursor-pointer appearance-none rounded-lg bg-slate-300 accent-red-700 disabled:cursor-not-allowed disabled:opacity-40 dark:bg-slate-700"
            />
            <span className="hidden text-[10px] font-semibold text-slate-500 sm:inline dark:text-slate-400">
              &gt;1 мес
            </span>
          </div>

          <button
            type="button"
            disabled={!canCompareReperfusion}
            title={pciButtonLabel}
            onClick={onToggleReperfused}
            className={`flex shrink-0 items-center gap-1.5 px-2.5 py-1 text-[11px] font-bold ${
              !canCompareReperfusion
                ? 'syngo-btn'
                : reperfused
                  ? 'syngo-btn-green'
                  : 'syngo-btn-red'
            }`}
          >
            {reperfused && canCompareReperfusion ? (
              <HeartPulse className="h-3.5 w-3.5 animate-pulse" />
            ) : (
              <Activity className="h-3.5 w-3.5" />
            )}
            <span>
              {isPathological && lesionType === 'none'
                ? 'КА интактны'
                : reperfused
                  ? 'ЧКВ · TIMI 3'
                  : 'ЧКВ · сравнить'}
            </span>
          </button>
        </div>

        <p
          className="mt-1 hidden truncate text-[11px] text-slate-600 sm:block dark:text-slate-300"
          title={isPathological ? `${nearest.label} (${nearest.timeRange}): ${stageText}` : undefined}
        >
          {!isPathological ? (
            caseId === 'lbbb_benign' || caseId === 'early_repol'
              ? 'Статический ЭКГ-паттерн (без инфарктной эволюции ST–T и формирования Q).'
              : 'Выберите патологический сценарий, чтобы изучить эволюцию ЭКГ во времени и эффект ЧКВ.'
          ) : (
            <>
              <span className="font-bold text-slate-800 dark:text-slate-100">
                {nearest.label} ({nearest.timeRange}):
              </span>{' '}
              {stageText}
            </>
          )}
        </p>
      </div>
    );
  }

  return (
    <div className="syngo-panel rounded-md border px-4 py-3 shadow-sm transition-colors">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
            <Clock className="h-3.5 w-3.5 text-red-700 dark:text-red-400" />
            Условные этапы ЭКГ:
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {STAGE_PRESETS.map((stage) => {
              const isActive = stage.id === nearest.id;
              return (
                <button
                  key={stage.id}
                  type="button"
                  disabled={!isPathological}
                  onClick={() => onChangeTimeline(stage.timelineValue)}
                  className={`px-2.5 py-1 text-left ${
                    isActive && isPathological ? 'syngo-btn-red' : 'syngo-btn'
                  }`}
                >
                  <div className="text-[11px] font-bold leading-tight">{stage.label}</div>
                  <div
                    className={`text-[9.5px] leading-tight ${
                      isActive && isPathological ? 'text-red-100' : 'text-slate-600'
                    }`}
                  >
                    {stage.timeRange}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Тумблер ЧКВ / Реперфузия */}
        <button
          type="button"
          disabled={!canCompareReperfusion}
          onClick={onToggleReperfused}
          className={`flex items-center gap-2 px-3 py-1.5 text-xs font-bold ${
            !canCompareReperfusion
              ? 'syngo-btn'
              : reperfused
                ? 'syngo-btn-green'
                : 'syngo-btn-red'
          }`}
        >
          {reperfused && canCompareReperfusion ? (
            <HeartPulse className="h-4 w-4 animate-pulse" />
          ) : (
            <Activity className="h-4 w-4" />
          )}
          <span>{pciButtonLabel}</span>
        </button>
      </div>

      {/* Плавный слайдер времени */}
      <div className="mt-2.5 flex items-center gap-3">
        <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">0 мин</span>
        <input
          type="range"
          min={0}
          max={1}
          step={0.01}
          disabled={!isPathological}
          value={timeline}
          onChange={(e) => onChangeTimeline(parseFloat(e.target.value))}
          className="h-2 flex-1 cursor-pointer appearance-none rounded-lg bg-slate-200 accent-red-700 disabled:cursor-not-allowed disabled:opacity-40 dark:bg-slate-700"
        />
        <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">&gt;1 мес</span>
      </div>

      <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
        Сравнение учебных историй: переключатель показывает течение после ранней успешной реперфузии.
        Он не означает выполнение ЧКВ в выбранный поздний момент. Сроки этапов ориентировочные;
        по одной ЭКГ нельзя точно определить давность и объём некроза.
      </p>

      {/* Клиническое пояснение фазы */}
      <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-300">
        {!isPathological ? (
          caseId === 'lbbb_benign' || caseId === 'early_repol'
            ? 'Статический ЭКГ-паттерн (без инфарктной эволюции ST–T и формирования Q). При появлении ангинозной боли сравнивают с архивной плёнкой.'
            : 'Выберите патологический сценарий (ИМпST, ИМбпST, перикардит или Такоцубо), чтобы изучить эволюцию ЭКГ во времени.'
        ) : (
          <>
            <span className="font-bold text-slate-800 dark:text-slate-100">
              {nearest.label} ({nearest.timeRange}):
            </span>{' '}
            {stageText}
          </>
        )}
      </p>
    </div>
  );
};

export const TimelineBar = React.memo(TimelineBarComponent);
