import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vite-plus/test';
import { SharedPicture } from './shared-picture';

afterEach(cleanup);

describe('SharedPicture (spec 0011)', () => {
  test('the picture at the panel’s width and aspect, and who shared it', async () => {
    render(
      <SharedPicture
        imageId="i1"
        aspect={1.5}
        sharedBy="上原"
        width={696}
        url={async () => 'blob:i1'}
      />,
    );
    expect(screen.getByText('上原さんが共有')).toBeDefined();
    await vi.waitFor(() => {
      const img = document.querySelector<HTMLImageElement>('img');
      expect(img?.getAttribute('src')).toBe('blob:i1');
      expect(img?.style.height).toBe('464px');
    });
  });

  test('no buttons: Delete is UIKit (ADR 0030)', () => {
    render(
      <SharedPicture imageId="i1" aspect={1.5} sharedBy="上原" width={696} url={async () => ''} />,
    );
    expect(screen.queryByRole('button')).toBeNull();
  });
});
