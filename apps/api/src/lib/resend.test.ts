import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Env } from '../env';
import { outbox, sendMail } from './email';
import { RESEND_URL, sendWithResend } from './resend';

const mail = { to: 'asha@example.com', subject: 'Your booking', text: 'Hello Asha,' };
const config = { apiKey: 're_test_key', from: 'Studio <hello@example.com>' };
const answering = (status: number, body: unknown = { id: 'x' }) =>
  vi.fn<typeof fetch>(async () => new Response(JSON.stringify(body), { status }));

afterEach(() => vi.unstubAllGlobals());

describe('Resend adapter (fetch is faked: nothing is ever sent)', () => {
  it('posts one JSON email with the key in the header', async () => {
    const fetcher = answering(200);
    await sendWithResend(config, mail, fetcher);
    expect(fetcher).toHaveBeenCalledTimes(1);
    const [url, init] = fetcher.mock.calls[0]!;
    expect(url).toBe(RESEND_URL);
    expect(init!.method).toBe('POST');
    expect(init!.headers).toEqual({
      Authorization: 'Bearer re_test_key',
      'Content-Type': 'application/json',
    });
    expect(JSON.parse(init!.body as string)).toEqual({ from: config.from, ...mail });
    expect(init!.signal).toBeInstanceOf(AbortSignal);
  });

  it('refuses to send without a key or a from address', async () => {
    const fetcher = answering(200);
    await expect(sendWithResend({ ...config, apiKey: undefined }, mail, fetcher)).rejects.toThrow(
      'RESEND_API_KEY',
    );
    await expect(sendWithResend({ ...config, from: '' }, mail, fetcher)).rejects.toThrow('MAIL_FROM');
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('says what Resend objected to, without leaking the key or the message', async () => {
    const fetcher = answering(429, { name: 'daily_quota_exceeded', message: 'to asha@example.com' });
    const error = await sendWithResend(config, mail, fetcher).catch((e: Error) => e);
    expect((error as Error).message).toBe('Resend failed: 429 daily_quota_exceeded');
    await expect(
      sendWithResend(
        config,
        mail,
        vi.fn<typeof fetch>(async () => new Response('oops', { status: 500 })),
      ),
    ).rejects.toThrow('Resend failed: 500');
  });

  it('lets a network failure through to the caller', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => {
      throw new TypeError('network down');
    });
    await expect(sendWithResend(config, mail, fetcher)).rejects.toThrow('network down');
  });
});

describe('which mailer is used', () => {
  const env = (extra: Partial<Env>) => extra as Env;

  it('resend mode uses Resend', async () => {
    const fetcher = answering(200);
    vi.stubGlobal('fetch', fetcher);
    await sendMail(env({ EMAIL_MODE: 'resend', RESEND_API_KEY: 'k', MAIL_FROM: 'a@b.co' }), mail);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('local mode keeps mail in the outbox and calls nothing', async () => {
    const fetcher = answering(200);
    vi.stubGlobal('fetch', fetcher);
    const before = outbox.length;
    await sendMail(env({ EMAIL_MODE: 'log', ENV: 'development' }), mail);
    expect(outbox.length).toBe(before + 1);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('production without Resend fails loudly', async () => {
    vi.spyOn(console, 'error').mockImplementationOnce(() => {});
    await expect(sendMail(env({ ENV: 'production' }), mail)).rejects.toThrow('not configured');
  });
});
