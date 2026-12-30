import { DEFAULT_DECODE_LIMITS, PIPELINE_VERSION } from './types.ts';
import type { DecodeErrorCode, DecodeLimits, DecodeProgress, RawFrameSet } from './types.ts';

export class DecodeError extends Error {
  readonly code: DecodeErrorCode;

  constructor(code: DecodeErrorCode, message: string, cause?: unknown) {
    super(message, { cause });
    this.name = 'DecodeError';
    this.code = code;
  }
}

export interface DecodeOptions {
  limits?: Partial<DecodeLimits>;
  signal?: AbortSignal;
  taskId?: number;
  onProgress?: (p: DecodeProgress) => void;
}

export function computeSamplingSize(srcW: number, srcH: number, limits = DEFAULT_DECODE_LIMITS) {
  if (![srcW, srcH, limits.maxGridWidth, limits.maxGridHeight].every(n => Number.isSafeInteger(n) && n > 0)) {
    throw new DecodeError('INVALID_DIMENSIONS', '源画面与采样网格尺寸必须是正整数');
  }
  if (srcW * srcH > limits.maxSourcePixels) {
    throw new DecodeError('SOURCE_TOO_LARGE', '源画面像素数超过限制');
  }
  const { maxGridWidth: long, maxGridHeight: short } = limits;
  const [w, h] = srcW < srcH ? [short, long] : [long, short];
  const scale = Math.min(1, w / srcW, h / srcH);
  return {
    width: Math.max(1, Math.round(srcW * scale)),
    height: Math.max(1, Math.round(srcH * scale)),
  };
}

export async function createAssetId(file: File, width: number, height: number, fps: number, hasAlpha: boolean) {
  const hash = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  const digest = Array.from(new Uint8Array(hash, 0, 16), b => b.toString(16).padStart(2, '0')).join('');
  return ['sha256', digest, PIPELINE_VERSION, width, height, fps, Number(hasAlpha)].join(':');
}

function aborted() {
  return new DecodeError('ABORTED', '已取消导入');
}

// 原生位图解码和摘要计算不接受 AbortSignal。立即停止等待，回收迟到的结果。
function interruptible<T>(work: Promise<T>, signal: AbortSignal, release?: (value: T) => void) {
  return new Promise<T>((resolve, reject) => {
    const cancel = () => reject(aborted());
    signal.addEventListener('abort', cancel, { once: true });
    if (signal.aborted) cancel();
    work.then(value => {
      signal.removeEventListener('abort', cancel);
      if (signal.aborted) release?.(value);
      else resolve(value);
    }, error => {
      signal.removeEventListener('abort', cancel);
      reject(error);
    });
  });
}

// 先注册监听再触发加载或 seek，所有完成路径共用清理逻辑。
function waitForVideo(video: HTMLVideoElement, event: 'loadedmetadata' | 'loadeddata' | 'seeked',
  start: () => void, timeoutMs: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const finish = (error?: unknown) => {
      clearTimeout(timer);
      video.removeEventListener(event, ready);
      video.removeEventListener('error', failed);
      signal.removeEventListener('abort', cancel);
      if (error) reject(error);
      else resolve();
    };
    const ready = () => finish();
    const failed = () => finish(new DecodeError(
      video.error?.code === 4 ? 'UNSUPPORTED_FORMAT' : 'DECODE_FAILED',
      video.error?.message || '视频加载失败',
    ));
    const cancel = () => finish(aborted());
    const timer = setTimeout(() => finish(new DecodeError('SEEK_TIMEOUT', `等待 ${event} 超时`)), timeoutMs);
    video.addEventListener(event, ready);
    video.addEventListener('error', failed);
    signal.addEventListener('abort', cancel);
    if (signal.aborted) return cancel();
    try {
      start();
    } catch (error) {
      finish(error);
    }
  });
}

async function seek(video: HTMLVideoElement, time: number, timeout: number, signal: AbortSignal) {
  // currentTime 已经为 0 时，浏览器可能永远不会发出 seeked。
  if (video.currentTime !== time || video.seeking) {
    await waitForVideo(video, 'seeked', () => { video.currentTime = time; }, timeout, signal);
  }
  if (video.readyState < 2) {
    await waitForVideo(video, 'loadeddata', () => {}, timeout, signal);
  }
}

function sample(ctx: CanvasRenderingContext2D, source: CanvasImageSource, width: number, height: number) {
  ctx.clearRect(0, 0, width, height);
  ctx.drawImage(source, 0, 0, width, height);
  const { data } = ctx.getImageData(0, 0, width, height);
  const luma = new Uint8Array(width * height);
  let translucent = false;
  for (let i = 0, j = 0; i < luma.length; i++, j += 4) {
    const a = data[j + 3];
    if (!a) continue;
    const y = 0.2126 * data[j] + 0.7152 * data[j + 1] + 0.0722 * data[j + 2];
    luma[i] = 1 + Math.round(y * 254 / 255);
    if (a < 255) translucent = true;
  }
  const alpha = translucent ? luma.map((_, i) => data[4 * i + 3]) : undefined;
  return { luma, alpha };
}

