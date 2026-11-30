// Проверки контракта между экспортом Houdini, маркерами и бассейнами КАГ (правый и левый типы).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
require.extensions['.ts'] = (module, filename) => {
  module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText, filename);
};
const { HEART_LANDMARKS, getHeartLandmarks } = require('../src/presentation/heartLandmarks.ts');
const {
  ARTERY_SEGMENTS,
  affectedArterySegments,
  getCollateralDonorSystem,
  segmentContrastDistance,
  segmentRetrogradeDistance,
} = require('../src/presentation/segmentedHeart.ts');
const { getHeartSegmentGeometry } = require('../src/presentation/heartSegmentGeometry.ts');
const { CASE_ORDER, CORONARY_CASES } = require('../src/core/content/coronaryCases.ts');
const { createDiaphragmGeometry } = require('../src/presentation/diaphragm.ts');
const { createAnatomicalHeartPoseGroup } = require('../src/presentation/heartAnatomicalPose.ts');
const { createStenosedLumen, getProximalRcaDistalMask, getStenosisAxis } = require('../src/presentation/coronaryStenosis.ts');
const { createCoronaryStump } = require('../src/presentation/coronaryStump.ts');

function getVertexKeySet(mesh) {
  const p = mesh.geometry.attributes.position;
  const set = new Set();
  for (let i = 0; i < p.count; i++) {
    set.add(`${p.getX(i).toFixed(5)},${p.getY(i).toFixed(5)},${p.getZ(i).toFixed(5)}`);
  }
  return set;
}

function countSharedVertices(meshA, meshB) {
  const a = getVertexKeySet(meshA);
  const b = getVertexKeySet(meshB);
  let count = 0;
  for (const key of a) if (b.has(key)) count++;
  return count;
}

function minDistanceBetweenMeshes(meshA, meshB) {
  const pa = meshA.geometry.attributes.position;
  const pb = meshB.geometry.attributes.position;
  let bestSq = Infinity;
  for (let i = 0; i < pa.count; i++) {
    const ax = pa.getX(i), ay = pa.getY(i), az = pa.getZ(i);
    for (let j = 0; j < pb.count; j++) {
      const dx = ax - pb.getX(j);
      const dy = ay - pb.getY(j);
      const dz = az - pb.getZ(j);
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < bestSq) bestSq = d2;
    }
  }
  return Math.sqrt(bestSq);
}

function countConnectedComponents(mesh) {
  const g = mesh.geometry;
  const pos = g.attributes.position;
  const idx = g.index;
  const triCount = idx ? idx.count / 3 : pos.count / 3;
  const vKey = new Int32Array(pos.count);
  const kMap = new Map();
  for (let i = 0; i < pos.count; i++) {
    const s = `${pos.getX(i).toFixed(5)},${pos.getY(i).toFixed(5)},${pos.getZ(i).toFixed(5)}`;
    let id = kMap.get(s);
    if (id === undefined) {
      id = kMap.size;
      kMap.set(s, id);
    }
    vKey[i] = id;
  }
  const adj = Array.from({ length: kMap.size }, () => []);
  for (let t = 0; t < triCount; t++) {
    const a = vKey[idx ? idx.getX(3 * t) : 3 * t];
    const b = vKey[idx ? idx.getX(3 * t + 1) : 3 * t + 1];
    const c = vKey[idx ? idx.getX(3 * t + 2) : 3 * t + 2];
    adj[a].push(b, c);
    adj[b].push(a, c);
    adj[c].push(a, b);
  }
  const vis = new Uint8Array(kMap.size);
  let comps = 0;
  for (let s = 0; s < kMap.size; s++) {
    if (vis[s]) continue;
    comps++;
    const q = [s];
    vis[s] = 1;
    while (q.length) {
      const u = q.pop();
      for (const v of adj[u]) {
        if (!vis[v]) {
          vis[v] = 1;
          q.push(v);
        }
      }
    }
  }
  return comps;
}

