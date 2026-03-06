import { Module } from '@nestjs/common';
import { LlmModule } from '../llm/llm.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { MatchProfileBuilderService } from './match-profile-builder.service.js';
import { MatchingService } from './matching.service.js';
import { FeedService } from './feed.service.js';
import { FeedInteractionService } from './feed-interaction.service.js';
import { SeedService } from './seed.service.js';
import { CohortService } from './cohort.service.js';
import { CircleService } from './circle.service.js';
import { NotificationService } from './notification.service.js';
import { MatchingController } from './matching.controller.js';
import { FeedController } from './feed.controller.js';
import { FeedInteractionController } from './feed-interaction.controller.js';
import { SeedController } from './seed.controller.js';
import { CohortController } from './cohort.controller.js';
import { CircleController } from './circle.controller.js';
import { NotificationController } from './notification.controller.js';

/**
 * CommunityModule — Day 11-16
 *
 * Provides:
 *   MatchProfileBuilderService — builds/rebuilds match_profiles (expertise + needs embeddings)
 *   MatchingService            — semantic matching with SQL pre-filter + pgvector + tag overlap
 *   FeedService                — sigmoid-blend community feed
 *   FeedInteractionService     — post reactions, comments
 *   SeedService                — 30 archetype test users + 8 cohorts for manual testing
 *   CohortService              — cohort CRUD, join/leave, channels, admin management, discovery
 *   CircleService              — DM + group circles, auto-creation on match accept
 *   NotificationService        — lightweight in-app notifications
 *
 * Exports MatchProfileBuilderService + FeedService + CohortService + FeedInteractionService
 * so other modules can use them.
 */
@Module({
  imports: [
    LlmModule, // Provides LlmRouterService (embeddings + TAG_EXTRACTION)
    AuthModule, // Provides SupabaseAuthGuard
  ],
  controllers: [
    MatchingController,
    FeedController,
    FeedInteractionController,
    SeedController,
    CohortController,
    CircleController,
    NotificationController,
  ],
  providers: [
    NotificationService, // No deps on other community services — declare first
    CohortService,
    CircleService,
    MatchingService,
    MatchProfileBuilderService,
    FeedService,
    FeedInteractionService,
    SeedService,
  ],
  exports: [
    MatchProfileBuilderService,
    FeedService,
    CohortService,
    FeedInteractionService,
  ],
})
export class CommunityModule {}
