import type { ClinicalCaseScenario, SourceReference } from './types';

const ivcdRefs: SourceReference[] = [
  {
    guidelineId: 'aha-ivcd-2009',
    sections: ['БЛНПГ / БПНПГ'],
    scope: 'Морфологические критерии ширины QRS (≥ 120 мс) и конфигурации в V1 и V6.',
  },
  {
    guidelineId: 'ru-stemi-2024',
    sections: ['§1.1', '§2.4'],
    scope: 'Учёт нарушений проводимости при интерпретации сегмента ST и оценке острой ишемии.',
  },
];

const draftNote =
  'Синтетический практикум по широкому QRS. Морфология комплекса сверена с AHA/ACCF/HRS 2009 и КР РФ 2024; перед публикацией требуется независимая врачебная рецензия.';

export const WIDE_QRS_RBBB_CASE: ClinicalCaseScenario = {
  schemaVersion: 1,
  revision: 1,
  kind: 'clinical-case',
  category: 'qrs-workshop',
  id: 'workshop:wide-qrs-001',
  title: 'Широкий QRS №1 · Неизвестная лента А',
  learningObjectives: [
    'Измерить продолжительность комплекса QRS калипером на неизвестной ленте.',
    'Сопоставить морфологию комплексов в V1 и V6 для выявления полной БПНПГ.',
  ],
  references: ivcdRefs,
  review: { status: 'draft', note: draftNote },
  patient: {
    ageYears: 61,
    sex: 'male',
    complaint: 'Плановая предоперационная ЭКГ перед офтальмологическим вмешательством; жалоб со стороны сердца нет.',
    history: 'Артериальная гипертензия I степени. Болей в груди и одышки не отмечает.',
    symptomOnsetMinutesAgo: null,
    bloodPressure: { systolic: 130, diastolic: 80 },
    heartRate: 70,
  },
  steps: [
    {
      id: 'qrs1-measure',
      title: 'Неизвестная лента А · измерение QRS',
      kind: 'ecg',
      profileId: 'normal',
      qrsPattern: 'rbbb',
      dominance: 'right',
      timeline: 0.35,
      reperfused: false,
      heartRate: 70,
      hideIntervalsUntilAnswered: true,
      showV1V6Pair: true,
      question: {
        id: 'qrs1-duration',
        prompt: 'Включите калипер (и при необходимости 50 мм/с) и измерьте ширину QRS на ленте. К какой группе относится комплекс?',
        choices: [
          { id: 'narrow', text: 'Узкий QRS (< 100 мс, нормальная длительность)' },
          { id: 'borderline', text: 'Пограничное расширение (110–118 мс, неполная задержка)' },
          { id: 'wide', text: 'Широкий QRS ≥ 120 мс (около 136 мс — полная блокада ножки пучка Гиса)' },
        ],
        acceptedChoiceIds: ['wide'],
        skillTag: 'qrs-duration-caliper',
        references: [ivcdRefs[0]],
        explanation:
          'При измерении калипером от начала Q/r до точки J продолжительность комплекса QRS составляет около 136 мс (≈ 3,4 мм при 25 мм/с или 6,8 мм при 50 мм/с), что превышает порог 120 мс для полной блокады ножки пучка Гиса.',
      },
    },
    {
      id: 'qrs1-v1-v6',
      title: 'Сравнение V1 и V6 · определение признака',
      kind: 'ecg',
      profileId: 'normal',
      qrsPattern: 'rbbb',
      dominance: 'right',
      timeline: 0.35,
      reperfused: false,
      heartRate: 70,
      markLeads: true,
      showV1V6Pair: true,
      question: {
        id: 'qrs1-pattern',
        prompt: 'Отметьте V1 и V6 (или I) на ленте и выберите признак, объясняющий конфигурацию V1 и V6.',
        choices: [
          { id: 'rbbb', text: 'Комплекс rsR′ с высоким поздним R′ в V1 и широкий затянутый конечный S в I, V6 — полная БПНПГ' },
          { id: 'lbbb', text: 'Глубокий QS в V1 и широкий монофазный R без зубца q в V6 — полная БЛНПГ' },
          { id: 'normal', text: 'Узкий rS в V1 и нормальный qRs в V6 без поздних отклонений' },
        ],
        acceptedChoiceIds: ['rbbb'],
        skillTag: 'bundle-branch-v1-v6',
        references: [ivcdRefs[0]],
        explanation:
          'При полной БПНПГ начальная деполяризация перегородки сохранна, а возбуждение правого желудочка запаздывает — формируется второй положительный зубец R′ в V1 (конфигурация rsR′) и широкий терминальный зубец S (≥ 40 мс) в боковых отведениях I и V6.',
      },
    },
  ],
  debrief: {
    diagnosis: 'Полная блокада правой ножки пучка Гиса (QRS 136 мс)',
    explanation:
      'Ширина QRS ≥ 120 мс, трёхфазный комплекс rsR′ с высоким терминальным R′ в V1–V2 и широкий конечный зубец S в I и V6 являются классическими признаками полной БПНПГ. Своевременная оценка ST–T при БПНПГ сохраняет диагностическую ценность для передних и нижних отведений.',
    references: ivcdRefs,
  },
};

