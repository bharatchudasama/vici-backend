export type NotificationType =
  | 'match_request'
  | 'match_accepted'
  | 'match_declined'
  | 'circle_message'
  | 'cohort_join_request'
  | 'cohort_accepted'
  | 'cohort_rejected'
  | 'goal_nudge';

export interface NotificationRow {
  notification_id: string;
  user_id: string;
  type: NotificationType;
  title: string;
  body: string | null;
  data: Record<string, unknown>;
  read: boolean;
  created_at: string;
}
