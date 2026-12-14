import { getDatabase } from './db';
import { verify } from 'hono/jwt';

export const readUserId = async (
  authorization: string | undefined,
  secret: string,
  context: { env: { DATABASE_URL: string } }
) => {
  const token = authorization?.startsWith('Bearer ') ? authorization.slice(7) : '';
  if (!token) return undefined;
  try {
    const payload = await verify(token, secret, 'HS256');
    // Existing signed tokens predate session versions. The first revocation invalidates them.
    const version = payload.version ?? 0;
    if (typeof payload.id !== 'string' || typeof version !== 'number') return;
    return getDatabase(context)
      .user.findUnique({ where: { id: payload.id }, select: { sessionVersion: true } })
      .then((user) => (user?.sessionVersion === version ? String(payload.id) : undefined));
  } catch {
    return undefined;
  }
};
