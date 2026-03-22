/**
 * IntegrationReaderService
 *
 * Reads historical data from connected integrations.
 * All methods call OAuthService.getValidToken() first.
 * Returns null/empty if not connected or token unavailable.
 */
import { Injectable, Logger } from '@nestjs/common';
import { OAuthService } from './oauth.service.js';

export interface StravaActivity {
  type: string;
  name: string;
  distance_km: number;
  moving_time_min: number;
  start_date: string;
}

export interface StravaHistory {
  activities: StravaActivity[];
  total_distance_km: number;
  total_activities: number;
}

export interface GitHubPush {
  repo: string;
  commit_count: number;
  date: string;
}

export interface GitHubActivity {
  pushes: GitHubPush[];
  prs_merged: number;
  repos_active: string[];
  commits_total: number;
}

export interface CalendarBlock {
  start: string;
  end: string;
  summary: string;
}

export interface CalendarEvents {
  busy_blocks: CalendarBlock[];
  focus_hours_available: number;
  events_count: number;
}

export interface NotionTask {
  title: string;
  status: string;
  due_date?: string;
}

export interface NotionTasks {
  tasks: NotionTask[];
  database_id?: string;
}

export interface LinearIssue {
  title: string;
  state: string;
  completed_at?: string;
  updated_at: string;
}

export interface LinearIssues {
  issues: LinearIssue[];
  completed_this_week: number;
  in_progress: number;
}

@Injectable()
export class IntegrationReaderService {
  private readonly logger = new Logger(IntegrationReaderService.name);

  constructor(private readonly oauth: OAuthService) {}

