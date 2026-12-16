/**
 * 0-Cost In-Browser AI Portrait Background Removal Engine (v2 — High-Res + Guided Filter)
 *
 * Uses MediaPipe Tasks Vision (`selfie_multiclass_256x256` with `selfie_segmenter` fallback)
 * combined with an O(N) Edge-Aware Guided Filter so the coarse 256x256 neural mask snaps
 * tightly onto the razor-sharp hair, ear, and shoulder boundaries of the high-resolution photo.
 * Also supports live `edgeAdjust` (-15..+15) to eliminate residual room-wall halos in 0ms.
 */

import type { ImageSegmenter } from "@mediapipe/tasks-vision";

const MEDIAPIPE_WASM_ROOT =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0/wasm";

const MODEL_CANDIDATES = [
  {
    name: "mediapipe-selfie-multiclass",
    url: "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite",
    isMulticlassBackgroundZero: true,
  },
  {
    name: "mediapipe-selfie-segmenter",
    url: "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite",
    isMulticlassBackgroundZero: false,
  },
] as const;

let cachedSegmenter: {
  instance: ImageSegmenter;
  modelName: string;
  isMulticlassBackgroundZero: boolean;
} | null = null;

async function getOrCreateSegmenter() {
  if (cachedSegmenter) return cachedSegmenter;

  const { FilesetResolver, ImageSegmenter } = await import(
    "@mediapipe/tasks-vision"
  );
  const vision = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_ROOT);

  let lastErr: unknown;
  for (const candidate of MODEL_CANDIDATES) {
    for (const delegate of ["GPU", "CPU"] as const) {
      try {
        const instance = await ImageSegmenter.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: candidate.url,
            delegate,
          },
          runningMode: "IMAGE",
          outputCategoryMask: false,
          outputConfidenceMasks: true,
        });
        cachedSegmenter = {
          instance,
          modelName: `${candidate.name}+guided (${delegate.toLowerCase()})`,
          isMulticlassBackgroundZero: candidate.isMulticlassBackgroundZero,
        };
        return cachedSegmenter;
      } catch (err) {
        lastErr = err;
      }
    }
  }

  throw lastErr instanceof Error
    ? lastErr
    : new Error("브라우저 AI 배경 제거 모델을 불러오지 못했습니다.");
}

