/**
 * Raw-text JSON-aware pre-scan (D10). Runs before JSON.parse and fails closed
 * on duplicate object keys and integer-valued number tokens outside
 * ±(2^53−1) / non-finite values. Single pass, linear in input size.
 */
import { joinJsonPointer } from "./safe";

export type PrescanFindingCode = "duplicate-key" | "unsafe-integer" | "non-finite";

export interface PrescanFinding {
  code: PrescanFindingCode;
  message: string;
  /** JSON Pointer to the offending key or number token. */
  path: string;
  line: number;
  column: number;
  key?: string;
  token?: string;
  value?: number;
  firstLine?: number;
  firstColumn?: number;
}

export interface PrescanResult {
  ok: boolean;
  findings: PrescanFinding[];
}

const MAX_SAFE = Number.MAX_SAFE_INTEGER;

class PrescanScanner {
  private readonly text: string;
  private readonly length: number;
  private i = 0;
  private line = 1;
  private column = 1;
  private readonly findings: PrescanFinding[] = [];

  constructor(text: string) {
    this.text = text;
    this.length = text.length;
  }

  scan(): PrescanResult {
    this.skipWhitespace();
    if (this.i < this.length) {
      this.scanValue("", 0);
    }
    return { ok: this.findings.length === 0, findings: this.findings };
  }

  private peek(): string {
    return this.i < this.length ? this.text[this.i] : "";
  }

  private advance(count = 1): void {
    for (let n = 0; n < count && this.i < this.length; n += 1) {
      const ch = this.text[this.i];
      this.i += 1;
      if (ch === "\n") {
        this.line += 1;
        this.column = 1;
      } else {
        this.column += 1;
      }
    }
  }

