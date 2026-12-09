import type { Env } from '../env';

export interface Mail {
  to: string;
  subject: string;
  text: string;
}

/** Local stub outbox (per isolate). Production sends through Resend (needs the owner's account). */
export const outbox: Mail[] = [];

export async function sendMail(env: Env, mail: Mail): Promise<void> {
  if (env.EMAIL_MODE === 'resend') {
    if (!env.RESEND_API_KEY) throw new Error('RESEND_API_KEY is not set');
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: env.MAIL_FROM, to: mail.to, subject: mail.subject, text: mail.text }),
    });
    if (!res.ok) throw new Error(`Resend failed: ${res.status}`);
    return;
  }
  outbox.push(mail);
  console.log(`[mail:stub] to=${mail.to} subject=${mail.subject}\n${mail.text}`);
}

/** The port for sending email, so services can be tested without a mail server. */
export interface Mailer {
  send(mail: Mail): Promise<void>;
}
export const mailerFor = (env: Env): Mailer => ({ send: (mail) => sendMail(env, mail) });
