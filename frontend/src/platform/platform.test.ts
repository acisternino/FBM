import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  hasWailsBridge,
  isWailsRuntime,
  resolveDefaultFileProvider,
  setDefaultFileProviderForTests,
} from "./index";

function clearWailsGlobals() {
  const w = window as unknown as Record<string, unknown>;
  delete w._wails;
  delete w.webkit;
  delete w.chrome;
  delete w.wails;
}

describe("FileProvider bootstrap", () => {
  beforeEach(() => {
    clearWailsGlobals();
    setDefaultFileProviderForTests(null);
  });
  afterEach(() => {
    clearWailsGlobals();
    setDefaultFileProviderForTests(null);
    vi.useRealTimers();
  });

  it("selects the Wails provider when runtime environment is present", async () => {
    (window as unknown as Record<string, unknown>)._wails = {
      environment: { OS: "linux", Arch: "amd64", Debug: false },
    };
    expect(isWailsRuntime()).toBe(true);
    const provider = await resolveDefaultFileProvider();
    expect((provider as unknown as Record<string, unknown>).debug).toBeUndefined();
  });

  it("selects the Wails provider when only the native bridge exists yet", async () => {
    (window as unknown as Record<string, unknown>).webkit = {
      messageHandlers: { external: { postMessage: () => {} } },
    };
    expect(isWailsRuntime()).toBe(false);
    expect(hasWailsBridge()).toBe(true);
    const provider = await resolveDefaultFileProvider();
    expect((provider as unknown as Record<string, unknown>).debug).toBeUndefined();
  });

  it("waits for runtime-config-ready during bootstrap grace before choosing", async () => {
    vi.useFakeTimers();
    const promise = resolveDefaultFileProvider();
    (window as unknown as Record<string, unknown>)._wails = {
      environment: { OS: "linux", Arch: "amd64", Debug: true },
    };
    window.dispatchEvent(new Event("wails:runtime-config-ready"));
    const provider = await promise;
    expect((provider as unknown as Record<string, unknown>).debug).toBeUndefined();
  });

  it("falls back to the fake provider in a plain browser", async () => {
    vi.useFakeTimers();
    const promise = resolveDefaultFileProvider();
    await vi.advanceTimersByTimeAsync(200);
    const provider = await promise;
    expect((provider as unknown as Record<string, unknown>).debug).toBeDefined();
  });
});
