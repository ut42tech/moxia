// @vitest-environment node
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vite-plus/test';
import type { BMFont } from './atlas';
import { ensureAtlases, uikitFont } from './plugin';

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'uikit-font-'));
  mkdirSync(join(root, 'src/scene'), { recursive: true });
  mkdirSync(join(root, 'src/room'), { recursive: true });
  mkdirSync(join(root, 'public/ui'), { recursive: true });
  writeFileSync(join(root, 'src/room/panel-text.ts'), "export const S = 'ok';");
  writeFileSync(join(root, 'src/scene/ui-strings.ts'), "export const UI = { a: '要約' };");
  writeFileSync(join(root, 'public/ui/a.uikitml'), '<div><span>字幕</span></div>');
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

/** A stand-in generator: records the charset and returns a tiny font. */
function stubGenerator() {
  return vi.fn(async (_font: Uint8Array, charset: string) => ({ charset }) as unknown as BMFont);
}

describe('ensureAtlases', () => {
  test('generates both weights, then nothing until the strings change', async () => {
    const generate = stubGenerator();

    expect(await ensureAtlases({ root, generate })).toBe(true);
    expect(generate).toHaveBeenCalledTimes(2);
    const charset = generate.mock.calls[0]![1];
    expect(charset).toContain('要');
    expect(charset).toContain('字');
    const written = JSON.parse(readFileSync(join(root, '.uikit-font/line-seed-700.json'), 'utf8'));
    expect(written).toEqual({ charset });

    expect(await ensureAtlases({ root, generate })).toBe(false);
    expect(generate).toHaveBeenCalledTimes(2);

    writeFileSync(join(root, 'src/scene/ui-strings.ts'), "export const UI = { a: '画像' };");
    expect(await ensureAtlases({ root, generate })).toBe(true);
    expect(generate).toHaveBeenCalledTimes(4);
    expect(generate.mock.calls[2]![1]).toContain('画');
  });

  test('generates again when an output file is missing', async () => {
    const generate = stubGenerator();
    await ensureAtlases({ root, generate });
    rmSync(join(root, '.uikit-font/line-seed-400.json'));
    expect(await ensureAtlases({ root, generate })).toBe(true);
    expect(generate).toHaveBeenCalledTimes(4);
  });
});

describe('uikitFont', () => {
  test('emits both atlases and the licence under fonts/uikit/ in a build', async () => {
    const plugin = uikitFont({ generate: stubGenerator() });
    const emitted: { fileName: string }[] = [];
    const context = { emitFile: (file: { fileName: string }) => emitted.push(file) };
    // Vite's hooks, called as Vite calls them.
    (plugin.configResolved as (config: unknown) => void)({ root, command: 'build' });
    await (plugin.buildStart as () => Promise<void>).call(context);
    (plugin.generateBundle as () => void).call(context);
    expect(emitted.map((file) => file.fileName).sort()).toEqual([
      'fonts/uikit/OFL.txt',
      'fonts/uikit/line-seed-400.json',
      'fonts/uikit/line-seed-700.json',
    ]);
  });

  test('fails the build when the generator fails', async () => {
    const plugin = uikitFont({
      generate: async () => {
        throw new Error('UIKit atlas needs 999 glyphs and does not fit one 1024×1024 page');
      },
    });
    (plugin.configResolved as (config: unknown) => void)({ root, command: 'build' });
    await expect((plugin.buildStart as () => Promise<void>).call({})).rejects.toThrow(
      'UIKit atlas needs 999 glyphs',
    );
  });

  test('answers dev requests with why generation failed, and the server stays up', async () => {
    const plugin = uikitFont({
      generate: async () => {
        throw new Error('no glyph for X');
      },
    });
    const used: { path: string; handler: (...args: any[]) => void }[] = [];
    const server = {
      middlewares: {
        use: (path: string, handler: (...args: any[]) => void) => used.push({ path, handler }),
      },
      watcher: { add: () => {}, on: () => {} },
    };
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    (plugin.configResolved as (config: unknown) => void)({ root, command: 'serve' });
    await (plugin.buildStart as () => Promise<void>).call({});
    (plugin.configureServer as (server: unknown) => void)(server);
    log.mockRestore();

    const res = { statusCode: 200, headers: {} as Record<string, string>, body: '' } as {
      statusCode: number;
      headers: Record<string, string>;
      body: string;
      setHeader?: (name: string, value: string) => void;
      end?: (body: string) => void;
    };
    res.setHeader = (name, value) => (res.headers[name] = value);
    res.end = (body) => (res.body = body);
    used[0]!.handler({ url: '/line-seed-400.json' }, res, () => {});
    expect(res.statusCode).toBe(500);
    expect(res.body).toContain('no glyph for X');
  });
});
