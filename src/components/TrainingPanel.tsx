import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Maximize2, Minimize2 } from 'lucide-react';
import { FIRST_CLINICAL_CASE } from '../core/scenarios/firstCase';
import {
  areAngioViewsDistinct,
  createAttempt,
  answerQuestion,
  advanceAttempt,
  getTrainingView,
  type TrainingAttempt,
} from '../core/scenarios/training';
import {
  CLINICAL_CASE_SCENARIOS,
  TRAINING_CATEGORIES,
  collectPendingErrorRecommendations,
  getScenarioCategory,
  recommendFollowUpScenario,
} from '../core/scenarios/repetition';
import { GUIDELINE_SOURCES } from '../core/scenarios/catalog';
import type {
  ClinicalCaseScenario,
  ClinicalStep,
  SourceReference,
  TrainingAngiographyView,
  TrainingCategory,
} from '../core/scenarios/types';
import type { CaseId, Dominance, QrsPattern, StandardLeadId } from '../core/types';
import { resolveCaseForDominance } from '../core/content/coronaryCases';
import { computeStageModifiers, generateLeadSignal } from '../core/ecg/ecgEngine';
import {
  loadAllAttemptsMap,
  loadAttempts,
  loadTrainingCaseId,
  saveAttempts,
  saveTrainingCaseId,
} from '../platform/trainingStorage';
import { EcgPaper } from './EcgPaper';

function References({ items }: { items: SourceReference[] }) {
  return <ul className="mt-3 space-y-1 text-xs text-slate-600 dark:text-slate-400">{items.map((ref, i) => <li key={i}>
    <a className="underline hover:text-slate-900 dark:hover:text-slate-200" href={GUIDELINE_SOURCES[ref.guidelineId].url} target="_blank" rel="noreferrer">{GUIDELINE_SOURCES[ref.guidelineId].title}</a>
    {' · '}{ref.sections.join(', ')}. {ref.scope}
  </li>)}</ul>;
}

const buttonClass = 'syngo-btn-red min-h-[44px] px-4 py-2 font-bold';
const noop = () => {};
const cases = CLINICAL_CASE_SCENARIOS;
const Heart3D = lazy(() => import('./Heart3D').then(module => ({ default: module.Heart3D })));
const loadingAngiography = <p role="status" className="p-4 text-sm">Загрузка С-дуги…</p>;
const ageForms = new Intl.PluralRules('ru');
const ageUnits = { one: 'год', few: 'года', many: 'лет', other: 'лет', zero: 'лет', two: 'года' };
const basinLabels = { LCA: 'ЛКА', RCA: 'ПКА', BOTH: 'ЛКА и ПКА' };

function describeAngiography(view: TrainingAngiographyView): string {
  const horizontal = view.laoDeg ? `${view.laoDeg > 0 ? 'LAO' : 'RAO'} ${Math.abs(view.laoDeg)}°` : 'AP 0°';
  const vertical = view.cranDeg > 0 ? ` · CRA ${view.cranDeg}°` : view.cranDeg < 0 ? ` · CAU ${-view.cranDeg}°` : '';
  return `${basinLabels[view.system]} · ${horizontal}${vertical}`;
}

