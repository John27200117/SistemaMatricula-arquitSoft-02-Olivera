BEGIN;

CREATE TABLE "DISABILITY_EVIDENCE_TYPE" (
  "code" TEXT NOT NULL,
  "display_name" TEXT NOT NULL,
  CONSTRAINT "disability_evidence_type_pkey" PRIMARY KEY ("code"),
  CONSTRAINT "disability_evidence_type_code_check" CHECK ("code" IN (
    'IPRESS_DISABILITY_CERTIFICATE',
    'AUTHORIZED_HEALTH_CERTIFICATE',
    'CONADIS_DISABILITY_CARD'
  ))
);

INSERT INTO "DISABILITY_EVIDENCE_TYPE" ("code", "display_name") VALUES
  ('IPRESS_DISABILITY_CERTIFICATE', 'Certificado de discapacidad solicitado en una IPRESS'),
  ('AUTHORIZED_HEALTH_CERTIFICATE', 'Certificado médico de un establecimiento de salud autorizado'),
  ('CONADIS_DISABILITY_CARD', 'Carné de discapacidad del CONADIS');

CREATE TABLE "REQUIREMENT_SET_ITEM_EVIDENCE_TYPE" (
  "requirement_set_item_id" UUID NOT NULL,
  "requirement_set_id" UUID NOT NULL,
  "evidence_type_code" TEXT NOT NULL,
  CONSTRAINT "requirement_set_item_evidence_type_pkey"
    PRIMARY KEY ("requirement_set_item_id", "requirement_set_id", "evidence_type_code"),
  CONSTRAINT "requirement_item_evidence_type_item_set_fk"
    FOREIGN KEY ("requirement_set_item_id", "requirement_set_id")
    REFERENCES "REQUIREMENT_SET_ITEM" ("id", "requirement_set_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "requirement_item_evidence_type_catalog_fk"
    FOREIGN KEY ("evidence_type_code") REFERENCES "DISABILITY_EVIDENCE_TYPE" ("code")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE FUNCTION public.guard_requirement_item_evidence_type()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_item_id UUID;
  v_set_id UUID;
  v_code TEXT;
  v_status TEXT;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_item_id := OLD."requirement_set_item_id";
    v_set_id := OLD."requirement_set_id";
  ELSE
    v_item_id := NEW."requirement_set_item_id";
    v_set_id := NEW."requirement_set_id";
  END IF;
  SELECT i."code", rs."status" INTO v_code, v_status
  FROM "REQUIREMENT_SET_ITEM" i
  JOIN "REQUIREMENT_SET" rs ON rs."id" = i."requirement_set_id"
  WHERE i."id" = v_item_id AND i."requirement_set_id" = v_set_id
  FOR UPDATE OF rs;
  IF NOT FOUND OR v_code IS DISTINCT FROM 'DISABILITY_EVIDENCE' THEN
    RAISE EXCEPTION 'Disability evidence alternatives require a DISABILITY_EVIDENCE item.' USING ERRCODE = '23514';
  END IF;
  IF v_status IS DISTINCT FROM 'DRAFT' THEN
    RAISE EXCEPTION 'Evidence alternatives are editable only while the requirement set is DRAFT.' USING ERRCODE = '55000';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "requirement_item_evidence_type_guard"
BEFORE INSERT OR UPDATE OR DELETE ON "REQUIREMENT_SET_ITEM_EVIDENCE_TYPE"
FOR EACH ROW EXECUTE FUNCTION public.guard_requirement_item_evidence_type();

CREATE FUNCTION public.require_disability_evidence_catalog_on_publish()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."status" = 'PUBLISHED' AND OLD."status" = 'DRAFT' AND EXISTS (
    SELECT i."id"
    FROM "REQUIREMENT_SET_ITEM" i
    LEFT JOIN "REQUIREMENT_SET_ITEM_EVIDENCE_TYPE" t
      ON t."requirement_set_item_id" = i."id" AND t."requirement_set_id" = i."requirement_set_id"
    WHERE i."requirement_set_id" = NEW."id" AND i."code" = 'DISABILITY_EVIDENCE'
    GROUP BY i."id" HAVING count(t."evidence_type_code") <> 3
  ) THEN
    RAISE EXCEPTION 'DISABILITY_EVIDENCE must publish with all three approved alternatives.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "requirement_set_disability_evidence_publish_guard"
BEFORE UPDATE OF "status" ON "REQUIREMENT_SET"
FOR EACH ROW EXECUTE FUNCTION public.require_disability_evidence_catalog_on_publish();

ALTER TABLE "DOCUMENT_UPLOAD_INTENT" ADD COLUMN "evidence_type_code" TEXT;
ALTER TABLE "REQUEST_DOCUMENT" ADD COLUMN "evidence_type_code" TEXT;
ALTER TABLE "REQUEST_DOCUMENT_REVIEW" ADD COLUMN "verified_evidence_type_code" TEXT;

ALTER TABLE "DOCUMENT_UPLOAD_INTENT"
  ADD CONSTRAINT "document_upload_intent_evidence_type_catalog_fk"
    FOREIGN KEY ("evidence_type_code") REFERENCES "DISABILITY_EVIDENCE_TYPE" ("code")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "document_upload_intent_evidence_type_version_fk"
    FOREIGN KEY ("requirement_set_item_id", "requirement_set_id", "evidence_type_code")
    REFERENCES "REQUIREMENT_SET_ITEM_EVIDENCE_TYPE" ("requirement_set_item_id", "requirement_set_id", "evidence_type_code")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "REQUEST_DOCUMENT"
  ADD CONSTRAINT "request_document_evidence_type_catalog_fk"
    FOREIGN KEY ("evidence_type_code") REFERENCES "DISABILITY_EVIDENCE_TYPE" ("code")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "request_document_evidence_type_version_fk"
    FOREIGN KEY ("requirement_set_item_id", "requirement_set_id", "evidence_type_code")
    REFERENCES "REQUIREMENT_SET_ITEM_EVIDENCE_TYPE" ("requirement_set_item_id", "requirement_set_id", "evidence_type_code")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "request_document_id_request_set_item_uq"
    UNIQUE ("id", "request_id", "requirement_set_id", "requirement_set_item_id");

ALTER TABLE "REQUEST_DOCUMENT_REVIEW"
  ADD CONSTRAINT "request_document_review_verified_evidence_type_fk"
    FOREIGN KEY ("verified_evidence_type_code") REFERENCES "DISABILITY_EVIDENCE_TYPE" ("code")
    ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION public.validate_document_evidence_type()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_item_code TEXT;
  v_intent_matches BOOLEAN;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW."evidence_type_code" IS DISTINCT FROM OLD."evidence_type_code" THEN
    RAISE EXCEPTION 'The evidence type recorded at upload is immutable.' USING ERRCODE = '55000';
  END IF;
  SELECT i."code" INTO v_item_code FROM "REQUIREMENT_SET_ITEM" i
  WHERE i."id" = NEW."requirement_set_item_id" AND i."requirement_set_id" = NEW."requirement_set_id";
  IF v_item_code = 'DISABILITY_EVIDENCE' AND NEW."evidence_type_code" IS NULL THEN
    RAISE EXCEPTION 'DISABILITY_EVIDENCE requires a selected evidence type.' USING ERRCODE = '23514';
  ELSIF v_item_code IS DISTINCT FROM 'DISABILITY_EVIDENCE' AND NEW."evidence_type_code" IS NOT NULL THEN
    RAISE EXCEPTION 'Disability evidence types are valid only for DISABILITY_EVIDENCE.' USING ERRCODE = '23514';
  END IF;
  IF TG_TABLE_NAME = 'REQUEST_DOCUMENT' AND v_item_code = 'DISABILITY_EVIDENCE' THEN
    IF NEW."upload_intent_id" IS NULL THEN
      RAISE EXCEPTION 'New disability evidence documents must originate from an upload intent.' USING ERRCODE = '23514';
    END IF;
    SELECT EXISTS (
      SELECT 1 FROM "DOCUMENT_UPLOAD_INTENT" u
      WHERE u."id" = NEW."upload_intent_id"
        AND u."request_id" = NEW."request_id"
        AND u."requirement_set_id" = NEW."requirement_set_id"
        AND u."requirement_set_item_id" = NEW."requirement_set_item_id"
        AND u."evidence_type_code" = NEW."evidence_type_code"
        AND u."storage_key" = NEW."storage_key"
    ) INTO v_intent_matches;
    IF NOT COALESCE(v_intent_matches, FALSE) THEN
      RAISE EXCEPTION 'Document evidence metadata must match its upload intent.' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "document_upload_intent_evidence_type_guard"
BEFORE INSERT OR UPDATE OF "requirement_set_item_id", "requirement_set_id", "evidence_type_code"
ON "DOCUMENT_UPLOAD_INTENT"
FOR EACH ROW EXECUTE FUNCTION public.validate_document_evidence_type();
CREATE TRIGGER "request_document_evidence_type_guard"
BEFORE INSERT OR UPDATE OF "requirement_set_item_id", "requirement_set_id", "evidence_type_code", "upload_intent_id"
ON "REQUEST_DOCUMENT"
FOR EACH ROW EXECUTE FUNCTION public.validate_document_evidence_type();

CREATE FUNCTION public.validate_request_document_evidence_review()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_doc RECORD;
BEGIN
  SELECT d."request_id", d."requirement_set_id", d."requirement_set_item_id",
         d."evidence_type_code", d."confirmed_at", d."availability_status",
         i."code" AS item_code, r."status" AS request_status
    INTO v_doc
  FROM "REQUEST_DOCUMENT" d
  JOIN "ENROLLMENT_REQUEST" r ON r."id" = d."request_id"
  LEFT JOIN "REQUIREMENT_SET_ITEM" i ON i."id" = d."requirement_set_item_id"
    AND i."requirement_set_id" = d."requirement_set_id"
  WHERE d."id" = NEW."request_document_id"
  FOR UPDATE OF d;
  IF NOT FOUND THEN RAISE EXCEPTION 'Document not found for review.' USING ERRCODE = '23503'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM "USER_ROLE" ur JOIN "ROLE" ro ON ro."id" = ur."role_id"
    WHERE ur."user_id" = NEW."reviewer_user_id" AND ro."code" = 'ADMINISTRADOR'
  ) THEN RAISE EXCEPTION 'Document reviewer must be an administrator.' USING ERRCODE = '42501'; END IF;
  IF v_doc.request_status IN ('APROBADA', 'RECHAZADA')
     OR v_doc.confirmed_at IS NULL OR v_doc.availability_status <> 'AVAILABLE'
     OR EXISTS (SELECT 1 FROM "REQUEST_DOCUMENT" later WHERE later."supersedes_document_id" = NEW."request_document_id") THEN
    RAISE EXCEPTION 'Only current, confirmed documents in open requests can use ordinary review.' USING ERRCODE = '23514';
  END IF;
  IF v_doc.item_code = 'DISABILITY_EVIDENCE' THEN
    IF NEW."verified_evidence_type_code" IS NULL
       OR NEW."verified_evidence_type_code" IS DISTINCT FROM v_doc."evidence_type_code"
       OR NOT EXISTS (
         SELECT 1 FROM "REQUIREMENT_SET_ITEM_EVIDENCE_TYPE" t
         WHERE t."requirement_set_item_id" = v_doc."requirement_set_item_id"
           AND t."requirement_set_id" = v_doc."requirement_set_id"
           AND t."evidence_type_code" = NEW."verified_evidence_type_code"
       ) THEN
      RAISE EXCEPTION 'Verified alternative must match the document and its published requirement version.' USING ERRCODE = '23514';
    END IF;
  ELSIF NEW."verified_evidence_type_code" IS NOT NULL THEN
    RAISE EXCEPTION 'A disability evidence alternative cannot be recorded for another requirement.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "request_document_review_evidence_guard"
BEFORE INSERT ON "REQUEST_DOCUMENT_REVIEW"
FOR EACH ROW EXECUTE FUNCTION public.validate_request_document_evidence_review();

CREATE FUNCTION public.validate_historical_document_evidence_review()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_period_id UUID;
  v_enrollment_id UUID;
  v_request_status TEXT;
  v_year INTEGER;
  v_doc RECORD;
BEGIN
  SELECT e."period_id", e."id", r."status", p."academic_year"
    INTO v_period_id, v_enrollment_id, v_request_status, v_year
  FROM "REQUEST_DOCUMENT" d
  JOIN "ENROLLMENT_REQUEST" r ON r."id" = d."request_id"
  JOIN "ENROLLMENT" e ON e."request_id" = r."id"
  JOIN "ACADEMIC_PERIOD" p ON p."id" = e."period_id"
  WHERE d."id" = NEW."request_document_id"
  FOR UPDATE OF p;
  IF NOT FOUND OR v_year <> 2027 OR v_request_status <> 'APROBADA' THEN
    RAISE EXCEPTION 'Historical evidence review requires an approved 2027 enrollment.' USING ERRCODE = '23514';
  END IF;
  PERFORM 1 FROM "ENROLLMENT" WHERE "id" = v_enrollment_id AND "disability_priority_eligible" IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Historical enrollment is already classified.' USING ERRCODE = '55000'; END IF;
  PERFORM 1 FROM "ENROLLMENT_REQUEST" WHERE "id" = NEW."request_id" AND "status" = 'APROBADA' FOR UPDATE;
  SELECT d."request_id", d."requirement_set_id", d."requirement_set_item_id",
         d."evidence_type_code", d."confirmed_at", d."availability_status",
         i."code" AS item_code
    INTO v_doc
  FROM "REQUEST_DOCUMENT" d
  JOIN "REQUIREMENT_SET_ITEM" i ON i."id" = d."requirement_set_item_id"
    AND i."requirement_set_id" = d."requirement_set_id"
  WHERE d."id" = NEW."request_document_id"
  FOR UPDATE OF d;
  IF NOT FOUND OR v_doc."request_id" <> NEW."request_id"
     OR v_doc."requirement_set_id" <> NEW."requirement_set_id"
     OR v_doc."requirement_set_item_id" <> NEW."requirement_set_item_id"
     OR v_doc.item_code <> 'DISABILITY_EVIDENCE'
     OR v_doc."evidence_type_code" IS NOT NULL
     OR v_doc."confirmed_at" IS NULL OR v_doc."availability_status" <> 'AVAILABLE'
     OR EXISTS (SELECT 1 FROM "REQUEST_DOCUMENT" later WHERE later."supersedes_document_id" = NEW."request_document_id") THEN
    RAISE EXCEPTION 'Historical review requires an unclassified, current, confirmed disability document.' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM "USER_ROLE" ur JOIN "ROLE" ro ON ro."id" = ur."role_id"
    WHERE ur."user_id" = NEW."reviewer_user_id" AND ro."code" = 'ADMINISTRADOR'
  ) THEN RAISE EXCEPTION 'Historical evidence reviewer must be an administrator.' USING ERRCODE = '42501'; END IF;
  RETURN NEW;
