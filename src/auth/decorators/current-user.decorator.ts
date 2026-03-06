import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import type { AuthUser } from '../interfaces/auth-user.interface.js';

/**
 * @CurrentUser() — extracts the validated AuthUser from the request.
 * Requires SupabaseAuthGuard to have run on the route.
 *
 * Usage:
 *   @Get('me')
 *   @UseGuards(SupabaseAuthGuard)
 *   getMe(@CurrentUser() user: AuthUser) { ... }
 */
export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthUser => {
    const request = ctx
      .switchToHttp()
      .getRequest<Request & { user: AuthUser }>();
    return request.user;
  },
);
