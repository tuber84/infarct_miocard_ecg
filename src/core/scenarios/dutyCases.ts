import type { ClinicalCaseScenario, SourceReference } from './types';

const stemiRef = (sections: string[], scope: string): SourceReference => ({
  guidelineId: 'ru-stemi-2024',
  sections,
  scope,
});

const nsteRef = (sections: string[], scope: string): SourceReference => ({
  guidelineId: 'ru-nste-2024',
  sections,
  scope,
});

const draftNote =
  'Синтетический учебный сценарий. Основания сверены с российскими КР 2024 года; перед публикацией требуется независимая врачебная рецензия.';

export const ANTERIOR_STEMI_CASE: ClinicalCaseScenario = {
  schemaVersion: 1,
  revision: 1,
  kind: 'clinical-case',
  category: 'duty',
  id: 'clinical:anterior-stemi-003',
  title: 'Дежурство №3 · Передний ИМпST',
  learningObjectives: [
    'Распознать передний распространённый ОКСпST с реципрокной депрессией в нижних отведениях.',
    'Определить уровень окклюзии ПМЖВ (LAD) на КАГ относительно первой диагональной ветви ДВ1 (D1).',
    'Оценить успешную ЭКГ-реперфузию после первичного ЧКВ (TIMI 3).',
  ],
  references: [
    stemiRef(['§1.1', '§2.4'], 'Критерии ОКСпST в отведениях V1–V4, I, aVL и реципрокная депрессия ST.'),
    stemiRef(['§3.1.1'], 'Первичное ЧКВ и оценка снижения сегмента ST после восстановления кровотока.'),
  ],
  review: { status: 'draft', note: draftNote },
  patient: {
    ageYears: 54,
    sex: 'male',
    complaint: 'Интенсивная жгучая боль за грудиной с иррадиацией в левое плечо длится 50 минут.',
    history:
      'Курение, дислипидемия. Доставлен бригадой СМП в центр с круглосуточным ЧКВ; ожидаемое время от диагноза до проводника — 40 минут.',
    symptomOnsetMinutesAgo: 50,
    bloodPressure: { systolic: 134, diastolic: 82 },
    heartRate: 88,
  },
  steps: [
    {
      id: 'anterior-initial-ecg',
      title: 'Первичная ЭКГ при поступлении',
      kind: 'ecg',
      profileId: 'lad_prox',
      dominance: 'right',
      timeline: 0.28,
      reperfused: false,
      heartRate: 88,
      markLeads: true,
      question: {
        id: 'anterior-recognition',
        prompt: 'Какое рабочее заключение лучше отражает первичную ЭКГ и клинику?',
        choices: [
          { id: 'anterior-prox', text: 'ОКС с подъёмом ST передней и высокой боковой стенки ЛЖ (подозрение на проксимальную ПМЖВ)' },
          { id: 'inferior-stemi', text: 'Острый нижний ИМпST без вовлечения передней стенки' },
          { id: 'pericarditis', text: 'Острый перикардит без коронарного поражения' },
          { id: 'normal-ecg', text: 'ЭКГ без острых очаговых изменений' },
        ],
        acceptedChoiceIds: ['anterior-prox'],
        skillTag: 'stemi-anterior',
        references: [stemiRef(['§1.1', '§2.4'], 'Возрастные пороги элевации ST в V2–V3 (≥ 2 мм у мужчин ≥ 40 лет) и смежные передне-боковые отведения.')],
        explanation:
          'Выявляется куполообразный подъём ST в V1–V4 с распространением на I и aVL при реципрокной депрессии ST в II, III, aVF. У мужчины 54 лет элевация в V2–V3 существенно превышает порог 2 мм — это передний распространённый ОКСпST.',
      },
    },
    {
      id: 'anterior-angio',
      title: 'Экстренная коронарография',
      kind: 'angiography',
      profileId: 'lad_prox',
      dominance: 'right',
      targets: ['lmca', 'lad_prox', 'lad_mid', 'd1'],
      question: {
        id: 'anterior-culprit',
        prompt: 'После введения контраста в бассейн ЛКА выберите точку окклюзии на сосуде.',
        choices: [
          { id: 'lmca', text: 'Точка 1' },
          { id: 'lad_prox', text: 'Точка 2' },
          { id: 'lad_mid', text: 'Точка 3' },
          { id: 'd1', text: 'Точка 4' },
        ],
        acceptedChoiceIds: ['lad_prox'],
        skillTag: 'angio-overlap-lca',
        references: [stemiRef(['§3.1.1'], 'Ангиографическая локализация инфаркт-связанной артерии перед выполнением первичного ЧКВ.')],
        explanation:
          'Ствол ЛКА (LMCA) и проксимальная ОВ (LCx) проходимы, однако кровоток в ПМЖВ (LAD) обрывается в проксимальном сегменте до отхождения крупной первой диагональной ветви ДВ1 (D1) — это объясняет сочетание переднего и высокого бокового (I, aVL) подъёма ST.',
      },
    },
    {
      id: 'anterior-post-pci-ecg',
      title: 'ЭКГ через 60 минут после первичного ЧКВ',
      kind: 'ecg',
      profileId: 'lad_prox',
      dominance: 'right',
      timeline: 0.45,
      reperfused: true,
      heartRate: 76,
      compareWithEcg: {
        title: 'Исходная ЭКГ до ЧКВ',
        profileId: 'lad_prox',
        dominance: 'right',
        timeline: 0.28,
        reperfused: false,
        heartRate: 88,
      },
      question: {
        id: 'anterior-reperfusion',
        prompt: 'Достигнут кровоток TIMI 3, боль купирована. О чём говорит сравнение контрольной ЭКГ с исходной?',
        choices: [
          { id: 'successful-reperf', text: 'Снижение элевации ST >50% и ранняя инверсия T — признаки успешной реперфузии миокарда' },
          { id: 'reocclusion', text: 'Ранняя инверсия T и снижение ST означают острую реокклюзию стента' },
          { id: 'no-change', text: 'Динамика сегмента ST после ЧКВ не имеет клинического значения' },
        ],
        acceptedChoiceIds: ['successful-reperf'],
        skillTag: 'stemi-reperfusion',
        references: [stemiRef(['§3.1.1'], 'Оценка резолюции сегмента ST после реваскуляризации миокарда.')],
        explanation:
          'По сравнению с исходной лентой амплитуда подъёма ST в V1–V4 снизилась более чем вдвое, исчезла реципрокная депрессия и сформировались симметричные реперфузионные отрицательные зубцы T.',
      },
    },
  ],
  debrief: {
    diagnosis: 'Передний распространённый ИМпST · проксимальная ПМЖВ (LAD) до ДВ1 (D1)',
    explanation:
      'Подъём ST в V1–V4 в сочетании с I и aVL и зеркальной депрессией в II, III, aVF указывает на высокий риск проксимальной окклюзии ПМЖВ (LAD). После первичного ЧКВ с восстановлением TIMI 3 контрольная ЭКГ демонстрирует быструю резолюцию ST и реперфузионную инверсию T.',
    references: [
      stemiRef(['§1.1', '§2.4', '§3.1.1'], 'Диагностика переднего ОКСпST и первичное ЧКВ.'),
    ],
  },
};

