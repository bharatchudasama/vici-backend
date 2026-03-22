import {
  Injectable,
  ConflictException,
  UnauthorizedException,
  Logger,
  InternalServerErrorException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createClient } from '@supabase/supabase-js';
import { SupabaseService } from '../supabase/supabase.service.js';
import { EmailService } from '../email/email.service.js';
import type { RegisterDto } from './dto/register.dto.js';
import type { LoginDto } from './dto/login.dto.js';
import type { AuthUser } from './interfaces/auth-user.interface.js';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly supabase: SupabaseService,
    private readonly config: ConfigService,
    private readonly email: EmailService,
  ) {}

  async register(dto: RegisterDto): Promise<{ user: AuthUser }> {
    // 1. Create user in Supabase Auth (email auto-confirmed for MVP)
    const { data: authData, error: authError } =
      await this.supabase.admin.auth.admin.createUser({
        email: dto.email,
        password: dto.password,
        email_confirm: true,
        user_metadata: { name: dto.name },
      });

    if (authError) {
      const msg = authError.message.toLowerCase();
      // Supabase GoTrue returns various messages for duplicate users across versions:
      // "User already registered", "Email address already registered", "User already exists"
      if (
        msg.includes('already registered') ||
        msg.includes('already exists') ||
        msg.includes('email address not authorized') ||
        (authError as unknown as { status?: number }).status === 422
      ) {
        throw new ConflictException(
          'An account with this email already exists',
        );
      }
      this.logger.error(`Auth createUser failed: ${authError.message}`);
      throw new InternalServerErrorException('Failed to create account');
    }

    // Guard against Supabase returning an existing user without an error (edge case in some versions)
    if (!authData?.user) {
      throw new InternalServerErrorException('Failed to create account');
    }

    const authUser = authData.user;

    // 2. Create row in our users table
    const { error: dbError } = await this.supabase.admin.from('users').insert({
      id: authUser.id,
      email: dto.email,
      name: dto.name,
    });

    if (dbError) {
      // Check if the error is a duplicate — if so, the auth user already existed; do NOT delete them
      const isEmailDuplicate =
        dbError.code === '23505' || // PostgreSQL unique violation
        dbError.message.toLowerCase().includes('duplicate') ||
        dbError.message.toLowerCase().includes('unique');
      if (isEmailDuplicate) {
        throw new ConflictException(
          'An account with this email already exists',
        );
      }
      // Only rollback (delete) if this was a genuinely new auth user
      await this.supabase.admin.auth.admin.deleteUser(authUser.id);
      this.logger.error(`Users table insert failed: ${dbError.message}`);
      throw new InternalServerErrorException('Failed to create user profile');
    }

    // 3. Create user_profile row with agent email handle
    const agentEmailHandle = await this.generateEmailHandle(dto.name);
    await this.supabase.admin
      .from('user_profiles')
      .insert({ user_id: authUser.id, agent_email_handle: agentEmailHandle });

    // 4. Create empty public_profile row
    await this.supabase.admin
      .from('public_profiles')
      .insert({ user_id: authUser.id });

    // 5. Send welcome email (fire-and-forget — don't fail registration if email fails)
    setImmediate(() => {
      void this.email
        .sendEmail({
          to: dto.email,
          subject: `Welcome to VICI, ${dto.name.split(' ')[0]}!`,
          text: [
            `Hey ${dto.name.split(' ')[0]},`,
            '',
            `Welcome to VICI — your AI execution partner.`,
            '',
            `Your agent email handle is ${agentEmailHandle}@assistant.vici.to. ` +
              `This is how VICI sends emails on your behalf when you ask it to.`,
            '',
            `To get started: open the app and capture your first goal. VICI will break it ` +
              `down into a week-by-week plan and immediately start researching what you need to get started.`,
            '',
            `— The VICI team`,
          ].join('\n'),
        })
        .catch((err: unknown) => {
          this.logger.warn(`Welcome email failed for ${dto.email}: ${String(err)}`);
        });
    });

    return {
      user: {
        id: authUser.id,
        email: dto.email,
        name: dto.name,
        subscription_tier: 'free',
      },
    };
  }

  /** Slugify a name into a unique email handle, e.g. "Rudra Bhardwaj" → "rudra_bhardwaj" */
  private async generateEmailHandle(name: string): Promise<string> {
    const base = name
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 24);

    // Check uniqueness; append random hex suffix on collision
    let handle = base;
    let attempts = 0;
    while (attempts < 5) {
      const { data } = await this.supabase.admin
        .from('user_profiles')
        .select('user_id')
        .eq('agent_email_handle', handle)
        .maybeSingle();
      if (!data) return handle;
      handle = `${base}_${Math.random().toString(16).slice(2, 6)}`;
      attempts++;
    }
    return handle;
  }

  async getMe(user: AuthUser): Promise<{
    user: AuthUser;
    skill_levels: Array<{
      domain: string;
      subdomain: string;
      skill_level: number;
    }>;
  }> {
    const { data } = await this.supabase.admin
      .from('user_skill_levels')
      .select('domain, subdomain, skill_level')
      .eq('user_id', user.id)
      .order('domain')
      .order('subdomain');

    const skill_levels = (data ?? []) as Array<{
      domain: string;
      subdomain: string;
      skill_level: number;
    }>;

    return { user, skill_levels };
  }

  async login(
    dto: LoginDto,
  ): Promise<{ accessToken: string; refreshToken: string; user: AuthUser }> {
    // Use a throwaway client for signInWithPassword to avoid polluting the
    // singleton admin client's in-memory session, which would cause subsequent
    // PostgREST calls to use the user JWT instead of the service-role key.
    const throwawayClient = createClient(
      this.config.getOrThrow<string>('SUPABASE_URL'),
      this.config.getOrThrow<string>('SUPABASE_SERVICE_ROLE_KEY'),
      { auth: { autoRefreshToken: false, persistSession: false } },
    );
    const { data, error } = await throwawayClient.auth.signInWithPassword({
      email: dto.email,
      password: dto.password,
    });

    if (error || !data.session) {
      throw new UnauthorizedException('Invalid email or password');
    }

    // Fetch our users table row
    const { data: dbUser, error: dbError } = await this.supabase.admin
      .from('users')
      .select('id, email, name, subscription_tier')
      .eq('id', data.user.id)
      .single();

    if (dbError || !dbUser) {
      throw new UnauthorizedException('User account not found');
    }

    const row = dbUser as {
      id: string;
      email: string;
      name: string;
      subscription_tier: AuthUser['subscription_tier'];
    };

    return {
      accessToken: data.session.access_token,
      refreshToken: data.session.refresh_token,
      user: {
        id: row.id,
        email: row.email,
        name: row.name,
        subscription_tier: row.subscription_tier,
      },
    };
  }
}
