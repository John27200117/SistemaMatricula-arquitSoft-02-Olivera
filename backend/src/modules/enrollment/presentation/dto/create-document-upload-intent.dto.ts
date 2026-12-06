import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsMimeType, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min } from 'class-validator';

export class CreateDocumentUploadIntentDto {
  @ApiProperty({ enum: ['pdf', 'jpg', 'jpeg', 'png'] })
  @IsString()
  @Matches(/^(pdf|jpe?g|png)$/i)
  fileExtension!: string;

  @ApiProperty({ enum: ['application/pdf', 'image/jpeg', 'image/png'] })
  @IsMimeType()
  @Matches(/^(application\/pdf|image\/jpeg|image\/png)$/)
  contentType!: string;

  @ApiProperty({ minimum: 1, maximum: 10485760 })
  @IsInt()
  @Min(1)
  @Max(10485760)
  sizeBytes!: number;

  @ApiPropertyOptional({ enum: ['IPRESS_DISABILITY_CERTIFICATE', 'AUTHORIZED_HEALTH_CERTIFICATE', 'CONADIS_DISABILITY_CARD'] })
  @IsOptional()
  @IsString()
  @Matches(/^(IPRESS_DISABILITY_CERTIFICATE|AUTHORIZED_HEALTH_CERTIFICATE|CONADIS_DISABILITY_CARD)$/)
  evidenceTypeCode?: string;

  @ApiPropertyOptional({ description: 'Ítem del conjunto asociado a la solicitud. Omitirlo para un documento complementario.' })
  @IsOptional()
  @IsUUID('4')
  requirementSetItemId?: string;

  @ApiPropertyOptional({ description: 'Categoría informativa del documento complementario; no reemplaza un requisito.' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  category?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Versión previa que se reemplaza; debe pertenecer a la misma solicitud y seguir vigente.' })
  @IsOptional()
  @IsUUID('4')
  replacesDocumentId?: string;
}
