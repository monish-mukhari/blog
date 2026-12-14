import type { Bindings } from '../env';
import { readUserId } from '../request-auth';
import { getDatabase } from '../db';
import { Hono } from 'hono';
import { sign } from 'hono/jwt';
import { signinInput, signupInput } from '@monish21/medium-common';
import { hashPassword, verifyPassword } from '../auth';

export const userRouter = new Hono<{ Bindings: Bindings }>();
const createToken = (id: string, secret: string, version: number) =>
  sign({ id, version, exp: Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 7 }, secret, 'HS256');

userRouter.post('/signup', async (context) => {
  const prisma = getDatabase(context);
  const body = await context.req.json();
  const parsed = signupInput.safeParse(body);
  if (!parsed.success)
    return context.json({ error: 'Enter a valid email and a password of at least 6 characters.' }, 400);
  const email = parsed.data.email.trim().toLowerCase();
  const name = parsed.data.name?.trim().slice(0, 80);
  let stage = 'account_lookup';
  try {
    const existing = await prisma.user.findFirst({
      where: { email: { equals: email, mode: 'insensitive' } },
      select: { id: true }
    });
    if (existing) return context.json({ error: 'An account with this email already exists.' }, 409);
    stage = 'password_hash';
    const password = await hashPassword(parsed.data.password);
    stage = 'account_create';
    const id = crypto.randomUUID();
    const usernameBase =
      (name || email.split('@')[0] || 'writer')
        .toLowerCase()
        .replace(/[^a-z0-9_]/g, '')
        .slice(0, 21) || 'writer';
    const username = `${usernameBase}_${id.replace(/-/g, '').slice(0, 8)}`;
    const user = await prisma.user.create({ data: { id, email, username, name, password } });
    stage = 'token_create';
    return context.text(await createToken(user.id, context.env.JWT_SECRET, user.sessionVersion));
  } catch (error) {
    const details =
      error instanceof Error
        ? { name: error.name, message: error.message, stack: error.stack }
        : { message: String(error) };
    console.error('signup_failed', { stage, ...details });
    throw error;
  }
});

userRouter.post('/signin', async (context) => {
  const prisma = getDatabase(context);
  const body = await context.req.json();
  const parsed = signinInput.safeParse(body);
  if (!parsed.success) return context.json({ error: 'Enter a valid email and password.' }, 400);
  const email = parsed.data.email.trim().toLowerCase();
  const user = await prisma.user.findFirst({ where: { email: { equals: email, mode: 'insensitive' } } });
  if (!user) return context.json({ error: 'The email or password is incorrect.' }, 403);
  const result = await verifyPassword(parsed.data.password, user.password);
  if (!result.valid) return context.json({ error: 'The email or password is incorrect.' }, 403);
  const data: { password?: string; email?: string } = {};
  if (result.needsUpgrade) data.password = await hashPassword(parsed.data.password);
  if (user.email !== email) data.email = email;
  if (Object.keys(data).length) {
    const updated = await prisma.user.updateMany({
      where: { id: user.id, sessionVersion: user.sessionVersion, password: user.password },
      data
    });
    if (!updated.count) return context.json({ error: 'Account changed. Please sign in again.' }, 409);
  }
  return context.text(await createToken(user.id, context.env.JWT_SECRET, user.sessionVersion));
});

const digest = async (value: string) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))), (n) =>
    n.toString(16).padStart(2, '0')
  ).join('');

userRouter.post('/forgot', async (c) => {
  const { RESET_WEBHOOK_URL: url, RESET_WEBHOOK_TOKEN: secret, FRONTEND_URL: origin } = c.env;
  if (!url?.startsWith('https://') || !secret || !origin)
    return c.json({ error: 'Email recovery is unavailable.' }, 503);
  const { email } = await c.req.json();
  if (typeof email !== 'string' || email.length > 254) return c.json({ error: 'Enter your email.' }, 400);
  const address = email.trim().toLowerCase();
  const token = crypto.randomUUID() + crypto.randomUUID();
  const hash = await digest(token);
  const db = getDatabase(c);
  const result = await db.user.updateMany({
    where: {
      email: address,
      OR: [{ resetExpires: null }, { resetExpires: { lt: new Date(Date.now() + 14 * 60000) } }]
    },
    data: { resetHash: hash, resetExpires: new Date(Date.now() + 15 * 60000) }
  });
  if (result.count) {
    const link = new URL('/recover', origin.split(',')[0]);
    link.hash = token;
    c.executionCtx.waitUntil(
      fetch(url, {
        method: 'POST',
        redirect: 'error',
        headers: { Authorization: 'Bearer ' + secret, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: address, link: link.href })
      })
        .then((response) => {
          if (!response.ok) console.error('reset_delivery_failed');
        })
        .catch(() => console.error('reset_delivery_failed'))
    );
  }
  return c.json({ ok: true });
});
userRouter.post('/reset', async (c) => {
  const { token, password } = await c.req.json();
  if (
    typeof token !== 'string' ||
    token.length !== 72 ||
    typeof password !== 'string' ||
    password.length < 10 ||
    password.length > 256
  )
    return c.json({ error: 'Check your recovery link and use at least 10 characters.' }, 400);
  const db = getDatabase(c);
  const resetHash = await digest(token);
  if (
    !(await db.user.findFirst({
      where: { resetHash, resetExpires: { gt: new Date() } },
      select: { id: true }
    }))
  )
    return c.json({ error: 'This recovery link is invalid or expired.' }, 400);
  const hash = await hashPassword(password);
  const result = await db.user.updateMany({
    where: { resetHash, resetExpires: { gt: new Date() } },
    data: { password: hash, sessionVersion: { increment: 1 }, resetHash: null, resetExpires: null }
  });
  return result.count ? c.json({ ok: true }) : c.json({ error: 'This link has expired.' }, 400);
});
userRouter.post('/revoke', async (c) => {
  const id = await readUserId(c.req.header('Authorization'), c.env.JWT_SECRET, c);
  if (!id) return c.json({ error: 'Sign in again.' }, 401);
  await getDatabase(c).user.update({
    where: { id },
    data: { sessionVersion: { increment: 1 }, resetHash: null, resetExpires: null }
  });
  return c.json({ ok: true });
});
