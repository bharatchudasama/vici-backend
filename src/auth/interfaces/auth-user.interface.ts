export type SubscriptionTier = 'free' | 'pro' | 'team' | 'enterprise';

/**
 * AuthUser — the authenticated user object injected into every protected request.
 * Populated by SupabaseAuthGuard after JWT validation + users table lookup.
 */
export interface AuthUser {
  id: string;
  email: string;
  name: string;
  subscription_tier: SubscriptionTier;
}
