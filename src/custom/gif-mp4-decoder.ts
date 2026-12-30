import { decompressFrames, parseGIF } from 'gifuct-js';
import { detectLetterboxCrop } from './matting.ts';
import type { CropRect, DecodedMediaClip, MediaProbeInfo, RgbFrameSample } from './types.ts';

const MAX_FILE_BYTES = 40_000_000;
const MAX_GRID_LONG = 224;
const MAX_GRID_SHORT = 168;
const MAX_GRID_SQUARE = 180;
const TARGET_FPS = 14;
const MAX_FRAMES = 90;
const SEEK_TIMEOUT_MS = 5000;

function isGifFile(file: File): boolean {
  const mime = (file.type || '').toLowerCase();
  return mime === 'image/gif' || file.name.toLowerCase().endsWith('.gif');
}

function isVideoFile(file: File): boolean {
  const mime = (file.type || '').toLowerCase();
  return mime.startsWith('video/') || /\.(mp4|webm|mov|m4v)$/i.test(file.name);
}

function fitGrid(srcW: number, srcH: number): { width: number; height: number } {
  const ratio = srcW / Math.max(1, srcH);
  let maxW: number;
  let maxH: number;
  if (ratio > 0.82 && ratio < 1.22) {
    maxW = MAX_GRID_SQUARE;
    maxH = MAX_GRID_SQUARE;
  } else if (srcW >= srcH) {
    maxW = MAX_GRID_LONG;
    maxH = MAX_GRID_SHORT;
  } else {
    maxW = MAX_GRID_SHORT;
    maxH = MAX_GRID_LONG;
  }
  const scale = Math.min(1, maxW / Math.max(1, srcW), maxH / Math.max(1, srcH));
  return {
    width: Math.max(16, Math.round(srcW * scale)),
    height: Math.max(16, Math.round(srcH * scale)),
  };
}

function releaseCanvas(canvas: HTMLCanvasElement): void {
  canvas.width = 0;
  canvas.height = 0;
}

function loadVideoElement(url: string, signal?: AbortSignal): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.crossOrigin = 'anonymous';

    let settled = false;
    const done = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      video.removeEventListener('loadeddata', onReady);
      video.removeEventListener('error', onError);
      signal?.removeEventListener('abort', onAbort);
      fn();
    };
    const onReady = () => done(() => resolve(video));
    const onError = () => done(() => reject(new Error('无法读取该视频格式，请尝试标准 MP4 (H.264)')));
    const onAbort = () => done(() => reject(new DOMException('Aborted', 'AbortError')));
    const timer = window.setTimeout(() => done(() => reject(new Error('视频加载超时'))), 8000);

    video.addEventListener('loadeddata', onReady);
    video.addEventListener('error', onError);
    signal?.addEventListener('abort', onAbort, { once: true });
    video.src = url;
    video.load();
  });
}

function seekVideo(video: HTMLVideoElement, timeSec: number, signal?: AbortSignal): Promise<void> {
  const target = Math.max(0, Math.min(Math.max(0, video.duration - 0.02), timeSec));
  if (Math.abs(video.currentTime - target) < 0.008 && video.readyState >= 2) {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    let settled = false;
    const done = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      video.removeEventListener('seeked', onSeeked);
      video.removeEventListener('error', onErr);
      signal?.removeEventListener('abort', onAbort);
      fn();
    };
    const onSeeked = () => done(() => resolve());
    const onErr = () => done(() => reject(new Error('视频抽帧失败')));
    const onAbort = () => done(() => reject(new DOMException('Aborted', 'AbortError')));
    const timer = window.setTimeout(() => done(() => reject(new Error('视频抽帧超时'))), SEEK_TIMEOUT_MS);

    video.addEventListener('seeked', onSeeked);
    video.addEventListener('error', onErr);
    signal?.addEventListener('abort', onAbort, { once: true });
    video.currentTime = target;
  });
}

