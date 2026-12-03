/** The microphone permission, or `unknown` where the browser cannot say. */
export type MicPermission = 'granted' | 'denied' | 'prompt' | 'unknown';

type Deps = { query(): Promise<MicPermission>; ask(): Promise<void> };

/** The browser's answer for the microphone, without asking. */
export async function queryMicPermission(): Promise<MicPermission> {
  try {
    const status = await navigator.permissions.query({ name: 'microphone' as PermissionName });
    return status.state;
  } catch {
    return 'unknown';
  }
}

/** Shows the browser's prompt by opening the microphone once, then releases it at once. */
export async function askForMic(): Promise<void> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  for (const track of stream.getTracks()) track.stop();
}

const real: Deps = { query: queryMicPermission, ask: askForMic };

/**
 * Asks for the microphone on the 2D page, before mixed reality (spec 0005): Quest Browser
 * cannot show its prompt in an immersive session and leaves the session to show it. Asks
 * only while the browser has no answer; a refusal is the user's answer, not an error.
 */
export async function askBeforeMixedReality(deps: Deps = real): Promise<void> {
  if ((await deps.query()) !== 'prompt') return;
  try {
    await deps.ask();
  } catch (error) {
    console.warn('microphone not allowed', error);
  }
}

/**
 * Whether mixed reality may open the microphone: only when that cannot show a prompt.
 * `unknown` (no Permissions API answer) keeps the old behaviour and tries.
 */
export function mayStartInMixedReality(permission: MicPermission): boolean {
  return permission === 'granted' || permission === 'unknown';
}