export const WIDE_QRS_LBBB_CASE: ClinicalCaseScenario = {
  schemaVersion: 1,
  revision: 1,
  kind: 'clinical-case',
  category: 'qrs-workshop',
  id: 'workshop:wide-qrs-002',
  title: 'Широкий QRS №2 · Неизвестная лента Б',
  learningObjectives: [
    'Измерить калипером расширенный комплекс QRS (148 мс).',
    'Распознать морфологию полной БЛНПГ по паре отведений V1 и V6.',
    'Проверить правило надлежащей дискордантности ST/S в правых грудных отведениях.',
  ],
  references: ivcdRefs,
  review: { status: 'draft', note: draftNote },
  patient: {
    ageYears: 67,
    sex: 'female',
    complaint: 'Плановый визит к кардиологу для подбора антигипертензивной терапии; острой боли в груди нет.',
    history: 'Длительная артериальная гипертензия; известное нарушение внутрижелудочковой проводимости.',
    symptomOnsetMinutesAgo: null,
    bloodPressure: { systolic: 142, diastolic: 84 },
    heartRate: 74,
  },
  steps: [
    {
      id: 'qrs2-measure',
      title: 'Неизвестная лента Б · измерение QRS',
      kind: 'ecg',
      profileId: 'lbbb_benign',
      dominance: 'right',
      timeline: 0.35,
      reperfused: false,
      heartRate: 74,
      hideIntervalsUntilAnswered: true,
      showV1V6Pair: true,
      question: {
        id: 'qrs2-duration',
        prompt: 'Измерьте калипером ширину комплекса QRS на ленте (рекомендуем масштаб 50 мм/с). Каков результат?',
        choices: [
          { id: 'narrow', text: 'Менее 100 мс (норма)' },
          { id: 'rbbb-range', text: 'Около 105–112 мс (неполное расширение)' },
          { id: 'wide-lbbb', text: 'Около 145–150 мс (выраженное расширение ≥ 120 мс)' },
        ],
        acceptedChoiceIds: ['wide-lbbb'],
        skillTag: 'qrs-duration-caliper',
        references: [ivcdRefs[0]],
        explanation:
          'Продолжительность комплекса QRS составляет 148 мс (≈ 3,7 мм на 25 мм/с и ≈ 7,4 мм на 50 мм/с), что соответствует полной блокаде проведения по ножке пучка Гиса.',
      },
    },
    {
      id: 'qrs2-v1-v6',
      title: 'Сравнение V1 и V6 · БЛНПГ vs БПНПГ',
      kind: 'ecg',
      profileId: 'lbbb_benign',
      dominance: 'right',
      timeline: 0.35,
      reperfused: false,
      heartRate: 74,
      markLeads: true,
      showV1V6Pair: true,
      question: {
        id: 'qrs2-pattern',
        prompt: 'Отметьте ключевые отведения на ленте и сравните V1 с V6. Какой это тип блокады?',
        choices: [
          { id: 'lbbb', text: 'Глубокий широкий rS/QS в V1 и широкий монофазный зазубренный R без q в V6 — полная БЛНПГ' },
          { id: 'rbbb', text: 'Трехфазный rsR′ в V1 и широкий зубец S в V6 — полная БПНПГ' },
          { id: 'normal', text: 'Нормальное внутрижелудочковое проведение' },
        ],
        acceptedChoiceIds: ['lbbb'],
        skillTag: 'bundle-branch-v1-v6',
        references: [ivcdRefs[0]],
        explanation:
          'При полной БЛНПГ перегородка активируется справа налево: исчезает перегородочный зубец q в I, aVL, V5–V6 и формируется широкий зазубренный монофазный зубец R, тогда как в V1–V3 регистрируется глубокий и широкий комплекс rS/QS.',
      },
    },
    {
      id: 'qrs2-discordance',
      title: 'Измерение ST и S в V2',
      kind: 'ecg',
      profileId: 'lbbb_benign',
      dominance: 'right',
      timeline: 0.35,
      reperfused: false,
      heartRate: 74,
      showV1V6Pair: true,
      question: {
        id: 'qrs2-st-ratio',
        prompt: 'В V1–V3 виден подъём ST. Измерьте калипером смещение ST в V2 и глубину S. О чём говорит соотношение |ST / S|?',
        choices: [
          { id: 'proportional', text: '|ST / S| ≈ 0,10 (< 0,25), нет конкордантных смещений — пропорциональная вторичная дискордантность БЛНПГ' },
          { id: 'excessive', text: '|ST / S| ≥ 0,25 и конкордантный подъём в V5–V6 — острая окклюзия по Смиту' },
          { id: 'posterior-mi', text: 'Зеркальная депрессия ST в V1–V3 при заднем ИМ' },
        ],
        acceptedChoiceIds: ['proportional'],
        skillTag: 'lbbb-sgarbossa',
        references: [ivcdRefs[1]],
        explanation:
          'В отведении V2 подъём ST в точке J составляет около 1,8 мм при глубоком зубце S (−17,5 мм), отношение |ST/S| ≈ 0,10 — существенно ниже порога Смита 0,25. Конкордантных смещений ST нет (Сгарбосса 0 баллов).',
      },
    },
  ],
  debrief: {
    diagnosis: 'Неосложнённая полная блокада левой ножки пучка Гиса (QRS 148 мс)',
    explanation:
      'Сравнение V1 (глубокий rS) и V6 (широкий монофазный R без зубца q) надёжно отличает БЛНПГ от БПНПГ, а измерение отношения |ST/S| калипером позволяет отличить физиологичную дискордантность от острой окклюзии на фоне БЛНПГ.',
    references: ivcdRefs,
  },
};

