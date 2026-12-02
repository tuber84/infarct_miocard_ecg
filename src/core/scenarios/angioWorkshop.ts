import type { ClinicalCaseScenario, SourceReference } from './types';

const stemiRef: SourceReference = {
  guidelineId: 'ru-stemi-2024',
  sections: ['§3.1.1'],
  scope: 'Ангиографическая визуализация инфаркт-связанной артерии и бифуркаций перед реваскуляризацией.',
};

const draftNote =
  'Синтетический практикум КАГ на 3D-модели коронарного русла. Перед публикацией требуется независимая врачебная рецензия.';

export const ANGIO_LMCA_SPIDER_CASE: ClinicalCaseScenario = {
  schemaVersion: 1,
  revision: 1,
  kind: 'clinical-case',
  category: 'angio-workshop',
  id: 'angio:lmca-overlap-001',
  title: 'Практикум КАГ №1 · Ствол ЛКА и «Паук»',
  learningObjectives: [
    'Сравнить два различных ракурса С-дуги на одной коронарограмме (разница углов ≥ 15°).',
    'Увидеть, как «паучья» проекция LAO Caudal (45°/30°) устраняет наложение устьев ПМЖВ (LAD) и ОВ (LCx).',
  ],
  references: [stemiRef],
  review: { status: 'draft', note: draftNote },
  patient: {
    ageYears: 64,
    sex: 'male',
    complaint: 'Выраженная загрудинная боль с одышкой и гипотонией.',
    history: 'Подозрение на поражение ствола ЛКА (LMCA) с депрессией ST и элевацией в aVR; диагностическая КАГ.',
    symptomOnsetMinutesAgo: 55,
    bloodPressure: { systolic: 92, diastolic: 60 },
    heartRate: 102,
  },
  steps: [
    {
      id: 'angio-lmca-twoview',
      title: 'Два ракурса · раскрытие бифуркации ствола ЛКА',
      kind: 'angiography',
      profileId: 'lmca',
      dominance: 'right',
      requireTwoViews: true,
      question: {
        id: 'angio-lmca-projection',
        prompt:
          'Введите контраст (ЛКА) в прямой или краниальной проекции, нажмите «Сохранить ракурс 1», переведите С-дугу минимум на 15° (например, LAO Caud «Паук») и повторите «Болюс». Какой ракурс лучше раскрывает карину ствола ЛКА (LMCA)?',
        choices: [
          { id: 'spider', text: 'LAO Caudal («Паук», LAO 45° / CAU 30°) — разводит устья ПМЖВ (LAD) и ОВ (LCx) без наложения' },
          { id: 'ap-only', text: 'Прямая проекция AP 0°/0° — полностью исключает наложение ветвей у бифуркации' },
          { id: 'lao-rca', text: 'Проекция LAO для ПКА лучше всех визуализирует бифуркацию левой коронарной артерии' },
        ],
        acceptedChoiceIds: ['spider'],
        skillTag: 'angio-overlap-lca',
        references: [stemiRef],
        explanation:
          'В прямой или чисто краниальных проекциях проксимальные отделы ПМЖВ (LAD) и ОВ (LCx) накладываются друг на друга у дистального края ствола ЛКА (LMCA). «Паучья» проекция LAO Caudal (LAO 45° / CAU 30°) открывает карину и устья обеих ветвей.',
      },
    },
    {
      id: 'angio-lmca-target',
      title: 'Локализация поражения у бифуркации',
      kind: 'angiography',
      profileId: 'lmca',
      dominance: 'right',
      targets: ['lmca', 'lad_prox', 'lcx'],
      question: {
        id: 'angio-lmca-spot',
        prompt: 'Используя выбранную оптимальную проекцию, укажите точку критического сужения на сосуде.',
        choices: [
          { id: 'lmca', text: 'Точка 1' },
          { id: 'lad_prox', text: 'Точка 2' },
          { id: 'lcx', text: 'Точка 3' },
        ],
        acceptedChoiceIds: ['lmca'],
        skillTag: 'angio-overlap-lca',
        references: [stemiRef],
        explanation:
          'Критическое поражение расположено в дистальном стволе ЛКА (LMCA) перед разделением на ПМЖВ (LAD) и ОВ (LCx).',
      },
    },
  ],
  debrief: {
    diagnosis: 'Поражение ствола ЛКА (LMCA) · оценка в «паучьей» проекции LAO Caudal',
    explanation:
      'Сохранение двух контрастированных ракурсов наглядно демонстрирует необходимость многопроекционной КАГ: переход из прямой/краниальной позиции в LAO Caudal снимает наложение устьев LAD и LCx.',
    references: [stemiRef],
  },
};

