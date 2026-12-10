/** Sending one email through Resend's HTTP API. No SDK: one request is all it takes. */
export interface Mail {
  to: string;
  subject: string;
  text: string;
}

export const RESEND_URL = 'https://api.resend.com/emails';

export async function sendWithResend(
  config: { apiKey: string | undefined; from: string | undefined },
  mail: Mail,
  fetcher: typeof fetch = fetch,
): Promise<void> {
  if (!config.apiKey) throw new Error('RESEND_API_KEY is not set');
  if (!config.from) throw new Error('MAIL_FROM is not set');
  const res = await fetcher(RESEND_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${config.apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: config.from, to: mail.to, subject: mail.subject, text: mail.text }),
    // a stuck mail server must not keep the Worker waiting
    signal: AbortSignal.timeout(10_000),
  });
  if (res.ok) return;
  // Resend names what is wrong (unverified domain, daily limit). The name only: never the key or the message.
  const { name } = (await res.json().catch(() => ({}))) as { name?: unknown };
  throw new Error(`Resend failed: ${res.status}${typeof name === 'string' ? ` ${name}` : ''}`);
}
