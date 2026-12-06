import { ApiProperty } from '@nestjs/swagger';
import { IsIn, IsNotEmpty, IsString, MaxLength } from 'class-validator';

const EVIDENCE_TYPES = [
  'IPRESS_DISABILITY_CERTIFICATE',
  'AUTHORIZED_HEALTH_CERTIFICATE',
  'CONADIS_DISABILITY_CARD',
] as const;

export class ReviewHistoricalDocumentEvidenceDto {
  @ApiProperty({ enum: ['APPROVED', 'OBSERVED'] })
  @IsIn(['APPROVED', 'OBSERVED'])
  decision!: 'APPROVED' | 'OBSERVED';

  @ApiProperty({ enum: EVIDENCE_TYPES, description: 'Alternativa documental que el administrador comprobó en el documento histórico.' })
  @IsIn(EVIDENCE_TYPES)
  evidenceTypeCode!: (typeof EVIDENCE_TYPES)[number];

  @ApiProperty({ minLength: 1, maxLength: 1000, description: 'Justificación breve sin enlaces ni datos personales innecesarios.' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  justification!: string;
}
