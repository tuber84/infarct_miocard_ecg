import type { ClinicalCaseScenario, SourceReference } from './types';

const openstaxRef: SourceReference = {
  guidelineId: 'openstax-ap2e',
  sections: ['Синусовый ритм и АВ-проведение'],
  scope: 'Нормальная продолжительность PR (120–200 мс) и механизмы замедления АВ-проведения и эктопии.',
};

const nsteRef: SourceReference = {
  guidelineId: 'ru-nste-2024',
  sections: ['§1.1', '§2.4'],
  scope: 'Клиническая оценка нарушений ритма и проводимости при сопутствующей ишемии миокарда.',
};

const draftNote =
  'Синтетический прототип длинной ленты ЭКГ. Механизмы сверены с источниками; привязка к обезличенным клиническим записям подготовлена для следующего импорта и врачебной рецензии.';

export const RHYTHM_AV1_A: ClinicalCaseScenario = {
  schemaVersion: 1,
  revision: 1,
  kind: 'clinical-case',
  category: 'rhythm-strip',
  id: 'rhythm:av-block-1-a',
  title: 'Длинная лента №1 · Интервал PR',
  learningObjectives: [
    'Измерять интервал PR калипером на 10-секундной полосе ритма II.',
    'Распознавать постоянное удлинение PR > 200 мс с сохранением проведения 1:1 (АВ-блокада I степени).',
  ],
  references: [openstaxRef],
  review: { status: 'draft', note: draftNote },
  clinicalRecordRef: {
    registry: 'ptb-xl',
    status: 'synthetic-prototype',
    targetCondition: '1AVB (First-degree AV block)',
    note: 'Целевой класс для замены синтетической ленты рецензированной обезличенной записью архива.',
  },
  patient: {
    ageYears: 58,
    sex: 'male',
    complaint: 'Лёгкое головокружение при смене положения тела; болей в груди нет.',
    history: 'Принимает бета-блокатор по поводу артериальной гипертензии. Записана стандартная ЭКГ с полосой ритма II (10 с).',
    symptomOnsetMinutesAgo: null,
    bloodPressure: { systolic: 122, diastolic: 76 },
    heartRate: 62,
  },
  steps: [
    {
      id: 'av1a-strip',
      title: 'Полоса ритма II · измерение PR',
      kind: 'ecg',
      profileId: 'normal',
      rhythmDisorder: 'av_block_1',
      dominance: 'right',
      timeline: 0.35,
      reperfused: false,
      heartRate: 62,
      hideIntervalsUntilAnswered: true,
      focusRhythmStrip: true,
      question: {
        id: 'av1a-pr-measure',
        prompt: 'Измерьте интервал PR от начала зубца P до начала QRS на длинной полосе отведения II. Каков результат?',
        choices: [
          { id: 'normal-pr', text: 'PR ≈ 150–160 мс (в пределах нормы 120–200 мс)' },
          { id: 'prolonged-pr', text: 'Постоянный удлинённый PR ≈ 245–250 мс (> 200 мс) перед каждым комплексом QRS' },
          { id: 'progressive-pr', text: 'Интервал PR прогрессивно нарастает до выпадения QRS' },
        ],
        acceptedChoiceIds: ['prolonged-pr'],
        skillTag: 'av-conduction-pr',
        references: [openstaxRef],
        explanation:
          'Каждый зубец P проводится к желудочкам (соотношение P:QRS = 1:1), однако интервал PR стабильно удлинён до 248 мс (> 200 мс, больше одной крупной клетки при скорости 25 мм/с).',
      },
    },
    {
      id: 'av1a-classify',
      title: 'Интерпретация АВ-проведения',
      kind: 'ecg',
      profileId: 'normal',
      rhythmDisorder: 'av_block_1',
      dominance: 'right',
      timeline: 0.35,
      reperfused: false,
      heartRate: 62,
      focusRhythmStrip: true,
      question: {
        id: 'av1a-diagnosis',
        prompt: 'Какому нарушению проводимости соответствует такая картина на длинной ленте?',
        choices: [
          { id: 'av1', text: 'АВ-блокада I степени (постоянная задержка АВ-проведения без выпадения QRS)' },
          { id: 'mobitz1', text: 'АВ-блокада II степени Мобитц I (периодика Венкебаха)' },
          { id: 'av3', text: 'Полная АВ-блокада III степени с предсердно-желудочковой диссоциацией' },
        ],
        acceptedChoiceIds: ['av1'],
        skillTag: 'av-conduction-pr',
        references: [openstaxRef],
        explanation:
          'При АВ-блокаде I степени все предсердные импульсы достигают желудочков, паузы и выпавшие комплексы QRS отсутствуют, а интервал PR фиксированно превышает 200 мс.',
      },
    },
  ],
  debrief: {
    diagnosis: 'АВ-блокада I степени (PR 248 мс, проведение 1:1)',
    explanation:
      'Постоянное удлинение интервала PR > 200 мс при сохранённой связи каждого зубца P с последующим QRS — критерий АВ-блокады I степени. При терапии бета-блокаторами оценивают переносимость ЧСС и сопутствующие симптомы.',
    references: [openstaxRef],
  },
};

