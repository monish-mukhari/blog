import { Hono } from 'hono';
import { progressInput, quizAttemptInput, readerNoteInput, seriesInput } from '@monish21/medium-common';
import { getDatabase } from '../db';
import { createStorySlug } from '../blog-utils';
import { readUserId } from '../request-auth';

type Env = {
  Bindings: { DATABASE_URL: string; JWT_SECRET: string };
  Variables: { userId: string | undefined };
};

export const learningRouter = new Hono<Env>();

learningRouter.use('/*', async (context, next) => {
  context.set(
    'userId',
    await readUserId(context.req.header('Authorization'), context.env.JWT_SECRET, context)
  );
  await next();
});

const requireUser = (userId: string | undefined) =>
  userId ? null : ({ error: 'Please sign in to use learning tools.' } as const);

learningRouter.get('/series/mine', async (context) => {
  const userId = context.get('userId');
  const error = requireUser(userId);
  if (error || !userId) return context.json(error!, 401);
  const series = await getDatabase(context).series.findMany({
    where: { ownerId: userId },
    orderBy: { updatedAt: 'desc' },
    include: { _count: { select: { posts: true } } }
  });
  return context.json({ series });
});

learningRouter.post('/series', async (context) => {
  const userId = context.get('userId');
  const error = requireUser(userId);
  if (error || !userId) return context.json(error!, 401);
  const parsed = seriesInput.safeParse(await context.req.json());
  if (!parsed.success) return context.json({ error: 'Provide a valid series title and description.' }, 400);
  const id = crypto.randomUUID();
  const series = await getDatabase(context).series.create({
    data: {
      id,
      ownerId: userId,
      title: parsed.data.title,
      description: parsed.data.description || null,
      slug: createStorySlug(parsed.data.title, id)
    }
  });
  return context.json({ series }, 201);
});

learningRouter.put('/series/:id', async (context) => {
  const userId = context.get('userId');
  const error = requireUser(userId);
  if (error || !userId) return context.json(error!, 401);
  const parsed = seriesInput.safeParse(await context.req.json());
  if (!parsed.success) return context.json({ error: 'Provide a valid series title and description.' }, 400);
  const result = await getDatabase(context).series.updateMany({
    where: { id: context.req.param('id'), ownerId: userId },
    data: { title: parsed.data.title, description: parsed.data.description || null }
  });
  if (!result.count) return context.json({ error: 'Series not found.' }, 404);
  return context.json({ updated: true });
});

learningRouter.delete('/series/:id', async (context) => {
  const userId = context.get('userId');
  const error = requireUser(userId);
  if (error || !userId) return context.json(error!, 401);
  const result = await getDatabase(context).series.deleteMany({
    where: { id: context.req.param('id'), ownerId: userId }
  });
  if (!result.count) return context.json({ error: 'Series not found.' }, 404);
  return context.body(null, 204);
});

learningRouter.put('/stories/:postId/progress', async (context) => {
  const userId = context.get('userId');
  const error = requireUser(userId);
  if (error || !userId) return context.json(error!, 401);
  const parsed = progressInput.safeParse(await context.req.json());
  if (!parsed.success) return context.json({ error: 'Progress must be between zero and one.' }, 400);
  const postId = context.req.param('postId');
  const prisma = getDatabase(context);
  const post = await prisma.post.findFirst({ where: { id: postId, published: true }, select: { id: true } });
  if (!post) return context.json({ error: 'Story not found.' }, 404);
  const value = parsed.data.progress;
  await prisma.$executeRaw`INSERT INTO "ReadingProgress" ("userId","postId","progress","updatedAt","completedAt")
 VALUES (${userId},${postId},${value},NOW(),CASE WHEN ${value} >= 0.95 THEN NOW() END)
 ON CONFLICT ("userId","postId") DO UPDATE SET "progress"=EXCLUDED."progress","updatedAt"=NOW(),
 "completedAt"=COALESCE("ReadingProgress"."completedAt",EXCLUDED."completedAt")
 WHERE "ReadingProgress"."progress"<EXCLUDED."progress"`;
  const progress = await prisma.readingProgress.findUnique({ where: { userId_postId: { userId, postId } } });
  return context.json({ progress });
});

learningRouter.get('/continue', async (context) => {
  const userId = context.get('userId');
  const error = requireUser(userId);
  if (error || !userId) return context.json(error!, 401);
  const items = await getDatabase(context).readingProgress.findMany({
    where: { userId, progress: { gt: 0, lt: 0.95 }, post: { published: true } },
    orderBy: { updatedAt: 'desc' },
    take: 12,
    select: {
      progress: true,
      updatedAt: true,
      post: {
        select: {
          id: true,
          slug: true,
          title: true,
          tags: true,
          excerpt: true,
          coverImageUrl: true,
          author: { select: { id: true, name: true, username: true } }
        }
      }
    }
  });
  return context.json({ items });
});

