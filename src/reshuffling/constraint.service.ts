import { Injectable } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service.js';
import type {
  HardConstraints,
  SoftPreferences,
} from './interfaces/reshuffle.interface.js';

@Injectable()
export class ConstraintService {
  constructor(private readonly supabase: SupabaseService) {}

  async collectHard(goalId: string, _userId: string): Promise<HardConstraints> {
    const { data: goal } = await this.supabase.admin
      .from('user_goals')
      .select('target_date')
      .eq('id', goalId)
      .single();

    return {
      deadline: new Date(
        (goal as { target_date: string } | null)?.target_date ?? new Date(),
      ),
      max_consec_high_energy_days: 5, // burnout prevention — never schedule >5 consecutive high-energy days
    };
  }

  async collectSoft(userId: string): Promise<SoftPreferences> {
    const { data } = await this.supabase.admin
      .from('user_profiles')
      .select('energy_patterns, optimal_work_hours')
      .eq('user_id', userId)
      .maybeSingle();

    const profile = data as {
      energy_patterns: Record<string, string>;
      optimal_work_hours: { start: string; end: string } | null;
    } | null;

    return {
      energy_patterns:
        profile?.energy_patterns &&
        Object.keys(profile.energy_patterns).length > 0
          ? profile.energy_patterns
          : { morning: 'high', afternoon: 'medium', evening: 'low' },
      working_hours: profile?.optimal_work_hours ?? {
        start: '09:00',
        end: '18:00',
      },
    };
  }
}
