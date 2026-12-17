import {
  Controller, ForbiddenException, Headers, HttpCode, NotFoundException,
  Post, UnauthorizedException,
} from '@nestjs/common';
import { SupabaseAuthService } from '../../../shared/infrastructure/auth/supabase-auth.service.js';
import { PrismaService } from '../../../shared/infrastructure/prisma.service.js';

@Controller('auth')
export class GuardianRegistrationController {
  constructor(private readonly auth: SupabaseAuthService, private readonly db: PrismaService) {}

  @Post('guardian')
  @HttpCode(204)
  async register(@Headers('authorization') authorization?: string): Promise<void> {
    if (process.env.GUARDIAN_SIGNUP_ENABLED !== 'true') throw new NotFoundException();
    const token = /^Bearer (\S+)$/i.exec(authorization ?? '')?.[1];
    if (!token) throw new UnauthorizedException();
    const user = await this.auth.verifyAccessToken(token);
    if (!user.email || !user.email_confirmed_at || user.is_anonymous ||
        user.app_metadata?.provider !== 'email') throw new ForbiddenException();

    // Nunca añadir permisos a cuentas existentes, incluidas las deshabilitadas.
    const where = { authSubject: user.id };
    const select = { id: true };
    if (await this.db.userAccount.findUnique({ where, select })) return;
    try {
      await this.db.userAccount.create({
        data: {
          authSubject: user.id,
          userRoles: { create: { role: { connect: { code: 'APODERADO' } } } },
        },
        select,
      });
    } catch (error) {
      // Dos pestañas pueden confirmar a la vez. Solo aceptar la misma identidad.
      if ((error as { code?: string })?.code !== 'P2002' ||
          !(await this.db.userAccount.findUnique({ where, select }))) throw error;
    }
  }
}
