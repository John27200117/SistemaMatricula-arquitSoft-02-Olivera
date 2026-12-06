import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsDefined, IsNotEmpty, IsObject, IsString, IsUUID, MaxLength, ValidateNested } from 'class-validator';
import { NewStudentApplicantDto } from './create-new-student-enrollment-request.dto.js';

export class CreateTransferEnrollmentRequestDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  vacancyId!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  enrollmentTypeId!: string;

  @ApiProperty({ minLength: 1, maxLength: 300, description: 'Institución educativa de procedencia declarada.' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  transferOriginInstitution!: string;

  @ApiProperty({ type: NewStudentApplicantDto })
  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => NewStudentApplicantDto)
  applicant!: NewStudentApplicantDto;
}
