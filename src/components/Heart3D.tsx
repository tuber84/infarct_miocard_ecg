import {
  ARTERY_SEGMENTS,
  affectedArterySegments,
  getCollateralDonorSystem,
  isLeftCoronarySegment,
  RENTROP_DESCRIPTIONS,
  type RentropGrade,
  segmentContrastDistance,
  segmentRetrogradeDistance,
  type ArterySegment,
} from '../presentation/segmentedHeart';
import { getHeartSegmentGeometry } from '../presentation/heartSegmentGeometry';
import { getHeartLandmarks } from '../presentation/heartLandmarks';
import { ARTERY_LABELS } from '../presentation/arteryLabels';
import { createDiaphragmGeometry } from '../presentation/diaphragm';
import { createAnatomicalHeartPoseGroup } from '../presentation/heartAnatomicalPose';
import { createFluoroMaterial } from '../presentation/fluoroscopy';
import { createStenosedLumen, getProximalRcaDistalMask, getStenosisAxis } from '../presentation/coronaryStenosis';
import { createCoronaryStump } from '../presentation/coronaryStump';
import {
  buildRadialCatheterGeometries,
  computeOstiaWorld,
  type CatheterTargetBasin,
  type OstiaWorldMap,
} from '../presentation/radialCatheter';
import React, {
  Component,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Html, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import {
  Activity,
  BookOpen,
  Camera,
  ChevronDown,
  ChevronUp,
  Columns2,
  Compass,
  Crosshair,
  Eye,
  EyeOff,
  Maximize2,
  Minimize2,
  Play,
  Radiation,
  RotateCcw,
  SlidersHorizontal,
  Table2,
  X,
} from 'lucide-react';
import {
  ANGIO_PROJECTIONS,
  AngioProjection,
  AngioProjectionId,
  AngioSystem,
  getOptimalProjectionForCase,
  PROJECTION_COMPARE_TABLES,
  PROJECTION_MAP,
} from '../data/angiographyProjections';
import {
  CASE_ORDER,
  CORONARY_CASES,
  resolveCaseForDominance,
} from '../core/content/coronaryCases';
import { computeStageModifiers } from '../core/ecg/ecgEngine';
import { getAtlasScenario } from '../core/scenarios/catalog';
import {
  CaseId,
  Dominance,
  EcgRenderOptions,
  LeadId,
  LeadShiftProfile,
  LesionType,
  StageModifiers,
  SyndromeCategory,
} from '../core/types';
import type { TrainingAngiographyView } from '../core/scenarios/types';
import {
  CHIP_LABELS,
  MIMIC_CASES,
  NSTEMI_CASES,
  STEMI_CASES,
} from '../presentation/atlasCaseGroups';
import {
  CArmAngles,
  cArmAnglesToPosition,
  findNearestProjection,
  formatCArmAngles,
  positionToCArmAngles,
} from '../utils/cArmMath';
import { useViewportLayout } from '../utils/viewportLayout';
import { CArmDiagram } from './CArmDiagram';
import { AngioEcgOverlay } from './AngioEcgOverlay';
import { TimelineBar } from './TimelineBar';

interface SavedAngioReference {
  imageDataUrl: string;
  angles: CArmAngles;
  anglesText: string;
  projectionLabel: string | null;
  system: AngioSystem;
  basinLabel: string;
  caseId: CaseId;
  caseTitle: string;
}

export interface MobileCaseControls {
  shortCaseLabel: string;
  activeCaseId: CaseId;
  effectiveCaseId: CaseId;
  manualMode: boolean;
  dominance: Dominance;
  onSelectCase: (id: CaseId) => void;
  onResetManual: () => void;
  onChangeDominance: (dom: Dominance) => void;
  timeline: number;
  onChangeTimeline: (val: number) => void;
  reperfused: boolean;
  onToggleReperfused: () => void;
  isPathological: boolean;
  category: SyndromeCategory;
  lesionType: LesionType;
  settingsButton?: React.ReactNode;
}

export interface HeartEcgContext {
  leadProfiles: Partial<Record<LeadId, LeadShiftProfile>>;
  stageMods: StageModifiers;
  heartRate: number;
  options: EcgRenderOptions;
  preferredLead?: LeadId;
}

interface Heart3DProps {
  activeCaseId: CaseId;
  onSelectCase: (id: CaseId) => void;
  timeline: number;
  reperfused: boolean;
  dominance: Dominance;
  isDark?: boolean;
  ecgContext?: HeartEcgContext;
  externalViewMode?: ViewMode;
  onRequestViewMode?: (mode: ViewMode) => void;
  embeddedSidebar?: boolean;
  externalVisible?: boolean;
  fillContainer?: boolean;
  mobileCaseControls?: MobileCaseControls;
  exercise?: {
    targets?: readonly CaseId[];
    selected?: CaseId;
    revealed: boolean;
    recordedView?: TrainingAngiographyView;
    onAcquire?: (view: TrainingAngiographyView | undefined) => void;
    requireTwoViews?: boolean;
    referenceView?: TrainingAngiographyView;
    onSaveReference?: (view: TrainingAngiographyView) => void;
  };
}

type ViewMode = 'anatomy' | 'angio';
type LabelMode = 'active' | 'off' | 'all';

const INITIAL_CAMERA_POS = cArmAnglesToPosition(0, 0, 5.2);
const ZERO_VEC = new THREE.Vector3(0, 0, 0);
const UP_AXIS = new THREE.Vector3(0, 1, 0);
const MAX_PAN_RADIUS = 2.1;
const BADGE_SCALE_STYLE: React.CSSProperties = {
  transformOrigin: '0 50%',
  willChange: 'transform',
};

const ARTERY_NAMES: readonly string[] = ARTERY_SEGMENTS;
const ANGIO_CONTRAST_GRAY = 0.012;
const stenosisPoints = CASE_ORDER.filter(id => {
  const landmark = getHeartLandmarks('right')[id];
  return landmark && !landmark.replacesBaseMarker;
});

interface LandmarkWorldPos {
  caseId: CaseId;
  worldPos: THREE.Vector3;
  quaternion: THREE.Quaternion;
  stenosisPos?: THREE.Vector3;
  stenosisRotation?: THREE.Quaternion;
  stumpPos?: THREE.Vector3;
}

class CanvasErrorBoundary extends Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error.message };
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="flex h-full w-full flex-col items-center justify-center rounded-xl bg-slate-900 p-6 text-center text-slate-200">
          <p className="text-sm font-semibold text-red-400">
            Не удалось инициализировать 3D-рендер WebGL
          </p>
          <p className="mt-1 text-xs text-slate-400">{this.state.message}</p>
        </div>
      );
    }
    return this.props.children;
  }
}

function VisibilityInvalidator({ isVisible }: { isVisible: boolean }) {
  const { gl, size, setSize, invalidate } = useThree();
  const syncCanvasSize = useCallback(() => {
    const host = gl.domElement.parentElement?.parentElement;
    const w = host?.clientWidth ?? 0;
    const h = host?.clientHeight ?? 0;
    if (w > 0 && h > 0 && (Math.abs(size.width - w) > 1 || Math.abs(size.height - h) > 1)) {
      setSize(w, h);
    }
  }, [gl, size.width, size.height, setSize]);

  useEffect(() => {
    if (isVisible) {
      syncCanvasSize();
      invalidate();
    }
  }, [isVisible, syncCanvasSize, invalidate]);

  useFrame(() => {
    if (isVisible) {
      syncCanvasSize();
    }
  });

  return null;
}

function SnapshotBridge({
  captureRef,
}: {
  captureRef: React.MutableRefObject<(() => string | null) | null>;
}) {
  const { gl, scene, camera } = useThree();
  useEffect(() => {
    captureRef.current = () => {
      try {
        gl.render(scene, camera);
        return gl.domElement.toDataURL('image/png');
      } catch {
        return null;
      }
    };
    return () => {
      captureRef.current = null;
    };
  }, [gl, scene, camera, captureRef]);
  return null;
}

interface ArteryLabelProps {
  worldPos: THREE.Vector3;
  text: string;
  className: string;
}

/**
 * 3D-подпись артерии с мягким ограниченным масштабированием по дистанции камеры (0.7×–1.25×).
 * Не использует distanceFactor из drei, чтобы подпись не раздувалась в 2–5× и не залипала при зуме в центр.
 */
const ArteryLabel: React.FC<ArteryLabelProps> = React.memo(({ worldPos, text, className }) => {
  const badgeRef = useRef<HTMLDivElement>(null);
  const lastScaleRef = useRef(-1);

  useFrame(({ camera }) => {
    const node = badgeRef.current;
    if (!node) return;
    const dist = camera.position.distanceTo(worldPos);
    const raw = 1 - 0.42 * Math.log(Math.max(1.2, dist) / 3.7);
    const nextScale = Math.max(0.7, Math.min(1.25, raw));
    if (Math.abs(nextScale - lastScaleRef.current) > 0.004 || !node.style.transform) {
      lastScaleRef.current = nextScale;
      node.style.transform = `scale(${nextScale.toFixed(3)})`;
    }
  });

  return (
    <Html zIndexRange={[10, 0]} style={{ pointerEvents: 'none' }}>
      <div className="translate-x-2.5 -translate-y-1/2">
        <div ref={badgeRef} style={BADGE_SCALE_STYLE} className={className}>
          {text}
        </div>
      </div>
    </Html>
  );
});

interface CameraRigProps {
  targetAngles: CArmAngles;
  commandNonce: number;
  recenterNonce: number;
  instantMove: boolean;
  controlsRef: React.RefObject<OrbitControlsImpl | null>;
  onAnglesLiveChange: (angles: CArmAngles) => void;
  viewMode: ViewMode;
}

function CameraRig({
  targetAngles,
  commandNonce,
  recenterNonce,
  instantMove,
  controlsRef,
  onAnglesLiveChange,
  viewMode,
}: CameraRigProps) {
  const { camera, scene, invalidate } = useThree();
  const targetVecRef = useRef(
    new THREE.Vector3(...cArmAnglesToPosition(targetAngles.laoDeg, targetAngles.cranDeg, 4.4))
  );
  const targetLookAtRef = useRef(new THREE.Vector3(0, 0, 0));
  const offsetVecRef = useRef(new THREE.Vector3());
  const panClampDeltaRef = useRef(new THREE.Vector3());
  const recenterNonceRef = useRef(0);
  const animatingRef = useRef(false);
  const lastReportedRef = useRef<CArmAngles>({ laoDeg: 999, cranDeg: 999 });
  const onAnglesLiveChangeRef = useRef(onAnglesLiveChange);
  onAnglesLiveChangeRef.current = onAnglesLiveChange;

  useEffect(() => {
    scene.background = viewMode === 'angio' ? new THREE.Color('#cecece') : null;
    invalidate();
  }, [viewMode, scene, invalidate]);

  useEffect(() => {
    const ctrl = controlsRef.current;
    const curTarget = ctrl ? ctrl.target : ZERO_VEC;
    const distToTarget = camera.position.distanceTo(curTarget);
    const currentRadius = Math.max(2.2, Math.min(7.4, distToTarget || 4.4));
    const [ox, oy, oz] = cArmAnglesToPosition(
      targetAngles.laoDeg,
      targetAngles.cranDeg,
      currentRadius
    );

    if (instantMove) {
      targetLookAtRef.current.copy(curTarget);
      targetVecRef.current.set(curTarget.x + ox, curTarget.y + oy, curTarget.z + oz);
      camera.position.copy(targetVecRef.current);
      if (ctrl) {
        ctrl.update();
      }
      animatingRef.current = false;
      invalidate();
    } else {
      // Пресеты проекций и «AP 0°» плавно возвращают сердце в центр (0,0,0)
      targetLookAtRef.current.copy(ZERO_VEC);
      targetVecRef.current.set(ox, oy, oz);
      animatingRef.current = true;
      invalidate();
    }
  }, [
    targetAngles.laoDeg,
    targetAngles.cranDeg,
    commandNonce,
    instantMove,
    camera,
    controlsRef,
    invalidate,
  ]);

  useEffect(() => {
    if (recenterNonce === 0 || recenterNonce === recenterNonceRef.current) return;
    recenterNonceRef.current = recenterNonce;
    const ctrl = controlsRef.current;
    const curTarget = ctrl ? ctrl.target : ZERO_VEC;
    offsetVecRef.current.copy(camera.position).sub(curTarget);
    targetLookAtRef.current.copy(ZERO_VEC);
    targetVecRef.current.copy(offsetVecRef.current);
    animatingRef.current = true;
    invalidate();
  }, [recenterNonce, camera, controlsRef, invalidate]);

  useEffect(() => {
    const ctrl = controlsRef.current;
    if (!ctrl) return;
    const handleStart = () => {
      animatingRef.current = false;
    };
    ctrl.addEventListener('start', handleStart);
    return () => {
      ctrl.removeEventListener('start', handleStart);
    };
  }, [controlsRef]);

  useFrame((_, delta) => {
    const ctrl = controlsRef.current;
    if (animatingRef.current) {
      const step = Math.min(1, delta * 6.5);
      camera.position.lerp(targetVecRef.current, step);
      if (ctrl) {
        ctrl.target.lerp(targetLookAtRef.current, step);
        ctrl.update();
      }
      const camDone = camera.position.distanceTo(targetVecRef.current) < 0.025;
      const targetDone = !ctrl || ctrl.target.distanceTo(targetLookAtRef.current) < 0.015;
      if (camDone && targetDone) {
        camera.position.copy(targetVecRef.current);
        if (ctrl) {
          ctrl.target.copy(targetLookAtRef.current);
          ctrl.update();
        }
        animatingRef.current = false;
      }
    }

    if (ctrl) {
      const panLen = ctrl.target.length();
      if (panLen > MAX_PAN_RADIUS) {
        panClampDeltaRef.current.copy(ctrl.target);
        ctrl.target.setLength(MAX_PAN_RADIUS);
        camera.position.add(ctrl.target).sub(panClampDeltaRef.current);
      }
    }

    const offset = offsetVecRef.current.copy(camera.position);
    if (ctrl) {
      offset.sub(ctrl.target);
    }
    const currentAngles = positionToCArmAngles(offset);
    const prev = lastReportedRef.current;
    if (
      currentAngles.laoDeg !== prev.laoDeg ||
      currentAngles.cranDeg !== prev.cranDeg ||
      Boolean(currentAngles.isPosterior) !== Boolean(prev.isPosterior)
    ) {
      lastReportedRef.current = currentAngles;
      onAnglesLiveChangeRef.current(currentAngles);
    }
  });

  return null;
}

interface HeartSceneProps extends Heart3DProps {
  lesionType: LesionType;
  viewMode: ViewMode;
  angioSystem: AngioSystem;
  showDistalGhost: boolean;
  bolusNonce: number;
  manualCineWave: number | null;
  labelMode: LabelMode;
  rentropGrade: RentropGrade;
  showFluoroLandmarks: boolean;
  showCatheter: boolean;
  onLoaded: () => void;
}

function disposeSceneResources(root: THREE.Object3D) {
  root.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      const mesh = child as THREE.Mesh;
      mesh.geometry.dispose();
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      materials.forEach((material) => material?.dispose());
      (mesh.userData.anatMat as THREE.Material | undefined)?.dispose();
      (mesh.userData.angioMat as THREE.Material | undefined)?.dispose();
    }
  });
}

function setupArteryMesh(mesh: THREE.Mesh, meshName: string, dominance: Dominance) {
  mesh.userData.baseColors = new Float32Array(mesh.geometry.attributes.color.array);
  const importedMaterials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  importedMaterials.forEach((material) => material.dispose());

  const anatMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.32,
    metalness: 0.08,
    transparent: false,
  });
  const angioMat = createFluoroMaterial('#ffffff', 1, { artery: true });

  const posAttr = mesh.geometry.attributes.position;
  const colors = new Float32Array(posAttr.count * 4).fill(1);
  mesh.geometry.setAttribute('color', new THREE.BufferAttribute(colors, 4));

  const dists = new Float32Array(posAttr.count);
  const retroDists = new Float32Array(posAttr.count);
  const inLcaFlags = new Uint8Array(posAttr.count);
  const isLcaMesh = isLeftCoronarySegment(meshName);

  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);
    dists[i] = segmentContrastDistance(
      meshName as ArterySegment,
      x,
      y,
      z,
      dominance
    );
    retroDists[i] = segmentRetrogradeDistance(
      meshName as ArterySegment,
      x,
      y,
      z,
      dominance
    );
    inLcaFlags[i] = isLcaMesh ? 1 : 0;
  }

  mesh.geometry.setAttribute('contrastDistance', new THREE.BufferAttribute(dists, 1));
  mesh.geometry.setAttribute('stumpDistance', new THREE.BufferAttribute(new Float32Array(posAttr.count), 1));
  if (meshName === 'RCA_prox') {
    mesh.userData.distalToProximalRcaLesion = getProximalRcaDistalMask(mesh.geometry, dominance);
  }
  mesh.userData.anatMat = anatMat;
  mesh.userData.angioMat = angioMat;
  mesh.material = anatMat;

  return { dists, retroDists, inLcaFlags };
}

