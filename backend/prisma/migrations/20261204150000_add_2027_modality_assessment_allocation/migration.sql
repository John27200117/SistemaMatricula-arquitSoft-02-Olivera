BEGIN;

-- Fail closed when existing request data cannot be mapped without guessing.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "ENROLLMENT_REQUEST"
    WHERE "request_kind" IS NOT NULL
      AND "request_kind" NOT IN ('NEW_STUDENT', 'RATIFICATION', 'TRANSFER')
  ) THEN
    RAISE EXCEPTION 'Unsupported historical request_kind values require manual review.';
  END IF;

  IF EXISTS (SELECT 1 FROM "ENROLLMENT_REQUEST" WHERE "request_kind" = 'TRANSFER') THEN
    RAISE EXCEPTION 'Existing TRANSFER requests need institution-of-origin data before migration.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "ENROLLMENT_REQUEST" r
    JOIN "VACANCY" preferred
      ON preferred."id" = r."vacancy_id" AND preferred."period_id" = r."period_id"
    JOIN "ENROLLMENT" e ON e."request_id" = r."id"
    JOIN "VACANCY" assigned
      ON assigned."id" = e."vacancy_id" AND assigned."period_id" = e."period_id"
    WHERE preferred."grade_id" <> assigned."grade_id"
       OR preferred."period_id" <> assigned."period_id"
  ) THEN
    RAISE EXCEPTION 'Existing enrollment preference and assignment have inconsistent period or grade.';
  END IF;
END $$;

ALTER TABLE "ENROLLMENT_REQUEST"
  ADD COLUMN "grade_id" UUID,
  ADD COLUMN "transfer_origin_institution" TEXT;

ALTER TABLE "ENROLLMENT"
  ADD COLUMN "grade_id" UUID,
  ADD COLUMN "disability_priority_eligible" BOOLEAN;

UPDATE "ENROLLMENT_REQUEST" r
SET "grade_id" = v."grade_id"
FROM "VACANCY" v
WHERE v."id" = r."vacancy_id" AND v."period_id" = r."period_id";

UPDATE "ENROLLMENT" e
SET "grade_id" = r."grade_id"
FROM "ENROLLMENT_REQUEST" r
WHERE r."id" = e."request_id"
  AND r."student_id" = e."student_id"
  AND r."period_id" = e."period_id";

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "ENROLLMENT_REQUEST" WHERE "grade_id" IS NULL)
     OR EXISTS (SELECT 1 FROM "ENROLLMENT" WHERE "grade_id" IS NULL) THEN
    RAISE EXCEPTION 'Could not backfill grade_id for every historical request and enrollment.';
  END IF;
END $$;

