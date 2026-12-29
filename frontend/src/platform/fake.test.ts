import { describe, expect, it } from "vitest";
import { createFakeFileProvider } from "./fake";

describe("FakeFileProvider fingerprints", () => {
  it("uses an injected __FBM_FAKE_SAMPLE__ fixture in browser tests", async () => {
    window.__FBM_FAKE_SAMPLE__ = '{"injected":true}';
    try {
      const provider = createFakeFileProvider();
      const file = await provider.openFile();
      expect(file?.content).toBe('{"injected":true}');
    } finally {
      delete window.__FBM_FAKE_SAMPLE__;
    }
  });

  it("uses real SHA-256 (known abc test vector)", async () => {
    const provider = createFakeFileProvider();
    const saved = await provider.saveCopyToPath("/virtual/abc.txt", "abc");
    expect(saved?.fingerprint.sha256).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
    expect(saved?.fingerprint.size).toBe(3);
  });

  it("stores, seeds and fails preferences saves through debug hooks", async () => {
    const provider = createFakeFileProvider();
    expect(await provider.loadPreferences()).toBe("");
    expect(provider.debug.readPreferences()).toBeNull();

    provider.debug.seedPreferences('{"seeded":true}');
    expect(await provider.loadPreferences()).toBe('{"seeded":true}');
    expect(provider.debug.readPreferences()).toBe('{"seeded":true}');

    await provider.savePreferences("saved");
    expect(await provider.loadPreferences()).toBe("saved");
    expect(provider.debug.readPreferences()).toBe("saved");

    provider.debug.failNextPreferencesSave();
    await expect(provider.savePreferences("lost")).rejects.toThrow(/simulated/);
    expect(await provider.loadPreferences()).toBe("saved");
    await provider.savePreferences("recovered");
    expect(await provider.loadPreferences()).toBe("recovered");
  });

  it("records Firefox URIs and supports a one-shot launcher failure", async () => {
    const provider = createFakeFileProvider();
    const uri = "https://example.com/?a=1&b=2";
    await provider.openInFirefox(uri);
    expect(provider.debug.firefoxOpened).toEqual([uri]);

    provider.debug.failNextFirefoxOpen();
    await expect(provider.openInFirefox("https://example.org/")).rejects.toThrow(
      "simulated Firefox launch failure",
    );
    expect(provider.debug.firefoxOpened).toEqual([uri]);
    await provider.openInFirefox("https://example.org/");
    expect(provider.debug.firefoxOpened).toEqual([uri, "https://example.org/"]);
  });
});
