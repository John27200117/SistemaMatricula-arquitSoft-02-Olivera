import { Module } from '@nestjs/common';
import { PrismaModule } from '../../shared/infrastructure/prisma.module.js';
import { SupabaseAuthModule } from '../../shared/infrastructure/auth/supabase-auth.module.js';
import { AuthController } from './presentation/auth.controller.js';
import { GuardianRegistrationController } from './presentation/guardian-registration.controller.js';

@Module({
  imports: [PrismaModule, SupabaseAuthModule],
  controllers: [AuthController, GuardianRegistrationController],
})
export class AuthModule {}
