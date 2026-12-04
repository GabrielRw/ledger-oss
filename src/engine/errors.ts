export type FormulaErrorCode =
  | "too_long"
  | "syntax"
  | "unknown_name"
  | "unknown_function"
  | "arity"
  | "type"
  | "division_by_zero"
  | "negative_result"
  | "invalid_argument";

/** Every failure the parser or evaluator can report, with the span it points at. */
export class FormulaError extends Error {
  readonly code: FormulaErrorCode;
  readonly start: number;
  readonly end: number;

  constructor(code: FormulaErrorCode, message: string, start = 0, end = start) {
    super(message);
    this.name = "FormulaError";
    this.code = code;
    this.start = start;
    this.end = end;
  }
}
