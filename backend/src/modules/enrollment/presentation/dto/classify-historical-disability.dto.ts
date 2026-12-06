import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export class ClassifyHistoricalDisabilityDto {
  @ApiProperty({ enum: ['CONFIRMED', 'NOT_CONFIRMED'] })
  @IsIn(['CONFIRMED', 'NOT_CONFIRMED'])
  result!: 'CONFIRMED' | 'NOT_CONFIRMED';

  @ApiProperty({ minLength: 1, maxLength: 1000, description: 'Breve resumen de evidencia revisada. No incluya datos personales innecesarios ni enlaces.' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  evidenceReviewed!: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Documento vigente aprobado del expediente; obligatorio para CONFIRMED.' })
  @IsOptional()
  @IsUUID('4')
  evidenceDocumentId?: string;
}
