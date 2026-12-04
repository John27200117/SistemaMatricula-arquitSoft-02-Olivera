BEGIN;
-- AlterTable
ALTER TABLE "REQUEST_DOCUMENT" ADD COLUMN     "availability_checked_at" TIMESTAMPTZ(6),
ADD COLUMN     "availability_status" TEXT NOT NULL DEFAULT 'UNKNOWN',
ADD COLUMN     "confirmed_at" TIMESTAMPTZ(6),
ADD COLUMN     "content_type" TEXT,
ADD COLUMN     "size_bytes" BIGINT,
ADD COLUMN     "supersedes_document_id" UUID,
ADD COLUMN     "upload_intent_id" UUID,
ADD COLUMN     "uploaded_by_user_id" UUID,
ADD COLUMN     "version_series_id" UUID NOT NULL DEFAULT gen_random_uuid();

-- CreateTable
CREATE TABLE "DOCUMENT_UPLOAD_INTENT" (
    "id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "requirement_set_id" UUID NOT NULL,
    "requirement_set_item_id" UUID,
    "requested_by_user_id" UUID NOT NULL,
    "storage_key" TEXT NOT NULL,
    "file_extension" TEXT NOT NULL,
    "category" TEXT,
    "declared_content_type" TEXT NOT NULL,
    "declared_size_bytes" BIGINT NOT NULL,
    "version_series_id" UUID NOT NULL,
    "supersedes_document_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "confirmed_at" TIMESTAMPTZ(6),

    CONSTRAINT "DOCUMENT_UPLOAD_INTENT_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "REQUEST_DOCUMENT_REVIEW" (
    "id" UUID NOT NULL,
    "request_document_id" UUID NOT NULL,
    "reviewer_user_id" UUID NOT NULL,
    "decision" TEXT NOT NULL,
    "comment" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "REQUEST_DOCUMENT_REVIEW_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "document_upload_intent_storage_key_uq" ON "DOCUMENT_UPLOAD_INTENT"("storage_key");

-- CreateIndex
CREATE INDEX "document_upload_intent_request_created_idx" ON "DOCUMENT_UPLOAD_INTENT"("request_id", "created_at");

-- CreateIndex
CREATE INDEX "document_upload_intent_expiry_idx" ON "DOCUMENT_UPLOAD_INTENT"("expires_at", "confirmed_at");

-- CreateIndex
CREATE INDEX "request_document_review_document_created_idx" ON "REQUEST_DOCUMENT_REVIEW"("request_document_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "request_document_supersedes_uq" ON "REQUEST_DOCUMENT"("supersedes_document_id");

-- CreateIndex
CREATE UNIQUE INDEX "request_document_upload_intent_uq" ON "REQUEST_DOCUMENT"("upload_intent_id");

-- CreateIndex
CREATE INDEX "request_document_request_item_uploaded_idx" ON "REQUEST_DOCUMENT"("request_id", "requirement_set_item_id", "uploaded_at");

-- CreateIndex
CREATE UNIQUE INDEX "request_document_id_series_uq" ON "REQUEST_DOCUMENT"("id", "version_series_id");

-- CreateIndex
CREATE UNIQUE INDEX "request_document_series_version_uq" ON "REQUEST_DOCUMENT"("version_series_id", "version");

-- CreateIndex
CREATE UNIQUE INDEX "request_document_supersedes_series_uq" ON "REQUEST_DOCUMENT"("supersedes_document_id", "version_series_id");

-- AddForeignKey
ALTER TABLE "REQUEST_DOCUMENT" ADD CONSTRAINT "request_document_uploader_fk" FOREIGN KEY ("uploaded_by_user_id") REFERENCES "USER_ACCOUNT"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "REQUEST_DOCUMENT" ADD CONSTRAINT "request_document_supersedes_fk" FOREIGN KEY ("supersedes_document_id", "version_series_id") REFERENCES "REQUEST_DOCUMENT"("id", "version_series_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "REQUEST_DOCUMENT" ADD CONSTRAINT "request_document_upload_intent_fk" FOREIGN KEY ("upload_intent_id") REFERENCES "DOCUMENT_UPLOAD_INTENT"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DOCUMENT_UPLOAD_INTENT" ADD CONSTRAINT "document_upload_intent_request_set_fk" FOREIGN KEY ("request_id", "requirement_set_id") REFERENCES "ENROLLMENT_REQUEST"("id", "requirement_set_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DOCUMENT_UPLOAD_INTENT" ADD CONSTRAINT "document_upload_intent_item_set_fk" FOREIGN KEY ("requirement_set_item_id", "requirement_set_id") REFERENCES "REQUIREMENT_SET_ITEM"("id", "requirement_set_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DOCUMENT_UPLOAD_INTENT" ADD CONSTRAINT "document_upload_intent_requester_fk" FOREIGN KEY ("requested_by_user_id") REFERENCES "USER_ACCOUNT"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DOCUMENT_UPLOAD_INTENT" ADD CONSTRAINT "document_upload_intent_supersedes_fk" FOREIGN KEY ("supersedes_document_id", "version_series_id") REFERENCES "REQUEST_DOCUMENT"("id", "version_series_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "REQUEST_DOCUMENT_REVIEW" ADD CONSTRAINT "request_document_review_document_fk" FOREIGN KEY ("request_document_id") REFERENCES "REQUEST_DOCUMENT"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "REQUEST_DOCUMENT_REVIEW" ADD CONSTRAINT "request_document_review_reviewer_fk" FOREIGN KEY ("reviewer_user_id") REFERENCES "USER_ACCOUNT"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Prisma Schema Language no expresa CHECK constraints. Los documentos
-- históricos quedan UNKNOWN y los registros nuevos se validan en el backend.
ALTER TABLE "REQUEST_DOCUMENT"
  ADD CONSTRAINT "request_document_content_type_check"
    CHECK ("content_type" IS NULL OR "content_type" IN ('application/pdf', 'image/jpeg', 'image/png')),
  ADD CONSTRAINT "request_document_size_bytes_check"
    CHECK ("size_bytes" IS NULL OR "size_bytes" BETWEEN 0 AND 10485760),
  ADD CONSTRAINT "request_document_availability_check"
    CHECK ("availability_status" IN ('UNKNOWN', 'AVAILABLE', 'MISSING')),
  ADD CONSTRAINT "request_document_available_metadata_check"
    CHECK ("availability_status" <> 'AVAILABLE' OR ("confirmed_at" IS NOT NULL AND "content_type" IS NOT NULL AND "size_bytes" IS NOT NULL AND "availability_checked_at" IS NOT NULL));

ALTER TABLE "DOCUMENT_UPLOAD_INTENT"
  ADD CONSTRAINT "document_upload_intent_extension_check"
    CHECK (lower("file_extension") IN ('pdf', 'jpg', 'jpeg', 'png')),
  ADD CONSTRAINT "document_upload_intent_content_type_check"
    CHECK (
      (lower("file_extension") = 'pdf' AND "declared_content_type" = 'application/pdf') OR
      (lower("file_extension") IN ('jpg', 'jpeg') AND "declared_content_type" = 'image/jpeg') OR
      (lower("file_extension") = 'png' AND "declared_content_type" = 'image/png')
    ),
  ADD CONSTRAINT "document_upload_intent_size_check"
    CHECK ("declared_size_bytes" BETWEEN 1 AND 10485760),
  ADD CONSTRAINT "document_upload_intent_expiry_check"
    CHECK ("expires_at" > "created_at");

ALTER TABLE "REQUEST_DOCUMENT_REVIEW"
  ADD CONSTRAINT "request_document_review_decision_check"
    CHECK ("decision" IN ('APPROVED', 'OBSERVED'));
COMMIT;
