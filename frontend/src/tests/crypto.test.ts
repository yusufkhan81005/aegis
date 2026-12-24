import { describe, expect, it } from "vitest";
import { arrayBufferToBase64, base64ToUint8Array, sha256File, sha256Hex, sha256Text } from "../lib/crypto";

describe("SHA-256 browser hashing", () => {
  it("matches the known SHA-256 of 'abc'", async () => {
    // NIST test vector: SHA-256("abc")
    expect(await sha256Text("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  it("matches the known SHA-256 of the empty string", async () => {
    expect(await sha256Text("")).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  });

  it("hashes a Blob/File identically to its bytes", async () => {
    const blob = new Blob(["abc"], { type: "text/plain" });
    expect(await sha256File(blob)).toBe(await sha256Text("abc"));
  });

  it("hashes a Uint8Array subarray using only the visible window", async () => {
    const full = new TextEncoder().encode("xxabcxx");
    const window = full.subarray(2, 5);
    expect(await sha256Hex(window)).toBe(await sha256Text("abc"));
  });

  it("round-trips binary data through base64", () => {
    const original = new Uint8Array(1024);
    for (let i = 0; i < original.length; i += 1) original[i] = i % 256;
    const encoded = arrayBufferToBase64(original.buffer);
    const decoded = base64ToUint8Array(encoded);
    expect(Array.from(decoded)).toEqual(Array.from(original));
  });
});
