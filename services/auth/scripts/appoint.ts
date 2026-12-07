/**
 * Appoints the account with an email address as an operator: the way to make the first one, who
 * can then appoint others in the console. The account must already have a passkey. Run with
 * `pnpm appoint --email <address> [--url <origin>]`.
 *
 * The operator token comes from OPERATOR_TOKEN in the environment (`.dev.vars` locally).
 */
import { fail, operatorCall, parseCommand } from './operator-call.ts';

const usage = 'usage: pnpm appoint --email <address> [--url <origin>]';
const { values, url } = parseCommand(usage, { email: { type: 'string' } });
const email = values.email?.trim().toLowerCase();
if (!email) fail(usage);

// The role route takes a user id, so find the account by its address first.
const list = await operatorCall(url, '/accounts', { method: 'GET' });
if (list.status !== 200) fail(`unexpected response: ${list.status} ${await list.text()}`);
const { accounts } = (await list.json()) as {
  accounts: { userId: string; email: string; name: string }[];
};
const account = accounts.find((a) => a.email.toLowerCase() === email);
if (!account) fail(`no account with the address ${email}`);

const res = await operatorCall(url, `/accounts/${encodeURIComponent(account.userId)}/role`, {
  method: 'PUT',
  body: { role: 'operator' },
});
switch (res.status) {
  case 200:
    console.log(`${account.name} <${email}> is an operator`);
    break;
  case 409:
    fail(`refused: ${email} has no passkey yet; they must register one from their invite first`);
  default:
    fail(`unexpected response: ${res.status} ${await res.text()}`);
}
