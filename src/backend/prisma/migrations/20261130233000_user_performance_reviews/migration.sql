ALTER TABLE "Player" ADD COLUMN "performanceReviewPoorStreak" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Player" ADD COLUMN "performanceReviewLastScore" REAL;
ALTER TABLE "Player" ADD COLUMN "performanceReviewLastAt" DATETIME;
