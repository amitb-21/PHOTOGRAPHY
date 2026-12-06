import { describe, expect, it } from 'vitest';
import {
  NANOID_RE,
  categoryInput,
  changePasswordBody,
  passwordStrength,
  loginBody,
  photoCompleteInput,
  pendingPhotoInput,
  storyPatch,
  reorderBody,
  resetConfirmBody,
  settingsInput,
  storyInput,
  uploadSize,
  videoInput,
} from './schemas';

const ID = 'V1StGXR8_Z5jdHi6B-myT'; // a real nanoid(21)

describe('nanoid ids / photoBase', () => {
  it('accepts exactly 21 url-safe chars', () => {
    expect(NANOID_RE.test(ID)).toBe(true);
    expect(NANOID_RE.test(ID.slice(1))).toBe(false); // too short
    expect(NANOID_RE.test(ID + 'a')).toBe(false); // too long
    expect(NANOID_RE.test('../etc/passwd/aaaaaaaaaa')).toBe(false);
    expect(NANOID_RE.test('V1StGXR8_Z5jdHi6B.myT')).toBe(false); // dot not allowed
  });
});

describe('auth', () => {
  it('normalises the email and requires a password', () => {
    expect(loginBody.parse({ email: ' Owner@Example.COM ', password: 'x' }).email).toBe('owner@example.com');
    expect(loginBody.safeParse({ email: 'nope', password: 'x' }).success).toBe(false);
    expect(loginBody.safeParse({ email: 'a@b.co', password: '' }).success).toBe(false);
  });
  it('enforces a minimum length on new passwords', () => {
    expect(resetConfirmBody.safeParse({ token: 'a'.repeat(30), newPassword: 'short' }).success).toBe(false);
    expect(
      resetConfirmBody.safeParse({ token: 'a'.repeat(30), newPassword: 'a-long-enough-pass' }).success,
    ).toBe(true);
  });
});

describe('portfolio', () => {
  it('story: real dates only, published defaults to false', () => {
    const ok = storyInput.parse({ categoryId: ID, title: 'Anaya & Rohan', eventDate: '2027-02-14' });
    expect(ok.published).toBe(false);
    expect(ok.featured).toBe(false);
    expect(storyInput.safeParse({ categoryId: ID, title: 'x', eventDate: '2027-02-30' }).success).toBe(false);
    expect(storyInput.safeParse({ categoryId: ID, title: '   ' }).success).toBe(false);
  });
  it('category slug must be url-safe', () => {
    expect(categoryInput.safeParse({ name: 'Haldi', slug: 'Bad Slug' }).success).toBe(false);
    expect(categoryInput.parse({ name: 'Haldi' }).visible).toBe(true);
  });
  it('photo slots: pending needs only an optional story; complete validates size bounds', () => {
    expect(pendingPhotoInput.safeParse({}).success).toBe(true);
    expect(pendingPhotoInput.safeParse({ storyId: ID }).success).toBe(true);
    expect(pendingPhotoInput.safeParse({ storyId: 'nope' }).success).toBe(false);
    expect(photoCompleteInput.parse({ width: 2048, height: 1365 }).alt).toBe('');
    expect(photoCompleteInput.safeParse({ width: 0, height: 10 }).success).toBe(false);
    expect(photoCompleteInput.safeParse({ width: 2048.5, height: 10 }).success).toBe(false);
  });
  it('story patch needs at least one known field', () => {
    expect(storyPatch.safeParse({ published: true }).success).toBe(true);
    expect(storyPatch.safeParse({}).success).toBe(false);
  });
  it('upload sizes are limited to the three web sizes', () => {
    expect(uploadSize.safeParse('1280').success).toBe(true);
    expect(uploadSize.safeParse('999').success).toBe(false);
  });
  it('video URL must be https and match its provider', () => {
    const base = { provider: 'youtube', title: 'Film' } as const;
    expect(videoInput.safeParse({ ...base, url: 'https://www.youtube.com/watch?v=abc' }).success).toBe(true);
    expect(videoInput.safeParse({ ...base, url: 'http://www.youtube.com/watch?v=abc' }).success).toBe(false);
    expect(videoInput.safeParse({ ...base, url: 'https://evil.example/watch?v=abc' }).success).toBe(false);
    expect(
      videoInput.safeParse({ provider: 'vimeo', title: 'f', url: 'https://youtube.com/x' }).success,
    ).toBe(false);
  });
});

describe('reorder', () => {
  it('only allows whitelisted tables and unique ids', () => {
    expect(reorderBody.safeParse({ table: 'photos', ids: [ID] }).success).toBe(true);
    expect(reorderBody.safeParse({ table: 'admin_users', ids: [ID] }).success).toBe(false);
    expect(reorderBody.safeParse({ table: 'photos', ids: [ID, ID] }).success).toBe(false);
    expect(reorderBody.safeParse({ table: 'photos', ids: [] }).success).toBe(false);
  });
});

describe('settings', () => {
  it('accepts a minimal payload and validates contact fields', () => {
    expect(settingsInput.safeParse({ studioName: 'Aarambh Studio' }).success).toBe(true);
    expect(settingsInput.safeParse({ studioName: 'A', whatsapp: '+91 98765' }).success).toBe(false);
    expect(
      settingsInput.safeParse({ studioName: 'A', whatsapp: '919876543210', mapsUrl: 'http://maps.example' })
        .success,
    ).toBe(false);
  });
});

describe('password policy', () => {
  const ok = 'correct horse battery staple';
  it('requires 16 characters on reset and change', () => {
    expect(resetConfirmBody.safeParse({ token: 'a'.repeat(30), newPassword: 'a'.repeat(15) }).success).toBe(
      false,
    );
    expect(
      resetConfirmBody.safeParse({ token: 'a'.repeat(30), newPassword: 'a1b2c3d4e5f6g7h8' }).success,
    ).toBe(true);
    expect(
      changePasswordBody.safeParse({ currentPassword: 'x', newPassword: 'short-pass-123' }).success,
    ).toBe(false);
    expect(changePasswordBody.safeParse({ currentPassword: 'x', newPassword: ok }).success).toBe(true);
  });
  it('strength hint: short < okay < good < strong, passphrases score well', () => {
    expect(passwordStrength('abc').score).toBe(0);
    expect(passwordStrength('abc').hint).toMatch(/13 more/);
    expect(passwordStrength('aaaaaaaaaaaaaaaaaaaa').score).toBe(1); // long but repetitive
    expect(passwordStrength('sixteenletters12').score).toBeLessThanOrEqual(2);
    expect(passwordStrength(ok).label).toBe('Strong');
  });
});
