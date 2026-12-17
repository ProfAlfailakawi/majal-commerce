import type { MajalDatabase } from './database';

/*
 * A widget key outlives the sign-in that made it, so ending a session early has to take its key away in the same step:
 * every removal of a session that is not plain expiry calls one of these (widget-reading.test.ts checks that it does).
 */

/** Password reset, role or status change, removal from a business, account deletion: every key of this person. */
export async function dropWidgetKeys(db: MajalDatabase, userId: string): Promise<void> {
  await db.prepare('DELETE FROM majal_widget_keys WHERE owner = ?').run(userId);
}

/** Sign-out: the key made in this session. `sessionHash` is the hex digest kept in `sessions.token_hash`. */
export async function dropSessionWidgetKeys(db: MajalDatabase, userId: string, sessionHash: string): Promise<void> {
  await db.prepare('DELETE FROM majal_widget_keys WHERE owner = ? AND scope LIKE ?').run(userId, `%"session":"${sessionHash}"%`);
}

/** The sessions kill switch. */
export async function dropAllWidgetKeys(db: MajalDatabase): Promise<void> {
  await db.prepare('DELETE FROM majal_widget_keys').run();
}
