/**
 * Safe recursive-descent math expression parser and evaluator for Cartesian charts.
 * Zero eval() / zero new Function() execution.
 */

type Token =
  | { type: "number"; value: number }
  | { type: "var" }
  | { type: "const"; value: number }
  | { type: "func"; name: MathFuncName }
  | { type: "op"; value: "+" | "-" | "*" | "/" | "^" }
  | { type: "lparen" }
  | { type: "rparen" };

type MathFuncName =
  | "sin"
  | "cos"
  | "tan"
  | "asin"
  | "acos"
  | "atan"
  | "sqrt"
  | "cbrt"
  | "abs"
  | "log10"
  | "log"
  | "exp";

const MATH_FUNCS: Record<MathFuncName, (v: number) => number> = {
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  asin: Math.asin,
  acos: Math.acos,
  atan: Math.atan,
  sqrt: Math.sqrt,
  cbrt: Math.cbrt,
  abs: Math.abs,
  log10: Math.log10,
  log: Math.log,
  exp: Math.exp,
};

const MAX_EXPRESSION_LENGTH = 256;
const MAX_PARSE_DEPTH = 64;

function normalizeEquationString(raw: string): string {
  let s = String(raw || "").toLowerCase().replace(/\s+/g, "");
  if (!s) return "";
  if (s.startsWith("y=")) s = s.slice(2);
  else if (s.startsWith("f(x)=")) s = s.slice(5);
  else if (s.endsWith("=0")) s = s.slice(0, -2);
  else if (s.startsWith("0=")) s = s.slice(2);
  else if (s.endsWith("=y")) s = s.slice(0, -2);
  return s;
}

function isFuncName(name: string): name is MathFuncName {
  return Object.prototype.hasOwnProperty.call(MATH_FUNCS, name);
}

function tokenizeRaw(expr: string): Token[] | null {
  if (!expr || expr.length > MAX_EXPRESSION_LENGTH) return null;
  const tokens: Token[] = [];
  let i = 0;

  while (i < expr.length) {
    const ch = expr[i];

    // Numbers (e.g. 12, 3.14, .5)
    if ((ch >= "0" && ch <= "9") || ch === ".") {
      let numStr = "";
      let seenDot = false;
      while (i < expr.length) {
        const c = expr[i];
        if (c >= "0" && c <= "9") {
          numStr += c;
          i += 1;
        } else if (c === "." && !seenDot) {
          seenDot = true;
          numStr += c;
          i += 1;
        } else {
          break;
        }
      }
      if (numStr === ".") return null;
      const val = Number(numStr);
      if (!Number.isFinite(val)) return null;
      tokens.push({ type: "number", value: val });
      continue;
    }

    // Identifiers (variables, constants, whitelisted functions)
    if (ch >= "a" && ch <= "z") {
      let ident = "";
      while (
        i < expr.length &&
        ((expr[i] >= "a" && expr[i] <= "z") ||
          (expr[i] >= "0" && expr[i] <= "9") ||
          expr[i] === ".")
      ) {
        ident += expr[i];
        i += 1;
      }

      if (ident.startsWith("math.")) {
        ident = ident.slice(5);
      }

      if (ident === "x") {
        tokens.push({ type: "var" });
      } else if (ident === "pi") {
        tokens.push({ type: "const", value: Math.PI });
      } else if (ident === "e") {
        tokens.push({ type: "const", value: Math.E });
      } else if (isFuncName(ident)) {
        tokens.push({ type: "func", name: ident });
      } else {
        // Handle compact forms like "x2" or "pix" or "ex"
        const varNumMatch = ident.match(/^x(\d+(?:\.\d+)?)$/);
        if (varNumMatch) {
          const val = Number(varNumMatch[1]);
          if (!Number.isFinite(val)) return null;
          tokens.push({ type: "var" });
          tokens.push({ type: "op", value: "*" });
          tokens.push({ type: "number", value: val });
          continue;
        }
        const constVarMatch = ident.match(/^(pi|e)x$/);
        if (constVarMatch) {
          tokens.push({
            type: "const",
            value: constVarMatch[1] === "pi" ? Math.PI : Math.E,
          });
          tokens.push({ type: "op", value: "*" });
          tokens.push({ type: "var" });
          continue;
        }
        return null;
      }
      continue;
    }

    // Operators
    if (ch === "*") {
      if (expr[i + 1] === "*") {
        tokens.push({ type: "op", value: "^" });
        i += 2;
      } else {
        tokens.push({ type: "op", value: "*" });
        i += 1;
      }
      continue;
    }
    if (ch === "+" || ch === "-" || ch === "/" || ch === "^") {
      tokens.push({ type: "op", value: ch });
      i += 1;
      continue;
    }
    if (ch === "(") {
      tokens.push({ type: "lparen" });
      i += 1;
      continue;
    }
    if (ch === ")") {
      tokens.push({ type: "rparen" });
      i += 1;
      continue;
    }

    // Any disallowed character rejects the expression immediately
    return null;
  }

  return tokens;
}

