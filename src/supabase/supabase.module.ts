import { Module, Global } from '@nestjs/common';
import { SupabaseService } from './supabase.service.js';

/**
 * SupabaseModule — globally available. Import once in AppModule.
 * All feature modules get SupabaseService injected without re-importing.
 */
@Global()
@Module({
  providers: [SupabaseService],
  exports: [SupabaseService],
})
export class SupabaseModule {}
