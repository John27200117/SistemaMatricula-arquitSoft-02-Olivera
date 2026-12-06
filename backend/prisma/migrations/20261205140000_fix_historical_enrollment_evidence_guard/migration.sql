BEGIN;

-- Historical legacy documents keep evidence_type_code NULL. Their verified
-- alternative is recorded in the append-only historical review and authorized
-- by the exact compatibility row for the historical requirement set.
CREATE OR REPLACE FUNCTION public.validate_enrollment_disability_assessment()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_result TEXT;
  v_document_id UUID;
  v_item_id UUID;
  v_requirement_set_id UUID;
  v_document_is_valid BOOLEAN;
  v_scope TEXT;
  v_policy_enabled BOOLEAN;
BEGIN
  -- Serialize enrollment snapshots with policy activation, including direct
  -- database writes that do not pass through the application use cases.
  PERFORM 1 FROM "ACADEMIC_PERIOD" WHERE "id" = NEW."period_id" FOR UPDATE;
  IF NEW."disability_priority_eligible" IS NULL THEN
    SELECT COALESCE(policy."enabled", FALSE) INTO v_policy_enabled
    FROM "ACADEMIC_PERIOD" p
    LEFT JOIN "DISABILITY_PRIORITY_POLICY" policy ON policy."period_id" = p."id"
    WHERE p."id" = NEW."period_id";
    IF COALESCE(v_policy_enabled, FALSE) THEN
      RAISE EXCEPTION 'A disability classification is required after the classroom limit is activated.' USING ERRCODE = '23514';
    END IF;
    IF TG_OP = 'UPDATE' AND OLD."disability_priority_eligible" IS NOT NULL THEN
      RAISE EXCEPTION 'Classified disability status cannot be cleared.' USING ERRCODE = '55000';
    END IF;
    RETURN NEW;
  END IF;

  SELECT a."result", a."evidence_document_id", a."requirement_set_item_id",
         a."requirement_set_id", a."classification_scope"
    INTO v_result, v_document_id, v_item_id, v_requirement_set_id, v_scope
  FROM "ENROLLMENT_REQUEST_ASSESSMENT" a
  WHERE a."request_id" = NEW."request_id"
    AND a."assessment_type" = 'PRIORITY'
    AND a."criterion_code" = 'DISABILITY'
  ORDER BY a."assessment_sequence" DESC
  LIMIT 1;

  IF NOT FOUND OR v_result IS DISTINCT FROM (CASE WHEN NEW."disability_priority_eligible" THEN 'CONFIRMED' ELSE 'NOT_CONFIRMED' END) THEN
    RAISE EXCEPTION 'Enrollment disability status must match the latest administrative assessment.' USING ERRCODE = '23514';
  END IF;

  IF NEW."disability_priority_eligible" THEN
    IF v_scope = 'HISTORICAL_DISABILITY' THEN
      SELECT EXISTS (
        SELECT 1
        FROM "REQUEST_DOCUMENT" d
        JOIN "REQUIREMENT_SET_ITEM" i
          ON i."id" = d."requirement_set_item_id"
         AND i."requirement_set_id" = d."requirement_set_id"
        JOIN LATERAL (
          SELECT h."decision", h."evidence_type_code"
          FROM "HISTORICAL_DOCUMENT_EVIDENCE_REVIEW" h
          WHERE h."request_document_id" = d."id"
          ORDER BY h."created_at" DESC, h."id" DESC
          LIMIT 1
        ) latest ON TRUE
        JOIN "HISTORICAL_REQUIREMENT_EVIDENCE_COMPATIBILITY" compatibility
          ON compatibility."requirement_set_item_id" = d."requirement_set_item_id"
         AND compatibility."requirement_set_id" = d."requirement_set_id"
         AND compatibility."evidence_type_code" = latest."evidence_type_code"
        WHERE d."id" = v_document_id
          AND d."request_id" = NEW."request_id"
          AND d."requirement_set_id" = v_requirement_set_id
          AND d."evidence_type_code" IS NULL
          AND i."code" = 'DISABILITY_EVIDENCE'
          AND d."confirmed_at" IS NOT NULL
          AND d."availability_status" = 'AVAILABLE'
          AND latest."decision" = 'APPROVED'
          AND NOT EXISTS (
            SELECT 1 FROM "REQUEST_DOCUMENT" later WHERE later."supersedes_document_id" = d."id"
          )
      ) INTO v_document_is_valid;
    ELSE
      SELECT EXISTS (
        SELECT 1
        FROM "REQUEST_DOCUMENT" d
        JOIN "REQUIREMENT_SET_ITEM" i
          ON i."id" = d."requirement_set_item_id"
         AND i."requirement_set_id" = d."requirement_set_id"
        JOIN LATERAL (
          SELECT dr."decision"
          FROM "REQUEST_DOCUMENT_REVIEW" dr
          WHERE dr."request_document_id" = d."id"
          ORDER BY dr."created_at" DESC, dr."id" DESC
          LIMIT 1
        ) latest ON TRUE
        WHERE d."id" = v_document_id
          AND d."request_id" = NEW."request_id"
          AND d."requirement_set_item_id" = v_item_id
          AND i."code" = 'DISABILITY_EVIDENCE'
          AND d."confirmed_at" IS NOT NULL
          AND d."availability_status" = 'AVAILABLE'
          AND NOT EXISTS (
            SELECT 1 FROM "REQUEST_DOCUMENT" later WHERE later."supersedes_document_id" = d."id"
          )
          AND latest."decision" = 'APPROVED'
      ) INTO v_document_is_valid;
    END IF;

    IF NOT COALESCE(v_document_is_valid, FALSE) THEN
      RAISE EXCEPTION 'Confirmed disability priority requires an approved current evidence document.' USING ERRCODE = '23514';
    END IF;
  END IF;

  IF TG_OP = 'UPDATE' AND NEW."disability_priority_eligible" IS DISTINCT FROM OLD."disability_priority_eligible" THEN
    IF OLD."disability_priority_eligible" IS NOT NULL OR v_scope <> 'HISTORICAL_DISABILITY'
       OR NOT EXISTS (
         SELECT 1 FROM "ENROLLMENT_REQUEST" r
         JOIN "ACADEMIC_PERIOD" p ON p."id" = r."period_id"
         WHERE r."id" = NEW."request_id" AND r."status" = 'APROBADA' AND p."academic_year" = 2027
       ) THEN
      RAISE EXCEPTION 'Only a null historical disability status may be classified once.' USING ERRCODE = '55000';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

COMMIT;