async function loadModel(name) {
  const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
  const bytes = fs.readFileSync(path.join(__dirname, '../public/models/heart', name));
  return (await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '')).scene;
}

test('При ИМпST контрастируемая культя доходит до среза в обеих моделях', async () => {
  const { Vector3 } = require('three');
  for (const dominance of ['right', 'left']) {
    const scene = await loadModel(dominance === 'right' ? 'heart_segmented.glb' : 'heart_artery_left_type.glb');
    const meshes = {};
    scene.traverse(node => { if (node.isMesh) meshes[node.name] = node; });
    for (const id of CASE_ORDER.filter(id => CORONARY_CASES[id].category === 'stemi' && id !== 'rca_prox')) {
      const segment = getHeartLandmarks(dominance)[id].mesh;
      const stump = createCoronaryStump(segment, dominance, meshes, 1);
      assert.ok(stump, `${dominance}: ${id}`);
      assert.equal(stump.cut.count, meshes[segment].geometry.attributes.position.count);
      assert.ok(stump.cut.array.includes(0), `${segment}: не заполнен стык с проксимальной артерией`);
      assert.ok(stump.cut.array.some(distance => distance > 1), `${segment}: не прекращено заполнение дистального русла`);
      const entry = new Vector3(...getHeartSegmentGeometry(dominance)[segment].entry);
      const worldLength = meshes[segment].localToWorld(entry).distanceTo(meshes[segment].localToWorld(stump.center.clone()));
      // Длина культи измеряется по сетке. Прямая от входа до среза зависит от изгиба сосуда.
      assert.ok(worldLength > 0.001 && worldLength < 0.006, `${dominance}: ${segment}, ${worldLength} м`);
    }
  }
});

test('Стеноз и субокклюзия сужают просвет только в заданном участке обеих моделей', async () => {
  const { Vector3 } = require('three');
  for (const dominance of ['right', 'left']) {
    const scene = await loadModel(dominance === 'right' ? 'heart_segmented.glb' : 'heart_artery_left_type.glb');
    for (const [id, landmark] of Object.entries(getHeartLandmarks(dominance))) {
      const presetLesion = CORONARY_CASES[id].lesionType;
      if (landmark.replacesBaseMarker && presetLesion === 'occlusion') continue;
      const lesion = presetLesion === 'subocclusion' ? 'subocclusion' : 'stenosis';
      const segment = getHeartLandmarks(dominance)[id].mesh;
      assert.equal(segment, affectedArterySegments(id, dominance)[0]);
      const original = scene.getObjectByName(segment).geometry;
      const axis = getStenosisAxis(dominance, segment);
      assert.ok(axis, id);
      const geometry = createStenosedLumen(original, axis, lesion);
      const start = new Vector3(...axis[0]);
      const direction = new Vector3(...axis[1]).sub(start);
      const length = direction.length();
      direction.normalize();
      let waistVertices = 0;
      const before = original.getAttribute('position');
      const after = geometry.getAttribute('position');
      for (let i = 0; i < before.count; i++) {
        const a = new Vector3().fromBufferAttribute(before, i).sub(start);
        const b = new Vector3().fromBufferAttribute(after, i).sub(start);
        const along = a.dot(direction);
        const t = along / length;
        const radius = a.clone().addScaledVector(direction, -along).length();
        if (t <= 0 || t >= 1 || radius > length / 2) assert.deepEqual(a, b);
        else if (Math.abs(t - 0.5) < 0.1) {
          const fraction = b.addScaledVector(direction, -along).length() / radius;
          assert.ok(fraction > 0.1 && fraction < (lesion === 'subocclusion' ? 0.26 : 0.39), id);
          waistVertices++;
        }
      }
      assert.ok(waistVertices >= 3, `${dominance} ${id}: нет вершин в горловине`);
      if (segment === 'RCA_prox') {
        const nextSegment = scene.getObjectByName('RCA_mid');
        const seam = getVertexKeySet(nextSegment);
        const distal = getProximalRcaDistalMask(original, dominance);
        const marker = new Vector3(...landmark.localPos);
        let seamCount = 0;
        let markerDistance = Infinity;
        for (let i = 0; i < before.count; i++) {
          const vertex = new Vector3().fromBufferAttribute(before, i);
          const key = vertex.toArray().map(value => value.toFixed(5)).join(',');
          if (!seam.has(key)) continue;
          seamCount++;
          markerDistance = Math.min(markerDistance, marker.distanceTo(vertex));
          assert.equal(distal[i], 1, `${dominance}: стык должен быть за поражением`);
          assert.deepEqual(new Vector3().fromBufferAttribute(after, i), vertex, `${dominance}: нарушен стык ПКА`);
        }
        assert.ok(seamCount > 0 && markerDistance < length, `${dominance}: маркер ПКА далеко от стыка`);
        assert.ok(distal.includes(0), `${dominance}: должен сохраняться просвет до поражения`);
      }
      geometry.dispose();
    }
  }
});