function computeLandmarksForDominance(
  dominance: Dominance,
  meshMap: Record<string, THREE.Mesh>,
  sceneScale: number,
): LandmarkWorldPos[] {
  const landmarkDefs = getHeartLandmarks(dominance);
  const segmentGeom = getHeartSegmentGeometry(dominance);
  const computed: LandmarkWorldPos[] = [];

  const stumps = new Map<ArterySegment, THREE.Vector3>();
  for (const id of CASE_ORDER) {
    const landmark = landmarkDefs[id];
    if (!landmark) continue;
    const targetMesh = meshMap[landmark.mesh];
    if (!targetMesh) continue;

    const posAttr = targetMesh.geometry.attributes.position;
    const [tx, ty, tz] = landmark.localPos;
    let bestIdx = 0;
    let bestDistSq = Infinity;
    for (let i = 0; i < posAttr.count; i++) {
      const dx = posAttr.getX(i) - tx;
      const dy = posAttr.getY(i) - ty;
      const dz = posAttr.getZ(i) - tz;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestIdx = i;
      }
    }

    const localPt = new THREE.Vector3(
      posAttr.getX(bestIdx),
      posAttr.getY(bestIdx),
      posAttr.getZ(bestIdx)
    );
    const { lesionType: lesion, category } = CORONARY_CASES[id];
    if (category === 'stemi' && !stumps.has(landmark.mesh)) {
      const stump = createCoronaryStump(landmark.mesh, dominance, meshMap, sceneScale);
      if (stump) {
        targetMesh.geometry.setAttribute('stumpDistance', stump.cut);
        targetMesh.userData.stumpArrival = segmentContrastDistance(landmark.mesh, stump.center.x, stump.center.y, stump.center.z, dominance);
        stumps.set(landmark.mesh, targetMesh.localToWorld(stump.center));
      }
    }
    const axis = getStenosisAxis(dominance, landmark.mesh);
    const stenosisPos = axis && targetMesh.localToWorld(new THREE.Vector3(...axis[0]).lerp(new THREE.Vector3(...axis[1]), 0.5));
    const stenosisRotation = axis && stenosisPos && new THREE.Quaternion().setFromUnitVectors(UP_AXIS,
      targetMesh.localToWorld(new THREE.Vector3(...axis[1])).sub(stenosisPos).normalize());
    const worldPos = targetMesh.localToWorld(localPt.clone());

    const neighborLocal = localPt
      .clone()
      .add(new THREE.Vector3(...segmentGeom[landmark.mesh].tangent).multiplyScalar(0.01));
    const neighborWorld = targetMesh.localToWorld(neighborLocal);
    const tangent = neighborWorld.sub(worldPos).normalize();
    if (tangent.lengthSq() < 0.01) tangent.set(0, -1, 0);

    const quaternion = new THREE.Quaternion().setFromUnitVectors(UP_AXIS, tangent);

    computed.push({
      caseId: id,
      worldPos: (lesion === 'stenosis' || lesion === 'subocclusion') && stenosisPos ? stenosisPos : worldPos,
      quaternion: (lesion === 'stenosis' || lesion === 'subocclusion') && stenosisRotation ? stenosisRotation : quaternion,
      stenosisPos,
      stenosisRotation,
      stumpPos: category === 'stemi' && lesion === 'occlusion' ? stumps.get(landmark.mesh) : undefined,
    });
  }

  return computed;
}

function HeartSceneContent({
  activeCaseId,
  lesionType,
  exercise,
  onSelectCase,
  timeline,
  reperfused,
  dominance,
  viewMode,
  angioSystem,
  showDistalGhost,
  bolusNonce,
  manualCineWave,
  labelMode,
  rentropGrade,
  showFluoroLandmarks,
  showCatheter,
  onLoaded,
}: HeartSceneProps) {
  const [modelGroup, setModelGroup] = useState<THREE.Group | null>(null);
  const [fluoroGroup, setFluoroGroup] = useState<THREE.Group | null>(null);
  const [landmarksByDominance, setLandmarksByDominance] = useState<Record<Dominance, LandmarkWorldPos[]>>({
    right: [],
    left: [],
  });
  const [ostiaByDominance, setOstiaByDominance] = useState<Record<Dominance, OstiaWorldMap | null>>({
    right: null,
    left: null,
  });
  const [hoveredCase, setHoveredCase] = useState<CaseId | null>(null);
  const thrombusRef = useRef<THREE.Mesh>(null);
  const ringRef = useRef<THREE.Mesh>(null);
  const bodyMeshRef = useRef<THREE.Mesh | null>(null);
  const arteryMeshesByDominanceRef = useRef<Record<Dominance, Record<string, THREE.Mesh>>>({
    right: {},
    left: {},
  });
  const arteryDistByDominanceRef = useRef<Record<Dominance, Record<string, Float32Array>>>({
    right: {},
    left: {},
  });
  const arteryRetroDistByDominanceRef = useRef<Record<Dominance, Record<string, Float32Array>>>({
    right: {},
    left: {},
  });
  const arteryInLcaByDominanceRef = useRef<Record<Dominance, Record<string, Uint8Array>>>({
    right: {},
    left: {},
  });

  // Стабилизируем колбэк, чтобы загрузка GLB никогда не перезапускалась при ререндерах
  const onLoadedRef = useRef(onLoaded);
  onLoadedRef.current = onLoaded;

  const bolusProgressRef = useRef<number>(2.1);
  const bolusAnimatingRef = useRef<boolean>(false);

  // Загрузка сегментированных моделей сердца и ориентиров флюороскопии строго 1 раз
  useEffect(() => {
    let cancelled = false;
    let loadedWrapper: THREE.Group | null = null;
    let loadedFluoro: THREE.Group | null = null;

    const assetBase = import.meta.env.BASE_URL;
    const loader = new GLTFLoader();

    Promise.all([
      loader.loadAsync(`${assetBase}models/heart/heart_segmented.glb`),
      loader.loadAsync(`${assetBase}models/heart/heart_artery_left_type.glb`),
      loader.loadAsync(`${assetBase}models/heart/spine.glb`).catch((err) => {
        console.warn('Не удалось загрузить spine.glb:', err);
        return null;
      }),
      loader.loadAsync(`${assetBase}models/heart/lungs.glb`).catch((err) => {
        console.warn('Не удалось загрузить lungs.glb:', err);
        return null;
      }),
    ])
      .then(([rightGltf, leftGltf, spineGltf, lungsGltf]) => {
        const rightScene = rightGltf.scene;
        const leftScene = leftGltf.scene;

        if (cancelled) {
          disposeSceneResources(rightScene);
          disposeSceneResources(leftScene);
          if (spineGltf?.scene) disposeSceneResources(spineGltf.scene);
          if (lungsGltf?.scene) disposeSceneResources(lungsGltf.scene);
          return;
        }

        const rightMeshes: Record<string, THREE.Mesh> = {};
        const rightDists: Record<string, Float32Array> = {};
        const rightRetroDists: Record<string, Float32Array> = {};
        const rightInLca: Record<string, Uint8Array> = {};
        let bodyMesh: THREE.Mesh | null = null;

        rightScene.traverse((child) => {
          if ((child as THREE.Mesh).isMesh) {
            const mesh = child as THREE.Mesh;
            const meshName = mesh.name || mesh.parent?.name || '';
            mesh.name = meshName;

            if (ARTERY_NAMES.includes(meshName)) {
              rightMeshes[meshName] = mesh;
              const { dists, retroDists, inLcaFlags } = setupArteryMesh(mesh, meshName, 'right');
              rightDists[meshName] = dists;
              rightRetroDists[meshName] = retroDists;
              rightInLca[meshName] = inLcaFlags;
            } else {
              mesh.userData.baseColors = new Float32Array(mesh.geometry.attributes.color.array);
              const importedMaterials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
              importedMaterials.forEach((material) => material.dispose());
              const anatMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0 });
              const angioMat = createFluoroMaterial('#535353', 0.16);
              mesh.userData.anatMat = anatMat;
              mesh.userData.angioMat = angioMat;
              mesh.material = anatMat;
              bodyMesh = mesh;
            }
          }
        });

        const leftMeshes: Record<string, THREE.Mesh> = {};
        const leftDists: Record<string, Float32Array> = {};
        const leftRetroDists: Record<string, Float32Array> = {};
        const leftInLca: Record<string, Uint8Array> = {};

        leftScene.traverse((child) => {
          if ((child as THREE.Mesh).isMesh) {
            const mesh = child as THREE.Mesh;
            const meshName = mesh.name || mesh.parent?.name || '';
            mesh.name = meshName;

            if (ARTERY_NAMES.includes(meshName)) {
              leftMeshes[meshName] = mesh;
              const { dists, retroDists, inLcaFlags } = setupArteryMesh(mesh, meshName, 'left');
              leftDists[meshName] = dists;
              leftRetroDists[meshName] = retroDists;
              leftInLca[meshName] = inLcaFlags;
              mesh.visible = false;
            } else {
              mesh.visible = false;
            }
          }
        });

        // Укладываем модель сердца в истинное анатомическое положение в средостении (наклон оси ЛЖ ~42°, верхушка к 5-му межреберью).
        const heartPose = createAnatomicalHeartPoseGroup(rightScene);
        const coreBox = new THREE.Box3().setFromObject(heartPose, true);
        heartPose.add(leftScene);
        heartPose.updateMatrixWorld(true);

        const size = new THREE.Vector3();
        const center = new THREE.Vector3();
        coreBox.getSize(size);
        coreBox.getCenter(center);

        const maxDim = Math.max(size.x, size.y, size.z) || 1;
        const normScale = 3.15 / maxDim;
        const heartSurface = rightScene.getObjectByName('heart_body');
        const lungBounds = lungsGltf?.scene ? new THREE.Box3().setFromObject(lungsGltf.scene) : null;
        const fittedDiaphragm = heartSurface instanceof THREE.Mesh && lungBounds && !lungBounds.isEmpty()
          ? createDiaphragmGeometry(heartSurface, lungBounds)
          : null;

        // Нормализуем сердце и неподвижную грудную клетку в единой мировой системе координат.
        const wrapper = new THREE.Group();
        wrapper.scale.setScalar(normScale);
        wrapper.position.copy(center).multiplyScalar(-normScale);
        wrapper.add(heartPose);
        wrapper.updateMatrixWorld(true);

        const fluoro = new THREE.Group();
        const thorax = new THREE.Group();
        thorax.scale.copy(wrapper.scale);
        thorax.position.copy(wrapper.position);
        fluoro.add(thorax);

        if (spineGltf?.scene) {
          const spineScene = spineGltf.scene;
          spineScene.traverse((child) => {
            if ((child as THREE.Mesh).isMesh) {
              const mesh = child as THREE.Mesh;
              const importedMaterials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
              importedMaterials.forEach((material) => material.dispose());
              mesh.material = createFluoroMaterial('#474747', mesh.name === 'spine_spine_0' ? 0.18 : 0.11);
              mesh.renderOrder = -1;
            }
          });

          thorax.add(spineScene);
        }

        if (lungsGltf?.scene) {
          const lungsScene = lungsGltf.scene;
          lungsScene.traverse((child) => {
            if ((child as THREE.Mesh).isMesh) {
              const mesh = child as THREE.Mesh;
              const importedMaterials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
              importedMaterials.forEach((material) => material.dispose());
              mesh.geometry.computeBoundingBox();
              mesh.material = createFluoroMaterial('#ffffff', 0.62, {
                lungBounds: mesh.geometry.boundingBox ?? undefined,
              });
              mesh.renderOrder = -2;
            }
          });

          thorax.add(lungsScene);
        }

        const diaphragmGeom = fittedDiaphragm ?? new THREE.SphereGeometry(2.5, 28, 12, 0, Math.PI * 2, 0, Math.PI * 0.36);
        const diaphragmMaterial = createFluoroMaterial('#626262', 0.22);
        diaphragmMaterial.side = THREE.DoubleSide;
        const diaphragmMesh = new THREE.Mesh(diaphragmGeom, diaphragmMaterial);
        if (fittedDiaphragm) {
          thorax.add(diaphragmMesh);
        } else {
          diaphragmMesh.position.set(-0.22, -2.28, -0.15);
          diaphragmMesh.scale.set(1.05, 0.36, 0.85);
          fluoro.add(diaphragmMesh);
        }
        diaphragmMesh.renderOrder = -1;

        fluoro.updateMatrixWorld(true);

        const rightLandmarks = computeLandmarksForDominance('right', rightMeshes, normScale);
        const leftLandmarks = computeLandmarksForDominance('left', leftMeshes, normScale);
        const rightOstia = computeOstiaWorld('right', rightMeshes);
        const leftOstia = computeOstiaWorld('left', leftMeshes);

        loadedWrapper = wrapper;
        loadedFluoro = fluoro;
        bodyMeshRef.current = bodyMesh;
        arteryMeshesByDominanceRef.current = { right: rightMeshes, left: leftMeshes };
        arteryDistByDominanceRef.current = { right: rightDists, left: leftDists };
        arteryRetroDistByDominanceRef.current = { right: rightRetroDists, left: leftRetroDists };
        arteryInLcaByDominanceRef.current = { right: rightInLca, left: leftInLca };

        setLandmarksByDominance({ right: rightLandmarks, left: leftLandmarks });
        setOstiaByDominance({ right: rightOstia, left: leftOstia });
        setModelGroup(wrapper);
        setFluoroGroup(fluoro);
        onLoadedRef.current();
      })
      .catch((err) => {
        console.error('Ошибка загрузки GLB моделей сердца:', err);
      });

    return () => {
      cancelled = true;
      if (loadedWrapper) {
        disposeSceneResources(loadedWrapper);
      }
      if (loadedFluoro) {
        disposeSceneResources(loadedFluoro);
      }
    };
  }, []);

  // Переключение материалов и видимости слоёв при смене режима (Анатомия <-> КАГ) и доминирования
  useEffect(() => {
    if (!modelGroup) return;

    const bodyMesh = bodyMeshRef.current;
    if (bodyMesh) {
      const targetMat =
        viewMode === 'angio' ? bodyMesh.userData.angioMat : bodyMesh.userData.anatMat;
      if (targetMat && bodyMesh.material !== targetMat) {
        bodyMesh.material = targetMat;
      }
      bodyMesh.renderOrder = viewMode === 'angio' ? 1 : 0;
    }

    for (const dom of ['right', 'left'] as const) {
      const isVisibleDom = dom === dominance;
      const meshes = arteryMeshesByDominanceRef.current[dom];
      for (const artName of ARTERY_NAMES) {
        const mesh = meshes[artName];
        if (!mesh) continue;
        mesh.visible = isVisibleDom;
        if (isVisibleDom) {
          const targetMat =
            viewMode === 'angio' ? mesh.userData.angioMat : mesh.userData.anatMat;
          if (targetMat && mesh.material !== targetMat) {
            mesh.material = targetMat;
          }
          mesh.renderOrder = viewMode === 'angio' ? 5 : 0;
        }
      }
    }
  }, [modelGroup, viewMode, dominance]);

  const culprit = getHeartLandmarks(dominance)[activeCaseId]?.mesh;
  useLayoutEffect(() => {
    if (!modelGroup || viewMode !== 'angio' || reperfused || !culprit ||
        (lesionType !== 'stenosis' && lesionType !== 'subocclusion')) return;
    const axis = getStenosisAxis(dominance, culprit);
    const mesh = arteryMeshesByDominanceRef.current[dominance][culprit];
    if (!mesh || !axis) return;
    const original = mesh.geometry;
    const narrowed = createStenosedLumen(original, axis, lesionType);
    mesh.geometry = narrowed;
    return () => {
      mesh.geometry = original;
      narrowed.dispose();
    };
  }, [modelGroup, culprit, dominance, lesionType, reperfused, viewMode]);

  // Обновление вертексных цветов артерий
  const applyArteryColors = useCallback(
    (bolusWave: number) => {
      const meshes = arteryMeshesByDominanceRef.current[dominance];
      const distMap = arteryDistByDominanceRef.current[dominance];
      const retroMap = arteryRetroDistByDominanceRef.current[dominance];
      const inLcaMap = arteryInLcaByDominanceRef.current[dominance];
      const affected = affectedArterySegments(activeCaseId, dominance);
      const donorSystem = getCollateralDonorSystem(activeCaseId, dominance);
      const collateralsActive =
        viewMode === 'angio' &&
        rentropGrade > 0 &&
        lesionType === 'occlusion' &&
        !reperfused &&
        donorSystem !== null &&
        (angioSystem === 'BOTH' || angioSystem === donorSystem);

      const collateralParams =
        rentropGrade === 1
          ? { maxReach: 0.28, alpha: 0.26, delay: 0.72 }
          : rentropGrade === 2
            ? { maxReach: 0.64, alpha: 0.52, delay: 0.62 }
            : { maxReach: 1.0, alpha: 0.8, delay: 0.54 };

      for (const artName of ARTERY_NAMES) {
        const mesh = meshes[artName];
        if (!mesh) continue;
        const colAttr = mesh.geometry.attributes.color as THREE.BufferAttribute;
        const posAttr = mesh.geometry.attributes.position;
        const dists = distMap[artName];
        const retroDists = retroMap[artName];
        const inLcaFlags = inLcaMap[artName];
        const affectedSegment = affected.includes(artName as ArterySegment);
        const proximal = mesh.geometry.getAttribute('proximalToStenosis');
        const rcaDistal = artName === 'RCA_prox' ? mesh.userData.distalToProximalRcaLesion as Uint8Array : undefined;
        const inLca = (artName === 'PDA' || artName === 'PLB') ? dominance === 'left' : inLcaFlags[0] === 1;
        const selectedSystem = angioSystem === 'BOTH' || angioSystem === (inLca ? 'LCA' : 'RCA');
        const stumpArrival = mesh.userData.stumpArrival as number | undefined;
        const showStump = viewMode === 'angio' && !reperfused && lesionType === 'occlusion' &&
          CORONARY_CASES[activeCaseId].category === 'stemi' && artName === culprit && selectedSystem && stumpArrival !== undefined;
        const angioMat = mesh.userData.angioMat as THREE.ShaderMaterial;
        angioMat.uniforms.stumpOpacity.value = showStump ? (bolusWave >= stumpArrival ? 0.98 : 0.07) : -1;

        for (let i = 0; i < posAttr.count; i++) {

          const distal = affectedSegment && (rcaDistal ? rcaDistal[i] === 1 : !proximal?.getX(i));
          if (viewMode === 'anatomy') {
            if (!distal) {
              const base = mesh.userData.baseColors as Float32Array;
              colAttr.setXYZW(i, base[i * 3], base[i * 3 + 1], base[i * 3 + 2], 1);
            } else if (reperfused) {
              colAttr.setXYZW(i, 0.96, 0.28, 0.22, 1);
            } else if (lesionType === 'subocclusion') {
              colAttr.setXYZW(i, 0.58, 0.24, 0.18, 1);
            } else if (lesionType === 'stenosis') {
              colAttr.setXYZW(i, 0.74, 0.22, 0.2, 1);
            } else {
              colAttr.setXYZW(i, 0.32, 0.32, 0.32, 1);
            }
          } else {
            if (!selectedSystem && !(distal && collateralsActive)) {
              colAttr.setXYZW(i, 0.35, 0.38, 0.42, 0.03);
              continue;
            }

            const dNorm = dists ? dists[i] : 0;
            const flowSpeed =
              distal && !reperfused
                ? lesionType === 'subocclusion'
                  ? 0.65
                  : lesionType === 'stenosis'
                    ? 0.85
                    : 1.0
                : 1.0;
            const reachedByBolus = dNorm <= bolusWave * flowSpeed;

            if (distal && !reperfused) {
              if (reachedByBolus && (lesionType === 'stenosis' || lesionType === 'subocclusion')) {
                const opacity = lesionType === 'stenosis' ? 0.92 : 0.86;
                colAttr.setXYZW(i, ANGIO_CONTRAST_GRAY, ANGIO_CONTRAST_GRAY, ANGIO_CONTRAST_GRAY, opacity);
              } else if (lesionType === 'subocclusion') {
                colAttr.setXYZW(i, 0.22, 0.24, 0.28, showDistalGhost ? 0.14 : 0.05);
              } else if (lesionType === 'stenosis') {
                colAttr.setXYZW(i, 0.1, 0.12, 0.16, 0.08);
              } else if (collateralsActive) {
                const rDist = retroDists ? retroDists[i] : 1;
                const retroProgress = Math.max(0, (bolusWave - collateralParams.delay) * 0.85);
                if (rDist <= collateralParams.maxReach && rDist <= retroProgress) {
                  colAttr.setXYZW(i, 0.12, 0.15, 0.2, collateralParams.alpha);
                } else {
                  colAttr.setXYZW(i, 0.28, 0.3, 0.36, showDistalGhost ? 0.14 : 0.0);
                }
              } else {
                colAttr.setXYZW(i, 0.28, 0.3, 0.36, showDistalGhost ? 0.14 : 0.0);
              }
            } else if (!reachedByBolus) {
              colAttr.setXYZW(i, 0.32, 0.35, 0.4, 0.07);
            } else {
              colAttr.setXYZW(i, ANGIO_CONTRAST_GRAY, ANGIO_CONTRAST_GRAY, ANGIO_CONTRAST_GRAY, 0.98);
            }
          }
        }
        colAttr.needsUpdate = true;
      }
    },
    [activeCaseId, culprit, dominance, reperfused, lesionType, viewMode, angioSystem, showDistalGhost, rentropGrade]
  );

  useEffect(() => {
    if (bolusNonce === 0) return;
    bolusProgressRef.current = 0;
    bolusAnimatingRef.current = true;
  }, [bolusNonce]);

  // Ручная покадровая перемотка кинопетли
  useEffect(() => {
    if (manualCineWave === null || !modelGroup || viewMode !== 'angio') return;
    bolusAnimatingRef.current = false;
    bolusProgressRef.current = manualCineWave;
    applyArteryColors(manualCineWave);
  }, [manualCineWave, modelGroup, viewMode, applyArteryColors]);

  // Пересчёт цветов вне кадра; в useFrame допускается только короткая анимация болюса.
  const hasContrast = !exercise || Boolean(exercise.recordedView);
  useEffect(() => {
    if (!modelGroup) return;
    if (!hasContrast) {
      bolusAnimatingRef.current = false;
      applyArteryColors(-1);
      return;
    }
    applyArteryColors(bolusAnimatingRef.current ? bolusProgressRef.current : 2.1);
  }, [
    modelGroup,
    activeCaseId,
    timeline,
    reperfused,
    viewMode,
    dominance,
    rentropGrade,
    hasContrast,
    applyArteryColors,
  ]);

  useFrame(({ clock }, delta) => {
    const t = clock.getElapsedTime();
    if (thrombusRef.current) {
      const s = 1 + 0.16 * Math.sin(t * 4.5);
      thrombusRef.current.scale.set(s, s, s);
    }
    if (ringRef.current) {
      const pulse = (t * 1.1) % 1;
      const rs = 1 + pulse * 1.6;
      ringRef.current.scale.set(rs, rs, rs);
      const mat = ringRef.current.material as THREE.MeshBasicMaterial;
      mat.opacity = (1 - pulse) * 0.75;
    }

    if (bolusAnimatingRef.current && viewMode === 'angio' && modelGroup) {
      bolusProgressRef.current += delta * 0.65;
      applyArteryColors(bolusProgressRef.current);
      const maxWave = rentropGrade > 0 ? 1.95 : 1.15;
      if (bolusProgressRef.current >= maxWave) {
        bolusAnimatingRef.current = false;
        applyArteryColors(2.1);
      }
    }
  });

  const isCulpritInLca =
    !culprit ||
    isLeftCoronarySegment(culprit) ||
    ((activeCaseId === 'posterior' || activeCaseId === 'pda' || activeCaseId === 'nstemi_inf') &&
      dominance === 'left');

  const catheterBasin: CatheterTargetBasin =
    angioSystem === 'RCA'
      ? 'RCA'
      : angioSystem === 'LCA'
        ? 'LCA'
        : exercise && !exercise.revealed
          ? 'LCA'
          : isCulpritInLca
            ? 'LCA'
            : 'RCA';

  const activeOstia = ostiaByDominance[dominance];
  const catheterGeometries = useMemo(() => {
    if (viewMode !== 'angio' || !showCatheter || !activeOstia) return null;
    return buildRadialCatheterGeometries(activeOstia, catheterBasin);
  }, [viewMode, showCatheter, activeOstia, catheterBasin]);

  useEffect(() => {
    return () => {
      if (catheterGeometries) {
        catheterGeometries.shaftGeometry.dispose();
        catheterGeometries.tipGeometry.dispose();
      }
    };
  }, [catheterGeometries]);

  if (!modelGroup) return null;

  const landmarkDefs = getHeartLandmarks(dominance);
  const activeLandmarks = landmarksByDominance[dominance];
  const replacedBaseMarkerId = landmarkDefs[activeCaseId]?.replacesBaseMarker;

  return (
    <group>
      <primitive object={modelGroup} />

      {viewMode === 'angio' && showFluoroLandmarks && fluoroGroup && (
        <primitive object={fluoroGroup} />
      )}

      {viewMode === 'angio' && showCatheter && catheterGeometries && (
        <group>
          <mesh geometry={catheterGeometries.shaftGeometry} renderOrder={3}>
            <meshBasicMaterial color="#232936" transparent opacity={0.82} depthWrite={false} />
          </mesh>
          <mesh geometry={catheterGeometries.tipGeometry} renderOrder={3}>
            <meshBasicMaterial color="#090c12" transparent opacity={0.95} depthWrite={false} />
          </mesh>
        </group>
      )}

      {activeLandmarks.map((lm) => {
        const isActive = lm.caseId === activeCaseId;
        const isHovered = lm.caseId === hoveredCase;
        // Не дублируем маркеры, лежащие на том же участке сосуда, что и базовые STEMI-точки
        if (landmarkDefs[lm.caseId]?.replacesBaseMarker && !isActive) return null;
        if (replacedBaseMarkerId && lm.caseId === replacedBaseMarkerId && !isActive) return null;

        const isLmcaOrLad =
          isLeftCoronarySegment(landmarkDefs[lm.caseId]!.mesh) ||
          ((lm.caseId === 'posterior' || lm.caseId === 'pda' || lm.caseId === 'nstemi_inf') &&
            dominance === 'left');
        const visibleInAngio =
          angioSystem === 'BOTH' ||
          (angioSystem === 'LCA' && isLmcaOrLad) ||
          (angioSystem === 'RCA' && !isLmcaOrLad) ||
          isActive;

        if (viewMode === 'angio' && !visibleInAngio) return null;
        const showStump = viewMode === 'angio' && isActive && lesionType === 'occlusion' &&
          CORONARY_CASES[activeCaseId].category === 'stemi' && lm.stumpPos !== undefined;

        if (exercise) {
          const index = exercise.targets ? exercise.targets.indexOf(lm.caseId) : -1;
          if (index < 0 || (!exercise.revealed && !exercise.recordedView) ||
            (!exercise.revealed && angioSystem !== 'BOTH' && (angioSystem === 'LCA') !== isLmcaOrLad)) return null;
          const correct = exercise.revealed && isActive;
          const selected = exercise.selected === lm.caseId;
          if (exercise.revealed && !correct && !selected) return null;
          return (
            <Html key={lm.caseId} position={lm.stumpPos ?? lm.worldPos} center zIndexRange={[10, 0]}>
              <button
                type="button"
                disabled={exercise.revealed}
                aria-label={`Точка КАГ ${index + 1}`}
                aria-pressed={selected}
                onClick={() => onSelectCase(lm.caseId)}
                className="group flex h-11 w-11 items-center justify-center rounded-full focus:outline-none"
              >
                <span
                  className={`flex h-8 w-8 items-center justify-center rounded-full border-2 text-xs font-bold shadow-md transition-colors ${
                    correct ? 'border-emerald-300 bg-emerald-800 text-white' :
                    selected ? 'border-amber-300 bg-amber-800 text-white' :
                    'border-sky-200 bg-slate-900 text-sky-100 group-hover:bg-sky-700'
                  }`}
                >
                  {index + 1}
                </span>
              </button>
              {correct && <span className="absolute left-full top-1.5 ml-1 whitespace-nowrap rounded bg-emerald-950 px-2 py-1 text-xs font-semibold text-emerald-100">
                {ARTERY_LABELS[landmarkDefs[lm.caseId]!.mesh].shortRu} · TIMI 0
              </span>}
            </Html>
          );
        }

        const isNonOcclusive = lesionType === 'subocclusion' || lesionType === 'stenosis';
        const isNonOcclusiveActive = isActive && isNonOcclusive;
        const stenosisMap = viewMode === 'angio' && isNonOcclusive;
        const position = (showStump ? lm.stumpPos : stenosisMap ? lm.stenosisPos : undefined) ?? lm.worldPos;
        const showLumen = viewMode === 'angio' && isNonOcclusiveActive && !reperfused;
        const angioStatusSuffix =
          viewMode === 'angio' && isActive && !reperfused
            ? lesionType === 'occlusion'
              ? ' · TIMI 0'
              : lesionType === 'subocclusion'
                ? ' · TIMI 1–2'
                : ' · стеноз'
            : '';

        return (
          <group key={lm.caseId} position={position}>
            <mesh
              onClick={(e) => {
                e.stopPropagation();
                onSelectCase(lm.caseId);
              }}
              onPointerOver={(e) => {
                e.stopPropagation();
                document.body.style.cursor = 'pointer';
                setHoveredCase(lm.caseId);
              }}
              onPointerOut={() => {
                document.body.style.cursor = 'auto';
                setHoveredCase((prev) => (prev === lm.caseId ? null : prev));
              }}
            >
              <sphereGeometry
                args={[
                  viewMode === 'angio'
                    ? isActive
                      ? 0.05
                      : 0.038
                    : isActive
                      ? 0.055
                      : 0.042,
                  16,
                  16,
                ]}
              />
              <meshStandardMaterial
                visible={!showLumen && (!showStump || reperfused || isHovered)}
                color={
                  isActive
                    ? reperfused
                      ? '#10b981'
                      : isNonOcclusiveActive
                        ? '#f59e0b'
                        : '#ef4444'
                    : isHovered
                      ? '#facc15'
                      : viewMode === 'angio'
                        ? '#00f0ff'
                        : '#ffffff'
                }
                emissive={
                  isActive
                    ? reperfused
                      ? '#059669'
                      : isNonOcclusiveActive
                        ? '#d97706'
                        : '#dc2626'
                    : isHovered
                      ? '#eab308'
                      : viewMode === 'angio'
                        ? '#00b4d8'
                        : '#475569'
                }
                emissiveIntensity={
                  isActive
                    ? 1.3
                    : isHovered
                      ? 1.1
                      : viewMode === 'angio'
                        ? 0.95
                        : 0.45
                }
                roughness={0.15}
                metalness={0.1}
              />
            </mesh>

            {isActive && !reperfused && !showLumen && (!showStump || isHovered) && (
              <>
                {viewMode === 'anatomy' && (
                  <mesh ref={thrombusRef}>
                    <sphereGeometry args={[isNonOcclusiveActive ? 0.068 : 0.075, 20, 20]} />
                    <meshStandardMaterial
                      color={isNonOcclusiveActive ? '#92400e' : '#7f1d1d'}
                      emissive={isNonOcclusiveActive ? '#f59e0b' : '#ef4444'}
                      emissiveIntensity={isNonOcclusiveActive ? 0.7 : 0.9}
                      transparent
                      opacity={isNonOcclusiveActive ? 0.58 : 0.78}
                    />
                  </mesh>
                )}
                <mesh ref={ringRef}>
                  <torusGeometry
                    args={[viewMode === 'angio' ? 0.082 : 0.095, 0.011, 12, 32]}
                  />
                  <meshBasicMaterial
                    color={
                      isNonOcclusiveActive
                        ? '#f59e0b'
                        : viewMode === 'angio'
                          ? '#ef4444'
                          : '#fbbf24'
                    }
                    transparent
                    opacity={0.8}
                  />
                </mesh>
              </>
            )}

            {isActive && reperfused && (
              <mesh quaternion={stenosisMap && lm.stenosisRotation ? lm.stenosisRotation : lm.quaternion}>
                <cylinderGeometry args={[0.062, 0.062, 0.22, 14, 4, true]} />
                <meshStandardMaterial
                  color={viewMode === 'angio' ? '#1e293b' : '#e2e8f0'}
                  emissive={viewMode === 'angio' ? '#0f172a' : '#10b981'}
                  emissiveIntensity={viewMode === 'angio' ? 0.2 : 0.55}
                  metalness={0.85}
                  roughness={0.2}
                  wireframe
                />
              </mesh>
            )}

            {(labelMode === 'all' ||
              (labelMode === 'active' && (isActive || isHovered))) && (
              <ArteryLabel
                worldPos={position}
                text={`${ARTERY_LABELS[landmarkDefs[lm.caseId]!.mesh].shortRu}${angioStatusSuffix}`}
                className={`whitespace-nowrap rounded-md px-2 py-0.5 text-[11px] font-semibold shadow-md transition-colors ${
                  isActive
                    ? reperfused
                      ? 'border border-emerald-400 bg-emerald-950/95 text-emerald-100'
                      : isNonOcclusiveActive
                        ? 'border border-amber-400 bg-amber-950/95 text-amber-100'
                        : 'border border-red-400 bg-red-950/95 text-amber-100'
                    : viewMode === 'angio'
                      ? 'border border-cyan-400/60 bg-slate-950/95 text-cyan-200'
                      : 'border border-slate-300 bg-white/95 text-slate-800 dark:border-slate-600 dark:bg-slate-900/95 dark:text-slate-100'
                }`}
              />
            )}
          </group>
        );
      })}
    </group>
  );
}

