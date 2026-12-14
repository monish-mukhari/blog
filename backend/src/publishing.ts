import type { Database } from './db';
import type { Prisma } from './generated/prisma/client';
import { createStorySlug } from './blog-utils';
type Tx = Prisma.TransactionClient;
export type Question = {
  question: string;
  options: string[];
  correctIndex: number;
  explanation?: string | null;
};
const fields = { question: true, options: true, correctIndex: true, explanation: true } as const;
export const canPublish = (story: { title: string; content: string }) =>
  story.title.trim().length >= 3 && story.content.trim().length >= 20;

export async function replaceQuiz(tx: Tx, postId: string, questions?: Question[]) {
  if (!questions) return;
  const old = await tx.quizQuestion.findMany({
    where: { postId, archived: false },
    select: { ...fields, id: true, position: true }
  });
  const added = [];
  for (const [position, q] of questions.entries()) {
    const i = old.findIndex(
      (item) =>
        item.question === q.question &&
        item.correctIndex === q.correctIndex &&
        JSON.stringify(item.options) === JSON.stringify(q.options)
    );
    if (i < 0) {
      added.push({
        postId,
        position,
        question: q.question,
        options: q.options,
        correctIndex: q.correctIndex,
        explanation: q.explanation || null
      });
      continue;
    }
    const [item] = old.splice(i, 1);
    if (item.position !== position || item.explanation !== (q.explanation || null))
      await tx.quizQuestion.update({
        where: { id: item.id },
        data: { position, explanation: q.explanation || null }
      });
  }
  if (old.length) {
    const where = { id: { in: old.map((q) => q.id) } };
    await tx.quizQuestion.updateMany({ where, data: { archived: true } });
    await tx.quizQuestion.deleteMany({ where: { ...where, attempts: { none: {} } } });
  }
  if (added.length) await tx.quizQuestion.createMany({ data: added });
}

const revisionData = (post: {
  title: string;
  content: string;
  contentFormat: string;
  excerpt: string | null;
  tags: string[];
  coverImageUrl: string | null;
  coverImageAlt: string | null;
  learningOutcomes: string[];
  prerequisites: string[];
  difficulty: string | null;
  references: string[];
  lastReviewedAt: Date | null;
  seriesId: string | null;
  seriesOrder: number | null;
}) => ({
  title: post.title,
  content: post.content,
  contentFormat: post.contentFormat,
  excerpt: post.excerpt,
  tags: post.tags,
  coverImageUrl: post.coverImageUrl,
  coverImageAlt: post.coverImageAlt,
  learningOutcomes: post.learningOutcomes,
  prerequisites: post.prerequisites,
  difficulty: post.difficulty,
  references: post.references,
  lastReviewedAt: post.lastReviewedAt,
  seriesId: post.seriesId,
  seriesOrder: post.seriesOrder
});

export const saveRevision = async (prisma: Tx, post: Parameters<typeof revisionData>[0] & { id: string }) =>
  prisma.postRevision.create({
    data: {
      postId: post.id,
      ...revisionData(post),
      quiz: await prisma.quizQuestion.findMany({
        where: { postId: post.id, archived: false },
        orderBy: { position: 'asc' },
        select: fields
      })
    }
  });

export const publishDraft = async (
  db: Database,
  draftId: string,
  authorId: string,
  due = false,
  version?: Date
) =>
  db.$transaction(
    async (prisma) => {
      const where = {
        id: draftId,
        authorId,
        published: false,
        ...(due ? { scheduledAt: { lte: new Date() } } : {}),
        updatedAt: version
      };
      const claim = await prisma.post.updateMany({ where, data: { scheduledAt: null } });
      if (!claim.count) return null;
      const draft = await prisma.post.findFirst({
        where: { id: draftId, authorId, published: false },
        include: { sourcePost: true }
      });
      if (!draft) return null;
      if (!canPublish(draft)) {
        if (due)
          await prisma.notification.create({
            data: {
              recipientId: authorId,
              type: 'schedule_failed',
              message:
                'Scheduled publication paused. Complete the title and body in My Stories, then schedule again.'
            }
          });
        return null;
      }

      const now = new Date();
      if (draft.sourcePost) {
        const questions = await prisma.quizQuestion.findMany({
          where: { postId: draft.id, archived: false },
          orderBy: { position: 'asc' }
        });
        await saveRevision(prisma, draft.sourcePost);
        const source = await prisma.post.update({
          where: { id: draft.sourcePost.id },
          data: {
            title: draft.title.trim(),
            content: draft.content.trim(),
            contentFormat: draft.contentFormat,
            excerpt: draft.excerpt,
            tags: draft.tags,
            coverImageUrl: draft.coverImageUrl,
            coverImageAlt: draft.coverImageAlt,
            learningOutcomes: draft.learningOutcomes,
            prerequisites: draft.prerequisites,
            difficulty: draft.difficulty,
            references: draft.references,
            lastReviewedAt: draft.lastReviewedAt,
            seriesId: draft.seriesId,
            seriesOrder: draft.seriesOrder,
            published: true,
            publishedAt: draft.sourcePost.publishedAt || now,
            scheduledAt: null
          },
          select: { id: true, slug: true }
        });
        await replaceQuiz(prisma, source.id, questions);
        await prisma.post.delete({ where: { id: draft.id } });
        return source;
      }

      return prisma.post.update({
        where: { id: draft.id },
        data: {
          slug: draft.slug.startsWith('draft-') ? createStorySlug(draft.title, draft.id) : draft.slug,
          published: true,
          publishedAt: now,
          scheduledAt: null
        },
        select: { id: true, slug: true }
      });
    },
    { timeout: 15000 }
  );

export const publishDueStories = async (prisma: Database) => {
  const due = await prisma.post.findMany({
    where: { published: false, scheduledAt: { lte: new Date() } },
    select: { id: true, authorId: true }
  });

  let published = 0;
  for (const post of due) if (await publishDraft(prisma, post.id, post.authorId, true)) published++;
  return published;
};
