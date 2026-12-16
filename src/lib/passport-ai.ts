import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { GoogleGenAI } from "@google/genai";
import { supportsGeminiThinkingLevel } from "./ai-providers";
import {
  PASSPORT_SPECS,
  type PassportComplianceCheck,
  type PassportFaceLandmarks,
  type PassportInspectionReport,
  type PassportSpecId,
} from "./passport-specs";

const execFileAsync = promisify(execFile);

export interface PassportBgEnvironment {
  rembgAvailable: boolean;
  pythonCmd: string | null;
  installHint: string;
}

const INSTALL_HINT =
  'pip3 install --break-system-packages "rembg[cpu]" pillow';

// Lightweight in-memory rate limiter per IP + action (1 hour rolling window)
const rateBuckets = new Map<string, number[]>();

export function checkPassportRateLimit(
  ipRaw: string,
  action: "remove_bg" | "inspect" | "auto_frame",
  limitPerHour: number
): { allowed: boolean; remaining: number } {
  const ipHash = crypto
    .createHash("sha256")
    .update(ipRaw || "unknown")
    .digest("hex")
    .slice(0, 16);
  const key = `${action}:${ipHash}`;
  const now = Date.now();
  const windowMs = 60 * 60 * 1000;
  const recent = (rateBuckets.get(key) ?? []).filter((ts) => now - ts < windowMs);

  if (recent.length >= limitPerHour) {
    rateBuckets.set(key, recent);
    return { allowed: false, remaining: 0 };
  }

  recent.push(now);
  rateBuckets.set(key, recent);
  return { allowed: true, remaining: Math.max(0, limitPerHour - recent.length) };
}

// In-memory cache so navigating to /passport never blocks on Python startup
let cachedBgEnv: { value: PassportBgEnvironment; checkedAt: number } | null =
  null;
const BG_ENV_CACHE_TTL_MS = 10 * 60 * 1000;

async function detectPythonWithRembg(): Promise<string | null> {
  const candidates =
    process.platform === "win32" ? ["python", "py"] : ["python3", "python"];
  // Use lightweight importlib.util.find_spec (~30ms) instead of importing full onnxruntime/rembg (~5s)
  const probe =
    "import importlib.util, sys; sys.exit(0 if (importlib.util.find_spec('rembg') and importlib.util.find_spec('PIL')) else 1)";
  for (const cmd of candidates) {
    try {
      await execFileAsync(cmd, ["-c", probe], { timeout: 3000 });
      return cmd;
    } catch {
      continue;
    }
  }
  return null;
}

export function getCachedPassportBgEnv(): PassportBgEnvironment {
  if (cachedBgEnv) return cachedBgEnv.value;
  return {
    rembgAvailable: false,
    pythonCmd: null,
    installHint: INSTALL_HINT,
  };
}

export async function checkPassportBgEnv(
  forceRefresh = false
): Promise<PassportBgEnvironment> {
  if (
    !forceRefresh &&
    cachedBgEnv &&
    Date.now() - cachedBgEnv.checkedAt < BG_ENV_CACHE_TTL_MS
  ) {
    return cachedBgEnv.value;
  }
  const pythonCmd = await detectPythonWithRembg();
  const value: PassportBgEnvironment = {
    rembgAvailable: Boolean(pythonCmd),
    pythonCmd,
    installHint: INSTALL_HINT,
  };
  cachedBgEnv = { value, checkedAt: Date.now() };
  return value;
}

/**
 * Runs 0-cost local open-source portrait background removal (`rembg` + `u2net_human_seg`)
 * on the Oracle ARM server and returns a transparent PNG buffer.
 * Privacy guarantee: temporary files are deleted immediately inside `finally` (0-second retention).
 */
