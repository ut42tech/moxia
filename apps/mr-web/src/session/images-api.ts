import { galleryPage, type GalleryPage } from '@moxia/protocol';

/*
 * Pictures and the user's gallery on api (spec 0011). Bearer token, no cookies; a refusal
 * throws with its status and never the token.
 */

async function get(fetchFn: typeof fetch, what: string, url: string, token: string) {
  const res = await fetchFn(url, {
    headers: { Authorization: `Bearer ${token}` },
    credentials: 'omit',
  });
  if (!res.ok) throw new Error(`${what} refused: ${res.status}`);
  return res;
}

/** A page of the user's gallery, newest first; `before` is the previous page's `next`. */
export async function fetchGallery(
  api: string,
  token: string,
  before: number | null,
  fetchFn: typeof fetch = fetch,
): Promise<GalleryPage> {
  const query = before === null ? '' : `?before=${before}`;
  const res = await get(fetchFn, 'gallery', `${api}/me/images${query}`, token);
  return galleryPage.parse(await res.json());
}

/** A picture's bytes, for an object URL. */
export async function fetchImage(
  api: string,
  token: string,
  imageId: string,
  fetchFn: typeof fetch = fetch,
): Promise<Blob> {
  const res = await get(fetchFn, 'picture', `${api}/images/${encodeURIComponent(imageId)}`, token);
  return res.blob();
}
