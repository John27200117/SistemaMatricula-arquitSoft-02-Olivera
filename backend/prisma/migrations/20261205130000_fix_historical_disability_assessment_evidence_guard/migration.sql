BEGIN;

-- Historical evidence is reviewed in HISTORICAL_DOCUMENT_EVIDENCE_REVIEW,
-- because legacy documents intentionally retain evidence_type_code = NULL.
-- Keep the assessment guard aligned with the application and the later
-- historical-evidence trigger without weakening any validation.
CREATE OR REPLACE FUNCTION public.validate_enrollment_request_assessment_reviewer()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_item_code TEXT;
  v_valid_document BOOLEAN;
  v_request_status TEXT;
  v_period_id UUID;
BEGIN
  IF NEW."classification_scope" = 'HISTORICAL_DISABILITY' THEN
    SELECT e."period_id" INTO v_period_id FROM "ENROLLMENT" e WHERE e."request_id" = NEW."request_id";
    IF v_period_id IS NULL THEN
      RAISE EXCEPTION 'Historical disability classification requires an existing enrollment.' USING ERRCODE = '23514';
    END IF;
    -- Preserve the established period -> enrollment -> request lock order.
    PERFORM 1 FROM "ACADEMIC_PERIOD" WHERE "id" = v_period_id FOR UPDATE;
    PERFORM 1 FROM "ENROLLMENT" WHERE "request_id" = NEW."request_id" FOR UPDATE;
    SELECT "status" INTO v_request_status
    FROM "ENROLLMENT_REQUEST" WHERE "id" = NEW."request_id" FOR UPDATE;
    IF NEW."assessment_type" <> 'PRIORITY' OR NEW."criterion_code" <> 'DISABILITY'
       OR NEW."result" NOT IN ('CONFIRMED', 'NOT_CONFIRMED') OR v_request_status <> 'APROBADA'
       OR EXISTS (
         SELECT 1 FROM "ENROLLMENT_REQUEST_ASSESSMENT" existing_assessment
         WHERE existing_assessment."request_id" = NEW."request_id"
           AND existing_assessment."classification_scope" = 'HISTORICAL_DISABILITY'
       )
       OR NOT EXISTS (
         SELECT 1 FROM "ENROLLMENT" e
         JOIN "ACADEMIC_PERIOD" p ON p."id" = e."period_id"
         WHERE e."request_id" = NEW."request_id"
           AND e."disability_priority_eligible" IS NULL
           AND p."academic_year" = 2027
       ) THEN
      RAISE EXCEPTION 'Historical disability classification is not valid for this enrollment.' USING ERRCODE = '23514';
    END IF;
  ELSE
    SELECT "status" INTO v_request_status
    FROM "ENROLLMENT_REQUEST" WHERE "id" = NEW."request_id" FOR UPDATE;
    IF v_request_status IN ('APROBADA', 'RECHAZADA') THEN
      RAISE EXCEPTION 'Resolved enrollment requests cannot receive new assessments.' USING ERRCODE = '55000';
    END IF;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM "USER_ROLE" ur JOIN "ROLE" r ON r."id" = ur."role_id"
    WHERE ur."user_id" = NEW."reviewer_user_id" AND r."code" = 'ADMINISTRADOR'
  ) THEN
    RAISE EXCEPTION 'Assessment reviewer must have the ADMINISTRADOR role.' USING ERRCODE = '42501';
  END IF;

  IF NEW."assessment_type" = 'REQUIREMENT_COMPLETENESS'
     AND NEW."criterion_code" IN ('FOREIGN_IDENTITY', 'FOREIGN_AGE') THEN
    SELECT "code" INTO v_item_code FROM "REQUIREMENT_SET_ITEM"
    WHERE "id" = NEW."requirement_set_item_id" AND "requirement_set_id" = NEW."requirement_set_id";
    IF v_item_code IS DISTINCT FROM 'FOREIGN_DOCUMENTS' THEN
      RAISE EXCEPTION 'Foreign identity and age checks require the configured FOREIGN_DOCUMENTS item.' USING ERRCODE = '23514';
    END IF;
    IF NEW."result" = 'COMPLETE' THEN
      SELECT EXISTS (
        SELECT 1 FROM "REQUEST_DOCUMENT" d
        JOIN LATERAL (
          SELECT dr."decision" FROM "REQUEST_DOCUMENT_REVIEW" dr
          WHERE dr."request_document_id" = d."id"
          ORDER BY dr."created_at" DESC, dr."id" DESC LIMIT 1
        ) latest ON TRUE
        WHERE d."id" = NEW."evidence_document_id"
          AND d."request_id" = NEW."request_id"
          AND d."requirement_set_id" = NEW."requirement_set_id"
          AND d."requirement_set_item_id" = NEW."requirement_set_item_id"
          AND d."confirmed_at" IS NOT NULL
          AND d."availability_status" = 'AVAILABLE'
          AND NOT EXISTS (SELECT 1 FROM "REQUEST_DOCUMENT" later WHERE later."supersedes_document_id" = d."id")
          AND latest."decision" = 'APPROVED'
      ) INTO v_valid_document;
      IF NOT COALESCE(v_valid_document, FALSE) THEN
        RAISE EXCEPTION 'Foreign identity/age evidence must be a current approved document.' USING ERRCODE = '23514';
      END IF;
    END IF;
  END IF;

  IF NEW."classification_scope" = 'HISTORICAL_DISABILITY' AND NEW."result" = 'CONFIRMED' THEN
    SELECT EXISTS (
      SELECT 1 FROM "REQUEST_DOCUMENT" d
      JOIN "REQUIREMENT_SET_ITEM" i
        ON i."id" = d."requirement_set_item_id"
       AND i."requirement_set_id" = d."requirement_set_id"
      JOIN LATERAL (
        SELECT h."decision", h."evidence_type_code"
        FROM "HISTORICAL_DOCUMENT_EVIDENCE_REVIEW" h
        WHERE h."request_document_id" = d."id"
        ORDER BY h."created_at" DESC, h."id" DESC LIMIT 1
      ) latest ON TRUE
      JOIN "HISTORICAL_REQUIREMENT_EVIDENCE_COMPATIBILITY" compatibility
        ON compatibility."requirement_set_item_id" = d."requirement_set_item_id"
       AND compatibility."requirement_set_id" = d."requirement_set_id"
       AND compatibility."evidence_type_code" = latest."evidence_type_code"
      WHERE d."id" = NEW."evidence_document_id"
        AND d."request_id" = NEW."request_id"
        AND d."requirement_set_id" = NEW."requirement_set_id"
        AND i."code" = 'DISABILITY_EVIDENCE'
        AND d."evidence_type_code" IS NULL
        AND d."confirmed_at" IS NOT NULL
        AND d."availability_status" = 'AVAILABLE'
        AND NOT EXISTS (SELECT 1 FROM "REQUEST_DOCUMENT" later WHERE later."supersedes_document_id" = d."id")
        AND latest."decision" = 'APPROVED'
    ) INTO v_valid_document;
    IF NOT COALESCE(v_valid_document, FALSE) THEN
      RAISE EXCEPTION 'Historical disability confirmation requires a current approved document.' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

COMMIT;