test('Экспорт правого типа загружается, сохраняет Cd, нормали и все клинические маркеры на поверхности', async () => {
  const scene = await loadModel('heart_segmented.glb');
  const meshes = {};
  scene.traverse(n => { if (n.isMesh) meshes[n.name] = n; });
  assert.equal(Object.keys(meshes).length, 14);
  for (const name of ['heart_body', ...ARTERY_SEGMENTS]) {
    const m = meshes[name]; assert.ok(m, name);
    assert.equal(m.geometry.attributes.color.count, m.geometry.attributes.position.count);
    assert.equal(m.geometry.attributes.normal.count, m.geometry.attributes.position.count);
    assert.equal(m.material.vertexColors, true);
  }
  for (const id of CASE_ORDER.filter(id => CORONARY_CASES[id].lesionType !== 'none')) {
    const lm = HEART_LANDMARKS[id]; assert.ok(lm, id);
    const p = meshes[lm.mesh].geometry.attributes.position;
    let distance = Infinity;
    for (let i = 0; i < p.count; i++) distance = Math.min(distance, Math.hypot(p.getX(i)-lm.localPos[0],p.getY(i)-lm.localPos[1],p.getZ(i)-lm.localPos[2]));
    assert.ok(distance < 1e-6, `${id}: маркер вне сосуда`);
  }
  for (const dominance of ['right', 'left']) for (const id of CASE_ORDER) {
    for (const segment of affectedArterySegments(id, dominance)) assert.ok(meshes[segment], `${id}: ${segment}`);
  }
  for (const name of ARTERY_SEGMENTS) {
    const p = meshes[name].geometry.attributes.position;
    for (let i = 0; i < p.count; i += 100) {
      const distance = segmentContrastDistance(name, p.getX(i),p.getY(i),p.getZ(i),'right');
      assert.ok(Number.isFinite(distance) && distance >= 0 && distance <= 1, name);
    }
  }
});

