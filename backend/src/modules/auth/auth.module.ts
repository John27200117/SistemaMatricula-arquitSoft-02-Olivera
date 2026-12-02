import { Module } from '@nestjs/common';
import { PrismaModule } from '../../shared/infrastructure/prisma.module.js';
import { SupabaseAuthModule } from '../../shared/infrastructure/auth/supabase-auth.module.js';
import { AuthController } from './presentation/auth.controller.js';

@Module({
  imports: [PrismaModule, SupabaseAuthModule],
  controllers: [AuthController],
})
export class AuthModule {}
