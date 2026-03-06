import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
  Logger,
} from '@nestjs/common';
import type { Request } from 'express';
import { SupabaseService } from '../../supabase/supabase.service.js';
import type { AuthUser } from '../interfaces/auth-user.interface.js';

/**
 * SupabaseAuthGuard — validates Supabase JWTs on every protected route.
 *
 * Flow:
 *  1. Extract Bearer token from Authorization header.
 *  2. Call supabase.auth.getUser(token) — validates signature + expiry.
 *  3. Look up user in our users table to get subscription_tier.
 *  4. Inject AuthUser into request.user.
 *
 * Apply at controller level: @UseGuards(SupabaseAuthGuard)
 */
@Injectable()
export class SupabaseAuthGuard implements CanActivate {
  private readonly logger = new Logger(SupabaseAuthGuard.name);

  constructor(private readonly supabase: SupabaseService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const request = ctx
      .switchToHttp()
      .getRequest<Request & { user: AuthUser }>();

    const authHeader = request.headers['authorization'];
    if (!authHeader?.startsWith('Bearer ')) {
      throw new UnauthorizedException(
        'Missing or invalid Authorization header',
      );
    }

    const token = authHeader.slice(7);

    // 1. Validate JWT with Supabase Auth
    const {
      data: { user: authUser },
      error: authError,
    } = await this.supabase.admin.auth.getUser(token);

    if (authError || !authUser) {
      this.logger.warn(
        `JWT validation failed: ${authError?.message ?? 'no user'}`,
      );
      throw new UnauthorizedException('Invalid or expired token');
    }

    // 2. Fetch our users table row (has subscription_tier, name, etc.)
    const { data: dbUser, error: dbError } = await this.supabase.admin
      .from('users')
      .select('id, email, name, subscription_tier')
      .eq('id', authUser.id)
      .single();

    if (dbError || !dbUser) {
      this.logger.warn(`User ${authUser.id} not found in users table`);
      throw new UnauthorizedException('User account not found');
    }

    // 3. Inject into request
    const row = dbUser as {
      id: string;
      email: string;
      name: string;
      subscription_tier: AuthUser['subscription_tier'];
    };

    request.user = {
      id: row.id,
      email: row.email,
      name: row.name,
      subscription_tier: row.subscription_tier,
    };

    return true;
  }
}
