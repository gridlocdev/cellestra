import { FormulaParseException } from '../parsing/parseError.ts';

/** The kinds of lexical token in a Cellestra formula (user-facing A1 syntax). */
export type TokenType =
  | 'number'
  /** A double-quoted string literal; embedded quotes are doubled (`""`). */
  | 'text'
  /** A function name, named range, boolean keyword, or cell reference — the parser classifies it. */
  | 'name'
  | 'plus'
  | 'minus'
  | 'star'
  | 'slash'
  | 'caret'
  | 'ampersand'
  | 'percent'
  | 'equal'
  | 'notEqual'
  | 'less'
  | 'lessEqual'
  | 'greater'
  | 'greaterEqual'
  | 'leftParen'
  | 'rightParen'
  /** `{`: the start of an inline array. */
  | 'leftBrace'
  | 'rightBrace'
  | 'comma'
  /** The range operator `:`. */
  | 'colon'
  /** The reference union operator `~`. */
  | 'tilde'
  /** The reference intersection operator `!`. */
  | 'bang'
  /** `;`: an inline array's row separator, or a list separator inside bare parentheses (a union). */
  | 'semicolon'
  /** An error literal such as `#REF!` or `#N/A`. */
  | 'error'
  | 'endOfInput';

/** One token: `text` is the source slice (decoded for strings); `position` its zero-based start offset. */
export interface Token {
  readonly type: TokenType;
  readonly text: string;
  readonly position: number;
  /** Whitespace comes right before it. Between two references that is the intersection operator. */
  readonly spaced?: boolean;
}

const SINGLE: Readonly<Record<string, TokenType>> = {
  '+': 'plus',
  '-': 'minus',
  '*': 'star',
  '/': 'slash',
  '^': 'caret',
  '&': 'ampersand',
  '%': 'percent',
  '(': 'leftParen',
  ')': 'rightParen',
  '{': 'leftBrace',
  '}': 'rightBrace',
  ',': 'comma',
  ':': 'colon',
  '~': 'tilde',
  '!': 'bang',
  ';': 'semicolon',
  '=': 'equal',
};

/** The error literals a formula may contain, longest first where one is a prefix of another. */
const ERROR_LITERALS = ['#DIV/0!', '#VALUE!', '#NAME?', '#NULL!', '#NUM!', '#REF!', '#N/A'];

const isAsciiDigit = (c: string | undefined): boolean => c !== undefined && c >= '0' && c <= '9';
const isLetter = (c: string): boolean => /^\p{L}$/u.test(c);
const isNameChar = (c: string): boolean => /^[\p{L}\p{Nd}_$.]$/u.test(c);
const isWhiteSpace = (c: string): boolean => /^\s$/u.test(c);

/**
 * Turns a formula body (the text after the leading `=`) into tokens. Numbers always use `.` as the
 * decimal point and `,` as the argument separator regardless of locale — locale only affects display.
 */
export class Lexer {
  private readonly source: string;
  private pos = 0;

  constructor(source: string) {
    this.source = source ?? '';
  }

  static tokenize(source: string): Token[] {
    const lexer = new Lexer(source);
    const tokens: Token[] = [];
    let token: Token;
    do {
      token = lexer.next();
      tokens.push(token);
    } while (token.type !== 'endOfInput');
    return tokens;
  }

  next(): Token {
    const before = this.pos;
    this.skipWhitespace();
    const token = this.read();
    return token.position > before ? { ...token, spaced: true } : token;
  }

  private read(): Token {
    const src = this.source;
    if (this.pos >= src.length) return { type: 'endOfInput', text: '', position: this.pos };

    const start = this.pos;
    const c = src[this.pos]!;
    if (c === '<') return this.lessOrCompound();
    if (c === '>') return this.greaterOrCompound();
    if (c === '"') return this.readString();
    if (c === '#') return this.readError();
    const single = SINGLE[c];
    if (single) {
      this.pos++;
      return { type: single, text: c, position: start };
    }
    if (isAsciiDigit(c) || (c === '.' && isAsciiDigit(src[this.pos + 1]))) return this.readNumber();
    if (isLetter(c) || c === '_' || c === '$' || c === "'") return this.readName();
    throw new FormulaParseException(`'${c}' can’t be used in a formula.`, start);
  }

