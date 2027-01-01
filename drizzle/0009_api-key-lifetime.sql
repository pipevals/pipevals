-- The default lifetime of an API key was 90 days in milliseconds, and the
-- library counts seconds, so keys were made to last 246 years. They get 90
-- days from now. Nobody can ask for more than 365 days, so a later end can
-- only come from that default.
UPDATE "apikey"
SET "expires_at" = (now() AT TIME ZONE 'utc') + interval '90 days'
WHERE "expires_at" > "created_at" + interval '366 days';
