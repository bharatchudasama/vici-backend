import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ServeStaticModule } from '@nestjs/serve-static';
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

    // ── Infrastructure modules ────────────────────────────────────────
    SupabaseModule, // @Global — available everywhere without re-importing
    LlmModule,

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
  ],
  controllers: [AppController],
  providers: [],
})
export class AppModule {}