export const RHYTHM_WENCKEBACH_A: ClinicalCaseScenario = {
  schemaVersion: 1,
  revision: 1,
  kind: 'clinical-case',
  category: 'rhythm-strip',
  id: 'rhythm:wenckebach-a',
  title: 'Длинная лента №2 · Периодические паузы',
  learningObjectives: [
    'Сравнивать последовательные интервалы PR на 10-секундной полосе ритма II.',
    'Распознавать периодику Самойлова — Венкебаха (АВ-блокада II степени Мобитц I).',
  ],
  references: [openstaxRef],
  review: { status: 'draft', note: draftNote },
  clinicalRecordRef: {
    registry: 'mit-bih',
    status: 'synthetic-prototype',
    targetCondition: 'Mobitz I (Wenckebach) AV block',
    note: 'Целевой класс для замены синтетической ленты рецензированной обезличенной записью архива.',
  },
  patient: {
    ageYears: 52,
    sex: 'female',
    complaint: 'Эпизодическое ощущение замирания сердца и редкого пульса при отдыхе.',
    history: 'Занималась спортом в прошлом; эпизодов потери сознания не было.',
    symptomOnsetMinutesAgo: null,
    bloodPressure: { systolic: 114, diastolic: 70 },
    heartRate: 68,
  },
  steps: [
    {
      id: 'wenck-a-observe',
      title: 'Полоса ритма II · динамика PR перед паузой',
      kind: 'ecg',
      profileId: 'normal',
      rhythmDisorder: 'wenckebach',
      dominance: 'right',
      timeline: 0.35,
      reperfused: false,
      heartRate: 68,
      hideIntervalsUntilAnswered: true,
      focusRhythmStrip: true,
      question: {
        id: 'wenck-a-pr',
        prompt: 'Проследите интервалы PR от комплекса к комплексу на полосе ритма II до паузы. Что происходит с PR?',
        choices: [
          { id: 'progressive', text: 'PR постепенно удлиняется от цикла к циклу (162 → 215 → 268 мс), затем один зубец P не проводится' },
          { id: 'constant-drop', text: 'PR остаётся строго неизменным перед внезапно выпадающим QRS' },
          { id: 'constant-1-1', text: 'PR удлинён, но ни один зубец P не выпадает' },
        ],
        acceptedChoiceIds: ['progressive'],
        skillTag: 'wenckebach-periodicity',
        references: [openstaxRef],
        explanation:
          'На длинной ленте II видно закономерное нарастание PR (162 → 215 → 268 мс) в трёх последовательных циклах, после чего четвёртый синусовый зубец P блокируется (пауза без QRS), а после паузы проведение начинается снова с самого короткого PR.',
      },
    },
    {
      id: 'wenck-a-type',
      title: 'Классификация блокады',
      kind: 'ecg',
      profileId: 'normal',
      rhythmDisorder: 'wenckebach',
      dominance: 'right',
      timeline: 0.35,
      reperfused: false,
      heartRate: 68,
      focusRhythmStrip: true,
      question: {
        id: 'wenck-a-diagnosis',
        prompt: 'Как классифицируется это нарушение АВ-проведения?',
        choices: [
          { id: 'mobitz1', text: 'АВ-блокада II степени Мобитц I (периодика Самойлова — Венкебаха)' },
          { id: 'mobitz2', text: 'АВ-блокада II степени Мобитц II (без удлинения PR)' },
          { id: 'pvc', text: 'Блокированная желудочковая экстрасистолия' },
        ],
        acceptedChoiceIds: ['mobitz1'],
        skillTag: 'wenckebach-periodicity',
        references: [openstaxRef],
        explanation:
          'Прогрессирующее удлинение PR с последующим выпадением QRS и самым коротким PR после паузы — классическая периодика Мобитц I (Венкебаха), обычно связанная с замедлением на уровне АВ-узла.',
      },
    },
  ],
  debrief: {
    diagnosis: 'АВ-блокада II степени Мобитц I (периодика Венкебаха)',
    explanation:
      'Последовательное нарастание PR от 162 до 268 мс перед заблокированным зубцом P и группировка комплексов («пачки» по 3 QRS перед паузой) однозначно указывают на тип Мобитц I.',
    references: [openstaxRef],
  },
};