function sampleRegionAverage(
  mask: Float32Array,
  w: number,
  h: number,
  x0Frac: number,
  y0Frac: number,
  x1Frac: number,
  y1Frac: number
): number {
  const x0 = Math.max(0, Math.floor(w * x0Frac));
  const y0 = Math.max(0, Math.floor(h * y0Frac));
  const x1 = Math.min(w, Math.ceil(w * x1Frac));
  const y1 = Math.min(h, Math.ceil(h * y1Frac));
  let sum = 0;
  let count = 0;
  for (let y = y0; y < y1; y += 2) {
    for (let x = x0; x < x1; x += 2) {
      sum += mask[y * w + x];
      count += 1;
    }
  }
  return count > 0 ? sum / count : 0;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * O(N) Separable Box Filter over a 2D Float32Array (independent of radius).
 */
function boxFilter2D(
  src: Float32Array,
  w: number,
  h: number,
  radius: number
): Float32Array {
  const r = Math.max(1, Math.floor(radius));
  const tmp = new Float32Array(w * h);
  const dst = new Float32Array(w * h);

  // Horizontal pass
  for (let y = 0; y < h; y += 1) {
    const row = y * w;
    let sum = 0;
    let count = 0;
    for (let x = 0; x <= Math.min(r, w - 1); x += 1) {
      sum += src[row + x];
      count += 1;
    }
    for (let x = 0; x < w; x += 1) {
      tmp[row + x] = sum / count;
      const right = x + r + 1;
      if (right < w) {
        sum += src[row + right];
        count += 1;
      }
      const left = x - r;
      if (left >= 0) {
        sum -= src[row + left];
        count -= 1;
      }
    }
  }

  // Vertical pass
  for (let x = 0; x < w; x += 1) {
    let sum = 0;
    let count = 0;
    for (let y = 0; y <= Math.min(r, h - 1); y += 1) {
      sum += tmp[y * w + x];
      count += 1;
    }
    for (let y = 0; y < h; y += 1) {
      dst[y * w + x] = sum / count;
      const bottom = y + r + 1;
      if (bottom < h) {
        sum += tmp[bottom * w + x];
        count += 1;
      }
      const top = y - r;
      if (top >= 0) {
        sum -= tmp[top * w + x];
        count -= 1;
      }
    }
  }

  return dst;
}

/**
 * Edge-Aware Guided Filter (He et al.): aligns a soft neural probability matte `p`
 * to the high-resolution image luminance edges `guideI` in O(N) time.
 * Exported for unit testing.
 */
export function runGuidedAlphaFilter(
  guideI: Float32Array,
  matteP: Float32Array,
  w: number,
  h: number,
  radius = 6,
  eps = 0.0025
): Float32Array {
  const n = w * h;
  const meanI = boxFilter2D(guideI, w, h, radius);
  const meanP = boxFilter2D(matteP, w, h, radius);

  const ii = new Float32Array(n);
  const ip = new Float32Array(n);
  for (let i = 0; i < n; i += 1) {
    ii[i] = guideI[i] * guideI[i];
    ip[i] = guideI[i] * matteP[i];
  }

  const corrI = boxFilter2D(ii, w, h, radius);
  const corrIp = boxFilter2D(ip, w, h, radius);

  const a = new Float32Array(n);
  const b = new Float32Array(n);
  for (let i = 0; i < n; i += 1) {
    const varI = Math.max(0, corrI[i] - meanI[i] * meanI[i]);
    const covIp = corrIp[i] - meanI[i] * meanP[i];
    const ai = covIp / (varI + eps);
    a[i] = ai;
    b[i] = meanP[i] - ai * meanI[i];
  }

  const meanA = boxFilter2D(a, w, h, radius);
  const meanB = boxFilter2D(b, w, h, radius);

  const q = new Float32Array(n);
  for (let i = 0; i < n; i += 1) {
    q[i] = Math.max(0, Math.min(1, meanA[i] * guideI[i] + meanB[i]));
  }
  return q;
}

export interface BrowserCutoutCache {
  workW: number;
  workH: number;
  /** High-res RGBA pixels of the source portrait (<= 2200px longest side) */
  sourceRgba: Uint8ClampedArray;
  /** Guided-filter refined 0..1 foreground matte aligned to photo edges */
  refinedMatte: Float32Array;
  modelUsed: string;
}

/**
 * Step 1 (Runs neural segmentation + Guided Filter ONCE per photo):
 * Produces a reusable high-res edge-aligned matte cache so the user can adjust
 * `edgeAdjust` (-15..+15) interactively without re-running MediaPipe inference!
 */
export async function computeBrowserPortraitMatte(
  sourceImg: HTMLImageElement
): Promise<BrowserCutoutCache> {
  const { instance, modelName, isMulticlassBackgroundZero } =
    await getOrCreateSegmenter();

  // Preserve full detail up to 2200px for razor-sharp 600 DPI prints & crops
  const maxSide = 2200;
  const scale = Math.min(
    1,
    maxSide / Math.max(sourceImg.naturalWidth, sourceImg.naturalHeight)
  );
  const w = Math.max(64, Math.round(sourceImg.naturalWidth * scale));
  const h = Math.max(64, Math.round(sourceImg.naturalHeight * scale));

  const workCanvas = document.createElement("canvas");
  workCanvas.width = w;
  workCanvas.height = h;
  const ctx = workCanvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) {
    throw new Error("브라우저 캔버스 컨텍스트를 초기화하지 못했습니다.");
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(sourceImg, 0, 0, w, h);

  const result = instance.segment(workCanvas);
  const masks = result.confidenceMasks;
  if (!masks || masks.length === 0) {
    throw new Error("인물 영역 마스크를 추출하지 못했습니다.");
  }

  let personMask: Float32Array;
  let maskW = masks[0].width;
  let maskH = masks[0].height;

  if (isMulticlassBackgroundZero && masks.length >= 2) {
    const bgData = masks[0].getAsFloat32Array();
    personMask = new Float32Array(bgData.length);
    for (let i = 0; i < bgData.length; i += 1) {
      personMask[i] = Math.max(0, Math.min(1, 1 - bgData[i]));
    }
  } else if (masks.length >= 2) {
    let bestMask = masks[0].getAsFloat32Array();
    let bestScore = -Infinity;
    for (const m of masks) {
      const arr = m.getAsFloat32Array();
      const center = sampleRegionAverage(arr, m.width, m.height, 0.35, 0.3, 0.65, 0.7);
      const topLeft = sampleRegionAverage(arr, m.width, m.height, 0, 0, 0.16, 0.16);
      const topRight = sampleRegionAverage(arr, m.width, m.height, 0.84, 0, 1, 0.16);
      const score = center - (topLeft + topRight) / 2;
      if (score > bestScore) {
        bestScore = score;
        bestMask = arr;
        maskW = m.width;
        maskH = m.height;
      }
    }
    personMask = new Float32Array(bestMask);
  } else {
    const raw = masks[0].getAsFloat32Array();
    const center = sampleRegionAverage(raw, maskW, maskH, 0.35, 0.3, 0.65, 0.7);
    const topLeft = sampleRegionAverage(raw, maskW, maskH, 0, 0, 0.16, 0.16);
    const topRight = sampleRegionAverage(raw, maskW, maskH, 0.84, 0, 1, 0.16);
    const invert = center < (topLeft + topRight) / 2;
    personMask = new Float32Array(raw.length);
    for (let i = 0; i < raw.length; i += 1) {
      personMask[i] = invert ? 1 - raw[i] : raw[i];
    }
  }

  for (const m of masks) {
    m.close();
  }

  // Put raw 256x256 float matte onto a small canvas for smooth GPU bilinear upscale
  const rawMaskCanvas = document.createElement("canvas");
  rawMaskCanvas.width = maskW;
  rawMaskCanvas.height = maskH;
  const rmctx = rawMaskCanvas.getContext("2d");
  if (!rmctx) {
    throw new Error("마스크 캔버스를 생성하지 못했습니다.");
  }
  const rawMaskData = rmctx.createImageData(maskW, maskH);
  for (let i = 0; i < personMask.length; i += 1) {
    const v = Math.round(Math.max(0, Math.min(1, personMask[i])) * 255);
    const px = i * 4;
    rawMaskData.data[px] = v;
    rawMaskData.data[px + 1] = v;
    rawMaskData.data[px + 2] = v;
    rawMaskData.data[px + 3] = 255;
  }
  rmctx.putImageData(rawMaskData, 0, 0);

  // Run Fast Guided Filter at ~720px guide resolution (~25ms on mobile!) then snap onto full-res photo
  const guideMax = 720;
  const gScale = Math.min(1, guideMax / Math.max(w, h));
  const gw = Math.max(64, Math.round(w * gScale));
  const gh = Math.max(64, Math.round(h * gScale));

  const guideImgCanvas = document.createElement("canvas");
  guideImgCanvas.width = gw;
  guideImgCanvas.height = gh;
  const gictx = guideImgCanvas.getContext("2d", { willReadFrequently: true });

  const guideMaskCanvas = document.createElement("canvas");
  guideMaskCanvas.width = gw;
  guideMaskCanvas.height = gh;
  const gmctx = guideMaskCanvas.getContext("2d", { willReadFrequently: true });

  if (!gictx || !gmctx) {
    throw new Error("경계 정제 캔버스 초기화에 실패했습니다.");
  }

  gictx.imageSmoothingEnabled = true;
  gictx.imageSmoothingQuality = "high";
  gictx.drawImage(workCanvas, 0, 0, gw, gh);

  gmctx.imageSmoothingEnabled = true;
  gmctx.imageSmoothingQuality = "high";
  gmctx.drawImage(rawMaskCanvas, 0, 0, gw, gh);

  const gImgPixels = gictx.getImageData(0, 0, gw, gh).data;
  const gMaskPixels = gmctx.getImageData(0, 0, gw, gh).data;

  const guideI = new Float32Array(gw * gh);
  const matteP = new Float32Array(gw * gh);
  for (let i = 0; i < gw * gh; i += 1) {
    const px = i * 4;
    guideI[i] =
      (0.299 * gImgPixels[px] +
        0.587 * gImgPixels[px + 1] +
        0.114 * gImgPixels[px + 2]) /
      255;
    matteP[i] = gMaskPixels[px] / 255;
  }

  const radius = Math.max(5, Math.round(Math.min(gw, gh) * 0.012));
  const refinedSmall = runGuidedAlphaFilter(guideI, matteP, gw, gh, radius, 0.0022);

  // Upscale the edge-aligned guided matte cleanly to full work resolution (w x h)
  const refinedSmallCanvas = document.createElement("canvas");
  refinedSmallCanvas.width = gw;
  refinedSmallCanvas.height = gh;
  const rsctx = refinedSmallCanvas.getContext("2d");
  if (!rsctx) throw new Error("정제 마스크 캔버스 생성 실패");
  const rsData = rsctx.createImageData(gw, gh);
  for (let i = 0; i < refinedSmall.length; i += 1) {
    const v = Math.round(refinedSmall[i] * 255);
    const px = i * 4;
    rsData.data[px] = v;
    rsData.data[px + 1] = v;
    rsData.data[px + 2] = v;
    rsData.data[px + 3] = 255;
  }
  rsctx.putImageData(rsData, 0, 0);

  const fullMaskCanvas = document.createElement("canvas");
  fullMaskCanvas.width = w;
  fullMaskCanvas.height = h;
  const fmctx = fullMaskCanvas.getContext("2d", { willReadFrequently: true });
  if (!fmctx) throw new Error("고해상도 마스크 생성 실패");
  fmctx.imageSmoothingEnabled = true;
  fmctx.imageSmoothingQuality = "high";
  fmctx.drawImage(refinedSmallCanvas, 0, 0, w, h);

  const fullMaskRgba = fmctx.getImageData(0, 0, w, h).data;
  const refinedMatte = new Float32Array(w * h);
  for (let i = 0; i < w * h; i += 1) {
    refinedMatte[i] = fullMaskRgba[i * 4] / 255;
  }

  const sourceRgba = new Uint8ClampedArray(ctx.getImageData(0, 0, w, h).data);

  return {
    workW: w,
    workH: h,
    sourceRgba,
    refinedMatte,
    modelUsed: modelName,
  };
}

/**
 * Step 2 (Instant ~20ms): Applies `edgeAdjust` (-15..+15, negative = tighten/shave halo,
 * positive = expand soft hair) and edge color decontamination onto cached high-res pixels.
 */
export async function renderCutoutFromCache(
  cache: BrowserCutoutCache,
  edgeAdjust = -2
): Promise<HTMLImageElement> {
  const { workW: w, workH: h, sourceRgba, refinedMatte } = cache;
  const outCanvas = document.createElement("canvas");
  outCanvas.width = w;
  outCanvas.height = h;
  const ctx = outCanvas.getContext("2d");
  if (!ctx) throw new Error("결과 캔버스 생성 실패");

  const imgData = ctx.createImageData(w, h);
  const dst = imgData.data;

  // Shift matte cutoff based on edgeAdjust (-15..+15)
  // Negative shifts thresholds UP (tightens boundary inward to shave wall halo!)
  const shift = -Math.max(-15, Math.min(15, edgeAdjust)) * 0.015;
  const lo = Math.max(0.05, Math.min(0.82, 0.36 + shift));
  const hi = Math.max(lo + 0.14, Math.min(0.96, 0.72 + shift));

  for (let i = 0; i < w * h; i += 1) {
    const px = i * 4;
    const prob = refinedMatte[i];
    const alphaF = smoothstep(lo, hi, prob);
    const a = Math.round(alphaF * 255);

    let r = sourceRgba[px];
    let g = sourceRgba[px + 1];
    let b = sourceRgba[px + 2];

    // Stronger edge color decontamination on semi-transparent fringe pixels (0 < a < 235)
    // Prevents yellow/beige/blue room walls from tinting hair & shoulder outlines on white bg
    if (a > 0 && a < 235) {
      const lum = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
      const t = (1 - a / 235) * 0.65;
      r = Math.round(r + (lum - r) * t);
      g = Math.round(g + (lum - g) * t);
      b = Math.round(b + (lum - b) * t);
    }

    dst[px] = r;
    dst[px + 1] = g;
    dst[px + 2] = b;
    dst[px + 3] = a;
  }

  ctx.putImageData(imgData, 0, 0);

  const pngUrl = outCanvas.toDataURL("image/png");
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () =>
      reject(new Error("브라우저 AI 배경 제거 결과 이미지를 불러오지 못했습니다."));
    img.src = pngUrl;
  });
}

/**
 * Convenience wrapper returning cutout image + reusable cache for live edge slider updates.
 */
export async function removePortraitBackgroundInBrowser(
  sourceImg: HTMLImageElement,
  edgeAdjust = -2
): Promise<{
  cutoutImage: HTMLImageElement;
  modelUsed: string;
  cache: BrowserCutoutCache;
}> {
  const cache = await computeBrowserPortraitMatte(sourceImg);
  const cutoutImage = await renderCutoutFromCache(cache, edgeAdjust);
  return { cutoutImage, modelUsed: cache.modelUsed, cache };
}
