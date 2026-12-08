import { expect, test } from '@playwright/test';
import { countDeviceRequests } from '../src/device-limit';
import { createPasskey, invite, localOperatorToken } from '../src/invite';
import { Passkeys } from '../src/passkey';
import { signIn } from '../src/sign-in';
import { originsFor, targetName } from '../src/target';

const target = targetName(process.env);
const origins = originsFor(target);

// Production signs in its fixed accounts in the rooms spec; inviting fresh users there would
// leave an account behind on every run.
test.skip(target !== 'local', 'local only');

test('an invited user creates a passkey and signs mr-web in with it', async ({ browser }) => {
  const run = Date.now().toString(36);
  const who = { email: `e2e-a-${run}@example.test`, name: `E2E_A_${run}` };
  const context = await browser.newContext();
  const devices = countDeviceRequests(context, origins);
  const authPage = await context.newPage();
  const passkeys = await Passkeys.attach(context, authPage);

  const { inviteUrl } = await invite(origins, localOperatorToken(), who);
  await createPasskey(authPage, inviteUrl);
  expect(await passkeys.list()).toHaveLength(1);

  const app = await signIn(context, origins, authPage, who.name);
  await expect(app.getByText(`${who.name} としてサインインしています`)).toBeVisible();
  test.info().annotations.push({ type: 'device requests', description: String(devices()) });
  expect(devices()).toBeLessThanOrEqual(3);
  await context.close();
});
