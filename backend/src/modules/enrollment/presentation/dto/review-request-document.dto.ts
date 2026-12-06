import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, Matches, MaxLength } from 'class-validator';

export class ReviewRequestDocumentDto {
  @ApiProperty({ enum: ['APPROVED', 'OBSERVED'] })
  @IsIn(['APPROVED', 'OBSERVED'])
  decision!: 'APPROVED' | 'OBSERVED';

  @ApiPropertyOptional({ enum: ['IPRESS_DISABILITY_CERTIFICATE', 'AUTHORIZED_HEALTH_CERTIFICATE', 'CONADIS_DISABILITY_CARD'], description: 'Alternativa documental verificada por el administrador para DISABILITY_EVIDENCE.' })
  @IsOptional()
  @IsString()
  @Matches(/^(IPRESS_DISABILITY_CERTIFICATE|AUTHORIZED_HEALTH_CERTIFICATE|CONADIS_DISABILITY_CARD)$/)
  verifiedEvidenceTypeCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  comment?: string;
}