learningRouter.get('/stories/:postId/notes', async (context) => {
  const userId = context.get('userId');
  const error = requireUser(userId);
  if (error || !userId) return context.json(error!, 401);
  const notes = await getDatabase(context).readerNote.findMany({
    where: { userId, postId: context.req.param('postId') },
    orderBy: { createdAt: 'desc' }
  });
  return context.json({ notes });
});

learningRouter.post('/stories/:postId/notes', async (context) => {
  const userId = context.get('userId');
  const error = requireUser(userId);
  if (error || !userId) return context.json(error!, 401);
  const parsed = readerNoteInput.safeParse(await context.req.json());
  if (!parsed.success) return context.json({ error: 'Add a note of up to 2,000 characters.' }, 400);
  const postId = context.req.param('postId');
  const prisma = getDatabase(context);
  const post = await prisma.post.findFirst({ where: { id: postId, published: true }, select: { id: true } });
  if (!post) return context.json({ error: 'Story not found.' }, 404);
  const note = await prisma.readerNote.create({ data: { userId, postId, ...parsed.data } });
  return context.json({ note }, 201);
});

learningRouter.delete('/notes/:id', async (context) => {
  const userId = context.get('userId');
  const error = requireUser(userId);
  if (error || !userId) return context.json(error!, 401);
  const result = await getDatabase(context).readerNote.deleteMany({
    where: { id: context.req.param('id'), userId }
  });
  if (!result.count) return context.json({ error: 'Note not found.' }, 404);
  return context.body(null, 204);
});

learningRouter.post('/quiz/:questionId/attempt', async (context) => {
  const userId = context.get('userId');
  const error = requireUser(userId);
  if (error || !userId) return context.json(error!, 401);
  const parsed = quizAttemptInput.safeParse(await context.req.json());
  if (!parsed.success) return context.json({ error: 'Choose a valid answer.' }, 400);
  const prisma = getDatabase(context);
  const question = await prisma.quizQuestion.findFirst({
    where: { id: context.req.param('questionId'), archived: false, post: { published: true } }
  });
  if (!question || parsed.data.answer >= question.options.length)
    return context.json({ error: 'Question not found.' }, 404);
  const correct = parsed.data.answer === question.correctIndex;
  await prisma.quizAttempt.create({
    data: { userId, questionId: question.id, answer: parsed.data.answer, correct }
  });
  return context.json({ correct, correctIndex: question.correctIndex, explanation: question.explanation });
});

const storyFields = {
  id: true,
  title: true,
  slug: true,
  series: { select: { title: true, slug: true } }
} as const;
learningRouter.get('/library', async (c) => {
  const userId = c.get('userId');
  if (!userId) return c.json(requireUser(userId), 401);
  const db = getDatabase(c);
  const where = { userId, post: { published: true } };
  const [history, notes, saved] = await Promise.all([
    db.readingProgress.findMany({
      where,
      orderBy: { updatedAt: 'desc' },
      take: 100,
      select: { progress: true, post: { select: storyFields } }
    }),
    db.readerNote.findMany({
      where,
      orderBy: { updatedAt: 'desc' },
      take: 100,
      select: { id: true, note: true, quote: true, post: { select: storyFields } }
    }),
    db.bookmark.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 100,
      select: { post: { select: storyFields } }
    })
  ]);
  return c.json({ history, notes, saved });
});
learningRouter.get('/paths/:slug', async (c) => {
  const userId = c.get('userId');
  const series = await getDatabase(c).series.findFirst({
    where: { slug: c.req.param('slug'), posts: { some: { published: true } } },
    select: {
      title: true,
      description: true,
      posts: {
        where: { published: true },
        orderBy: [{ seriesOrder: 'asc' }, { publishedAt: 'asc' }, { id: 'asc' }],
        select: {
          ...storyFields,
          readingProgress: userId ? { where: { userId }, select: { progress: true } } : false
        }
      }
    }
  });
  if (!series) return c.json({ error: 'Series unavailable.' }, 404);
  return c.json({
    ...series,
    posts: series.posts.map(({ readingProgress, ...p }) => ({
      ...p,
      progress: readingProgress?.[0]?.progress || 0
    }))
  });
});
learningRouter.get('/analytics', async (c) => {
  const authorId = c.get('userId');
  if (!authorId) return c.json(requireUser(authorId), 401);
  const db = getDatabase(c);
  const posts = await db.post.findMany({
    where: { authorId, published: true },
    take: 100,
    orderBy: { publishedAt: 'desc' },
    select: {
      ...storyFields,
      _count: {
        select: { bookmarks: true, claps: true, readingProgress: { where: { userId: { not: authorId } } } }
      }
    }
  });
  const completed = await db.readingProgress.groupBy({
    by: ['postId'],
    where: { postId: { in: posts.map((p) => p.id) }, userId: { not: authorId }, completedAt: { not: null } },
    _count: true
  });
  return c.json({
    items: posts.map(({ _count, ...post }) => ({
      ...post,
      ..._count,
      completed: completed.find((x) => x.postId === post.id)?._count || 0
    }))
  });
});
