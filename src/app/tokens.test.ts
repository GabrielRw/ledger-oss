import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * DESIGN.md §2 lists the colour tokens as a CSS block. globals.css must carry
 * every one of them with the same value, so a change to the design document
 * shows up here before it shows up on screen.
 */

const design = readFileSync(new URL("../../docs/DESIGN.md", import.meta.url), "utf8");
const css = readFileSync(new URL("./globals.css", import.meta.url), "utf8");

function tokens(source: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const m of source.matchAll(/(--[a-z0-9-]+):\s*([^;]+);/g)) {
    map.set(m[1] as string, (m[2] as string).replace(/\s+/g, " ").trim().toLowerCase());
  }
  return map;
}

const designBlock = design.slice(design.indexOf("```css"), design.indexOf("```", design.indexOf("```css") + 6));
const designTokens = tokens(designBlock);
const cssTokens = tokens(css);

describe("DESIGN.md tokens as CSS variables", () => {
  it("DESIGN.md §2 declares the expected tokens", () => {
    expect(designTokens.size).toBe(27);
  });

  it("globals.css has every token with the same value", () => {
    const diffs: string[] = [];
    for (const [name, value] of designTokens) {
      const actual = cssTokens.get(name);
      if (actual !== value) diffs.push(`${name}: DESIGN.md ${value} vs globals.css ${actual ?? "(missing)"}`);
    }
    expect(diffs).toEqual([]);
  });

  it("uses the Stripe Dashboard system font stack and tabular numerals", () => {
    expect(css).toContain('-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Ubuntu, sans-serif');
    expect(css).toContain("font-variant-numeric: tabular-nums");
    expect(css).toContain("-webkit-font-smoothing: antialiased");
  });
});
