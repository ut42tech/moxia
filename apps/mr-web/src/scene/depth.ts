/**
 * Whether the immersive session gives real-world depth (spec 0007): null outside mixed
 * reality. Depth is optional, so a headset without it still enters, with nothing hidden.
 */
export function sessionDepth(session: XRSession | null | undefined): boolean | null {
  if (session === null || session === undefined) return null;
  return session.enabledFeatures?.includes('depth-sensing') ?? false;
}
