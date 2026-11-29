export interface PaperWearParams {
  canvasWidth: number;
  canvasHeight: number;
  pxPerMm: number;
  seed?: number;
}

let cachedGrainTile: HTMLCanvasElement | null = null;

function mulberry32(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function getGrainTile(): HTMLCanvasElement {
  if (cachedGrainTile) return cachedGrainTile;
  const size = 128;
  const tile = document.createElement('canvas');
  tile.width = size;
  tile.height = size;
  const tctx = tile.getContext('2d');
  if (tctx) {
    const img = tctx.createImageData(size, size);
    const data = img.data;
    const rand = mulberry32(4242);
    for (let i = 0; i < data.length; i += 4) {
      const v = 105 + Math.floor(rand() * 55);
      data[i] = v;
      data[i + 1] = v - 4;
      data[i + 2] = v - 10;
      data[i + 3] = Math.floor(rand() * 19);
    }
    tctx.putImageData(img, 0, 0);
  }
  cachedGrainTile = tile;
  return tile;
}

/**
 * Косметический слой потёртой термобумаги: зерно, неравномерный тон, виньетка.
 * Рисуется поверх сетки и кривых без геометрических искажений (измерения в мм остаются точными).
 */
export function drawPaperWear(
  ctx: CanvasRenderingContext2D,
  { canvasWidth, canvasHeight, seed = 7 }: PaperWearParams
) {
  if (canvasWidth <= 0 || canvasHeight <= 0) return;

  const rand = mulberry32(seed);

  // 1. Мелкое бумажное зерно из кэшированного тайла 128×128
  const tile = getGrainTile();
  const pattern = ctx.createPattern(tile, 'repeat');
  if (pattern) {
    ctx.save();
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = pattern;
    ctx.fillRect(0, 0, canvasWidth, canvasHeight);
    ctx.restore();
  }

  // 2. Неравномерный тёплый тон / лёгкое пожелтение бумаги и виньетка по краям
  const patchCount = 3 + Math.floor(rand() * 2);
  const maxDimPx = Math.max(canvasWidth, canvasHeight);
  for (let i = 0; i < patchCount; i++) {
    const cx = (0.15 + rand() * 0.7) * canvasWidth;
    const cy = (0.15 + rand() * 0.7) * canvasHeight;
    const radius = (0.3 + rand() * 0.35) * maxDimPx;
    const alpha = 0.04 + rand() * 0.02;
    const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
    grad.addColorStop(0, `rgba(200, 170, 120, ${alpha.toFixed(3)})`);
    grad.addColorStop(1, 'rgba(200, 170, 120, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, canvasWidth, canvasHeight);
  }

  const vignette = ctx.createRadialGradient(
    canvasWidth * 0.5,
    canvasHeight * 0.5,
    Math.min(canvasWidth, canvasHeight) * 0.32,
    canvasWidth * 0.5,
    canvasHeight * 0.5,
    Math.hypot(canvasWidth, canvasHeight) * 0.56
  );
  vignette.addColorStop(0, 'rgba(90, 60, 40, 0)');
  vignette.addColorStop(1, 'rgba(90, 60, 40, 0.07)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, canvasWidth, canvasHeight);
}
