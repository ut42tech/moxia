/** The address invite emails come from; the binding allows only this one (ADR 0031). */
export const INVITE_FROM = 'invite@moxia.dev';

export interface InviteEmail {
  to: string;
  name: string;
  inviteUrl: string;
  expiresAt: Date;
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

/** The expiry as people in Japan read it, e.g. 2026年12月16日 0:10. */
function jst(date: Date): string {
  return date.toLocaleString('ja-JP', {
    timeZone: 'Asia/Tokyo',
    dateStyle: 'long',
    timeStyle: 'short',
  });
}

/** The invite email's subject and bodies (spec 0003 behavior 1). */
export function inviteMessage({ name, inviteUrl, expiresAt }: InviteEmail): {
  subject: string;
  text: string;
  html: string;
} {
  const until = jst(expiresAt);
  const subject = 'Moxia への招待';
  const text = [
    `${name} さん`,
    '',
    'Moxia のアカウントに招待されました。下のリンクを開き、スマートフォンかパソコンでパスキーを作成してください。パスワードは使いません。',
    '',
    inviteUrl,
    '',
    `このリンクは一度だけ使えます（${until} まで）。心当たりがなければ、このメールは無視してください。`,
  ].join('\n');
  const html = `<p>${escapeHtml(name)} さん</p>
<p>Moxia のアカウントに招待されました。下のボタンを開き、スマートフォンかパソコンでパスキーを作成してください。パスワードは使いません。</p>
<p><a href="${escapeHtml(inviteUrl)}" style="display:inline-block;padding:10px 18px;border-radius:8px;background:#1c1d20;color:#fff;text-decoration:none">パスキーを作成する</a></p>
<p style="color:#666;font-size:13px">このリンクは一度だけ使えます（${escapeHtml(until)} まで）。心当たりがなければ、このメールは無視してください。<br>${escapeHtml(inviteUrl)}</p>`;
  return { subject, text, html };
}

/** Sends the invite; false (and a log line) when Email Service refused it. */
export async function sendInviteEmail(email: SendEmail, invite: InviteEmail): Promise<boolean> {
  const { subject, text, html } = inviteMessage(invite);
  try {
    await email.send({
      from: { email: INVITE_FROM, name: 'Moxia' },
      to: invite.to,
      subject,
      text,
      html,
    });
    return true;
  } catch (cause) {
    const code = (cause as { code?: unknown }).code;
    console.error('invite email failed', code, cause instanceof Error ? cause.message : cause);
    return false;
  }
}
