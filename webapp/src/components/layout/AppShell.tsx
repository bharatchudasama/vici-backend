import { Outlet, useLocation } from 'react-router-dom';
import Header from './Header';
import BottomNav from './BottomNav';
import CaptureButton from '../capture/CaptureButton';

export default function AppShell() {
  const location = useLocation();
  const hideCaptureOn = ['/community'];
  const showCapture = !hideCaptureOn.some((p) => location.pathname.startsWith(p));

  return (
    <div className="app-shell">
      <Header />
      <main className="app-main">
        <Outlet />
      </main>
      <BottomNav />
      {showCapture && <CaptureButton />}
    </div>
  );
}
