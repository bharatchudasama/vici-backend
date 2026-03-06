import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { ServeStaticModule } from '@nestjs/serve-static';
import { BullModule } from '@nestjs/bull';
import { join } from 'path';
import { AppController } from './app.controller.js';
import { SupabaseModule } from './supabase/supabase.module.js';
import { LlmModule } from './llm/llm.module.js';
import { AuthModule } from './auth/auth.module.js';
import { GoalsModule } from './goals/goals.module.js';
import { MemoryModule } from './memory/memory.module.js';
import { PersonalizationModule } from './personalization/personalization.module.js';
import { CalendarModule } from './calendar/calendar.module.js';
import { ReshufflingModule } from './reshuffling/reshuffling.module.js';
import { CommunityModule } from './community/community.module.js';
import { MessagingModule } from './messaging/messaging.module.js';
import { TasksModule } from './tasks/tasks.module.js';
import { AgenticModule } from './agentic/agentic.module.js';
import { AnalyticsModule } from './analytics/analytics.module.js';
import { EmailModule } from './email/email.module.js';

@Module({
  imports: [
    // ── Config: load .env globally ────────────────────────────────────
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: '.env',
      cache: true,
    }),

    // ── Static demo UI: serves public/index.html at GET / ─────────────
    ServeStaticModule.forRoot({
      rootPath: join(__dirname, '..', 'public'),
      exclude: ['/api/{*path}'],
    }),

    // ── BullMQ root — Redis connection for all queues ─────────────────
    // Upstash requires explicit TLS options; parse rediss:// URL into ioredis options.
    BullModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const redisUrl = config.get<string>('UPSTASH_REDIS_IOREDIS_URL');
        if (redisUrl?.startsWith('rediss://')) {
          const u = new URL(redisUrl);
          return {
            redis: {
              host: u.hostname,
              port: parseInt(u.port || '6380'),
              password: u.password ? decodeURIComponent(u.password) : undefined,
              tls: { rejectUnauthorized: false },
              maxRetriesPerRequest: 3,
              connectTimeout: 10000,
            },
          };
        }
        return { redis: redisUrl ?? 'redis://localhost:6379' };
      },
    }),

    // ── Infrastructure modules ────────────────────────────────────────
    SupabaseModule, // @Global — available everywhere without re-importing
    LlmModule,
    EmailModule,    // @Global — EmailService available everywhere

    // ── Feature modules ───────────────────────────────────────────────
    AuthModule,
    GoalsModule,
    MemoryModule,
    PersonalizationModule,
    CalendarModule,
    ReshufflingModule,
    CommunityModule,
    MessagingModule,
    TasksModule,
    AgenticModule,
    AnalyticsModule,
  ],
  controllers: [AppController],
  providers: [],
})
export class AppModule {}