export const RHYTHM_PVC_A: ClinicalCaseScenario = {
  schemaVersion: 1,
  revision: 1,
  kind: 'clinical-case',
  category: 'rhythm-strip',
  id: 'rhythm:pvc-a',
  title: 'Длинная лента №3 · Внеочередные комплексы',
  learningObjectives: [
    'Находить преждевременные широкие деформированные комплексы на длинной полосе ритма II.',
    'Отличать желудочковую экстрасистолу от артефакта и наджелудочкового сокращения.',
  ],
  references: [openstaxRef],
  review: { status: 'draft', note: draftNote },
  clinicalRecordRef: {
    registry: 'mit-bih',
    status: 'synthetic-prototype',
    targetCondition: 'PVC (Premature ventricular contraction)',
    note: 'Целевой класс для замены синтетической ленты рецензированной обезличенной записью архива.',
  },
  patient: {
    ageYears: 47,
    sex: 'female',
    complaint: 'Периодические «перевороты» и сильные толчки в области сердца в последние недели.',
    history: 'Усиление симптомов после недосыпания и кофе. АД в норме, ангинозных болей нет.',
    symptomOnsetMinutesAgo: null,
    bloodPressure: { systolic: 118, diastolic: 74 },
    heartRate: 76,
  },
  steps: [
    {
      id: 'pvc-a-find',
      title: 'Полоса ритма II · поиск внеочередного комплекса',
      kind: 'ecg',
      profileId: 'normal',
      rhythmDisorder: 'pvc',
      dominance: 'right',
      timeline: 0.35,
      reperfused: false,
      heartRate: 76,
      hideIntervalsUntilAnswered: true,
      focusRhythmStrip: true,
      question: {
        id: 'pvc-a-feature',
        prompt: 'Оцените 10-секундную полосу ритма II и измерьте внеочередной комплекс калипером. Каковы его признаки?',
        choices: [
          { id: 'wide-pvc', text: 'Преждевременный широкий (> 120 мс) деформированный комплекс без предшествующего зубца P, с дискордантным T и паузой' },
          { id: 'narrow-pac', text: 'Узкий обычный QRS с чётким преждевременным зубцом P' },
          { id: 'drop-qrs', text: 'Очередной зубец P с полным выпадением комплекса QRS' },
        ],
        acceptedChoiceIds: ['wide-pvc'],
        skillTag: 'ventricular-ectopy',
        references: [openstaxRef],
        explanation:
          'Внеочередной импульс возникает преждевременно раньше ожидаемого синусового цикла, не имеет предшествующего зубца P, имеет широкий деформированный QRS и противоположно направленный (дискордантный) зубец T с компенсаторной паузой после него.',
      },
    },
    {
      id: 'pvc-a-diag',
      title: 'Определение нарушения ритма',
      kind: 'ecg',
      profileId: 'normal',
      rhythmDisorder: 'pvc',
      dominance: 'right',
      timeline: 0.35,
      reperfused: false,
      heartRate: 76,
      focusRhythmStrip: true,
      question: {
        id: 'pvc-a-diagnosis',
        prompt: 'Какое нарушение ритма зарегистрировано на длинной ленте?',
        choices: [
          { id: 'pvc', text: 'Желудочковая экстрасистолия (ЖЭС / PVC)' },
          { id: 'av1', text: 'АВ-блокада I степени' },
          { id: 'wenckebach', text: 'АВ-блокада II степени Мобитц I' },
        ],
        acceptedChoiceIds: ['pvc'],
        skillTag: 'ventricular-ectopy',
        references: [openstaxRef],
        explanation:
          'Преждевременный широкий деформированный желудочковый комплекс с дискордантной реполяризацией и последующей компенсаторной паузой — характерная картина желудочковой экстрасистолии.',
      },
    },
  ],
  debrief: {
    diagnosis: 'Желудочковая экстрасистолия (ЖЭС / PVC) на фоне синусового ритма',
    explanation:
      'Оценка длинной ленты позволяет увидеть полную структуру цикла: укороченный интервал сцепления до ЖЭС, отсутствие зубца P, ширину эктопического QRS > 120 мс и полную компенсаторную паузу перед следующим синусовым сокращением.',
    references: [openstaxRef],
  },
};