test('Экспорт левого типа загружается, сохраняет Cd, нормали, стыки SYNTAX 13->14/15, изоляцию ПКА и маркеры', async () => {
  const scene = await loadModel('heart_artery_left_type.glb');
  const meshes = {};
  scene.traverse(n => { if (n.isMesh) meshes[n.name] = n; });
  assert.equal(Object.keys(meshes).length, 13);
  for (const name of ARTERY_SEGMENTS) {
    const m = meshes[name]; assert.ok(m, name);
    assert.equal(m.geometry.attributes.color.count, m.geometry.attributes.position.count);
    assert.equal(m.geometry.attributes.normal.count, m.geometry.attributes.position.count);
    assert.equal(m.material.vertexColors, true);
  }
  const leftLandmarks = getHeartLandmarks('left');
  for (const id of CASE_ORDER.filter(id => CORONARY_CASES[id].lesionType !== 'none')) {
    const lm = leftLandmarks[id]; assert.ok(lm, id);
    const p = meshes[lm.mesh].geometry.attributes.position;
    let distance = Infinity;
    for (let i = 0; i < p.count; i++) distance = Math.min(distance, Math.hypot(p.getX(i)-lm.localPos[0],p.getY(i)-lm.localPos[1],p.getZ(i)-lm.localPos[2]));
    assert.ok(distance < 1e-6, `${id}: маркер вне сосуда (left)`);
  }
  for (const name of ARTERY_SEGMENTS) {
    const p = meshes[name].geometry.attributes.position;
    for (let i = 0; i < p.count; i += 100) {
      const distance = segmentContrastDistance(name, p.getX(i), p.getY(i), p.getZ(i), 'left');
      assert.ok(Number.isFinite(distance) && distance >= 0 && distance <= 1, `${name} (left)`);
    }
  }
  assert.ok(countSharedVertices(meshes.LCx, meshes.PLB) > 0, 'LCx должна стыковаться с PLB');
  assert.ok(countSharedVertices(meshes.LCx, meshes.PDA) > 0, 'LCx должна стыковаться с PDA');
  for (const target of ['PDA', 'PLB', 'LCx']) {
    assert.equal(countSharedVertices(meshes.RCA_dist, meshes[target]), 0, `RCA_dist не должна стыковаться с ${target}`);
    assert.ok(minDistanceBetweenMeshes(meshes.RCA_dist, meshes[target]) > 0.15, `RCA_dist слишком близко к ${target}`);
  }
  for (const rcaSeg of ['RCA_prox', 'RCA_mid', 'RCA_dist']) {
    assert.equal(countConnectedComponents(meshes[rcaSeg]), 1, `${rcaSeg} должен быть одной связной компонентой`);
  }
});

test('Поражения не затрагивают посторонний бассейн, доминирование переключает нижнее русло', () => {
  assert.deepEqual(affectedArterySegments('normal','right'), []);
  for (const mimicId of ['lbbb_benign', 'pericarditis', 'early_repol', 'takotsubo']) {
    assert.deepEqual(affectedArterySegments(mimicId, 'right'), [], `${mimicId} не должен поражать артерии (right)`);
    assert.deepEqual(affectedArterySegments(mimicId, 'left'), [], `${mimicId} не должен поражать артерии (left)`);
    assert.equal(HEART_LANDMARKS[mimicId], undefined, `${mimicId} не должен иметь 3D-маркер`);
  }
  assert.ok(affectedArterySegments('lbbb_sgarbossa', 'right').includes('LAD_prox'));
  assert.ok(!affectedArterySegments('lad_prox','right').includes('LCx'));
  assert.ok(affectedArterySegments('lad_mid','right').includes('LAD_dist'));
  assert.ok(!affectedArterySegments('lad_mid','right').includes('LAD_prox'));
  assert.deepEqual(affectedArterySegments('pda','right'), ['PDA']);
  assert.deepEqual(affectedArterySegments('pda','left'), ['PDA']);
  assert.deepEqual(affectedArterySegments('posterior','right'), ['PLB']);
  assert.deepEqual(affectedArterySegments('posterior','left'), ['PLB']);
  assert.ok(affectedArterySegments('nstemi_inf','left').includes('LCx'));
  assert.ok(!affectedArterySegments('nstemi_inf','left').includes('RCA_dist'));
  assert.ok(!affectedArterySegments('rca_prox','left').includes('PDA'));
});

