import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '../../store/auth';

export default function Header() {
  const user = useAuthStore((s) => s.user);
  const navigate = useNavigate();
  const initials = user?.name
    ? user.name.split(' ').map((n: string) => n[0]).join('').toUpperCase().slice(0, 2)
    : '?';

  return (
    <header className="app-header">
      <div className="app-header-inner">
        <span className="brand-text">VICI</span>

        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          {user?.agent_email_handle && (
            <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.3)', fontFamily: 'var(--font-mono)', letterSpacing: '0.02em' }}>
              @{user.agent_email_handle}
            </span>
          )}
          <button
            className="avatar"
            onClick={() => navigate('/profile')}
            title={user?.name ?? 'Profile'}
          >
            {initials}
          </button>
        </div>
      </div>
    </header>
  );
}
