import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsDefined,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  ValidateNested,
} from 'class-validator';

export class ApplicantIdentityDocumentDto {
  @ApiPropertyOptional({ description: 'Tipo declarado del documento de identidad' })
  @IsOptional()
  @IsString()
  documentType?: string;

  @ApiPropertyOptional({ description: 'Número declarado del documento de identidad' })
  @IsOptional()
  @IsString()
  documentNumber?: string;
}

export class ApplicantDisabilityDeclarationDto {
  @ApiPropertyOptional({ description: 'Declaración del apoderado sobre discapacidad' })
  @IsOptional()
  @IsBoolean()
  declared?: boolean;

  @ApiPropertyOptional({
    type: [String],
    description: 'Tipos declarados de documentación acreditativa; la verificación y carga se realizan por separado.',
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  supportingDocumentTypes?: string[];
}

export class NewStudentApplicantDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  givenNames?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  paternalSurname?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  maternalSurname?: string;

  @ApiPropertyOptional({ description: 'Tipo declarado del documento principal de identidad' })
  @IsOptional()
  @IsString()
  documentType?: string;

  @ApiPropertyOptional({ description: 'Número declarado del documento principal de identidad' })
  @IsOptional()
  @IsString()
  documentNumber?: string;

  @ApiPropertyOptional({ type: String, format: 'date' })
  @IsOptional()
  @IsDateString()
  birthDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  sex?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  birthPlace?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  department?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  province?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  district?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  address?: string;

  @ApiPropertyOptional({ type: [ApplicantIdentityDocumentDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ApplicantIdentityDocumentDto)
  identityDocuments?: ApplicantIdentityDocumentDto[];

  @ApiPropertyOptional({ type: ApplicantDisabilityDeclarationDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => ApplicantDisabilityDeclarationDto)
  disability?: ApplicantDisabilityDeclarationDto;
}

export class CreateNewStudentEnrollmentRequestDto {
  @ApiProperty({ description: 'Identificador de la vacante seleccionada', format: 'uuid' })
  @IsUUID('4')
  vacancyId!: string;

  @ApiProperty({ description: 'Identificador del tipo de matrícula', format: 'uuid' })
  @IsUUID('4')
  enrollmentTypeId!: string;

  @ApiProperty({ type: NewStudentApplicantDto })
  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => NewStudentApplicantDto)
  applicant!: NewStudentApplicantDto;
}
