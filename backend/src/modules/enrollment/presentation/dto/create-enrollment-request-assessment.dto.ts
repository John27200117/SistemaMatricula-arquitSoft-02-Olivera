import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export const ASSESSMENT_TYPES = [
  'PRIORITY',
  'REQUIREMENT_APPLICABILITY',
  'REQUIREMENT_COMPLETENESS',
  'TRANSFER_ELIGIBILITY',
] as const;

export class CreateEnrollmentRequestAssessmentDto {
  @ApiProperty({ enum: ASSESSMENT_TYPES })
  @IsIn(ASSESSMENT_TYPES)
  assessmentType!: (typeof ASSESSMENT_TYPES)[number];

  @ApiProperty({ maxLength: 64 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  criterionCode!: string;

  @ApiProperty({ enum: ['CONFIRMED', 'NOT_CONFIRMED', 'UNVERIFIED', 'APPLIES', 'NOT_APPLICABLE', 'COMPLETE', 'INCOMPLETE'] })
  @IsIn(['CONFIRMED', 'NOT_CONFIRMED', 'UNVERIFIED', 'APPLIES', 'NOT_APPLICABLE', 'COMPLETE', 'INCOMPLETE'])
  result!: string;

  @ApiProperty({ minLength: 1, maxLength: 1000, description: 'Resumen breve de la evidencia examinada; no incluir datos personales innecesarios, URL, tokens ni claves.' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  evidenceReviewed!: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Ítem del mismo conjunto para evaluaciones documentales.' })
  @IsOptional()
  @IsUUID('4')
  requirementSetItemId?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Documento del mismo expediente que sirvió como evidencia.' })
  @IsOptional()
  @IsUUID('4')
  evidenceDocumentId?: string;
}
