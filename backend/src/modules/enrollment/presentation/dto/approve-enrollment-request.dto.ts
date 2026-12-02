
import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class ApproveEnrollmentRequestDto {
  @ApiPropertyOptional({ description: 'Tipo del documento de identidad declarado que el administrador selecciona como definitivo.' })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  documentType?: string;

  @ApiPropertyOptional({ description: 'Número del documento de identidad declarado que el administrador selecciona como definitivo.' })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  documentNumber?: string;
}
