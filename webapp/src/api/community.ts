import { apiFetch } from './client';
import type { Post, Comment, Cohort, CohortChannel, Message, Circle, Match, Notification } from '../types/community';

// Feed returns FeedItem[] (plain array). We wrap it for useInfiniteQuery compatibility.
export async function getFeed(cursor?: string): Promise<{ posts: Post[]; next_cursor?: string }> {
  const q = cursor ? `?cursor=${encodeURIComponent(cursor)}&limit=20` : '?limit=20';
  const items = await apiFetch<Post[]>(`/feed${q}`);
  const arr = Array.isArray(items) ? items : [];
  // Use created_at of the oldest item as the next cursor for time-based pagination
  const next_cursor = arr.length >= 20 ? arr[arr.length - 1]?.created_at : undefined;
  return { posts: arr, next_cursor };
}

export async function reactToPost(postId: string, emoji: string): Promise<void> {
  return apiFetch(`/posts/${postId}/react`, {
    method: 'POST',
    body: JSON.stringify({ emoji }),
  });
}

export async function getComments(postId: string): Promise<Comment[]> {
  return apiFetch(`/posts/${postId}/comments`);
}

export async function addComment(postId: string, content: string): Promise<Comment> {
  return apiFetch(`/posts/${postId}/comments`, {
    method: 'POST',
    body: JSON.stringify({ content }),
  });
}

export async function createPost(content: string, post_type = 'update'): Promise<Post> {
  return apiFetch('/posts', {
    method: 'POST',
    body: JSON.stringify({ content, post_type }),
  });
}

export async function getMyCohorts(): Promise<Cohort[]> {
  return apiFetch('/cohorts/mine');
}

export async function searchCohorts(q: string): Promise<Cohort[]> {
  return apiFetch(`/cohorts/search?q=${encodeURIComponent(q)}`);
}

export async function joinCohort(id: string): Promise<void> {
  return apiFetch(`/cohorts/${id}/join`, { method: 'POST' });
}

export async function createCohort(data: {
  name: string;
  purpose?: string;
  join_mode: string;
}): Promise<Cohort> {
  return apiFetch('/cohorts', { method: 'POST', body: JSON.stringify(data) });
}

export async function getCohortChannels(cohortId: string): Promise<CohortChannel[]> {
  return apiFetch(`/cohorts/${cohortId}/channels`);
}

export async function getChannelMessages(
  cohortId: string,
  channelId: string,
): Promise<Message[]> {
  return apiFetch(`/cohorts/${cohortId}/channels/${channelId}/messages`);
}

export async function sendChannelMessage(
  cohortId: string,
  channelId: string,
  content: string,
): Promise<Message> {
  return apiFetch(`/cohorts/${cohortId}/channels/${channelId}/messages`, {
    method: 'POST',
    body: JSON.stringify({ content }),
  });
}

export async function getCircles(): Promise<Circle[]> {
  return apiFetch('/circles');
}

export async function getCircleMessages(
  circleId: string,
  cursor?: string,
): Promise<{ messages: Message[]; next_cursor?: string }> {
  const q = cursor ? `?cursor=${cursor}&limit=30` : '?limit=30';
  return apiFetch(`/circles/${circleId}/messages${q}`);
}

export async function sendCircleMessage(
  circleId: string,
  content: string,
): Promise<Message> {
  return apiFetch(`/circles/${circleId}/messages`, {
    method: 'POST',
    body: JSON.stringify({ content }),
  });
}

export async function getMatchSuggestions(): Promise<Match[]> {
  return apiFetch('/matches/suggestions');
}

export async function getConnections(): Promise<Match[]> {
  return apiFetch('/matches/connections');
}

export async function respondToMatch(
  id: string,
  action: 'accept' | 'reject',
): Promise<void> {
  return apiFetch(`/matches/${id}/respond`, {
    method: 'POST',
    body: JSON.stringify({ accept: action === 'accept' }),
  });
}

export async function searchUsers(
  q: string,
): Promise<Array<{ id: string; name: string; email: string }>> {
  if (q.trim().length < 2) return [];
  return apiFetch(`/auth/users/search?q=${encodeURIComponent(q)}`);
}

export async function createDirectDm(targetUserId: string): Promise<{ circle_id: string }> {
  return apiFetch('/circles/dm', {
    method: 'POST',
    body: JSON.stringify({ user_id: targetUserId }),
  });
}

export async function getUnreadNotificationCount(): Promise<{ count: number }> {
  return apiFetch('/notifications/unread-count');
}

export async function getNotifications(): Promise<Notification[]> {
  return apiFetch('/notifications');
}
