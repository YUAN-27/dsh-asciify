declare module 'react' {
  export interface RefObject<T> {
    current: T;
  }
  export interface ChangeEvent<T = Element> {
    currentTarget: T;
    target: T;
  }
  const React: {
    Fragment: unknown;
    createElement: (type: unknown, props?: Record<string, unknown> | null, ...children: unknown[]) => unknown;
    useRef: <T>(initial: T) => RefObject<T>;
    useEffect: (effect: () => void | (() => void), deps?: readonly unknown[]) => void;
    useSyncExternalStore: <T>(
      subscribe: (onStoreChange: () => void) => () => void,
      getSnapshot: () => T
    ) => T;
  };
  export default React;
}
