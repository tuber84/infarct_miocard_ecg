import { LeadId } from '../types';

type ElectrodeId =
  | 'RA'
  | 'LA'
  | 'LL'
  | 'V1'
  | 'V2'
  | 'V3'
  | 'V4'
  | 'V5'
  | 'V6'
  | 'V3R'
  | 'V4R'
  | 'V7'
  | 'V8'
  | 'V9';

const ELECTRODE_INDEX: Record<ElectrodeId, number> = {
  RA: 1,
  LA: 2,
  LL: 3,
  V1: 4,
  V2: 5,
  V3: 6,
  V4: 7,
  V5: 8,
  V6: 9,
  V3R: 10,
  V4R: 11,
  V7: 12,
  V8: 13,
  V9: 14,
};

function isLimbElectrode(e: ElectrodeId): boolean {
  return e === 'RA' || e === 'LA' || e === 'LL';
}

/**
 * Детерминированный целочисленный хэш, возвращающий число в [0, 1).
 */
function hash01(n: number, seed: number): number {
  let x = (n | 0) ^ Math.imul(seed | 0, 0x9e3779b1);
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

/**
 * Гладкий value-noise с кубической интерполяцией Catmull-Rom (диапазон ≈ -1..1).
 */
function smoothNoise(t: number, rateHz: number, seed: number): number {
  const x = t * rateHz;
  const i = Math.floor(x);
  const u = x - i;
  const u2 = u * u;
  const u3 = u2 * u;

  const p0 = hash01(i - 1, seed) * 2 - 1;
  const p1 = hash01(i, seed) * 2 - 1;
  const p2 = hash01(i + 1, seed) * 2 - 1;
  const p3 = hash01(i + 2, seed) * 2 - 1;

  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * u +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * u2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * u3)
  );
}

function electrodeSeed(e: ElectrodeId, globalSeed: number): number {
  return ((globalSeed | 0) * 31 + ELECTRODE_INDEX[e] * 97) | 0;
}

/**
 * Реалистичный шум отдельного электрода (в мВ) как детерминированная функция времени.
 */
function sampleElectrodeNoiseMv(e: ElectrodeId, t: number, globalSeed: number): number {
  const s = electrodeSeed(e, globalSeed);
  const limb = isLimbElectrode(e);

  // 1. Дыхательный дрейф (~15 дыханий/мин, общая слегка нерегулярная фаза)
  const respPhase = 2 * Math.PI * 0.25 * t + 1.5 * smoothNoise(t, 0.05, (globalSeed | 0) + 17);
  const respBaseAmp = limb ? 0.02 : 0.05;
  const respAmp = respBaseAmp * (0.7 + 0.6 * hash01(1, s));
  const respDrift = respAmp * Math.sin(respPhase + hash01(2, s) * 0.6);

  // 2. Медленный блуждающий дрейф изолинии (пот, движение кабеля)
  const wander = 0.035 * smoothNoise(t, 0.15, s + 1);

  // 3. Мышечный тремор (ЭМГ): вспышки напряжения мышц, более выражен на конечностях
  const emgMod = Math.max(0, smoothNoise(t, 0.35, s + 3));
  const emgEnv = (0.004 + 0.035 * emgMod * emgMod) * (limb ? 1.0 : 0.5);
  const emg = smoothNoise(t, 180, s + 2) * emgEnv;

  // 4. Сетевая наводка 50 Гц (стандарт РФ) с плавающей огибающей
  const acAmp = 0.006 + 0.006 * (0.5 + 0.5 * smoothNoise(t, 0.2, s + 4));
  const acPhase = hash01(3, s) * 2 * Math.PI;
  const ac50 = acAmp * Math.sin(2 * Math.PI * 50 * t + acPhase);

  // 5. Эпизодическое смещение / нестабильный контакт электрода в 4-секундных окнах
  let shiftJump = 0;
  const windowSec = 4;
  const curWin = Math.floor(t / windowSec);
  const prob = limb ? 0.07 : 0.10;
  for (let w = curWin - 1; w <= curWin; w++) {
    if (hash01(w, s + 5) < prob) {
      const t0 = w * windowSec + hash01(w * 3 + 1, s + 6) * windowSec;
      const dt = t - t0;
      if (dt > 0) {
        const sign = hash01(w * 3 + 2, s + 6) < 0.5 ? -1 : 1;
        const amp = sign * (0.10 + 0.18 * hash01(w * 5 + 3, s + 7));
        const tau = 0.3 + 0.4 * hash01(w * 5 + 4, s + 7);
        const rise = 0.01;
        if (dt < rise) {
          shiftJump += amp * (dt / rise);
        } else {
          shiftJump += amp * Math.exp(-(dt - rise) / tau);
        }
      }
    }
  }

  return respDrift + wander + emg + ac50 + shiftJump;
}

/**
 * Артефакт отведения (в мВ), собранный из электродных потенциалов
 * по законам Эйнтховена, Гольдбергера и центральной терминали Вильсона.
 */
export function sampleArtifactMv(leadId: LeadId, absTimeSec: number, seed = 0): number {
  const n = (e: ElectrodeId) => sampleElectrodeNoiseMv(e, absTimeSec, seed);

  switch (leadId) {
    case 'I':
      return n('LA') - n('RA');
    case 'II':
      return n('LL') - n('RA');
    case 'III':
      return n('LL') - n('LA');
    case 'aVR':
      return n('RA') - 0.5 * (n('LA') + n('LL'));
    case 'aVL':
      return n('LA') - 0.5 * (n('RA') + n('LL'));
    case 'aVF':
      return n('LL') - 0.5 * (n('RA') + n('LA'));
    case 'V1':
    case 'V2':
    case 'V3':
    case 'V4':
    case 'V5':
    case 'V6':
    case 'V3R':
    case 'V4R':
    case 'V7':
    case 'V8':
    case 'V9': {
      const wct = (n('RA') + n('LA') + n('LL')) / 3;
      return n(leadId) - wct;
    }
    default: {
      const _exhaustive: never = leadId;
      return _exhaustive;
    }
  }
}
