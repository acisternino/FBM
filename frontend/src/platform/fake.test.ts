import { describe, expect, it } from "vitest";
import { createFakeFileProvider } from "./fake";

describe("FakeFileProvider fingerprints", () => {
  it("uses real SHA-256 (known abc test vector)", async () => {
    const provider = createFakeFileProvider();
    const saved = await provider.saveCopyToPath("/virtual/abc.txt", "abc");
    expect(saved?.fingerprint.sha256).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
    expect(saved?.fingerprint.size).toBe(3);
  });
});