export async function removePortraitBackground(
  imageBuffer: Buffer
): Promise<{ pngBuffer: Buffer; modelUsed: string }> {
  const pythonCmd = await detectPythonWithRembg();
  if (!pythonCmd) {
    throw new Error("REMBG_NOT_INSTALLED");
  }

  const jobId = `pp_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
  const tmpDir = os.tmpdir();
  const inputPath = path.join(tmpDir, `${jobId}_in.img`);
  const outputPath = path.join(tmpDir, `${jobId}_out.png`);

  // Inline Python script: preserves high resolution (<= 2400px), uses high-res 1024px `isnet-general-use`
  // (fallback `u2net_human_seg` -> `u2net`) with Alpha Matting for studio-grade hair & shoulder edges,
  // and applies edge decontamination so colored walls never leave halos on pure white backdrops.
  const pyScript = [
    "import io, sys",
    "from PIL import Image, ImageOps",
    "from rembg import remove, new_session",
    "in_path, out_path = sys.argv[1], sys.argv[2]",
    "img = Image.open(in_path)",
    "img = ImageOps.exif_transpose(img).convert('RGB')",
    "max_side = 2400",
    "if max(img.size) > max_side:",
    "    img.thumbnail((max_side, max_side), Image.Resampling.LANCZOS)",
    "buf = io.BytesIO()",
    "img.save(buf, format='PNG')",
    "raw = buf.getvalue()",
    "model_name = 'isnet-general-use'",
    "out_bytes = None",
    "for candidate in ('isnet-general-use', 'u2net_human_seg', 'u2net'):",
    "    try:",
    "        session = new_session(candidate)",
    "        try:",
    "            out_bytes = remove(",
    "                raw,",
    "                session=session,",
    "                alpha_matting=True,",
    "                alpha_matting_foreground_threshold=245,",
    "                alpha_matting_background_threshold=12,",
    "                alpha_matting_erode_size=8,",
    "                post_process_mask=True,",
    "            )",
    "            model_name = candidate + '+matting'",
    "        except Exception:",
    "            out_bytes = remove(raw, session=session, post_process_mask=True)",
    "            model_name = candidate",
    "        break",
    "    except Exception:",
    "        continue",
    "if out_bytes is None:",
    "    model_name = 'u2net'",
    "    out_bytes = remove(raw)",
    "with open(out_path, 'wb') as f:",
    "    f.write(out_bytes)",
    "print(model_name)",
  ].join("\n");

  try {
    fs.writeFileSync(inputPath, imageBuffer);
    const { stdout } = await execFileAsync(
      pythonCmd,
      ["-c", pyScript, inputPath, outputPath],
      { timeout: 90_000, maxBuffer: 4 * 1024 * 1024 }
    );
    if (!fs.existsSync(outputPath)) {
      throw new Error("배경 제거 결과 이미지를 생성하지 못했습니다.");
    }
    const pngBuffer = fs.readFileSync(outputPath);
    const modelUsed = stdout.trim() || "rembg (u2net_human_seg)";
    return { pngBuffer, modelUsed };
  } finally {
    // Zero-retention privacy cleanup
    for (const p of [inputPath, outputPath]) {
      try {
        if (fs.existsSync(p)) fs.unlinkSync(p);
      } catch {
        // Ignore cleanup failure
      }
    }
  }
}

interface RawInspectionJson {
  overallVerdict?: string;
  score?: number;
  summary?: string;
  checks?: Array<{
    id?: string;
    label?: string;
    status?: string;
    detail?: string;
  }>;
  retakeTips?: string[];
}

function parseJsonSafe<T>(raw: string): T | null {
  try {
    return JSON.parse(raw) as T;
  } catch {
    const start = raw.indexOf("{");
    const end = raw.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(raw.slice(start, end + 1)) as T;
      } catch {
        return null;
      }
    }
    return null;
  }
}

/**
 * Inspects a composed passport/ID/visa photo against 7 official rejection criteria
 * using Gemini Free Tier (store: false -> never stored on server).
 */
export async function inspectPassportPhotoWithAi(params: {
  imageBase64: string;
  mimeType: string;
  specId: PassportSpecId;
}): Promise<PassportInspectionReport> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY가 서버에 설정되지 않았습니다.");
  }

  const spec = PASSPORT_SPECS[params.specId] ?? PASSPORT_SPECS["kr-passport"];
  const ai = new GoogleGenAI({ apiKey });
  const candidates = [
    "gemini-4-hydrogen",
    "gemini-3.5-flash-lite",
    "gemini-3.1-flash-lite",
  ];

  const systemInstruction = [
    "당신은 대한민국 외교부 여권과 및 대사관 비자 심사 기준을 완벽히 숙지한 '여권·증명사진 규격 검수관 AI'입니다.",
    `현재 검수 대상 규격: ${spec.label} (${spec.badge})`,
    "첨부된 완성 사진을 실제로 눈으로 확인하고, 아래 7가지 항목을 객관적이고 엄격하게 JSON으로 판정하세요:",
    "1. background (배경 균일성): 순백색(또는 반명함 허용 단색)인지, 그림자·얼룩·물체가 남아 있지 않은지",
    "2. framing (머리 비율·구도): 정수리~턱 비율이 규격 범위 안이고 얼굴이 중앙·어깨가 수평인지",
    "3. gazeAndPose (정면 응시·자세): 카메라 정면을 보고 고개가 기울어지거나 측면이 아닌지",
    "4. expression (표정·입): 무표정이며 입을 다물고 치아가 보이지 않는지",
    "5. eyesAndGlasses (눈·눈썹·안경): 머리카락이 눈/눈썹을 가리지 않고, 안경 빛반사·두꺼운 테가 없는지 (미국 비자는 안경 착용 시 무조건 fail)",
    "6. clothing (의상·경계): 흰색 상의로 인해 흰 배경과 어깨 경계가 사라지지 않았는지, 모자/스카프 등 얼굴 가림 없는지",
    "7. sharpness (선명도·조명): 초점이 선명하고 얼굴에 진한 그림자·과도한 보정이 없는지",
    "",
    "판정 규칙:",
    "- 각 항목 status는 'pass'(통과), 'warn'(주의·보완 권장), 'fail'(반려 위험 높음) 중 하나",
    "- fail이 1개 이상이면 overallVerdict는 'FAIL', warn이 2개 이상이면 'WARN', 그 외에는 'PASS'",
    "- 모든 설명과 retakeTips는 친절하고 실용적인 한국어 존댓말로 작성하세요.",
  ].join("\n");

  const schema = {
    type: "object",
    properties: {
      overallVerdict: { type: "string", enum: ["PASS", "WARN", "FAIL"] },
      score: { type: "number" },
      summary: { type: "string" },
      checks: {
        type: "array",
        items: {
          type: "object",
          properties: {
            id: { type: "string" },
            label: { type: "string" },
            status: { type: "string", enum: ["pass", "warn", "fail"] },
            detail: { type: "string" },
          },
          required: ["id", "label", "status", "detail"],
        },
      },
      retakeTips: { type: "array", items: { type: "string" } },
    },
    required: ["overallVerdict", "score", "summary", "checks", "retakeTips"],
  };

  let outputText = "";
  let modelUsed = candidates[0];
  let lastErr: unknown;

  for (const model of candidates) {
    try {
      const interaction = await ai.interactions.create({
        model,
        store: false,
        system_instruction: systemInstruction,
        input: [
          {
            type: "text",
            text: `이 ${spec.label} 사진이 공식 제출 시 반려될 위험이 없는지 7가지 기준으로 꼼꼼히 검수해 주세요.`,
          },
          {
            type: "image",
            data: params.imageBase64,
            mime_type: params.mimeType || "image/jpeg",
          },
        ],
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema,
        },
        generation_config: {
          max_output_tokens: 1800,
          ...(supportsGeminiThinkingLevel(model)
            ? { thinking_level: "medium" }
            : {}),
        },
      });
      outputText = interaction.output_text?.trim() ?? "";
      modelUsed = model;
      break;
    } catch (err) {
      lastErr = err;
    }
  }

  if (!outputText && lastErr) {
    throw lastErr;
  }

  const parsed = parseJsonSafe<RawInspectionJson>(outputText);
  const rawChecks = Array.isArray(parsed?.checks) ? parsed.checks : [];

  const checks: PassportComplianceCheck[] = rawChecks
    .filter((c) => c && typeof c.label === "string")
    .map((c, idx) => ({
      id: typeof c.id === "string" && c.id ? c.id : `chk_${idx}`,
      label: c.label!.trim(),
      status:
        c.status === "fail" || c.status === "warn" ? c.status : "pass",
      detail:
        typeof c.detail === "string" && c.detail.trim()
          ? c.detail.trim()
          : "정상 범위입니다.",
    }));

  const hasFail = checks.some((c) => c.status === "fail");
  const warnCount = checks.filter((c) => c.status === "warn").length;

  const overallVerdict: "PASS" | "WARN" | "FAIL" =
    parsed?.overallVerdict === "FAIL" || hasFail
      ? "FAIL"
      : parsed?.overallVerdict === "WARN" || warnCount >= 2
        ? "WARN"
        : "PASS";

  const score =
    typeof parsed?.score === "number" && Number.isFinite(parsed.score)
      ? Math.max(0, Math.min(100, Math.round(parsed.score)))
      : overallVerdict === "PASS"
        ? 92
        : overallVerdict === "WARN"
          ? 76
          : 55;

  return {
    overallVerdict,
    score,
    summary:
      parsed?.summary?.trim() ||
      (overallVerdict === "PASS"
        ? "외교부 공식 규격 주요 항목을 양호하게 충족합니다."
        : "일부 반려 주의 항목을 확인하신 뒤 보정 또는 재촬영을 권장합니다."),
    checks,
    retakeTips: Array.isArray(parsed?.retakeTips)
      ? parsed.retakeTips
          .filter((t): t is string => typeof t === "string" && t.trim().length > 0)
          .slice(0, 5)
      : [],
    modelUsed,
  };
}

interface RawFaceFrameJson {
  detected?: boolean;
  crownY?: number;
  chinY?: number;
  faceCenterX?: number;
  leftEye?: { x?: number; y?: number };
  rightEye?: { x?: number; y?: number };
  confidence?: number;
}

function normalizeCoord01(val: unknown): number | null {
  if (typeof val !== "number" || !Number.isFinite(val)) return null;
  // Support either 0..1 or 0..1000 Gemini coordinate scales
  const normalized = val > 1.5 ? val / 1000 : val;
  return Math.max(0, Math.min(1, normalized));
}

/**
 * Detects portrait face landmarks (crown top, chin bottom, center X, left/right eye)
 * via Gemini Free Tier (store: false) to automatically frame, scale, and level passport photos.
 */
export async function detectPassportFaceFrameWithAi(params: {
  imageBase64: string;
  mimeType: string;
}): Promise<PassportFaceLandmarks | null> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return null;
  }

  const ai = new GoogleGenAI({ apiKey });
  const candidates = [
    "gemini-3.5-flash-lite",
    "gemini-3.1-flash-lite",
    "gemini-4-hydrogen",
  ];

  const systemInstruction = [
    "You are a precision portrait landmark locator for official passport photo framing.",
    "Locate the single main human face in the image and return exact normalized coordinates between 0.0 and 1.0 (where 0.0 is top/left edge and 1.0 is bottom/right edge):",
    "- crownY: top-most point of the head including hair volume",
    "- chinY: bottom-most tip of the chin",
    "- faceCenterX: horizontal center of the face (bridge of nose)",
    "- leftEye: { x, y } center of the eye on the left side of the image",
    "- rightEye: { x, y } center of the eye on the right side of the image",
    "If no human face is clearly visible, set detected to false.",
  ].join("\n");

  const schema = {
    type: "object",
    properties: {
      detected: { type: "boolean" },
      crownY: { type: "number" },
      chinY: { type: "number" },
      faceCenterX: { type: "number" },
      leftEye: {
        type: "object",
        properties: { x: { type: "number" }, y: { type: "number" } },
        required: ["x", "y"],
      },
      rightEye: {
        type: "object",
        properties: { x: { type: "number" }, y: { type: "number" } },
        required: ["x", "y"],
      },
      confidence: { type: "number" },
    },
    required: ["detected", "crownY", "chinY", "faceCenterX"],
  };

  let outputText = "";
  let modelUsed = candidates[0];

  for (const model of candidates) {
    try {
      const interaction = await ai.interactions.create({
        model,
        store: false,
        system_instruction: systemInstruction,
        input: [
          {
            type: "text",
            text: "Return normalized 0..1 coordinates for crownY, chinY, faceCenterX, leftEye, and rightEye of the main person.",
          },
          {
            type: "image",
            data: params.imageBase64,
            mime_type: params.mimeType || "image/jpeg",
          },
        ],
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema,
        },
        generation_config: {
          max_output_tokens: 400,
        },
      });
      outputText = interaction.output_text?.trim() ?? "";
      modelUsed = model;
      if (outputText) break;
    } catch {
      continue;
    }
  }

  if (!outputText) return null;
  const parsed = parseJsonSafe<RawFaceFrameJson>(outputText);
  if (!parsed || parsed.detected === false) return null;

  const crownY = normalizeCoord01(parsed.crownY);
  const chinY = normalizeCoord01(parsed.chinY);
  const faceCenterX = normalizeCoord01(parsed.faceCenterX);
  if (crownY === null || chinY === null || faceCenterX === null) return null;
  if (chinY - crownY < 0.08) return null;

  const lx = normalizeCoord01(parsed.leftEye?.x);
  const ly = normalizeCoord01(parsed.leftEye?.y);
  const rx = normalizeCoord01(parsed.rightEye?.x);
  const ry = normalizeCoord01(parsed.rightEye?.y);

  return {
    crownY,
    chinY,
    faceCenterX,
    ...(lx !== null && ly !== null ? { leftEye: { x: lx, y: ly } } : {}),
    ...(rx !== null && ry !== null ? { rightEye: { x: rx, y: ry } } : {}),
    confidence:
      typeof parsed.confidence === "number" ? parsed.confidence : 0.9,
    modelUsed,
  };
}
