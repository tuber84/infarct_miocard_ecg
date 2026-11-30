import * as THREE from 'three';
import type { Dominance } from '../core/types';
import { getHeartSegmentGeometry } from './heartSegmentGeometry';

export type CatheterTargetBasin = 'LCA' | 'RCA';

export interface OstiumPose {
  entryWorld: THREE.Vector3;
  axisWorld: THREE.Vector3;
}

export interface OstiaWorldMap {
  LCA: OstiumPose;
  RCA: OstiumPose;
}

/**
 * Вычисляет мировые координаты и направления входа (оси просвета) в устья ЛКА и ПКА
 * после центрирования и масштабирования 3D-модели сердца.
 */
export function computeOstiaWorld(
  dominance: Dominance,
  meshMap: Record<string, THREE.Mesh>
): OstiaWorldMap | null {
  const lmcaMesh = meshMap.LMCA;
  const rcaMesh = meshMap.RCA_prox;
  if (!lmcaMesh || !rcaMesh) return null;

  const geom = getHeartSegmentGeometry(dominance);

  const lmcaEntry = lmcaMesh.localToWorld(new THREE.Vector3(...geom.LMCA.entry));
  const lmcaEnd = lmcaMesh.localToWorld(new THREE.Vector3(...geom.LMCA.end));
  const lmcaAxis = lmcaEnd.clone().sub(lmcaEntry);
  if (lmcaAxis.lengthSq() < 1e-8) {
    lmcaAxis.set(0.4, -0.7, 0.5).normalize();
  } else {
    lmcaAxis.normalize();
  }

  const rcaEntry = rcaMesh.localToWorld(new THREE.Vector3(...geom.RCA_prox.entry));
  const rcaRefLocal = geom.RCA_prox.stenosisAxis?.[1] ?? geom.RCA_prox.end;
  const rcaRefWorld = rcaMesh.localToWorld(new THREE.Vector3(...rcaRefLocal));
  const rcaAxis = rcaRefWorld.clone().sub(rcaEntry);
  if (rcaAxis.lengthSq() < 1e-8) {
    rcaAxis.set(-0.7, -0.5, 0.4).normalize();
  } else {
    rcaAxis.normalize();
  }

  return {
    LCA: { entryWorld: lmcaEntry, axisWorld: lmcaAxis },
    RCA: { entryWorld: rcaEntry, axisWorld: rcaAxis },
  };
}

/**
 * Строит 3D-кривую диагностического катетера при правом трансрадиальном доступе (RRA):
 * правая подключичная артерия → плечеголовной ствол → восходящая аорта → корень аорты → устье ЛКА/ПКА.
 */