export const ANGIO_LAD_D1_CASE: ClinicalCaseScenario = {
  schemaVersion: 1,
  revision: 1,
  kind: 'clinical-case',
  category: 'angio-workshop',
  id: 'angio:lad-d1-overlap-002',
  title: 'Практикум КАГ №2 · ПМЖВ и диагональная ветвь',
  learningObjectives: [
    'Сравнить каудальную/прямую и краниальные проекции (LAO/RAO Cranial) для разведения ПМЖВ (LAD) и ДВ1 (D1).',
    'Определить окклюзию диагональной ветви при сохранном основном стволе ПМЖВ.',
  ],
  references: [stemiRef],
  review: { status: 'draft', note: draftNote },
  patient: {
    ageYears: 56,
    sex: 'female',
    complaint: 'Боль за грудиной и в левой половине грудной клетки длительностью 65 минут.',
    history: 'На ЭКГ изолированный подъём ST в I и aVL с депрессией в III; направлена на КАГ.',
    symptomOnsetMinutesAgo: 65,
    bloodPressure: { systolic: 126, diastolic: 78 },
    heartRate: 84,
  },
  steps: [
    {
      id: 'angio-d1-twoview',
      title: 'Два ракурса · отделение ДВ1 (D1) от ПМЖВ (LAD)',
      kind: 'angiography',
      profileId: 'd1',
      dominance: 'right',
      requireTwoViews: true,
      question: {
        id: 'angio-d1-projection',
        prompt:
          'Сохраните первый ракурс (например, AP или RAO Caud), затем смените угол на LAO Cranial или RAO Cranial и повторите «Болюс». Что дают краниальные проекции?',
        choices: [
          { id: 'cranial-separate', text: 'LAO / RAO Cranial разводят среднюю ПМЖВ (LAD) и угол отхождения диагональной ветви ДВ1 (D1) без наложения' },
          { id: 'caudal-only', text: 'Каудальные углы всегда лучше краниальных для средней трети ПМЖВ и ДВ1' },
          { id: 'no-diff', text: 'Угол наклона ЭОП не меняет взаимное наложение ПМЖВ и диагональных ветвей' },
        ],
        acceptedChoiceIds: ['cranial-separate'],
        skillTag: 'angio-overlap-lca',
        references: [stemiRef],
        explanation:
          'При каудальном и прямом взгляде диагональные ветви наслаиваются на ствол ПМЖВ (LAD). Краниальный наклон (LAO Cranial и RAO Cranial) распрямляет среднюю ПМЖВ и чётко отделяет устье ДВ1 (D1).',
      },
    },
    {
      id: 'angio-d1-target',
      title: 'Поиск обрыва контраста в диагональной ветви',
      kind: 'angiography',
      profileId: 'd1',
      dominance: 'right',
      targets: ['lad_prox', 'lad_mid', 'd1'],
      question: {
        id: 'angio-d1-spot',
        prompt: 'В краниальном ракурсе укажите точку окклюзии после контрастирования.',
        choices: [
          { id: 'lad_prox', text: 'Точка 1' },
          { id: 'lad_mid', text: 'Точка 2' },
          { id: 'd1', text: 'Точка 3' },
        ],
        acceptedChoiceIds: ['d1'],
        skillTag: 'angio-overlap-lca',
        references: [stemiRef],
        explanation:
          'Основной ствол ПМЖВ (LAD) заполняется контрастом до верхушки, а обрыв расположен непосредственно в устье/проксимальной части первой диагональной ветви ДВ1 (D1).',
      },
    },
  ],
  debrief: {
    diagnosis: 'Окклюзия первой диагональной ветви ДВ1 (D1) · краниальные проекции ЛКА',
    explanation:
      'Изолированная окклюзия диагональной ветви легко пропускается при наложении на ПМЖВ в неудачном ракурсе; пара LAO Cranial + RAO Cranial надёжно разделяет бифуркацию LAD–D1.',
    references: [stemiRef],
  },
};