interface HeartCanvasViewportProps extends HeartSceneProps {
  isVisible: boolean;
  targetAngles: CArmAngles;
  commandNonce: number;
  recenterNonce: number;
  instantMove: boolean;
  onAnglesLiveChange: (angles: CArmAngles) => void;
  captureSnapshotRef: React.MutableRefObject<(() => string | null) | null>;
}

/**
 * Изолированный WebGL-вьюпорт: НЕ получает liveAngles, поэтому поворот камеры и движение HUD
 * не вызывают ререндеры Canvas и 3D-дерева.
 */
const HeartCanvasViewport: React.FC<HeartCanvasViewportProps> = React.memo(
  ({
    isVisible,
    targetAngles,
    commandNonce,
    recenterNonce,
    instantMove,
    onAnglesLiveChange,
    captureSnapshotRef,
    ...sceneProps
  }) => {
    const controlsRef = useRef<OrbitControlsImpl | null>(null);

    return (
      <CanvasErrorBoundary>
        <Canvas
          frameloop={isVisible ? 'always' : 'demand'}
          camera={{ position: INITIAL_CAMERA_POS, fov: 38, near: 0.1, far: 50 }}
          dpr={[1, 1.5]}
          resize={{ scroll: false, debounce: { scroll: 50, resize: 0 } }}
        >
          <ambientLight intensity={sceneProps.viewMode === 'angio' ? 1.0 : 0.78} />
          <directionalLight position={[4, 6, 5]} intensity={1.1} />
          <directionalLight position={[-4, -2, -4]} intensity={0.5} />
          <pointLight position={[0, -3, 3]} intensity={0.4} color="#ffd8d8" />

          <VisibilityInvalidator isVisible={isVisible} />
          <SnapshotBridge captureRef={captureSnapshotRef} />

          <Suspense fallback={null}>
            <HeartSceneContent {...sceneProps} />
          </Suspense>

          <OrbitControls
            ref={controlsRef}
            enablePan={true}
            screenSpacePanning={true}
            panSpeed={0.85}
            minDistance={2.2}
            maxDistance={7.4}
            minPolarAngle={0.25}
            maxPolarAngle={Math.PI - 0.25}
            touches={{
              ONE: THREE.TOUCH.ROTATE,
              TWO: THREE.TOUCH.DOLLY_PAN,
            }}
          />
          <CameraRig
            targetAngles={targetAngles}
            commandNonce={commandNonce}
            recenterNonce={recenterNonce}
            instantMove={instantMove}
            controlsRef={controlsRef}
            onAnglesLiveChange={onAnglesLiveChange}
            viewMode={sceneProps.viewMode}
          />
        </Canvas>
      </CanvasErrorBoundary>
    );
  }
);

interface ProjectionGuideProps {
  activeProjInfo: AngioProjection;
  showGuideCard: boolean;
  showCompareTable: boolean;
  onToggleGuide: () => void;
  onToggleComparison: () => void;
  onSelectProjection: (projection: AngioProjection) => void;
}

