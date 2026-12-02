/** Публичный интерфейс ядра. Доступен в Node.js и в оболочках приложения. */
export * from './types';
export * from './ecg/ecgEngine';
export * from './ecg/artifacts';
export * from './ecg/localizer';
export * from './content/coronaryCases';
export * from './content/clinicalGuidelines';
export * from './scenarios/types';
export * from './scenarios/catalog';
export * from './scenarios/validate';
export * from './scenarios/firstCase';
export * from './scenarios/posteriorCase';
export * from './scenarios/dutyCases';
export * from './scenarios/qrsWorkshop';
export * from './scenarios/rhythmWorkshop';
export * from './scenarios/angioWorkshop';
export * from './scenarios/repetition';
export * from './scenarios/training';
