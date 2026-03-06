import { Injectable, Logger } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service.js';
import type { FreeSlot } from '../llm/prompts/daily-schedule.prompt.js';

export interface CalendarEvent {
  id: string;
  date: string;
  start_time: string;
  end_time: string;
  title: string;
  event_type: 'busy' | 'free';
  duration_minutes: number;
}

export interface CalendarState {
  from_date: string;
  to_date: string;
  busy_blocks: CalendarEvent[];
  free_slots: FreeSlot[];
}

interface BusyBlock {
  day?: string; // 'monday' ... 'sunday' (recurring)
  date?: string; // ISO date (one-off)
  start: string;
  end: string;
  title: string;
  recurring?: boolean;
}

// Working hours window used for free-slot calculation
const WORK_START = '09:00';
const WORK_END = '18:00';

// Day-of-week name mapping (getDay() → lowercase name)
const DOW = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
] as const;

@Injectable()
export class CalendarService {
  private readonly logger = new Logger(CalendarService.name);

  constructor(private readonly supabase: SupabaseService) {}

  /**
   * Seed 14 days of realistic mock calendar events for a user.
   * Clears existing mock events first (idempotent).
   * Pattern: Mon–Fri standup 9-9:30, lunch 12-13, 1:1 Tue/Thu 14-15, team sync Fri 15-16.
   */
  async seedMock(userId: string): Promise<void> {
    // Wipe existing mock events
    await this.supabase.admin
      .from('calendar_snapshots')
      .delete()
      .eq('user_id', userId)
      .eq('source', 'mock');

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const inserts: Array<{
      user_id: string;
      date: string;
      start_time: string;
      end_time: string;
      title: string;
      event_type: 'busy';
      source: 'mock';
    }> = [];

    for (let d = 0; d < 14; d++) {
      const day = new Date(today);
      day.setDate(today.getDate() + d);
      const dow = day.getDay(); // 0=Sun, 6=Sat
      if (dow === 0 || dow === 6) continue; // skip weekends

      const dateStr = day.toISOString().slice(0, 10);

      // Standup Mon–Fri 9:00–9:30
      inserts.push({
        user_id: userId,
        date: dateStr,
        start_time: '09:00',
        end_time: '09:30',
        title: 'Standup',
        event_type: 'busy',
        source: 'mock',
      });
      // Lunch Mon–Fri 12:00–13:00
      inserts.push({
        user_id: userId,
        date: dateStr,
        start_time: '12:00',
        end_time: '13:00',
        title: 'Lunch',
        event_type: 'busy',
        source: 'mock',
      });
      // 1:1 Tue + Thu 14:00–15:00
      if (dow === 2 || dow === 4) {
        inserts.push({
          user_id: userId,
          date: dateStr,
          start_time: '14:00',
          end_time: '15:00',
          title: '1:1 Meeting',
          event_type: 'busy',
          source: 'mock',
        });
      }
      // Team Sync Fri 15:00–16:00
      if (dow === 5) {
        inserts.push({
          user_id: userId,
          date: dateStr,
          start_time: '15:00',
          end_time: '16:00',
          title: 'Team Sync',
          event_type: 'busy',
          source: 'mock',
        });
      }
    }

    if (inserts.length > 0) {
      const { error } = await this.supabase.admin
        .from('calendar_snapshots')
        .insert(inserts);

      if (error) {
        this.logger.error(`Mock calendar seed failed: ${error.message}`);
      } else {
        this.logger.log(
          `Seeded ${inserts.length} mock events for user ${userId}`,
        );
      }
    }
  }

  /**
   * Get calendar state for a date range.
   * Returns busy blocks from calendar_snapshots PLUS recurring busy_blocks
   * from user_profiles, and computes free slots by inverting.
   */
  async getState(
    userId: string,
    fromDate: string,
    toDate: string,
  ): Promise<CalendarState> {
    const busyFromDb = await this.getBusyFromDb(userId, fromDate, toDate);
    const busyFromProfile = await this.getBusyFromProfile(
      userId,
      fromDate,
      toDate,
    );
    const allBusy = [...busyFromDb, ...busyFromProfile];

    const freeSlots = this.computeFreeSlots(allBusy, fromDate, toDate);

    return {
      from_date: fromDate,
      to_date: toDate,
      busy_blocks: allBusy,
      free_slots: freeSlots,
    };
  }

