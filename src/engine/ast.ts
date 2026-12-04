import type { Rational } from "./rational";

export type BinaryOp = "+" | "-" | "*" | "/" | "<" | "<=" | ">" | ">=" | "==" | "!=" | "and" | "or";
export type UnaryOp = "-" | "not";

export type Span = { start: number; end: number };

export type Node =
  | ({ type: "number"; value: Rational; text: string } & Span)
  | ({ type: "variable"; name: string } & Span)
  | ({ type: "unary"; op: UnaryOp; operand: Node } & Span)
  | ({ type: "binary"; op: BinaryOp; left: Node; right: Node } & Span)
  | ({ type: "call"; name: string; args: Node[] } & Span);

/** The names a formula refers to, in order of first appearance. */
export function variablesUsed(node: Node, out: string[] = []): string[] {
  switch (node.type) {
    case "variable":
      if (!out.includes(node.name)) out.push(node.name);
      break;
    case "unary":
      variablesUsed(node.operand, out);
      break;
    case "binary":
      variablesUsed(node.left, out);
      variablesUsed(node.right, out);
      break;
    case "call":
      for (const a of node.args) variablesUsed(a, out);
      break;
    case "number":
      break;
  }
  return out;
}
