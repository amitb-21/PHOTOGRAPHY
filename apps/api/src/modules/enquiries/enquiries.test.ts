import { beforeAll, describe, expect, it, vi } from 'vitest';
import { adminApi, j } from '../../../test/bookingKit';
import { call, login } from '../../../test/helpers';
import { outbox } from '../../lib/email';

let api: ReturnType<typeof adminApi>;
beforeAll(async () => {
  api = adminApi((await login('75.1.0.1')).cookie);
});

const body = {
  name: 'Sunita Panda',
  phone: '9876501234',
  email: '',
  eventType: 'Wedding',
  date: '2027-11-20',
  venue: 'Cuttack',
  budget: '1 to 2 lakh',
  message: 'Two days, haldi too.',
  turnstileToken: 'ok',
};
const send = (ip: string, extra: Record<string, unknown> = {}) =>
  call('/api/enquiries', { method: 'POST', ip, json: { ...body, ...extra } });

describe('enquiries', () => {
  it('stores the message, emails the owner, and the owner moves it along', async () => {
    const dash = async () => (await j(await api('GET', '/summary'))).requests.enquiries as number;
    const before = await dash();
    const mails = outbox.length;
    expect((await send('75.1.1.1')).status).toBe(201);
    await vi.waitFor(() =>
      expect(outbox.slice(mails).some((m) => m.subject === 'New enquiry: Sunita Panda, Wedding')).toBe(true),
    );
    expect(await dash()).toBe(before + 1);

    const mine = (await j(await api('GET', '/enquiries?status=new'))).items[0];
    expect(mine).toMatchObject({ name: 'Sunita Panda', venue: 'Cuttack', status: 'new' });
    expect((await api('PATCH', `/enquiries/${mine.id}`, { status: 'contacted' })).status).toBe(200);
    expect((await j(await api('GET', '/enquiries?status=contacted'))).items[0].id).toBe(mine.id);
    expect(await dash()).toBe(before);

    expect((await api('PATCH', `/enquiries/${mine.id}`, { status: 'lost' })).status).toBe(400);
    expect((await api('PATCH', '/enquiries/nope', { status: 'contacted' })).status).toBe(404);
  });

  it('refuses a bot, a missing name, and a flood from one address', async () => {
    expect((await send('75.1.2.1', { turnstileToken: 'fail' })).status).toBe(403);
    expect((await send('75.1.2.2', { name: '' })).status).toBe(400);
    for (let i = 0; i < 3; i++) expect((await send('75.1.2.3')).status).toBe(201);
    const fourth = await send('75.1.2.3');
    expect(fourth.status).toBe(429);
    expect(fourth.headers.get('Retry-After')).toBeTruthy();
  });

  it('only the signed-in owner reads them', async () => {
    expect((await call('/api/admin/enquiries')).status).toBe(401);
  });
});
