import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createKeyedDebouncer } from "./keyedDebounce";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("createKeyedDebouncer", () => {
  it("junta chamadas seguidas da mesma chave em uma só", () => {
    const debouncer = createKeyedDebouncer(100);
    const fn = vi.fn();
    debouncer.schedule("log:1", fn);
    vi.advanceTimersByTime(50);
    debouncer.schedule("log:1", fn);
    vi.advanceTimersByTime(99);
    expect(fn).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("chaves diferentes rodam independentes", () => {
    const debouncer = createKeyedDebouncer(100);
    const a = vi.fn();
    const b = vi.fn();
    debouncer.schedule("a", a);
    debouncer.schedule("b", b);
    vi.advanceTimersByTime(100);
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(1);
  });

  it("cancelAll descarta o que estava agendado", () => {
    const debouncer = createKeyedDebouncer(100);
    const fn = vi.fn();
    debouncer.schedule("a", fn);
    debouncer.cancelAll();
    vi.advanceTimersByTime(500);
    expect(fn).not.toHaveBeenCalled();
  });
});
