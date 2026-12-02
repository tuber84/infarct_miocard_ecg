import { FIRST_CLINICAL_CASE } from './firstCase';
import { POSTERIOR_CLINICAL_CASE } from './posteriorCase';
import { EXTRA_DUTY_CASES } from './dutyCases';
import { WIDE_QRS_WORKSHOP_CASES } from './qrsWorkshop';
import { RHYTHM_WORKSHOP_CASES } from './rhythmWorkshop';
import { ANGIO_WORKSHOP_CASES } from './angioWorkshop';
import type { TrainingAttempt } from './training';
import type { ClinicalCaseScenario, SkillTag, TrainingCategory } from './types';

export const CLINICAL_CASE_SCENARIOS: ClinicalCaseScenario[] = [
  FIRST_CLINICAL_CASE,
  POSTERIOR_CLINICAL_CASE,
  ...EXTRA_DUTY_CASES,
  ...WIDE_QRS_WORKSHOP_CASES,
  ...RHYTHM_WORKSHOP_CASES,
  ...ANGIO_WORKSHOP_CASES,
];

export const TRAINING_CATEGORIES: { id: TrainingCategory; label: string; description: string }[] = [
  {
    id: 'duty',
    label: 'Дежурства',
    description: 'Клинические случаи ОКСпST, ОКСбпST и болей в груди на фоне БЛНПГ по КР РФ 2024.',
  },
  {
    id: 'qrs-workshop',
    label: 'Широкий QRS',
    description: 'Сравнение V1 и V6, измерение ширины QRS калипером на неизвестных лентах и разбор БПНПГ/БЛНПГ.',
  },
  {
    id: 'rhythm-strip',
    label: 'Длинная лента',
    description: '10-секундная полоса ритма II (АВ-блокады, ЖЭС) с повторной отработкой ошибок.',
  },
  {
    id: 'angio-workshop',
    label: 'Практикум КАГ',
    description: 'Сохранение и сравнение двух ракурсов С-дуги для оценки перекрытия коронарных ветвей.',
  },
];

export const SKILL_TAG_LABELS: Record<SkillTag, string> = {
  'stemi-inferior-rv': 'Нижний ИМпST и вовлечение ПЖ',
  'posterior-mirror': 'Задний ИМпST (V1–V3 и V7–V9)',
  'stemi-anterior': 'Передний ИМпST (ПМЖВ / LAD)',
  'stemi-reperfusion': 'Реперфузионная тактика и динамика после ЧКВ',
  'nste-serial-ecg': 'ОКСбпST и серийная запись ЭКГ',
  'nste-risk-timing': 'Стратификация риска и сроки КАГ при ОКСбпST',
  'lbbb-sgarbossa': 'Критерии Сгарбосса / Смита на фоне БЛНПГ',
  'qrs-duration-caliper': 'Измерение ширины QRS калипером',
  'bundle-branch-v1-v6': 'Сравнение V1 и V6 (БПНПГ и БЛНПГ)',
  'av-conduction-pr': 'Измерение PR и АВ-блокада I степени',
  'wenckebach-periodicity': 'Периодика Венкебаха (Мобитц I)',
  'ventricular-ectopy': 'Желудочковая экстрасистолия (ЖЭС)',
  'angio-overlap-lca': 'Проекции ЛКА и перекрытие ветвей',
  'angio-overlap-rca': 'Проекции ПКА и развилка crux cordis',
};

export function getScenarioCategory(scenario: ClinicalCaseScenario): TrainingCategory {
  return scenario.category ?? 'duty';
}

export function getMissedSkillTags(
  scenario: ClinicalCaseScenario,
  attempt: TrainingAttempt
): SkillTag[] {
  const seen: SkillTag[] = [];
  for (const step of scenario.steps) {
    const q = step.question;
    if (!q || !q.skillTag) continue;
    const answer = attempt.answers[q.id];
    if (!answer) continue;
    if (!q.acceptedChoiceIds.includes(answer.choiceId) && !seen.includes(q.skillTag)) {
      seen.push(q.skillTag);
    }
  }
  return seen;
}

function hasCleanSolve(scenario: ClinicalCaseScenario, attempts: TrainingAttempt[]): boolean {
  for (let i = attempts.length - 1; i >= 0; i--) {
    const attempt = attempts[i];
    if (!attempt.completedAt) continue;
    if (getMissedSkillTags(scenario, attempt).length === 0) return true;
  }
  return false;
}

