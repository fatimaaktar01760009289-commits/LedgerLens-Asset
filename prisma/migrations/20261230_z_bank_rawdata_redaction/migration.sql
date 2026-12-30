-- Older releases stored the complete bank CSV row in rawData.
-- Canonical transaction fields are already stored in dedicated columns.
-- Remove arbitrary source columns (which may contain account/customer data)
-- while retaining a transparent marker that the row had legacy raw payload.
UPDATE "BankTransaction"
SET "rawData" = jsonb_build_object('source', 'LEGACY_RAW_DATA_REDACTED')
WHERE "rawData" IS NOT NULL;
