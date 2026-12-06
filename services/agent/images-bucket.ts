/**
 * The R2 bucket for pictures (spec 0011, ADR 0028): `images/<imageId>`, written once by the
 * agent's image Workflow and read by api. Locally it exists only on disk.
 */
export const IMAGES_BUCKET = { name: 'moxia-images' } as const;