test('Ориентиры КАГ и оба коронарных дерева совмещены в общем масштабе', async () => {
  const { Box3, Vector3 } = await import('three');
  const [right, left, lungs, skeleton] = await Promise.all(
    ['heart_segmented.glb', 'heart_artery_left_type.glb', 'lungs.glb', 'spine.glb'].map(loadModel)
  );
  const heartBounds = new Box3().setFromObject(right);
  const lungBounds = new Box3().setFromObject(lungs);
  const spine = skeleton.getObjectByName('spine_spine_0');
  const ribs = skeleton.getObjectByName('ribs_ribs_0');
  const sternum = skeleton.getObjectByName('sternum_sternum_0');
  assert.ok(spine?.isMesh && ribs?.isMesh && sternum?.isMesh && skeleton.getObjectByName('cartilages_cartilages_0')?.isMesh,
    'В GLB должны быть позвоночник, рёбра, грудина и хрящи');
  const spineBounds = new Box3().setFromObject(spine, true);
  const ribBounds = new Box3().setFromObject(ribs, true);
  const sternumBounds = new Box3().setFromObject(sternum, true);
  const heartSize = heartBounds.getSize(new Vector3());
  const normScale = 3.15 / Math.max(heartSize.x, heartSize.y, heartSize.z);
  assert.ok(lungBounds.min.y < heartBounds.min.y && lungBounds.max.y > heartBounds.max.y);
  assert.ok(Math.abs(spineBounds.getCenter(new Vector3()).x - lungBounds.getCenter(new Vector3()).x) < heartSize.x * 0.1);
  const heartCenter = heartBounds.getCenter(new Vector3());
  assert.ok(spineBounds.getCenter(new Vector3()).z < heartBounds.min.z && sternumBounds.max.z > heartBounds.max.z,
    'Сердце должно находиться между позвоночником и грудиной');
  assert.ok(ribBounds.min.x < lungBounds.min.x && ribBounds.max.x > lungBounds.max.x &&
    ribBounds.min.y < heartCenter.y && ribBounds.max.y > heartCenter.y, 'Рёбра должны охватывать грудную клетку на уровне сердца');
  const markerPos = (scene, landmark) =>
    scene.getObjectByName(landmark.mesh).localToWorld(new Vector3(...landmark.localPos));
  const rightLm = getHeartLandmarks('right');
  const leftLm = getHeartLandmarks('left');
  for (const id of ['lad_prox', 'rca_prox']) {
    const difference = markerPos(right, rightLm[id]).distanceTo(markerPos(left, leftLm[id])) * normScale;
    assert.ok(difference < 0.2, `${id}: маркеры у проксимальных сегментов должны совпадать после переключения типа`);
  }
  for (const [scene, landmarks] of [[right, rightLm], [left, leftLm]]) {
    const distance = markerPos(scene, landmarks.pda).distanceTo(markerPos(scene, landmarks.posterior)) * normScale;
    assert.ok(distance > 0.25, `Маркеры ЗМЖВ и ЗБВ слишком близко в сцене (${distance.toFixed(4)})`);
  }
});

test('Купол диафрагмы прилегает к нижней поверхности сердца и охватывает основания лёгких', async () => {
  const { Box3, Vector3 } = require('three');
  const [heart, lungs] = await Promise.all(['heart_segmented.glb', 'lungs.glb'].map(loadModel));
  const body = heart.getObjectByName('heart_body');
  const lungBounds = new Box3().setFromObject(lungs, true);
  const heartBounds = new Box3().setFromObject(body, true);
  const dome = createDiaphragmGeometry(body, lungBounds);
  dome.computeBoundingBox();
  const bounds = dome.boundingBox;
  assert.ok(Math.abs(bounds.max.y - heartBounds.min.y) < 1e-6, 'Вершина купола должна касаться сердца');
  assert.ok(bounds.min.y < lungBounds.min.y);
  assert.ok(Math.abs(bounds.getSize(new Vector3()).x - lungBounds.getSize(new Vector3()).x) < 1e-6);
  assert.ok(Math.abs(bounds.getSize(new Vector3()).z - lungBounds.getSize(new Vector3()).z) < 1e-6);
  dome.dispose();
});