// ── Парные примеры для повторной отработки при ошибке ─────────────────────────────────────────────

export const RHYTHM_AV1_B: ClinicalCaseScenario = {
  schemaVersion: 1,
  revision: 1,
  kind: 'clinical-case',
  category: 'rhythm-strip',
  id: 'rhythm:av-block-1-b',
  title: 'Длинная лента №4 · Брадикардия и PR',
  learningObjectives: [
    'Закрепить измерение удлинённого интервала PR при синусовой брадикардии.',
    'Убедиться в сохранности проведения каждого предсердного импульса (1:1).',
  ],
  references: [openstaxRef],
  review: { status: 'draft', note: draftNote },
  clinicalRecordRef: {
    registry: 'deidentified-archive',
    status: 'awaiting-curated-import',
    targetCondition: '1AVB + sinus bradycardia',
    note: 'Парный тренировочный прототип для отработки ошибки распознавания АВ-блокады I степени.',
  },
  patient: {
    ageYears: 65,
    sex: 'female',
    complaint: 'Умеренная утомляемость; пульс 54/мин. Боли за грудиной нет.',
    history: 'Терапия бета-блокатором и амиодароном; контрольная запись ритма.',
    symptomOnsetMinutesAgo: null,
    bloodPressure: { systolic: 116, diastolic: 72 },
    heartRate: 54,
  },
  steps: [
    {
      id: 'av1b-strip',
      title: 'Контрольный пример · измерение PR при ЧСС 54/мин',
      kind: 'ecg',
      profileId: 'normal',
      rhythmDisorder: 'av_block_1',
      dominance: 'right',
      timeline: 0.35,
      reperfused: false,
      heartRate: 54,
      hideIntervalsUntilAnswered: true,
      focusRhythmStrip: true,
      question: {
        id: 'av1b-diagnosis',
        prompt: 'Измерьте интервал PR калипером и проследите, выпадают ли комплексы QRS. Ваше заключение?',
        choices: [
          { id: 'av1', text: 'Синусовая брадикардия с АВ-блокадой I степени (фиксированный PR > 200 мс, проведение 1:1)' },
          { id: 'mobitz1', text: 'АВ-блокада II степени Мобитц I с периодическими паузами' },
          { id: 'normal', text: 'Нормальное АВ-проведение (PR < 180 мс)' },
        ],
        acceptedChoiceIds: ['av1'],
        skillTag: 'av-conduction-pr',
        references: [openstaxRef],
        explanation:
          'Несмотря на низкую ЧСС (54/мин), интервалы R–R регулярны, ни один зубец P не блокируется, а интервал PR стабильно удлинён ≈ 248 мс (> 200 мс) — это АВ-блокада I степени.',
      },
    },
  ],
  debrief: {
    diagnosis: 'АВ-блокада I степени на фоне синусовой брадикардии',
    explanation:
      'Даже при брадикардии отличие АВ-блокады I степени от II степени проверяется просто: если каждый зубец P сопровождается комплексом QRS и PR постоянен (> 200 мс), блокады II степени нет.',
    references: [openstaxRef],
  },
};

