/**
 * 0-Cost In-Browser AI Portrait Background Removal Engine
 * powered by MediaPipe Tasks Vision (`selfie_multiclass_256x256` with
 * `selfie_segmenter` fallback). Runs locally in the user's browser via WebGL/WASM
 * in < 1 second with 0 server storage and 0 API cost.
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
          modelName: `${candidate.name} (${delegate.toLowerCase()})`,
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
 * Extracts a clean transparent PNG HTMLImageElement of the portrait person
 * directly inside the browser (max 1400px longest side for sharp 600 DPI prints).
 */
export async function removePortraitBackgroundInBrowser(
  sourceImg: HTMLImageElement
): Promise<{ cutoutImage: HTMLImageElement; modelUsed: string }> {
  const { instance, modelName, isMulticlassBackgroundZero } =
    await getOrCreateSegmenter();

  // Resize huge 12MP phone photos to <= 1400px while preserving crisp hair/edge detail
  const maxSide = 1400;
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
    // Class 0 is background; person probability is (1 - backgroundConfidence)
    const bgData = masks[0].getAsFloat32Array();
    personMask = new Float32Array(bgData.length);
    for (let i = 0; i < bgData.length; i += 1) {
      personMask[i] = Math.max(0, Math.min(1, 1 - bgData[i]));
    }
  } else if (masks.length >= 2) {
    // Pick the mask with strongest center-vs-top-corner contrast (guaranteed foreground)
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

  // Render smooth feathered alpha mask onto a small mask canvas, then upscale smoothly to (w, h)
  const maskCanvas = document.createElement("canvas");
  maskCanvas.width = maskW;
  maskCanvas.height = maskH;
  const mctx = maskCanvas.getContext("2d");
  if (!mctx) {
    throw new Error("마스크 캔버스를 생성하지 못했습니다.");
  }
  const maskImgData = mctx.createImageData(maskW, maskH);
  for (let i = 0; i < personMask.length; i += 1) {
    // Crisp matte transition with soft anti-aliased edge around hair & shoulders
    const alpha = Math.round(smoothstep(0.28, 0.72, personMask[i]) * 255);
    const px = i * 4;
    maskImgData.data[px] = 255;
    maskImgData.data[px + 1] = 255;
    maskImgData.data[px + 2] = 255;
    maskImgData.data[px + 3] = alpha;
  }
  mctx.putImageData(maskImgData, 0, 0);

  // Upscale & lightly feather alpha mask to eliminate jagged edges
  const fullMaskCanvas = document.createElement("canvas");
  fullMaskCanvas.width = w;
  fullMaskCanvas.height = h;
  const fmctx = fullMaskCanvas.getContext("2d", { willReadFrequently: true });
  if (!fmctx) {
    throw new Error("고해상도 마스크를 생성하지 못했습니다.");
  }
  fmctx.imageSmoothingEnabled = true;
  fmctx.imageSmoothingQuality = "high";
  fmctx.filter = "blur(1.2px)";
  fmctx.drawImage(maskCanvas, 0, 0, w, h);

  const srcData = ctx.getImageData(0, 0, w, h);
  const alphaData = fmctx.getImageData(0, 0, w, h).data;

  // Apply alpha + subtle edge de-fringing so colored walls don't tint hair edges
  for (let i = 0; i < srcData.data.length; i += 4) {
    const a = alphaData[i + 3];
    srcData.data[i + 3] = a;
    if (a > 0 && a < 210) {
      // Gently desaturate semi-transparent fringe pixels toward neutral bright tone
      const r = srcData.data[i];
      const g = srcData.data[i + 1];
      const b = srcData.data[i + 2];
      const lum = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
      const t = (1 - a / 210) * 0.45;
      srcData.data[i] = Math.round(r + (lum - r) * t);
      srcData.data[i + 1] = Math.round(g + (lum - g) * t);
      srcData.data[i + 2] = Math.round(b + (lum - b) * t);
    }
  }
  ctx.putImageData(srcData, 0, 0);

  const pngUrl = workCanvas.toDataURL("image/png");
  const cutoutImage = await new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () =>
      reject(new Error("브라우저 AI 배경 제거 결과 이미지를 불러오지 못했습니다."));
    img.src = pngUrl;
  });

  return { cutoutImage, modelUsed: modelName };
}