  async readStravaHistory(userId: string, days = 30): Promise<StravaHistory | null> {
    const token = await this.oauth.getValidToken(userId, 'strava');
    if (!token) return null;

    try {
      const after = Math.floor((Date.now() - days * 86_400_000) / 1000);
      const res = await fetch(
        `https://www.strava.com/api/v3/athlete/activities?per_page=50&after=${after}`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      if (!res.ok) throw new Error(`Strava API ${res.status}`);
      const data = await res.json() as Array<Record<string, unknown>>;

      const activities: StravaActivity[] = data.map((a) => ({
        type: String(a.type ?? 'Unknown'),
        name: String(a.name ?? ''),
        distance_km: Math.round((Number(a.distance ?? 0) / 1000) * 10) / 10,
        moving_time_min: Math.round(Number(a.moving_time ?? 0) / 60),
        start_date: String(a.start_date ?? ''),
      }));

      await this.oauth.markSynced(userId, 'strava');
      return {
        activities,
        total_distance_km: Math.round(activities.reduce((s, a) => s + a.distance_km, 0) * 10) / 10,
        total_activities: activities.length,
      };
    } catch (err) {
      this.logger.warn(`[IntegrationReader] Strava read failed for user=${userId}: ${(err as Error).message}`);
      return null;
    }
  }

  async readGithubActivity(userId: string, days = 30): Promise<GitHubActivity | null> {
    const token = await this.oauth.getValidToken(userId, 'github');
    if (!token) return null;

    try {
      // Fetch authenticated user login first
      const userRes = await fetch('https://api.github.com/user', {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' },
      });
      if (!userRes.ok) throw new Error(`GitHub user API ${userRes.status}`);
      const userInfo = await userRes.json() as Record<string, unknown>;
      const login = String(userInfo.login ?? '');

      // Fetch events (up to 100)
      const eventsRes = await fetch(
        `https://api.github.com/users/${login}/events?per_page=100`,
        { headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' } },
      );
      if (!eventsRes.ok) throw new Error(`GitHub events API ${eventsRes.status}`);
      const events = await eventsRes.json() as Array<Record<string, unknown>>;

      const cutoff = new Date(Date.now() - days * 86_400_000).toISOString();
      const recent = events.filter((e) => String(e.created_at ?? '') >= cutoff);

      const pushes: GitHubPush[] = [];
      let prsMerged = 0;
      const repoSet = new Set<string>();

      for (const ev of recent) {
        const repo = (ev.repo as Record<string, unknown>)?.name as string ?? '';
        if (ev.type === 'PushEvent') {
          const commits = (ev.payload as Record<string, unknown>)?.commits;
          const commitCount = Array.isArray(commits) ? commits.length : 0;
          pushes.push({ repo, commit_count: commitCount, date: String(ev.created_at ?? '') });
          if (repo) repoSet.add(repo);
        } else if (
          ev.type === 'PullRequestEvent' &&
          (ev.payload as Record<string, unknown>)?.action === 'closed' &&
          (ev.payload as Record<string, unknown>)?.pull_request
        ) {
          const pr = (ev.payload as Record<string, unknown>).pull_request as Record<string, unknown>;
          if (pr.merged) prsMerged++;
          if (repo) repoSet.add(repo);
        }
      }

      await this.oauth.markSynced(userId, 'github');
      return {
        pushes,
        prs_merged: prsMerged,
        repos_active: [...repoSet],
        commits_total: pushes.reduce((s, p) => s + p.commit_count, 0),
      };
    } catch (err) {
      this.logger.warn(`[IntegrationReader] GitHub read failed for user=${userId}: ${(err as Error).message}`);
      return null;
    }
  }

  async readGoogleCalendarEvents(userId: string, days = 7): Promise<CalendarEvents | null> {
    const token = await this.oauth.getValidToken(userId, 'google_calendar');
    if (!token) return null;

    try {
      const now = new Date().toISOString();
      const end = new Date(Date.now() + days * 86_400_000).toISOString();
      const params = new URLSearchParams({
        timeMin: now,
        timeMax: end,
        singleEvents: 'true',
        orderBy: 'startTime',
        maxResults: '50',
      });

      const res = await fetch(
        `https://www.googleapis.com/calendar/v3/calendars/primary/events?${params}`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      if (!res.ok) throw new Error(`Google Calendar API ${res.status}`);
      const data = await res.json() as Record<string, unknown>;
      const items = (data.items ?? []) as Array<Record<string, unknown>>;

      const busy_blocks: CalendarBlock[] = items.map((ev) => {
        const start = (ev.start as Record<string, string>)?.dateTime ?? (ev.start as Record<string, string>)?.date ?? '';
        const end = (ev.end as Record<string, string>)?.dateTime ?? (ev.end as Record<string, string>)?.date ?? '';
        return { start, end, summary: String(ev.summary ?? 'Busy') };
      });

      // Rough focus hours calc: 8 working hours/day × days − busy hours
      const busyHours = busy_blocks.reduce((s, b) => {
        const dur = (new Date(b.end).getTime() - new Date(b.start).getTime()) / 3_600_000;
        return s + Math.min(dur, 8);
      }, 0);
      const focus_hours_available = Math.max(0, 8 * days - busyHours);

      await this.oauth.markSynced(userId, 'google_calendar');
      return { busy_blocks, focus_hours_available: Math.round(focus_hours_available * 10) / 10, events_count: items.length };
    } catch (err) {
      this.logger.warn(`[IntegrationReader] Google Calendar read failed for user=${userId}: ${(err as Error).message}`);
      return null;
    }
  }

  async readNotionTasks(userId: string): Promise<NotionTasks | null> {
    const token = await this.oauth.getValidToken(userId, 'notion');
    if (!token) return null;

    try {
      // Search for the first database with tasks
      const searchRes = await fetch('https://api.notion.com/v1/search', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Notion-Version': '2022-06-28',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ filter: { value: 'database', property: 'object' }, page_size: 1 }),
      });

      if (!searchRes.ok) throw new Error(`Notion search API ${searchRes.status}`);
      const searchData = await searchRes.json() as Record<string, unknown>;
      const results = searchData.results as Array<Record<string, unknown>>;
      if (!results || results.length === 0) return { tasks: [] };

      const databaseId = String(results[0].id ?? '');

      const queryRes = await fetch(`https://api.notion.com/v1/databases/${databaseId}/query`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Notion-Version': '2022-06-28',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ page_size: 50 }),
      });

      if (!queryRes.ok) throw new Error(`Notion query API ${queryRes.status}`);
      const queryData = await queryRes.json() as Record<string, unknown>;
      const pages = (queryData.results ?? []) as Array<Record<string, unknown>>;

      const tasks: NotionTask[] = pages.map((page) => {
        const props = (page.properties ?? {}) as Record<string, Record<string, unknown>>;
        const titleProp = Object.values(props).find((p) => p.type === 'title') as Record<string, unknown> | undefined;
        const titleArr = (titleProp?.title ?? []) as Array<Record<string, unknown>>;
        const title = titleArr.map((t) => t.plain_text ?? '').join('') || 'Untitled';
        const statusProp = props['Status'] ?? props['status'];
        const status = String((statusProp?.status as Record<string, unknown>)?.name ?? (statusProp?.select as Record<string, unknown>)?.name ?? 'Unknown');
        return { title, status };
      });

      await this.oauth.markSynced(userId, 'notion');
      return { tasks, database_id: databaseId };
    } catch (err) {
      this.logger.warn(`[IntegrationReader] Notion read failed for user=${userId}: ${(err as Error).message}`);
      return null;
    }
  }

  async readLinearIssues(userId: string): Promise<LinearIssues | null> {
    const token = await this.oauth.getValidToken(userId, 'linear');
    if (!token) return null;

    try {
      const query = `{
        issues(first: 50, filter: { assignee: { isMe: { eq: true } } }) {
          nodes {
            title
            state { name }
            completedAt
            updatedAt
          }
        }
      }`;

      const res = await fetch('https://api.linear.app/graphql', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ query }),
      });

      if (!res.ok) throw new Error(`Linear API ${res.status}`);
      const data = await res.json() as Record<string, unknown>;
      const nodes = ((data.data as Record<string, unknown>)?.issues as Record<string, unknown>)?.nodes ?? [];
      const weekAgo = new Date(Date.now() - 7 * 86_400_000).toISOString();

      const issues: LinearIssue[] = (nodes as Array<Record<string, unknown>>).map((n) => ({
        title: String(n.title ?? ''),
        state: String((n.state as Record<string, unknown>)?.name ?? ''),
        completed_at: n.completedAt ? String(n.completedAt) : undefined,
        updated_at: String(n.updatedAt ?? ''),
      }));

      await this.oauth.markSynced(userId, 'linear');
      return {
        issues,
        completed_this_week: issues.filter((i) => i.completed_at && i.completed_at >= weekAgo).length,
        in_progress: issues.filter((i) => i.state.toLowerCase().includes('progress')).length,
      };
    } catch (err) {
      this.logger.warn(`[IntegrationReader] Linear read failed for user=${userId}: ${(err as Error).message}`);
      return null;
    }
  }
}