test('Коллатерали Rentrop (ретроградный градиент и донорский бассейн) согласованы', () => {
  for (const dom of ['right', 'left']) {
    const geom = getHeartSegmentGeometry(dom);
    for (const seg of ARTERY_SEGMENTS) {
      const { entry, end } = geom[seg];
      const rEntry = segmentRetrogradeDistance(seg, entry[0], entry[1], entry[2], dom);
      const rEnd = segmentRetrogradeDistance(seg, end[0], end[1], end[2], dom);
      assert.ok(rEntry >= 0 && rEntry <= 1 && rEnd >= 0 && rEnd <= 1, `${dom}/${seg} out of [0,1]`);
      assert.ok(rEnd <= rEntry, `${dom}/${seg}: на периферии ретроградная дистанция должна быть <= входной`);
    }
  }

  assert.equal(getCollateralDonorSystem('lad_prox', 'right'), 'RCA');
  assert.equal(getCollateralDonorSystem('rca_prox', 'right'), 'LCA');
  assert.equal(getCollateralDonorSystem('pda', 'right'), 'LCA');
  assert.equal(getCollateralDonorSystem('pda', 'left'), 'RCA');
  assert.equal(getCollateralDonorSystem('normal', 'right'), null);
});

test('Анатомическая постановка сердца в средостении сохраняет границы грудной клетки и раскрывает «Паука»', async () => {
  const { Box3, Vector3 } = require('three');
  const [right, lungs, skeleton] = await Promise.all(
    ['heart_segmented.glb', 'lungs.glb', 'spine.glb'].map(loadModel)
  );
  const posedHeart = createAnatomicalHeartPoseGroup(right);
  const heartBounds = new Box3().setFromObject(posedHeart, true);
  const lungBounds = new Box3().setFromObject(lungs, true);
  const spine = skeleton.getObjectByName('spine_spine_0');
  const sternum = skeleton.getObjectByName('sternum_sternum_0');
  const spineBounds = new Box3().setFromObject(spine, true);
  const sternumBounds = new Box3().setFromObject(sternum, true);

  assert.ok(lungBounds.min.y < heartBounds.min.y && lungBounds.max.y > heartBounds.max.y,
    'Повёрнутое сердце остаётся в вертикальных границах лёгких');
  assert.ok(spineBounds.getCenter(new Vector3()).z < heartBounds.min.z && sternumBounds.max.z > heartBounds.max.z,
    'Повёрнутое сердце остаётся между позвоночником и грудиной');

  const cti = (heartBounds.max.x - heartBounds.min.x) / (lungBounds.max.x - lungBounds.min.x);
  assert.ok(cti > 0.38 && cti <= 0.50, `Кардиоторакальный индекс должен быть физиологическим (0.38–0.50), получено ${cti.toFixed(3)}`);

  // Проверка проекции «Паук» (LAO 45°, CAU 30°): ствол ЛКА идёт снизу вверх, ПМЖВ вверх-влево, ОВ вправо.
  const geom = getHeartSegmentGeometry('right');
  const worldVec = (seg) => {
    const mesh = right.getObjectByName(seg);
    const p0 = mesh.localToWorld(new Vector3(...geom[seg].entry));
    const p1 = mesh.localToWorld(new Vector3(...geom[seg].end));
    return p1.sub(p0).normalize();
  };
  const az = 45 * Math.PI / 180;
  const el = -30 * Math.PI / 180;
  const camDir = new Vector3(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az));
  const camRight = new Vector3().crossVectors(new Vector3(0, 1, 0), camDir).normalize();
  const camUp = new Vector3().crossVectors(camDir, camRight).normalize();

  const lmca = worldVec('LMCA');
  const lad = worldVec('LAD_prox');
  const lcx = worldVec('LCx');
  assert.ok(lmca.dot(camUp) > 0.12, 'В проекции «Паук» ствол ЛКА (LMCA) должен идти снизу вверх');
  assert.ok(lad.dot(camUp) > 0.25 && lad.dot(camRight) < -0.1, 'В проекции «Паук» проксимальная ПМЖВ (LAD) должна уходить вверх и влево');
  assert.ok(lcx.dot(camRight) > 0.14 && lcx.dot(camUp) < -0.25, 'В проекции «Паук» огибающая артерия (LCx) должна уходить вправо и вниз');
});
