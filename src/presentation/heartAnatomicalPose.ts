import { Euler, Group, MathUtils, Matrix4, Vector3 } from 'three';

/**
 * Исходные модели сердца (heart_segmented.glb и heart_artery_left_type.glb) экспортированы
 * в «вертикальной» модельной позе (ось база→верхушка ~65–70° вниз), из-за чего верхушка висит
 * почти отвесно вниз ниже грудины, сердечная вырезка левого лёгкого пустует, а в проекции
 * «Паук» (LAO 45° · CAU 30°) ствол ЛКА (LMCA) проецируется сверху вниз вместо хода снизу вверх.
 *
 * Поворот вокруг корня аорты и небольшой подъём укладывают сердце в истинное анатомическое
 * положение в среднем средостении (КТ-ориентация пациента на столе):
 * - наклон длинной оси ЛЖ влево (~42° к горизонтали, КТИ ~49%, 2/3 слева и 1/3 справа от срединной линии),
 * - наклон верхушки кпереди (к 5-му межреберью позади грудины, без пересечения рёбер и грудины),
 * - аксиальный разворот ПЖ кпереди и ЛЖ/ОВ кзади-влево.
 */
export const HEART_ANATOMICAL_PIVOT = new Vector3(0.025, 0.68, 0.06);

export const HEART_ANATOMICAL_EULER = new Euler(
  MathUtils.degToRad(-20),
  MathUtils.degToRad(8),
  MathUtils.degToRad(14),
  'XYZ'
);

export const HEART_ANATOMICAL_SHIFT = new Vector3(-0.005, 0.018, -0.006);

export function createAnatomicalHeartPoseGroup(...scenes: Group[]): Group {
  const poseGroup = new Group();
  poseGroup.name = 'heart_anatomical_pose';

  const pivotNeg = new Matrix4().makeTranslation(
    -HEART_ANATOMICAL_PIVOT.x,
    -HEART_ANATOMICAL_PIVOT.y,
    -HEART_ANATOMICAL_PIVOT.z
  );
  const rotMat = new Matrix4().makeRotationFromEuler(HEART_ANATOMICAL_EULER);
  const pivotBackAndShift = new Matrix4().makeTranslation(
    HEART_ANATOMICAL_PIVOT.x + HEART_ANATOMICAL_SHIFT.x,
    HEART_ANATOMICAL_PIVOT.y + HEART_ANATOMICAL_SHIFT.y,
    HEART_ANATOMICAL_PIVOT.z + HEART_ANATOMICAL_SHIFT.z
  );

  const poseMatrix = new Matrix4()
    .multiplyMatrices(pivotBackAndShift, rotMat)
    .multiply(pivotNeg);

  poseMatrix.decompose(poseGroup.position, poseGroup.quaternion, poseGroup.scale);
  poseGroup.add(...scenes);
  poseGroup.updateMatrixWorld(true);
  return poseGroup;
}