export const NSTEMI_SERIAL_CASE: ClinicalCaseScenario = {
  schemaVersion: 1,
  revision: 1,
  kind: 'clinical-case',
  category: 'duty',
  id: 'clinical:nstemi-serial-004',
  title: 'Дежурство №4 · ОКСбпST и повторная ЭКГ',
  learningObjectives: [
    'Понимать, что нормальная первая ЭКГ вне боли не исключает острый коронарный синдром.',
    'Выявлять динамическую горизонтальную депрессию ST при повторной записи во время рецидива боли.',
    'Стратифицировать риск при ОКСбпST и определить сроки инвазивной стратегии по КР РФ 2024.',
  ],
  references: [
    nsteRef(['§2.3', '§2.4'], 'Серийная регистрация ЭКГ и высокочувствительный тропонин при неинформативной первой записи.'),
    nsteRef(['§3.1'], 'Критерии очень высокого риска и экстренная КАГ в первые 2 часа.'),
  ],
  review: { status: 'draft', note: draftNote },
  patient: {
    ageYears: 66,
    sex: 'female',
    complaint: 'Эпизод давящей загрудинной боли на улице длился 35 минут; к моменту первичного осмотра стих.',
    history: 'Сахарный диабет 2 типа, гипертоническая болезнь. Поступила в приёмное отделение инвазивного стационара.',
    symptomOnsetMinutesAgo: 45,
    bloodPressure: { systolic: 146, diastolic: 86 },
    heartRate: 78,
  },
  steps: [
    {
      id: 'nste-first-ecg',
      title: 'Первая ЭКГ при поступлении (вне боли)',
      kind: 'ecg',
      profileId: 'normal',
      dominance: 'right',
      timeline: 0.35,
      reperfused: false,
      heartRate: 78,
      question: {
        id: 'nste-normal-ruleout',
        prompt: 'На первой ЭКГ вне болевого синдрома значимых смещений ST–T нет. Какова верная тактика?',
        choices: [
          { id: 'discharge-now', text: 'Однократная нормальная ЭКГ полностью исключает ОКС — отпустить домой' },
          { id: 'serial-eval', text: 'Наблюдение, оценка высокочувствительного тропонина в динамике и повторная ЭКГ через 15–30 мин или при возврате боли' },
          { id: 'thrombolysis', text: 'Провести системный тромболизис для профилактики' },
        ],
        acceptedChoiceIds: ['serial-eval'],
        skillTag: 'nste-serial-ecg',
        references: [nsteRef(['§2.3', '§2.4'], 'Неинформативная первичная ЭКГ требует серийного контроля и тропонина.')],
        explanation:
          'Нормальная ЭКГ, особенно снятая после купирования боли, не исключает ОКС. При типичном клиническом подозрении необходимы серийная регистрация ЭКГ (при возобновлении боли и через 15–30 минут) и динамика тропонина.',
      },
    },
    {
      id: 'nste-repeat-ecg',
      title: 'Повторная ЭКГ через 25 мин на высоте рецидива боли',
      kind: 'ecg',
      profileId: 'nstemi_antlat',
      dominance: 'right',
      timeline: 0.35,
      reperfused: false,
      heartRate: 92,
      markLeads: true,
      compareWithEcg: {
        title: 'Первичная ЭКГ при поступлении (вне боли)',
        profileId: 'normal',
        dominance: 'right',
        timeline: 0.35,
        reperfused: false,
        heartRate: 78,
      },
      question: {
        id: 'nste-dynamic-shift',
        prompt: 'Отметьте изменённые отведения на повторной записи и оцените динамику относительно исходной ЭКГ.',
        choices: [
          { id: 'dynamic-nste', text: 'Вновь возникшая горизонтальная депрессия ST в V3–V6, I, aVL (и подъём ST в aVR) — динамическая ишемия при ОКСбпST' },
          { id: 'stable-repol', text: 'Доброкачественный синдром ранней реполяризации без динамики' },
          { id: 'inferior-stemi', text: 'Классический нижний ИМпST в II, III, aVF' },
        ],
        acceptedChoiceIds: ['dynamic-nste'],
        skillTag: 'nste-serial-ecg',
        references: [nsteRef(['§1.1', '§2.4'], 'Горизонтальная/косонисходящая депрессия ST ≥ 0,5 мм в ≥ 2 смежных отведениях и подъём ST в aVR.')],
        explanation:
          'На фоне рецидива боли по сравнению с первой лентой появилась выраженная горизонтальная депрессия ST в V3–V6, I, aVL и реципрокный подъём ST в aVR. Это динамический ишемический паттерн ОКСбпST высокого риска.',
      },
    },
    {
      id: 'nste-troponin-risk',
      title: 'Лабораторная динамика и выбор сроков КАГ',
      kind: 'result',
      modality: 'troponin',
      text: 'Учебные лабораторные данные: высокочувствительный тропонин I исходно 34 нг/л, через 1 час — 195 нг/л (указанный для данного метода 99-й перцентиль — 16 нг/л). Несмотря на нитраты и антиишемическую терапию, давящая боль в груди сохраняется на фоне повторных изменений ST–T.',
      references: [nsteRef(['§2.3', '§3.1'], 'Подтверждение ИМбпST и показания к немедленной КАГ при очень высоком риске.')],
      question: {
        id: 'nste-timing-choice',
        prompt: 'Боль рецидивирует и не купируется, есть динамические сдвиги ST–T. Какова категория риска и срок КАГ по КР РФ 2024?',
        choices: [
          { id: 'within-2h', text: 'Очень высокий риск — немедленная инвазивная стратегия (КАГ в первые 2 часа)' },
          { id: 'within-72h', text: 'Умеренный риск — плановая КАГ на 3–5 сутки госпитализации' },
          { id: 'conservative', text: 'Консервативное наблюдение без КАГ и нагрузочный тест после выписки' },
        ],
        acceptedChoiceIds: ['within-2h'],
        skillTag: 'nste-risk-timing',
        references: [nsteRef(['§3.1'], 'Рефрактерная/рецидивирующая ангинозная боль и повторные динамические сдвиги ST/T относятся к критериям очень высокого риска (<2 ч).')],
        explanation:
          'Согласно КР РФ 2024 по ОКСбпST, рефрактерная или рецидивирующая боль и повторные динамические изменения ST–T соответствуют очень высокому риску и требуют выполнения КАГ максимально рано — в первые 2 часа от госпитализации.',
      },
    },
  ],
  debrief: {
    diagnosis: 'ОКСбпST / ИМбпST очень высокого риска с динамической депрессией ST',
    explanation:
      'Первая ЭКГ вне боли оказалась неинформативной, но повторная запись во время рецидива выявила динамическую депрессию ST в I, aVL, V3–V6 и элевацию в aVR, а динамика тропонина подтвердила острый ИМбпST. При продолжающейся/рецидивирующей ишемии показана экстренная КАГ в течение 2 часов.',
    references: [
      nsteRef(['§2.3', '§2.4', '§3.1'], 'Диагностика, серийная ЭКГ и стратификация риска ОКСбпST.'),
    ],
  },
};

