/**
 * A small PDF writer for statements and the revenue log: A4 pages, the
 * standard Helvetica faces (no embedded fonts), text left or right aligned,
 * thin rules. Text is WinAnsi-encoded, which covers English and French.
 * Enough for documents made of lines of text, with no dependency.
 */

export type Face = "regular" | "bold";
export type Tone = "text" | "secondary";

/** Advance widths in 1/1000 em for printable ASCII (32–126), from the Adobe AFM files. */
const REGULAR = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667,
  611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222,
  833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];
const BOLD = [
  278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667,
  611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278,
  889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584,
];

/** Unicode → WinAnsi byte for what isn't the same in Latin-1. */
const WIN_ANSI: Record<string, number> = {
  "\u20ac": 0x80, // €
  "\u201a": 0x82,
  "\u201e": 0x84,
  "\u2026": 0x85, // …
  "\u2018": 0x91,
  "\u2019": 0x92,
  "\u201c": 0x93,
  "\u201d": 0x94,
  "\u2022": 0x95, // •
  "\u2013": 0x96, // –
  "\u2014": 0x97, // —
  "\u2122": 0x99,
  "\u0152": 0x8c,
  "\u0153": 0x9c,
  "\u2212": 0x2d, // minus sign → hyphen: the standard fonts have no U+2212
  "\u202f": 0xa0, // narrow no-break space (fr-FR thousands) → no-break space
  "\u2009": 0x20, // thin space → space
};

/** Accented letters measure like their base letter. */
function baseOf(ch: string): string {
  const plain = ch.normalize("NFD").replace(/[̀-ͯ]/g, "");
  return plain.length === 1 ? plain : ch;
}

function encodeChar(ch: string): number {
  const mapped = WIN_ANSI[ch];
  if (mapped !== undefined) return mapped;
  const code = ch.codePointAt(0) ?? 63;
  if (code >= 32 && code <= 126) return code;
  if (code >= 0xa0 && code <= 0xff) return code;
  return 63; // "?"
}

function widthOf(ch: string, face: Face): number {
  const table = face === "bold" ? BOLD : REGULAR;
  const code = encodeChar(ch);
  if (code >= 32 && code <= 126) return table[code - 32] ?? 556;
  if (code === 0x80) return 556; // €
  if (code === 0x96) return 556; // –
  if (code === 0x97) return 1000; // —
  if (code === 0x85) return 1000; // …
  if (code === 0xa0) return 278;
  const base = baseOf(ch).codePointAt(0) ?? 0;
  if (base >= 32 && base <= 126) return table[base - 32] ?? 556;
  return 556;
}

export function textWidth(text: string, size: number, face: Face = "regular"): number {
  let w = 0;
  for (const ch of text) w += widthOf(ch, face);
  return (w * size) / 1000;
}

function pdfString(text: string): string {
  let out = "(";
  for (const ch of text) {
    const b = encodeChar(ch);
    if (b === 0x28 || b === 0x29 || b === 0x5c) out += "\\" + String.fromCharCode(b);
    else if (b < 32 || b > 126) out += "\\" + b.toString(8).padStart(3, "0");
    else out += String.fromCharCode(b);
  }
  return out + ")";
}

const TONES: Record<Tone, string> = { text: "0.208 0.227 0.267", secondary: "0.408 0.451 0.522" };

export const A4 = { width: 595.28, height: 841.89 };

export class PdfPage {
  readonly ops: string[] = [];

  text(x: number, y: number, text: string, o: { size?: number; face?: Face; tone?: Tone; align?: "left" | "right" } = {}): void {
    const size = o.size ?? 10;
    const face = o.face ?? "regular";
    const left = o.align === "right" ? x - textWidth(text, size, face) : x;
    this.ops.push(`BT ${TONES[o.tone ?? "text"]} rg /${face === "bold" ? "F2" : "F1"} ${size} Tf ${left.toFixed(2)} ${y.toFixed(2)} Td ${pdfString(text)} Tj ET`);
  }

  rule(x1: number, y: number, x2: number): void {
    this.ops.push(`0.922 0.933 0.945 RG 0.75 w ${x1.toFixed(2)} ${y.toFixed(2)} m ${x2.toFixed(2)} ${y.toFixed(2)} l S`);
  }
}

export class PdfDocument {
  private readonly pages: PdfPage[] = [];
  constructor(private readonly title: string) {}

  page(): PdfPage {
    const p = new PdfPage();
    this.pages.push(p);
    return p;
  }

  /** The file, as bytes. */
  bytes(createdAt = new Date()): Uint8Array {
    const objects: string[] = [];
    const add = (body: string) => {
      objects.push(body);
      return objects.length;
    };
    const catalog = add("");
    const pagesObj = add("");
    const f1 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
    const f2 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
    const kids: number[] = [];
    for (const p of this.pages) {
      const content = p.ops.join("\n");
      const stream = add(`<< /Length ${Buffer.byteLength(content, "latin1")} >>\nstream\n${content}\nendstream`);
      kids.push(add(`<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 ${A4.width} ${A4.height}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> >> /Contents ${stream} 0 R >>`));
    }
    objects[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R >>`;
    objects[pagesObj - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(" ")}] /Count ${kids.length} >>`;
    const stamp = createdAt.toISOString().replace(/[-:T]/g, "").slice(0, 14);
    const info = add(`<< /Title ${pdfString(this.title)} /Producer (Ledger) /CreationDate (D:${stamp}Z) >>`);

    let out = "%PDF-1.4\n%\xe2\xe3\xcf\xd3\n";
    const offsets: number[] = [];
    objects.forEach((body, i) => {
      offsets.push(Buffer.byteLength(out, "latin1"));
      out += `${i + 1} 0 obj\n${body}\nendobj\n`;
    });
    const xref = Buffer.byteLength(out, "latin1");
    out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    for (const o of offsets) out += `${String(o).padStart(10, "0")} 00000 n \n`;
    out += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    return new Uint8Array(Buffer.from(out, "latin1"));
  }
}
