/**
 * room's D1 database (ADR 0024): only the Room DO writes it; api binds it to read the room
 * list. Both configs import these IDs, so they always name the same database.
 */
export const ROOM_DATABASE = {
  name: 'moxia-room',
  /** Development only: `cf d1 migrations apply` needs an ID in UUID form. Never a real database. */
  localId: '00000000-0000-4000-8000-00000000b0b0',
  /** Created on 2026-12-02 in the account that owns moxia.dev. */
  productionId: '6d35dc1f-cc6a-4cb5-80ad-8b7e06442ac5',
} as const;
