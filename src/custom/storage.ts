import { createStore, del, get, set } from 'idb-keyval';
import type { BakedCustomAsset, PluginBackgroundMode } from './types.ts';

const MODE_KEY = 'dsh-asciify.bg-mode';
const ACTIVE_KEY = 'current';
const store = typeof indexedDB !== 'undefined' ? createStore('dsh-asciify-custom-db', 'assets') : null;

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

/** 覆写保存当前生效的紧凑 RG8 帧（自动替换旧资产，零孤儿数据） */
export async function saveCustomAsset(asset: BakedCustomAsset): Promise<boolean> {
  if (!store) return false;
  try {
    await set(ACTIVE_KEY, asset, store);
    return true;
  } catch {
    return false;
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
