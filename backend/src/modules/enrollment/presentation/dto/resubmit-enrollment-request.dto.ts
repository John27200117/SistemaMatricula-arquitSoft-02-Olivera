import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsObject, IsOptional, ValidateNested } from 'class-validator';
import { NewStudentApplicantDto } from './create-new-student-enrollment-request.dto.js';

export class ResubmitEnrollmentRequestDto {
  @ApiPropertyOptional({
    type: NewStudentApplicantDto,
    description: 'Datos corregidos requeridos para solicitudes NEW_STUDENT; omitido para RATIFICATION.',
  })
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => NewStudentApplicantDto)
  applicant?: NewStudentApplicantDto;
}
