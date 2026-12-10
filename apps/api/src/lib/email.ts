import type { Env } from '../env';
import { sendWithResend, type Mail } from './resend';

export type { Mail };

/** Local stub outbox (per isolate). Production sends through Resend (needs the owner's account; see resend.ts). */
export const outbox: Mail[] = [];

export async function sendMail(env: Env, mail: Mail): Promise<void> {
  if (env.EMAIL_MODE === 'resend')
    return sendWithResend({ apiKey: env.RESEND_API_KEY, from: env.MAIL_FROM }, mail);
  if (env.ENV === 'production') {
    // The console mailer is a dev stand-in: in production mail must go through Resend, never vanish quietly.
    console.error('EMAIL_MODE is not "resend" in production; mail was not sent');
    throw new Error('Email is not configured');
  }
  outbox.push(mail);
  console.log(`[mail:stub] to=${mail.to} subject=${mail.subject}\n${mail.text}`);
}

/** The port for sending email, so services can be tested without a mail server. */
export interface Mailer {
  send(mail: Mail): Promise<void>;
}
export const mailerFor = (env: Env): Mailer => ({ send: (mail) => sendMail(env, mail) });
