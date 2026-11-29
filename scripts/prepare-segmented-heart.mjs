// Обновление ориентиров после повторного экспорта GLB правого или левого типа из Houdini.
import fs from 'node:fs';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { Vector3 } from 'three';

const RIGHT_PARENT = {
  LMCA: null, LAD_prox: 'LMCA', LAD_mid: 'LAD_prox', LAD_dist: 'LAD_mid',
  D1: 'LAD_prox', D2: 'LAD_mid', LCx: 'LMCA', OM1: 'LCx',
  RCA_prox: null, RCA_mid: 'RCA_prox', RCA_dist: 'RCA_mid', PDA: 'RCA_dist', PLB: 'RCA_dist',
};

const LEFT_PARENT = {
  ...RIGHT_PARENT,
  PDA: 'LCx',
  PLB: 'LCx',
};

// Небольшое смещение маркеров терминальных ветвей от карины бифуркации, чтобы сферы ЗБВ (PLB) и ЗМЖВ (PDA) не накладывались.
const RIGHT_MARKER_OFFSET = { PLB: 0.12, PDA: 0.28 };
const LEFT_MARKER_OFFSET = { PLB: 0.12, PDA: 0.15 };

// Сечения основного ствола ПКА непосредственно перед границей RCA_prox / RCA_mid.
// Координаты сняты с рабочих GLB. При замене модели нужно заново сверить эти сечения.
const RIGHT_RCA_PROX_AXIS = [[0.0087475, 0.6484793, 0.0992165], [0.0044246, 0.6452388, 0.1018187]];
const LEFT_RCA_PROX_AXIS = [[-0.0184594, 0.1468704, 0.2685864], [-0.0324000, 0.1372132, 0.2763325]];

const key = v => v.toArray().map(x => x.toFixed(6)).join(',');
const mean = a => a.reduce((s, v) => s.add(v), new Vector3()).divideScalar(a.length);

async function extractGeometry(glbPath, parentMap, markerOffsets, rcaProxAxis) {
  const file = fs.readFileSync(glbPath);
  const { scene } = await new GLTFLoader().parseAsync(
    file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength),
    ''
  );
  const meshes = {};
  scene.traverse(m => { if (m.isMesh) meshes[m.name] = m; });

  const points = {};
  for (const [name, m] of Object.entries(meshes)) {
    const p = m.geometry.attributes.position;
    points[name] = Array.from({ length: p.count }, (_, i) => new Vector3().fromBufferAttribute(p, i));
  }

  const output = {};
  for (const [name, up] of Object.entries(parentMap)) {
    const p = points[name];
    if (!p || !p.length) throw new Error(`Отсутствует меш ${name} в ${glbPath}`);
    const center = mean(p);
    let entry = null;
    if (up) {
      const set = new Set(points[up].map(key));
      const boundary = p.filter(v => set.has(key(v)));
      entry = boundary.length ? mean(boundary) : null;
    }
    if (!entry) {
      const sorted = [...p].sort((a, b) => b.y - a.y);
      entry = mean(sorted.slice(0, Math.max(3, Math.floor(p.length * 0.015))));
    }
    const direction = center.clone().sub(entry).normalize();
    const end = p.reduce(
      (best, v) => v.clone().sub(entry).dot(direction) > best.clone().sub(entry).dot(direction) ? v : best,
      p[0]
    );
    const frac = markerOffsets[name] ?? 0;
    let anchor;
    let markerTangent = direction;
    if (name === 'RCA_prox') {
      const [start, end] = rcaProxAxis.map(point => new Vector3(...point));
      const center = start.clone().lerp(end, 0.5);
      anchor = p.reduce((best, v) => v.distanceToSquared(center) < best.distanceToSquared(center) ? v : best, p[0]);
      markerTangent = end.sub(start).normalize();
    } else if (frac > 0) {
      const maxProj = Math.max(...p.map(v => v.clone().sub(entry).dot(direction)));
      const sliceAt = f => p.filter(v => Math.abs(v.clone().sub(entry).dot(direction) - maxProj * f) < maxProj * 0.035);
      const slice = sliceAt(frac);
      const targetPt = slice.length ? mean(slice) : entry;
      const pool = slice.length ? slice : p;
      anchor = pool.reduce(
        (best, v) => v.distanceToSquared(targetPt) < best.distanceToSquared(targetPt) ? v : best,
        pool[0]
      );
      const prevSlice = sliceAt(Math.max(0.01, frac - 0.06));
      const nextSlice = sliceAt(Math.min(0.95, frac + 0.06));
      if (prevSlice.length && nextSlice.length) {
        const localDir = mean(nextSlice).sub(mean(prevSlice));
        if (localDir.lengthSq() > 1e-8) markerTangent = localDir.normalize();
      }
    } else {
      // Маркер ставится на реальную вершину входного сечения сегмента.
      anchor = p.reduce(
        (best, v) => v.distanceToSquared(entry) < best.distanceToSquared(entry) ? v : best,
        p[0]
      );
    }
    output[name] = {
      entry: entry.toArray(),
      end: end.toArray(),
      marker: anchor.toArray(),
      tangent: markerTangent.toArray(),
      ...(name === 'RCA_prox' ? { stenosisAxis: rcaProxAxis } : {}),
    };
  }
  return output;
}

const rightPath = process.argv[2] ?? 'public/models/heart/heart_segmented.glb';
const leftPath = process.argv[3] ?? 'public/models/heart/heart_artery_left_type.glb';

const rightGeometry = await extractGeometry(rightPath, RIGHT_PARENT, RIGHT_MARKER_OFFSET, RIGHT_RCA_PROX_AXIS);
const leftGeometry = await extractGeometry(leftPath, LEFT_PARENT, LEFT_MARKER_OFFSET, LEFT_RCA_PROX_AXIS);

const tsSource =
  '// Геометрические ориентиры из heart_segmented.glb (правый тип) и heart_artery_left_type.glb (левый тип); координаты исходного экспорта Houdini.\n' +
  `export const HEART_SEGMENT_GEOMETRY = ${JSON.stringify(rightGeometry, null, 2)} as const;\n\n` +
  `export const HEART_SEGMENT_GEOMETRY_LEFT = ${JSON.stringify(leftGeometry, null, 2)} as const;\n\n` +
  "export function getHeartSegmentGeometry(dominance: 'right' | 'left') {\n" +
  "  return dominance === 'left' ? HEART_SEGMENT_GEOMETRY_LEFT : HEART_SEGMENT_GEOMETRY;\n" +
  '}\n';

fs.writeFileSync('src/presentation/heartSegmentGeometry.ts', tsSource);
console.log('right:', Object.keys(rightGeometry).length, 'left:', Object.keys(leftGeometry).length);
