import { BufferAttribute, BufferGeometry, Vector3 } from 'three';
import type { Dominance } from '../core/types';
import { getHeartSegmentGeometry } from './heartSegmentGeometry';
import type { ArterySegment } from './segmentedHeart';

type Point = readonly [number, number, number];
type LumenAxis = readonly [Point, Point];

// Центры двух поперечных сечений просвета в локальных координатах соответствующего GLB.
// Концы находятся внутри сегмента, чтобы сужение плавно сходило к исходному диаметру до стыка.
const axes: Record<Dominance, Partial<Record<ArterySegment, LumenAxis>>> = {
  right: {
    PDA: [[0.005993, 0.557784, 0.053780], [0.009291, 0.561815, 0.045970]],
    PLB: [[-0.010701, 0.556063, 0.093996], [-0.004436, 0.552320, 0.103154]],
    LCx: [[0.063072, 0.646355, 0.059181], [0.061027, 0.639459, 0.046668]],
    D1: [[0.089163, 0.610634, 0.089601], [0.093040, 0.601838, 0.095334]],
    LAD_dist: [[0.093419, 0.588850, 0.125513], [0.090892, 0.580892, 0.134234]],
    RCA_dist: [[-0.017757, 0.597655, 0.107817], [-0.019050, 0.587976, 0.103602]],
    LAD_mid: [[0.086720, 0.615663, 0.095269], [0.088661, 0.609861, 0.103963]],
    LAD_prox: [[0.065473, 0.646525, 0.065852], [0.071694, 0.638352, 0.069108]],
    LMCA: [[0.054208, 0.662217, 0.055601], [0.059120, 0.655249, 0.062128]],
  },
  left: {
    RCA_dist: [[-0.159607, -0.101871, 0.355824], [-0.161843, -0.172724, 0.348513]],
    PLB: [[0.167687, -0.408097, 0.127233], [0.190285, -0.442397, 0.177090]],
    PDA: [[0.020451, -0.404392, 0.219784], [0.022225, -0.419452, 0.280929]],
    LAD_dist: [[0.397459, -0.089330, 0.582958], [0.373415, -0.116246, 0.636948]],
    D1: [[0.418710, -0.038296, 0.366288], [0.430828, -0.072953, 0.413482]],
    LAD_mid: [[0.400139, -0.003971, 0.383994], [0.399379, -0.019140, 0.438708]],
    LMCA: [[0.282386, 0.159444, 0.076942], [0.300423, 0.134755, 0.126185]],
    LCx: [[0.322487, 0.083252, 0.123671], [0.324458, 0.033186, 0.074851]],
    LAD_prox: [[0.326839, 0.100305, 0.163085], [0.354624, 0.065282, 0.199468]],
  },
};

export function getStenosisAxis(dominance: Dominance, mesh: ArterySegment) {
  if (mesh === 'RCA_prox') return getHeartSegmentGeometry(dominance).RCA_prox.stenosisAxis;
  return axes[dominance][mesh];
}

/** После точки поражения в RCA_prox остаётся короткий участок ствола до стыка с RCA_mid. */
export function getProximalRcaDistalMask(geometry: BufferGeometry, dominance: Dominance) {
  const [start, end] = getHeartSegmentGeometry(dominance).RCA_prox.stenosisAxis;
  const center = new Vector3(...start).lerp(new Vector3(...end), 0.5);
  const direction = new Vector3(...end).sub(new Vector3(...start));
  const length = direction.length();
  direction.divideScalar(length);
  const positions = geometry.getAttribute('position');
  const offset = new Vector3();
  const mask = new Uint8Array(positions.count);
  for (let i = 0; i < positions.count; i++) {
    offset.fromBufferAttribute(positions, i).sub(center);
    const along = offset.dot(direction);
    offset.addScaledVector(direction, -along);
    mask[i] = Number(along > 0 && along < 1.1 * length && offset.lengthSq() <= length * length / 4);
  }
  return mask;
}

export function createStenosedLumen(source: BufferGeometry, axis: LumenAxis, lesion: 'stenosis' | 'subocclusion') {
  const geometry = source.clone();
  const positions = geometry.getAttribute('position');
  const start = new Vector3(...axis[0]);
  const direction = new Vector3(...axis[1]).sub(start);
  const length = direction.length();
  direction.divideScalar(length);
  const offset = new Vector3();
  const radial = new Vector3();
  const proximal = new Uint8Array(positions.count);
  const narrowing = lesion === 'subocclusion' ? 0.84 : 0.70;
  for (let i = 0; i < positions.count; i++) {
    offset.fromBufferAttribute(positions, i).sub(start);
    const along = offset.dot(direction);
    const t = along / length;
    proximal[i] = Number(t < 0.5 && offset.lengthSq() < 4 * length * length);
    if (t <= 0 || t >= 1) continue;
    radial.copy(offset).addScaledVector(direction, -along);
    if (radial.lengthSq() > length * length * 0.25) continue;
    const weight = narrowing * Math.sin(Math.PI * t) ** 2;
    offset.add(start).addScaledVector(radial, -weight);
    positions.setXYZ(i, offset.x, offset.y, offset.z);
  }
  geometry.setAttribute('proximalToStenosis', new BufferAttribute(proximal, 1));
  geometry.computeVertexNormals();
  return geometry;
}