const ProjectionGuide = React.memo(function ProjectionGuide({
  activeProjInfo, showGuideCard, showCompareTable, onToggleGuide, onToggleComparison, onSelectProjection,
}: ProjectionGuideProps) {
  const compareTable = PROJECTION_COMPARE_TABLES[activeProjInfo.compareGroup ?? 'lca_caudal'];

  return (
    <div className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5">
        <button
          type="button"
          onClick={onToggleGuide}
          aria-expanded={showGuideCard}
          className="flex items-center gap-1.5 text-left text-[11.5px] font-bold text-slate-800 hover:text-red-700 dark:text-slate-200 dark:hover:text-red-400"
        >
          <BookOpen className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
          <span className="grid min-w-0">
            {ANGIO_PROJECTIONS.map(projection => (
              <span key={projection.id} className={`col-start-1 row-start-1 ${projection === activeProjInfo ? '' : 'invisible'}`}>
                Справочник проекции: {projection.title}
              </span>
            ))}
          </span>
          {showGuideCard ? (
            <ChevronUp className="h-3.5 w-3.5 text-slate-400" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
          )}
        </button>

        <button
          type="button"
          aria-pressed={showCompareTable}
          onClick={onToggleComparison}
          className={`flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10.5px] font-semibold transition ${
            showCompareTable
              ? 'border-sky-500 bg-sky-50 text-sky-800 dark:border-sky-500/70 dark:bg-sky-950/60 dark:text-sky-200'
              : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
          }`}
        >
          <Table2 className="h-3 w-3" />
          Сравнение проекций
        </button>
      </div>

      {showGuideCard && (
        <div className="space-y-2 border-t border-slate-100 px-3 py-2 text-xs dark:border-slate-800">
          {/* Все описания занимают одну ячейку. Высоту задаёт самое длинное при текущей ширине. */}
          <div className="grid">
            {ANGIO_PROJECTIONS.map(projection => (
              <div key={projection.id} className={`col-start-1 row-start-1 min-w-0 space-y-2 ${projection === activeProjInfo ? '' : 'invisible'}`}>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">{projection.fullNameRu}</div>

                <div className="rounded-md border border-amber-200 bg-amber-50/70 px-2.5 py-1.5 text-[11px] font-semibold text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
                  Шпаргалка: {projection.cheatSheet}
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div>
                    <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Что лучше всего видно
                    </div>
                    <ul className="space-y-0.5 text-[11px] text-slate-700 dark:text-slate-300">
                      {projection.whatIsVisible.map((line, i) => (
                        <li key={i}>• {line}</li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Когда применять на столе
                    </div>
                    <ul className="space-y-0.5 text-[11px] text-slate-700 dark:text-slate-300">
                      {projection.uses.map((u, i) => (
                        <li key={i}>✓ {u}</li>
                      ))}
                    </ul>
                  </div>
                </div>

                <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                  {projection.clinicalNote}
                </p>
              </div>
            ))}
          </div>

          {showCompareTable && (
            <div className="grid">
              {Object.values(PROJECTION_COMPARE_TABLES).map(table => (
                <div key={table.title} className={`col-start-1 row-start-1 min-w-0 overflow-x-auto rounded-lg border border-slate-200 pt-1 dark:border-slate-800 ${table === compareTable ? '' : 'invisible'}`}>
                  <div className="bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-800 dark:bg-slate-800 dark:text-slate-100">
                    {table.title}{' '}
                    <span className="font-normal text-slate-500 dark:text-slate-400">
                      (кликните по заголовку столбца для поворота С-дуги)
                    </span>
                  </div>
                  <table className="w-full border-collapse text-left text-[11px]">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-800/60">
                        <th className="px-2 py-1 font-semibold text-slate-600 dark:text-slate-300">Сегмент / фокус</th>
                        {table.columns.map((col) => {
                          const isColActive = activeProjInfo.id === col.projectionId;
                          return (
                            <th key={col.projectionId} className="px-2 py-1">
                              <button
                                type="button"
                                onClick={() => onSelectProjection(PROJECTION_MAP[col.projectionId])}
                                className={`rounded px-1.5 py-0.5 font-bold underline-offset-2 hover:underline ${
                                  isColActive
                                    ? 'bg-sky-700 text-white'
                                    : 'text-sky-800 hover:bg-sky-100 dark:text-sky-300 dark:hover:bg-sky-900/50'
                                }`}
                              >
                                {col.label}
                              </button>
                            </th>
                          );
                        })}
                      </tr>
                    </thead>
                    <tbody>
                      {table.rows.map((row, rIdx) => (
                        <tr key={rIdx} className="border-b border-slate-100 last:border-none dark:border-slate-800">
                          {row.map((cell, cIdx) => {
                            const isBest =
                              cell.includes('Лучше всех') ||
                              cell.includes('Отлично') ||
                              cell.includes('Выбор №1');
                            const isWarn =
                              cell.includes('Укорочены') ||
                              cell.includes('Наложение') ||
                              cell.includes('Слабо');
                            return (
                              <td
                                key={cIdx}
                                className={`px-2 py-1 ${
                                  cIdx === 0
                                    ? 'font-semibold text-slate-700 dark:text-slate-200'
                                    : isBest
                                      ? 'font-bold text-emerald-700 dark:text-emerald-400'
                                      : isWarn
                                        ? 'text-amber-700 dark:text-amber-400'
                                        : 'text-slate-600 dark:text-slate-400'
                                }`}
                              >
                                {cell}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
});

const Heart3DComponent: React.FC<Heart3DProps> = (props) => {
  const exercise = props.exercise;
  const isExercise = Boolean(exercise);
  const savedView = exercise?.recordedView;
  const [viewMode, setViewMode] = useState<ViewMode>(exercise ? 'angio' : 'anatomy');
  const activeLesionType = CORONARY_CASES[props.activeCaseId].lesionType;
  const canPlaceStenosis = !exercise && viewMode === 'angio' &&
    (activeLesionType === 'stenosis' || activeLesionType === 'subocclusion');
  const [chosenPoint, setChosenPoint] = useState<CaseId | null>(null);
  useEffect(() => setChosenPoint(null), [props.activeCaseId, viewMode]);
  const pointOverride = canPlaceStenosis ? chosenPoint : null;
  const sceneCaseId = pointOverride ?? props.activeCaseId;
  const landmarks = getHeartLandmarks(props.dominance);
  const chooseStenosisPoint = useCallback((id: CaseId | null) => {
    setChosenPoint(stenosisPoints.includes(id as CaseId) ? id : null);
  }, []);
  const [angioSystem, setAngioSystem] = useState<AngioSystem>(savedView?.system ?? (exercise ? 'BOTH' : 'LCA'));
  const [showDistalGhost, setShowDistalGhost] = useState(false);
  const [bolusNonce, setBolusNonce] = useState(0);
  const TOTAL_CINE_FRAMES = 30;
  const [cineFrame, setCineFrame] = useState(TOTAL_CINE_FRAMES);
  const [manualCineWave, setManualCineWave] = useState<number | null>(null);

  const handleNextCineFrame = (step: number = 1) => {
    setCineFrame((curr) => {
      let next = curr + step;
      if (next > TOTAL_CINE_FRAMES) next = 1;
      if (next < 1) next = TOTAL_CINE_FRAMES;
      const maxWave = rentropGrade > 0 ? 1.95 : 1.15;
      const wave = next >= TOTAL_CINE_FRAMES ? 2.1 : (next / TOTAL_CINE_FRAMES) * maxWave;
      setManualCineWave(wave);
      return next;
    });
  };

  const [selectedProjectionId, setSelectedProjectionId] = useState<AngioProjectionId>('ap');
  const [targetAngles, setTargetAngles] = useState<CArmAngles>(savedView ?? { laoDeg: 0, cranDeg: 0 });
  const [liveAngles, setLiveAngles] = useState<CArmAngles>(targetAngles);
  const [commandNonce, setCommandNonce] = useState(0);
  const [recenterNonce, setRecenterNonce] = useState(0);
  const [instantMove, setInstantMove] = useState(!!savedView);

  const [labelMode, setLabelMode] = useState<LabelMode>('active');
  const [rentropGrade, setRentropGrade] = useState<RentropGrade>(0);
  const [showFluoroLandmarks, setShowFluoroLandmarks] = useState(true);
  const [showCatheter, setShowCatheter] = useState(true);
  const cycleLabelMode = useCallback(() => {
    setLabelMode((prev) =>
      prev === 'active' ? 'off' : prev === 'off' ? 'all' : 'active'
    );
  }, []);
  const [showCArmHud, setShowCArmHud] = useState(true);
  const [showGuideCard, setShowGuideCard] = useState(false);
  const [showCompareTable, setShowCompareTable] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [isVisible, setIsVisible] = useState(true);

  const canvasContainerRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const captureSnapshotRef = useRef<(() => string | null) | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showEcgStrip, setShowEcgStrip] = useState(false);
  const [savedReference, setSavedReference] = useState<SavedAngioReference | null>(null);
  const [isCompareSplit, setIsCompareSplit] = useState(false);
  const [showDesktopTechParams, setShowDesktopTechParams] = useState(false);

  type MobileCathOverlay = 'projection' | 'tools' | 'case' | 'expanded';
  const viewport = useViewportLayout();
  const useMobileAngio = viewMode === 'angio' && viewport.isCompactMobile;
  const isLowLandscapeAngio = useMobileAngio && viewport.isLowLandscape;
  const [mobileOverlay, setMobileOverlay] = useState<MobileCathOverlay | null>(null);
  const [showDetectorTechInfo, setShowDetectorTechInfo] = useState(false);
  const [showMobileCheatSheet, setShowMobileCheatSheet] = useState(false);
  const isMobileExpanded = useMobileAngio && mobileOverlay === 'expanded';

  const mobileOverlayRef = useRef<MobileCathOverlay | null>(null);
  mobileOverlayRef.current = mobileOverlay;

  const openMobileOverlay = useCallback((next: MobileCathOverlay) => {
    const current = mobileOverlayRef.current;
    if (current === next) return;
    const baseState =
      window.history.state && typeof window.history.state === 'object'
        ? window.history.state
        : {};
    if (current === null) {
      window.history.pushState({ ...baseState, __cathOverlay: next }, '');
    } else {
      window.history.replaceState({ ...baseState, __cathOverlay: next }, '');
    }
    setMobileOverlay(next);
  }, []);

  const closeMobileOverlay = useCallback(() => {
    const state = window.history.state as { __cathOverlay?: unknown } | null;
    if (state && state.__cathOverlay) {
      window.history.back();
    } else {
      setMobileOverlay(null);
    }
  }, []);

  const toggleMobileOverlay = useCallback(
    (target: MobileCathOverlay) => {
      if (mobileOverlayRef.current === target) {
        closeMobileOverlay();
      } else {
        openMobileOverlay(target);
      }
    },
    [closeMobileOverlay, openMobileOverlay]
  );

  useEffect(() => {
    const onPopState = (event: PopStateEvent) => {
      const st = event.state as { __cathOverlay?: MobileCathOverlay } | null;
      setMobileOverlay(st?.__cathOverlay ?? null);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (!useMobileAngio && mobileOverlayRef.current !== null) {
      setMobileOverlay(null);
    }
  }, [useMobileAngio]);

  // Контекст ЭКГ для мини-полоски
  const ecgData = useMemo(() => {
    if (props.ecgContext) return props.ecgContext;
    const resolved = resolveCaseForDominance(props.activeCaseId, props.dominance);
    const stageMods = computeStageModifiers(props.timeline, props.reperfused);
    return {
      leadProfiles: resolved.leads,
      stageMods,
      heartRate: 72,
      options: { aivr: false, artifacts: false, qrsPattern: resolved.caseData.qrsPattern },
      preferredLead: undefined,
    };
  }, [props.ecgContext, props.activeCaseId, props.dominance, props.timeline, props.reperfused]);

  // Выбор наиболее информативного отведения для данного случая
  const defaultLead: LeadId = useMemo(() => {
    if (ecgData.preferredLead) return ecgData.preferredLead;
    const cid = props.activeCaseId;
    if (cid === 'rca_prox' || cid === 'rca_dist' || cid === 'pda') return 'III';
    if (cid === 'nstemi_inf' || cid === 'pericarditis') return 'II';
    if (cid === 'lcx' || cid === 'nstemi_antlat') return 'V5';
    if (cid === 'nstemi_tinv' || cid === 'early_repol' || cid === 'takotsubo') return 'V4';
    if (cid === 'wellens_a' || cid === 'wellens_b' || cid === 'de_winter') return 'V3';
    if (cid === 'd1') return 'aVL';
    if (cid === 'lmca') return 'aVR';
    if (cid === 'normal') return 'II';
    return 'V2';
  }, [ecgData.preferredLead, props.activeCaseId]);

  const [activeStripLead, setActiveStripLead] = useState<LeadId>(defaultLead);
  useEffect(() => {
    setActiveStripLead(defaultLead);
  }, [defaultLead]);

  // Управление полноэкранным режимом
  const toggleFullscreen = useCallback(async () => {
    const el = rootRef.current;
    if (!el) return;

    if (!isFullscreen) {
      setIsFullscreen(true);
      setShowEcgStrip(true);
      if (!document.fullscreenElement && el.requestFullscreen) {
        try {
          await el.requestFullscreen();
        } catch {
          // Игнорируем ошибку при ограничениях браузера
        }
      }
    } else {
      setIsFullscreen(false);
      if (document.fullscreenElement && document.exitFullscreen) {
        try {
          await document.exitFullscreen();
        } catch {}
      }
    }
  }, [isFullscreen]);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isFullscreen) {
        setIsFullscreen(false);
        if (document.fullscreenElement && document.exitFullscreen) {
          document.exitFullscreen().catch(() => {});
        }
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isFullscreen]);

  // Отключаем постоянный рендер WebGL, когда 3D-окно прокручено за пределы экрана
  useEffect(() => {
    const el = canvasContainerRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const obs = new IntersectionObserver(
      ([entry]) => {
        setIsVisible(entry.isIntersecting);
      },
      { threshold: 0.02 }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  const handleLoaded = useCallback(() => setLoaded(true), []);
  const handleAnglesLiveChange = useCallback((angles: CArmAngles) => {
    setLiveAngles(angles);
  }, []);

  const onAcquire = exercise?.onAcquire;
  useEffect(() => {
    if (!onAcquire || !savedView) return;
    if (savedView.system !== angioSystem || Math.abs(savedView.laoDeg - liveAngles.laoDeg) > 2 ||
      Math.abs(savedView.cranDeg - liveAngles.cranDeg) > 2) onAcquire(undefined);
  }, [angioSystem, liveAngles.laoDeg, liveAngles.cranDeg, onAcquire, savedView]);

  const lcaProjections = useMemo(
    () => ANGIO_PROJECTIONS.filter((p) => p.system === 'LCA'),
    []
  );
  const rcaProjections = useMemo(
    () => ANGIO_PROJECTIONS.filter((p) => p.system === 'RCA'),
    []
  );

  const selectProjection = useCallback((proj: AngioProjection) => {
    setSelectedProjectionId(proj.id);
    setInstantMove(false);
    setTargetAngles({ laoDeg: proj.laoDeg, cranDeg: proj.cranDeg });
    setCommandNonce((n) => n + 1);
    if (proj.system === 'LCA' || proj.system === 'RCA') {
      setAngioSystem(proj.system);
    } else {
      setAngioSystem('BOTH');
    }
  }, []);

  const applyViewMode = useCallback((nextMode: ViewMode) => {
    setViewMode(nextMode);
    if (nextMode === 'angio') {
      setShowCArmHud(true);
      const opt = getOptimalProjectionForCase(sceneCaseId, props.dominance);
      const proj = PROJECTION_MAP[opt.projectionId];
      setAngioSystem(opt.system);
      setSelectedProjectionId(proj.id);
      setInstantMove(false);
      setTargetAngles({ laoDeg: proj.laoDeg, cranDeg: proj.cranDeg });
      setCommandNonce((n) => n + 1);
      setBolusNonce((n) => n + 1);
    } else {
      setIsCompareSplit(false);
    }
  }, [sceneCaseId, props.dominance]);

  const handleSwitchMode = (nextMode: ViewMode) => {
    applyViewMode(nextMode);
    props.onRequestViewMode?.(nextMode);
  };

  useEffect(() => {
    if (props.externalViewMode && props.externalViewMode !== viewMode) {
      applyViewMode(props.externalViewMode);
    }
  }, [props.externalViewMode, viewMode, applyViewMode]);

  useEffect(() => {
    if (!isExercise && viewMode === 'angio') {
      const opt = getOptimalProjectionForCase(sceneCaseId, props.dominance);
      setAngioSystem(opt.system);
    }
  }, [sceneCaseId, props.dominance, viewMode, isExercise]);

  const handleBolus = () => {
    setManualCineWave(null);
    setCineFrame(TOTAL_CINE_FRAMES);
    setBolusNonce((n) => n + 1);
    onAcquire?.({ laoDeg: liveAngles.laoDeg, cranDeg: liveAngles.cranDeg, system: angioSystem });
  };

  const handleSliderChange = (next: Partial<CArmAngles>) => {
    setInstantMove(true);
    setTargetAngles({
      laoDeg: next.laoDeg ?? liveAngles.laoDeg,
      cranDeg: next.cranDeg ?? liveAngles.cranDeg,
    });
    setCommandNonce((n) => n + 1);
  };

  const handleOptimalForCase = () => {
    const opt = getOptimalProjectionForCase(sceneCaseId, props.dominance);
    const proj = PROJECTION_MAP[opt.projectionId];
    selectProjection(proj);
    setAngioSystem(opt.system);
    if (viewMode === 'angio') {
      setBolusNonce((n) => n + 1);
    }
  };

  const nearestProj = useMemo(
    () => findNearestProjection(liveAngles, ANGIO_PROJECTIONS),
    [liveAngles]
  );
  const activeProjInfo = nearestProj ?? PROJECTION_MAP[selectedProjectionId];
  const formattedLive = formatCArmAngles(liveAngles);
  const optimalInfo = getOptimalProjectionForCase(sceneCaseId, props.dominance);
  const optimalProjTitle = PROJECTION_MAP[optimalInfo.projectionId].shortLabel;

  const donorSystem = useMemo(
    () => getCollateralDonorSystem(props.activeCaseId, props.dominance),
    [props.activeCaseId, props.dominance]
  );

  useEffect(() => {
    if (activeLesionType !== 'occlusion' || props.reperfused) {
      setRentropGrade(0);
    }
  }, [activeLesionType, props.reperfused]);

  const cycleRentropGrade = useCallback(() => {
    setRentropGrade((prev) => {
      const next = (((prev + 1) % 4) as RentropGrade);
      if (next > 0) {
        if (donorSystem && angioSystem !== 'BOTH' && angioSystem !== donorSystem) {
          setAngioSystem('BOTH');
        }
        setBolusNonce((n) => n + 1);
      }
      return next;
    });
  }, [angioSystem, donorSystem]);

  const toggleGuide = useCallback(() => setShowGuideCard(visible => !visible), []);
  const toggleComparison = useCallback(() => {
    setShowGuideCard(true);
    setShowCompareTable(visible => !visible);
  }, []);

  const isSidebarLayout = (isFullscreen || Boolean(props.embeddedSidebar)) && viewMode === 'angio';
  const isDesktopAngioConsole = isSidebarLayout && !useMobileAngio;
  const canCompareSideBySide = isDesktopAngioConsole && !exercise && viewport.width >= 1100;
  const isDesktopCompareActive =
    canCompareSideBySide && isCompareSplit && savedReference !== null;
  const isCompactAnatomy = Boolean(props.fillContainer) && !isFullscreen && viewMode === 'anatomy';
  const effectiveVisible = (props.externalVisible ?? true) && isVisible;
  const isSyngo = true;

  const handleCaptureForCompare = useCallback(() => {
    const imageDataUrl = captureSnapshotRef.current?.();
    if (!imageDataUrl) return;
    const basinLabel =
      angioSystem === 'LCA' ? 'ЛКА' : angioSystem === 'RCA' ? 'ПКА' : 'Оба';
    setSavedReference({
      imageDataUrl,
      angles: { ...liveAngles },
      anglesText: formattedLive.full,
      projectionLabel: nearestProj?.shortLabel ?? null,
      system: angioSystem,
      basinLabel,
      caseId: sceneCaseId,
      caseTitle: CORONARY_CASES[sceneCaseId].shortTitle,
    });
    setIsCompareSplit(true);
  }, [angioSystem, liveAngles, formattedLive.full, nearestProj, sceneCaseId]);

  const handleSaveExerciseReference = useCallback(() => {
    const view: TrainingAngiographyView = {
      laoDeg: Math.round(liveAngles.laoDeg),
      cranDeg: Math.round(liveAngles.cranDeg),
      system: angioSystem,
    };
    const imageDataUrl = captureSnapshotRef.current?.();
    if (imageDataUrl) {
      const basinLabel =
        angioSystem === 'LCA' ? 'ЛКА' : angioSystem === 'RCA' ? 'ПКА' : 'Оба';
      setSavedReference({
        imageDataUrl,
        angles: { laoDeg: view.laoDeg, cranDeg: view.cranDeg },
        anglesText: formattedLive.full,
        projectionLabel: nearestProj?.shortLabel ?? null,
        system: angioSystem,
        basinLabel,
        caseId: sceneCaseId,
        caseTitle: CORONARY_CASES[sceneCaseId].shortTitle,
      });
    }
    exercise?.onSaveReference?.(view);
  }, [angioSystem, liveAngles, formattedLive.full, nearestProj, sceneCaseId, exercise]);

  const mobileCaseControls = props.mobileCaseControls;
  const mobileExerciseHint = useMemo(() => {
    if (!exercise) return '';
    if (exercise.requireTwoViews) {
      if (exercise.revealed) return 'Разбор КАГ · оценка двух ракурсов';
      if (!exercise.referenceView && !savedView) {
        return 'Шаг 1: бассейн → Болюс → Сохранить ракурс 1';
      }
      if (!exercise.referenceView && savedView) {
        return 'Ракурс 1 контрастирован — нажмите «Сохранить ракурс 1»';
      }
      if (!savedView) return 'Смените угол ≥ 15° и нажмите «Болюс»';
      return 'Два ракурса сохранены — перейдите к ответу';
    }
    if (exercise.revealed) return 'Разбор КАГ · место обрыва контраста раскрыто';
    if (!savedView) return 'Задание: выберите бассейн → Болюс → точка обрыва';
    if (!exercise.selected) return 'Контраст введён — укажите точку обрыва на сосуде';
    return 'Точка выбрана — перейдите к ответу';
  }, [exercise, savedView]);

  const mobileProjectionPanel = useMobileAngio && mobileOverlay === 'projection' && (
    <div
      className={
        isLowLandscapeAngio
          ? 'syngo-card flex flex-col gap-1.5 p-2 text-[11px]'
          : 'syngo-panel max-h-[34dvh] shrink-0 space-y-2 overflow-y-auto border-t px-2.5 py-2 text-[11px]'
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span className="font-bold text-slate-800 dark:text-slate-100">
          {activeProjInfo.title}
        </span>
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => selectProjection(PROJECTION_MAP.ap)}
            className="syngo-btn flex min-h-[36px] items-center gap-1 px-2 text-[11px] font-bold"
          >
            <RotateCcw className="h-3 w-3" />
            AP 0°
          </button>
          <button
            type="button"
            onClick={() => setRecenterNonce((n) => n + 1)}
            className="syngo-btn flex min-h-[36px] items-center gap-1 px-2 text-[11px] font-bold"
          >
            <Crosshair className="h-3 w-3" />
            Центр
          </button>
          <button
            type="button"
            onClick={closeMobileOverlay}
            aria-label="Закрыть выбор проекции"
            className="syngo-btn flex min-h-[44px] min-w-[44px] items-center justify-center px-2 text-[11px] font-bold"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="space-y-1.5">
        <label className="flex items-center gap-2">
          <span className="w-[66px] shrink-0 text-[10.5px] font-bold text-slate-700 dark:text-slate-200">
            RAO / LAO
          </span>
          <input
            type="range"
            aria-label="Мобильный поворот С-дуги RAO / LAO"
            min={-60}
            max={90}
            step={1}
            value={Math.max(-60, Math.min(90, liveAngles.laoDeg))}
            onChange={(e) => handleSliderChange({ laoDeg: Number(e.target.value) })}
            className="h-6 min-w-0 flex-1 cursor-pointer accent-sky-600 dark:accent-sky-400"
          />
          <span className="w-12 shrink-0 text-right font-mono font-bold text-slate-900 dark:text-white">
            {formattedLive.horiz.replace(' (задн.)', '')}
          </span>
        </label>

        <label className="flex items-center gap-2">
          <span className="w-[66px] shrink-0 text-[10.5px] font-bold text-slate-700 dark:text-slate-200">
            CAU / CRA
          </span>
          <input
            type="range"
            aria-label="Мобильный наклон С-дуги CAU / CRA"
            min={-45}
            max={45}
            step={1}
            value={Math.max(-45, Math.min(45, liveAngles.cranDeg))}
            onChange={(e) => handleSliderChange({ cranDeg: Number(e.target.value) })}
            className="h-6 min-w-0 flex-1 cursor-pointer accent-rose-600 dark:accent-rose-400"
          />
          <span className="w-12 shrink-0 text-right font-mono font-bold text-slate-900 dark:text-white">
            {formattedLive.vert}
          </span>
        </label>
      </div>

      {(!exercise || exercise.revealed) && (
        <button
          type="button"
          onClick={handleOptimalForCase}
          className="syngo-btn-red w-full min-h-[38px] px-2.5 text-[11px] font-bold"
        >
          Оптимум для ИСА: {optimalProjTitle}
        </button>
      )}

      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center gap-1">
          <span className="mr-1 text-[10px] font-extrabold uppercase tracking-wider text-sky-800 dark:text-sky-300">
            ЛКА:
          </span>
          {lcaProjections.map((p) => {
            const active = nearestProj?.id === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => selectProjection(p)}
                className={`${active ? 'syngo-btn-active font-bold' : 'syngo-btn font-semibold'} min-h-[38px] px-2 text-[11px]`}
              >
                {p.shortLabel}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <span className="mr-1 text-[10px] font-extrabold uppercase tracking-wider text-amber-800 dark:text-amber-300">
            ПКА:
          </span>
          {rcaProjections.map((p) => {
            const active = nearestProj?.id === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => selectProjection(p)}
                className={`${active ? 'syngo-btn-active font-bold' : 'syngo-btn font-semibold'} min-h-[38px] px-2 text-[11px]`}
              >
                {p.shortLabel}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );

  const syngoToggleBtn = (active: boolean) =>
    `${active ? 'syngo-btn-active font-bold' : 'syngo-btn font-semibold'} px-2 py-0.5`;

  const controlsPanel = (
    <div
      className={
        isSidebarLayout
          ? `syngo-panel flex w-full shrink-0 flex-col gap-2 overflow-y-auto border-t p-2 ${
              isFullscreen ? 'max-md:max-h-[34dvh]' : 'max-md:max-h-[24dvh]'
            } md:w-72 md:max-h-none md:border-l md:border-t-0 md:p-2.5 lg:w-80 xl:w-[340px]`
          : isSyngo
            ? 'syngo-panel space-y-2 border-t p-2.5'
            : 'space-y-2 border-t border-slate-100 bg-slate-50/90 p-2.5 dark:border-slate-800 dark:bg-slate-900/70'
      }
    >
      {isDesktopAngioConsole && (
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            {!exercise && (
              <div className="syngo-card flex gap-0.5 p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => handleSwitchMode('anatomy')}
                  className="syngo-btn px-2 py-0.5 font-bold"
                >
                  Анатомия 3D
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchMode('angio')}
                  className="syngo-btn-active flex items-center gap-1 px-2 py-0.5 font-bold"
                >
                  <Radiation className="h-3 w-3" />
                  КАГ (С-дуга)
                </button>
              </div>
            )}

            <span
              className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                activeLesionType === 'none' || props.reperfused
                  ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                  : activeLesionType === 'occlusion'
                    ? 'bg-red-50 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                    : 'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
              }`}
            >
              {activeLesionType === 'none'
                ? 'Норма TIMI 3'
                : props.reperfused
                  ? 'ЧКВ · Стент · TIMI 3'
                  : activeLesionType === 'occlusion'
                    ? 'Окклюзия · TIMI 0'
                    : activeLesionType === 'subocclusion'
                      ? 'Субокклюзия · TIMI 1–2'
                      : 'Крит. стеноз · TIMI 2–3'}
            </span>

            <button
              type="button"
              onClick={toggleFullscreen}
              title={isFullscreen ? 'Свернуть (Esc)' : 'Во весь экран'}
              className={`flex items-center gap-1 px-2 py-0.5 text-[10.5px] font-bold ${
                isFullscreen ? 'syngo-btn-blue' : 'syngo-btn'
              }`}
            >
              {isFullscreen ? <Minimize2 className="h-3 w-3" /> : <Maximize2 className="h-3 w-3" />}
              {isFullscreen ? 'Свернуть' : 'Полный экран'}
            </button>
          </div>

          <div>
            <span className="syngo-tab">Контрастирование и сравнение</span>
            <div className="syngo-card space-y-1.5 p-2 text-[11px]">
              <div className="flex items-center gap-1.5">
                <div className="syngo-inset flex shrink-0 gap-0.5 p-0.5">
                  {(['LCA', 'RCA', 'BOTH'] as AngioSystem[]).map((sys) => (
                    <button
                      key={sys}
                      type="button"
                      onClick={() => setAngioSystem(sys)}
                      className={`px-2 py-1 text-[11px] font-bold ${
                        angioSystem === sys ? 'syngo-btn-active' : 'syngo-btn'
                      }`}
                    >
                      {sys === 'LCA' ? 'ЛКА' : sys === 'RCA' ? 'ПКА' : 'Оба'}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={handleBolus}
                  disabled={!loaded}
                  title="Анимация заполнения контрастом от устья до зоны окклюзии"
                  className="syngo-btn-blue flex flex-1 items-center justify-center gap-1 px-2.5 py-1 text-[11px] font-bold"
                >
                  <Play aria-hidden="true" className="h-3 w-3 text-white" />
                  Болюс
                </button>
              </div>

              {canCompareSideBySide && (
                <div className="space-y-1 border-t border-slate-300/60 pt-1.5 dark:border-slate-700/70">
                  {!isDesktopCompareActive ? (
                    <div className="flex flex-wrap gap-1">
                      <button
                        type="button"
                        disabled={!loaded}
                        onClick={handleCaptureForCompare}
                        className="syngo-btn flex flex-1 items-center justify-center gap-1 px-2 py-1 text-[10.5px] font-bold"
                      >
                        <Camera className="h-3 w-3" />
                        Сохранить для сравнения
                      </button>
                      {savedReference && (
                        <button
                          type="button"
                          onClick={() => setIsCompareSplit(true)}
                          className="syngo-btn-active flex items-center gap-1 px-2 py-1 text-[10.5px] font-bold"
                        >
                          <Columns2 className="h-3 w-3" />
                          Показать сравнение
                        </button>
                      )}
                    </div>
                  ) : (
                    <>
                      <div className="flex flex-wrap gap-1">
                        <button
                          type="button"
                          disabled={!loaded}
                          onClick={handleCaptureForCompare}
                          className="syngo-btn flex flex-1 items-center justify-center gap-1 px-2 py-1 text-[10.5px] font-bold"
                        >
                          <Camera className="h-3 w-3" />
                          Обновить референс
                        </button>
                        <button
                          type="button"
                          onClick={() => setIsCompareSplit(false)}
                          className="syngo-btn-red flex items-center gap-1 px-2 py-1 text-[10.5px] font-bold"
                        >
                          <X className="h-3 w-3" />
                          Выйти из сравнения
                        </button>
                      </div>
                      {savedReference && (
                        <div className="text-[10px] font-semibold text-amber-800 dark:text-amber-300">
                          Референс: {savedReference.basinLabel} · {savedReference.anglesText}
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}

              {canPlaceStenosis && (
                <label className="flex items-center justify-between gap-2 border-t border-slate-300/60 pt-1.5 text-[11px] font-semibold dark:border-slate-700/70">
                  <span className="shrink-0">Точка стеноза</span>
                  <select
                    aria-label="Точка стеноза на КАГ"
                    value={pointOverride ?? ''}
                    onChange={(e) => chooseStenosisPoint(e.target.value as CaseId)}
                    className="syngo-select min-w-0 flex-1 px-2 py-0.5 text-[11px]"
                  >
                    <option value="">По сценарию · {ARTERY_LABELS[landmarks[props.activeCaseId]!.mesh].shortRu}</option>
                    {stenosisPoints.map((id) => (
                      <option key={id} value={id}>
                        {ARTERY_LABELS[landmarks[id]!.mesh].shortRu}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          </div>
        </div>
      )}

      {isSidebarLayout && showCArmHud && (
        <div className="hidden md:block">
          <div className="flex items-center justify-between">
            <span className="syngo-tab">С-дуга (ЭОП)</span>
            {isDesktopAngioConsole && (
              <button
                type="button"
                onClick={() => setShowCArmHud((v) => !v)}
                className="text-[10px] font-semibold text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
              >
                Скрыть схему
              </button>
            )}
          </div>
          <div className="syngo-card flex justify-center p-2">
            <CArmDiagram angles={liveAngles} dark compact onAnglesChange={handleSliderChange} />
          </div>
        </div>
      )}

      <div>
        {isSyngo && <span className="syngo-tab">Позиция / Углы</span>}
        <div
          className={`flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 text-[11px] ${
            isSyngo
              ? 'syngo-card'
              : 'rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
          } ${isSidebarLayout ? 'flex-col items-stretch' : ''}`}
        >
          <div className={`flex min-w-0 flex-wrap items-center gap-2 sm:gap-3 ${isSidebarLayout ? 'w-full flex-col items-stretch gap-2' : 'w-full sm:w-auto'}`}>
            <label className="flex min-w-0 flex-1 items-center justify-between gap-1.5">
              <span className="w-16 shrink-0 font-bold text-slate-700 dark:text-slate-200">RAO / LAO</span>
              <input
                type="range"
                min={-60}
                max={90}
                step={1}
                value={Math.max(-60, Math.min(90, liveAngles.laoDeg))}
                onChange={(e) => handleSliderChange({ laoDeg: Number(e.target.value) })}
                className={`h-1.5 min-w-0 cursor-pointer accent-sky-600 dark:accent-sky-400 ${isSidebarLayout ? 'flex-1' : 'flex-1 sm:w-24 sm:flex-none'}`}
              />
              <span className="w-14 shrink-0 text-right font-mono font-bold text-slate-900 dark:text-white">
                {formattedLive.horiz.replace(' (задн.)', '')}
              </span>
            </label>

            <label className="flex min-w-0 flex-1 items-center justify-between gap-1.5">
              <span className="w-16 shrink-0 font-bold text-slate-700 dark:text-slate-200">CAU / CRA</span>
              <input
                type="range"
                min={-45}
                max={45}
                step={1}
                value={Math.max(-45, Math.min(45, liveAngles.cranDeg))}
                onChange={(e) => handleSliderChange({ cranDeg: Number(e.target.value) })}
                className={`h-1.5 min-w-0 cursor-pointer accent-rose-600 dark:accent-rose-400 ${isSidebarLayout ? 'flex-1' : 'flex-1 sm:w-24 sm:flex-none'}`}
              />
              <span className="w-14 shrink-0 text-right font-mono font-bold text-slate-900 dark:text-white">
                {formattedLive.vert}
              </span>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => selectProjection(PROJECTION_MAP.ap)}
              className={
                isSyngo
                  ? 'syngo-btn flex items-center gap-1 px-2 py-0.5 text-[10.5px] font-bold'
                  : 'flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10.5px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
              }
            >
              <RotateCcw className="h-3 w-3" />
              AP 0°
            </button>

            <button
              type="button"
              onClick={() => setRecenterNonce((n) => n + 1)}
              title="Вернуть 3D-модель в центр окна (сохранив углы С-дуги)"
              className={
                isSyngo
                  ? 'syngo-btn flex items-center gap-1 px-2 py-0.5 text-[10.5px] font-bold'
                  : 'flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10.5px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
              }
            >
              <Crosshair className="h-3 w-3" />
              Центр
            </button>

            {!exercise && (
              <button
                type="button"
                onClick={handleOptimalForCase}
                title={optimalInfo.reason}
                className={
                  isSyngo
                    ? 'syngo-btn-red px-2 py-0.5 text-[10.5px] font-bold'
                    : 'rounded-md bg-red-700 px-2 py-0.5 text-[10.5px] font-bold text-white shadow-sm hover:bg-red-800'
                }
              >
                Оптимум для ИСА: {optimalProjTitle}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Группы стандартных проекций (ЛКА и ПКА) */}
      {!isCompactAnatomy && <div>
        {isSyngo && <span className="syngo-tab">Проекции КАГ</span>}
        <div className={`grid grid-cols-1 gap-1.5 ${isSidebarLayout ? '' : 'sm:grid-cols-12'}`}>
          <div
            className={`flex flex-wrap items-center gap-1 px-2 py-1.5 ${
              isSyngo
                ? 'syngo-card'
                : 'rounded-lg border border-sky-200/80 bg-sky-50/50 dark:border-sky-900/60 dark:bg-sky-950/30'
            } ${isSidebarLayout ? '' : 'sm:col-span-8'}`}
          >
            <span className="mr-1 text-[10px] font-extrabold uppercase tracking-wider text-sky-800 dark:text-sky-300">
              ЛКА:
            </span>
            {lcaProjections.map((p) => {
              const active = nearestProj?.id === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => selectProjection(p)}
                  title={`${p.fullNameRu}\n${p.cheatSheet}`}
                  className={
                    isSyngo
                      ? `${active ? 'syngo-btn-active font-bold' : 'syngo-btn font-semibold'} px-2 py-0.5 text-[11px]`
                      : `rounded-md px-2 py-0.5 text-[11px] font-semibold transition ${
                          active
                            ? 'bg-sky-700 text-white shadow-sm'
                            : 'bg-white text-slate-700 ring-1 ring-sky-200 hover:bg-sky-100/70 dark:bg-slate-900 dark:text-slate-200 dark:ring-sky-800 dark:hover:bg-sky-900/50'
                        }`
                  }
                >
                  {p.shortLabel}
                </button>
              );
            })}
          </div>

          <div
            className={`flex flex-wrap items-center gap-1 px-2 py-1.5 ${
              isSyngo
                ? 'syngo-card'
                : 'rounded-lg border border-amber-200/80 bg-amber-50/50 dark:border-amber-900/60 dark:bg-amber-950/30'
            } ${isSidebarLayout ? '' : 'sm:col-span-4'}`}
          >
            <span className="mr-1 text-[10px] font-extrabold uppercase tracking-wider text-amber-800 dark:text-amber-300">
              ПКА:
            </span>
            {rcaProjections.map((p) => {
              const active = nearestProj?.id === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => selectProjection(p)}
                  title={`${p.fullNameRu}\n${p.cheatSheet}`}
                  className={
                    isSyngo
                      ? `${active ? 'syngo-btn-active font-bold' : 'syngo-btn font-semibold'} px-2 py-0.5 text-[11px]`
                      : `rounded-md px-2 py-0.5 text-[11px] font-semibold transition ${
                          active
                            ? 'bg-amber-600 text-white shadow-sm'
                            : 'bg-white text-slate-700 ring-1 ring-amber-200 hover:bg-amber-100/70 dark:bg-slate-900 dark:text-slate-200 dark:ring-amber-800 dark:hover:bg-amber-900/50'
                        }`
                  }
                >
                  {p.shortLabel}
                </button>
              );
            })}
          </div>
        </div>
      </div>}

      {isDesktopAngioConsole && (
        <div>
          <span className="syngo-tab">Инструменты кадра</span>
          <div className="syngo-card flex flex-wrap gap-1 p-1.5 text-[10.5px]">
            <button
              type="button"
              onClick={() => setShowFluoroLandmarks((v) => !v)}
              title="Показать или скрыть позвоночник, грудную клетку, лёгкие и диафрагму"
              className={syngoToggleBtn(showFluoroLandmarks)}
            >
              Ориентиры
            </button>
            <button
              type="button"
              onClick={() => setShowCatheter((v) => !v)}
              title="Диагностический катетер в устье коронарной артерии (правый трансрадиальный доступ, RRA)"
              className={syngoToggleBtn(showCatheter)}
            >
              Катетер
            </button>
            {!exercise && (
              <button
                type="button"
                onClick={cycleLabelMode}
                title="Переключить режим подписей артерий"
                className={`flex items-center gap-1 ${syngoToggleBtn(labelMode !== 'off')}`}
              >
                {labelMode === 'off' ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                {labelMode === 'active'
                  ? 'Подпись'
                  : labelMode === 'off'
                    ? 'Подписи выкл.'
                    : 'Все подписи'}
              </button>
            )}
            {!exercise && (
              <button
                type="button"
                onClick={() => setShowDistalGhost((v) => !v)}
                title="Показать бледный контур сосуда дистальнее тромба"
                className={syngoToggleBtn(showDistalGhost)}
              >
                Контур дист.
              </button>
            )}
            {!exercise && activeLesionType === 'occlusion' && !props.reperfused && (
              <button
                type="button"
                onClick={cycleRentropGrade}
                title={`${RENTROP_DESCRIPTIONS[rentropGrade].short}: ${RENTROP_DESCRIPTIONS[rentropGrade].detail}`}
                className={syngoToggleBtn(rentropGrade > 0)}
              >
                {RENTROP_DESCRIPTIONS[rentropGrade].short}
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowEcgStrip((v) => !v)}
              title={showEcgStrip ? 'Скрыть мини-ЭКГ внизу экрана' : 'Показать мини-ЭКГ внизу экрана'}
              className={`flex items-center gap-1 ${syngoToggleBtn(showEcgStrip)}`}
            >
              <Activity className="h-3 w-3" />
              ЭКГ
            </button>
            {!showCArmHud && (
              <button
                type="button"
                onClick={() => setShowCArmHud(true)}
                title="Показать схему положения С-дуги"
                className="syngo-btn flex items-center gap-1 px-2 py-0.5 font-semibold"
              >
                <Compass className="h-3 w-3" />
                С-дуга
              </button>
            )}
          </div>
        </div>
      )}

      {!exercise && !isCompactAnatomy && (
        <ProjectionGuide
          activeProjInfo={activeProjInfo}
          showGuideCard={showGuideCard}
          showCompareTable={showCompareTable}
          onToggleGuide={toggleGuide}
          onToggleComparison={toggleComparison}
          onSelectProjection={selectProjection}
        />
      )}

      {isDesktopAngioConsole && (
        <div className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <button
            type="button"
            aria-expanded={showDesktopTechParams}
            onClick={() => setShowDesktopTechParams((v) => !v)}
            className="flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left text-[11px] font-bold text-slate-700 hover:text-slate-900 dark:text-slate-200 dark:hover:text-white"
          >
            <span className="flex items-center gap-1.5">
              <SlidersHorizontal className="h-3.5 w-3.5 text-slate-500" />
              Технические параметры
            </span>
            {showDesktopTechParams ? (
              <ChevronUp className="h-3.5 w-3.5 text-slate-400" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
            )}
          </button>

          {showDesktopTechParams && (
            <div className="space-y-2 border-t border-slate-100 px-2.5 py-2 text-[11px] dark:border-slate-800">
              <div className="flex items-center justify-between gap-1 font-mono text-[10.5px] text-slate-600 dark:text-slate-300">
                <span>1024 × 1024 · 15 f/s · HFS</span>
                <span>WC 50 [W 3706] · WB 3100 [C 1687]</span>
              </div>
              <div className="flex items-center justify-between gap-1 text-[10.5px] text-slate-500 dark:text-slate-400">
                <span>FLEX · EE 0% · AB 0%</span>
                <button
                  type="button"
                  onClick={() => setShowDetectorTechInfo((v) => !v)}
                  className={syngoToggleBtn(showDetectorTechInfo)}
                >
                  Показать на кадре
                </button>
              </div>
              <div className="grid grid-cols-4 gap-1">
                <button
                  type="button"
                  onClick={() => handleNextCineFrame(-1)}
                  className="syngo-btn px-1.5 py-1 font-bold"
                >
                  Кадр -1
                </button>
                <div className="syngo-inset flex items-center justify-center font-mono font-bold">
                  {cineFrame}/{TOTAL_CINE_FRAMES}
                </div>
                <button
                  type="button"
                  onClick={() => handleNextCineFrame(1)}
                  className="syngo-btn px-1.5 py-1 font-bold"
                >
                  Кадр +1
                </button>
                <button
                  type="button"
                  onClick={handleBolus}
                  className="syngo-btn-blue px-1.5 py-1 font-bold"
                >
                  Повтор
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );

  return (
    <div
      ref={rootRef}
      className={`flex flex-col ${
        isFullscreen || isMobileExpanded
          ? 'fixed inset-0 z-50 h-[100dvh] w-full max-w-full overflow-hidden bg-[#090b0f] pt-[env(safe-area-inset-top,0px)] pb-[env(safe-area-inset-bottom,0px)]'
          : useMobileAngio && props.fillContainer
            ? 'syngo-panel h-full min-h-0 min-w-0 max-w-full overflow-hidden transition-colors'
            : props.fillContainer
              ? 'syngo-panel h-full flex-1 min-h-0 min-w-0 max-w-full overflow-hidden rounded-md border shadow-sm transition-colors'
              : 'syngo-panel min-w-0 max-w-full rounded-md border shadow-sm transition-colors'
      }`}
    >
      {/* Мобильная верхняя строка (портрет С-дуги; в низком альбомном режиме и расширенном кадре скрыта) */}
      {useMobileAngio && !isLowLandscapeAngio && !isMobileExpanded && (
        <div className="syngo-panel flex shrink-0 items-center justify-between gap-2 border-b px-2 py-1">
          {!exercise && mobileCaseControls ? (
            <>
              <div className="flex min-w-0 items-center gap-1.5">
                <Radiation className="h-4 w-4 shrink-0 text-red-700 dark:text-red-400" />
                <span className="text-xs font-extrabold tracking-tight text-slate-900 dark:text-slate-100">
                  С-дуга
                </span>
              </div>
              <div className="flex min-w-0 items-center gap-1">
                <button
                  type="button"
                  aria-label="Выбрать случай"
                  aria-expanded={mobileOverlay === 'case'}
                  onClick={() => toggleMobileOverlay('case')}
                  className="syngo-btn flex min-h-[44px] max-w-[210px] items-center gap-1 px-2.5 text-xs font-bold"
                >
                  <span className="truncate">Случай · {mobileCaseControls.shortCaseLabel}</span>
                  <ChevronDown className="h-3.5 w-3.5 shrink-0" />
                </button>
                {mobileCaseControls.settingsButton}
              </div>
            </>
          ) : (
            <div className="flex min-h-[40px] w-full items-center justify-between gap-2 text-xs">
              <span className="font-bold text-slate-800 dark:text-slate-100">
                {mobileExerciseHint}
              </span>
            </div>
          )}
        </div>
      )}

      {/* Настольная шапка 3D-окна (в Анатомии 3D и встроенной тренировке; в настольной консоли КАГ объединена с правой панелью) */}
      {!useMobileAngio && !isDesktopAngioConsole && (
      <div className="syngo-panel flex flex-wrap items-center justify-between gap-1.5 border-b px-2 py-1.5 sm:gap-2 sm:px-3 sm:py-2">
        {!exercise && <div className="flex flex-wrap items-center gap-2">
          <div className="syngo-card flex gap-0.5 p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => handleSwitchMode('anatomy')}
              className={`px-2.5 py-0.5 font-bold ${
                viewMode === 'anatomy' ? 'syngo-btn-active' : 'syngo-btn'
              }`}
            >
              Анатомия 3D
            </button>
            <button
              type="button"
              onClick={() => handleSwitchMode('angio')}
              className={`flex items-center gap-1 px-2.5 py-0.5 font-bold ${
                viewMode === 'angio' ? 'syngo-btn-active' : 'syngo-btn'
              }`}
            >
              <Radiation className="h-3.5 w-3.5" />
              КАГ (С-дуга)
            </button>
          </div>

          <span
            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
              activeLesionType === 'none' || props.reperfused
                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                : activeLesionType === 'occlusion'
                  ? 'bg-red-50 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                  : 'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
            }`}
          >
            {activeLesionType === 'none'
              ? 'Норма TIMI 3'
              : props.reperfused
                ? 'ЧКВ · Стент · TIMI 3'
                : activeLesionType === 'occlusion'
                  ? 'Окклюзия · TIMI 0'
                  : activeLesionType === 'subocclusion'
                    ? 'Субокклюзия · TIMI 1–2'
                    : 'Крит. стеноз · TIMI 2–3'}
          </span>
        </div>}

        <div className="flex flex-wrap items-center gap-1 text-[11px]">
          {viewMode === 'angio' ? (
            <>
              <div className="syngo-card flex gap-0.5 p-0.5">
                {(['LCA', 'RCA', 'BOTH'] as AngioSystem[]).map((sys) => (
                  <button
                    key={sys}
                    type="button"
                    onClick={() => setAngioSystem(sys)}
                    className={`px-1.5 py-0.5 text-[10.5px] font-bold ${
                      angioSystem === sys ? 'syngo-btn-active' : 'syngo-btn'
                    }`}
                  >
                    {sys === 'LCA' ? 'ЛКА' : sys === 'RCA' ? 'ПКА' : 'Оба'}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={handleBolus}
                disabled={!loaded}
                title="Анимация заполнения контрастом от устья до зоны окклюзии"
                className="syngo-btn-blue flex items-center gap-1 px-2 py-0.5 font-bold"
              >
                <Play className="h-3 w-3 text-white" />
                Болюс
              </button>
              {exercise?.requireTwoViews && !exercise.revealed && (
                <button
                  type="button"
                  onClick={handleSaveExerciseReference}
                  disabled={!loaded || !savedView}
                  title="Зафиксировать текущий контрастированный кадр как ракурс 1 для сравнения"
                  className={`flex items-center gap-1 px-2 py-0.5 font-bold ${
                    exercise.referenceView ? 'syngo-btn-active' : 'syngo-btn'
                  }`}
                >
                  <Camera className="h-3 w-3" />
                  {exercise.referenceView ? 'Обновить ракурс 1' : 'Сохранить ракурс 1'}
                </button>
              )}
              {!exercise && <button
                type="button"
                onClick={() => setShowDistalGhost((v) => !v)}
                title="Показать бледный контур сосуда дистальнее тромба"
                className={syngoToggleBtn(showDistalGhost)}
              >
                Контур дист.
              </button>}
              <button
                type="button"
                onClick={() => setShowFluoroLandmarks((v) => !v)}
                title="Показать или скрыть позвоночник, грудную клетку, лёгкие и диафрагму"
                className={syngoToggleBtn(showFluoroLandmarks)}
              >
                Ориентиры
              </button>
              <button
                type="button"
                onClick={() => setShowCatheter((v) => !v)}
                title="Диагностический катетер в устье коронарной артерии (правый трансрадиальный доступ, RRA)"
                className={syngoToggleBtn(showCatheter)}
              >
                Катетер
              </button>
              {!exercise && activeLesionType === 'occlusion' && !props.reperfused && (
                <button
                  type="button"
                  onClick={cycleRentropGrade}
                  title={`${RENTROP_DESCRIPTIONS[rentropGrade].short}: ${RENTROP_DESCRIPTIONS[rentropGrade].detail}`}
                  className={syngoToggleBtn(rentropGrade > 0)}
                >
                  {RENTROP_DESCRIPTIONS[rentropGrade].short}
                </button>
              )}
            </>
          ) : null}

          {!exercise && <button
            type="button"
            onClick={cycleLabelMode}
            title={
              labelMode === 'active'
                ? 'Показана подпись активной артерии — нажмите, чтобы выключить подписи'
                : labelMode === 'off'
                  ? 'Подписи артерий выключены — нажмите, чтобы показать все подписи'
                  : 'Показаны все подписи артерий — нажмите, чтобы оставить только активную'
            }
            className={
              isSyngo
                ? `flex items-center gap-1 ${syngoToggleBtn(labelMode !== 'off')}`
                : `flex items-center gap-1 rounded-md border px-2 py-0.5 font-medium transition ${
                    labelMode === 'all'
                      ? 'border-red-600 bg-red-600 text-white shadow-sm'
                      : labelMode === 'active'
                        ? 'border-red-300 bg-red-50 text-red-700 hover:bg-red-100/70 dark:border-red-800 dark:bg-red-950/60 dark:text-red-300 dark:hover:bg-red-900/50'
                        : 'border-slate-200 bg-slate-50 text-slate-500 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400 dark:hover:bg-slate-700'
                  }`
            }
          >
            {labelMode === 'off' ? (
              <EyeOff className="h-3 w-3" />
            ) : (
              <Eye className="h-3 w-3" />
            )}
            {labelMode === 'active'
              ? 'Подпись'
              : labelMode === 'off'
                ? 'Подписи выкл.'
                : 'Все подписи'}
          </button>}

          <button
            type="button"
            onClick={() => setShowCArmHud((v) => !v)}
            title="Показать / скрыть схему положения С-дуги"
            className={
              isSyngo
                ? `flex items-center gap-1 ${syngoToggleBtn(showCArmHud)}`
                : `flex items-center gap-1 rounded-md border px-2 py-0.5 font-medium transition ${
                    showCArmHud
                      ? 'border-sky-400 bg-sky-50 text-sky-800 dark:border-sky-500/70 dark:bg-sky-950/60 dark:text-sky-200'
                      : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                  }`
            }
          >
            <Compass className="h-3 w-3" />
            С-дуга
          </button>

          <button
            type="button"
            onClick={() => setShowEcgStrip((v) => !v)}
            title={showEcgStrip ? 'Скрыть мини-ЭКГ внизу экрана' : 'Показать мини-ЭКГ внизу экрана'}
            className={
              isSyngo
                ? `flex items-center gap-1 ${syngoToggleBtn(showEcgStrip)}`
                : `flex items-center gap-1 rounded-md border px-2 py-0.5 font-medium transition ${
                    showEcgStrip
                      ? 'border-emerald-500 bg-emerald-50 text-emerald-800 dark:border-emerald-500/70 dark:bg-emerald-950/60 dark:text-emerald-200'
                      : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                  }`
            }
          >
            <Activity className="h-3 w-3" />
            ЭКГ
          </button>

          <button
            type="button"
            onClick={toggleFullscreen}
            title={isFullscreen ? 'Свернуть (Esc)' : 'Во весь экран'}
            className={
              isSyngo
                ? `flex items-center gap-1 px-2 py-0.5 font-bold ${isFullscreen ? 'syngo-btn-blue' : 'syngo-btn'}`
                : `flex items-center gap-1 rounded-md border px-2 py-0.5 font-medium transition ${
                    isFullscreen
                      ? 'border-sky-500 bg-sky-600 text-white shadow-sm hover:bg-sky-500'
                      : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                  }`
            }
          >
            {isFullscreen ? <Minimize2 className="h-3 w-3" /> : <Maximize2 className="h-3 w-3" />}
            {isFullscreen ? 'Свернуть' : 'Полный экран'}
          </button>
        </div>
      </div>
      )}

      {!useMobileAngio && !isDesktopAngioConsole && canPlaceStenosis && <label className="flex flex-wrap items-center gap-2 px-3 pt-2 text-xs font-semibold">
        Точка стеноза на КАГ
        <select aria-label="Точка стеноза на КАГ" value={pointOverride ?? ''} onChange={e => chooseStenosisPoint(e.target.value as CaseId)}
          className="rounded-md border border-slate-300 bg-white px-2 py-1 dark:border-slate-600 dark:bg-slate-800">
          <option value="">По сценарию · {ARTERY_LABELS[landmarks[props.activeCaseId]!.mesh].shortRu}</option>
          {stenosisPoints.map(id => <option key={id} value={id}>{ARTERY_LABELS[landmarks[id]!.mesh].shortRu}</option>)}
        </select>
      </label>}
      {!useMobileAngio && !exercise && !isFullscreen && !props.fillContainer && <p className="px-3 py-1.5 text-xs text-slate-500 dark:text-slate-400">{pointOverride
        ? 'КАГ показывает выбранную точку стеноза. ЭКГ и схема AHA относятся к исходному сценарию.'
        : '3D показывает поражённые сосуды; зоны миокарда — на схеме AHA.'}{props.dominance === 'left' ? ' Левый тип показан условно: форма сосудов фиксирована.' : ''}</p>}
      {/* Рабочая область: 3D-окно / квадратный детектор 1:1 + панель управления */}
      <div
        className={
          isLowLandscapeAngio
            ? 'flex min-h-0 flex-1 flex-row'
            : isSidebarLayout && !useMobileAngio
              ? 'flex min-h-0 flex-1 flex-col md:flex-row'
              : isFullscreen || isMobileExpanded || props.fillContainer
                ? 'flex min-h-0 flex-1 flex-col'
                : 'flex flex-col'
        }
      >
        {/* Внешнее поле ангиографа / анатомического окна */}
        <div
          style={viewMode === 'angio' ? { containerType: 'size' } : undefined}
          className={`relative flex items-center justify-center overflow-hidden ${
            useMobileAngio
              ? isMobileExpanded || props.fillContainer || isFullscreen
                ? 'min-h-0 flex-1'
                : 'aspect-square w-full max-h-[62dvh] flex-none'
              : isFullscreen || props.fillContainer
                ? viewMode === 'anatomy' && !isFullscreen
                  ? 'min-h-[320px] flex-1 lg:min-h-0'
                  : 'min-h-0 flex-1'
                : 'h-[360px] flex-none sm:h-[460px]'
          } ${
            viewMode === 'angio'
              ? useMobileAngio
                ? 'bg-[#090b0f] p-0'
                : isDesktopCompareActive
                  ? 'gap-3 bg-[#090b0f] p-2'
                  : 'bg-[#090b0f] p-0 sm:p-2'
              : 'bg-gradient-to-b from-slate-100 via-slate-50 to-slate-200 dark:from-slate-900 dark:via-slate-950 dark:to-slate-900'
          }`}
        >
          {/* Контейнер рамки ангиографа Siemens AXIOM-Artis (Живой кадр — всегда первый дочерний узел!) */}
          <div
            className={
              viewMode === 'angio'
                ? 'relative inline-flex items-stretch justify-center rounded-[2px] border border-[#2b303a] bg-[#0c0e14] p-[1.5px] shadow-[0_0_48px_rgba(0,0,0,0.95)] ring-1 ring-black'
                : 'relative h-full w-full'
            }
          >
            {/* 3D Canvas + Флюороскопический детектор 1:1 в рамке */}
            <div
              ref={canvasContainerRef}
              data-angio-detector={viewMode === 'angio' ? 'true' : undefined}
              onContextMenu={(e) => e.preventDefault()}
              style={
                viewMode === 'angio'
                  ? useMobileAngio
                    ? {
                        width: 'min(calc(100cqw - 4px), calc(100cqh - 4px))',
                        height: 'min(calc(100cqw - 4px), calc(100cqh - 4px))',
                      }
                    : isDesktopCompareActive
                      ? {
                          width: 'min(calc((100cqw - 56px) / 2), calc(100cqh - 16px))',
                          height: 'min(calc((100cqw - 56px) / 2), calc(100cqh - 16px))',
                        }
                      : {
                          width: 'min(calc(100cqw - 24px), calc(100cqh - 8px))',
                          height: 'min(calc(100cqw - 24px), calc(100cqh - 8px))',
                        }
                  : undefined
              }
              className={`relative touch-none overflow-hidden ${
                viewMode === 'angio'
                  ? 'fluoro-viewport bg-[#cecece] shadow-[inset_0_0_16px_rgba(0,0,0,0.45)]'
                  : 'h-full w-full'
              }`}
            >
              {!loaded && (
                <div className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 bg-slate-100/90 dark:bg-slate-950/90">
                  <div className="h-7 w-7 animate-spin rounded-full border-2 border-red-700 border-t-transparent" />
                  <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    Загрузка 3D-модели сердца...
                  </span>
                </div>
              )}

              {/* Синий пунктирный контур вдоль правого и нижнего края (как на Siemens Artis) */}
              {viewMode === 'angio' && (
                <>
                  <div
                    className="pointer-events-none absolute right-0 top-0 bottom-0 z-20 w-[2px]"
                    style={{
                      background:
                        'repeating-linear-gradient(to bottom, #1d4ed8 0px, #1d4ed8 2px, #030712 2px, #030712 5px)',
                      boxShadow: '0 0 3px rgba(37, 99, 235, 0.75)',
                    }}
                  />
                  <div
                    className="pointer-events-none absolute left-0 right-0 bottom-0 z-20 h-[2px]"
                    style={{
                      background:
                        'repeating-linear-gradient(to right, #1d4ed8 0px, #1d4ed8 2px, #030712 2px, #030712 5px)',
                      boxShadow: '0 0 3px rgba(37, 99, 235, 0.75)',
                    }}
                  />
                </>
              )}

              {viewMode === 'angio' && (
                <div
                  aria-hidden="true"
                  className="fluoro-detector pointer-events-none absolute inset-0 z-[1] overflow-hidden"
                  data-live={effectiveVisible && !savedView}
                />
              )}

              {/* HUD внутри детектора: в мобильной КАГ — минимальный HUD по углам, на десктопе — полный OSD Siemens AXIOM-Artis */}
              {viewMode === 'angio' ? (
                useMobileAngio ? (
                  <>
                    <div className="pointer-events-none absolute left-2 top-1.5 z-20 font-mono text-[11px] leading-tight text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.95),0_0_2px_rgba(0,0,0,0.9)]">
                      <div className="font-extrabold tracking-tight">{formattedLive.full}</div>
                      {rentropGrade > 0 && activeLesionType === 'occlusion' && !props.reperfused && (
                        <div className="mt-0.5 text-[10px] font-semibold text-amber-200">
                          Rentrop {rentropGrade} (донор: {donorSystem === 'RCA' ? 'ПКА' : 'ЛКА'})
                        </div>
                      )}
                    </div>

                    <div className="pointer-events-none absolute right-2 top-1.5 z-20 text-right font-mono text-[11px] leading-tight text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.95),0_0_2px_rgba(0,0,0,0.9)]">
                      <div className="font-bold">
                        {cineFrame}/{TOTAL_CINE_FRAMES}
                      </div>
                      {showDetectorTechInfo && (
                        <div className="mt-0.5 space-y-0.5 text-[9px] text-slate-100/90">
                          <div>{exercise ? 'Учебный случай' : CORONARY_CASES[props.activeCaseId].shortTitle}</div>
                          <div>1024×1024 · 15 f/s · HFS</div>
                          <div>WC 50 · WB 3100</div>
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      aria-label={isMobileExpanded ? 'Свернуть ангиограмму' : 'Развернуть ангиограмму'}
                      onClick={() => (isMobileExpanded ? closeMobileOverlay() : openMobileOverlay('expanded'))}
                      className={`absolute right-1.5 z-20 flex h-11 w-11 items-center justify-center rounded-md border border-slate-400/50 bg-slate-950/75 text-white shadow-md backdrop-blur-sm active:bg-slate-800 ${
                        showEcgStrip ? 'bottom-[48px]' : 'bottom-1.5'
                      }`}
                    >
                      {isMobileExpanded ? (
                        <Minimize2 className="h-5 w-5" />
                      ) : (
                        <Maximize2 className="h-5 w-5" />
                      )}
                    </button>
                  </>
                ) : (
                <>
                  <div className="pointer-events-none absolute left-2 top-1.5 z-20 font-mono text-[9.5px] leading-tight text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.95),0_0_2px_rgba(0,0,0,0.9)] sm:left-2.5 sm:top-2 sm:text-[11px]">
                    <div className="font-bold tracking-wide">
                      {isDesktopCompareActive && (
                        <span className="mr-1.5 rounded bg-sky-700/90 px-1 py-0.5 text-[9.5px] text-white">
                          ЖИВОЙ КАДР · {angioSystem === 'LCA' ? 'ЛКА' : angioSystem === 'RCA' ? 'ПКА' : 'Оба'}
                        </span>
                      )}
                      {exercise ? 'КАГ · Учебный случай' : CORONARY_CASES[props.activeCaseId].shortTitle}
                    </div>
                    <div className="text-slate-100/90">
                      1 - {cineFrame}/{TOTAL_CINE_FRAMES} · {(cineFrame / 15).toFixed(2)}s · 15 f/s
                    </div>
                  </div>

                  {showDetectorTechInfo && (
                    <>
                      <div className="pointer-events-none absolute left-1/2 top-1.5 z-20 -translate-x-1/2 font-mono text-[10px] font-bold text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.95)] sm:top-2 sm:text-xs">
                        H
                      </div>

                      <div className="pointer-events-none absolute right-2 top-1.5 z-20 text-right font-mono text-[9.5px] leading-tight text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.95),0_0_2px_rgba(0,0,0,0.9)] sm:right-2.5 sm:top-2 sm:text-[11px]">
                        <div className="font-semibold">НЕ-СИМЕНС А2</div>
                        <div className="text-slate-100/90">HFS</div>
                      </div>
                    </>
                  )}

                  <div
                    className={`pointer-events-none absolute right-2 z-20 text-right font-mono text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.95),0_0_2px_rgba(0,0,0,0.9)] leading-[1.15] sm:right-2.5 sm:leading-[1.2] ${
                      showEcgStrip ? 'bottom-[74px] sm:bottom-[94px]' : 'bottom-[2px]'
                    }`}
                  >
                    <div className="mb-0.5 text-[11px] font-extrabold tracking-tight text-white sm:mb-1 sm:text-sm">
                      {formattedLive.full}
                    </div>
                    {rentropGrade > 0 && activeLesionType === 'occlusion' && !props.reperfused && (
                      <div className="mb-0.5 text-[9px] font-semibold text-amber-200 sm:text-[10px]">
                        Rentrop {rentropGrade} (донор: {donorSystem === 'RCA' ? 'ПКА' : 'ЛКА'})
                      </div>
                    )}
                    {showDetectorTechInfo && (
                      <>
                        <div className="text-[9.5px] font-semibold sm:text-xs">1024 X 1024</div>
                        <div className="text-[8.5px] font-medium text-slate-200/90 sm:text-[9.5px]">EE 0%</div>
                        <div className="text-[8.5px] font-medium text-slate-200/90 sm:text-[9.5px]">AB 0%</div>
                        <div className="h-0.5 sm:h-1.5" />
                        <div className="text-[8.5px] font-medium text-slate-200/90 sm:text-[9.5px]">FLEX</div>
                        <div className="text-[8.5px] font-medium text-slate-200/90 sm:text-[9.5px]">WC&nbsp;&nbsp;&nbsp;&nbsp;50 [W 3706]</div>
                        <div className="text-[8.5px] font-medium text-slate-200/90 sm:text-[9.5px]">WB&nbsp;&nbsp;3100 [C 1687]</div>
                      </>
                    )}
                  </div>
                </>
                )
              ) : (
                <div className="pointer-events-none absolute left-2.5 top-2.5 z-20 flex flex-col gap-1">
                  <div className="rounded-lg border border-slate-200 bg-white/95 px-2.5 py-1.5 text-slate-800 shadow-sm dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-100">
                    <div className="font-mono text-sm font-extrabold tracking-tight text-slate-900 dark:text-slate-100">
                      {formattedLive.full}
                    </div>
                  </div>
                </div>
              )}

              <HeartCanvasViewport
                isVisible={effectiveVisible}
                activeCaseId={sceneCaseId}
                lesionType={activeLesionType}
                exercise={exercise}
                onSelectCase={canPlaceStenosis ? chooseStenosisPoint : props.onSelectCase}
                timeline={props.timeline}
                reperfused={props.reperfused}
                dominance={props.dominance}
                viewMode={viewMode}
                angioSystem={angioSystem}
                showDistalGhost={showDistalGhost}
                bolusNonce={bolusNonce}
                manualCineWave={manualCineWave}
                labelMode={labelMode}
                rentropGrade={rentropGrade}
                showFluoroLandmarks={showFluoroLandmarks}
                showCatheter={showCatheter}
                onLoaded={handleLoaded}
                targetAngles={targetAngles}
                commandNonce={commandNonce}
                recenterNonce={recenterNonce}
                instantMove={instantMove}
                onAnglesLiveChange={handleAnglesLiveChange}
                captureSnapshotRef={captureSnapshotRef}
              />

              {!showEcgStrip && !useMobileAngio && (
                <div
                  className={`pointer-events-none absolute bottom-1.5 left-2 z-20 hidden max-w-[50%] rounded-md px-1.5 py-0.5 text-[9.5px] sm:block ${
                    viewMode === 'angio'
                      ? 'text-white/70 [text-shadow:0_1px_2px_rgba(0,0,0,0.95)]'
                      : 'bg-white/94 text-slate-600 shadow-sm dark:bg-slate-900/90 dark:text-slate-300'
                  }`}
                >
                  ЛКМ — вращать · ПКМ — перемещать · Колесо — зум
                </div>
              )}

              {showEcgStrip && (
                <AngioEcgOverlay
                  viewMode={viewMode}
                  leadProfiles={ecgData.leadProfiles}
                  stageMods={ecgData.stageMods}
                  heartRate={ecgData.heartRate}
                  options={ecgData.options}
                  activeLead={activeStripLead}
                  onChangeLead={setActiveStripLead}
                  onClose={() => setShowEcgStrip(false)}
                />
              )}
            </div>

            {/* Правая полоса рамки с двумя кнопками Artis в нижнем углу (только на десктопе) */}
            {viewMode === 'angio' && !useMobileAngio && (
              <div
                className="flex w-[16px] flex-none flex-col justify-end border-l border-black/80 bg-[#0f1218] select-none"
                onWheel={(e) => {
                  e.preventDefault();
                  handleNextCineFrame(e.deltaY < 0 ? -1 : 1);
                }}
              >
                {/* Кнопка [▼] — следующий кадр (+1) */}
                <button
                  type="button"
                  title="Следующий кадр (+1) · Колёсико / ПКМ: назад (-1)"
                  onClick={() => handleNextCineFrame(1)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    handleNextCineFrame(-1);
                  }}
                  className="flex h-[14px] w-full items-center justify-center border-t border-l border-white/90 border-b border-r border-[#3a4050] bg-[#cbd2df] active:border-t-[#3a4050] active:border-l-[#3a4050] active:border-b-white active:border-r-white active:bg-[#b0b8c8]"
                >
                  <svg viewBox="0 0 16 16" className="h-[9px] w-[9px]">
                    <polygon points="3.5,4 12.5,4 8,11" fill="#000000" />
                  </svg>
                </button>
                {/* Кнопка [⮛] — запуск кинопрогона (Run) */}
                <button
                  type="button"
                  title="Воспроизведение серии (Run) / Перезапуск болюса"
                  onClick={handleBolus}
                  className="flex h-[14px] w-full items-center justify-center border-t border-l border-white/90 border-b border-r border-[#3a4050] bg-[#cbd2df] active:border-t-[#3a4050] active:border-l-[#3a4050] active:border-b-white active:border-r-white active:bg-[#b0b8c8]"
                >
                  <svg viewBox="0 0 16 16" className="h-[9px] w-[9px]">
                    <polygon points="3,2 13,2 8,8" fill="#000000" />
                    <rect x="2.5" y="11" width="11" height="2" fill="#000000" />
                  </svg>
                </button>
              </div>
            )}
          </div>

          {/* Двухосевая схема С-дуги вне боковой панели (только на десктопе) */}
          {showCArmHud && !isSidebarLayout && !useMobileAngio && (
            <div
              className={`pointer-events-none absolute z-20 hidden sm:block ${
                viewMode === 'angio' ? 'right-2.5 top-11' : 'right-2.5 top-2.5'
              }`}
            >
              <CArmDiagram
                angles={liveAngles}
                dark={viewMode === 'angio' || Boolean(props.isDark)}
                compact
              />
            </div>
          )}

          {/* Сохранённая проекция (Референс) слева в режиме сравнения на широком мониторе */}
          {isDesktopCompareActive && savedReference && (
            <div
              className="order-first relative inline-flex items-stretch justify-center rounded-[2px] border border-amber-500/45 bg-[#0c0e14] p-[1.5px] shadow-[0_0_36px_rgba(0,0,0,0.9)] ring-1 ring-black"
            >
              <div
                data-angio-reference="true"
                style={{
                  width: 'min(calc((100cqw - 56px) / 2), calc(100cqh - 16px))',
                  height: 'min(calc((100cqw - 56px) / 2), calc(100cqh - 16px))',
                }}
                className="fluoro-viewport relative overflow-hidden bg-[#cecece] shadow-[inset_0_0_16px_rgba(0,0,0,0.45)]"
              >
                <img
                  src={savedReference.imageDataUrl}
                  alt="Сохранённая проекция КАГ"
                  className="pointer-events-none h-full w-full select-none object-contain"
                />
                <div
                  aria-hidden="true"
                  className="fluoro-detector pointer-events-none absolute inset-0 z-[1] overflow-hidden"
                  data-live="false"
                />
                <div className="pointer-events-none absolute left-2 top-1.5 z-20 font-mono text-[10px] leading-tight text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.95),0_0_2px_rgba(0,0,0,0.9)] sm:left-2.5 sm:top-2 sm:text-[11px]">
                  <div className="inline-block rounded bg-amber-700/90 px-1.5 py-0.5 text-[9.5px] font-bold tracking-wide text-white">
                    РЕФЕРЕНС · {savedReference.basinLabel}
                  </div>
                  <div className="mt-0.5 font-bold text-slate-100">
                    {savedReference.caseTitle}
                  </div>
                </div>
                <div className="pointer-events-none absolute bottom-1.5 right-2 z-20 text-right font-mono text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.95),0_0_2px_rgba(0,0,0,0.9)] sm:bottom-2 sm:right-2.5">
                  <div className="text-[11px] font-extrabold tracking-tight sm:text-sm">
                    {savedReference.anglesText}
                  </div>
                  {savedReference.projectionLabel && (
                    <div className="text-[9.5px] font-semibold text-amber-200 sm:text-[10.5px]">
                      {savedReference.projectionLabel}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Сохранённый ракурс 1 в учебном задании на два ракурса КАГ */}
        {exercise?.requireTwoViews && (exercise.referenceView || savedReference) && (() => {
          const refAngleText = exercise.referenceView
            ? formatCArmAngles({
                laoDeg: exercise.referenceView.laoDeg,
                cranDeg: exercise.referenceView.cranDeg,
              }).full
            : savedReference!.anglesText;
          const refBasin = exercise.referenceView
            ? exercise.referenceView.system === 'LCA'
              ? 'ЛКА'
              : exercise.referenceView.system === 'RCA'
                ? 'ПКА'
                : 'Оба'
            : savedReference!.basinLabel;
          return (
            <div
              data-exercise-reference="true"
              className="syngo-card mx-2 mb-1.5 flex items-center gap-2.5 border-l-4 border-l-amber-500 px-2.5 py-1.5 text-xs"
            >
              {savedReference?.imageDataUrl && (
                <img
                  src={savedReference.imageDataUrl}
                  alt="Сохранённый ракурс 1"
                  className="h-14 w-14 shrink-0 rounded border border-slate-500/50 bg-[#090b0f] object-contain"
                />
              )}
              <div className="min-w-0 flex-1">
                <div className="font-bold text-amber-800 dark:text-amber-300">
                  Сохранённый ракурс 1 · {refBasin} · {refAngleText}
                </div>
                <div className="text-[11px] text-slate-600 dark:text-slate-300">
                  {savedView
                    ? `Текущий ракурс 2: ${formattedLive.full}`
                    : 'Поверните С-дугу минимум на 15° и нажмите «Болюс» для фиксации второго ракурса.'}
                </div>
              </div>
            </div>
          );
        })()}

        {/* Нижняя или боковая панель управления С-дугой, проекциями и справочником */}
        {!useMobileAngio ? (
          controlsPanel
        ) : !isMobileExpanded ? (
          isLowLandscapeAngio ? (
            <aside className="syngo-panel flex w-[252px] shrink-0 flex-col gap-1.5 overflow-y-auto border-l p-1.5 pr-[calc(0.375rem+env(safe-area-inset-right,0px))] sm:w-[268px]">
              {!exercise && mobileCaseControls ? (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-label="Выбрать случай"
                    aria-expanded={mobileOverlay === 'case'}
                    onClick={() => toggleMobileOverlay('case')}
                    className="syngo-btn flex min-h-[44px] min-w-0 flex-1 items-center justify-between gap-1 px-2 text-xs font-bold"
                  >
                    <span className="truncate">Случай · {mobileCaseControls.shortCaseLabel}</span>
                    <ChevronDown className="h-3.5 w-3.5 shrink-0" />
                  </button>
                  {mobileCaseControls.settingsButton}
                </div>
              ) : (
                <div className="syngo-card px-2 py-1.5 text-[11px] font-bold text-slate-800 dark:text-slate-100">
                  {mobileExerciseHint}
                </div>
              )}

              <div className="syngo-card grid grid-cols-3 gap-1 p-0.5">
                {(['LCA', 'RCA', 'BOTH'] as AngioSystem[]).map((sys) => (
                  <button
                    key={sys}
                    type="button"
                    onClick={() => setAngioSystem(sys)}
                    className={`min-h-[44px] px-1.5 text-xs font-bold ${
                      angioSystem === sys ? 'syngo-btn-active' : 'syngo-btn'
                    }`}
                  >
                    {sys === 'LCA' ? 'ЛКА' : sys === 'RCA' ? 'ПКА' : 'Оба'}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={handleBolus}
                disabled={!loaded}
                title="Анимация заполнения контрастом от устья до зоны окклюзии"
                className="syngo-btn-blue flex min-h-[44px] w-full items-center justify-center gap-1.5 px-3 text-xs font-bold"
              >
                <Play aria-hidden="true" className="h-3.5 w-3.5 text-white" />
                Болюс
              </button>

              {exercise?.requireTwoViews && !exercise.revealed && (
                <button
                  type="button"
                  onClick={handleSaveExerciseReference}
                  disabled={!loaded || !savedView}
                  className={`flex min-h-[44px] w-full items-center justify-center gap-1.5 px-3 text-xs font-bold ${
                    exercise.referenceView ? 'syngo-btn-active' : 'syngo-btn'
                  }`}
                >
                  <Camera className="h-3.5 w-3.5" />
                  {exercise.referenceView ? 'Обновить ракурс 1' : 'Сохранить ракурс 1'}
                </button>
              )}

              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  aria-label="Проекция"
                  aria-expanded={mobileOverlay === 'projection'}
                  onClick={() => toggleMobileOverlay('projection')}
                  className={`flex min-h-[44px] items-center justify-center gap-1 px-2 text-xs font-bold ${
                    mobileOverlay === 'projection' ? 'syngo-btn-active' : 'syngo-btn'
                  }`}
                >
                  <span className="truncate">Проекция</span>
                  {mobileOverlay === 'projection' ? (
                    <ChevronDown className="h-3.5 w-3.5 shrink-0" />
                  ) : (
                    <ChevronUp className="h-3.5 w-3.5 shrink-0" />
                  )}
                </button>
                <button
                  type="button"
                  aria-expanded={mobileOverlay === 'tools'}
                  onClick={() => toggleMobileOverlay('tools')}
                  className={`flex min-h-[44px] items-center justify-center gap-1 px-2 text-xs font-bold ${
                    mobileOverlay === 'tools' ? 'syngo-btn-active' : 'syngo-btn'
                  }`}
                >
                  Инструменты
                </button>
              </div>

              {mobileProjectionPanel}
            </aside>
          ) : (
            <div className="flex shrink-0 flex-col">
              {mobileProjectionPanel}
              <div className="syngo-panel shrink-0 space-y-1.5 border-t px-2 py-1.5">
                <div className="flex items-center gap-2">
                  <div className="syngo-card flex shrink-0 gap-0.5 p-0.5">
                    {(['LCA', 'RCA', 'BOTH'] as AngioSystem[]).map((sys) => (
                      <button
                        key={sys}
                        type="button"
                        onClick={() => setAngioSystem(sys)}
                        className={`min-h-[44px] min-w-[48px] px-2.5 text-xs font-bold ${
                          angioSystem === sys ? 'syngo-btn-active' : 'syngo-btn'
                        }`}
                      >
                        {sys === 'LCA' ? 'ЛКА' : sys === 'RCA' ? 'ПКА' : 'Оба'}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={handleBolus}
                    disabled={!loaded}
                    title="Анимация заполнения контрастом от устья до зоны окклюзии"
                    className="syngo-btn-blue flex min-h-[44px] flex-1 items-center justify-center gap-1.5 px-3 text-xs font-bold"
                  >
                    <Play aria-hidden="true" className="h-3.5 w-3.5 text-white" />
                    Болюс
                  </button>
                  {exercise?.requireTwoViews && !exercise.revealed && (
                    <button
                      type="button"
                      onClick={handleSaveExerciseReference}
                      disabled={!loaded || !savedView}
                      className={`flex min-h-[44px] shrink-0 items-center justify-center gap-1 px-2.5 text-xs font-bold ${
                        exercise.referenceView ? 'syngo-btn-active' : 'syngo-btn'
                      }`}
                    >
                      <Camera className="h-3.5 w-3.5" />
                      {exercise.referenceView ? 'Обновить ракурс 1' : 'Сохранить ракурс 1'}
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-label="Проекция"
                    aria-expanded={mobileOverlay === 'projection'}
                    onClick={() => toggleMobileOverlay('projection')}
                    className={`flex min-h-[44px] flex-1 items-center justify-between gap-1.5 px-2.5 text-xs font-bold ${
                      mobileOverlay === 'projection' ? 'syngo-btn-active' : 'syngo-btn'
                    }`}
                  >
                    <span className="truncate">
                      Проекция · {activeProjInfo.shortLabel}
                    </span>
                    {mobileOverlay === 'projection' ? (
                      <ChevronDown className="h-4 w-4 shrink-0" />
                    ) : (
                      <ChevronUp className="h-4 w-4 shrink-0" />
                    )}
                  </button>
                  <button
                    type="button"
                    aria-expanded={mobileOverlay === 'tools'}
                    onClick={() => toggleMobileOverlay('tools')}
                    className={`flex min-h-[44px] shrink-0 items-center justify-center px-3 text-xs font-bold ${
                      mobileOverlay === 'tools' ? 'syngo-btn-active' : 'syngo-btn'
                    }`}
                  >
                    Инструменты
                  </button>
                </div>
              </div>
            </div>
          )
        ) : null}
      </div>

      {/* Шторка «Инструменты» для мобильной С-дуги */}
      {useMobileAngio && mobileOverlay === 'tools' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Инструменты С-дуги"
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/55 sm:items-center"
          onClick={closeMobileOverlay}
        >
          <div
            className="syngo-panel safe-bottom safe-x flex max-h-[86dvh] w-full max-w-lg flex-col gap-3 overflow-y-auto rounded-t-lg border p-3 shadow-2xl sm:rounded-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-300/60 pb-2 dark:border-slate-700">
              <div className="flex items-center gap-1.5">
                <SlidersHorizontal className="h-4 w-4 text-sky-700 dark:text-sky-400" />
                <h2 className="text-sm font-bold">Инструменты С-дуги</h2>
              </div>
              <button
                type="button"
                aria-label="Закрыть инструменты"
                onClick={closeMobileOverlay}
                className="syngo-btn flex min-h-[44px] min-w-[44px] items-center justify-center px-2.5 text-xs font-bold"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div>
              <span className="syngo-tab">Киносерия и кадры</span>
              <div className="syngo-card grid grid-cols-4 gap-1.5 p-2 text-xs">
                <button
                  type="button"
                  onClick={() => handleNextCineFrame(-1)}
                  className="syngo-btn min-h-[44px] px-2 font-bold"
                >
                  Кадр -1
                </button>
                <div className="syngo-inset flex min-h-[44px] items-center justify-center font-mono text-xs font-bold">
                  {cineFrame}/{TOTAL_CINE_FRAMES}
                </div>
                <button
                  type="button"
                  onClick={() => handleNextCineFrame(1)}
                  className="syngo-btn min-h-[44px] px-2 font-bold"
                >
                  Кадр +1
                </button>
                <button
                  type="button"
                  onClick={() => {
                    handleBolus();
                    closeMobileOverlay();
                  }}
                  className="syngo-btn-blue min-h-[44px] px-2 font-bold"
                >
                  Повтор
                </button>
              </div>
            </div>

            <div>
              <span className="syngo-tab">Отображение на кадре</span>
              <div className="syngo-card grid grid-cols-2 gap-1.5 p-2 text-xs">
                <button
                  type="button"
                  onClick={() => setShowCatheter((v) => !v)}
                  className={`${showCatheter ? 'syngo-btn-active font-bold' : 'syngo-btn font-semibold'} min-h-[44px] px-2.5`}
                >
                  Катетер
                </button>
                <button
                  type="button"
                  onClick={() => setShowFluoroLandmarks((v) => !v)}
                  className={`${showFluoroLandmarks ? 'syngo-btn-active font-bold' : 'syngo-btn font-semibold'} min-h-[44px] px-2.5`}
                >
                  Ориентиры
                </button>
                <button
                  type="button"
                  onClick={() => setShowEcgStrip((v) => !v)}
                  className={`${showEcgStrip ? 'syngo-btn-active font-bold' : 'syngo-btn font-semibold'} min-h-[44px] px-2.5`}
                >
                  Луч ЭКГ
                </button>
                <button
                  type="button"
                  onClick={() => setShowDetectorTechInfo((v) => !v)}
                  className={`${showDetectorTechInfo ? 'syngo-btn-active font-bold' : 'syngo-btn font-semibold'} min-h-[44px] px-2.5`}
                >
                  Параметры ЭОП
                </button>
              </div>
            </div>

            <div>
              <span className="syngo-tab">Сосуды и подсказки</span>
              <div className="syngo-card space-y-2 p-2 text-xs">
                {exercise && !exercise.revealed ? (
                  <p className="text-slate-600 dark:text-slate-300">
                    Подписи сосудов и контур дистального русла станут доступны после фиксации ответа.
                  </p>
                ) : (
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={cycleLabelMode}
                      className={`${labelMode !== 'off' ? 'syngo-btn-active font-bold' : 'syngo-btn font-semibold'} min-h-[44px] px-2.5`}
                    >
                      {labelMode === 'active'
                        ? 'Подпись'
                        : labelMode === 'off'
                          ? 'Подписи выкл.'
                          : 'Все подписи'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowDistalGhost((v) => !v)}
                      className={`${showDistalGhost ? 'syngo-btn-active font-bold' : 'syngo-btn font-semibold'} min-h-[44px] px-2.5`}
                    >
                      Контур дист.
                    </button>
                    {!exercise && activeLesionType === 'occlusion' && !props.reperfused && (
                      <button
                        type="button"
                        onClick={cycleRentropGrade}
                        className={`${rentropGrade > 0 ? 'syngo-btn-active font-bold' : 'syngo-btn font-semibold'} col-span-2 min-h-[44px] px-2.5`}
                      >
                        Коллатерали: {RENTROP_DESCRIPTIONS[rentropGrade].short}
                      </button>
                    )}
                  </div>
                )}

                {!exercise && (
                  <>
                    <button
                      type="button"
                      onClick={() => setShowMobileCheatSheet((v) => !v)}
                      className="syngo-btn flex min-h-[44px] w-full items-center justify-between px-2.5 font-bold"
                    >
                      <span>Справочник проекции: {activeProjInfo.title}</span>
                      {showMobileCheatSheet ? (
                        <ChevronUp className="h-4 w-4 shrink-0" />
                      ) : (
                        <ChevronDown className="h-4 w-4 shrink-0" />
                      )}
                    </button>
                    {showMobileCheatSheet && (
                      <div className="space-y-1 rounded border border-amber-200 bg-amber-50/80 p-2 text-[11px] text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
                        <div className="font-semibold">{activeProjInfo.cheatSheet}</div>
                        <ul className="space-y-0.5 text-slate-700 dark:text-slate-300">
                          {activeProjInfo.whatIsVisible.map((line, i) => (
                            <li key={i}>• {line}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        closeMobileOverlay();
                        handleSwitchMode('anatomy');
                      }}
                      className="syngo-btn min-h-[44px] w-full px-2.5 font-bold"
                    >
                      Открыть 3D-анатомию
                    </button>
                  </>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={closeMobileOverlay}
              className="syngo-btn-red min-h-[44px] w-full px-3 text-xs font-bold"
            >
              Закрыть
            </button>
          </div>
        </div>
      )}

      {/* Шторка «Случай» для мобильной С-дуги в Атласе */}
      {useMobileAngio && !exercise && mobileCaseControls && mobileOverlay === 'case' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Выбор случая, доминирования и стадии"
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/55 sm:items-center"
          onClick={closeMobileOverlay}
        >
          <div
            className="syngo-panel safe-bottom safe-x flex max-h-[88dvh] w-full max-w-lg flex-col gap-3 overflow-y-auto rounded-t-lg border p-3 shadow-2xl sm:rounded-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-300/60 pb-2 dark:border-slate-700">
              <h2 className="text-sm font-bold">Случай, бассейн и стадия</h2>
              <button
                type="button"
                aria-label="Закрыть выбор случая"
                onClick={closeMobileOverlay}
                className="syngo-btn flex min-h-[44px] min-w-[44px] items-center justify-center px-2.5 text-xs font-bold"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-2 text-xs">
              <select
                aria-label="Клинический сценарий"
                value={mobileCaseControls.manualMode ? 'custom' : mobileCaseControls.activeCaseId}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val !== 'custom') {
                    mobileCaseControls.onSelectCase(val as CaseId);
                  }
                }}
                className="syngo-select min-h-[44px] w-full px-2.5 py-1.5 text-xs font-semibold"
              >
                {mobileCaseControls.manualMode && (
                  <option value="custom">Ручной подбор по отведениям</option>
                )}
                <optgroup label="ИМ с подъёмом ST (ИМпST / STEMI)">
                  {STEMI_CASES.map((id) => (
                    <option key={id} value={id}>
                      {getAtlasScenario(id).title}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="ОКСбпST: ИМбпST и особые ЭКГ-паттерны">
                  {NSTEMI_CASES.map((id) => (
                    <option key={id} value={id}>
                      {getAtlasScenario(id).title}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Блокады и мимики STEMI">
                  {MIMIC_CASES.map((id) => (
                    <option key={id} value={id}>
                      {getAtlasScenario(id).title}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Без острой патологии">
                  <option value="normal">{CORONARY_CASES.normal.shortTitle}</option>
                </optgroup>
              </select>

              <div className="flex flex-wrap gap-1">
                {[...STEMI_CASES, ...NSTEMI_CASES, ...MIMIC_CASES, 'normal' as CaseId].map((id) => {
                  const active = !mobileCaseControls.manualMode && mobileCaseControls.activeCaseId === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => mobileCaseControls.onSelectCase(id)}
                      className={`${active ? 'syngo-btn-red' : 'syngo-btn'} min-h-[38px] px-2 text-[11px] font-bold`}
                    >
                      {CHIP_LABELS[id] ?? getAtlasScenario(id).title}
                    </button>
                  );
                })}
              </div>

              {mobileCaseControls.manualMode && (
                <button
                  type="button"
                  onClick={mobileCaseControls.onResetManual}
                  className="syngo-btn min-h-[44px] w-full px-3 text-xs font-bold"
                >
                  Сбросить ручной выбор отведений
                </button>
              )}

              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => mobileCaseControls.onChangeDominance('right')}
                  className={`min-h-[44px] px-2.5 text-xs font-bold ${
                    mobileCaseControls.dominance === 'right' ? 'syngo-btn-active' : 'syngo-btn'
                  }`}
                >
                  Правый тип
                </button>
                <button
                  type="button"
                  onClick={() => mobileCaseControls.onChangeDominance('left')}
                  className={`min-h-[44px] px-2.5 text-xs font-bold ${
                    mobileCaseControls.dominance === 'left' ? 'syngo-btn-active' : 'syngo-btn'
                  }`}
                >
                  Левый тип
                </button>
              </div>

              {canPlaceStenosis && (
                <label className="flex flex-col gap-1 font-semibold">
                  <span>Точка стеноза на КАГ</span>
                  <select
                    aria-label="Точка стеноза на КАГ"
                    value={pointOverride ?? ''}
                    onChange={(e) => chooseStenosisPoint(e.target.value as CaseId)}
                    className="syngo-select min-h-[44px] px-2.5 py-1 text-xs"
                  >
                    <option value="">По сценарию · {ARTERY_LABELS[landmarks[props.activeCaseId]!.mesh].shortRu}</option>
                    {stenosisPoints.map((id) => (
                      <option key={id} value={id}>
                        {ARTERY_LABELS[landmarks[id]!.mesh].shortRu}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>

            <TimelineBar
              caseId={mobileCaseControls.effectiveCaseId}
              timeline={mobileCaseControls.timeline}
              onChangeTimeline={mobileCaseControls.onChangeTimeline}
              reperfused={mobileCaseControls.reperfused}
              onToggleReperfused={mobileCaseControls.onToggleReperfused}
              isPathological={mobileCaseControls.isPathological}
              category={mobileCaseControls.category}
              lesionType={mobileCaseControls.lesionType}
            />

            <button
              type="button"
              onClick={closeMobileOverlay}
              className="syngo-btn-red min-h-[44px] w-full px-3 text-xs font-bold"
            >
              Закрыть
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export const Heart3D = React.memo(Heart3DComponent);
