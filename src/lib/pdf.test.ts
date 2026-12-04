import { describe, expect, it } from "vitest";
import { PdfDocument, textWidth } from "./pdf";

describe("PDF writer", () => {
  it("measures text with the Helvetica metrics, accents like their letters", () => {
    expect(textWidth("0", 10)).toBeCloseTo(5.56, 5);
    expect(textWidth("$1,260.00", 10)).toBeCloseTo((556 * 7 + 278 * 2) / 100, 5);
    expect(textWidth("é", 12)).toBe(textWidth("e", 12));
    expect(textWidth("W", 10, "bold")).toBeCloseTo(9.44, 5);
  });

  it("writes a file whose cross-reference table points at every object", () => {
    const doc = new PdfDocument("Statement · Sam");
    const page = doc.page();
    page.text(56, 700, "Statement", { size: 20, face: "bold" });
    page.text(539, 680, "−$12.00 (net) \\ €40,00", { align: "right" });
    page.rule(56, 670, 539);
    const bytes = Buffer.from(doc.bytes(new Date("2026-10-10T12:00:00Z")));
    const text = bytes.toString("latin1");
    expect(text.startsWith("%PDF-1.4\n")).toBe(true);
    expect(text.trimEnd().endsWith("%%EOF")).toBe(true);
    // Parentheses and backslashes escaped; − becomes a hyphen, € its WinAnsi byte.
    expect(text).toContain("(-$12.00 \\(net\\) \\\\ \\20040,00) Tj");
    const xref = Number(/startxref\n(\d+)/.exec(text)?.[1]);
    expect(text.slice(xref, xref + 4)).toBe("xref");
    const offsets = [...text.slice(xref).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
    expect(offsets.length).toBeGreaterThan(5);
    offsets.forEach((o, i) => expect(text.slice(o, o + `${i + 1} 0 obj`.length)).toBe(`${i + 1} 0 obj`));
    expect(text).toContain("/CreationDate (D:20261010120000Z)");
  });
});