export function buildRadialCatheterCurve(
  ostia: OstiaWorldMap,
  targetBasin: CatheterTargetBasin
): THREE.CatmullRomCurve3 {
  const rootCenter = ostia.LCA.entryWorld.clone().lerp(ostia.RCA.entryWorld, 0.5);

  // Общий проксимальный ход при правом трансрадиальном доступе (RRA):
  // в системе координат пациента -X = право, +Y = голова, +Z = перед (грудина)
  // Проксимальная точка вынесена далеко за пределы поля зрения детектора во всех проекциях (включая CAU 30° / LAO 45°).
  const pSubclavianOuter = rootCenter.clone().add(new THREE.Vector3(-7.5, 6.5, 0.4));
  const pSubclavianTurn = rootCenter.clone().add(new THREE.Vector3(-1.85, 2.55, 0.05));
  const pBrachiocephalic = rootCenter.clone().add(new THREE.Vector3(-0.62, 1.65, 0.02));
  const pAscAortaUpper = rootCenter.clone().add(new THREE.Vector3(-0.22, 0.98, 0.06));
  const pAscAortaMid = rootCenter.clone().add(new THREE.Vector3(-0.08, 0.48, 0.06));

  if (targetBasin === 'LCA') {
    const { entryWorld, axisWorld } = ostia.LCA;
    // Катетер JL3.5 при правом трансрадиальном доступе (RRA):
    // горизонтальный заход из правой подключичной артерии → спуск по плечеголовному стволу
    // → мягкий медиальный изгиб в верхней восходящей аорте → упор вторичной кривизны в правую
    // стенку восходящей аорты → плавная нижняя дуга над синусом → вход в устье ЛКА.
    const pSubclavianOuterLca = rootCenter.clone().add(new THREE.Vector3(-7.5, 2.55, 0.25));
    const pSubclavianTurnLca = rootCenter.clone().add(new THREE.Vector3(-1.45, 2.02, 0.05));
    const pBrachiocephalicLca = rootCenter.clone().add(new THREE.Vector3(-0.28, 1.55, 0.02));
    const pAscAortaMedial = rootCenter.clone().add(new THREE.Vector3(-0.05, 1.05, 0.04));
    const pAscAortaBackup = rootCenter.clone().add(new THREE.Vector3(-0.42, 0.44, 0.08));
    const pRootSweep = rootCenter.clone().add(new THREE.Vector3(-0.14, -0.02, 0.08));
    const pPreOstium = entryWorld
      .clone()
      .addScaledVector(axisWorld, -0.20)
      .add(new THREE.Vector3(0, -0.04, 0));
    const pOstium = entryWorld.clone();
    const pTip = entryWorld.clone().addScaledVector(axisWorld, 0.075);

    return new THREE.CatmullRomCurve3(
      [
        pSubclavianOuterLca,
        pSubclavianTurnLca,
        pBrachiocephalicLca,
        pAscAortaMedial,
        pAscAortaBackup,
        pRootSweep,
        pPreOstium,
        pOstium,
        pTip,
      ],
      false,
      'centripetal'
    );
  }

  // targetBasin === 'RCA' — катетер типа JR4 / TIG в правый коронарный синус
  const { entryWorld, axisWorld } = ostia.RCA;
  const pPreCurve = rootCenter.clone().add(new THREE.Vector3(0.06, 0.26, 0.02));
  const pPreOstium = entryWorld
    .clone()
    .addScaledVector(axisWorld, -0.22)
    .add(new THREE.Vector3(0, 0.02, 0));
  const pOstium = entryWorld.clone();
  const pTip = entryWorld.clone().addScaledVector(axisWorld, 0.08);

  return new THREE.CatmullRomCurve3(
    [
      pSubclavianOuter,
      pSubclavianTurn,
      pBrachiocephalic,
      pAscAortaUpper,
      pAscAortaMid,
      pPreCurve,
      pPreOstium,
      pOstium,
      pTip,
    ],
    false,
    'centripetal'
  );
}

/**
 * Разделяет кривую на основной ствол катетера и дистальный рентгеноконтрастный кончик.
 */
export function buildRadialCatheterGeometries(
  ostia: OstiaWorldMap,
  targetBasin: CatheterTargetBasin
): { shaftGeometry: THREE.TubeGeometry; tipGeometry: THREE.TubeGeometry } {
  const fullCurve = buildRadialCatheterCurve(ostia, targetBasin);

  const shaftPoints: THREE.Vector3[] = [];
  const shaftSteps = 120;
  const splitU = 0.977;
  for (let i = 0; i <= shaftSteps; i++) {
    shaftPoints.push(fullCurve.getPointAt((i / shaftSteps) * splitU));
  }
  const shaftCurve = new THREE.CatmullRomCurve3(shaftPoints, false, 'centripetal');

  const tipPoints: THREE.Vector3[] = [];
  const tipSteps = 16;
  for (let i = 0; i <= tipSteps; i++) {
    const u = splitU - 0.002 + (i / tipSteps) * (1 - splitU + 0.002);
    tipPoints.push(fullCurve.getPointAt(Math.min(1, u)));
  }
  const tipCurve = new THREE.CatmullRomCurve3(tipPoints, false, 'centripetal');

  return {
    shaftGeometry: new THREE.TubeGeometry(shaftCurve, 130, 0.017, 10, false),
    tipGeometry: new THREE.TubeGeometry(tipCurve, 18, 0.016, 10, false),
  };
}