function V1V6ComparisonCard({
  profileId,
  dominance,
  timeline,
  reperfused,
  heartRate,
  qrsPattern,
}: {
  profileId: CaseId;
  dominance: Dominance;
  timeline: number;
  reperfused: boolean;
  heartRate: number;
  qrsPattern?: QrsPattern;
}) {
  const traces = useMemo(() => {
    const ecg = resolveCaseForDominance(profileId, dominance);
    const stageMods = computeStageModifiers(timeline, reperfused);
    const options = {
      aivr: false,
      artifacts: false,
      qrsPattern: qrsPattern ?? ecg.caseData.qrsPattern,
    };
    const durationSec = 1.6;
    const sampleRate = 250;
    const w = 360;
    const h = 112;
    const buildPath = (lead: 'V1' | 'V6') => {
      const sig = generateLeadSignal(lead, ecg.leads[lead], stageMods, durationSec, sampleRate, heartRate, options);
      const pts: string[] = [];
      for (let i = 0; i < sig.length; i++) {
        const x = (i / (sig.length - 1)) * w;
        const y = h * 0.56 - sig[i] * 28;
        pts.push(`${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${Math.max(4, Math.min(h - 4, y)).toFixed(1)}`);
      }
      return pts.join(' ');
    };
    return { v1: buildPath('V1'), v6: buildPath('V6'), w, h };
  }, [profileId, dominance, timeline, reperfused, heartRate, qrsPattern]);

  return (
    <div data-v1-v6-comparison="true" className="syngo-panel rounded-md border p-3 shadow-sm">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
          Сравнение V1 и V6 · синхронные циклы (50 мм/с экв.)
        </span>
        <span className="text-[11px] text-slate-600 dark:text-slate-400">
          Оцените начальное и конечное отклонения QRS
        </span>
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {([
          ['V1', traces.v1, 'Правое грудное (rS / rsR′)'],
          ['V6', traces.v6, 'Левое грудное (qRs / широкий R или S)'],
        ] as const).map(([label, path, hint]) => (
          <div key={label} className="overflow-hidden rounded border border-rose-200/80 bg-[#fffaf6] dark:border-slate-700">
            <div className="flex items-center justify-between border-b border-rose-200/70 bg-rose-50/70 px-2 py-1 text-[11px] font-bold text-slate-900">
              <span>Отведение {label}</span>
              <span className="font-normal text-slate-600">{hint}</span>
            </div>
            <svg viewBox={`0 0 ${traces.w} ${traces.h}`} className="block h-24 w-full" role="img" aria-label={`Сравнительный фрагмент ${label}`}>
              <defs>
                <pattern id={`v1v6-grid-${label}`} width="18" height="18" patternUnits="userSpaceOnUse">
                  <path d="M 18 0 L 0 0 0 18" fill="none" stroke="#f5b8b8" strokeWidth="0.7" />
                </pattern>
              </defs>
              <rect width={traces.w} height={traces.h} fill={`url(#v1v6-grid-${label})`} />
              <line x1="0" y1={traces.h * 0.56} x2={traces.w} y2={traces.h * 0.56} stroke="#e2a0a0" strokeWidth="0.8" strokeDasharray="3 3" />
              <path d={path} fill="none" stroke="#0f172a" strokeWidth="1.7" strokeLinejoin="round" />
            </svg>
          </div>
        ))}
      </div>
    </div>
  );
}

function TrainingEcg({ step, leadMarking, viewportScrollRef, hideModelIntervals, initialScrollToRhythm }: {
  step: Extract<ClinicalStep, { kind: 'ecg' }>;
  leadMarking?: { marked: readonly StandardLeadId[]; onToggle?: (lead: StandardLeadId) => void };
  viewportScrollRef?: React.MutableRefObject<{ left: number; top: number }>;
  hideModelIntervals?: boolean;
  initialScrollToRhythm?: boolean;
}) {
  const ecg = useMemo(() => resolveCaseForDominance(step.profileId, step.dominance), [step.profileId, step.dominance]);
  const stageMods = useMemo(() => computeStageModifiers(step.timeline, step.reperfused), [step.timeline, step.reperfused]);
  const options = useMemo(
    () => ({
      aivr: false,
      artifacts: false,
      qrsPattern: step.qrsPattern ?? ecg.caseData.qrsPattern,
      rhythmDisorder: step.rhythmDisorder ?? 'none',
    }),
    [ecg, step.qrsPattern, step.rhythmDisorder]
  );
  return <EcgPaper lockedClinicalSettings hideModelIntervals={hideModelIntervals} initialScrollToRhythm={initialScrollToRhythm}
    activeCaseId={step.profileId} leadProfiles={ecg.leads} stageMods={stageMods}
    heartRate={step.heartRate} onChangeHeartRate={noop} options={options} onToggleArtifacts={noop}
    showExtraRow={step.showExtraLeads ?? false} extraLeads={step.extraLeads} onToggleExtraRow={noop}
    leadMarking={leadMarking} viewportScrollRef={viewportScrollRef} />;
}

export type TrainingSubPanel = 'patient' | 'data' | 'answer';

interface TrainingPanelProps {
  onOpenAtlas: (id: CaseId) => void;
  panel?: TrainingSubPanel;
  onPanelChange?: (next: TrainingSubPanel, historyMode: 'push' | 'replace') => void;
  isDark?: boolean;
  settingsButton?: ReactNode;
}

export function TrainingPanel(props: TrainingPanelProps) {
  const [scenario, setScenario] = useState(() => {
    const id = loadTrainingCaseId();
    return cases.find(item => item.id === id) ?? FIRST_CLINICAL_CASE;
  });
  return <TrainingCase key={scenario.id} {...props} scenario={scenario} onSelectScenario={next => {
    saveTrainingCaseId(next.id);
    setScenario(next);
    props.onPanelChange?.('patient', 'replace');
  }} />;
}

