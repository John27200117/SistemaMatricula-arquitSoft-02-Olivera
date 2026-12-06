
import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsOptional, IsString, IsUUID } from 'class-validator';

export class ApproveEnrollmentRequestDto {
  @ApiPropertyOptional({ description: 'Vacante asignada por la administración. Obligatoria para solicitudes explícitas de 2027.' })
  @IsOptional()
  @IsUUID('4')
  assignedVacancyId?: string;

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
