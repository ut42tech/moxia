import { expect, test } from 'vite-plus/test';
import { GALLERY_PAGE_SIZE, galleryPage } from './images';

test('a gallery page parses, with no next page', () => {
  const page = {
    images: [
      {
        id: '7c9e6679-7425-40de-944b-e07fc1f90ae7',
        roomId: 'r1',
        roomTitle: null,
        status: 'done',
        reason: null,
        prompt: 'a red cube',
        aspect: 1.5,
        requestedAt: 1,
      },
    ],
    next: null,
  };
  expect(galleryPage.parse(page)).toEqual(page);
  expect(GALLERY_PAGE_SIZE).toBe(30);
});

test('a gallery image with an unknown status is rejected', () => {
  expect(
    galleryPage.safeParse({
      images: [
        {
          id: 'x',
          roomId: 'r',
          roomTitle: null,
          status: 'streaming',
          reason: null,
          prompt: '',
          aspect: null,
          requestedAt: 1,
        },
      ],
      next: null,
    }).success,
  ).toBe(false);
});
