type SessionCall = (mode: XRSessionMode, init?: XRSessionInit) => Promise<XRSession>;
type XrEntry = { requestSession: SessionCall; offerSession?: SessionCall };

/**
 * Quest Browser's experimental session features the scene asks for: `shared` (ADR 0003) and
 * `html-in-canvas` (ADR 0027).
 */
export const SESSION_FEATURES = ['shared', 'html-in-canvas'] as const;

function withFeatures(features: readonly string[], init: XRSessionInit = {}): XRSessionInit {
  const optional = init.optionalFeatures ?? [];
  const missing = features.filter((feature) => !optional.includes(feature));
  return missing.length === 0 ? init : { ...init, optionalFeatures: [...optional, ...missing] };
}

/**
 * Adds experimental session features to every immersive session. IWSDK cannot request them
 * through its config, and it opens sessions with both `requestSession` and `offerSession`,
 * so both are wrapped. Call before `World.create`.
 */
export function requestSessionFeatures(xr: XrEntry, features: readonly string[]): void {
  const request = xr.requestSession.bind(xr);
  xr.requestSession = (mode, init) => request(mode, withFeatures(features, init));
  if (xr.offerSession === undefined) return;
  const offer = xr.offerSession.bind(xr);
  xr.offerSession = (mode, init) => offer(mode, withFeatures(features, init));
}

/** Whether `session` was granted `feature`; false when there is no session. */
export function granted(session: XRSession | undefined, feature: string): boolean {
  return session?.enabledFeatures?.includes(feature) ?? false;
}
