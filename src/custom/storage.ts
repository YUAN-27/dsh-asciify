import { createStore, del, get, set } from 'idb-keyval';
import type { BakedCustomAsset, PluginBackgroundMode } from './types.ts';

const MODE_KEY = 'dsh-asciify.bg-mode';
const ACTIVE_KEY = 'current';
const store = typeof indexedDB !== 'undefined' ? createStore('dsh-asciify-custom-db', 'assets') : null;

export type SaveAssetFailureReason = 'unavailable' | 'quota' | 'unknown';

export interface SaveAssetResult {
  readonly ok: boolean;
  readonly reason?: SaveAssetFailureReason;
  readonly message?: string;
}

export interface StorageUsageEstimate {
  readonly usageBytes: number;
  readonly quotaBytes: number;
}

export function classifyStorageError(err: unknown): SaveAssetFailureReason {
  const seen = new Set<unknown>();
  let cur: unknown = err;
  while (cur && typeof cur === 'object' && !seen.has(cur)) {
    seen.add(cur);
    const e = cur as { name?: string; code?: number; message?: string; cause?: unknown };
    const name = typeof e.name === 'string' ? e.name : '';
    const msg = typeof e.message === 'string' ? e.message : '';
    if (
      name === 'QuotaExceededError' ||
      name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
      e.code === 22 ||
      e.code === 1014 ||
      /quota|storage full|disk full/i.test(msg)
    ) {
      return 'quota';
    }
    cur = e.cause;
  }
  return 'unknown';
}

export function readBackgroundMode(): PluginBackgroundMode {
  try {
    return window.localStorage.getItem(MODE_KEY) === 'custom' ? 'custom' : 'celestial';
  } catch {
    return 'celestial';
  }
}

export function writeBackgroundMode(mode: PluginBackgroundMode): void {
  try {
    window.localStorage.setItem(MODE_KEY, mode);
  } catch {
    // Ignore storage denial in sandboxed contexts.
  }
}

/** 通过 idb-keyval 按需读取已烘焙的紧凑自定义动画（未切自定义模式时不加载进内存） */
export async function loadSavedCustomAsset(): Promise<BakedCustomAsset | null> {
  if (!store) return null;
  try {
    const val = await get<BakedCustomAsset>(ACTIVE_KEY, store);
    if (val && Array.isArray(val.frames) && val.frames.length > 0 && val.width > 0 && val.height > 0) {
      return val;
    }
    return null;
  } catch {
    return null;
  }
}

/** 覆写保存当前生效的紧凑 RG8 帧（自动替换旧资产，并区分 QuotaExceededError） */
export async function saveCustomAsset(asset: BakedCustomAsset): Promise<SaveAssetResult> {
  if (!store) {
    return { ok: false, reason: 'unavailable', message: 'IndexedDB unavailable' };
  }
  try {
    await set(ACTIVE_KEY, asset, store);
    return { ok: true };
  } catch (err) {
    const reason = classifyStorageError(err);
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, reason, message };
  }
}

/** 清空本地持久化素材并释放 IndexedDB 空间 */
export async function clearSavedCustomAsset(): Promise<void> {
  if (!store) return;
  try {
    await del(ACTIVE_KEY, store);
  } catch {
    // Ignore deletion failure in restricted environments.
  }
}

/** 安全查询当前源的本地存储占用与配额（用于空间不足时向用户展示） */
export async function estimateStorageUsage(): Promise<StorageUsageEstimate | null> {
  try {
    const est = await navigator.storage?.estimate?.();
    if (!est || typeof est.usage !== 'number' || typeof est.quota !== 'number') return null;
    return { usageBytes: est.usage, quotaBytes: est.quota };
  } catch {
    return null;
  }
}