  private skipWhitespace(): void {
    while (this.i < this.length) {
      const ch = this.text[this.i];
      if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r") {
        this.advance();
      } else {
        break;
      }
    }
  }

  private scanValue(pointer: string, depth: number): void {
    this.skipWhitespace();
    if (this.i >= this.length) return;
    const ch = this.peek();
    if (ch === "{") {
      this.scanObject(pointer, depth + 1);
    } else if (ch === "[") {
      this.scanArray(pointer, depth + 1);
    } else if (ch === '"') {
      this.scanStringToken();
    } else if (ch === "-" || (ch >= "0" && ch <= "9")) {
      this.scanNumber(pointer);
    } else if (ch === "t" && this.text.startsWith("true", this.i)) {
      this.advance(4);
    } else if (ch === "f" && this.text.startsWith("false", this.i)) {
      this.advance(5);
    } else if (ch === "n" && this.text.startsWith("null", this.i)) {
      this.advance(4);
    } else {
      // Invalid JSON syntax is JSON.parse's job; skip one character so the
      // scanner cannot loop forever on malformed input.
      this.advance();
    }
  }

  private scanObject(pointer: string, depth: number): void {
    this.advance(); // {
    const seen = new Map<string, { line: number; column: number }>();
    this.skipWhitespace();
    if (this.peek() === "}") {
      this.advance();
      return;
    }

    while (this.i < this.length) {
      this.skipWhitespace();
      if (this.peek() !== '"') {
        // Malformed object; JSON.parse will report syntax.
        if (this.peek() === "}") this.advance();
        return;
      }
      const keyStartLine = this.line;
      const keyStartColumn = this.column;
      const token = this.scanStringToken();
      const key = this.decodeStringToken(token);
      const keyPointer = joinJsonPointer(pointer, key);
      const first = seen.get(key);
      if (first) {
        this.findings.push({
          code: "duplicate-key",
          message: `Duplicate object key ${JSON.stringify(key)} at ${keyPointer} (line ${keyStartLine}, column ${keyStartColumn})`,
          path: keyPointer,
          line: keyStartLine,
          column: keyStartColumn,
          key,
          firstLine: first.line,
          firstColumn: first.column,
        });
      } else {
        seen.set(key, { line: keyStartLine, column: keyStartColumn });
      }

      this.skipWhitespace();
      if (this.peek() === ":") {
        this.advance();
      } else {
        return;
      }
      this.skipWhitespace();
      this.scanValue(keyPointer, depth);
      this.skipWhitespace();

      const next = this.peek();
      if (next === ",") {
        this.advance();
        this.skipWhitespace();
        if (this.peek() === "}") {
          this.advance();
          return;
        }
        continue;
      }
      if (next === "}") {
        this.advance();
        return;
      }
      if (next === "") return;
      // Malformed separator: avoid infinite loop.
      return;
    }
  }

  private scanArray(pointer: string, depth: number): void {
    this.advance(); // [
    this.skipWhitespace();
    if (this.peek() === "]") {
      this.advance();
      return;
    }
    let index = 0;
    while (this.i < this.length) {
      this.skipWhitespace();
      if (this.peek() === "]") {
        this.advance();
        return;
      }
      if (this.peek() === "") return;
      this.scanValue(joinJsonPointer(pointer, String(index)), depth);
      index += 1;
      this.skipWhitespace();
      const next = this.peek();
      if (next === ",") {
        this.advance();
        this.skipWhitespace();
        if (this.peek() === "]") {
          this.advance();
          return;
        }
        continue;
      }
      if (next === "]") {
        this.advance();
        return;
      }
      if (next === "") return;
      return;
    }
  }

  private scanStringToken(): string {
    const start = this.i;
    if (this.peek() === '"') this.advance();
    while (this.i < this.length) {
      const ch = this.peek();
      if (ch === '"') {
        this.advance();
        break;
      }
      if (ch === "\\") {
        this.advance();
        if (this.i >= this.length) break;
        const escaped = this.peek();
        this.advance();
        if (escaped === "u") {
          for (let n = 0; n < 4 && this.i < this.length; n += 1) this.advance();
        }
        continue;
      }
      if (ch === "\n" || ch === "\r") {
        // Unterminated string; leave for JSON.parse to reject.
        break;
      }
      this.advance();
    }
    return this.text.slice(start, this.i);
  }

  private decodeStringToken(token: string): string {
    try {
      const decoded: unknown = JSON.parse(token);
      return typeof decoded === "string" ? decoded : token;
    } catch {
      return token;
    }
  }

  private scanNumber(pointer: string): void {
    const start = this.i;
    const startLine = this.line;
    const startColumn = this.column;

    if (this.peek() === "-") this.advance();
    while (this.peek() >= "0" && this.peek() <= "9") this.advance();
    if (this.peek() === ".") {
      this.advance();
      while (this.peek() >= "0" && this.peek() <= "9") this.advance();
    }
    if (this.peek() === "e" || this.peek() === "E") {
      this.advance();
      if (this.peek() === "+" || this.peek() === "-") this.advance();
      while (this.peek() >= "0" && this.peek() <= "9") this.advance();
    }

    const token = this.text.slice(start, this.i);
    const value = Number(token);
    if (!Number.isFinite(value)) {
      this.findings.push({
        code: "non-finite",
        message: `Non-finite number token ${token} at ${pointer} (line ${startLine}, column ${startColumn})`,
        path: pointer,
        line: startLine,
        column: startColumn,
        token,
        value,
      });
      return;
    }

    // Tokens containing a decimal point are treated as float/decimal lexemes
    // and remain an accepted JS round-trip limitation (plan §11).
    const isFloatLexeme = token.includes(".");
    if (!isFloatLexeme && Number.isInteger(value) && Math.abs(value) > MAX_SAFE) {
      this.findings.push({
        code: "unsafe-integer",
        message: `Integer-valued number token ${token} is outside ±(2^53−1) at ${pointer} (line ${startLine}, column ${startColumn})`,
        path: pointer,
        line: startLine,
        column: startColumn,
        token,
        value,
      });
    }
  }
}

export function prescanJson(text: string): PrescanResult {
  return new PrescanScanner(text).scan();
}

export function formatPrescanFindings(result: PrescanResult): string {
  if (result.ok) return "";
  return result.findings.map((f) => f.message).join("\n");
}
