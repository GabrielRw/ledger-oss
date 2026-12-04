-- A project starts no later than its first expense too (backdateProjectStarts): money spent before
-- the first sale belongs in the split. Moves existing projects back once; writes keep it so after.
UPDATE "project" AS p SET "start_date" = f.first_day
FROM (
  SELECT "project_id", MIN("date") AS first_day FROM "expense" WHERE "project_id" IS NOT NULL GROUP BY "project_id"
) AS f
WHERE f."project_id" = p."id" AND p."start_date" > f.first_day;