function insertImplicitMultiplication(rawTokens: Token[]): Token[] {
  const out: Token[] = [];
  for (let i = 0; i < rawTokens.length; i += 1) {
    const curr = rawTokens[i];
    if (out.length > 0) {
      const prev = out[out.length - 1];
      const prevIsValue =
        prev.type === "number" ||
        prev.type === "var" ||
        prev.type === "const" ||
        prev.type === "rparen";
      const currStartsValue =
        curr.type === "number" ||
        curr.type === "var" ||
        curr.type === "const" ||
        curr.type === "func" ||
        curr.type === "lparen";
      if (prevIsValue && currStartsValue) {
        out.push({ type: "op", value: "*" });
      }
    }
    out.push(curr);
  }
  return out;
}

type EvaluatorNode = (x: number) => number;

export function compileSafeMathExpression(
  rawExpression: string,
): ((x: number) => number) | null {
  const normalized = normalizeEquationString(rawExpression);
  if (!normalized) return null;

  const rawTokens = tokenizeRaw(normalized);
  if (!rawTokens || rawTokens.length === 0) return null;

  const tokens = insertImplicitMultiplication(rawTokens);
  let pos = 0;

  const peek = (): Token | undefined => tokens[pos];
  const consume = (): Token => tokens[pos++];

  const parseExpr = (depth: number): EvaluatorNode => {
    if (depth > MAX_PARSE_DEPTH) {
      throw new Error("Expression too deeply nested");
    }
    let left = parseTerm(depth + 1);
    while (pos < tokens.length) {
      const tok = peek();
      if (tok && tok.type === "op" && (tok.value === "+" || tok.value === "-")) {
        consume();
        const right = parseTerm(depth + 1);
        const prevLeft = left;
        if (tok.value === "+") {
          left = (x) => prevLeft(x) + right(x);
        } else {
          left = (x) => prevLeft(x) - right(x);
        }
      } else {
        break;
      }
    }
    return left;
  };

  const parseTerm = (depth: number): EvaluatorNode => {
    if (depth > MAX_PARSE_DEPTH) {
      throw new Error("Expression too deeply nested");
    }
    let left = parseUnary(depth + 1);
    while (pos < tokens.length) {
      const tok = peek();
      if (tok && tok.type === "op" && (tok.value === "*" || tok.value === "/")) {
        consume();
        const right = parseUnary(depth + 1);
        const prevLeft = left;
        if (tok.value === "*") {
          left = (x) => prevLeft(x) * right(x);
        } else {
          left = (x) => prevLeft(x) / right(x);
        }
      } else {
        break;
      }
    }
    return left;
  };

  const parseUnary = (depth: number): EvaluatorNode => {
    if (depth > MAX_PARSE_DEPTH) {
      throw new Error("Expression too deeply nested");
    }
    const tok = peek();
    if (tok && tok.type === "op" && (tok.value === "+" || tok.value === "-")) {
      consume();
      const operand = parseUnary(depth + 1);
      return tok.value === "-" ? (x) => -operand(x) : operand;
    }
    return parsePower(depth + 1);
  };

  const parsePower = (depth: number): EvaluatorNode => {
    if (depth > MAX_PARSE_DEPTH) {
      throw new Error("Expression too deeply nested");
    }
    const base = parsePrimary(depth + 1);
    const tok = peek();
    if (tok && tok.type === "op" && tok.value === "^") {
      consume();
      const exponent = parseUnary(depth + 1);
      return (x) => Math.pow(base(x), exponent(x));
    }
    return base;
  };

  const parsePrimary = (depth: number): EvaluatorNode => {
    if (depth > MAX_PARSE_DEPTH) {
      throw new Error("Expression too deeply nested");
    }
    const tok = peek();
    if (!tok) {
      throw new Error("Unexpected end of expression");
    }
    if (tok.type === "number") {
      consume();
      const v = tok.value;
      return () => v;
    }
    if (tok.type === "const") {
      consume();
      const v = tok.value;
      return () => v;
    }
    if (tok.type === "var") {
      consume();
      return (x) => x;
    }
    if (tok.type === "func") {
      consume();
      const fn = MATH_FUNCS[tok.name];
      const next = peek();
      if (!next || next.type !== "lparen") {
        throw new Error("Function argument must be enclosed in parentheses");
      }
      consume(); // '('
      const arg = parseExpr(depth + 1);
      const close = peek();
      if (!close || close.type !== "rparen") {
        throw new Error("Missing closing parenthesis");
      }
      consume(); // ')'
      return (x) => fn(arg(x));
    }
    if (tok.type === "lparen") {
      consume();
      const inner = parseExpr(depth + 1);
      const close = peek();
      if (!close || close.type !== "rparen") {
        throw new Error("Missing closing parenthesis");
      }
      consume();
      return inner;
    }
    throw new Error("Unexpected token in expression");
  };

  try {
    const fn = parseExpr(0);
    if (pos !== tokens.length) return null;
    return fn;
  } catch {
    return null;
  }
}
