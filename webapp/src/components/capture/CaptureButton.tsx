import { useState } from 'react';
import CaptureModal from './CaptureModal';

export default function CaptureButton() {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="capture-fab"
        aria-label="Capture a task, goal, or idea"
        title="Capture"
      >
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
          <line x1="12" y1="5" x2="12" y2="19" />
          <line x1="5" y1="12" x2="19" y2="12" />
        </svg>
      </button>
      {open && <CaptureModal onClose={() => setOpen(false)} />}
    </>
  );
}
