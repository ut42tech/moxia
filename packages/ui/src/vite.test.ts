import { expect, test } from 'vite-plus/test';
import { keepWoff2Only } from './vite';

test('keeps only the woff2 source of a font face', () => {
  const css = `@font-face {
  font-family: 'LINE Seed JP';
  src: url(./files/a-400-normal.woff2) format('woff2'), url(./files/a-400-normal.woff) format('woff');
  unicode-range: U+0000-00FF;
}`;
  expect(keepWoff2Only(css)).toBe(`@font-face {
  font-family: 'LINE Seed JP';
  src: url(./files/a-400-normal.woff2) format('woff2');
  unicode-range: U+0000-00FF;
}`);
});

test('leaves other CSS and woff2-only faces untouched', () => {
  const css = `body { font-family: "LINE Seed JP", sans-serif; background: url(x.png); }
@font-face { src: url("b.woff2") format("woff2"); }`;
  expect(keepWoff2Only(css)).toBe(css);
});

test('handles quoted URLs and double-quoted formats', () => {
  expect(keepWoff2Only(`src: url("a.woff2") format("woff2"), url("a.woff") format("woff");`)).toBe(
    `src: url("a.woff2") format("woff2");`,
  );
});
