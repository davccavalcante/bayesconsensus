import { describe, expect, it } from "vitest";
import { AuditChain, type AuditEntry, GENESIS_HASH, sha256Hex, verifyChain } from "../src/audit/index.js";

describe("sha256Hex", () => {
  it("matches the known digest of a string", async () => {
    expect(await sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
});

describe("AuditChain", () => {
  it("seals entries into a verifiable hash chain", async () => {
    const chain = new AuditChain();
    const first = await chain.append({ kind: "consensus", item: "i1", label: "yes" });
    const second = await chain.append({ kind: "consensus", item: "i2", label: "no" });
    expect(first.index).toBe(0);
    expect(first.previousHash).toBe(GENESIS_HASH);
    expect(second.previousHash).toBe(first.hash);
    expect(chain.length).toBe(2);
    expect(await verifyChain(chain.toArray())).toEqual({ valid: true });
  });

  it("detects a tampered payload", async () => {
    const chain = new AuditChain();
    await chain.append({ value: 1 });
    await chain.append({ value: 2 });
    const entries = chain.toArray();
    const tampered: AuditEntry[] = [
      { ...(entries[0] as AuditEntry), payload: { value: 999 } },
      entries[1] as AuditEntry,
    ];
    expect(await verifyChain(tampered)).toEqual({ valid: false, brokenAt: 0 });
  });

  it("detects a broken link", async () => {
    const chain = new AuditChain();
    await chain.append({ value: 1 });
    await chain.append({ value: 2 });
    const entries = chain.toArray();
    const broken: AuditEntry[] = [
      entries[0] as AuditEntry,
      { ...(entries[1] as AuditEntry), previousHash: GENESIS_HASH },
    ];
    const result = await verifyChain(broken);
    expect(result.valid).toBe(false);
    expect(result.brokenAt).toBe(1);
  });

  it("seals an optional timestamp into the hash", async () => {
    const chain = new AuditChain();
    const entry = await chain.append({ value: 1 }, { timestamp: "2026-06-24T00:00:00.000Z" });
    expect(entry.timestamp).toBe("2026-06-24T00:00:00.000Z");
    expect(await verifyChain(chain.toArray())).toEqual({ valid: true });
  });
});
