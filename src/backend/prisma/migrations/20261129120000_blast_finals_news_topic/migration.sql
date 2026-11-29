UPDATE "NewsItem"
SET "topic" = 'COMPETITIONS'
WHERE "eventKey" LIKE 'auto-news:blast-finals-daily:%'
  AND "topic" = 'MATCHES';
