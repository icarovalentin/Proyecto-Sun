import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { GUARDIA_TIPOS, JORNADAS, TIPOS_DIA } from '@sun/core';
import { esPY } from '@sun/i18n';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/**
 * `Translator.t` accepts any string and shows the key itself when no text exists, so neither the
 * typecheck nor the build notices a missing text. This reads the source and reports those keys.
 */
const ROOT = resolve(import.meta.dirname, '../../..');
const SOURCES = ['apps/web/src', 'packages/core/src', 'packages/data/src'];

const KEYS = Object.keys(esPY);
const KNOWN = new Set(KEYS);
const NAMESPACES = new Set(KEYS.map((key) => key.split('.')[0]));
const KEY_SHAPE = /^[a-zA-Z]\w*(\.[\w-]+)+$/;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(entry.name) && !entry.name.endsWith('.d.ts') ? [path] : [];
  });
}

function isTranslateCall(node: ts.Node): node is ts.CallExpression {
  return (
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    node.expression.name.text === 't'
  );
}

/** Keys that are not in the catalog, as `line: key`. */
function missingKeys(fileName: string, code: string): string[] {
  const source = ts.createSourceFile(fileName, code, ts.ScriptTarget.Latest, true);
  const missing = new Set<string>();
  const report = (node: ts.Node, key: string) => {
    const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
    missing.add(`${line}: ${key}`);
  };

  // `jornada.${x}`: the value is only known at run time, but the fixed start must exist.
  const checkTemplate = (node: ts.TemplateExpression) => {
    const head = node.head.text;
    if (!/^[a-zA-Z]\w*\.[\w.-]*$/.test(head)) return;
    // The translator drops unknown endings (`error.x.nocturna` shows `error.x`).
    const base = head.slice(0, head.lastIndexOf('.'));
    const found = KNOWN.has(base) || KEYS.some((key) => key.startsWith(head));
    if (!found) report(node, `${head}\${…}`);
  };

  // The argument of `t.t(...)`: every text it can evaluate to must be a key.
  const checkArgument = (node: ts.Expression): void => {
    if (ts.isParenthesizedExpression(node)) checkArgument(node.expression);
    else if (ts.isConditionalExpression(node)) {
      checkArgument(node.whenTrue);
      checkArgument(node.whenFalse);
    } else if (ts.isBinaryExpression(node)) {
      if (node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken) {
        checkArgument(node.right);
      }
    } else if (ts.isStringLiteralLike(node)) {
      if (!KNOWN.has(node.text)) report(node, node.text);
    } else if (ts.isTemplateExpression(node)) checkTemplate(node);
  };

  const visit = (node: ts.Node): void => {
    if (isTranslateCall(node) && node.arguments[0]) checkArgument(node.arguments[0]);
    // Keys kept in maps, props and helper results: any text shaped like a key of a known group.
    if (ts.isStringLiteralLike(node) && KEY_SHAPE.test(node.text)) {
      if (NAMESPACES.has(node.text.split('.')[0]!) && !KNOWN.has(node.text)) {
        report(node, node.text);
      }
    }
    if (ts.isTemplateExpression(node) && NAMESPACES.has(node.head.text.split('.')[0]!)) {
      checkTemplate(node);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return [...missing];
}

describe('text keys used in the code', () => {
  it('all exist in the catalog', () => {
    const files = SOURCES.flatMap((dir) => sourceFiles(join(ROOT, dir)));
    expect(files.length).toBeGreaterThan(50);
    const missing = files.flatMap((file) =>
      missingKeys(file, readFileSync(file, 'utf8')).map(
        (entry) => `${relative(ROOT, file).replaceAll('\\', '/')}:${entry}`,
      ),
    );
    expect(missing).toEqual([]);
  });

  it('exist for every shift block, day type and shift type, joined at run time', () => {
    const joined = [
      ...JORNADAS.map((value) => `jornada.${value}`),
      ...TIPOS_DIA.map((value) => `tipoDia.${value}`),
      // The screens never join this key for a regular shift.
      ...GUARDIA_TIPOS.filter((value) => value !== 'regular').map(
        (value) => `guardia.tipo.${value}`,
      ),
    ];
    expect(joined.filter((key) => !KNOWN.has(key))).toEqual([]);
  });

  it('the search finds a missing key in each way the code writes them', () => {
    const find = (code: string) => missingKeys('sample.tsx', code);
    expect(find(`t.t('fin.nope')`)).toEqual(['1: fin.nope']);
    expect(find(`state.t.t('newgroup.title')`)).toEqual(['1: newgroup.title']);
    expect(find(`t.t(tab === 'x' ? 'fin.nope' : 'fin.title')`)).toEqual(['1: fin.nope']);
    expect(find(`t.t(key ?? 'fin.nope')`)).toEqual(['1: fin.nope']);
    expect(find(`const labels = { a: 'fin.nope' };`)).toEqual(['1: fin.nope']);
    expect(find('t.t(`fin.nope.${x}`)')).toEqual(['1: fin.nope.${…}']);
    expect(find('t.t(`newgroup.${x}`)')).toEqual(['1: newgroup.${…}']);
    expect(find("t.t(a ? `newgroup.${x}` : 'fin.title')")).toEqual(['1: newgroup.${…}']);
    expect(find('<b>{t.t("fin.nope")}</b>')).toEqual(['1: fin.nope']);
  });

  it('the search accepts existing keys and ignores comments', () => {
    const code =
      "// 'fin.nope'\nt.t('fin.title'); t.t(`jornada.${x}`); t.t(tab === 'x' ? 'fin.title' : k);";
    expect(missingKeys('sample.tsx', code)).toEqual([]);
  });
});