function TrainingCase({ onOpenAtlas, panel: controlledPanel, onPanelChange, isDark, settingsButton, scenario, onSelectScenario }: TrainingPanelProps & {
  scenario: ClinicalCaseScenario;
  onSelectScenario: (scenario: ClinicalCaseScenario) => void;
}) {
  const [initial] = useState(() => loadAttempts(scenario));
  const [attempts, setAttempts] = useState(initial.attempts);
  const [storageError, setStorageError] = useState(initial.error);
  const [selection, setSelection] = useState('');
  const [markedLeads, setMarkedLeads] = useState<StandardLeadId[]>([]);
  const [angiography, setAngiography] = useState<TrainingAngiographyView>();
  const [referenceAngiography, setReferenceAngiography] = useState<TrainingAngiographyView>();
  const recordAngiography = useCallback((view: TrainingAngiographyView | undefined) => {
    setAngiography(view);
    setSelection('');
  }, []);
  const [reviewAngiographyOpen, setReviewAngiographyOpen] = useState(false);
  const [ecgExpanded, setEcgExpanded] = useState(false);
  const ecgExpandedRef = useRef(false);
  ecgExpandedRef.current = ecgExpanded;
  const ecgScrollRef = useRef<{ left: number; top: number }>({ left: 0, top: 0 });
  const [localPanel, setLocalPanel] = useState<TrainingSubPanel>('patient');
  const panel = controlledPanel ?? localPanel;
  const setPanel = (next: TrainingSubPanel, historyMode: 'push' | 'replace' = 'push') => {
    if (onPanelChange) onPanelChange(next, historyMode);
    else setLocalPanel(next);
  };
  const panelNavRef = useRef<HTMLElement>(null);
  const showPanel = (next: TrainingSubPanel, historyMode: 'push' | 'replace' = 'push') => {
    setPanel(next, historyMode);
    panelNavRef.current?.scrollIntoView({ block: 'start' });
  };

  const openEcgExpanded = useCallback(() => {
    if (ecgExpandedRef.current) return;
    const baseState =
      window.history.state && typeof window.history.state === 'object'
        ? window.history.state
        : {};
    window.history.pushState({ ...baseState, __trainingEcgExpanded: true }, '');
    setEcgExpanded(true);
  }, []);

  const closeEcgExpanded = useCallback((goToAnswer = false) => {
    const st = window.history.state as { __trainingEcgExpanded?: boolean } | null;
    if (goToAnswer) {
      if (st?.__trainingEcgExpanded) {
        window.history.replaceState({ ...st, __trainingEcgExpanded: false }, '');
      }
      setEcgExpanded(false);
      showPanel('answer');
      return;
    }
    if (st?.__trainingEcgExpanded) {
      window.history.back();
    } else {
      setEcgExpanded(false);
    }
  }, []);

  useEffect(() => {
    const onPopState = (event: PopStateEvent) => {
      const st = event.state as { __trainingEcgExpanded?: boolean } | null;
      setEcgExpanded(Boolean(st?.__trainingEcgExpanded));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const [actionError, setActionError] = useState<string | null>(null);
  const attempt = attempts[attempts.length - 1];
  const view = attempt ? getTrainingView(scenario, attempt) : null;
  const persist = (next: TrainingAttempt[]) => {
    setAttempts(next);
    if (!initial.error) setStorageError(saveAttempts(next, scenario.id));
  };
  const commit = (next: TrainingAttempt) => {
    persist([...attempts.slice(0, -1), next]);
    if (next.stepIndex !== attempt?.stepIndex) {
      setMarkedLeads([]);
      setAngiography(undefined);
      setReferenceAngiography(undefined);
      setEcgExpanded(false);
      ecgScrollRef.current = { left: 0, top: 0 };
      showPanel('data', 'replace');
    }
    setSelection('');
    setActionError(null);
  };
  const run = (fn: () => void) => { try { fn(); } catch (e) { setActionError(e instanceof Error ? e.message : 'Не удалось выполнить действие.'); } };
  const start = () => {
    persist([...attempts, createAttempt(scenario, Array.from(crypto.getRandomValues(new Uint8Array(16)), value => value.toString(16).padStart(2, '0')).join(''), new Date().toISOString())].slice(-20));
    setSelection(''); setMarkedLeads([]); setAngiography(undefined); setReferenceAngiography(undefined);
    setReviewAngiographyOpen(false);
    setEcgExpanded(false);
    ecgScrollRef.current = { left: 0, top: 0 };
    setActionError(null); setPanel('patient', 'replace');
  };
  const patient = scenario.patient;
  const step = view?.step;
  const markingRequired = step?.kind === 'ecg' && step.markLeads;
  const angioStep = step?.kind === 'angiography' ? step : null;
  const recordedView = view?.evidence?.angiography ?? angiography;
  const recordedReferenceView = view?.evidence?.referenceAngiography ?? referenceAngiography;
  const twoViewsDistinct =
    !angioStep?.requireTwoViews ||
    (!!recordedView && !!recordedReferenceView && areAngioViewsDistinct(recordedView, recordedReferenceView));
  const canAnswer =
    !!selection &&
    (!markingRequired || markedLeads.length > 0) &&
    (!angioStep || (!!recordedView && twoViewsDistinct));
  const submit = () => {
    if (!attempt || !canAnswer) return;
    const evidence = angioStep
      ? angioStep.requireTwoViews
        ? { angiography: recordedView, referenceAngiography: recordedReferenceView }
        : { angiography: recordedView }
      : markingRequired
        ? { markedLeads }
        : undefined;
    run(() => commit(answerQuestion(scenario, attempt, selection, new Date().toISOString(), evidence)));
  };

  const activeCategory = getScenarioCategory(scenario);
  const categoryCases = useMemo(
    () => cases.filter((item) => getScenarioCategory(item) === activeCategory),
    [activeCategory]
  );
  const handleSelectCategory = (cat: TrainingCategory) => {
    if (cat === activeCategory) return;
    const firstInCat = cases.find((item) => getScenarioCategory(item) === cat);
    if (firstInCat) onSelectScenario(firstInCat);
  };
  const allAttemptsMap = useMemo(
    () => ({ ...loadAllAttemptsMap(cases), [scenario.id]: attempts }),
    [scenario.id, attempts]
  );
  const followUpRecommendation = useMemo(() => {
    if (!view?.completed || !attempt) return null;
    return recommendFollowUpScenario(scenario, attempt, cases, allAttemptsMap);
  }, [view?.completed, attempt, scenario, allAttemptsMap]);
  const pendingRecommendations = useMemo(
    () => collectPendingErrorRecommendations(cases, allAttemptsMap),
    [allAttemptsMap]
  );

  return <div className="syngo-surface min-h-screen text-slate-900 transition-colors dark:text-slate-100"><main className="mx-auto max-w-[1400px] space-y-4 p-4 pb-12">
    <div className="space-y-2">
      <div className="flex items-start justify-between gap-2">
        <nav aria-label="Разделы практикума" className="syngo-card flex min-w-0 max-w-full flex-wrap gap-1 p-1">
          {TRAINING_CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              aria-pressed={activeCategory === cat.id}
              onClick={() => handleSelectCategory(cat.id)}
              className={`min-h-[36px] max-w-full px-3 py-1 text-xs font-bold sm:text-sm ${
                activeCategory === cat.id ? 'syngo-btn-active' : 'syngo-btn'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </nav>
        {settingsButton}
      </div>

      <nav aria-label="Клинические случаи" className="syngo-card flex min-w-0 max-w-full flex-wrap gap-1 p-1">
        {categoryCases.map(item => <button key={item.id} type="button" aria-pressed={scenario.id === item.id}
          onClick={() => onSelectScenario(item)}
          className={`min-h-[38px] max-w-full whitespace-normal px-3 py-1.5 text-left text-xs font-bold sm:text-sm ${scenario.id === item.id
            ? 'syngo-btn-red'
            : 'syngo-btn'}`}>{item.title}</button>)}
      </nav>
    </div>

    {(!attempt || view?.completed) && pendingRecommendations.length > 0 && (
      <section className="syngo-card border-l-4 border-l-amber-500 px-3 py-2 text-xs shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <span className="font-bold text-amber-900 dark:text-amber-300">Повторение ошибок: </span>
            <span className="text-slate-700 dark:text-slate-200">
              {pendingRecommendations[0].skillLabel} — попробуйте парный пример «{pendingRecommendations[0].targetScenario.title}»
            </span>
          </div>
          <button
            type="button"
            onClick={() => onSelectScenario(pendingRecommendations[0].targetScenario)}
            className="syngo-btn-amber shrink-0 px-2.5 py-1 text-xs font-bold"
          >
            Отработать ошибку
          </button>
        </div>
      </section>
    )}

    <header className={`${attempt && !view?.completed ? 'hidden md:block' : ''} syngo-panel rounded-md border p-3.5 shadow-sm sm:p-4`}>
      <span className="syngo-tab">Клинический тренажёр · {TRAINING_CATEGORIES.find(c => c.id === activeCategory)?.label}</span>
      <h1 className="mt-1 text-xl font-bold sm:text-2xl">{scenario.title}</h1>
      <p className="mt-0.5 text-xs text-slate-600 sm:text-sm dark:text-slate-300">
        {scenario.clinicalRecordRef
          ? `Синтетический прототип · целевой архивный класс: ${scenario.clinicalRecordRef.targetCondition}.`
          : 'Синтетический учебный случай.'}
      </p>
    </header>
    {storageError ? <p role="alert" className="syngo-card border-l-4 border-l-amber-500 p-3 text-sm text-amber-900 dark:text-amber-200">{storageError}</p>
      : <p role="status" className="text-xs text-slate-600 dark:text-slate-400">{attempt ? 'Попытка сохранена на этом устройстве.' : 'Ответы и этап прохождения сохраняются на этом устройстве.'}</p>}
    {actionError && <p role="alert" className="text-red-700 dark:text-red-400">{actionError}</p>}

    {!attempt && <section className="syngo-panel rounded-md border p-6 shadow-sm">
      <h2 className="text-lg font-bold">Учебные задачи</h2>
      <ul className="my-3 list-disc space-y-1 pl-5 text-sm text-slate-600 dark:text-slate-300">
        {scenario.learningObjectives.map((obj, idx) => <li key={idx}>{obj}</li>)}
      </ul>
      <p className="mb-3 text-xs text-slate-500 dark:text-slate-400">После фиксации ответ изменить нельзя.</p>
      <button className={buttonClass} onClick={start}>Начать случай</button>
    </section>}

    {attempt && !view?.completed && <>
      <nav ref={panelNavRef} aria-label="Разделы учебного этапа" className="syngo-panel sticky top-0 z-20 grid grid-cols-3 gap-1 rounded-md border p-1 shadow-sm md:hidden">
        {([['patient', 'Условия'], ['data', step?.kind === 'ecg' ? 'ЭКГ' : angioStep ? 'КАГ' : 'Данные'], ['answer', 'Ответ']] as const).map(([id, label]) =>
          <button key={id} aria-pressed={panel === id} className={`min-h-[44px] px-2 py-2 text-sm font-bold ${panel === id ? 'syngo-btn-red' : 'syngo-btn'}`} onClick={() => showPanel(id)}>{label}</button>)}
      </nav>
      <section className={`${panel === 'patient' ? 'block' : 'hidden'} syngo-panel rounded-md border p-4 shadow-sm md:block`}>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <span className="syngo-tab mb-1">Пациент</span>
            <h2 className="font-bold">{patient.sex === 'female' ? 'Пациентка' : 'Пациент'} · {patient.ageYears} {ageUnits[ageForms.select(patient.ageYears)]}</h2>
          </div>
          <p className="font-semibold text-sm">
            {patient.bloodPressure ? `АД ${patient.bloodPressure.systolic}/${patient.bloodPressure.diastolic} мм рт. ст. · ` : ''}ЧСС {patient.heartRate}/мин
          </p>
        </div>
        <p className="mt-1.5 font-medium">{patient.complaint}</p>
        <p className="mt-1 text-sm leading-relaxed text-slate-600 dark:text-slate-300">{patient.history}</p>
        <button className={`${buttonClass} mt-4 md:hidden`} onClick={() => showPanel('data')}>К данным этапа</button>
      </section>
      <section className="space-y-3" aria-label="Текущий этап">
        <div className="syngo-panel flex flex-wrap items-center justify-between gap-2 rounded-md border px-3.5 py-2 shadow-sm">
          <h2 className="text-lg font-bold sm:text-xl">{step?.title}</h2>
          <span className="syngo-inset px-2.5 py-0.5 text-xs font-semibold text-slate-700 dark:text-slate-300">Этап {attempt.stepIndex + 1} из {scenario.steps.length}</span>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start">
          <div className={`${panel === 'data' ? 'block' : 'hidden'} min-w-0 space-y-3 md:block ${view?.question ? 'lg:col-span-7 xl:col-span-8' : 'lg:col-span-12'}`}>
            {step && 'text' in step && <p className="syngo-panel rounded-md border p-4 leading-relaxed shadow-sm">{step.text}</p>}
            {markingRequired && <p className="text-sm font-medium">Отметьте на ленте отведения, которые привлекли ваше внимание.</p>}
            {step?.kind === 'ecg' && (
              <div
                className={
                  ecgExpanded
                    ? 'fixed inset-0 z-50 flex flex-col gap-2 overflow-y-auto bg-slate-100 p-2 safe-top safe-bottom dark:bg-slate-950'
                    : 'space-y-2'
                }
              >
                {ecgExpanded ? (
                  <div className="syngo-panel flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 shadow-sm">
                    <span className="min-w-0 flex-1 text-xs font-bold text-slate-900 dark:text-slate-100">
                      {view?.question?.prompt ?? step.title}
                    </span>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => closeEcgExpanded(false)}
                        className="syngo-btn flex min-h-[44px] items-center gap-1 px-3 text-xs font-bold"
                      >
                        <Minimize2 className="h-4 w-4" />
                        Свернуть
                      </button>
                      {view?.question && (
                        <button
                          type="button"
                          onClick={() => closeEcgExpanded(true)}
                          className="syngo-btn-red min-h-[44px] px-3 text-xs font-bold"
                        >
                          К вопросу
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-2 md:hidden">
                    <button
                      type="button"
                      onClick={openEcgExpanded}
                      className="syngo-btn flex min-h-[44px] items-center gap-1.5 px-3 text-xs font-bold"
                    >
                      <Maximize2 className="h-4 w-4" />
                      Развернуть ленту
                    </button>
                  </div>
                )}

                {step.showV1V6Pair && (
                  <V1V6ComparisonCard
                    profileId={step.profileId}
                    dominance={step.dominance}
                    timeline={step.timeline}
                    reperfused={step.reperfused}
                    heartRate={step.heartRate}
                    qrsPattern={step.qrsPattern}
                  />
                )}

                <TrainingEcg
                  key={step.id}
                  step={step}
                  hideModelIntervals={Boolean(step.hideIntervalsUntilAnswered && !view?.feedback)}
                  initialScrollToRhythm={Boolean(step.focusRhythmStrip)}
                  viewportScrollRef={ecgScrollRef}
                  leadMarking={markingRequired ? { marked: view?.evidence?.markedLeads ?? markedLeads,
                    onToggle: view?.feedback ? undefined : lead => setMarkedLeads(previous =>
                      previous.includes(lead) ? previous.filter(id => id !== lead) : [...previous, lead]) } : undefined}
                />

                {step.compareWithEcg && (
                  <details className="syngo-panel rounded-md border p-3 shadow-sm">
                    <summary className="cursor-pointer text-sm font-bold text-slate-900 dark:text-slate-100">
                      Предыдущая ЭКГ для сравнения · {step.compareWithEcg.title}
                    </summary>
                    <div className="mt-3">
                      <TrainingEcg
                        step={{
                          kind: 'ecg',
                          id: `${step.id}:compare`,
                          ...step.compareWithEcg,
                        }}
                      />
                    </div>
                  </details>
                )}
              </div>
            )}
            {angioStep && <Suspense fallback={loadingAngiography}>
              {!view?.feedback && (
                <p className="hidden text-sm font-medium md:block">
                  {angioStep.requireTwoViews
                    ? 'Введите контраст («Болюс»), нажмите «Сохранить ракурс 1», смените угол ≥ 15° и повторите «Болюс».'
                    : 'Выберите проекцию и бассейн, нажмите «Болюс», затем укажите место обрыва контраста.'}
                </p>
              )}
              <div className="-mx-3 sm:mx-0">
                <Heart3D key={`${attempt.id}:${angioStep.id}`} activeCaseId={angioStep.profileId} dominance={angioStep.dominance} timeline={0} reperfused={false}
                  isDark={isDark} onSelectCase={id => setSelection(id)}
                  exercise={{
                    targets: angioStep.targets,
                    selected: (view?.selectedChoiceId ?? selection) as CaseId,
                    revealed: !!view?.feedback,
                    recordedView,
                    onAcquire: view?.feedback ? undefined : recordAngiography,
                    requireTwoViews: angioStep.requireTwoViews,
                    referenceView: recordedReferenceView,
                    onSaveReference: view?.feedback ? undefined : setReferenceAngiography,
                  }} />
              </div>
            </Suspense>}
            {step?.kind === 'result' && <References items={step.references} />}
            {view?.question && <button className={`${buttonClass} md:hidden`} onClick={() => showPanel('answer')}>К ответу</button>}
            {!view?.question && (
              <div className="pt-1">
                <button className={buttonClass} disabled={!view?.canAdvance} onClick={() => run(() => commit(advanceAttempt(scenario, attempt, new Date().toISOString())))}>
                  {attempt.stepIndex === scenario.steps.length - 1 ? 'Завершить и открыть разбор' : 'Далее'}
                </button>
              </div>
            )}
          </div>

          {view?.question && (
            <div className={`${panel === 'answer' ? 'block' : 'hidden'} space-y-3 md:block lg:col-span-5 xl:col-span-4 lg:sticky lg:top-3`}>
              <section className="syngo-panel rounded-md border p-4 shadow-sm sm:p-5">
                {angioStep?.requireTwoViews && !view.feedback && (
                  <div className="syngo-inset mb-3 space-y-1 p-2.5 text-xs">
                    <div className="font-bold">Условие ответа (два ракурса КАГ):</div>
                    <div>
                      1. Ракурс 1:{' '}
                      {recordedReferenceView
                        ? `сохранён (${describeAngiography(recordedReferenceView)})`
                        : 'не сохранён (после Болюса нажмите «Сохранить ракурс 1»)'}
                    </div>
                    <div>
                      2. Ракурс 2 (отличие ≥ 15°):{' '}
                      {recordedView && twoViewsDistinct
                        ? `зафиксирован (${describeAngiography(recordedView)})`
                        : 'поверните С-дугу ≥ 15° и нажмите «Болюс»'}
                    </div>
                  </div>
                )}
                <fieldset disabled={!!view.feedback || (!!angioStep && (!recordedView || !twoViewsDistinct))}>
                  <legend className="mb-3 text-base font-bold sm:text-lg">{view.question.prompt}</legend>
                  <div className="space-y-2">{view.question.choices.map(choice => <label key={choice.id} className="syngo-card flex cursor-pointer items-start gap-3 p-3 transition-all has-[:checked]:border-red-700 has-[:checked]:bg-red-50/80 dark:has-[:checked]:border-red-500 dark:has-[:checked]:bg-red-950/35">
                    <input className="mt-1" type="radio" name={view.question!.id} value={choice.id} checked={(view.selectedChoiceId ?? selection) === choice.id} onChange={() => setSelection(choice.id)} />
                    <span>{choice.text}</span>
                  </label>)}</div>
                </fieldset>
                {markingRequired && <p className="mt-3 text-sm">Отмеченные отведения · {(view.evidence?.markedLeads ?? markedLeads).join(', ') || 'Выберите на ленте'}</p>}
                {!view.feedback && <button className={`${buttonClass} mt-4 w-full sm:w-auto`} disabled={!canAnswer} onClick={submit}>Зафиксировать ответ</button>}
                {view.feedback && <div role="status" className={`syngo-card mt-4 border-l-4 p-4 ${view.feedback.correct ? 'border-l-emerald-600' : 'border-l-amber-500'}`}>
                  <p className="font-bold">{view.feedback.correct ? 'Ответ верный' : 'Ответ требует пересмотра'}</p>
                  <p className="mt-2 leading-relaxed">{view.feedback.explanation}</p>
                  <References items={view.feedback.references} />
                </div>}
              </section>
              <button className={`${buttonClass} w-full sm:w-auto`} disabled={!view?.canAdvance} onClick={() => run(() => commit(advanceAttempt(scenario, attempt, new Date().toISOString())))}>
                {attempt.stepIndex === scenario.steps.length - 1 ? 'Завершить и открыть разбор' : 'Далее'}
              </button>
            </div>
          )}
        </div>
        {!view?.question && panel === 'answer' && <p className="text-sm text-slate-600 md:hidden dark:text-slate-400">На этом этапе вопроса нет. Изучите данные и продолжайте.</p>}
      </section>
    </>}

    {view?.completed && view.debrief && <section className="syngo-panel space-y-4 rounded-md border p-6 shadow-sm">
      <span className="syngo-tab">Случай завершён · Верно {view.score} из {view.totalQuestions}</span>
      <h2 className="text-2xl font-bold">{view.debrief.diagnosis}</h2>
      <p className="leading-relaxed text-slate-700 dark:text-slate-300">{view.debrief.explanation}</p>
      <References items={view.debrief.references} />
      <h3 className="text-lg font-bold">Ваши решения</h3>
      {view.results.map(result => <article key={result.questionId} className={`syngo-card border-l-4 p-4 ${result.correct ? 'border-l-emerald-600' : 'border-l-amber-500'}`}>
        <p className="font-semibold">{result.correct ? 'Верно' : 'Повторить'} · {result.prompt}</p>
        <p className="mt-1 text-sm">Ваш ответ: {result.choice}</p>
        {result.evidence?.markedLeads && <p className="mt-1 text-sm">Отмеченные отведения · {result.evidence.markedLeads.join(', ')}</p>}
        {result.evidence?.angiography && <p className="mt-1 text-sm">Проекция контрастирования · {describeAngiography(result.evidence.angiography)}</p>}
        <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">{result.explanation}</p>
      </article>)}
      <p className="text-xs text-slate-500 dark:text-slate-400">{scenario.review.note}</p>
      {followUpRecommendation && (
        <div
          data-followup-recommendation="true"
          className="syngo-card border-l-4 border-l-amber-500 p-4"
        >
          <p className="text-xs font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300">
            Повторение ошибки · {followUpRecommendation.skillLabel}
          </p>
          <p className="mt-1 text-sm text-slate-700 dark:text-slate-200">
            Рекомендуем закрепить навык на другом примере: <strong>{followUpRecommendation.targetScenario.title}</strong>.
          </p>
          <button
            type="button"
            onClick={() => onSelectScenario(followUpRecommendation.targetScenario)}
            className="syngo-btn-amber mt-2.5 px-3 py-1.5 text-xs font-bold"
          >
            Открыть другой пример
          </button>
        </div>
      )}
      <div className="flex flex-wrap gap-3">
        <button className={buttonClass} onClick={start}>Пройти ещё раз</button>
        <button className="syngo-btn px-4 py-2 font-bold" onClick={() => {
          const firstEcg = scenario.steps.find(item => item.kind === 'ecg');
          if (firstEcg) onOpenAtlas(firstEcg.profileId);
        }}>Изучить анатомию в атласе</button>
      </div>
      {view.reviewSteps.map(item => {
        const result = view.results.find(answer => answer.questionId === item.question?.id);
        if (item.kind === 'ecg') return <details key={item.id} className="min-w-0">
          <summary className="mb-2 cursor-pointer font-semibold">{item.title}</summary>
          <TrainingEcg step={item} leadMarking={result?.evidence?.markedLeads ? { marked: result.evidence.markedLeads } : undefined} />
        </details>;
        if (item.kind === 'angiography') return <details key={item.id} className="min-w-0" onToggle={event => setReviewAngiographyOpen(event.currentTarget.open)}>
          <summary className="mb-2 cursor-pointer font-semibold">КАГ · выбранная проекция</summary>
          {reviewAngiographyOpen && <Suspense fallback={loadingAngiography}>
            <Heart3D activeCaseId={item.profileId} dominance={item.dominance} timeline={0} reperfused={false} isDark={isDark} onSelectCase={noop}
              exercise={{ targets: item.targets, selected: item.targets?.find(id => id === result?.choiceId),
                revealed: true, recordedView: result?.evidence?.angiography, requireTwoViews: item.requireTwoViews, referenceView: result?.evidence?.referenceAngiography }} />
          </Suspense>}
        </details>;
        return null;
      })}
    </section>}

    {attempts.some(a => a.completedAt) && <section className="syngo-panel rounded-md border p-5 shadow-sm">
      <span className="syngo-tab mb-1.5">Завершённые попытки</span>
      <p className="mb-2 text-xs text-slate-500 dark:text-slate-400">Хранятся последние 20 попыток на этом устройстве, включая текущую.</p>
      <ul className="space-y-2 text-sm text-slate-700 dark:text-slate-300">{attempts.filter(a => a.completedAt).slice().reverse().map(a => {
        const result = getTrainingView(scenario, a);
        return <li key={a.id}>{new Date(a.completedAt!).toLocaleString('ru-RU')} · Верно {result.score} из {result.totalQuestions}</li>;
      })}</ul>
    </section>}
  </main></div>;
}