/** 快速探测 MP4 / GIF 尺寸与时长（GIF 直接使用成熟开源 gifuct-js 解析头与帧时长） */
export async function probeCustomMedia(file: File, signal?: AbortSignal): Promise<MediaProbeInfo> {
  if (file.size <= 0) throw new Error('文件为空');
  if (file.size > MAX_FILE_BYTES) throw new Error('文件超过 40 MB 上限，请先压缩或裁短');

  const gif = isGifFile(file);
  const video = isVideoFile(file);
  if (!gif && !video) {
    throw new Error('仅支持 MP4 / WebM / GIF 动图');
  }

  if (gif) {
    const buf = await file.arrayBuffer();
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const parsed = parseGIF(buf);
    const frames = decompressFrames(parsed, false);
    const totalMs = frames.reduce((sum, f) => sum + (f.delay > 0 ? f.delay : 70), 0);
    return {
      name: file.name,
      mimeType: 'image/gif',
      isGif: true,
      width: Math.max(1, parsed.lsd.width),
      height: Math.max(1, parsed.lsd.height),
      durationSec: Math.max(0.2, totalMs / 1000),
    };
  }

  const url = URL.createObjectURL(file);
  try {
    const el = await loadVideoElement(url, signal);
    const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 3;
    return {
      name: file.name,
      mimeType: file.type || 'video/mp4',
      isGif: false,
      width: el.videoWidth || 320,
      height: el.videoHeight || 240,
      durationSec: dur,
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export interface DecodeCustomClipOptions {
  readonly clipStartSec: number;
  readonly clipDurationSec: number;
  readonly signal?: AbortSignal;
  readonly onProgress?: (current: number, total: number) => void;
}

export async function decodeCustomMediaClip(
  file: File,
  opts: DecodeCustomClipOptions
): Promise<DecodedMediaClip> {
  if (isGifFile(file)) {
    return decodeGifClip(file, opts);
  }
  return decodeVideoClip(file, opts);
}

/**
 * 使用成熟开源 gifuct-js 精确合成 GIF 多帧（完整处理 disposalType 1/2/3 与透明通道），
 * 解码结束立即清空所有临时画布释放内存。
 */
async function decodeGifClip(file: File, opts: DecodeCustomClipOptions): Promise<DecodedMediaClip> {
  const buf = await file.arrayBuffer();
  if (opts.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  const parsed = parseGIF(buf);
  const rawFrames = decompressFrames(parsed, true);
  if (rawFrames.length === 0) {
    throw new Error('该 GIF 未包含有效画面帧');
  }

  const srcW = Math.max(1, parsed.lsd.width);
  const srcH = Math.max(1, parsed.lsd.height);
  const startMs = Math.max(0, opts.clipStartSec) * 1000;
  const endMs = startMs + Math.max(0.5, Math.min(6, opts.clipDurationSec)) * 1000;

  const compCanvas = document.createElement('canvas');
  const patchCanvas = document.createElement('canvas');
  const outCanvas = document.createElement('canvas');
  compCanvas.width = srcW;
  compCanvas.height = srcH;

  try {
    const cctx = compCanvas.getContext('2d', { willReadFrequently: true })!;
    const pctx = patchCanvas.getContext('2d')!;
    let octx: CanvasRenderingContext2D | null = null;
    let outGrid = fitGrid(srcW, srcH);
    let crop: CropRect | null = null;
    let prevBackup: ImageData | null = null;

    const outFrames: RgbFrameSample[] = [];
    let cursorMs = 0;

    for (let i = 0; i < rawFrames.length; i++) {
      if (opts.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      const f = rawFrames[i];
      const delayMs = f.delay > 0 ? f.delay : 70;

      if (f.disposalType === 3) {
        prevBackup = cctx.getImageData(0, 0, srcW, srcH);
      }

      if (f.dims.width > 0 && f.dims.height > 0) {
        if (patchCanvas.width !== f.dims.width || patchCanvas.height !== f.dims.height) {
          patchCanvas.width = f.dims.width;
          patchCanvas.height = f.dims.height;
        }
        const patchImg = pctx.createImageData(f.dims.width, f.dims.height);
        patchImg.data.set(f.patch);
        pctx.putImageData(patchImg, 0, 0);
        cctx.drawImage(patchCanvas, f.dims.left, f.dims.top);
      }

      const inRange = (cursorMs + delayMs > startMs && cursorMs < endMs) || rawFrames.length === 1;
      cursorMs += delayMs;

      if (inRange && outFrames.length < MAX_FRAMES) {
        if (!crop) {
          const fullRgba = new Uint8Array(cctx.getImageData(0, 0, srcW, srcH).data);
          let hasAlpha = false;
          for (let k = 3; k < fullRgba.length; k += 4) {
            if (fullRgba[k] < 200) {
              hasAlpha = true;
              break;
            }
          }
          crop = hasAlpha ? { x: 0, y: 0, width: srcW, height: srcH } : detectLetterboxCrop(fullRgba, srcW, srcH);
          outGrid = fitGrid(crop.width, crop.height);
          outCanvas.width = outGrid.width;
          outCanvas.height = outGrid.height;
          octx = outCanvas.getContext('2d', { willReadFrequently: true })!;
        }

        octx!.clearRect(0, 0, outGrid.width, outGrid.height);
        octx!.drawImage(compCanvas, crop.x, crop.y, crop.width, crop.height, 0, 0, outGrid.width, outGrid.height);
        outFrames.push({
          width: outGrid.width,
          height: outGrid.height,
          rgba: new Uint8Array(octx!.getImageData(0, 0, outGrid.width, outGrid.height).data),
          durationMs: Math.max(20, delayMs),
        });
        opts.onProgress?.(outFrames.length, Math.min(rawFrames.length, MAX_FRAMES));
      }

      // 按 GIF 规范处理帧后处置
      if (f.disposalType === 2) {
        cctx.clearRect(f.dims.left, f.dims.top, f.dims.width, f.dims.height);
      } else if (f.disposalType === 3 && prevBackup) {
        cctx.putImageData(prevBackup, 0, 0);
        prevBackup = null;
      }

      if (cursorMs >= endMs && outFrames.length > 0) break;
    }

    const totalMs = outFrames.reduce((s, f) => s + f.durationMs, 0) || 1000;
    const effFps = Math.max(4, Math.min(24, Math.round((outFrames.length * 1000) / totalMs)));
    const sourceDurationMs = rawFrames.reduce((s, f) => s + (f.delay > 0 ? f.delay : 70), 0);

    return {
      name: file.name,
      mimeType: 'image/gif',
      isGif: true,
      sourceWidth: srcW,
      sourceHeight: srcH,
      sourceDurationSec: Math.max(0.2, sourceDurationMs / 1000),
      clipStartSec: opts.clipStartSec,
      clipDurationSec: totalMs / 1000,
      width: outGrid.width,
      height: outGrid.height,
      fps: effFps,
      frames: outFrames,
    };
  } finally {
    releaseCanvas(compCanvas);
    releaseCanvas(patchCanvas);
    releaseCanvas(outCanvas);
  }
}

async function decodeVideoClip(file: File, opts: DecodeCustomClipOptions): Promise<DecodedMediaClip> {
  const url = URL.createObjectURL(file);
  const probeCanvas = document.createElement('canvas');
  const canvas = document.createElement('canvas');

  try {
    const video = await loadVideoElement(url, opts.signal);
    const srcW = Math.max(1, video.videoWidth);
    const srcH = Math.max(1, video.videoHeight);
    const totalDur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 3;

    const clipStart = Math.max(0, Math.min(Math.max(0, totalDur - 0.5), opts.clipStartSec));
    const clipDur = Math.max(0.5, Math.min(6, opts.clipDurationSec, totalDur - clipStart));
    const count = Math.max(1, Math.min(MAX_FRAMES, Math.round(clipDur * TARGET_FPS)));
    const stepSec = count > 1 ? clipDur / count : clipDur;
    const frameDurMs = Math.round(stepSec * 1000);

    await seekVideo(video, clipStart + clipDur * 0.5, opts.signal);
    const probeGrid = fitGrid(srcW, srcH);
    probeCanvas.width = probeGrid.width;
    probeCanvas.height = probeGrid.height;
    const pctx = probeCanvas.getContext('2d', { willReadFrequently: true })!;
    pctx.drawImage(video, 0, 0, probeGrid.width, probeGrid.height);
    const probeRgba = new Uint8Array(pctx.getImageData(0, 0, probeGrid.width, probeGrid.height).data);
    const c = detectLetterboxCrop(probeRgba, probeGrid.width, probeGrid.height);
    releaseCanvas(probeCanvas);

    const crop: CropRect = {
      x: Math.round((c.x / probeGrid.width) * srcW),
      y: Math.round((c.y / probeGrid.height) * srcH),
      width: Math.max(16, Math.round((c.width / probeGrid.width) * srcW)),
      height: Math.max(16, Math.round((c.height / probeGrid.height) * srcH)),
    };

    const outGrid = fitGrid(crop.width, crop.height);
    canvas.width = outGrid.width;
    canvas.height = outGrid.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;

    const frames: RgbFrameSample[] = [];
    for (let i = 0; i < count; i++) {
      if (opts.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      await seekVideo(video, clipStart + i * stepSec, opts.signal);
      ctx.clearRect(0, 0, outGrid.width, outGrid.height);
      ctx.drawImage(video, crop.x, crop.y, crop.width, crop.height, 0, 0, outGrid.width, outGrid.height);
      frames.push({
        width: outGrid.width,
        height: outGrid.height,
        rgba: new Uint8Array(ctx.getImageData(0, 0, outGrid.width, outGrid.height).data),
        durationMs: frameDurMs,
      });
      opts.onProgress?.(i + 1, count);
    }

    return {
      name: file.name,
      mimeType: file.type || 'video/mp4',
      isGif: false,
      sourceWidth: srcW,
      sourceHeight: srcH,
      sourceDurationSec: totalDur,
      clipStartSec: clipStart,
      clipDurationSec: clipDur,
      width: outGrid.width,
      height: outGrid.height,
      fps: TARGET_FPS,
      frames,
    };
  } finally {
    releaseCanvas(probeCanvas);
    releaseCanvas(canvas);
    URL.revokeObjectURL(url);
  }
}