  /**
   * Get free slots for a specific week, suitable for the DAILY_SCHEDULE LLM.
   */
  async getWeekFreeSlots(
    userId: string,
    weekStart: string,
    weekEnd: string,
  ): Promise<FreeSlot[]> {
    const state = await this.getState(userId, weekStart, weekEnd);
    return state.free_slots;
  }

  // ── Private helpers ──────────────────────────────────────────────────────

  private async getBusyFromDb(
    userId: string,
    fromDate: string,
    toDate: string,
  ): Promise<CalendarEvent[]> {
    const { data } = await this.supabase.admin
      .from('calendar_snapshots')
      .select('id, date, start_time, end_time, title')
      .eq('user_id', userId)
      .eq('event_type', 'busy')
      .gte('date', fromDate)
      .lte('date', toDate)
      .order('date')
      .order('start_time');

    return (data ?? []).map(
      (r: {
        id: string;
        date: string;
        start_time: string;
        end_time: string;
        title: string;
      }) => ({
        id: r.id,
        date: r.date,
        start_time: r.start_time,
        end_time: r.end_time,
        title: r.title,
        event_type: 'busy' as const,
        duration_minutes: this.minutesBetween(r.start_time, r.end_time),
      }),
    );
  }

  private async getBusyFromProfile(
    userId: string,
    fromDate: string,
    toDate: string,
  ): Promise<CalendarEvent[]> {
    const { data } = await this.supabase.admin
      .from('user_profiles')
      .select('busy_blocks')
      .eq('user_id', userId)
      .maybeSingle();

    const busyBlocks: BusyBlock[] =
      (data as { busy_blocks: BusyBlock[] } | null)?.busy_blocks ?? [];
    const results: CalendarEvent[] = [];

    // Expand recurring blocks across the date range
    const from = new Date(fromDate);
    const to = new Date(toDate);

    for (let d = new Date(from); d <= to; d.setDate(d.getDate() + 1)) {
      const dateStr = d.toISOString().slice(0, 10);
      const dayName = DOW[d.getDay()];

      for (const block of busyBlocks) {
        const matches =
          block.date === dateStr ||
          (block.recurring !== false && block.day === dayName);
        if (!matches) continue;

        results.push({
          id: `profile-${dateStr}-${block.start}`,
          date: dateStr,
          start_time: block.start,
          end_time: block.end,
          title: block.title,
          event_type: 'busy',
          duration_minutes: this.minutesBetween(block.start, block.end),
        });
      }
    }

    return results;
  }

  /**
   * Compute free slots within WORK_START–WORK_END minus busy blocks,
   * splitting across weekdays only.
   */
  private computeFreeSlots(
    busyBlocks: CalendarEvent[],
    fromDate: string,
    toDate: string,
  ): FreeSlot[] {
    const from = new Date(fromDate);
    const to = new Date(toDate);
    const slots: FreeSlot[] = [];

    for (let d = new Date(from); d <= to; d.setDate(d.getDate() + 1)) {
      const dow = d.getDay();
      if (dow === 0 || dow === 6) continue; // weekends off

      const dateStr = d.toISOString().slice(0, 10);
      const dayBusy = busyBlocks
        .filter((b) => b.date === dateStr)
        .sort((a, b) => a.start_time.localeCompare(b.start_time));

      // Walk through working hours, subtract busy blocks
      let cursor = this.timeToMinutes(WORK_START);
      const workEnd = this.timeToMinutes(WORK_END);

      for (const block of dayBusy) {
        const bStart = this.timeToMinutes(block.start_time);
        const bEnd = this.timeToMinutes(block.end_time);

        if (cursor < bStart) {
          const dur = bStart - cursor;
          if (dur >= 30) {
            // only slots ≥ 30 min are useful
            slots.push({
              date: dateStr,
              start_time: this.minutesToTime(cursor),
              end_time: this.minutesToTime(bStart),
              duration_minutes: dur,
            });
          }
        }
        cursor = Math.max(cursor, bEnd);
      }

      if (cursor < workEnd) {
        const dur = workEnd - cursor;
        if (dur >= 30) {
          slots.push({
            date: dateStr,
            start_time: this.minutesToTime(cursor),
            end_time: this.minutesToTime(workEnd),
            duration_minutes: dur,
          });
        }
      }
    }

    return slots;
  }

  private minutesBetween(start: string, end: string): number {
    return this.timeToMinutes(end) - this.timeToMinutes(start);
  }

  private timeToMinutes(time: string): number {
    const [h, m] = time.split(':').map(Number);
    return (h ?? 0) * 60 + (m ?? 0);
  }

  private minutesToTime(minutes: number): string {
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }
}
