/**
 * Debounce por chave: várias notificações seguidas para o mesmo dado (ex.:
 * `scene:abc`) resultam em uma única releitura do banco.
 */
export interface KeyedDebouncer {
  schedule: (key: string, fn: () => void) => void;
  cancelAll: () => void;
}

export function createKeyedDebouncer(delayMs: number): KeyedDebouncer {
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  return {
    schedule(key, fn) {
      const previous = timers.get(key);
      if (previous) {
        clearTimeout(previous);
      }
      timers.set(
        key,
        setTimeout(() => {
          timers.delete(key);
          fn();
        }, delayMs),
      );
    },
    cancelAll() {
      for (const timer of timers.values()) {
        clearTimeout(timer);
      }
      timers.clear();
    },
  };
}
