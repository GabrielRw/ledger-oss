import { FormulaError } from "./errors";

export const MAX_FORMULA_LENGTH = 500;

export type Token =
  | { kind: "number"; text: string; percent: boolean; start: number; end: number }
  | { kind: "ident"; text: string; start: number; end: number }
  | { kind: "op"; text: Operator; start: number; end: number }
  | { kind: "end"; start: number; end: number };

export type Operator = "+" | "-" | "*" | "/" | "(" | ")" | "," | "<" | "<=" | ">" | ">=" | "==" | "!=";

const TWO_CHAR: Operator[] = ["<=", ">=", "==", "!="];
const ONE_CHAR: Operator[] = ["+", "-", "*", "/", "(", ")", ",", "<", ">"];

/** Splits a formula into tokens. Only the SPEC.md grammar's characters are accepted. */
export function tokenize(source: string): Token[] {
  if (source.length > MAX_FORMULA_LENGTH) {
    throw new FormulaError("too_long", `Formula longer than ${MAX_FORMULA_LENGTH} characters.`, MAX_FORMULA_LENGTH, source.length);
  }
  const tokens: Token[] = [];
  let i = 0;
  while (i < source.length) {
    const ch = source[i] as string;
    if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r") {
      i++;
      continue;
    }
    if (isDigit(ch) || (ch === "." && isDigit(source[i + 1] ?? ""))) {
      const start = i;
      while (isDigit(source[i] ?? "")) i++;
      if (source[i] === ".") {
        i++;
        if (!isDigit(source[i] ?? "")) throw new FormulaError("syntax", "Digits expected after the decimal point.", start, i);
        while (isDigit(source[i] ?? "")) i++;
      }
      let percent = false;
      if (source[i] === "%") {
        percent = true;
        i++;
      }
      const text = source.slice(start, percent ? i - 1 : i);
      if (isIdentStart(source[i] ?? "") || source[i] === ".") {
        throw new FormulaError("syntax", `Unexpected "${source[i]}" after a number.`, i, i + 1);
      }
      tokens.push({ kind: "number", text: text.startsWith(".") ? "0" + text : text, percent, start, end: i });
      continue;
    }
    if (isIdentStart(ch)) {
      const start = i;
      while (isIdentChar(source[i] ?? "")) i++;
      tokens.push({ kind: "ident", text: source.slice(start, i), start, end: i });
      continue;
    }
    const two = source.slice(i, i + 2);
    if ((TWO_CHAR as string[]).includes(two)) {
      tokens.push({ kind: "op", text: two as Operator, start: i, end: i + 2 });
      i += 2;
      continue;
    }
    if ((ONE_CHAR as string[]).includes(ch)) {
      tokens.push({ kind: "op", text: ch as Operator, start: i, end: i + 1 });
      i++;
      continue;
    }
    if (ch === "=") throw new FormulaError("syntax", 'Use "==" to compare.', i, i + 1);
    throw new FormulaError("syntax", `Unexpected "${ch}".`, i, i + 1);
  }
  tokens.push({ kind: "end", start: source.length, end: source.length });
  return tokens;
}

function isDigit(ch: string): boolean {
  return ch >= "0" && ch <= "9";
}
function isIdentStart(ch: string): boolean {
  return (ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z") || ch === "_";
}
function isIdentChar(ch: string): boolean {
  return isIdentStart(ch) || isDigit(ch);
}