  private lessOrCompound(): Token {
    const start = this.pos++;
    const n = this.source[this.pos];
    if (n === '=') {
      this.pos++;
      return { type: 'lessEqual', text: '<=', position: start };
    }
    if (n === '>') {
      this.pos++;
      return { type: 'notEqual', text: '<>', position: start };
    }
    return { type: 'less', text: '<', position: start };
  }

  private greaterOrCompound(): Token {
    const start = this.pos++;
    if (this.source[this.pos] === '=') {
      this.pos++;
      return { type: 'greaterEqual', text: '>=', position: start };
    }
    return { type: 'greater', text: '>', position: start };
  }

  private readString(): Token {
    const src = this.source;
    const start = this.pos;
    this.pos++; // opening quote
    let out = '';
    while (this.pos < src.length) {
      const c = src[this.pos]!;
      if (c === '"') {
        // A doubled quote ("") is an escaped quote character.
        if (src[this.pos + 1] === '"') {
          out += '"';
          this.pos += 2;
          continue;
        }
        this.pos++; // closing quote
        return { type: 'text', text: out, position: start };
      }
      out += c;
      this.pos++;
    }
    throw new FormulaParseException("A closing '\"' is missing after the text.", start);
  }

  private readError(): Token {
    const start = this.pos;
    const rest = this.source.slice(start, start + 8).toUpperCase();
    const literal = ERROR_LITERALS.find((e) => rest.startsWith(e));
    if (!literal) throw new FormulaParseException("'#' starts no known error value, such as #N/A.", start);
    this.pos += literal.length;
    return { type: 'error', text: literal, position: start };
  }

  private readNumber(): Token {
    const src = this.source;
    const start = this.pos;
    while (isAsciiDigit(src[this.pos])) this.pos++;
    if (src[this.pos] === '.') {
      this.pos++;
      while (isAsciiDigit(src[this.pos])) this.pos++;
    }
    if (src[this.pos] === 'e' || src[this.pos] === 'E') {
      const expStart = this.pos;
      this.pos++;
      if (src[this.pos] === '+' || src[this.pos] === '-') this.pos++;
      if (!isAsciiDigit(src[this.pos])) {
        // Not actually an exponent (e.g. a trailing 'E'); rewind.
        this.pos = expStart;
      } else {
        while (isAsciiDigit(src[this.pos])) this.pos++;
      }
    }
    return { type: 'number', text: src.slice(start, this.pos), position: start };
  }

  private readName(): Token {
    const src = this.source;
    const start = this.pos;
    if (src[this.pos] === "'") this.readQuotedSheetPrefix(start);
    while (this.pos < src.length && isNameChar(src[this.pos]!)) this.pos++;
    if (this.pos === start) throw new FormulaParseException('Invalid name.', start);
    return { type: 'name', text: src.slice(start, this.pos), position: start };
  }

  private readQuotedSheetPrefix(start: number): void {
    const src = this.source;
    this.pos++; // opening quote
    while (this.pos < src.length) {
      if (src[this.pos] === "'") {
        if (src[this.pos + 1] === "'") {
          this.pos += 2; // escaped quote inside the sheet name
          continue;
        }
        this.pos++; // closing quote
        if (src[this.pos] !== '.')
          throw new FormulaParseException("A quoted sheet name must be followed by '.cell'.", start);
        this.pos++; // the dot; the A1 part is read by the caller's name loop
        return;
      }
      this.pos++;
    }
    throw new FormulaParseException("A closing ' is missing after the sheet name.", start);
  }

  private skipWhitespace(): void {
    while (this.pos < this.source.length && isWhiteSpace(this.source[this.pos]!)) this.pos++;
  }
}
