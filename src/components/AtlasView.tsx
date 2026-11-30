import { useCallback, useMemo, useState } from 'react';
import {
  AlertCircle,
  GitBranch,
  Heart,
  HeartPulse,
  Moon,
  RotateCcw,
  Sparkles,
  Sun,
} from 'lucide-react';
import {
  CORONARY_CASES,
  resolveCaseForDominance,
} from '../core/content/coronaryCases';
import {
  buildManualFallbackLeads,
  computeFrontalVectors,
  computeStageModifiers,
  getNearestStagePreset,
} from '../core/ecg/ecgEngine';
import { localizeFromManualLeads } from '../core/ecg/localizer';
import { getAtlasScenario } from '../core/scenarios/catalog';
import {
  CaseId,
  Dominance,
  LeadId,
  LeadShiftProfile,
  ManualLeadState,
  RhythmDisorder,
} from '../core/types';
import { AhaBullseye } from './AhaBullseye';
import { CabreraCircle } from './CabreraCircle';
import { ClinicalInsights } from './ClinicalInsights';
import { EcgPaper } from './EcgPaper';
import { Heart3D } from './Heart3D';
import { LeadCardsPanel } from './LeadCardsPanel';
import { LiveMonitor } from './LiveMonitor';
import { TimelineBar } from './TimelineBar';

