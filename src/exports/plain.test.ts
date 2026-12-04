import { describe, expect, it } from "vitest";
import { json, plain } from "./plain";

describe("export rows", () => {
  it("keeps money exact, files as base64 and leaves secrets out", () => {
    const row = plain(
      { id: "c1", gross: 123_456_789_012_345_678n, data: Buffer.from("receipt"), tokenEnc: "v1:secret", at: new Date("2026-10-01T00:00:00Z"), note: null },
      ["tokenEnc"],
    );
    expect(row).toEqual({ id: "c1", gross: "123456789012345678", data: "cmVjZWlwdA==", at: new Date("2026-10-01T00:00:00Z"), note: null });
    expect(JSON.parse(json(row))).toEqual({ id: "c1", gross: "123456789012345678", data: "cmVjZWlwdA==", at: "2026-10-01T00:00:00.000Z", note: null });
  });

  it("writes nested bigints as strings", () => {
    expect(json({ totals: { net: 1050n }, list: [1n, 2n] })).toBe('{"totals":{"net":"1050"},"list":["1","2"]}');
  });
});
