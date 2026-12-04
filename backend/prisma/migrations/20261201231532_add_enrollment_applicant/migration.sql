BEGIN;
-- AlterTable
ALTER TABLE "ENROLLMENT_REQUEST" ADD COLUMN     "request_kind" TEXT,
ALTER COLUMN "student_id" DROP NOT NULL;

-- AlterTable
ALTER TABLE "REQUEST_DOCUMENT" ADD COLUMN     "category" TEXT;

-- AlterTable
ALTER TABLE "STUDENT" ADD COLUMN     "address" TEXT,
ADD COLUMN     "birth_date" DATE,
ADD COLUMN     "birth_place" TEXT,
ADD COLUMN     "department" TEXT,
ADD COLUMN     "district" TEXT,
ADD COLUMN     "document_number" TEXT,
ADD COLUMN     "document_type" TEXT,
ADD COLUMN     "given_names" TEXT,
ADD COLUMN     "maternal_surname" TEXT,
ADD COLUMN     "paternal_surname" TEXT,
ADD COLUMN     "province" TEXT,
ADD COLUMN     "sex" TEXT;

-- CreateTable
CREATE TABLE "ENROLLMENT_REQUEST_APPLICANT" (
    "id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "submitted_data" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "ENROLLMENT_REQUEST_APPLICANT_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "enrollment_request_applicant_request_uq" ON "ENROLLMENT_REQUEST_APPLICANT"("request_id");

-- AddForeignKey
ALTER TABLE "ENROLLMENT_REQUEST_APPLICANT" ADD CONSTRAINT "enrollment_request_applicant_request_fk" FOREIGN KEY ("request_id") REFERENCES "ENROLLMENT_REQUEST"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
COMMIT;
