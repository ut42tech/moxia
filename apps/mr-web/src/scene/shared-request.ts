import type { SpaceSource } from '../room/shared-space';

/** The parts of an `XRSession` the request uses; tests pass a stand-in. */
export type SharedRequestSession = {
  readonly enabledFeatures?: readonly string[];
  requestAnimationFrame(callback: () => void): unknown;
  requestReferenceSpace(type: 'shared'): Promise<SpaceSource>;
};

/** The shared space, or null, and one ASCII line on how the request went (for the panel). */
export type SharedOutcome = { space: SpaceSource | null; note: string };

/**
 * Asks for Quest Browser's shared reference space on the session's first frame, as the
 * browser's sample does (ADR 0003); asked before the first frame it may be refused. Never
 * rejects: a refusal is a null space with the reason in `note`.
 */
export function requestSharedSpace(session: SharedRequestSession): Promise<SharedOutcome> {
  const features = session.enabledFeatures;
  const feature =
    features === undefined ? 'feature ?' : features.includes('shared') ? 'granted' : 'not granted';
  // Asked inside the frame callback, as the sample does from its render loop.
  return new Promise<SpaceSource>((resolve, reject) =>
    session.requestAnimationFrame(() =>
      session.requestReferenceSpace('shared').then(resolve, reject),
    ),
  ).then(
    (space) => ({ space, note: `shared: ${feature}, space ok` }),
    (error: unknown) => ({ space: null, note: `shared: ${feature}, ${describe(error)}` }),
  );
}

function describe(error: unknown): string {
  if (error instanceof Error || error instanceof DOMException) {
    return `${error.name}: ${error.message}`.slice(0, 120);
  }
  return String(error).slice(0, 120);
}
