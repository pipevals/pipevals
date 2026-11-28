import { DotPathError } from "@pipevals/workflow-walker";

export type CompareOp = "==" | "!=" | ">" | "<" | ">=" | "<=";
type Literal = string | number | boolean | null;
type Segment = string | number;

export type Expr = { start: number; end: number; source: string } & (
  | { kind: "literal"; value: Literal }
  | { kind: "path"; segments: Segment[] }
  | { kind: "not"; operand: Expr }
  | { kind: "logical"; op: "&&" | "||"; left: Expr; right: Expr }
  | { kind: "compare"; op: CompareOp; left: Expr; right: Expr }
);

type PathExpr = Extract<Expr, { kind: "path" }>;
type ExprFields = Expr extends infer E
  ? E extends unknown
    ? Omit<E, "source">
    : never
  : never;

export interface ExpressionError {
  message: string;
  offset: number;
}

export type ParseResult =
  { ok: true; expression: Expr } | { ok: false; error: ExpressionError };

class ExpressionSyntaxError extends Error {
  constructor(
    message: string,
    readonly offset: number,
  ) {
    super(message);
  }
}

export class ExpressionTypeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ExpressionTypeError";
  }
}

type TokenKind =
  "number" | "string" | "name" | "op" | "(" | ")" | "." | "[" | "]" | "end";

interface Token {
  kind: TokenKind;
  text: string;
  value?: Literal;
  start: number;
  end: number;
}

const COMPARE_OPS = new Set(["==", "!=", ">", "<", ">=", "<="]);
const TWO_CHAR_OPS = new Set(["==", "!=", ">=", "<=", "&&", "||"]);
const PUNCTUATION = new Set(["(", ")", ".", "[", "]"]);
const NUMBER = /-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
const NAME = /[A-Za-z_$][\w$]*/y;
const SEGMENT = /[\w$-]+/y;
const ROOTS = new Set(["steps", "trigger"]);

function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;

  const match = (re: RegExp) => {
    re.lastIndex = i;
    return re.exec(text)?.[0];
  };
  const push = (kind: TokenKind, length: number, value?: Literal) => {
    tokens.push({
      kind,
      text: text.slice(i, i + length),
      value,
      start: i,
      end: i + length,
    });
    i += length;
  };

  while (i < text.length) {
    const ch = text[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    if (ch === '"' || ch === "'") {
      let j = i + 1;
      let value = "";
      while (j < text.length && text[j] !== ch) {
        if (text[j] === "\\" && j + 1 < text.length) j++;
        value += text[j++];
      }
      if (j >= text.length) {
        throw new ExpressionSyntaxError(
          "This text is missing its closing quote",
          i,
        );
      }
      push("string", j + 1 - i, value);
      continue;
    }

    // After a dot, a path segment may start with a digit or contain a hyphen.
    const segment = tokens.at(-1)?.kind === "." && match(SEGMENT);
    if (segment) {
      push("name", segment.length);
      continue;
    }

    const number = match(NUMBER);
    if (number) {
      push("number", number.length, Number(number));
      continue;
    }

    const name = match(NAME);
    if (name) {
      push("name", name.length);
      continue;
    }

    if (TWO_CHAR_OPS.has(text.slice(i, i + 2))) {
      push("op", 2);
      continue;
    }
    if (ch === ">" || ch === "<" || ch === "!") {
      push("op", 1);
      continue;
    }
    if (PUNCTUATION.has(ch)) {
      push(ch as TokenKind, 1);
      continue;
    }

    const hint =
      ch === "="
        ? "Use == to compare"
        : ch === "&"
          ? 'Use && for "and"'
          : ch === "|"
            ? 'Use || for "or"'
            : `Unexpected "${ch}"`;
    throw new ExpressionSyntaxError(hint, i);
  }

  tokens.push({ kind: "end", text: "", start: text.length, end: text.length });
  return tokens;
}

class Parser {
  private pos = 0;

  constructor(
    private readonly text: string,
    private readonly tokens: Token[],
  ) {}

  parse(): Expr {
    if (this.peek().kind === "end") {
      throw new ExpressionSyntaxError("Enter an expression", 0);
    }
    const expr = this.or();
    const next = this.peek();
    if (next.kind !== "end") {
      throw new ExpressionSyntaxError(
        COMPARE_OPS.has(next.text)
          ? "Use && or || to combine comparisons"
          : `Unexpected "${next.text}"`,
        next.start,
      );
    }
    return expr;
  }

  private node(fields: ExprFields): Expr {
    return {
      ...fields,
      source: this.text.slice(fields.start, fields.end),
    } as Expr;
  }

  private peek(): Token {
    return this.tokens[this.pos];
  }

  private next(): Token {
    return this.tokens[this.pos++];
  }

  private isOp(text: string): boolean {
    const token = this.peek();
    return token.kind === "op" && token.text === text;
  }

  private or(): Expr {
    let left = this.and();
    while (this.isOp("||")) {
      this.next();
      const right = this.and();
      left = this.node({
        kind: "logical",
        op: "||",
        left,
        right,
        start: left.start,
        end: right.end,
      });
    }
    return left;
  }

  private and(): Expr {
    let left = this.unary();
    while (this.isOp("&&")) {
      this.next();
      const right = this.unary();
      left = this.node({
        kind: "logical",
        op: "&&",
        left,
        right,
        start: left.start,
        end: right.end,
      });
    }
    return left;
  }

  private unary(): Expr {
    if (this.isOp("!")) {
      const bang = this.next();
      const operand = this.unary();
      return this.node({
        kind: "not",
        operand,
        start: bang.start,
        end: operand.end,
      });
    }
    return this.comparison();
  }

