import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';

const ID = (n: number) => String(n).padStart(21, 'a');
const run = (sql: string, ...binds: unknown[]) =>
  env.DB.prepare(sql)
    .bind(...binds)
    .run();
const first = <T>(sql: string, ...binds: unknown[]) =>
  env.DB.prepare(sql)
    .bind(...binds)
    .first<T>();

describe('migrations / schema', () => {
  it('seeds the single settings row', async () => {
    const row = await first<{ studio_name: string; rebuild_pending: number }>(
      'SELECT * FROM settings WHERE id = 1',
    );
    expect(row?.studio_name).toBe('Aarambh Studio');
    expect(row?.rebuild_pending).toBe(0);
  });

  it('stores per-user PBKDF2 iterations', async () => {
    await run(
      'INSERT INTO admin_users (id, email, password_hash, password_salt, iterations) VALUES (?,?,?,?,?)',
      ID(1),
      'o@x.co',
      'h',
      's',
      100000,
    );
    expect(
      (await first<{ iterations: number }>('SELECT iterations FROM admin_users WHERE id = ?', ID(1)))
        ?.iterations,
    ).toBe(100000);
    await expect(
      run(
        'INSERT INTO admin_users (id, email, password_hash, password_salt, iterations) VALUES (?,?,?,?,?)',
        ID(2),
        'o@x.co',
        'h',
        's',
        1,
      ),
    ).rejects.toThrow(); // unique email
  });

  it('keeps category -> story integrity (restrict) and story -> photo cascade', async () => {
    await run('INSERT INTO categories (id, name, slug) VALUES (?,?,?)', ID(10), 'Weddings', 'weddings');
    await run(
      'INSERT INTO stories (id, category_id, title, slug) VALUES (?,?,?,?)',
      ID(11),
      ID(10),
      'Anaya',
      'anaya',
    );
    await run(
      'INSERT INTO photos (id, story_id, r2_key_base, width, height) VALUES (?,?,?,?,?)',
      ID(12),
      ID(11),
      'photos/' + ID(12),
      2048,
      1365,
    );

    await expect(run('DELETE FROM categories WHERE id = ?', ID(10))).rejects.toThrow(); // restrict: story still exists
    await run('DELETE FROM stories WHERE id = ?', ID(11));
    expect(await first('SELECT id FROM photos WHERE id = ?', ID(12))).toBeNull(); // cascaded
    await run('DELETE FROM categories WHERE id = ?', ID(10)); // now allowed
  });

  it('rejects duplicate slugs', async () => {
    await run('INSERT INTO categories (id, name, slug) VALUES (?,?,?)', ID(20), 'Haldi', 'haldi');
    await expect(
      run('INSERT INTO categories (id, name, slug) VALUES (?,?,?)', ID(21), 'Haldi 2', 'haldi'),
    ).rejects.toThrow();
  });

  it('reset tokens are unique by hash', async () => {
    await run(
      'INSERT INTO admin_users (id, email, password_hash, password_salt, iterations) VALUES (?,?,?,?,?)',
      ID(30),
      'r@x.co',
      'h',
      's',
      100000,
    );
    await run(
      'INSERT INTO password_reset_tokens (id, admin_id, token_hash, expires_at) VALUES (?,?,?,?)',
      ID(31),
      ID(30),
      'abc',
      '2030-01-01T00:00:00Z',
    );
    await expect(
      run(
        'INSERT INTO password_reset_tokens (id, admin_id, token_hash, expires_at) VALUES (?,?,?,?)',
        ID(32),
        ID(30),
        'abc',
        '2030-01-01T00:00:00Z',
      ),
    ).rejects.toThrow();
  });
});
