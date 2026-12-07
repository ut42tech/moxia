/** The characters UIKit can be asked to draw: the charset of the UIKit atlas. */
import { parse, resolveKitComponentSets, type UIKitMLNode } from '@drawcall/uikitml';
import { parseSync } from 'vite-plus';

/** U+0020 to U+007E: whatever runtime text (a name, a room id) needs at the least. */
const PRINTABLE_ASCII = Array.from({ length: 0x7f - 0x20 }, (_, i) =>
  String.fromCharCode(0x20 + i),
);

/** Line breaks and tabs are layout, not glyphs. */
const NOT_A_GLYPH = /[\t\n\r\v\f]/g;

/**
 * Sorted unique characters: printable ASCII, the characters inside the string literals of
 * the string modules (template literals' static parts included; identifiers and comments not),
 * and the text of the `.uikitml` documents.
 */
export function collectCharset(sources: { modules: string[]; uikitml: string[] }): string {
  const texts = [
    ...PRINTABLE_ASCII,
    ...sources.modules.flatMap(stringLiterals),
    ...sources.uikitml.flatMap(uikitmlText),
  ];
  const chars = new Set(Array.from(texts.join('').replace(NOT_A_GLYPH, '')));
  return [...chars].sort((a, b) => a.codePointAt(0)! - b.codePointAt(0)!).join('');
}

/** The values of a TypeScript module's string literals and template literals' static parts. */
function stringLiterals(source: string): string[] {
  const { program, errors } = parseSync('strings.ts', source, { lang: 'ts' });
  if (errors.length > 0) {
    throw new Error(`a string module does not parse: ${errors.map((e) => e.message).join('; ')}`);
  }
  const found: string[] = [];
  visit(program, (node) => {
    if (node.type === 'Literal' && typeof node.value === 'string') found.push(node.value);
    else if (node.type === 'TemplateElement') {
      found.push((node.value as { cooked: string | null }).cooked ?? '');
    }
  });
  return found;
}

/** An ESTree node, as far as the walk needs it. */
type AstNode = { type: string; value?: unknown };

function visit(node: unknown, onNode: (node: AstNode) => void): void {
  if (Array.isArray(node)) {
    for (const child of node) visit(child, onNode);
    return;
  }
  if (node === null || typeof node !== 'object') return;
  if (typeof (node as AstNode).type === 'string') onNode(node as AstNode);
  for (const child of Object.values(node)) visit(child, onNode);
}

/** The text nodes of a `.uikitml` document, parsed as IWSDK parses it (Horizon kit). */
function uikitmlText(source: string): string[] {
  const parsed = parse(source, { componentSets: resolveKitComponentSets('horizon') });
  if (!parsed.success) {
    const reasons = parsed.errors.map((e) => e.message).join('; ');
    throw new Error(`A .uikitml document does not parse: ${reasons}`);
  }
  const found: string[] = [];
  const walk = (node: UIKitMLNode): void => {
    if (node.kind === 'text') found.push(node.value);
    else if (node.kind === 'element') node.children.forEach(walk);
  };
  walk(parsed.ast.root);
  return found;
}