export const ANGIO_RCA_CRUX_CASE: ClinicalCaseScenario = {
  schemaVersion: 1,
  revision: 1,
  kind: 'clinical-case',
  category: 'angio-workshop',
  id: 'angio:rca-crux-overlap-003',
  title: 'Практикум КАГ №3 · ПКА и развилка Crux',
  learningObjectives: [
    'Сочетать проекцию LAO (ПКА) с ортогональными RAO или LAO Cranial для оценки дистальной ПКА (RCA) и ЗМЖВ (PDA).',
    'Найти окклюзию ЗМЖВ (PDA) после исключения наложения у crux cordis.',
  ],
  references: [stemiRef],
  review: { status: 'draft', note: draftNote },
  patient: {
    ageYears: 60,
    sex: 'male',
    complaint: 'Боль в груди и эпигастрии сохраняется 70 минут.',
    history: 'Подозрение на нижнее поражение; выполняется селективная КАГ правой коронарной артерии.',
    symptomOnsetMinutesAgo: 70,
    bloodPressure: { systolic: 118, diastolic: 74 },
    heartRate: 64,
  },
  steps: [
    {
      id: 'angio-rca-twoview',
      title: 'Два ракурса · разведение ветвей у crux cordis',
      kind: 'angiography',
      profileId: 'pda',
      dominance: 'right',
      requireTwoViews: true,
      question: {
        id: 'angio-rca-projection',
        prompt:
          'Сохраните С-образную LAO (ПКА) как ракурс 1, затем переведите С-дугу в RAO (ПКА) или LAO Cranial (Crux) с новым болюсом. Зачем ПКА нужна вторая проекция?',
        choices: [
          { id: 'rao-or-cranial', text: 'LAO Cranial раскрывает развилку crux cordis (PDA/PLB), а RAO вытягивает ЗМЖВ (PDA) по длине без проекционного укорочения' },
          { id: 'lao-enough', text: 'Одной прямой LAO (ПКА) достаточно — она без укорочения выводит всю длину ЗМЖВ (PDA)' },
          { id: 'spider-for-rca', text: 'Для дистальных ветвей ПКА применяют исключительно бифуркацию ЛКА LAO Caudal' },
        ],
        acceptedChoiceIds: ['rao-or-cranial'],
        skillTag: 'angio-overlap-rca',
        references: [stemiRef],
        explanation:
          'В классической LAO хорошо видны устье, проксимальная и средняя трети ПКА (RCA), но развилка crux cordis и ЗМЖВ (PDA) смотрят «в торец» и сильно укорочены. Ортогональная RAO вытягивает ЗМЖВ вдоль борозды, а LAO Cranial раскрывает бифуркацию PDA и ЗБВ (PLB).',
      },
    },
    {
      id: 'angio-rca-target',
      title: 'Локализация окклюзии в терминальной ветви ПКА',
      kind: 'angiography',
      profileId: 'pda',
      dominance: 'right',
      targets: ['rca_prox', 'rca_dist', 'pda'],
      question: {
        id: 'angio-rca-spot',
        prompt: 'После оценки дистального русла ПКА укажите место обрыва контраста.',
        choices: [
          { id: 'rca_prox', text: 'Точка 1' },
          { id: 'rca_dist', text: 'Точка 2' },
          { id: 'pda', text: 'Точка 3' },
        ],
        acceptedChoiceIds: ['pda'],
        skillTag: 'angio-overlap-rca',
        references: [stemiRef],
        explanation:
          'Основной ствол ПКА (RCA) и заднебоковая ветвь ЗБВ (PLB) контрастируются, а обрыв находится у начала задней межжелудочковой ветви ЗМЖВ (PDA).',
      },
    },
  ],
  debrief: {
    diagnosis: 'Окклюзия ЗМЖВ (PDA) правой коронарной артерии · оценка crux cordis в RAO / LAO Cranial',
    explanation:
      'Использование двух ракурсов ПКА (LAO + RAO или LAO Cranial) позволяет не пропустить поражение развилки crux cordis и устья ЗМЖВ (PDA).',
    references: [stemiRef],
  },
};

export const ANGIO_WORKSHOP_CASES: ClinicalCaseScenario[] = [
  ANGIO_LMCA_SPIDER_CASE,
  ANGIO_LAD_D1_CASE,
  ANGIO_RCA_CRUX_CASE,
];
