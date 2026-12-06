import { z } from 'zod';

/** How many pictures api returns per gallery page (spec 0011). */
export const GALLERY_PAGE_SIZE = 30;

/**
 * One picture in its owner's gallery (spec 0011), as api lists it. `prompt` is in the
 * owner's list only. `aspect` (width over height) is null until the picture exists.
 */
export const galleryImage = z.object({
  id: z.string(),
  roomId: z.string(),
  roomTitle: z.string().nullable(),
  status: z.enum(['pending', 'done', 'error']),
  reason: z.enum(['no-conversation', 'failed']).nullable(),
  prompt: z.string(),
  aspect: z.number().positive().nullable(),
  requestedAt: z.number(),
});

/** A page of a gallery, newest first. `next` is the `before` cursor for the next page. */
export const galleryPage = z.object({
  images: z.array(galleryImage),
  next: z.number().nullable(),
});

export type GalleryImage = z.infer<typeof galleryImage>;
export type GalleryPage = z.infer<typeof galleryPage>;