export const LBBB_CHEST_PAIN_CASE: ClinicalCaseScenario = {
  schemaVersion: 1,
  revision: 1,
  kind: 'clinical-case',
  category: 'duty',
  id: 'clinical:lbbb-chest-pain-005',
  title: 'Дежурство №5 · Боль в груди и БЛНПГ',
  learningObjectives: [
    'Отличать физиологичную вторичную дискордантность неосложнённой БЛНПГ на архивной ЭКГ.',
    'Распознавать острую коронарную окклюзию на фоне БЛНПГ по критериям Сгарбосса и модифицированным критериям Смита при сравнении с предыдущей лентой.',
    'Выбирать экстренную реперфузионную тактику без задержки.',
  ],
  references: [
    stemiRef(['§1.1', '§2.4', '§3.1.1'], 'Оценка ОКС при БЛНПГ, сравнение с предыдущей ЭКГ и экстренная реперфузия.'),
  ],
  review: { status: 'draft', note: draftNote },
  patient: {
    ageYears: 69,
    sex: 'male',
    complaint: 'Сжимающая загрудинная боль и одышка сохраняются 75 минут.',
    history:
      'В амбулаторной карте есть архивная ЭКГ 8-месячной давности с полной БЛНПГ. Пациент в стационаре с ЧКВ 24/7; расчётное время до проводника 40 минут.',
    symptomOnsetMinutesAgo: 75,
    bloodPressure: { systolic: 106, diastolic: 68 },
    heartRate: 86,
  },
  steps: [
    {
      id: 'lbbb-baseline-ecg',
      title: 'Архивная ЭКГ пациента (8 мес. назад, вне боли)',
      kind: 'ecg',
      profileId: 'lbbb_benign',
      dominance: 'right',
      timeline: 0.35,
      reperfused: false,
      heartRate: 74,
      question: {
        id: 'lbbb-baseline-rule',
        prompt: 'Изучите архивную ЭКГ пациента вне приступа. Что объясняет подъём ST в V1–V3 и депрессию ST в V5–V6?',
        choices: [
          { id: 'appropriate-discordance', text: 'Обычная вторичная дискордантность при полной БЛНПГ (ST и T противоположны терминальному QRS, |ST/S| < 0,25)' },
          { id: 'chronic-stemi', text: 'Острая окклюзия ПМЖВ присутствовала уже 8 месяцев назад' },
          { id: 'normal-narrow', text: 'У пациента узкий комплекс QRS без нарушения проводимости' },
        ],
        acceptedChoiceIds: ['appropriate-discordance'],
        skillTag: 'bundle-branch-v1-v6',
        references: [stemiRef(['§1.1', '§2.4'], 'Трудности интерпретации ST при исходной БЛНПГ и правило дискордантности.')],
        explanation:
          'При полной БЛНПГ (QRS 148 мс) в норме сегмент ST и зубец T смещены противоположно направлению основной части комплекса QRS: умеренная вогнутая элевация в V1–V3 при глубоких S (|ST/S| ≈ 0,10) и умеренная депрессия в I, aVL, V5–V6.',
      },
    },
    {
      id: 'lbbb-acute-ecg',
      title: 'Текущая ЭКГ на фоне ангинозной боли',
      kind: 'ecg',
      profileId: 'lbbb_sgarbossa',
      dominance: 'right',
      timeline: 0.35,
      reperfused: false,
      heartRate: 86,
      markLeads: true,
      compareWithEcg: {
        title: 'Архивная ЭКГ пациента (8 мес. назад, вне боли)',
        profileId: 'lbbb_benign',
        dominance: 'right',
        timeline: 0.35,
        reperfused: false,
        heartRate: 74,
      },
      question: {
        id: 'lbbb-sgarbossa-criteria',
        prompt: 'Отметьте отведения с новыми ишемическими сдвигами и сравните текущую запись с архивной. Какой критерий подтверждает острую окклюзию?',
        choices: [
          { id: 'sgarbossa-smith', text: 'Конкордантная элевация ST ≥ 1 мм в I, aVL, V5–V6 и чрезмерная дискордантность |ST/S| ≥ 0,25 в V2–V3' },
          { id: 'unchanged-lbbb', text: 'ЭКГ полностью идентична архивной, признаков острой ишемии нет' },
          { id: 'rv-strain', text: 'Изолированный синдром Бругада без вовлечения левых отведений' },
        ],
        acceptedChoiceIds: ['sgarbossa-smith'],
        skillTag: 'lbbb-sgarbossa',
        references: [stemiRef(['§1.1', '§2.4'], 'Сопоставление с предыдущей ЭКГ и положительные критерии Сгарбосса / модифицированные критерии Смита.')],
        explanation:
          'По сравнению с архивной лентой в отведениях I, aVL, V5–V6 вместо ожидаемой депрессии появилась конкордантная элевация ST ≥ 1 мм (5 баллов по Сгарбосса), а в V2–V3 элевация ST стала чрезмерно высокой относительно глубины S (|ST/S| > 0,25 по модифицированному правилу Смита).',
      },
    },
    {
      id: 'lbbb-reperfusion-plan',
      title: 'Тактика ведения в приёмном отделении',
      kind: 'information',
      text: 'У пациента продолжается ангинозная боль, АД 106/68 мм рт. ст., подтверждены новые положительные критерии Сгарбосса/Смита относительно архивной ЭКГ. Рентгеноперационная свободна, расчётное время до проводника 40 минут.',
      question: {
        id: 'lbbb-tactics',
        prompt: 'Какая тактика соответствует клинической картине и ЭКГ?',
        choices: [
          { id: 'immediate-pci', text: 'Экстренная КАГ и первичное ЧКВ наравне с классическим ИМпST без ожидания тропонина' },
          { id: 'wait-6h', text: 'Отложить решение до получения серии тропонина через 6 часов, так как БЛНПГ была и раньше' },
          { id: 'outpatient', text: 'Плановый приём кардиолога после купирования боли анальгетиками' },
        ],
        acceptedChoiceIds: ['immediate-pci'],
        skillTag: 'stemi-reperfusion',
        references: [stemiRef(['§2.4', '§3.1.1'], 'Экстренная реперфузионная стратегия при БЛНПГ и признаках острой ишемии.')],
        explanation:
          'Хронический характер БЛНПГ сам по себе не исключает острый ИМпST: при продолжающейся ишемической боли и положительных критериях Сгарбосса/Смита пациента немедленно направляют на КАГ с первичным ЧКВ без ожидания результатов тропонина.',
      },
    },
  ],
  debrief: {
    diagnosis: 'Острый передний ИМ на фоне полной БЛНПГ (положительные критерии Сгарбосса / Смита)',
    explanation:
      'Сравнение с архивной ЭКГ позволило сразу заметить исчезновение физиологичной дискордантности: в I, aVL, V5–V6 возникла конкордантная элевация ST, а в V2–V3 — чрезмерный подъём ST (|ST/S| ≥ 0,25). Это требует такой же немедленной реперфузии, как классический ИМпST.',
    references: [
      stemiRef(['§1.1', '§2.4', '§3.1.1'], 'Распознавание окклюзии на фоне БЛНПГ и первичное ЧКВ.'),
    ],
  },
};

export const EXTRA_DUTY_CASES: ClinicalCaseScenario[] = [
  ANTERIOR_STEMI_CASE,
  NSTEMI_SERIAL_CASE,
  LBBB_CHEST_PAIN_CASE,
];