// 原型只有一个素材导入槽。内部序号独立于 UI 传入的 taskId，避免重复编号复活旧任务。
let generation = 0;
let active: AbortController | undefined;

export async function decodeMediaFile(file: File, options: DecodeOptions = {}): Promise<RawFrameSet> {
  if (options.signal?.aborted) throw aborted();
  const ticket = ++generation;
  active?.abort();
  const controller = new AbortController();
  active = controller;
  const { signal } = controller;
  const cancel = () => controller.abort();
  options.signal?.addEventListener('abort', cancel);
  const check = () => {
    if (signal.aborted || ticket !== generation) throw aborted();
  };
  const report = (phase: DecodeProgress['phase'], currentFrame: number, totalFrames: number) => {
    check();
    options.onProgress?.({ phase, currentFrame, totalFrames, taskId: options.taskId ?? ticket });
    check();
  };
  const limits = { ...DEFAULT_DECODE_LIMITS, ...options.limits };
  let url: string | undefined;
  let video: HTMLVideoElement | undefined;
  let bitmap: ImageBitmap | undefined;
  let canvas: HTMLCanvasElement | undefined;
  try {
    report('validating', 0, 0);
    if (file.size > limits.maxFileBytes) throw new DecodeError('FILE_TOO_LARGE', '文件超过大小限制');
    const mime = file.type.toLowerCase();
    const isVideo = mime ? /^video\/(mp4|webm)$/.test(mime) : /\.(mp4|webm)$/i.test(file.name);
    const isImage = mime ? /^image\/(png|jpeg|webp|bmp|avif)$/.test(mime) : /\.(png|jpe?g|webp|bmp|avif)$/i.test(file.name);
    let fps = 1, durationSec = 0, frameCount = 1;
    let size;
    if (isVideo) {
      video = document.createElement('video');
      video.preload = 'auto';
      video.muted = true;
      url = URL.createObjectURL(file);
      const media = video;
      const src = url;
      await waitForVideo(media, 'loadedmetadata', () => { media.src = src; }, limits.seekTimeoutMs, signal);
      check();
      size = computeSamplingSize(video.videoWidth, video.videoHeight, limits);
      durationSec = video.duration;
      if (!Number.isFinite(durationSec) || durationSec <= 0) {
        throw new DecodeError('INVALID_DURATION', '无法确定有效视频时长');
      }
      fps = limits.targetFps;
      frameCount = Math.ceil(durationSec * fps);
      if (durationSec > limits.maxDurationSec || frameCount > limits.maxFrames) {
        throw new DecodeError('DURATION_TOO_LONG', '视频时长或采样帧数超过限制');
      }
    } else if (isImage) {
      bitmap = await interruptible(createImageBitmap(file), signal, late => late.close());
      check();
      size = computeSamplingSize(bitmap.width, bitmap.height, limits);
    } else {
      throw new DecodeError('UNSUPPORTED_FORMAT', '请选择 MP4、WebM 或静态图片');
    }

    const { width, height } = size;
    canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new DecodeError('DECODE_FAILED', '无法创建采样画布');
    const lumaFrames: Uint8Array[] = [];
    const planes: (Uint8Array | undefined)[] = [];
    for (let i = 0; i < frameCount; i++) {
      if (video) await seek(video, i / fps, limits.seekTimeoutMs, signal);
      check();
      const frame = sample(ctx, video ?? bitmap!, width, height);
      lumaFrames.push(frame.luma);
      planes.push(frame.alpha);
      report('decoding', i + 1, frameCount);
    }

    const hasAlpha = planes.some(Boolean);
    const alphaFrames = hasAlpha
      ? planes.map((plane, i) => plane ?? lumaFrames[i].map(v => v ? 255 : 0))
      : undefined;
    const id = await interruptible(createAssetId(file, width, height, fps, hasAlpha), signal);
    report('done', frameCount, frameCount);
    return {
      id, pipelineVersion: PIPELINE_VERSION, name: file.name, mimeType: mime,
      width, height, fps, durationSec, frameCount, isStatic: !isVideo,
      hasAlpha, lumaFrames, alphaFrames, createdAt: Date.now(),
      byteLength: width * height * frameCount * (hasAlpha ? 2 : 1),
    };
  } catch (error) {
    check();
    if (error instanceof DecodeError) throw error;
    throw new DecodeError('DECODE_FAILED', '媒体解码失败', error);
  } finally {
    options.signal?.removeEventListener('abort', cancel);
    if (active === controller) active = undefined;
    if (video) {
      video.pause();
      video.removeAttribute('src');
      video.load();
    }
    if (url) URL.revokeObjectURL(url);
    bitmap?.close();
    if (canvas) canvas.width = canvas.height = 0;
  }
}