export function pickFollowUpScenarioForTag(
  tag: SkillTag,
  excludeScenarioId: string,
  preferredCategory: TrainingCategory,
  allScenarios: readonly ClinicalCaseScenario[],
  attemptsByScenario: Readonly<Record<string, TrainingAttempt[]>>
): ClinicalCaseScenario | null {
  const candidates = allScenarios.filter(
    (s) =>
      s.id !== excludeScenarioId &&
      s.steps.some((step) => step.question?.skillTag === tag)
  );
  if (candidates.length === 0) return null;

  const ranked = [...candidates].sort((a, b) => {
    const aClean = hasCleanSolve(a, attemptsByScenario[a.id] ?? []) ? 1 : 0;
    const bClean = hasCleanSolve(b, attemptsByScenario[b.id] ?? []) ? 1 : 0;
    if (aClean !== bClean) return aClean - bClean;
    const aSameCat = getScenarioCategory(a) === preferredCategory ? 0 : 1;
    const bSameCat = getScenarioCategory(b) === preferredCategory ? 0 : 1;
    return aSameCat - bSameCat;
  });

  return ranked[0] ?? null;
}

export interface FollowUpRecommendation {
  skillTag: SkillTag;
  skillLabel: string;
  targetScenario: ClinicalCaseScenario;
}

export function recommendFollowUpScenario(
  currentScenario: ClinicalCaseScenario,
  currentAttempt: TrainingAttempt,
  allScenarios: readonly ClinicalCaseScenario[],
  attemptsByScenario: Readonly<Record<string, TrainingAttempt[]>>
): FollowUpRecommendation | null {
  const missedTags = getMissedSkillTags(currentScenario, currentAttempt);
  const currentCat = getScenarioCategory(currentScenario);

  for (const tag of missedTags) {
    const targetScenario = pickFollowUpScenarioForTag(
      tag,
      currentScenario.id,
      currentCat,
      allScenarios,
      attemptsByScenario
    );
    if (targetScenario) {
      return {
        skillTag: tag,
        skillLabel: SKILL_TAG_LABELS[tag],
        targetScenario,
      };
    }
  }
  return null;
}

export function collectPendingErrorRecommendations(
  allScenarios: readonly ClinicalCaseScenario[],
  attemptsByScenario: Readonly<Record<string, TrainingAttempt[]>>
): FollowUpRecommendation[] {
  const latestByTag: Partial<
    Record<
      SkillTag,
      { answeredAtMs: number; correct: boolean; scenario: ClinicalCaseScenario }
    >
  > = {};

  for (const scenario of allScenarios) {
    const attempts = attemptsByScenario[scenario.id] ?? [];
    for (const attempt of attempts) {
      const byTagInAttempt: Partial<Record<SkillTag, { maxMs: number; anyMistake: boolean }>> = {};
      for (const step of scenario.steps) {
        const q = step.question;
        if (!q || !q.skillTag) continue;
        const ans = attempt.answers[q.id];
        if (!ans) continue;
        const answeredAtMs = Date.parse(ans.answeredAt);
        if (!Number.isFinite(answeredAtMs)) continue;
        const isCorrect = q.acceptedChoiceIds.includes(ans.choiceId);
        const cur = byTagInAttempt[q.skillTag];
        byTagInAttempt[q.skillTag] = {
          maxMs: cur ? Math.max(cur.maxMs, answeredAtMs) : answeredAtMs,
          anyMistake: (cur?.anyMistake ?? false) || !isCorrect,
        };
      }
      for (const tag of Object.keys(byTagInAttempt) as SkillTag[]) {
        const entry = byTagInAttempt[tag]!;
        const prev = latestByTag[tag];
        if (!prev || entry.maxMs >= prev.answeredAtMs) {
          latestByTag[tag] = {
            answeredAtMs: entry.maxMs,
            correct: !entry.anyMistake,
            scenario,
          };
        }
      }
    }
  }

  const recommendations: FollowUpRecommendation[] = [];
  for (const tag of Object.keys(latestByTag) as SkillTag[]) {
    const latest = latestByTag[tag];
    if (!latest || latest.correct) continue;
    const targetScenario = pickFollowUpScenarioForTag(
      tag,
      latest.scenario.id,
      getScenarioCategory(latest.scenario),
      allScenarios,
      attemptsByScenario
    );
    if (targetScenario) {
      recommendations.push({
        skillTag: tag,
        skillLabel: SKILL_TAG_LABELS[tag],
        targetScenario,
      });
    }
  }
  return recommendations;
}
