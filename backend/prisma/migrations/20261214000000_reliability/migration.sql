ALTER TABLE "User" ADD COLUMN "sessionVersion" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "resetHash" TEXT, ADD COLUMN "resetExpires" TIMESTAMP(3);
CREATE UNIQUE INDEX "User_resetHash_key" ON "User"("resetHash");
ALTER TABLE "QuizQuestion" ADD COLUMN "archived" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "PostRevision" ADD COLUMN "quiz" JSONB;
CREATE INDEX "Post_published_publishedAt_id_idx" ON "Post"("published", "publishedAt", "id");
