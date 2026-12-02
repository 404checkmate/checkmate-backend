import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';

import configuration from './config/configuration';
import { validateEnv } from './config/validation';

import { PrismaModule } from './infra/prisma/prisma.module';
import { SupabaseModule } from './infra/supabase/supabase.module';

import { SupabaseJwtGuard } from './common/guards/supabase-jwt.guard';
import { ClientIpThrottlerGuard } from './common/guards/client-ip-throttler.guard';
import { LoggingInterceptor } from './common/interceptors/logging.interceptor';

import { HealthModule } from './modules/health/health.module';
import { AuthModule } from './modules/auth/auth.module';
import { UsersModule } from './modules/users/users.module';
import { MasterModule } from './modules/master/master.module';
import { TripsModule } from './modules/trips/trips.module';
import { ChecklistsModule } from './modules/checklists/checklists.module';
import { LlmModule } from './modules/llm/llm.module';
import { AnalyticsModule } from './modules/analytics/analytics.module';
import { GuideArchivesModule } from './modules/guide-archives/guide-archives.module';
import { AdminMetricsModule } from './modules/admin-metrics/admin-metrics.module';
import { FriendsModule } from './modules/friends/friends.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { AffiliateLinksModule } from './modules/affiliate-links/affiliate-links.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      load: [configuration],
      validate: validateEnv,
    }),
    ThrottlerModule.forRoot([
      { name: 'default', ttl: 60_000, limit: 60 },
    ]),
    PrismaModule,
    SupabaseModule,

    HealthModule,
    AuthModule,
    UsersModule,
    MasterModule,
    TripsModule,
    ChecklistsModule,
    LlmModule,
    AnalyticsModule,
    GuideArchivesModule,
    AdminMetricsModule,
    FriendsModule,
    NotificationsModule,
    AffiliateLinksModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: SupabaseJwtGuard },
    { provide: APP_GUARD, useClass: ClientIpThrottlerGuard },
    { provide: APP_INTERCEPTOR, useClass: LoggingInterceptor },
  ],
})
export class AppModule {}
