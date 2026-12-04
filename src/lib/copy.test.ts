import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { copy, dictionaries, en, enNames, enProposed, proposed, setLocaleResolver } from "./copy";

/**
 * DESIGN.md §8 is the source of truth for UI words. This test reads the Copy
 * deck and Tooltips tables from the document itself, so a string can only be
 * used if it is written there — and `proposed` stays honest the other way.
 */

const design = readFileSync(new URL("../../docs/DESIGN.md", import.meta.url), "utf8");

function tableRows(heading: string): string[][] {
  const start = design.indexOf(heading);
  if (start < 0) throw new Error(`${heading} not found in DESIGN.md`);
  const rest = design.slice(start).split("\n").slice(1);
  const rows: string[][] = [];
  for (const line of rest) {
    if (line.startsWith("#")) break;
    if (!line.startsWith("|")) continue;
    const cells = line
      .split("|")
      .slice(1, -1)
      .map((c) => c.trim());
    if (cells.every((c) => /^-+$/.test(c))) continue;
    rows.push(cells);
  }
  return rows.slice(1); // drop the header row
}

const deck = new Set<string>();
for (const [, strings] of tableRows("### Copy deck")) {
  for (const s of (strings ?? "").split(" · ")) deck.add(s.trim());
}
const tooltips = new Set<string>();
for (const [, text] of tableRows("### Tooltips")) tooltips.add((text ?? "").trim());
// §6 Status badge labels ("Succeeded · Paid · …") are UI words too.
for (const [, , labels] of tableRows("### Status badge")) {
  for (const s of (labels ?? "").split(" · ")) deck.add(s.trim());
}

// §8 Lexicon ("one word per idea") lists the nouns the UI may use on their own.
{
  const start = design.indexOf("### Lexicon");
  const lines = design.slice(start).split("\n").slice(1, 4);
  for (const line of lines) {
    if (line.trim() === "" || line.startsWith("Use ")) continue;
    const words = line.replace(/^Micro mode:\s*/, "").replace(/\.$/, "");
    for (const w of words.split(" · ")) deck.add(w.trim());
  }
}

const templates = [...deck].filter((s) => s.includes("{"));

function matchesTemplate(output: string): boolean {
  return templates.some((t) => {
    const re = new RegExp("^" + t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\\\{[a-z]+\\\}/g, "(.+)") + "$");
    return re.test(output);
  });
}

type Leaf = string | ((...args: never[]) => string);
function leaves(obj: Record<string, unknown>, path: string[] = []): [string, Leaf][] {
  return Object.entries(obj).flatMap(([k, v]) =>
    typeof v === "object" && v !== null ? leaves(v as Record<string, unknown>, [...path, k]) : [[[...path, k].join("."), v as Leaf]],
  );
}

describe("copy deck", () => {
  it("reads the deck and tooltips from DESIGN.md", () => {
    expect(deck.size).toBeGreaterThan(150);
    expect(deck.has("Gross volume")).toBe(true);
    expect(deck.has("No payouts")).toBe(true);
    expect(tooltips.size).toBe(14);
  });

  it("every string in copy.ts is in the Copy deck or Tooltips", () => {
    const missing: string[] = [];
    for (const [path, leaf] of leaves(en)) {
      if (typeof leaf === "function") {
        const sample = (leaf as (x: string | number) => string)(path.endsWith("partners") ? 2 : "3:28 PM");
        if (!matchesTemplate(sample)) missing.push(`${path} → ${sample}`);
      } else if (!deck.has(leaf) && !tooltips.has(leaf)) {
        missing.push(`${path} → ${leaf}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it("proposed strings are not in DESIGN.md yet (move them into copy once accepted)", () => {
    for (const [path, leaf] of leaves(enProposed)) {
      const text = typeof leaf === "function" ? (leaf as (x: number) => string)(2) : leaf;
      expect(deck.has(text) || matchesTemplate(text), `${path}: ${text} is now in the deck`).toBe(false);
    }
  });

  it("reads the Lexicon too", () => {
    expect(deck.has("Statement")).toBe(true);
    expect(deck.has("Revenue log")).toBe(true);
  });
});

describe("French", () => {
  // Same keys, and each function takes the same arguments, so a key can't be missing in one language.
  const shape = (o: Record<string, unknown>) => leaves(o).map(([path, leaf]) => `${path}:${typeof leaf === "function" ? `fn${leaf.length}` : "s"}`).sort();

  it("has every key English has, and no other", () => {
    const fr = dictionaries["fr-FR"];
    expect(shape(fr.copy)).toEqual(shape(en));
    expect(shape(fr.proposed)).toEqual(shape(enProposed));
    expect(shape(fr.names)).toEqual(shape(enNames));
  });

  it("is what copy, proposed and names read once the locale is French", () => {
    try {
      setLocaleResolver(() => "fr-FR");
      expect(copy.shell.home).toBe("Accueil");
      expect(proposed.signIn).toBe("Se connecter");
      expect(copy.cards.toPay("Alex")).toBe("À verser à Alex");
      expect(copy.cards.expenses).toBe("Charges");
      setLocaleResolver(() => "en-US");
      expect(copy.shell.home).toBe("Home");
    } finally {
      setLocaleResolver(() => "en-US");
    }
  });
});