const STEMI_CASES: CaseId[] = [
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

const NSTEMI_CASES: CaseId[] = [
  'nstemi_antlat',
  'nstemi_inf',
  'nstemi_tinv',
  'wellens_a',
  'wellens_b',
  'de_winter',
  'lmca',
];

const MIMIC_CASES: CaseId[] = [
  'lbbb_sgarbossa',
  'lbbb_benign',
  'pericarditis',
  'early_repol',
  'takotsubo',
];

const CHIP_LABELS: Partial<Record<CaseId, string>> = {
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

type AtlasGroupTab = 'stemi' | 'nstemi' | 'mimic';
export type AtlasSubTab = 'localizer' | 'cathlab' | 'ecg' | 'insights' | 'physiology';

export function AtlasView({
  initialCaseId,
  isDark = false,
  activeTab,
  onTabChange,
  onToggleTheme,
}: {
  initialCaseId: CaseId;
  isDark?: boolean;
  activeTab: AtlasSubTab;
  onTabChange: (tab: AtlasSubTab) => void;
  onToggleTheme?: () => void;
}) {
  const initialCase = CORONARY_CASES[initialCaseId];
  const [activeCaseId, setActiveCaseId] = useState<CaseId>(initialCaseId);
  const [preferredGroup, setPreferredGroup] = useState<AtlasGroupTab>(
    MIMIC_CASES.includes(initialCaseId)
      ? 'mimic'
      : initialCase.category === 'nstemi'
        ? 'nstemi'
        : 'stemi'
  );
  const [dominance, setDominance] = useState<Dominance>('right');
  const [timeline, setTimeline] = useState<number>(0.35);
  const [reperfused, setReperfused] = useState<boolean>(false);

  const [manualMode, setManualMode] = useState<boolean>(false);
  const [manualStates, setManualStates] = useState<Partial<Record<LeadId, ManualLeadState>>>({});

  const [heartRate, setHeartRate] = useState<number>(initialCase.defaultHeartRate);
  const [artifacts, setArtifacts] = useState<boolean>(false);
  const [aivr, setAivr] = useState<boolean>(false);
  const [rhythmDisorder, setRhythmDisorder] = useState<RhythmDisorder>('none');
  const [showExtraRow, setShowExtraRow] = useState<boolean>(
    initialCase.recommendedExtraLeads.length > 0
  );

  // Обратный локализатор в ручном режиме
  const localization = useMemo(
    () => localizeFromManualLeads(manualStates, dominance),
    [manualStates, dominance]
  );

  const effectiveCaseId: CaseId = manualMode
    ? localization.primaryCaseId ?? 'normal'
    : activeCaseId;
  const hasManualHypothesis = !manualMode || localization.primaryCaseId !== null;

  const resolvedCase = useMemo(
    () => resolveCaseForDominance(effectiveCaseId, dominance),
    [effectiveCaseId, dominance]
  );
  const recommendedExtraLeads = manualMode
    ? localization.recommendedExtraLeads
    : resolvedCase.caseData.recommendedExtraLeads;

  const stageMods = useMemo(
    () => computeStageModifiers(timeline, reperfused),
    [timeline, reperfused]
  );

  // Итоговый профиль отведений для ЭКГ: в ручном режиме комбинируем найденный кейс и явные клики пользователя
  const effectiveLeadProfiles: Partial<Record<LeadId, LeadShiftProfile>> = useMemo(() => {
    if (!manualMode) return resolvedCase.leads;
    const manualFallback = buildManualFallbackLeads(manualStates);
    return {
      ...resolvedCase.leads,
      ...manualFallback,
    };
  }, [manualMode, resolvedCase.leads, manualStates]);

  const handleSelectCase = useCallback((id: CaseId) => {
    setManualMode(false);
    setManualStates({});
    setActiveCaseId(id);
    const nextCase = CORONARY_CASES[id];
    if (MIMIC_CASES.includes(id)) {
      setPreferredGroup('mimic');
    } else if (nextCase.category === 'stemi' || nextCase.category === 'nstemi') {
      setPreferredGroup(nextCase.category);
    }
    setHeartRate(nextCase.defaultHeartRate);
    if (!nextCase.isPathological || nextCase.lesionType === 'none') {
      setReperfused(false);
      setAivr(false);
    }
    setShowExtraRow(nextCase.recommendedExtraLeads.length > 0);
  }, []);

  const handleToggleLeadManual = useCallback((lead: LeadId) => {
    if (!manualMode) {
      setTimeline(0.35);
      setReperfused(false);
      setAivr(false);
    }
    setManualStates((prev) => {
      const current = prev[lead] ?? 'normal';
      const nextState: ManualLeadState =
        current === 'normal'
          ? 'ste'
          : current === 'ste'
            ? 'std'
            : current === 'std'
              ? 'tinv'
              : 'normal';

      const updated: Partial<Record<LeadId, ManualLeadState>> = { ...prev };
      if (nextState === 'normal') {
        delete updated[lead];
      } else {
        updated[lead] = nextState;
      }

      const hasAny = Object.keys(updated).length > 0;
      setManualMode(hasAny);
      return updated;
    });
  }, [manualMode]);

  const handleResetManual = useCallback(() => {
    setManualMode(false);
    setManualStates({});
  }, []);

  const handleToggleReperfused = useCallback(() => {
    setReperfused((prev) => {
      const next = !prev;
      if (!next) setAivr(false);
      return next;
    });
  }, []);

  const handleToggleAivr = useCallback(() => {
    setAivr((prev) => {
      const next = !prev;
      if (next) setRhythmDisorder('none');
      return next;
    });
  }, []);
  const handleChangeRhythmDisorder = useCallback((next: RhythmDisorder) => {
    setRhythmDisorder(next);
    if (next !== 'none') setAivr(false);
  }, []);
  const handleToggleArtifacts = useCallback(() => setArtifacts((v) => !v), []);
  const handleToggleExtraRow = useCallback(() => setShowExtraRow((v) => !v), []);

  const ecgOptions = useMemo(
    () => ({
      artifacts,
      aivr,
      qrsPattern: resolvedCase.caseData.qrsPattern,
      rhythmDisorder,
    }),
    [artifacts, aivr, resolvedCase.caseData.qrsPattern, rhythmDisorder]
  );

  const frontalVectors = useMemo(
    () => computeFrontalVectors(effectiveLeadProfiles, stageMods, heartRate, ecgOptions),
    [effectiveLeadProfiles, stageMods, heartRate, ecgOptions]
  );

  const nearestStage = getNearestStagePreset(timeline);
  const snapshotLabel = manualMode
    ? 'Ручной профиль ЭКГ'
    : `${resolvedCase.caseData.shortTitle} · ${nearestStage.label}${reperfused ? ' (ЧКВ)' : ''}`;
  const comparisonContext = manualMode
    ? `${dominance}:ручной:${JSON.stringify(Object.entries(manualStates).sort())}`
    : dominance;
  const exportMeta = useMemo(
    () => ({
      title: manualMode ? 'КардиоАтлас ЭКГ · Ручной анализ' : resolvedCase.caseData.shortTitle,
      subtitle: `${nearestStage.label} (${nearestStage.timeRange})${reperfused ? ' · после ЧКВ (TIMI 3)' : ''} · ${dominance === 'right' ? 'Правый тип' : 'Левый тип'}`,
      arteryName: manualMode
        ? 'Оценка по отмеченным отведениям'
        : `${resolvedCase.arteryName} — ${resolvedCase.segmentLabel}`,
      criteria: resolvedCase.caseData.clinicalInsights.ecgCriteria,
    }),
    [manualMode, resolvedCase, nearestStage, reperfused, dominance]
  );

  // Отведение по умолчанию для монитора реального времени
  const defaultMonitorLead: LeadId = useMemo(() => {
    if (effectiveCaseId === 'rca_prox' || effectiveCaseId === 'rca_dist' || effectiveCaseId === 'pda') return 'III';
    if (effectiveCaseId === 'nstemi_inf' || effectiveCaseId === 'pericarditis') return 'II';
    if (effectiveCaseId === 'lcx' || effectiveCaseId === 'nstemi_antlat') return 'V5';
    if (effectiveCaseId === 'nstemi_tinv' || effectiveCaseId === 'early_repol' || effectiveCaseId === 'takotsubo') return 'V4';
    if (
      effectiveCaseId === 'wellens_a' ||
      effectiveCaseId === 'wellens_b' ||
      effectiveCaseId === 'de_winter'
    ) {
      return 'V3';
    }
    if (effectiveCaseId === 'd1') return 'aVL';
    if (effectiveCaseId === 'lmca') return 'aVR';
    if (effectiveCaseId === 'normal') return 'II';
    return 'V2';
  }, [effectiveCaseId]);

  const isPathological = resolvedCase.caseData.isPathological;
  const activeTabGroup: AtlasGroupTab = MIMIC_CASES.includes(effectiveCaseId)
    ? 'mimic'
    : resolvedCase.caseData.category === 'nstemi'
      ? 'nstemi'
      : resolvedCase.caseData.category === 'stemi'
        ? 'stemi'
        : preferredGroup;
  const groupCases =
    activeTabGroup === 'mimic'
      ? MIMIC_CASES
      : activeTabGroup === 'nstemi'
        ? NSTEMI_CASES
        : STEMI_CASES;

  const isMimic = resolvedCase.caseData.category === 'mimic';
  const isUrgentStemiLike =
    resolvedCase.caseData.category === 'stemi' || effectiveCaseId === 'de_winter';
  const isStaticNormalOrBenign = !isPathological && !isMimic;

  return (
    <div className="syngo-surface flex h-full min-h-0 flex-col overflow-hidden text-slate-900 transition-colors dark:text-slate-100">
      {/* Компактная верхняя шапка Атласа: сценарий + тип + быстрые чипы */}
      <header className="syngo-panel z-30 shrink-0 border-b shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-md bg-red-700 text-white shadow-sm md:hidden">
              <Heart className="h-4 w-4" />
            </div>
            <div>
              <h1 className="text-sm font-extrabold tracking-tight text-slate-900 sm:text-base dark:text-slate-100">
                КардиоАтлас ЭКГ ·{' '}
                <span className="text-red-700 dark:text-red-400">ОКС: ИМпST / ИМбпST</span>
              </h1>
            </div>
          </div>

          {/* Выбор клинического сценария, типа кровоснабжения и тема (на мобильном) */}
          <div className="flex min-w-0 max-w-full flex-wrap items-center gap-1.5 sm:gap-2">
            <select
              value={manualMode ? 'custom' : activeCaseId}
              onChange={(e) => {
                const val = e.target.value;
                if (val !== 'custom') handleSelectCase(val as CaseId);
              }}
              className="syngo-select min-w-0 max-w-full px-2 py-1 text-xs font-semibold focus:outline-none"
            >
              {manualMode && (
                <option value="custom">Ручной подбор по отведениям</option>
              )}
              <optgroup label="ИМ с подъёмом ST (ИМпST / STEMI)">
                {STEMI_CASES.map((id) => (
                  <option key={id} value={id}>
                    {getAtlasScenario(id).title}
                  </option>
                ))}
              </optgroup>
              <optgroup label="ОКСбпST: ИМбпST и особые ЭКГ-паттерны">
                {NSTEMI_CASES.map((id) => (
                  <option key={id} value={id}>
                    {getAtlasScenario(id).title}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Блокады и мимики STEMI">
                {MIMIC_CASES.map((id) => (
                  <option key={id} value={id}>
                    {getAtlasScenario(id).title}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Без острой патологии">
                <option value="normal">{CORONARY_CASES.normal.shortTitle}</option>
              </optgroup>
            </select>

            <div className="syngo-card flex items-center gap-0.5 p-0.5 text-xs">
              <span className="hidden items-center gap-1 pl-1.5 pr-1 text-[10.5px] font-semibold text-slate-600 lg:flex dark:text-slate-300">
                <GitBranch className="h-3 w-3" />
                Тип:
              </span>
              <button
                type="button"
                onClick={() => setDominance('right')}
                className={`px-2 py-0.5 text-[11px] font-bold ${
                  dominance === 'right' ? 'syngo-btn-active' : 'syngo-btn'
                }`}
              >
                Правый тип
              </button>
              <button
                type="button"
                onClick={() => setDominance('left')}
                className={`px-2 py-0.5 text-[11px] font-bold ${
                  dominance === 'left' ? 'syngo-btn-active' : 'syngo-btn'
                }`}
              >
                Левый тип
              </button>
            </div>

            {onToggleTheme && (
              <button
                type="button"
                onClick={onToggleTheme}
                aria-label="Переключить тему"
                className="syngo-btn inline-flex items-center p-1.5 md:hidden"
              >
                {isDark ? (
                  <Sun className="h-3.5 w-3.5 text-amber-500" />
                ) : (
                  <Moon className="h-3.5 w-3.5 text-slate-700" />
                )}
              </button>
            )}
          </div>
        </div>

        {/* Тонкая полоса выбора группы ОКС и чипов сценариев */}
        {activeTab !== 'physiology' && (
          <div className={`${activeTab === 'cathlab' ? 'hidden md:flex' : 'flex'} items-center justify-between gap-2 overflow-x-auto border-t border-slate-300/60 px-3 py-1 dark:border-slate-700/70`}>
            <div className="flex shrink-0 items-center gap-1.5">
              <div className="syngo-card flex shrink-0 gap-0.5 p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => {
                    setPreferredGroup('stemi');
                    if (activeTabGroup !== 'stemi' || effectiveCaseId === 'normal' || manualMode) {
                      handleSelectCase(STEMI_CASES[0]);
                    }
                  }}
                  className={`px-2.5 py-0.5 font-bold ${
                    activeTabGroup === 'stemi' && effectiveCaseId !== 'normal'
                      ? 'syngo-btn-red'
                      : 'syngo-btn'
                  }`}
                >
                  ИМпST (STEMI)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPreferredGroup('nstemi');
                    if (activeTabGroup !== 'nstemi' || effectiveCaseId === 'normal' || manualMode) {
                      handleSelectCase(NSTEMI_CASES[0]);
                    }
                  }}
                  className={`px-2.5 py-0.5 font-bold ${
                    activeTabGroup === 'nstemi' && effectiveCaseId !== 'normal'
                      ? 'syngo-btn-amber'
                      : 'syngo-btn'
                  }`}
                >
                  ОКСбпST / паттерны
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPreferredGroup('mimic');
                    if (activeTabGroup !== 'mimic' || effectiveCaseId === 'normal' || manualMode) {
                      handleSelectCase(MIMIC_CASES[0]);
                    }
                  }}
                  className={`px-2.5 py-0.5 font-bold ${
                    activeTabGroup === 'mimic' && effectiveCaseId !== 'normal'
                      ? 'syngo-btn-blue'
                      : 'syngo-btn'
                  }`}
                >
                  Блокады / мимики
                </button>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                {groupCases.map((id) => {
                  const isSel = !manualMode && activeCaseId === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => handleSelectCase(id)}
                      className={`px-2 py-0.5 text-[11px] font-bold ${
                        isSel
                          ? activeTabGroup === 'mimic'
                            ? id === 'lbbb_sgarbossa'
                              ? 'syngo-btn-red'
                              : 'syngo-btn-blue'
                            : activeTabGroup === 'nstemi'
                              ? 'syngo-btn-amber'
                              : 'syngo-btn-red'
                          : 'syngo-btn'
                      }`}
                    >
                      {CHIP_LABELS[id] ?? getAtlasScenario(id).title.split('(')[0].trim()}
                    </button>
                  );
                })}
              </div>
            </div>

            <button
              type="button"
              onClick={() => handleSelectCase('normal')}
              className={`shrink-0 px-2.5 py-0.5 text-[11px] font-bold ${
                !manualMode && activeCaseId === 'normal' ? 'syngo-btn-green' : 'syngo-btn'
              }`}
            >
              Норма
            </button>
          </div>
        )}
      </header>

      {/* Рабочая область в одном окне */}
      <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {/* Вкладки Локализатор и С-дуга (КАГ) разделяют один постоянный экземпляр Heart3D */}
        <div
          className={
            activeTab === 'localizer'
              ? 'grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-y-auto p-2.5 lg:grid-cols-12 lg:overflow-hidden lg:p-3'
              : activeTab === 'cathlab'
                ? 'flex min-h-0 flex-1 flex-col p-2 sm:p-2.5'
                : 'hidden'
          }
        >
          {/* Левая панель: Отведения (только в Локализаторе) */}
          <div className={activeTab === 'localizer' ? 'min-w-0 lg:col-span-4 lg:h-full lg:overflow-y-auto xl:col-span-3' : 'hidden'}>
            <LeadCardsPanel
              leadProfiles={effectiveLeadProfiles}
              stageMods={stageMods}
              qrsPattern={resolvedCase.caseData.qrsPattern}
              manualMode={manualMode}
              manualStates={manualStates}
              recommendedExtraLeads={recommendedExtraLeads}
              onToggleLeadManual={handleToggleLeadManual}
              onResetManual={handleResetManual}
            />
          </div>

          {/* Центр: 3D-сердце / КАГ (не размонтируется при переключении вкладок!) */}
          <div
            className={
              activeTab === 'localizer'
                ? 'min-w-0 min-h-[400px] lg:col-span-4 lg:flex lg:h-full lg:min-h-0 lg:flex-col xl:col-span-5'
                : 'flex min-h-0 flex-1 flex-col'
            }
          >
            {manualMode && activeTab === 'localizer' && (
              <p className="mb-1.5 shrink-0 text-xs text-slate-600 dark:text-slate-400">
                {hasManualHypothesis
                  ? 'Анатомия похожего учебного примера; ИСА и TIMI по разметке не подтверждены.'
                  : 'Анатомия по текущей разметке не определена.'}
              </p>
            )}
            {hasManualHypothesis ? (
              <Heart3D
                activeCaseId={effectiveCaseId}
                onSelectCase={handleSelectCase}
                timeline={timeline}
                reperfused={reperfused}
                dominance={dominance}
                isDark={isDark}
                externalVisible={activeTab === 'localizer' || activeTab === 'cathlab'}
                externalViewMode={activeTab === 'cathlab' ? 'angio' : activeTab === 'localizer' ? 'anatomy' : undefined}
                embeddedSidebar={activeTab === 'cathlab'}
                fillContainer
                onRequestViewMode={(nextMode) => onTabChange(nextMode === 'angio' ? 'cathlab' : 'localizer')}
                ecgContext={{
                  leadProfiles: effectiveLeadProfiles,
                  stageMods,
                  heartRate,
                  options: ecgOptions,
                  preferredLead: defaultMonitorLead,
                }}
              />
            ) : (
              <div className="syngo-panel flex min-h-[340px] flex-1 items-center justify-center rounded-md border p-8 text-center text-sm text-slate-600 dark:text-slate-300">
                Оцените полную ЭКГ и связанные изменения в отведениях. Выберите готовый сценарий сверху, чтобы изучить его анатомию.
              </div>
            )}
          </div>

          {/* Правая панель: Диагноз ИСА + Бычий глаз AHA + Круг Кабрера (только в Локализаторе) */}
          <div className={activeTab === 'localizer' ? 'flex min-w-0 flex-col gap-3 lg:col-span-4 lg:h-full lg:overflow-y-auto xl:col-span-4' : 'hidden'}>
            {/* Карточка вероятной ИСА */}
            <div
              className={`syngo-panel rounded-md border border-l-4 p-3.5 shadow-sm transition-colors ${
                manualMode
                  ? 'border-l-amber-500'
                  : isStaticNormalOrBenign
                    ? 'border-l-emerald-600'
                    : isMimic
                      ? 'border-l-indigo-600'
                      : isUrgentStemiLike
                        ? 'border-l-red-600'
                        : 'border-l-amber-500'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-1.5 pb-1.5">
                <span
                  className={`rounded-[2px] px-2 py-0.5 text-[10.5px] font-bold ${
                    isStaticNormalOrBenign
                      ? 'bg-emerald-600 text-white'
                      : isMimic
                        ? 'bg-indigo-600 text-white'
                        : isUrgentStemiLike
                          ? 'bg-red-700 text-white'
                          : 'bg-amber-600 text-white'
                  }`}
                >
                  {manualMode ? (hasManualHypothesis ? 'Учебная гипотеза' : 'Недостаточно данных') : resolvedCase.caseData.syndromeBadge}
                </span>
                <span className="syngo-inset px-2 py-0.5 text-[10.5px] font-semibold text-slate-700 dark:text-slate-200">
                  {manualMode ? 'Срочность — по клинике и риску' : resolvedCase.caseData.urgencyLabel}
                </span>
              </div>

              <div className="flex items-start justify-between gap-2">
                <div>
                  <span
                    className={`inline-flex items-center gap-1 text-[10.5px] font-bold uppercase tracking-wider ${
                      manualMode
                        ? 'text-amber-800 dark:text-amber-300'
                        : isStaticNormalOrBenign
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : isMimic
                            ? 'text-indigo-700 dark:text-indigo-400'
                            : isUrgentStemiLike
                              ? 'text-red-700 dark:text-red-400'
                              : 'text-amber-800 dark:text-amber-300'
                    }`}
                  >
                    {manualMode ? (
                      <>
                        <Sparkles className="h-3 w-3" />
                        Обратный локализатор по ЭКГ
                      </>
                    ) : isMimic ? (
                      'Дифференциальный диагноз · русло'
                    ) : (
                      'Инфаркт-связанная артерия (ИСА)'
                    )}
                  </span>
                  <h2 className="mt-0.5 text-base font-extrabold leading-snug text-slate-900 dark:text-slate-100">
                    {manualMode ? (hasManualHypothesis ? resolvedCase.caseData.shortTitle : 'Паттерн пока не определён') : resolvedCase.arteryName}
                  </h2>
                  <p
                    className={`text-xs font-semibold ${
                      isStaticNormalOrBenign
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : isMimic
                          ? 'text-indigo-700 dark:text-indigo-400'
                          : isUrgentStemiLike
                            ? 'text-red-700 dark:text-red-400'
                            : 'text-amber-800 dark:text-amber-300'
                    }`}
                  >
                    {manualMode ? 'Проверьте амплитуды, форму ST/T и динамику.' : resolvedCase.segmentLabel}
                  </p>
                </div>

              </div>

              <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                {manualMode ? 'Сопоставление с учебными примерами по отмеченным ST↑ / ST↓ / T↓. Цветовые отметки сами по себе не подтверждают диагностические критерии.' : resolvedCase.description}
              </p>

              {/* Обоснование локализатора и рекомендации в ручном режиме */}
              {manualMode && (
                <div className="syngo-card mt-2.5 space-y-1.5 border-l-2 border-l-amber-500 p-2.5 text-xs">
                  {localization.reasoning.map((line, i) => (
                    <div key={i} className="text-slate-700 dark:text-slate-300">
                      • {line}
                    </div>
                  ))}
                  {localization.secondaryCaseId && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-slate-600 dark:text-slate-400">
                      <span>
                        Сравнить со сценарием:{' '}
                        <strong className="text-slate-800 dark:text-slate-200">
                          {CORONARY_CASES[localization.secondaryCaseId].shortTitle}
                        </strong>
                      </span>
                      <button
                        type="button"
                        onClick={() => handleSelectCase(localization.secondaryCaseId!)}
                        className="syngo-btn px-2 py-0.5 text-[11px] font-bold"
                      >
                        Открыть сценарий →
                      </button>
                    </div>
                  )}
                  <div className="flex items-center justify-between pt-1">
                    {hasManualHypothesis && <button
                      type="button"
                      onClick={() => handleSelectCase(effectiveCaseId)}
                      className="syngo-btn-red px-2 py-1 text-[11px] font-bold"
                    >
                      Открыть полный учебный сценарий
                    </button>}
                    <button
                      type="button"
                      onClick={handleResetManual}
                      className="syngo-btn flex items-center gap-1 px-2 py-1 text-[11px] font-bold"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Сбросить выбор
                    </button>
                  </div>
                </div>
              )}

              {/* Рекомендация доп. отведений */}
              {recommendedExtraLeads.length > 0 && (
                <div className="syngo-card mt-2.5 flex items-center justify-between gap-2 border-l-2 border-l-amber-500 px-2.5 py-1.5 text-[11px]">
                  <span className="flex items-center gap-1.5 font-semibold text-amber-900 dark:text-amber-200">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                    Доснять: {recommendedExtraLeads.join(', ')}
                  </span>
                  {!showExtraRow && (
                    <button
                      type="button"
                      onClick={() => setShowExtraRow(true)}
                      className="syngo-btn-amber shrink-0 px-2 py-0.5 text-[10.5px] font-bold"
                    >
                      Показать на ленте
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* 17 сегментов ЛЖ + ПЖ */}
            {hasManualHypothesis && <AhaBullseye
              ahaSegments={resolvedCase.ahaSegments}
              rvInvolved={resolvedCase.rvInvolved}
              reciprocalSegments={resolvedCase.reciprocalSegments}
              dominance={dominance}
              reperfused={reperfused}
              timeline={timeline}
              activeCaseId={effectiveCaseId}
              lesionType={resolvedCase.caseData.lesionType}
              isDark={isDark}
            />}

            {/* Векторный анализ фронтальной плоскости (ЭОС и вектор ST) */}
            <CabreraCircle analysis={frontalVectors} isDark={isDark} />
          </div>
        </div>

        {/* Вкладка «ЭКГ и Монитор» */}
        {activeTab === 'ecg' && (
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-2.5 sm:p-3">
            <LiveMonitor
              leadProfiles={effectiveLeadProfiles}
              stageMods={stageMods}
              heartRate={heartRate}
              reperfused={reperfused}
              options={ecgOptions}
              onToggleAivr={handleToggleAivr}
              onChangeRhythmDisorder={handleChangeRhythmDisorder}
              defaultLead={defaultMonitorLead}
            />

            <EcgPaper
              activeCaseId={effectiveCaseId}
              leadProfiles={effectiveLeadProfiles}
              stageMods={stageMods}
              heartRate={heartRate}
              onChangeHeartRate={setHeartRate}
              options={ecgOptions}
              onToggleArtifacts={handleToggleArtifacts}
              showExtraRow={showExtraRow}
              onToggleExtraRow={handleToggleExtraRow}
              snapshotLabel={snapshotLabel}
              comparisonContext={comparisonContext}
              exportMeta={exportMeta}
            />
          </div>
        )}

        {/* Вкладка «Разбор и КР» */}
        {activeTab === 'insights' && (
          <div className="min-h-0 flex-1 overflow-y-auto p-2.5 sm:p-3">
            <div className="grid grid-cols-1 gap-3 xl:grid-cols-12">
              <div className="flex flex-col gap-3 xl:col-span-4">
                {hasManualHypothesis && (
                  <AhaBullseye
                    ahaSegments={resolvedCase.ahaSegments}
                    rvInvolved={resolvedCase.rvInvolved}
                    reciprocalSegments={resolvedCase.reciprocalSegments}
                    dominance={dominance}
                    reperfused={reperfused}
                    timeline={timeline}
                    activeCaseId={effectiveCaseId}
                    lesionType={resolvedCase.caseData.lesionType}
                    isDark={isDark}
                  />
                )}
                <CabreraCircle analysis={frontalVectors} isDark={isDark} />
              </div>
              <div className="xl:col-span-8">
                {hasManualHypothesis ? (
                  <ClinicalInsights
                    caseId={effectiveCaseId}
                    manualMode={manualMode}
                    arteryName={resolvedCase.arteryName}
                    segmentLabel={resolvedCase.segmentLabel}
                    territoryName={resolvedCase.territoryName}
                    insights={resolvedCase.caseData.clinicalInsights}
                  />
                ) : (
                  <div className="syngo-panel rounded-md border p-6 text-sm text-slate-600 dark:text-slate-300">
                    Выберите готовый сценарий сверху или отметьте характерную комбинацию отведений, чтобы открыть клинический разбор и тактику по рекомендациям РФ 2024.
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Резервная вкладка «Физиология» (на будущее) */}
        {activeTab === 'physiology' && (
          <div className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto p-4">
            <div className="syngo-panel max-w-2xl rounded-md border p-5 shadow-sm">
              <span className="syngo-tab">Физиология · Резерв</span>
              <div className="mt-2 flex items-center gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-red-700 text-white">
                  <HeartPulse className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-extrabold text-slate-900 dark:text-slate-100">
                    Электрофизиология сердца и генез ЭКГ
                  </h2>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    Раздел зарезервирован для будущих интерактивных модулей.
                  </p>
                </div>
              </div>
              <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                <div className="syngo-card p-3">
                  <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                    1. Проводящая система
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                    СА-узел, АВ-соединение, пучок Гиса, ножки и волокна Пуркинье в связке с волной возбуждения.
                  </p>
                </div>
                <div className="syngo-card p-3">
                  <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                    2. Генез P–QRS–T
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                    Пошаговое разложение деполяризации предсердий, желудочков и реполяризации.
                  </p>
                </div>
                <div className="syngo-card p-3">
                  <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                    3. Ишемический каскад
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                    Трансмуральный и субэндокардиальный ток повреждения и формирование сдвига сегмента ST.
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Закреплённый нижний док эволюции во времени + ЧКВ */}
      {activeTab !== 'physiology' && (
        <TimelineBar
          dock
          caseId={effectiveCaseId}
          timeline={timeline}
          onChangeTimeline={setTimeline}
          reperfused={reperfused}
          onToggleReperfused={handleToggleReperfused}
          isPathological={isPathological}
          category={resolvedCase.caseData.category}
          lesionType={resolvedCase.caseData.lesionType}
        />
      )}
    </div>
  );
}

export default AtlasView;
