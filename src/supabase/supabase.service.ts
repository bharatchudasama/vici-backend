import { Injectable, OnModuleInit, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createClient, SupabaseClient } from '@supabase/supabase-js';

/**
 * SupabaseService — provides a singleton Supabase admin client.
 *
 * Uses the service role key (bypasses RLS) for all server-side operations.
 * Feature services MUST filter by user_id in every query — never expose
 * unfiltered table access to end-users.
 */
@Injectable()
export class SupabaseService implements OnModuleInit {
  private readonly logger = new Logger(SupabaseService.name);
  private _admin!: SupabaseClient;

  constructor(private readonly config: ConfigService) {}

  onModuleInit(): void {
    const url = this.config.getOrThrow<string>('SUPABASE_URL');
    const key = this.config.getOrThrow<string>('SUPABASE_SERVICE_ROLE_KEY');

    this._admin = createClient(url, key, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });

    this.logger.log('Supabase admin client initialized');
  }

  /** Service-role client. Use for all server-side DB and Auth operations. */
  get admin(): SupabaseClient {
    return this._admin;
  }
}
