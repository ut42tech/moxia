import { setPreferredColorScheme } from '@pmndrs/uikit';
import { Group, Matrix4 } from '@iwsdk/core';
import { afterEach, expect, test } from 'vite-plus/test';
import { addBackPlate, backColor } from './back-plate';

afterEach(() => setPreferredColorScheme('system'));

test('the back colour is per scheme', () => {
  expect(backColor(true)).toBe(0x26272b);
  expect(backColor(false)).toBe(0xdcdee3);
});

test('the plate follows UIKit colour scheme when it changes', () => {
  const parent = new Group();
  const root = new Group();
  parent.add(root);
  const panel = {
    globalPanelMatrix: { peek: () => new Matrix4() },
    size: { peek: () => [400, 300] as [number, number] },
  };
  addBackPlate(root, panel);
  const plate = parent.children.find((c) => c.name === 'Back Plate') as any;
  setPreferredColorScheme('dark');
  plate.updateMatrix();
  expect(plate.material.color.getHex()).toBe(0x26272b);
  setPreferredColorScheme('light');
  plate.updateMatrix();
  expect(plate.material.color.getHex()).toBe(0xdcdee3);
});
