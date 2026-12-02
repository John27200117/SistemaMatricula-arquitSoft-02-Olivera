import { ApiProperty } from '@nestjs/swagger';

export class AuthenticatedUserResponseDto {
  @ApiProperty({ format: 'uuid', description: 'ID interno de UserAccount.' })
  id!: string;

  @ApiProperty({ format: 'uuid', description: 'ID del usuario en Supabase Auth.' })
  authSubject!: string;

  @ApiProperty({ type: [String], description: 'Códigos de roles internos asignados.' })
  roles!: string[];
}
