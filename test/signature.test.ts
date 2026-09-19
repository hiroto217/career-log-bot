import { describe, expect, it } from "vitest";
import { verifyLineSignature } from "../src/line/signature";

describe("verifyLineSignature", () => {
  const secret = "test-channel-secret";
  const body = JSON.stringify({ destination: "xxx", events: [] });

  async function computeExpectedSignature(): Promise<string> {
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"]
    );
    const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body));
    let binary = "";
    for (const byte of new Uint8Array(sig)) binary += String.fromCharCode(byte);
    return btoa(binary);
  }

  it("accepts a correctly signed body", async () => {
    const signature = await computeExpectedSignature();
    await expect(verifyLineSignature(body, signature, secret)).resolves.toBe(true);
  });

  it("rejects a body with a mismatched signature", async () => {
    await expect(verifyLineSignature(body, "not-the-right-signature", secret)).resolves.toBe(
      false
    );
  });

  it("rejects a body signed with a different secret", async () => {
    const signature = await computeExpectedSignature();
    await expect(verifyLineSignature(body, signature, "a-different-secret")).resolves.toBe(false);
  });

  it("rejects when the signature header is missing", async () => {
    await expect(verifyLineSignature(body, null, secret)).resolves.toBe(false);
  });

  it("rejects when the raw body was tampered with after signing", async () => {
    const signature = await computeExpectedSignature();
    const tamperedBody = JSON.stringify({ destination: "xxx", events: [{ type: "message" }] });
    await expect(verifyLineSignature(tamperedBody, signature, secret)).resolves.toBe(false);
  });
});
