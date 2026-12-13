import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { HealthModule } from './health/health.module.js';
import { ReadinessModule } from './database/readiness.module.js';
import { AuthModule } from './auth/auth.module.js';
import { FarmsModule } from './farms/farms.module.js';
import { CopilotModule } from './copilot/copilot.module.js';

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true }), HealthModule, ReadinessModule, AuthModule, FarmsModule, CopilotModule],
})
export class AppModule {}
