import { Controller, Get, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiForbiddenResponse,
} from '@nestjs/swagger';
import { CurrentUser } from '../../../shared/infrastructure/auth/current-user.decorator.js';
import { RolesGuard } from '../../../shared/infrastructure/auth/roles.guard.js';
import { SupabaseAuthGuard } from '../../../shared/infrastructure/auth/supabase-auth.guard.js';
import type { AuthenticatedUser } from '../../../shared/infrastructure/auth/authenticated-user.interface.js';
import { AuthenticatedUserResponseDto } from './authenticated-user-response.dto.js';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  @Get('me')
  @UseGuards(SupabaseAuthGuard, RolesGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Obtiene la identidad y los roles internos del usuario autenticado.' })
  @ApiOkResponse({ type: AuthenticatedUserResponseDto })
  @ApiUnauthorizedResponse({ description: 'Falta un token Bearer válido.' })
  @ApiForbiddenResponse({ description: 'La identidad Supabase no está vinculada a UserAccount.' })
  getMe(@CurrentUser() user: AuthenticatedUser): AuthenticatedUserResponseDto {
    return {
      id: user.id,
      authSubject: user.authSubject,
      roles: [...user.roles],
    };
  }
}