export const RHYTHM_WENCKEBACH_B: ClinicalCaseScenario = {
  schemaVersion: 1,
  revision: 1,
  kind: 'clinical-case',
  category: 'rhythm-strip',
  id: 'rhythm:wenckebach-b',
  title: 'Длинная лента №5 · Паузы при нижнем ОКС',
  learningObjectives: [
    'Закрепить распознавание нарастания PR и выпадения QRS в клиническом контексте нижней ишемии.',
  ],
  references: [openstaxRef, nsteRef],
  review: { status: 'draft', note: draftNote },
  clinicalRecordRef: {
    registry: 'deidentified-archive',
    status: 'awaiting-curated-import',
    targetCondition: 'Mobitz I in inferior ischemia',
    note: 'Парный тренировочный прототип для отработки ошибки распознавания периодики Венкебаха.',
  },
  patient: {
    ageYears: 63,
    sex: 'male',
    complaint: 'Дискомфорт за грудиной и ощущение неровного пульса в течение часа.',
    history: 'Нижняя ишемия миокарда с вагусным преобладанием в АВ-узле.',
    symptomOnsetMinutesAgo: 60,
    bloodPressure: { systolic: 112, diastolic: 70 },
    heartRate: 60,
  },
  steps: [
    {
      id: 'wenck-b-strip',
      title: 'Контрольный пример · паузы и ишемия нижней стенки',
      kind: 'ecg',
      profileId: 'nstemi_inf',
      rhythmDisorder: 'wenckebach',
      dominance: 'right',
      timeline: 0.35,
      reperfused: false,
      heartRate: 60,
      hideIntervalsUntilAnswered: true,
      focusRhythmStrip: true,
      question: {
        id: 'wenck-b-diagnosis',
        prompt: 'На длинной ленте II видны паузы. Как меняются интервалы PR перед паузой и после неё?',
        choices: [
          { id: 'mobitz1', text: 'PR последовательно растёт (162 → 215 → 268 мс) до выпадения QRS и возвращается к исходному — Мобитц I (Венкебах)' },
          { id: 'av1', text: 'PR одинаков во всех циклах без выпадения QRS' },
          { id: 'pvc', text: 'Пауза вызвана преждевременным широким комплексом ЖЭС' },
        ],
        acceptedChoiceIds: ['mobitz1'],
        skillTag: 'wenckebach-periodicity',
        references: [openstaxRef, nsteRef],
        explanation:
          'При нижней ишемии/поражении ПКА часто возникает транзиторная узловая периодика Венкебаха: PR постепенно удлиняется перед заблокированным зубцом P, а после паузы становится короче. Одновременно в II, III, aVF видна нижняя депрессия ST.',
      },
    },
  ],
  debrief: {
    diagnosis: 'Периодика Венкебаха (АВ-блокада II ст. Мобитц I) на фоне нижней ишемии',
    explanation:
      'Повторный разбор показывает ту же ключевую закономерность: сравните PR перед паузой и сразу после паузы — укорочение PR после паузы подтверждает АВ-блокаду II ст. Мобитц I.',
    references: [openstaxRef, nsteRef],
  },
};

