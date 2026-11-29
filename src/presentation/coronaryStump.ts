import { BufferAttribute, Mesh, Vector3 } from 'three';
import type { Dominance } from '../core/types';
import type { ArterySegment } from './segmentedHeart';

const STUMP_LENGTH_METRES = 0.004;

/** Короткий участок контрастируемого просвета от стыка с вышележащей артерией. */
export function createCoronaryStump(
  segment: ArterySegment,
  dominance: Dominance,
  meshes: Record<string, Mesh>,
  sceneScale: number,
) {
  const terminalParent = dominance === 'left' ? 'LCx' : 'RCA_dist';
  const parentNames: Partial<Record<ArterySegment, ArterySegment>> = {
    LAD_prox: 'LMCA',
    LAD_mid: 'LAD_prox',
    LAD_dist: 'LAD_mid',
    D1: 'LAD_prox',
    LCx: 'LMCA',
    RCA_dist: 'RCA_mid',
    PDA: terminalParent,
    PLB: terminalParent,
  };
  const parentName = parentNames[segment];
  if (!parentName) return;
  const mesh = meshes[segment];
  const parent = meshes[parentName];
  const positions = mesh.geometry.getAttribute('position');
  const upstream = parent.geometry.getAttribute('position');
  const key = (point: Vector3) => point.toArray().map(value => value.toFixed(5)).join(',');
  const point = new Vector3();
  const seam = new Set<string>();
  for (let i = 0; i < upstream.count; i++) seam.add(key(point.fromBufferAttribute(upstream, i)));

  // В GLB одна точка может храниться несколькими вершинами с разными нормалями.
  const nodes: Vector3[] = [];
  const nodeByKey = new Map<string, number>();
  const vertexNodes = Array.from({ length: positions.count }, (_, i) => {
    point.fromBufferAttribute(positions, i);
    const id = key(point);
    const existing = nodeByKey.get(id);
    if (existing !== undefined) return existing;
    nodeByKey.set(id, nodes.length);
    return nodes.push(point.clone()) - 1;
  });
  const neighbors = nodes.map(() => new Set<number>());
  const indices = mesh.geometry.getIndex();
  const triangleCount = (indices?.count ?? positions.count) / 3;
  for (let i = 0; i < triangleCount * 3; i += 3) {
    const triangle = [0, 1, 2].map(offset => vertexNodes[indices ? indices.getX(i + offset) : i + offset]);
    triangle.forEach((from, corner) => {
      const to = triangle[(corner + 1) % 3];
      neighbors[from].add(to);
      neighbors[to].add(from);
    });
  }

  const length = STUMP_LENGTH_METRES * sceneScale / mesh.getWorldScale(point).x;
  const distances = nodes.map(node => seam.has(key(node)) ? 0 : Infinity);
  const pending = new Set(distances.flatMap((distance, i) => distance === 0 ? [i] : []));
  for (const from of pending) {
    pending.delete(from);
    for (const to of neighbors[from]) {
      const distance = distances[from] + nodes[from].distanceTo(nodes[to]);
      if (distance >= distances[to]) continue;
      distances[to] = distance;
      // За срезом нужны только вершины соседних треугольников для интерполяции в шейдере.
      if (distance < length) pending.add(to);
    }
  }

  const center = new Vector3();
  let intersections = 0;
  for (const [from, distance] of distances.entries()) {
    if (distance >= length) continue;
    for (const to of neighbors[from]) {
      if (distances[to] < length) continue;
      center.add(point.copy(nodes[from]).lerp(nodes[to], (length - distance) / (distances[to] - distance)));
      intersections++;
    }
  }
  if (!intersections) return;
  const cut = new BufferAttribute(Float32Array.from(vertexNodes, node => Math.min(distances[node] / length, 8)), 1);
  return { cut, center: center.divideScalar(intersections) };
}