  private comparison(): Expr {
    const left = this.operand();
    const token = this.peek();
    if (token.kind !== "op" || !COMPARE_OPS.has(token.text)) return left;
    this.next();
    const right = this.operand(token);
    return this.node({
      kind: "compare",
      op: token.text as CompareOp,
      left,
      right,
      start: left.start,
      end: right.end,
    });
  }

  private operand(after?: Token): Expr {
    const token = this.next();
    const { start, end } = token;
    switch (token.kind) {
      case "number":
      case "string":
        return this.node({ kind: "literal", value: token.value!, start, end });
      case "(": {
        const inner = this.or();
        const close = this.next();
        if (close.kind !== ")") {
          throw new ExpressionSyntaxError(
            "This parenthesis is never closed",
            start,
          );
        }
        return this.node({ ...inner, start, end: close.end });
      }
      case "name":
        if (token.text === "true" || token.text === "false") {
          return this.node({
            kind: "literal",
            value: token.text === "true",
            start,
            end,
          });
        }
        if (token.text === "null") {
          return this.node({ kind: "literal", value: null, start, end });
        }
        if (ROOTS.has(token.text)) return this.path(token);
        throw new ExpressionSyntaxError(
          `Unknown name "${token.text}". Paths start with steps. or trigger., and text needs quotes`,
          start,
        );
      default:
        throw new ExpressionSyntaxError(
          after
            ? `Expected a value after "${after.text}"`
            : token.kind === "end"
              ? "Expected a value"
              : `Unexpected "${token.text}"`,
          start,
        );
    }
  }

  private path(root: Token): PathExpr {
    const segments: Segment[] = [root.text];
    let end = root.end;
    for (;;) {
      const token = this.peek();
      if (token.kind === ".") {
        this.next();
        const name = this.next();
        if (name.kind !== "name") {
          throw new ExpressionSyntaxError(
            'Expected a name after "."',
            name.start,
          );
        }
        segments.push(name.text);
        end = name.end;
      } else if (token.kind === "[") {
        this.next();
        const key = this.next();
        if (key.kind !== "number" && key.kind !== "string") {
          throw new ExpressionSyntaxError(
            "Expected a number or quoted text inside [ ]",
            key.start,
          );
        }
        const close = this.next();
        if (close.kind !== "]") {
          throw new ExpressionSyntaxError('Expected "]"', close.start);
        }
        segments.push(key.value as Segment);
        end = close.end;
      } else {
        break;
      }
    }
    if (segments.length === 1) {
      throw new ExpressionSyntaxError(
        `Expected a step or field after "${root.text}"`,
        root.end,
      );
    }
    return this.node({
      kind: "path",
      segments,
      start: root.start,
      end,
    }) as PathExpr;
  }
}

/** Parses a condition expression. It is never evaluated as code. */
export function parse(text: string): ParseResult {
  try {
    return { ok: true, expression: new Parser(text, tokenize(text)).parse() };
  } catch (error) {
    if (error instanceof ExpressionSyntaxError) {
      return {
        ok: false,
        error: { message: error.message, offset: error.offset },
      };
    }
    throw error;
  }
}

/** A parse error with its position, as "… at the end" or "… at character N". */
export function formatExpressionError(
  text: string,
  error: ExpressionError,
): string {
  const where =
    error.offset >= text.trimEnd().length
      ? "at the end"
      : `at character ${error.offset + 1}`;
  return `${error.message} ${where}`;
}

function typeName(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value;
}

function resolvePath(
  context: Record<string, unknown>,
  expr: PathExpr,
): unknown {
  let value: unknown = context;
  for (const segment of expr.segments) {
    if (
      value === null ||
      value === undefined ||
      !Object.hasOwn(Object(value), segment)
    ) {
      throw new DotPathError(expr.source);
    }
    value = (value as Record<Segment, unknown>)[segment];
  }
  if (value === undefined) throw new DotPathError(expr.source);
  return value;
}

function evaluateBoolean(
  expr: Expr,
  context: Record<string, unknown>,
): boolean {
  const value = evaluateValue(expr, context);
  if (typeof value !== "boolean") {
    throw new ExpressionTypeError(
      `Expected true or false, got ${typeName(value)} from ${expr.source}`,
    );
  }
  return value;
}

function evaluateValue(expr: Expr, context: Record<string, unknown>): unknown {
  switch (expr.kind) {
    case "literal":
      return expr.value;
    case "path":
      return resolvePath(context, expr);
    case "not":
      return !evaluateBoolean(expr.operand, context);
    case "logical": {
      const left = evaluateBoolean(expr.left, context);
      if (expr.op === "&&" ? !left : left) return left;
      return evaluateBoolean(expr.right, context);
    }
    case "compare": {
      const left = evaluateValue(expr.left, context);
      const right = evaluateValue(expr.right, context);
      if (expr.op === "==") return left === right;
      if (expr.op === "!=") return left !== right;
      if (
        !(typeof left === "number" && typeof right === "number") &&
        !(typeof left === "string" && typeof right === "string")
      ) {
        throw new ExpressionTypeError(
          `Cannot compare ${typeName(left)} with ${typeName(right)} in ${expr.source}`,
        );
      }
      const [l, r] = [left as number | string, right as number | string];
      if (expr.op === ">") return l > r;
      if (expr.op === "<") return l < r;
      if (expr.op === ">=") return l >= r;
      return l <= r;
    }
  }
}

/**
 * Evaluates a parsed expression against `{ steps, trigger }`. Throws
 * ExpressionTypeError for operands of the wrong type, and the walker's
 * DotPathError for a path that doesn't resolve.
 */
export function evaluate(
  expr: Expr,
  context: Record<string, unknown>,
): boolean {
  return evaluateBoolean(expr, context);
}
