BEGIN;
-- Enforce identity uniqueness using the approved normalization rule.
-- BTRIM removes outer spaces only; internal spaces and punctuation remain.
-- Rows without a usable document type or number are intentionally excluded.
CREATE UNIQUE INDEX "student_document_identity_normalized_uq"
ON "STUDENT" (
    UPPER(BTRIM("document_type")),
    UPPER(BTRIM("document_number"))
)
WHERE "document_type" IS NOT NULL
  AND BTRIM("document_type") <> ''
  AND "document_number" IS NOT NULL
  AND BTRIM("document_number") <> '';
COMMIT;
