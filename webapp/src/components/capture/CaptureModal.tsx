import { useState } from 'react';
import { classify, confirmCapture } from '../../api/capture';
import type { CaptureProposal } from '../../types/capture';
import GoalCreationFlow from './GoalCreationFlow';

interface Props {
  onClose: () => void;
}

type CaptureStep = 'input' | 'loading' | 'proposal' | 'goal_flow' | 'queued';

const typeLabel: Record<string, string> = {
  task: 'Task',
  goal: 'Goal',
  habit: 'Habit',
  agent: 'Agent Task',
};

const typeStyle: Record<string, { bg: string; color: string; icon: React.ReactNode }> = {
  task: {
    bg: 'rgba(59,130,246,0.1)', color: '#2563EB',
    icon: <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="20 6 9 17 4 12" /></svg>,
  },
  goal: {
    bg: 'rgba(16,185,129,0.1)', color: '#059669',
    icon: <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/></svg>,
  },
  habit: {
    bg: 'rgba(139,92,246,0.1)', color: '#7C3AED',
    icon: <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M12 22V8"/><path d="M5 12H2a10 10 0 0 0 20 0h-3"/><path d="M8 8a4 4 0 0 1 8 0"/></svg>,
  },
  agent: {
    bg: 'rgba(245,158,11,0.1)', color: '#D97706',
    icon: <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><rect x="3" y="11" width="18" height="10" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>,
  },
};

function ProposalView({
  proposal,
  onConfirm,
  onBack,
}: {
  proposal: CaptureProposal;
  onConfirm: (p: CaptureProposal) => Promise<void>;
  onBack: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(proposal.proposal.title);
  const [loading, setLoading] = useState(false);

  const ts = typeStyle[proposal.type] ?? { bg: 'rgba(0,0,0,0.06)', color: '#6B7280', icon: null };

  async function handleConfirm() {
    setLoading(true);
    try {
      await onConfirm({ ...proposal, proposal: { ...proposal.proposal, title } });
    } finally {
      setLoading(false);
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Type badge */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 700, padding: '5px 10px', borderRadius: 10, background: ts.bg, color: ts.color }}>
          {ts.icon}
          VICI detected: {typeLabel[proposal.type] ?? proposal.type}
        </span>
        <span style={{ fontSize: 11, color: '#9CA3AF' }}>{Math.round(proposal.confidence * 100)}% confidence</span>
      </div>

      {/* Content */}
      <div style={{ background: '#F9FAFB', borderRadius: 14, padding: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
        {editing ? (
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="input-base"
            autoFocus
          />
        ) : (
          <p style={{ fontSize: 15, fontWeight: 700, color: '#111827' }}>{title}</p>
        )}
        {proposal.proposal.energy_level && (
          <span style={{ fontSize: 11, color: '#9CA3AF' }}>Energy: {proposal.proposal.energy_level}</span>
        )}
        {proposal.proposal.suggested_deadline && (
          <span style={{ fontSize: 11, color: '#9CA3AF' }}>Deadline: {proposal.proposal.suggested_deadline}</span>
        )}
        {proposal.proposal.suggested_goal && (
          <span style={{ fontSize: 11, color: '#9CA3AF' }}>Goal: {proposal.proposal.suggested_goal}</span>
        )}
        {proposal.type === 'agent' && proposal.confidence >= 0.8 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4, padding: '6px 10px', background: 'rgba(245,158,11,0.08)', borderRadius: 8 }}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#D97706" strokeWidth="2.5"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>
            <span style={{ fontSize: 11, color: '#D97706', fontWeight: 600 }}>Will be auto-queued as an agent run</span>
          </div>
        )}
        {proposal.clarification_needed && proposal.clarification_question && (
          <div style={{ background: 'rgba(59,130,246,0.06)', borderRadius: 8, padding: '8px 10px' }}>
            <p style={{ fontSize: 12, color: '#2563EB' }}>💡 {proposal.clarification_question}</p>
          </div>
        )}
      </div>

      {/* Actions */}
      <div style={{ display: 'flex', gap: 8 }}>
        <button onClick={() => setEditing(!editing)} className="btn-ghost" style={{ fontSize: 13 }}>
          {editing ? 'Done' : 'Edit'}
        </button>
        <button onClick={onBack} className="btn-ghost" style={{ fontSize: 13 }}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
        <button
          onClick={() => void handleConfirm()}
          disabled={loading}
          className="btn-accent"
          style={{ flex: 1, textAlign: 'center', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}
        >
          {loading ? (
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" style={{ animation: 'spin 1s linear infinite' }}>
              <path d="M21 12a9 9 0 1 1-6.219-8.56" />
            </svg>
          ) : (
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="20 6 9 17 4 12" /></svg>
          )}
          {proposal.type === 'agent' ? 'Queue Agent' : 'Confirm'}
        </button>
      </div>
      <style>{`@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }`}</style>
    </div>
  );
}

