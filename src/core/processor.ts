import type { DecodedFrameView, FrameSource, ProcessOptions, RawFrameSet } from './types.ts';

const HISTORY = 3;
const ALPHA_CUT = 64;

// 在整数坐标下计算源像素与输出格子的重叠长度，避免非整数缩放时漏采细线。
function spans(src: number, dst: number) {
  return Array.from({ length: dst }, (_, i) => {
    const start = i * src, end = start + src;
    const parts = [];
    for (let j = Math.floor(start / dst); j * dst < end; j++) {
      parts.push({ index: j, weight: Math.min(end, (j + 1) * dst) - Math.max(start, j * dst) });
    }
    return parts;
  });
}

function sampler(raw: RawFrameSet, options: ProcessOptions) {
  const width = Math.max(1, Math.min(raw.width, Math.round(options.gridWidth)));
  const height = Math.max(1, Math.round(raw.height * width / raw.width));
  const { mode, threshold } = options.bgFilter;
  const min = mode === 'dark' ? threshold + 1 : 1;
  const max = mode === 'light' ? 254 - threshold : 255;

  // 同尺寸无需面积积分。仍复制两个平面，避免播放帧与原始素材共享可写内存。
  if (width === raw.width) {
    function read(index: number): DecodedFrameView {
      const luma = raw.lumaFrames[index].slice();
      const alpha = raw.alphaFrames?.[index]?.slice();
      if (mode !== 'none' || alpha) {
        for (let i = 0; i < luma.length; i++) {
          if (luma[i] < min || luma[i] > max || alpha?.[i] === 0) {
            luma[i] = 0;
            if (alpha) alpha[i] = 0;
          }
        }
      }
      return alpha ? { luma, alpha } : { luma };
    }
    return { width, height, read };
  }

  const xs = spans(raw.width, width), ys = spans(raw.height, height);
  const area = raw.width * raw.height;
  function read(index: number): DecodedFrameView {
    const src = raw.lumaFrames[index];
    const mask = raw.alphaFrames?.[index];
    const luma = new Uint8Array(width * height);
    const alpha = new Uint8Array(luma.length);
    let soft = false;
    let k = 0;
    for (const row of ys) {
      for (const col of xs) {
        let coverage = 0, light = 0;
        for (const y of row) {
          for (const x of col) {
            const i = y.index * raw.width + x.index;
            const value = src[i];
            if (!value || value < min || value > max) continue;
            const weight = x.weight * y.weight * (mask?.[i] ?? 255);
            coverage += weight;
            light += weight * value;
          }
        }
        if (coverage) {
          luma[k] = Math.round(light / coverage);
          alpha[k] = Math.max(1, Math.round(coverage / area));
          if (alpha[k] < 255) soft = true;
        }
        k++;
      }
    }
    return soft ? { luma, alpha } : { luma };
  }
  return { width, height, read };
}

// 有限历史上的自适应指数平滑。历史只存未平滑帧，单帧预览和顺序播放结果一致。
function smooth(history: DecodedFrameView[], options: ProcessOptions): DecodedFrameView {
  const current = history[history.length - 1];
  if (!options.smoothing || history.length === 1) return current;
  const luma = current.luma.slice();
  const strength = Math.min(0.9, Math.max(0, options.smoothingStrength));
  const threshold = Math.max(1, options.motionThreshold);
  for (let i = 0; i < luma.length; i++) {
    if (!luma[i]) continue;
    let result = luma[i], weight = 1;
    for (let j = history.length - 1; j > 0; j--) {
      const now = history[j], prev = history[j - 1];
      if (!prev.luma[i] || Math.abs((now.alpha?.[i] ?? 255) - (prev.alpha?.[i] ?? 255)) >= ALPHA_CUT) break;
      const delta = prev.luma[i] - now.luma[i];
      const motion = delta / threshold;
      const squared = motion * motion;
      weight *= strength / (1 + squared * squared);
      result += delta * weight;
    }
    luma[i] = Math.round(result);
  }
  return { luma, alpha: current.alpha };
}

function checkIndex(index: number, count: number) {
  if (!Number.isInteger(index) || index < 0 || index >= count) throw new RangeError('帧索引越界');
}

export function previewSingleFrame(raw: RawFrameSet, frameIndex: number, options: ProcessOptions): DecodedFrameView {
  checkIndex(frameIndex, raw.frameCount);
  const { read } = sampler(raw, options);
  const start = options.smoothing ? Math.max(0, frameIndex - HISTORY) : frameIndex;
  const history = [];
  for (let i = start; i <= frameIndex; i++) history.push(read(i));
  return smooth(history, options);
}

export function processRawFrameSet(raw: RawFrameSet, options: ProcessOptions): FrameSource {
  const { width, height, read } = sampler(raw, options);
  const history: DecodedFrameView[] = [];
  const frames: DecodedFrameView[] = [];
  let byteLength = 0;
  for (let i = 0; i < raw.frameCount; i++) {
    history.push(read(i));
    if (history.length > HISTORY + 1) history.shift();
    const frame = smooth(history, options);
    frames.push(frame);
    byteLength += frame.luma.byteLength + (frame.alpha?.byteLength ?? 0);
  }
  const { id, pipelineVersion, name, fps, frameCount, isStatic, createdAt } = raw;
  return {
    meta: {
      id, pipelineVersion, name, width, height, fps, frameCount, isStatic, createdAt,
      byteLength, hasAlpha: frames.some(frame => !!frame.alpha), hasEdge: false,
    },
    getFrame(index) {
      checkIndex(index, frames.length);
      return frames[index];
    },
    dispose() {
      frames.length = 0;
    },
  };
}
