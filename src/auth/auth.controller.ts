import {
  Controller,
  Post,
  Get,
  Body,
  Query,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { AuthService } from './auth.service.js';
import { SupabaseService } from '../supabase/supabase.service.js';
import { RegisterDto } from './dto/register.dto.js';
import { LoginDto } from './dto/login.dto.js';
import { SupabaseAuthGuard } from './guards/supabase-auth.guard.js';
import { CurrentUser } from './decorators/current-user.decorator.js';
import type { AuthUser } from './interfaces/auth-user.interface.js';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly supabase: SupabaseService,
  ) {}

  /** POST /api/v1/auth/register */
  @Post('register')
  @HttpCode(HttpStatus.CREATED)
  register(@Body() dto: RegisterDto) {
    return this.authService.register(dto);
  }

  /** POST /api/v1/auth/login */
  @Post('login')
  @HttpCode(HttpStatus.OK)
  login(@Body() dto: LoginDto) {
    return this.authService.login(dto);
  }

  /** GET /api/v1/auth/me */
  @Get('me')
  @UseGuards(SupabaseAuthGuard)
  getMe(@CurrentUser() user: AuthUser) {
    return this.authService.getMe(user);
  }

  /**
   * GET /api/v1/auth/users/search?q=name
   * Search for other users by name (for adding to circle, etc.)
   * Returns up to 10 results, excludes the calling user.
   */
  @Get('users/search')
  @UseGuards(SupabaseAuthGuard)
  async searchUsers(
    @CurrentUser() user: AuthUser,
    @Query('q') q: string,
  ): Promise<Array<{ id: string; name: string; email: string }>> {
    if (!q || q.trim().length < 2) return [];
    const { data } = await this.supabase.admin
      .from('users')
      .select('id, name, email')
      .ilike('name', `%${q.trim()}%`)
      .neq('id', user.id)
      .limit(10);
    return (data ?? []) as Array<{ id: string; name: string; email: string }>;
  }
}