END;
$$;

CREATE TABLE "HISTORICAL_REQUIREMENT_EVIDENCE_COMPATIBILITY" (
  "requirement_set_item_id" UUID NOT NULL,
  "requirement_set_id" UUID NOT NULL,
  "evidence_type_code" TEXT NOT NULL,
  CONSTRAINT "historical_requirement_evidence_compatibility_pkey"
    PRIMARY KEY ("requirement_set_item_id", "requirement_set_id", "evidence_type_code"),
  CONSTRAINT "historical_evidence_compatibility_item_set_fk"
    FOREIGN KEY ("requirement_set_item_id", "requirement_set_id")
    REFERENCES "REQUIREMENT_SET_ITEM" ("id", "requirement_set_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "historical_evidence_compatibility_catalog_fk"
    FOREIGN KEY ("evidence_type_code") REFERENCES "DISABILITY_EVIDENCE_TYPE" ("code") ON DELETE RESTRICT ON UPDATE CASCADE
);

INSERT INTO "HISTORICAL_REQUIREMENT_EVIDENCE_COMPATIBILITY"
  ("requirement_set_item_id", "requirement_set_id", "evidence_type_code")
SELECT i."id", i."requirement_set_id", t."code"
FROM "REQUIREMENT_SET_ITEM" i
JOIN "REQUIREMENT_SET" rs ON rs."id" = i."requirement_set_id"
CROSS JOIN "DISABILITY_EVIDENCE_TYPE" t
WHERE i."code" = 'DISABILITY_EVIDENCE' AND rs."status" IN ('PUBLISHED', 'SUPERSEDED');

CREATE FUNCTION public.validate_historical_evidence_compatibility()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_item_code TEXT;
  v_set_status TEXT;
BEGIN
  SELECT i."code", rs."status" INTO v_item_code, v_set_status
  FROM "REQUIREMENT_SET_ITEM" i
  JOIN "REQUIREMENT_SET" rs ON rs."id" = i."requirement_set_id"
  WHERE i."id" = NEW."requirement_set_item_id" AND i."requirement_set_id" = NEW."requirement_set_id";
  IF NOT FOUND OR v_item_code IS DISTINCT FROM 'DISABILITY_EVIDENCE'
     OR v_set_status NOT IN ('PUBLISHED', 'SUPERSEDED') THEN
    RAISE EXCEPTION 'Historical compatibility applies only to published DISABILITY_EVIDENCE items.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "historical_evidence_compatibility_insert_guard"
BEFORE INSERT ON "HISTORICAL_REQUIREMENT_EVIDENCE_COMPATIBILITY"
FOR EACH ROW EXECUTE FUNCTION public.validate_historical_evidence_compatibility();

CREATE TABLE "HISTORICAL_DOCUMENT_EVIDENCE_REVIEW" (
  "id" UUID NOT NULL,
  "request_document_id" UUID NOT NULL,
  "request_id" UUID NOT NULL,
  "requirement_set_id" UUID NOT NULL,
  "requirement_set_item_id" UUID NOT NULL,
  "evidence_type_code" TEXT NOT NULL,
  "decision" TEXT NOT NULL,
  "justification" TEXT NOT NULL,
  "reviewer_user_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "historical_document_evidence_review_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "historical_document_evidence_review_decision_check" CHECK ("decision" IN ('APPROVED', 'OBSERVED')),
  CONSTRAINT "historical_document_evidence_review_justification_check"
    CHECK (length(BTRIM("justification")) > 0 AND "justification" !~* '(https?://|www\.)'),
  CONSTRAINT "historical_document_evidence_review_document_fk"
    FOREIGN KEY ("request_document_id", "request_id", "requirement_set_id", "requirement_set_item_id")
    REFERENCES "REQUEST_DOCUMENT" ("id", "request_id", "requirement_set_id", "requirement_set_item_id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "historical_document_evidence_review_compatibility_fk"
    FOREIGN KEY ("requirement_set_item_id", "requirement_set_id", "evidence_type_code")
    REFERENCES "HISTORICAL_REQUIREMENT_EVIDENCE_COMPATIBILITY"
      ("requirement_set_item_id", "requirement_set_id", "evidence_type_code")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "historical_document_evidence_review_reviewer_fk"
    FOREIGN KEY ("reviewer_user_id") REFERENCES "USER_ACCOUNT" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
  ,CONSTRAINT "historical_document_evidence_review_evidence_type_fk"
    FOREIGN KEY ("evidence_type_code") REFERENCES "DISABILITY_EVIDENCE_TYPE" ("code") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "historical_document_evidence_review_history_idx"
  ON "HISTORICAL_DOCUMENT_EVIDENCE_REVIEW" ("request_document_id", "created_at", "id");

CREATE FUNCTION public.reject_disability_evidence_audit_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Evidence review and compatibility history are append-only.' USING ERRCODE = '55000';
END;
$$;
CREATE TRIGGER "request_document_review_no_update_delete"
BEFORE UPDATE OR DELETE ON "REQUEST_DOCUMENT_REVIEW"
FOR EACH ROW EXECUTE FUNCTION public.reject_disability_evidence_audit_mutation();
CREATE TRIGGER "request_document_review_no_truncate"
BEFORE TRUNCATE ON "REQUEST_DOCUMENT_REVIEW"
FOR EACH STATEMENT EXECUTE FUNCTION public.reject_disability_evidence_audit_mutation();
CREATE TRIGGER "historical_document_evidence_review_admin_guard"
BEFORE INSERT ON "HISTORICAL_DOCUMENT_EVIDENCE_REVIEW"
FOR EACH ROW EXECUTE FUNCTION public.validate_historical_document_evidence_review();
CREATE TRIGGER "historical_document_evidence_review_no_update_delete"
BEFORE UPDATE OR DELETE ON "HISTORICAL_DOCUMENT_EVIDENCE_REVIEW"
FOR EACH ROW EXECUTE FUNCTION public.reject_disability_evidence_audit_mutation();
CREATE TRIGGER "historical_document_evidence_review_no_truncate"
BEFORE TRUNCATE ON "HISTORICAL_DOCUMENT_EVIDENCE_REVIEW"
FOR EACH STATEMENT EXECUTE FUNCTION public.reject_disability_evidence_audit_mutation();

CREATE FUNCTION public.guard_confirmed_disability_evidence_type()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_valid BOOLEAN;
BEGIN
  IF NEW."assessment_type" <> 'PRIORITY' OR NEW."criterion_code" <> 'DISABILITY' OR NEW."result" <> 'CONFIRMED' THEN
    RETURN NEW;
  END IF;
  IF NEW."classification_scope" = 'HISTORICAL_DISABILITY' THEN
    SELECT EXISTS (
      SELECT 1 FROM "REQUEST_DOCUMENT" d
      JOIN "REQUIREMENT_SET_ITEM" i ON i."id" = d."requirement_set_item_id" AND i."requirement_set_id" = d."requirement_set_id"
      JOIN LATERAL (
        SELECT h."decision", h."evidence_type_code" FROM "HISTORICAL_DOCUMENT_EVIDENCE_REVIEW" h
        WHERE h."request_document_id" = d."id" ORDER BY h."created_at" DESC, h."id" DESC LIMIT 1
      ) latest ON TRUE
      WHERE d."id" = NEW."evidence_document_id" AND d."request_id" = NEW."request_id"
        AND d."requirement_set_id" = NEW."requirement_set_id" AND i."code" = 'DISABILITY_EVIDENCE'
        AND d."evidence_type_code" IS NULL AND d."confirmed_at" IS NOT NULL
        AND d."availability_status" = 'AVAILABLE'
        AND NOT EXISTS (SELECT 1 FROM "REQUEST_DOCUMENT" later WHERE later."supersedes_document_id" = d."id")
        AND latest."decision" = 'APPROVED'
    ) INTO v_valid;
  ELSE
    SELECT EXISTS (
      SELECT 1 FROM "REQUEST_DOCUMENT" d
      JOIN "REQUIREMENT_SET_ITEM" i ON i."id" = d."requirement_set_item_id" AND i."requirement_set_id" = d."requirement_set_id"
      JOIN LATERAL (
        SELECT r."decision", r."verified_evidence_type_code" FROM "REQUEST_DOCUMENT_REVIEW" r
        WHERE r."request_document_id" = d."id" ORDER BY r."created_at" DESC, r."id" DESC LIMIT 1
      ) latest ON TRUE
      JOIN "REQUIREMENT_SET_ITEM_EVIDENCE_TYPE" t
        ON t."requirement_set_item_id" = d."requirement_set_item_id"
       AND t."requirement_set_id" = d."requirement_set_id"
       AND t."evidence_type_code" = d."evidence_type_code"
      WHERE d."id" = NEW."evidence_document_id" AND d."request_id" = NEW."request_id"
        AND d."requirement_set_id" = NEW."requirement_set_id"
        AND d."requirement_set_item_id" = NEW."requirement_set_item_id"
        AND i."code" = 'DISABILITY_EVIDENCE' AND d."confirmed_at" IS NOT NULL
        AND d."availability_status" = 'AVAILABLE' AND latest."decision" = 'APPROVED'
        AND latest."verified_evidence_type_code" = d."evidence_type_code"
        AND NOT EXISTS (SELECT 1 FROM "REQUEST_DOCUMENT" later WHERE later."supersedes_document_id" = d."id")
    ) INTO v_valid;
  END IF;
  IF NOT COALESCE(v_valid, FALSE) THEN
    RAISE EXCEPTION 'Confirmed disability assessment requires the latest authorized administrative evidence review.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "assessment_confirmed_disability_evidence_guard"
BEFORE INSERT ON "ENROLLMENT_REQUEST_ASSESSMENT"
FOR EACH ROW EXECUTE FUNCTION public.guard_confirmed_disability_evidence_type();

CREATE FUNCTION public.guard_true_disability_enrollment_evidence_type()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_valid BOOLEAN;
  v_scope TEXT;
  v_document_id UUID;
BEGIN
  IF NEW."disability_priority_eligible" IS DISTINCT FROM TRUE THEN RETURN NEW; END IF;
  SELECT a."classification_scope", a."evidence_document_id" INTO v_scope, v_document_id
  FROM "ENROLLMENT_REQUEST_ASSESSMENT" a
  WHERE a."request_id" = NEW."request_id" AND a."assessment_type" = 'PRIORITY'
    AND a."criterion_code" = 'DISABILITY' AND a."result" = 'CONFIRMED'
  ORDER BY a."assessment_sequence" DESC LIMIT 1;
  IF NOT FOUND THEN RAISE EXCEPTION 'A confirmed disability assessment is required.' USING ERRCODE = '23514'; END IF;
  IF v_scope = 'HISTORICAL_DISABILITY' THEN
    SELECT EXISTS (
      SELECT 1 FROM "REQUEST_DOCUMENT" d
      JOIN "REQUIREMENT_SET_ITEM" i ON i."id" = d."requirement_set_item_id" AND i."requirement_set_id" = d."requirement_set_id"
      JOIN LATERAL (
        SELECT h."decision" FROM "HISTORICAL_DOCUMENT_EVIDENCE_REVIEW" h
        WHERE h."request_document_id" = d."id" ORDER BY h."created_at" DESC, h."id" DESC LIMIT 1
      ) latest ON TRUE
      WHERE d."id" = v_document_id AND d."request_id" = NEW."request_id"
        AND i."code" = 'DISABILITY_EVIDENCE' AND d."evidence_type_code" IS NULL
        AND d."confirmed_at" IS NOT NULL AND d."availability_status" = 'AVAILABLE'
        AND latest."decision" = 'APPROVED'
        AND NOT EXISTS (SELECT 1 FROM "REQUEST_DOCUMENT" later WHERE later."supersedes_document_id" = d."id")
    ) INTO v_valid;
  ELSE
    SELECT EXISTS (
      SELECT 1 FROM "REQUEST_DOCUMENT" d
      JOIN "REQUIREMENT_SET_ITEM" i ON i."id" = d."requirement_set_item_id" AND i."requirement_set_id" = d."requirement_set_id"
      JOIN LATERAL (
        SELECT r."decision", r."verified_evidence_type_code" FROM "REQUEST_DOCUMENT_REVIEW" r
        WHERE r."request_document_id" = d."id" ORDER BY r."created_at" DESC, r."id" DESC LIMIT 1
      ) latest ON TRUE
      JOIN "REQUIREMENT_SET_ITEM_EVIDENCE_TYPE" t
        ON t."requirement_set_item_id" = d."requirement_set_item_id"
       AND t."requirement_set_id" = d."requirement_set_id"
       AND t."evidence_type_code" = d."evidence_type_code"
      WHERE d."id" = v_document_id AND d."request_id" = NEW."request_id"
        AND i."code" = 'DISABILITY_EVIDENCE' AND d."confirmed_at" IS NOT NULL
        AND d."availability_status" = 'AVAILABLE' AND latest."decision" = 'APPROVED'
        AND latest."verified_evidence_type_code" = d."evidence_type_code"
        AND NOT EXISTS (SELECT 1 FROM "REQUEST_DOCUMENT" later WHERE later."supersedes_document_id" = d."id")
    ) INTO v_valid;
  END IF;
  IF NOT COALESCE(v_valid, FALSE) THEN
    RAISE EXCEPTION 'Enrollment disability classification lacks a current approved evidence review.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "enrollment_true_disability_evidence_guard"
BEFORE INSERT OR UPDATE ON "ENROLLMENT"
FOR EACH ROW EXECUTE FUNCTION public.guard_true_disability_enrollment_evidence_type();

CREATE FUNCTION public.reject_disability_evidence_configuration_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Historical evidence compatibility is immutable.' USING ERRCODE = '55000';
END;
$$;
CREATE TRIGGER "historical_evidence_compatibility_no_update_delete"
BEFORE UPDATE OR DELETE ON "HISTORICAL_REQUIREMENT_EVIDENCE_COMPATIBILITY"
FOR EACH ROW EXECUTE FUNCTION public.reject_disability_evidence_configuration_mutation();
CREATE TRIGGER "historical_evidence_compatibility_no_truncate"
BEFORE TRUNCATE ON "HISTORICAL_REQUIREMENT_EVIDENCE_COMPATIBILITY"
FOR EACH STATEMENT EXECUTE FUNCTION public.reject_disability_evidence_configuration_mutation();
CREATE TRIGGER "disability_evidence_type_no_update_delete"
BEFORE UPDATE OR DELETE ON "DISABILITY_EVIDENCE_TYPE"
FOR EACH ROW EXECUTE FUNCTION public.reject_disability_evidence_configuration_mutation();
CREATE TRIGGER "disability_evidence_type_no_truncate"
BEFORE TRUNCATE ON "DISABILITY_EVIDENCE_TYPE"
FOR EACH STATEMENT EXECUTE FUNCTION public.reject_disability_evidence_configuration_mutation();
CREATE TRIGGER "requirement_item_evidence_type_no_truncate"
BEFORE TRUNCATE ON "REQUIREMENT_SET_ITEM_EVIDENCE_TYPE"
FOR EACH STATEMENT EXECUTE FUNCTION public.reject_disability_evidence_configuration_mutation();

COMMIT;