export const WIDE_QRS_NORMAL_CASE: ClinicalCaseScenario = {
  schemaVersion: 1,
  revision: 1,
  kind: 'clinical-case',
  category: 'qrs-workshop',
  id: 'workshop:wide-qrs-003',
  title: 'Широкий QRS №3 · Контрольная лента В',
  learningObjectives: [
    'Отличать нормальную продолжительность QRS (< 100 мс) при измерении калипером от полной блокады.',
    'Подтверждать физиологичную активацию желудочков в паре V1 и V6.',
  ],
  references: [
    ivcdRefs[0],
    {
      guidelineId: 'openstax-ap2e',
      sections: ['Комплекс QRS'],
      scope: 'Физиология деполяризации желудочков и нормальная длительность комплекса QRS.',
    },
  ],
  review: { status: 'draft', note: draftNote },
  patient: {
    ageYears: 34,
    sex: 'male',
    complaint: 'Профилактический медицинский осмотр; активных жалоб нет.',
    history: 'Хронические сердечно-сосудистые заболевания отрицает.',
    symptomOnsetMinutesAgo: null,
    bloodPressure: { systolic: 118, diastolic: 74 },
    heartRate: 66,
  },
  steps: [
    {
      id: 'qrs3-measure',
      title: 'Контрольная лента В · измерение QRS',
      kind: 'ecg',
      profileId: 'normal',
      qrsPattern: 'normal',
      dominance: 'right',
      timeline: 0.35,
      reperfused: false,
      heartRate: 66,
      hideIntervalsUntilAnswered: true,
      showV1V6Pair: true,
      question: {
        id: 'qrs3-duration',
        prompt: 'Измерьте ширину комплекса QRS калипером. Как классифицируется этот комплекс?',
        choices: [
          { id: 'normal-narrow', text: 'Узкий QRS (< 100 мс, около 88 мс — нормальное проведение)' },
          { id: 'rbbb-wide', text: 'Широкий QRS ≥ 120 мс (полная БПНПГ)' },
          { id: 'lbbb-wide', text: 'Широкий QRS ≥ 140 мс (полная БЛНПГ)' },
        ],
        acceptedChoiceIds: ['normal-narrow'],
        skillTag: 'qrs-duration-caliper',
        references: [ivcdRefs[0]],
        explanation:
          'Ширина QRS составляет 88 мс (≈ 2,2 мм при скорости 25 мм/с), что укладывается в нормальный диапазон 60–100 мс без признаков задержки внутрижелудочкового проведения.',
      },
    },
    {
      id: 'qrs3-v1-v6',
      title: 'Контрольная пара V1 и V6',
      kind: 'ecg',
      profileId: 'normal',
      qrsPattern: 'normal',
      dominance: 'right',
      timeline: 0.35,
      reperfused: false,
      heartRate: 66,
      showV1V6Pair: true,
      question: {
        id: 'qrs3-pattern',
        prompt: 'Сопоставьте комплексы в V1 и V6. Что характерно для нормы?',
        choices: [
          { id: 'normal-v1-v6', text: 'Узкий rS в V1 и узкий qRs с начальным перегородочным зубцом q в V6, без позднего R′ и без широкого S' },
          { id: 'rbbb-sign', text: 'Высокий терминальный R′ в V1 и глубокий широкий S в V6' },
          { id: 'lbbb-sign', text: 'Зазубренный монофазный R в V6 без зубца q' },
        ],
        acceptedChoiceIds: ['normal-v1-v6'],
        skillTag: 'bundle-branch-v1-v6',
        references: [ivcdRefs[0]],
        explanation:
          'В норме деполяризация межжелудочковой перегородки слева направо даёт небольшой начальный r в V1 и перегородочный q в V6, за которыми быстро следует синхронное возбуждение обоих желудочков (узкий S в V1 и узкий R в V6).',
      },
    },
  ],
  debrief: {
    diagnosis: 'Нормальное внутрижелудочковое проведение (QRS 88 мс)',
    explanation:
      'Контрольное сравнение подчёркивает, что оценка блокады ножек всегда начинается с измерения ширины QRS калипером (< 120 мс против ≥ 120 мс) и затем проверяется по полярности терминальной части комплекса в V1 и V6.',
    references: ivcdRefs,
  },
};

export const WIDE_QRS_WORKSHOP_CASES: ClinicalCaseScenario[] = [
  WIDE_QRS_RBBB_CASE,
  WIDE_QRS_LBBB_CASE,
  WIDE_QRS_NORMAL_CASE,
];
