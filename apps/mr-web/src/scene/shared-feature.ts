type SessionCall = (mode: XRSessionMode, init?: XRSessionInit) => Promise<XRSession>;
type XrEntry = { requestSession: SessionCall; offerSession?: SessionCall };

function withShared(init: XRSessionInit = {}): XRSessionInit {
  const optional = init.optionalFeatures ?? [];
  return optional.includes('shared')
    ? init
    : { ...init, optionalFeatures: [...optional, 'shared'] };
}

/**
 * Adds Quest Browser's experimental `shared` feature to every immersive session (ADR 0003).
 * IWSDK cannot request it through its config, and it opens sessions with both
 * `requestSession` and `offerSession`, so both are wrapped. Call before `World.create`.
 */
export function requestSharedFeature(xr: XrEntry): void {
  const request = xr.requestSession.bind(xr);
  xr.requestSession = (mode, init) => request(mode, withShared(init));
  if (xr.offerSession === undefined) return;
  const offer = xr.offerSession.bind(xr);
  xr.offerSession = (mode, init) => offer(mode, withShared(init));
}