ALTER TABLE "ENROLLMENT_REQUEST"
  ALTER COLUMN "grade_id" SET NOT NULL,
  ADD CONSTRAINT "enrollment_request_grade_fk"
    FOREIGN KEY ("grade_id") REFERENCES "GRADE" ("id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "enrollment_request_kind_check"
    CHECK ("request_kind" IS NULL OR "request_kind" IN ('NEW_STUDENT', 'RATIFICATION', 'TRANSFER')),
  ADD CONSTRAINT "enrollment_request_transfer_origin_check"
    CHECK (
      ("request_kind" = 'TRANSFER' AND NULLIF(BTRIM("transfer_origin_institution"), '') IS NOT NULL)
      OR ("request_kind" IS DISTINCT FROM 'TRANSFER' AND "transfer_origin_institution" IS NULL)
    );

ALTER TABLE "ENROLLMENT"
  ALTER COLUMN "grade_id" SET NOT NULL,
  ADD CONSTRAINT "enrollment_grade_fk"
    FOREIGN KEY ("grade_id") REFERENCES "GRADE" ("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE UNIQUE INDEX "vacancy_id_period_grade_uq"
  ON "VACANCY" ("id", "period_id", "grade_id");

CREATE UNIQUE INDEX "enrollment_request_id_student_period_grade_uq"
  ON "ENROLLMENT_REQUEST" ("id", "student_id", "period_id", "grade_id");

CREATE UNIQUE INDEX "enrollment_request_student_period_grade_uq"
  ON "ENROLLMENT" ("request_id", "student_id", "period_id", "grade_id");

ALTER TABLE "ENROLLMENT_REQUEST"
  DROP CONSTRAINT "enrollment_request_vacancy_period_fk",
  ADD CONSTRAINT "enrollment_request_vacancy_period_grade_fk"
    FOREIGN KEY ("vacancy_id", "period_id", "grade_id")
    REFERENCES "VACANCY" ("id", "period_id", "grade_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ENROLLMENT"
  DROP CONSTRAINT "enrollment_request_student_period_vacancy_fk",
  DROP CONSTRAINT "enrollment_vacancy_period_fk",
  ADD CONSTRAINT "enrollment_request_student_period_grade_fk"
    FOREIGN KEY ("request_id", "student_id", "period_id", "grade_id")
    REFERENCES "ENROLLMENT_REQUEST" ("id", "student_id", "period_id", "grade_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "enrollment_assigned_vacancy_period_grade_fk"
    FOREIGN KEY ("vacancy_id", "period_id", "grade_id")
    REFERENCES "VACANCY" ("id", "period_id", "grade_id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "REQUIREMENT_SET_ITEM"
  ADD COLUMN "code" TEXT,
  ADD COLUMN "applicability_mode" TEXT NOT NULL DEFAULT 'ALWAYS',
  ADD COLUMN "verification_mode" TEXT NOT NULL DEFAULT 'DOCUMENT_APPROVAL',
  ADD CONSTRAINT "requirement_item_applicability_mode_check"
    CHECK (
      "applicability_mode" IN ('ALWAYS', 'ADMIN_REVIEW')
      AND ("applicability_mode" <> 'ADMIN_REVIEW' OR "is_required" = FALSE)
    ),
  ADD CONSTRAINT "requirement_item_verification_mode_check"
    CHECK ("verification_mode" IN ('DOCUMENT_APPROVAL', 'DOCUMENT_SET_COMPLETE'));

CREATE UNIQUE INDEX "requirement_set_item_code_uq"
  ON "REQUIREMENT_SET_ITEM" ("requirement_set_id", "code");

CREATE UNIQUE INDEX "request_document_id_request_set_uq"
  ON "REQUEST_DOCUMENT" ("id", "request_id", "requirement_set_id");

CREATE TABLE "ENROLLMENT_REQUEST_ASSESSMENT" (
  "id" UUID NOT NULL,
  "assessment_sequence" BIGINT GENERATED BY DEFAULT AS IDENTITY,
  "request_id" UUID NOT NULL,
  "requirement_set_id" UUID NOT NULL,
  "requirement_set_item_id" UUID,
  "evidence_document_id" UUID,
  "assessment_type" TEXT NOT NULL,
  "classification_scope" TEXT NOT NULL DEFAULT 'REQUEST',
  "criterion_code" TEXT NOT NULL,
  "result" TEXT NOT NULL,
  "evidence_reviewed" TEXT NOT NULL,
  "reviewer_user_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "enrollment_request_assessment_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "enrollment_request_assessment_sequence_uq" UNIQUE ("assessment_sequence"),
  CONSTRAINT "enrollment_request_assessment_values_check" CHECK (
    "classification_scope" IN ('REQUEST', 'HISTORICAL_DISABILITY')
    AND (
      "assessment_type" = 'PRIORITY'
      AND "criterion_code" IN ('DISABILITY', 'SIBLING_CONTINUES_2027', 'PASITOS_DE_JESUS', 'RESIDENCE_NEARBY_DNI')
      AND "result" IN ('CONFIRMED', 'NOT_CONFIRMED', 'UNVERIFIED')
      AND (
        ("criterion_code" = 'DISABILITY' AND "result" = 'CONFIRMED' AND "evidence_document_id" IS NOT NULL AND ("classification_scope" = 'HISTORICAL_DISABILITY' OR "requirement_set_item_id" IS NOT NULL))
        OR ("criterion_code" = 'DISABILITY' AND "result" <> 'CONFIRMED' AND "requirement_set_item_id" IS NULL AND "evidence_document_id" IS NULL)
        OR ("criterion_code" <> 'DISABILITY' AND "requirement_set_item_id" IS NULL)
      )
    ) OR (
      "assessment_type" = 'REQUIREMENT_APPLICABILITY'
      AND "criterion_code" = 'ITEM_APPLICABILITY'
      AND "result" IN ('APPLIES', 'NOT_APPLICABLE', 'UNVERIFIED')
      AND "requirement_set_item_id" IS NOT NULL
    ) OR (
      "assessment_type" = 'REQUIREMENT_COMPLETENESS'
      AND "criterion_code" IN ('EVIDENCE_COMPLETE', 'FOREIGN_IDENTITY', 'FOREIGN_AGE')
      AND "result" IN ('COMPLETE', 'INCOMPLETE', 'UNVERIFIED')
      AND "requirement_set_item_id" IS NOT NULL
      AND (
        ("criterion_code" = 'EVIDENCE_COMPLETE' AND "evidence_document_id" IS NULL)
        OR ("criterion_code" IN ('FOREIGN_IDENTITY', 'FOREIGN_AGE') AND "result" <> 'COMPLETE' AND "evidence_document_id" IS NULL)
        OR ("criterion_code" IN ('FOREIGN_IDENTITY', 'FOREIGN_AGE') AND "result" = 'COMPLETE' AND "evidence_document_id" IS NOT NULL)
      )
    ) OR (
      "assessment_type" = 'TRANSFER_ELIGIBILITY'
      AND "criterion_code" IN ('PREVIOUS_GRADE_APPROVED', 'NO_COURSES_PENDING')
      AND "result" IN ('CONFIRMED', 'NOT_CONFIRMED', 'UNVERIFIED')
      AND "requirement_set_item_id" IS NULL
    )
    AND (
      "classification_scope" = 'REQUEST'
      OR ("classification_scope" = 'HISTORICAL_DISABILITY'
          AND "assessment_type" = 'PRIORITY' AND "criterion_code" = 'DISABILITY'
          AND "result" IN ('CONFIRMED', 'NOT_CONFIRMED'))
    )
  ),
  CONSTRAINT "enrollment_request_assessment_evidence_check" CHECK (
    length(BTRIM("evidence_reviewed")) > 0
    AND "evidence_reviewed" !~* '(https?://|www\.)'
  ),
  CONSTRAINT "enrollment_request_assessment_request_set_fk"
    FOREIGN KEY ("request_id", "requirement_set_id")
    REFERENCES "ENROLLMENT_REQUEST" ("id", "requirement_set_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "enrollment_request_assessment_item_set_fk"
    FOREIGN KEY ("requirement_set_item_id", "requirement_set_id")
    REFERENCES "REQUIREMENT_SET_ITEM" ("id", "requirement_set_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "enrollment_request_assessment_document_fk"
    FOREIGN KEY ("evidence_document_id", "request_id", "requirement_set_id")
    REFERENCES "REQUEST_DOCUMENT" ("id", "request_id", "requirement_set_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "enrollment_request_assessment_reviewer_fk"
    FOREIGN KEY ("reviewer_user_id") REFERENCES "USER_ACCOUNT" ("id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "enrollment_request_assessment_history_idx"
  ON "ENROLLMENT_REQUEST_ASSESSMENT" ("request_id", "assessment_type", "criterion_code", "assessment_sequence");
CREATE INDEX "enrollment_request_assessment_item_idx"
  ON "ENROLLMENT_REQUEST_ASSESSMENT" ("request_id", "requirement_set_item_id", "assessment_sequence");
CREATE UNIQUE INDEX "enrollment_request_assessment_historical_disability_once_uq"
  ON "ENROLLMENT_REQUEST_ASSESSMENT" ("request_id")
  WHERE "classification_scope" = 'HISTORICAL_DISABILITY';

CREATE TABLE "DISABILITY_PRIORITY_POLICY" (
  "period_id" UUID NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT FALSE,
  "enabled_at" TIMESTAMPTZ(6),
  "enabled_by_user_id" UUID,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "disability_priority_policy_pkey" PRIMARY KEY ("period_id"),
  CONSTRAINT "disability_priority_policy_activation_check" CHECK (
    ("enabled" = FALSE AND "enabled_at" IS NULL AND "enabled_by_user_id" IS NULL)
    OR ("enabled" = TRUE AND "enabled_at" IS NOT NULL AND "enabled_by_user_id" IS NOT NULL)
  ),
  CONSTRAINT "disability_priority_policy_period_fk"
    FOREIGN KEY ("period_id") REFERENCES "ACADEMIC_PERIOD" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "disability_priority_policy_enabler_fk"
    FOREIGN KEY ("enabled_by_user_id") REFERENCES "USER_ACCOUNT" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

INSERT INTO "DISABILITY_PRIORITY_POLICY" ("period_id", "enabled")
SELECT "id", FALSE FROM "ACADEMIC_PERIOD" WHERE "academic_year" = 2027;

CREATE FUNCTION public.ensure_2027_disability_priority_policy()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."academic_year" = 2027 THEN
    INSERT INTO "DISABILITY_PRIORITY_POLICY" ("period_id", "enabled") VALUES (NEW."id", FALSE)
    ON CONFLICT ("period_id") DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "academic_period_disability_policy_seed"
AFTER INSERT ON "ACADEMIC_PERIOD"
FOR EACH ROW EXECUTE FUNCTION public.ensure_2027_disability_priority_policy();

CREATE FUNCTION public.guard_disability_priority_policy()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_year INTEGER;
  v_over_limit_classrooms INTEGER;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Disability priority policy history cannot be deleted.' USING ERRCODE = '55000';
  END IF;
  IF TG_OP = 'INSERT' AND NEW."enabled" THEN
    RAISE EXCEPTION 'Create the policy disabled, then use the audited activation procedure.' USING ERRCODE = '55000';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD."enabled" THEN
    RAISE EXCEPTION 'An activated disability priority policy is immutable.' USING ERRCODE = '55000';
  END IF;
  IF TG_OP = 'UPDATE' AND NOT OLD."enabled" AND NEW."enabled" THEN
    -- Share the period row lock with historical classifiers. Activation cannot
    -- race a classification that is committing in the same period.
    SELECT "academic_year" INTO v_year FROM "ACADEMIC_PERIOD" WHERE "id" = NEW."period_id" FOR UPDATE;
    IF v_year <> 2027 THEN
      RAISE EXCEPTION 'The disability classroom limit is defined for academic year 2027 only.' USING ERRCODE = '23514';
    END IF;
    IF EXISTS (SELECT 1 FROM "ENROLLMENT" WHERE "period_id" = NEW."period_id" AND "disability_priority_eligible" IS NULL) THEN
      RAISE EXCEPTION 'Historical disability classifications remain pending.' USING ERRCODE = '23514';
    END IF;
    SELECT count(*)::integer INTO v_over_limit_classrooms
    FROM (
      SELECT v."section_id"
      FROM "ENROLLMENT" e JOIN "VACANCY" v ON v."id" = e."vacancy_id" AND v."period_id" = e."period_id"
      WHERE e."period_id" = NEW."period_id" AND e."disability_priority_eligible" IS TRUE
      GROUP BY v."section_id" HAVING count(*) > 2
    ) over_limit;
    IF v_over_limit_classrooms > 0 THEN
      RAISE EXCEPTION 'Existing classrooms exceed the disability priority limit.' USING ERRCODE = '23514';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM "USER_ROLE" ur JOIN "ROLE" r ON r."id" = ur."role_id"
      WHERE ur."user_id" = NEW."enabled_by_user_id" AND r."code" = 'ADMINISTRADOR'
    ) THEN
      RAISE EXCEPTION 'Policy activation requires an administrator.' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "disability_priority_policy_guard"
BEFORE INSERT OR UPDATE OR DELETE ON "DISABILITY_PRIORITY_POLICY"
FOR EACH ROW EXECUTE FUNCTION public.guard_disability_priority_policy();

CREATE FUNCTION public.reject_enrollment_request_assessment_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Enrollment request assessments are append-only.' USING ERRCODE = '55000';
END;
$$;

-- All evaluations are authored by an internal administrator. Locking the
-- parent request serializes them with approval and keeps its decision snapshot.
CREATE FUNCTION public.validate_enrollment_request_assessment_reviewer()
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
    -- Match the application lock order (period -> enrollment -> request) to
    -- avoid deadlocks with activation and approval transactions.
    PERFORM 1 FROM "ACADEMIC_PERIOD" WHERE "id" = v_period_id FOR UPDATE;
    SELECT "status" INTO v_request_status
    FROM "ENROLLMENT_REQUEST" WHERE "id" = NEW."request_id" FOR UPDATE;
    IF NEW."assessment_type" <> 'PRIORITY' OR NEW."criterion_code" <> 'DISABILITY'
       OR NEW."result" NOT IN ('CONFIRMED', 'NOT_CONFIRMED') OR v_request_status <> 'APROBADA'
       OR EXISTS (SELECT 1 FROM "ENROLLMENT_REQUEST_ASSESSMENT" old
         WHERE old."request_id" = NEW."request_id" AND old."classification_scope" = 'HISTORICAL_DISABILITY')
       OR NOT EXISTS (
         SELECT 1 FROM "ENROLLMENT" e
         JOIN "ACADEMIC_PERIOD" p ON p."id" = e."period_id"
         WHERE e."request_id" = NEW."request_id" AND e."disability_priority_eligible" IS NULL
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
    SELECT 1
    FROM "USER_ROLE" ur JOIN "ROLE" r ON r."id" = ur."role_id"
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
        SELECT 1
        FROM "REQUEST_DOCUMENT" d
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
        SELECT dr."decision" FROM "REQUEST_DOCUMENT_REVIEW" dr
        WHERE dr."request_document_id" = d."id"
        ORDER BY dr."created_at" DESC, dr."id" DESC LIMIT 1
      ) latest ON TRUE
      WHERE d."id" = NEW."evidence_document_id"
        AND d."request_id" = NEW."request_id"
        AND d."requirement_set_id" = NEW."requirement_set_id"
        AND i."code" = 'DISABILITY_EVIDENCE'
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

CREATE TRIGGER "enrollment_request_assessment_admin_guard"
BEFORE INSERT ON "ENROLLMENT_REQUEST_ASSESSMENT"
FOR EACH ROW EXECUTE FUNCTION public.validate_enrollment_request_assessment_reviewer();

-- The definitive assessment and the enrollment snapshot are one database
-- operation. Direct SQL cannot create an audit row while leaving NULL behind.
CREATE FUNCTION public.apply_historical_disability_assessment()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_updated INTEGER;
BEGIN
  IF NEW."classification_scope" = 'HISTORICAL_DISABILITY' THEN
    UPDATE "ENROLLMENT"
    SET "disability_priority_eligible" = (NEW."result" = 'CONFIRMED')
    WHERE "request_id" = NEW."request_id" AND "disability_priority_eligible" IS NULL;
    GET DIAGNOSTICS v_updated = ROW_COUNT;
    IF v_updated <> 1 THEN
      RAISE EXCEPTION 'Historical disability enrollment was classified concurrently.' USING ERRCODE = '23505';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "enrollment_request_assessment_apply_historical_disability"
AFTER INSERT ON "ENROLLMENT_REQUEST_ASSESSMENT"
FOR EACH ROW EXECUTE FUNCTION public.apply_historical_disability_assessment();

CREATE TRIGGER "enrollment_request_assessment_no_update_delete"
BEFORE UPDATE OR DELETE ON "ENROLLMENT_REQUEST_ASSESSMENT"
FOR EACH ROW EXECUTE FUNCTION public.reject_enrollment_request_assessment_mutation();
CREATE TRIGGER "enrollment_request_assessment_no_truncate"
BEFORE TRUNCATE ON "ENROLLMENT_REQUEST_ASSESSMENT"
FOR EACH STATEMENT EXECUTE FUNCTION public.reject_enrollment_request_assessment_mutation();

-- Explicit requestKind/code mapping is protected in PostgreSQL as well as NestJS.
CREATE FUNCTION public.validate_enrollment_request_modality()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_type_code TEXT;
  v_expected_code TEXT;
BEGIN
  IF TG_OP = 'INSERT' AND NEW."request_kind" IS NULL THEN
    RAISE EXCEPTION 'New enrollment requests require request_kind.' USING ERRCODE = '23514';
  END IF;
  IF NEW."request_kind" IS NULL THEN
    IF TG_OP = 'UPDATE' AND OLD."request_kind" IS NOT NULL THEN
      RAISE EXCEPTION 'request_kind cannot be cleared.' USING ERRCODE = '23514';
    END IF;
    RETURN NEW; -- historical NULL rows remain valid
  END IF;

  SELECT et."code" INTO v_type_code
  FROM "REQUIREMENT_SET" rs
  JOIN "ENROLLMENT_TYPE" et ON et."id" = rs."enrollment_type_id"
  WHERE rs."id" = NEW."requirement_set_id"
    AND rs."academic_period_id" = NEW."period_id";

  v_expected_code := CASE NEW."request_kind"
    WHEN 'NEW_STUDENT' THEN 'MATRICULA_NUEVA'
    WHEN 'RATIFICATION' THEN 'RATIFICACION'
    WHEN 'TRANSFER' THEN 'TRASLADO'
    ELSE NULL
  END;

  IF v_expected_code IS NULL OR v_type_code IS DISTINCT FROM v_expected_code THEN
    RAISE EXCEPTION 'request_kind does not match the requirement-set enrollment type.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "enrollment_request_modality_check"
BEFORE INSERT OR UPDATE
ON "ENROLLMENT_REQUEST"
FOR EACH ROW EXECUTE FUNCTION public.validate_enrollment_request_modality();

CREATE FUNCTION public.prevent_used_enrollment_type_code_change()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."code" IS DISTINCT FROM OLD."code" AND EXISTS (
    SELECT 1 FROM "REQUIREMENT_SET" rs
    WHERE rs."enrollment_type_id" = OLD."id"
      AND (rs."status" <> 'DRAFT' OR EXISTS (
        SELECT 1 FROM "ENROLLMENT_REQUEST" r WHERE r."requirement_set_id" = rs."id"
      ))
  ) THEN
    RAISE EXCEPTION 'Enrollment type code is immutable after publication or use.' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "enrollment_type_code_immutable_after_use"
BEFORE UPDATE OF "code" ON "ENROLLMENT_TYPE"
FOR EACH ROW EXECUTE FUNCTION public.prevent_used_enrollment_type_code_change();

CREATE FUNCTION public.prevent_used_requirement_set_identity_change()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW."enrollment_type_id" IS DISTINCT FROM OLD."enrollment_type_id"
      OR NEW."academic_period_id" IS DISTINCT FROM OLD."academic_period_id")
     AND (OLD."status" <> 'DRAFT' OR NEW."status" <> 'DRAFT'
          OR EXISTS (SELECT 1 FROM "ENROLLMENT_REQUEST" r WHERE r."requirement_set_id" = OLD."id")) THEN
    RAISE EXCEPTION 'Requirement-set modality and period are immutable after publication or use.' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "requirement_set_identity_immutable_after_use"
BEFORE UPDATE OF "enrollment_type_id", "academic_period_id" ON "REQUIREMENT_SET"
FOR EACH ROW EXECUTE FUNCTION public.prevent_used_requirement_set_identity_change();

-- A non-NULL snapshot on an enrollment must match an administrative assessment.
CREATE FUNCTION public.validate_enrollment_disability_assessment()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_result TEXT;
  v_document_id UUID;
  v_item_id UUID;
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

  SELECT a."result", a."evidence_document_id", a."requirement_set_item_id", a."classification_scope"
    INTO v_result, v_document_id, v_item_id, v_scope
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
    SELECT EXISTS (
      SELECT 1
      FROM "REQUEST_DOCUMENT" d
      LEFT JOIN "REQUIREMENT_SET_ITEM" i
        ON i."id" = d."requirement_set_item_id" AND i."requirement_set_id" = d."requirement_set_id"
      JOIN LATERAL (
        SELECT dr."decision"
        FROM "REQUEST_DOCUMENT_REVIEW" dr
        WHERE dr."request_document_id" = d."id"
        ORDER BY dr."created_at" DESC, dr."id" DESC
        LIMIT 1
      ) latest ON TRUE
      WHERE d."id" = v_document_id
        AND d."request_id" = NEW."request_id"
        AND ((v_scope = 'HISTORICAL_DISABILITY' AND i."code" = 'DISABILITY_EVIDENCE')
          OR (d."requirement_set_item_id" = v_item_id AND i."code" = 'DISABILITY_EVIDENCE'))
        AND d."confirmed_at" IS NOT NULL
        AND d."availability_status" = 'AVAILABLE'
        AND NOT EXISTS (
          SELECT 1 FROM "REQUEST_DOCUMENT" later WHERE later."supersedes_document_id" = d."id"
        )
        AND latest."decision" = 'APPROVED'
    ) INTO v_document_is_valid;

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

CREATE TRIGGER "enrollment_disability_assessment_guard"
BEFORE INSERT OR UPDATE ON "ENROLLMENT"
FOR EACH ROW EXECUTE FUNCTION public.validate_enrollment_disability_assessment();

-- Enforce the classroom limit in PostgreSQL, including concurrent approvals.
-- Only assigned enrollments explicitly classified TRUE count; historical NULLs
-- remain unclassified and are never treated as negative evaluations.
CREATE FUNCTION public.enforce_disability_classroom_limit()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_section_id UUID;
  v_count INTEGER;
  v_period_year INTEGER;
  v_policy_enabled BOOLEAN;
  v_exclude_enrollment_id UUID;
BEGIN
  IF NEW."disability_priority_eligible" IS DISTINCT FROM TRUE THEN
    RETURN NEW;
  END IF;

  SELECT p."academic_year", COALESCE(policy."enabled", FALSE)
    INTO v_period_year, v_policy_enabled
  FROM "ACADEMIC_PERIOD" p
  LEFT JOIN "DISABILITY_PRIORITY_POLICY" policy ON policy."period_id" = p."id"
  WHERE p."id" = NEW."period_id";
  IF v_period_year <> 2027 OR NOT v_policy_enabled THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    v_exclude_enrollment_id := OLD."id";
  END IF;

  SELECT v."section_id" INTO v_section_id
  FROM "VACANCY" v
  WHERE v."id" = NEW."vacancy_id" AND v."period_id" = NEW."period_id" AND v."grade_id" = NEW."grade_id";
  IF v_section_id IS NULL THEN
    RAISE EXCEPTION 'Assigned classroom could not be resolved.' USING ERRCODE = '23503';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(
    'disability-classroom:' || NEW."period_id"::text || ':' || v_section_id::text, 0
  ));

  SELECT count(*)::integer INTO v_count
  FROM "ENROLLMENT" e
  JOIN "VACANCY" v ON v."id" = e."vacancy_id" AND v."period_id" = e."period_id"
  WHERE e."period_id" = NEW."period_id"
    AND v."section_id" = v_section_id
    AND e."disability_priority_eligible" IS TRUE
    AND e."id" IS DISTINCT FROM v_exclude_enrollment_id;

  IF v_count >= 2 THEN
    RAISE EXCEPTION 'A classroom may have at most two disability-priority enrollments.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "enrollment_disability_classroom_limit"
BEFORE INSERT OR UPDATE ON "ENROLLMENT"
FOR EACH ROW EXECUTE FUNCTION public.enforce_disability_classroom_limit();

COMMIT;
