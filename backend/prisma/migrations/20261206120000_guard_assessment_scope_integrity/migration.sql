BEGIN;

-- Re-parenthesize the assessment check so its scope predicates apply to every
-- assessment-type branch. The existing migration-8 constraint admitted
-- arbitrary scopes for applicability/completeness due AND/OR precedence.
ALTER TABLE "ENROLLMENT_REQUEST_ASSESSMENT"
  DROP CONSTRAINT "enrollment_request_assessment_values_check";

ALTER TABLE "ENROLLMENT_REQUEST_ASSESSMENT"
  ADD CONSTRAINT "enrollment_request_assessment_values_check" CHECK (
    "classification_scope" IN ('REQUEST', 'HISTORICAL_DISABILITY')
    AND (
      (
        "assessment_type" = 'PRIORITY'
        AND "criterion_code" IN ('DISABILITY', 'SIBLING_CONTINUES_2027', 'PASITOS_DE_JESUS', 'RESIDENCE_NEARBY_DNI')
        AND "result" IN ('CONFIRMED', 'NOT_CONFIRMED', 'UNVERIFIED')
        AND (
          ("criterion_code" = 'DISABILITY' AND "result" = 'CONFIRMED'
            AND "evidence_document_id" IS NOT NULL
            AND ("classification_scope" = 'HISTORICAL_DISABILITY' OR "requirement_set_item_id" IS NOT NULL))
          OR ("criterion_code" = 'DISABILITY' AND "result" <> 'CONFIRMED'
            AND "requirement_set_item_id" IS NULL AND "evidence_document_id" IS NULL)
          OR ("criterion_code" <> 'DISABILITY' AND "requirement_set_item_id" IS NULL)
        )
      )
      OR (
        "assessment_type" = 'REQUIREMENT_APPLICABILITY'
        AND "criterion_code" = 'ITEM_APPLICABILITY'
        AND "result" IN ('APPLIES', 'NOT_APPLICABLE', 'UNVERIFIED')
        AND "requirement_set_item_id" IS NOT NULL
      )
      OR (
        "assessment_type" = 'REQUIREMENT_COMPLETENESS'
        AND "criterion_code" IN ('EVIDENCE_COMPLETE', 'FOREIGN_IDENTITY', 'FOREIGN_AGE')
        AND "result" IN ('COMPLETE', 'INCOMPLETE', 'UNVERIFIED')
        AND "requirement_set_item_id" IS NOT NULL
        AND (
          ("criterion_code" = 'EVIDENCE_COMPLETE' AND "evidence_document_id" IS NULL)
          OR ("criterion_code" IN ('FOREIGN_IDENTITY', 'FOREIGN_AGE')
            AND "result" <> 'COMPLETE' AND "evidence_document_id" IS NULL)
          OR ("criterion_code" IN ('FOREIGN_IDENTITY', 'FOREIGN_AGE')
            AND "result" = 'COMPLETE' AND "evidence_document_id" IS NOT NULL)
        )
      )
      OR (
        "assessment_type" = 'TRANSFER_ELIGIBILITY'
        AND "criterion_code" IN ('PREVIOUS_GRADE_APPROVED', 'NO_COURSES_PENDING')
        AND "result" IN ('CONFIRMED', 'NOT_CONFIRMED', 'UNVERIFIED')
        AND "requirement_set_item_id" IS NULL
      )
    )
    AND (
      "classification_scope" = 'REQUEST'
      OR (
        "classification_scope" = 'HISTORICAL_DISABILITY'
        AND "assessment_type" = 'PRIORITY'
        AND "criterion_code" = 'DISABILITY'
        AND "result" IN ('CONFIRMED', 'NOT_CONFIRMED')
      )
    )
  );

-- Keep an explicit trigger-level scope gate in addition to the CHECK. The
-- historical-specific request/enrollment/evidence checks remain in the
-- existing assessment reviewer trigger from migration 11.
CREATE FUNCTION public.guard_enrollment_request_assessment_scope()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."classification_scope" = 'REQUEST' THEN
    RETURN NEW;
  END IF;

  IF NEW."classification_scope" = 'HISTORICAL_DISABILITY'
     AND NEW."assessment_type" = 'PRIORITY'
     AND NEW."criterion_code" = 'DISABILITY'
     AND NEW."result" IN ('CONFIRMED', 'NOT_CONFIRMED') THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Assessment classification scope is not valid for this assessment.'
    USING ERRCODE = '23514';
END;
$$;

CREATE TRIGGER "enrollment_request_assessment_scope_guard"
BEFORE INSERT ON "ENROLLMENT_REQUEST_ASSESSMENT"
FOR EACH ROW EXECUTE FUNCTION public.guard_enrollment_request_assessment_scope();

COMMIT;
