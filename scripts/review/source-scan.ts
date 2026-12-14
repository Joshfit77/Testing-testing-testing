/**
 * Reads TypeScript source for the review records (src/lib/biblical-ai/review-manifest.ts, src/lib/coach/review-registry.ts):
 * the top-level declarations of a file, the numbers written in it, and a fingerprint of a declaration or a whole file
 * that ignores comments and layout, so a reworded comment or a reformatted line never voids a professional's approval,
 * while any change to what the code does with the reviewed values does.
 *
 * Used only by unit tests and the review scripts (never by the app). Paths are relative to the repository root.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import ts from "typescript";

const cache = new Map<string, ts.SourceFile>();

function parse(file: string): ts.SourceFile {
  let sf = cache.get(file);
  if (!sf) {
    sf = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    cache.set(file, sf);
  }
  return sf;
}

/** Forgets parsed files (a test that edits a copy of a file reads it afresh). */
export function clearSourceCache(): void {
  cache.clear();
}

const printer = ts.createPrinter({ removeComments: true, newLine: ts.NewLineKind.LineFeed });

export const sha256 = (text: string): string => createHash("sha256").update(text).digest("hex");

export interface TopLevel {
  name: string;
  kind: "const" | "let" | "function" | "other";
  /** 1-based line of the declaration's name. */
  line: number;
  node: ts.Node;
}

function declaredNames(statement: ts.Statement, sf: ts.SourceFile): TopLevel[] {
  const at = (n: ts.Node) => sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1;
  if (ts.isVariableStatement(statement)) {
    const kind = statement.declarationList.flags & ts.NodeFlags.Const ? "const" : "let";
    return statement.declarationList.declarations.filter((d) => ts.isIdentifier(d.name)).map((d) => ({ name: (d.name as ts.Identifier).text, kind, line: at(d.name), node: d }));
  }
  if (ts.isFunctionDeclaration(statement) && statement.name) return [{ name: statement.name.text, kind: "function", line: at(statement.name), node: statement }];
  return [];
}

/** Every top-level variable and function a file declares, in order. */
export function topLevelDeclarations(file: string): TopLevel[] {
  const sf = parse(file);
  return sf.statements.flatMap((s) => declaredNames(s, sf));
}

/** The top-level constants named in capitals (SESSION_MINUTES_BLOCK), which is how this codebase names its settings. */
export function capitalConstants(file: string): TopLevel[] {
  return topLevelDeclarations(file).filter((d) => d.kind === "const" && /^[A-Z][A-Z0-9_]*$/.test(d.name));
}

function declaration(file: string, name: string): TopLevel {
  const found = topLevelDeclarations(file).filter((d) => d.name === name);
  if (found.length !== 1) throw new Error(`${file}: expected one top-level declaration named ${name}, found ${found.length}`);
  return found[0]!;
}

/** Where a top-level declaration is: "src/lib/x.ts:12". Throws when the file has no such declaration. */
export function lineOf(file: string, name: string): number {
  return declaration(file, name).line;
}

/** A declaration's code without comments, in the printer's layout (stable under reformatting and comment edits). */
export function declarationCode(file: string, name: string): string {
  const sf = parse(file);
  const d = declaration(file, name);
  return printer.printNode(ts.EmitHint.Unspecified, d.node, sf);
}

/** A whole file's code without comments, in the printer's layout. */
export function fileCode(file: string): string {
  return printer.printFile(parse(file));
}

export interface NumberUse {
  value: number;
  line: number;
  /** The top-level declaration the number is written in (null: a top-level statement that declares nothing). */
  within: string | null;
}

/**
 * Every number written in a file (numeric literals, with a minus sign kept), with the top-level declaration it sits in.
 * Numbers inside strings, template text, regular expressions and comments are not numeric literals and are not listed.
 */
export function numbersIn(file: string): NumberUse[] {
  const sf = parse(file);
  const out: NumberUse[] = [];
  for (const statement of sf.statements) {
    const names = declaredNames(statement, sf);
    const visit = (node: ts.Node, owner: string | null) => {
      let here = owner;
      if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && names.some((n) => n.node === node)) here = node.name.text;
      if (ts.isNumericLiteral(node)) {
        const raw = Number(node.text.replace(/_/g, ""));
        const negative = ts.isPrefixUnaryExpression(node.parent) && node.parent.operator === ts.SyntaxKind.MinusToken;
        out.push({ value: negative ? -raw : raw, line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1, within: here });
      }
      ts.forEachChild(node, (c) => visit(c, here));
    };
    const fn = ts.isFunctionDeclaration(statement) && statement.name ? statement.name.text : null;
    visit(statement, fn);
  }
  return out;
}
