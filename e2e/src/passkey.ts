import type { BrowserContext, CDPSession, Page } from '@playwright/test';

/** A passkey as the Chrome DevTools Protocol exports it (base64 fields). */
export type StoredCredential = {
  credentialId: string;
  privateKey: string;
  userHandle: string;
  rpId: string;
  signCount: number;
};

/**
 * A virtual authenticator (CDP `WebAuthn`) on one page: it creates and uses passkeys without
 * hardware or prompts. It belongs to that page, so passkey ceremonies happen there.
 */
export class Passkeys {
  private constructor(
    private readonly cdp: CDPSession,
    private readonly authenticatorId: string,
  ) {}

  static async attach(context: BrowserContext, page: Page): Promise<Passkeys> {
    const cdp = await context.newCDPSession(page);
    await cdp.send('WebAuthn.enable');
    const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
      options: {
        protocol: 'ctap2',
        transport: 'internal',
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
        automaticPresenceSimulation: true,
      },
    });
    return new Passkeys(cdp, authenticatorId);
  }

  async add(credential: StoredCredential): Promise<void> {
    await this.cdp.send('WebAuthn.addCredential', {
      authenticatorId: this.authenticatorId,
      credential: { ...credential, isResidentCredential: true },
    });
  }

  async list(): Promise<StoredCredential[]> {
    const { credentials } = await this.cdp.send('WebAuthn.getCredentials', {
      authenticatorId: this.authenticatorId,
    });
    return credentials.map(({ credentialId, privateKey, userHandle, rpId, signCount }) => ({
      credentialId,
      privateKey,
      userHandle: userHandle ?? '',
      rpId: rpId ?? '',
      signCount,
    }));
  }
}