export const RHYTHM_PVC_B: ClinicalCaseScenario = {
  schemaVersion: 1,
  revision: 1,
  kind: 'clinical-case',
  category: 'rhythm-strip',
  id: 'rhythm:pvc-b',
  title: 'Длинная лента №6 · Эктопия при ишемии',
  learningObjectives: [
    'Повторно отработать поиск желудочковой экстрасистолы на фоне тахикардии и ишемической депрессии ST.',
  ],
  references: [openstaxRef, nsteRef],
  review: { status: 'draft', note: draftNote },
  clinicalRecordRef: {
    registry: 'deidentified-archive',
    status: 'awaiting-curated-import',
    targetCondition: 'PVC with anterolateral ischemia',
    note: 'Парный тренировочный прототип для отработки ошибки распознавания ЖЭС.',
  },
  patient: {
    ageYears: 68,
    sex: 'male',
    complaint: 'Учащённое неровное сердцебиение и давящая тяжесть за грудиной при нагрузке.',
    history: 'ИБС; записана ЭКГ с 10-секундной полосой ритма II.',
    symptomOnsetMinutesAgo: 35,
    bloodPressure: { systolic: 138, diastolic: 86 },
    heartRate: 86,
  },
  steps: [
    {
      id: 'pvc-b-strip',
      title: 'Контрольный пример · оценка внеочередного комплекса',
      kind: 'ecg',
      profileId: 'nstemi_antlat',
      rhythmDisorder: 'pvc',
      dominance: 'right',
      timeline: 0.35,
      reperfused: false,
      heartRate: 86,
      hideIntervalsUntilAnswered: true,
      focusRhythmStrip: true,
      question: {
        id: 'pvc-b-diagnosis',
        prompt: 'Найдите на полосе ритма II преждевременное сокращение. Что это за феномен на фоне депрессии ST?',
        choices: [
          { id: 'pvc', text: 'Желудочковая экстрасистола: ранний широкий комплекс без зубца P с компенсаторной паузой' },
          { id: 'wenckebach', text: 'Пауза из-за постепенного удлинения PR (Мобитц I)' },
          { id: 'artifact', text: 'Базовый дрейф изолинии без внеочередного комплекса' },
        ],
        acceptedChoiceIds: ['pvc'],
        skillTag: 'ventricular-ectopy',
        references: [openstaxRef, nsteRef],
        explanation:
          'Даже на фоне ишемической депрессии ST желудочковая экстрасистола легко выявляется по раннему появлению широкого (> 120 мс) изменённого QRS без предшествующего P и компенсаторной паузе после него.',
      },
    },
  ],
  debrief: {
    diagnosis: 'Желудочковая экстрасистолия (ЖЭС) на фоне ишемических сдвигов ST',
    explanation:
      'Регулярный анализ полосы ритма II (интервалы сцепления, поиск P перед ранним комплексом и ширина QRS) позволяет быстро выделять желудочковую эктопию при любой базовой ишемической картине.',
    references: [openstaxRef, nsteRef],
  },
};

export const RHYTHM_WORKSHOP_CASES: ClinicalCaseScenario[] = [
  RHYTHM_AV1_A,
  RHYTHM_WENCKEBACH_A,
  RHYTHM_PVC_A,
  RHYTHM_AV1_B,
  RHYTHM_WENCKEBACH_B,
  RHYTHM_PVC_B,
];
