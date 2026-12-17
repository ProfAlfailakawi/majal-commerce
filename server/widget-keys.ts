import type { MajalDatabase } from './database';

/*
 * A widget key outlives the sign-in that made it, so ending a session early has to take its key away in the same step:
 * every removal of a session that is not plain expiry calls one of these (widget-reading.test.ts checks that it does).
 * Order matters: delete the session first, then the keys. Enrolment holds its session row locked while it writes a key, so
 * the session's deletion waits for it and the key's deletion then sees the key.
 */

/** Password reset, role or status change, removal from a business, account deletion: every key of this person. */
export async function dropWidgetKeys(db: MajalDatabase, userId: string): Promise<void> {
  await db.prepare('DELETE FROM majal_widget_keys WHERE owner = ?').run(userId);
}

/** Sign-out: the key made in this session, even when the session row is already gone. `sessionHash` is `sessions.token_hash` (hex). */
export async function dropSessionWidgetKeys(db: MajalDatabase, sessionHash: string): Promise<void> {
  await db.prepare('DELETE FROM majal_widget_keys WHERE scope LIKE ?').run(`%"session":"${sessionHash}"%`);
}

/** The sessions kill switch. */
export async function dropAllWidgetKeys(db: MajalDatabase): Promise<void> {
  await db.prepare('DELETE FROM majal_widget_keys').run();
}
