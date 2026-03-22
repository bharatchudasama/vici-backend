import { useState, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { sseStream } from '../../api/sse';
import { getToken } from '../../api/client';
import type { Goal } from '../../types/goal';

interface Phase {
  phase_number: number;
  title: string;
  milestones: Array<{ title: string; effort_score: number }>;
}

interface Props {
  initialText: string;
  onClose: () => void;
}

type Step = 'input' | 'streaming' | 'plan' | 'done';

export default function GoalCreationFlow({ initialText, onClose }: Props) {
  const [step, setStep] = useState<Step>('input');
  const [title, setTitle] = useState(initialText);
  const [targetDate, setTargetDate] = useState('');
  const [streamText, setStreamText] = useState('');
  const [phases, setPhases] = useState<Phase[]>([]);
  const [createdGoal, setCreatedGoal] = useState<Goal | null>(null);
  const [error, setError] = useState('');
  const abortRef = useRef<AbortController | null>(null);
  const navigate = useNavigate();
  const qc = useQueryClient();

  async function startStream() {
    setError('');
    setStep('streaming');
    setStreamText('');
    setPhases([]);
    abortRef.current = new AbortController();
    const token = getToken();

    try {
      const gen = sseStream('/api/v1/goals', {
        method: 'POST',
        signal: abortRef.current.signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ title, target_date: targetDate || undefined }),
      });

      for await (const event of gen) {
        const type = event.type as string;
        if (type === 'validating') {
          // spinner shown
        } else if (type === 'validation_error') {
          setError((event.message as string) ?? 'Validation failed. Please refine your goal.');
          setStep('input');
          return;
        } else if (type === 'goal_created') {
          setCreatedGoal(event.goal as Goal);
        } else if (type === 'token') {
          setStreamText((prev) => prev + ((event.text as string) ?? ''));
        } else if (type === 'done') {
          const rawPhases = event.phases as Phase[] | undefined;
          if (rawPhases) setPhases(rawPhases);
          void qc.invalidateQueries({ queryKey: ['goals'] });
          setStep('plan');
          return;
        }
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setError('Failed to create goal. Please try again.');
        setStep('input');
      }
    }
  }

  function handleClose() {
    abortRef.current?.abort();
    onClose();
  }

  return (
    <div className="modal-overlay" onClick={(e) => e.target === e.currentTarget && handleClose()}>
      <div className="modal-sheet">
        <div className="modal-handle" />

        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20, flexShrink: 0 }}>
          <h2 style={{ fontSize: 18, fontWeight: 800, color: '#111827', letterSpacing: '-0.01em' }}>
            {step === 'input' && 'New Goal'}
            {step === 'streaming' && 'Building Your Plan...'}
            {step === 'plan' && 'Your Plan'}
            {step === 'done' && 'Goal Created!'}
          </h2>
          <button onClick={handleClose} style={{ width: 32, height: 32, borderRadius: 10, border: '1px solid rgba(0,0,0,0.1)', background: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#6B7280' }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
        </div>

        <div style={{ flex: 1, overflowY: 'auto', minHeight: 0 }}>
          {/* ── Step 1: Input ── */}
          {step === 'input' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 700, letterSpacing: '0.07em', textTransform: 'uppercase', color: '#9CA3AF', marginBottom: 6 }}>
                  Goal Title
                </label>
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Run a 5k by June, Learn TypeScript..."
                  className="input-base"
                  autoFocus
                  onKeyDown={(e) => e.key === 'Enter' && title.trim() && void startStream()}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 700, letterSpacing: '0.07em', textTransform: 'uppercase', color: '#9CA3AF', marginBottom: 6 }}>
                  Target Date <span style={{ fontWeight: 400, textTransform: 'none', letterSpacing: 0, color: '#D1D5DB' }}>(optional)</span>
                </label>
                <input
                  type="date"
                  value={targetDate}
                  onChange={(e) => setTargetDate(e.target.value)}
                  className="input-base"
                />
              </div>
              {error && (
                <div style={{ background: 'rgba(239,68,68,0.06)', border: '1px solid rgba(239,68,68,0.2)', borderRadius: 12, padding: '10px 14px', fontSize: 13, color: '#DC2626' }}>
                  {error}
                </div>
              )}
            </div>
          )}

          {/* ── Step 2: Streaming ── */}
          {step === 'streaming' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '16px 0' }}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#10B981" strokeWidth="2.5" style={{ animation: 'spin 1s linear infinite', flexShrink: 0 }}>
                  <path d="M21 12a9 9 0 1 1-6.219-8.56" />
                </svg>
                <p style={{ fontSize: 14, color: '#374151', fontWeight: 500 }}>VICI is generating your plan...</p>
              </div>
              {streamText && (
                <div style={{ background: 'rgba(16,185,129,0.05)', border: '1px solid rgba(16,185,129,0.1)', borderRadius: 14, padding: 14, fontSize: 13, color: '#374151', maxHeight: 200, overflowY: 'auto', lineHeight: 1.6, fontFamily: 'var(--font-mono)', whiteSpace: 'pre-wrap' }}>
                  {streamText}
                </div>
              )}
              <style>{`@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }`}</style>
            </div>
          )}

          {/* ── Step 3: Plan ── */}
          {step === 'plan' && (
            <div>
              <div style={{ display: 'flex', gap: 12, marginBottom: 14 }}>
                <div className="stat-pill">
                  <p style={{ fontSize: 20, fontWeight: 800, color: '#10B981', fontFamily: 'var(--font-mono)', lineHeight: 1 }}>{phases.length}</p>
                  <p style={{ fontSize: 10, color: '#9CA3AF', fontWeight: 600, marginTop: 2 }}>Phases</p>
                </div>
                <div className="stat-pill">
                  <p style={{ fontSize: 20, fontWeight: 800, color: '#10B981', fontFamily: 'var(--font-mono)', lineHeight: 1 }}>
                    {phases.reduce((s, p) => s + p.milestones.length, 0)}
                  </p>
                  <p style={{ fontSize: 10, color: '#9CA3AF', fontWeight: 600, marginTop: 2 }}>Milestones</p>
                </div>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {phases.map((phase) => (
                  <div key={phase.phase_number} style={{ border: '1px solid rgba(0,0,0,0.08)', borderRadius: 12, overflow: 'hidden' }}>
                    <div style={{ background: '#F9FAFB', padding: '8px 14px', display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ fontSize: 11, fontWeight: 700, color: '#10B981', fontFamily: 'var(--font-mono)' }}>P{phase.phase_number}</span>
                      <span style={{ fontSize: 12, fontWeight: 600, color: '#374151' }}>{phase.title || `Phase ${phase.phase_number}`}</span>
                      <span style={{ fontSize: 11, color: '#9CA3AF', marginLeft: 'auto' }}>{phase.milestones.length} milestones</span>
                    </div>
                    <div>
                      {phase.milestones.slice(0, 3).map((m, i) => (
                        <div key={i} style={{ padding: '7px 14px', fontSize: 12, color: '#6B7280', borderTop: i === 0 ? '1px solid rgba(0,0,0,0.05)' : '1px solid rgba(0,0,0,0.04)', display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span style={{ color: '#D1D5DB' }}>·</span>
                          {m.title}
                        </div>
                      ))}
                      {phase.milestones.length > 3 && (
                        <div style={{ padding: '6px 14px', fontSize: 11, color: '#9CA3AF', borderTop: '1px solid rgba(0,0,0,0.04)' }}>
                          +{phase.milestones.length - 3} more milestones
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ── Step 4: Done ── */}
          {step === 'done' && (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', padding: '24px 0' }}>
              <div style={{ width: 64, height: 64, borderRadius: 20, background: 'rgba(16,185,129,0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 16 }}>
                <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#10B981" strokeWidth="2.5">
                  <polyline points="20 6 9 17 4 12" />
                </svg>
              </div>
              <h3 style={{ fontSize: 20, fontWeight: 800, color: '#111827', marginBottom: 6 }}>Goal Activated!</h3>
              <p style={{ fontSize: 14, color: '#6B7280', marginBottom: 24 }}>{createdGoal?.title}</p>
              <button
                onClick={() => { navigate(`/work/goals/${createdGoal?.id}`); onClose(); }}
                className="btn-accent"
                style={{ width: '100%', textAlign: 'center', padding: '14px', marginBottom: 10 }}
              >
                View Goal & Plan
              </button>
              <button onClick={onClose} style={{ fontSize: 13, color: '#9CA3AF', background: 'none', border: 'none', cursor: 'pointer' }}>
                Close
              </button>
            </div>
          )}
        </div>

        {/* Footer actions */}
        {step === 'input' && (
          <div style={{ marginTop: 20, flexShrink: 0 }}>
            <button
              onClick={() => void startStream()}
              disabled={!title.trim()}
              className="btn-accent"
              style={{ width: '100%', textAlign: 'center', padding: '14px', fontSize: 15 }}
            >
              Generate Plan →
            </button>
          </div>
        )}

        {step === 'plan' && (
          <div style={{ display: 'flex', gap: 10, marginTop: 20, flexShrink: 0 }}>
            <button onClick={handleClose} className="btn-ghost" style={{ flex: 1, textAlign: 'center', padding: '12px' }}>
              Cancel
            </button>
            <button
              onClick={() => setStep('done')}
              className="btn-accent"
              style={{ flex: 2, textAlign: 'center', padding: '12px' }}
            >
              Activate Plan
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
