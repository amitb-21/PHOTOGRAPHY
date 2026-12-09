/** All SQL for sign-in: users, sessions, failed attempts and password-reset tokens. */
export interface UserRow {
  id: string;
  passwordHash: string;
  passwordSalt: string;
  iterations: number;
}

export function createAuthRepository(db: D1Database) {
  const user = (sql: string, ...binds: unknown[]) =>
    db
      .prepare(sql)
      .bind(...binds)
      .first<UserRow>();
  const COLS = 'id, password_hash AS passwordHash, password_salt AS passwordSalt, iterations';
  return {
    /** The most failures by any one of these subjects since the given time. */
    async worstFailureCount(subjects: [string, string], sinceIso: string): Promise<number> {
      const r = await db
        .prepare(
          'SELECT COUNT(*) AS n FROM login_failures WHERE subject IN (?,?) AND at > ? GROUP BY subject ORDER BY n DESC LIMIT 1',
        )
        .bind(...subjects, sinceIso)
        .first<{ n: number }>();
      return r?.n ?? 0;
    },
    userByEmail: (email: string) => user(`SELECT ${COLS} FROM admin_users WHERE email = ?`, email),
    userById: (id: string) => user(`SELECT ${COLS} FROM admin_users WHERE id = ?`, id),
    async emailOf(email: string) {
      return db
        .prepare('SELECT id, email FROM admin_users WHERE email = ?')
        .bind(email)
        .first<{ id: string; email: string }>();
    },
    async recordFailures(ip: string, email: string, atIso: string): Promise<void> {
      await db
        .prepare('INSERT INTO login_failures (subject, at) VALUES (?,?), (?,?)')
        .bind(ip, atIso, email, atIso)
        .run();
    },
    async clearFailures(ip: string, email: string): Promise<void> {
      await db.prepare('DELETE FROM login_failures WHERE subject IN (?,?)').bind(ip, email).run();
    },
    async insertSession(
      idHash: string,
      adminId: string,
      expiresIso: string,
      createdIso: string,
    ): Promise<void> {
      await db
        .prepare('INSERT INTO sessions (id, admin_id, expires_at, created_at) VALUES (?,?,?,?)')
        .bind(idHash, adminId, expiresIso, createdIso)
        .run();
    },
    async deleteSession(idHash: string): Promise<void> {
      await db.prepare('DELETE FROM sessions WHERE id = ?').bind(idHash).run();
    },
    async findSession(idHash: string, nowIso: string) {
      return db
        .prepare(
          'SELECT s.admin_id AS adminId, u.email AS email FROM sessions s JOIN admin_users u ON u.id = s.admin_id WHERE s.id = ? AND s.expires_at > ?',
        )
        .bind(idHash, nowIso)
        .first<{ adminId: string; email: string }>();
    },
    async insertResetToken(
      id: string,
      adminId: string,
      tokenHash: string,
      expiresIso: string,
    ): Promise<void> {
      await db
        .prepare('INSERT INTO password_reset_tokens (id, admin_id, token_hash, expires_at) VALUES (?,?,?,?)')
        .bind(id, adminId, tokenHash, expiresIso)
        .run();
    },
    async findResetToken(tokenHash: string, nowIso: string) {
      return db
        .prepare(
          'SELECT id, admin_id AS adminId FROM password_reset_tokens WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?',
        )
        .bind(tokenHash, nowIso)
        .first<{ id: string; adminId: string }>();
    },
    /** Use the token, set the new password, end every session and clear every failure, in one batch. */
    async applyReset(
      tokenId: string,
      adminId: string,
      h: { hash: string; salt: string; iterations: number },
      nowIso: string,
    ): Promise<void> {
      await db.batch([
        db
          .prepare('UPDATE password_reset_tokens SET used_at = ? WHERE id = ? AND used_at IS NULL')
          .bind(nowIso, tokenId),
        db
          .prepare(
            'UPDATE admin_users SET password_hash = ?, password_salt = ?, iterations = ?, updated_at = ? WHERE id = ?',
          )
          .bind(h.hash, h.salt, h.iterations, nowIso, adminId),
        db.prepare('DELETE FROM sessions WHERE admin_id = ?').bind(adminId),
        db.prepare('DELETE FROM login_failures'),
      ]);
    },
    /** Set the new password and end every session except the one in use. */
    async applyChange(
      adminId: string,
      h: { hash: string; salt: string; iterations: number },
      keepSessionId: string,
      nowIso: string,
    ): Promise<void> {
      await db.batch([
        db
          .prepare(
            'UPDATE admin_users SET password_hash = ?, password_salt = ?, iterations = ?, updated_at = ? WHERE id = ?',
          )
          .bind(h.hash, h.salt, h.iterations, nowIso, adminId),
        db.prepare('DELETE FROM sessions WHERE admin_id = ? AND id <> ?').bind(adminId, keepSessionId),
      ]);
    },
  };
}
export type AuthRepository = ReturnType<typeof createAuthRepository>;
