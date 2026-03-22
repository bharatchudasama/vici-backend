import { NavLink } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { getUnreadNotificationCount } from '../../api/community';
import { getRecommendationCount } from '../../api/tasks';
import { useAuthStore } from '../../store/auth';

// Inline SVG icons (no lucide dependency at nav level)
const icons = {
  home: (
    <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinejoin="round">
      <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
      <polyline points="9 22 9 12 15 12 15 22" />
    </svg>
  ),
  work: (
    <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinejoin="round">
      <rect x="3" y="4" width="18" height="18" rx="2" /><line x1="16" y1="2" x2="16" y2="6" /><line x1="8" y1="2" x2="8" y2="6" /><line x1="3" y1="10" x2="21" y2="10" />
    </svg>
  ),
  agent: (
    <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinejoin="round">
      <rect x="3" y="11" width="18" height="10" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" />
    </svg>
  ),
  community: (
    <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinejoin="round">
      <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" />
    </svg>
  ),
  settings: (
    <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinejoin="round">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  ),
};

const tabs = [
  { to: '/home', label: 'Home', icon: 'home' },
  { to: '/work', label: 'Work', icon: 'work' },
  { to: '/agent', label: 'Agent', icon: 'agent' },
  { to: '/community', label: 'Community', icon: 'community' },
  { to: '/settings', label: 'Settings', icon: 'settings' },
] as const;

export default function BottomNav() {
  const token = useAuthStore((s) => s.token);
  const { data } = useQuery({
    queryKey: ['notifications', 'unread'],
    queryFn: getUnreadNotificationCount,
    refetchInterval: 30_000,
    enabled: !!token,
  });
  const { data: recData } = useQuery({
    queryKey: ['recommendations-count'],
    queryFn: getRecommendationCount,
    refetchInterval: 60_000,
    enabled: !!token,
  });

  const unreadCount = data?.count ?? 0;
  const recCount = recData?.count ?? 0;

  return (
    <nav className="app-nav">
      <div className="app-nav-inner">
        {tabs.map(({ to, label, icon }) => (
          <NavLink
            key={to}
            to={to}
            className={({ isActive }) => `nav-tab${isActive ? ' active' : ''}`}
          >
            {({ isActive }) => (
              <>
                <div style={{ position: 'relative', lineHeight: 0 }}>
                  <span style={{ strokeWidth: isActive ? 2.2 : 1.6, display: 'block' }}>
                    {icons[icon]}
                  </span>
                  {icon === 'agent' && unreadCount > 0 && (
                    <span style={{
                      position: 'absolute', top: -4, right: -6,
                      minWidth: 14, height: 14, padding: '0 3px',
                      background: '#EF4444',
                      borderRadius: 7,
                      fontSize: 9,
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      color: 'white', fontWeight: 700,
                      fontFamily: 'var(--font-mono)',
                    }}>
                      {unreadCount > 9 ? '9+' : unreadCount}
                    </span>
                  )}
                  {icon === 'work' && recCount > 0 && (
                    <span style={{
                      position: 'absolute', top: -4, right: -6,
                      minWidth: 14, height: 14, padding: '0 3px',
                      background: '#7C3AED',
                      borderRadius: 7,
                      fontSize: 9,
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      color: 'white', fontWeight: 700,
                      fontFamily: 'var(--font-mono)',
                    }}>
                      {recCount > 9 ? '9+' : recCount}
                    </span>
                  )}
                </div>
                <span className="nav-label">{label}</span>
              </>
            )}
          </NavLink>
        ))}
      </div>
    </nav>
  );
}