function QueuedView({ sessionId, onClose }: { sessionId: string; onClose: () => void }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16, padding: '16px 0' }}>
      <div style={{ width: 52, height: 52, borderRadius: '50%', background: 'rgba(245,158,11,0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#D97706" strokeWidth="2.5">
          <rect x="3" y="11" width="18" height="10" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>
        </svg>
      </div>
      <div style={{ textAlign: 'center' }}>
        <p style={{ fontSize: 16, fontWeight: 700, color: '#111827', marginBottom: 6 }}>VICI is on it!</p>
        <p style={{ fontSize: 13, color: '#6B7280', lineHeight: 1.5 }}>Agent task queued. Check the Agent tab for progress.</p>
        <p style={{ fontSize: 11, color: '#9CA3AF', marginTop: 8, fontFamily: 'var(--font-mono)' }}>
          Session: {sessionId.slice(0, 8)}…
        </p>
      </div>
      <button onClick={onClose} className="btn-accent" style={{ width: '100%', textAlign: 'center' }}>
        Done
      </button>
    </div>
  );
}

export default function CaptureModal({ onClose }: Props) {
  const [step, setStep] = useState<CaptureStep>('input');
  const [text, setText] = useState('');
  const [proposal, setProposal] = useState<CaptureProposal | null>(null);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [queuedSessionId, setQueuedSessionId] = useState('');

  function showToast(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(''), 2500);
  }

  async function handleSubmit() {
    if (!text.trim()) return;
    setError('');
    setStep('loading');
    try {
      const result = await classify(text.trim());
      setProposal(result);
      if (result.type === 'goal') {
        setStep('goal_flow');
      } else {
        setStep('proposal');
      }
    } catch {
      setError('Failed to analyze. Please try again.');
      setStep('input');
    }
  }

  async function handleConfirm(p: CaptureProposal) {
    const result = await confirmCapture(p);
    if (result.status === 'queued' && result.session_id) {
      setQueuedSessionId(result.session_id);
      setStep('queued');
    } else {
      showToast(result.message ?? 'Added!');
      setTimeout(onClose, 1200);
    }
  }

  // Goal flow takes over the full modal
  if (step === 'goal_flow' && proposal) {
    return <GoalCreationFlow initialText={proposal.proposal.title || text} onClose={onClose} />;
  }

  return (
    <>
      {toast && (
        <div style={{ position: 'fixed', top: 20, left: '50%', transform: 'translateX(-50%)', zIndex: 60, background: '#111827', color: 'white', fontSize: 13, fontWeight: 500, padding: '8px 16px', borderRadius: 20, boxShadow: '0 4px 16px rgba(0,0,0,0.2)' }}>
          {toast}
        </div>
      )}

      <div
        className="modal-overlay"
        onClick={(e) => e.target === e.currentTarget && onClose()}
      >
        <div className="modal-sheet">
          <div className="modal-handle" />

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }}>
            <h2 style={{ fontSize: 18, fontWeight: 800, color: '#111827' }}>
              {step === 'input' ? 'Capture' : step === 'loading' ? 'Analyzing...' : step === 'queued' ? 'Queued!' : 'VICI Detected'}
            </h2>
            <button onClick={onClose} style={{ width: 32, height: 32, borderRadius: 10, border: '1px solid rgba(0,0,0,0.1)', background: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#6B7280' }}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            </button>
          </div>

          {step === 'input' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <textarea
                autoFocus
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && (e.preventDefault(), void handleSubmit())}
                placeholder="Type anything — a goal, task, idea, or something for VICI to do..."
                rows={4}
                className="input-base"
                style={{ resize: 'none' }}
              />
              {error && (
                <p style={{ fontSize: 13, color: '#DC2626', background: 'rgba(239,68,68,0.06)', borderRadius: 10, padding: '8px 12px' }}>{error}</p>
              )}
              <button
                onClick={() => void handleSubmit()}
                disabled={!text.trim()}
                className="btn-accent"
                style={{ width: '100%', textAlign: 'center', padding: '14px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, fontSize: 15 }}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="22" y1="2" x2="11" y2="13" /><polygon points="22 2 15 22 11 13 2 9 22 2" /></svg>
                Analyze with AI
              </button>
            </div>
          )}

          {step === 'loading' && (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '32px 0', gap: 14 }}>
              <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#10B981" strokeWidth="2" style={{ animation: 'spin 1s linear infinite' }}>
                <path d="M21 12a9 9 0 1 1-6.219-8.56" />
              </svg>
              <p style={{ fontSize: 14, color: '#6B7280' }}>VICI is thinking...</p>
              <style>{`@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }`}</style>
            </div>
          )}

          {step === 'proposal' && proposal && (
            <ProposalView
              proposal={proposal}
              onConfirm={handleConfirm}
              onBack={onClose}
            />
          )}

          {step === 'queued' && (
            <QueuedView sessionId={queuedSessionId} onClose={onClose} />
          )}
        </div>
      </div>
    </>
  );
}
