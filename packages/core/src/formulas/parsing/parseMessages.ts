import type { Token, TokenType } from '../lexing/lexer.ts';

/**
 * The plain words a parse error uses (PRD §4 Formulas): what is missing and where, with a token shown
 * as its symbol in quotes ('*', ')') or as the kind of thing it is (a number).
 */
const DESCRIBE: Partial<Record<TokenType, string>> = {
  endOfInput: 'the end of the formula',
  number: 'a number',
  text: 'some text',
  name: 'a name',
  error: 'an error value',
};

/** How a token reads in a message: its symbol in quotes, or what kind of thing it is. */
function describe(type: TokenType, text = SYMBOL[type]): string {
  return DESCRIBE[type] ?? `'${text ?? type}'`;
}

const SYMBOL: Partial<Record<TokenType, string>> = {
  plus: '+',
  minus: '-',
  star: '*',
  slash: '/',
  caret: '^',
  ampersand: '&',
  percent: '%',
  equal: '=',
  notEqual: '<>',
  less: '<',
  lessEqual: '<=',
  greater: '>',
  greaterEqual: '>=',
  leftParen: '(',
  rightParen: ')',
  leftBrace: '{',
  rightBrace: '}',
  comma: ',',
  colon: ':',
  tilde: '~',
  bang: '!',
  semicolon: ';',
};

/** Why `found` can't stand where a `type` token had to. */
export function expectedMessage(type: TokenType, found: Token): string {
  if (found.type === 'endOfInput') return `A ${describe(type)} is missing at the end.`;
  const what = describe(found.type, found.text);
  if (type !== 'endOfInput') return `A ${describe(type)} is missing before ${what}.`;
  if (found.type === 'rightParen') return "There’s a ')' with no '(' to match it.";
  return `An operator such as '+' is missing before ${what}.`;
}

/** Why `token` can't start a value: one is missing before it, or at the end. */
export function missingValueMessage(token: Token): string {
  return token.type === 'endOfInput'
    ? 'A value is missing at the end.'
    : `A value is missing before ${describe(token.type, token.text)}.`;
}
