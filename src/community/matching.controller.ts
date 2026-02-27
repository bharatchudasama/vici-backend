import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  ParseUUIDPipe,
  UseGuards,
  HttpCode,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { MatchingService } from './matching.service.js';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { AuthUser } from '../auth/interfaces/auth-user.interface.js';

@Controller('matches')
@UseGuards(SupabaseAuthGuard)
export class MatchingController {
  private readonly logger = new Logger(MatchingController.name);

  constructor(private readonly matchingService: MatchingService) {}

  /**
   * GET /api/v1/matches/suggestions
   * Find top 2 mentorship matches for the authenticated user.
   * Runs expire stale → SQL filter → pgvector rank → skill bonus → tag bonus.
   */
  @Get('suggestions')
  async getSuggestions(@CurrentUser() user: AuthUser) {
    // Suggestion algorithm is identical for all tiers.
    // Premium's extra capability = manual search/discover (future endpoint, Day 14+).
    return this.matchingService.findMatches(user.id, 2);
  }

  /**
   * GET /api/v1/matches/connections
   * List all accepted matches where user is seeker or mentor.
   */
  @Get('connections')
  getConnections(@CurrentUser() user: AuthUser) {
    return this.matchingService.getConnections(user.id);
  }

  /**
   * GET /api/v1/matches/requests
   * List pending match requests where user is the matched_id.
   */
  @Get('requests')
  getPendingRequests(@CurrentUser() user: AuthUser) {
    return this.matchingService.getPendingRequests(user.id);
  }

  /**
   * POST /api/v1/matches/:matchId/accept
   * Seeker accepts a suggested match → status moves to 'pending'.
   * Matched user will be notified (Day 18).
   */
  @Post(':matchId/accept')
  @HttpCode(HttpStatus.OK)
  acceptMatch(
    @CurrentUser() user: AuthUser,
    @Param('matchId', ParseUUIDPipe) matchId: string,
  ) {
    return this.matchingService.acceptMatch(matchId, user.id);
  }

  /**
   * POST /api/v1/matches/:matchId/reject
   * Seeker rejects a suggested match → status moves to 'rejected'.
   * Rejected pairs can be re-suggested after expiry.
   */
  @Post(':matchId/reject')
  @HttpCode(HttpStatus.OK)
  rejectMatch(
    @CurrentUser() user: AuthUser,
    @Param('matchId', ParseUUIDPipe) matchId: string,
  ) {
    return this.matchingService.rejectSuggestion(matchId, user.id);
  }

  /**
   * POST /api/v1/matches/:matchId/respond
   * Matched user accepts or declines a connection request.
   * Body: { accept: boolean }
   * Accept → status='accepted' + Circle created (Day 13)
   * Decline → status='rejected'
   */
  @Post(':matchId/respond')
  @HttpCode(HttpStatus.OK)
  respondToRequest(
    @CurrentUser() user: AuthUser,
    @Param('matchId', ParseUUIDPipe) matchId: string,
    @Body('accept') accept: boolean,
  ) {
    return this.matchingService.respondToRequest(matchId, user.id, accept);
  }
}
