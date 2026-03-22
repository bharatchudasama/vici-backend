import { useState } from 'react';
import { useQuery, useMutation, useQueryClient, useInfiniteQuery } from '@tanstack/react-query';
import { formatDistanceToNow } from 'date-fns';
import {
  getFeed, createPost, getMyCohorts, searchCohorts, joinCohort,
  getCircles, getMatchSuggestions, respondToMatch,
  getCohortChannels, getChannelMessages, sendChannelMessage,
  getCircleMessages, sendCircleMessage,
  reactToPost, getComments, addComment,
  searchUsers, createDirectDm,
} from '../api/community';
import { useAuthStore } from '../store/auth';
import type { Cohort, Circle, Post } from '../types/community';

// ── Feed Post ────────────────────────────────────────────────────────────────

const EMOJIS = ['👍', '❤️', '🔥', '💡'];

function FeedPost({ post }: { post: Post }) {
  const [showComments, setShowComments] = useState(false);
  const [commentText, setCommentText] = useState('');
  const qc = useQueryClient();

  const { mutate: react } = useMutation({
    mutationFn: (emoji: string) => reactToPost(post.post_id, emoji),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['feed'] }),
  });

  const { data: comments } = useQuery({
    queryKey: ['comments', post.post_id],
    queryFn: () => getComments(post.post_id),
    enabled: showComments,
  });

  const { mutate: comment, isPending: commenting } = useMutation({
    mutationFn: () => addComment(post.post_id, commentText),
    onSuccess: () => {
      setCommentText('');
      void qc.invalidateQueries({ queryKey: ['comments', post.post_id] });
    },
  });

  const authorName = post.author?.display_name ?? 'Anonymous';
  const initial = authorName[0]?.toUpperCase() ?? '?';
  // posts.created_at is TIMESTAMP WITHOUT TIME ZONE in DB — Supabase returns it
  // without a timezone marker, so JS parses it as local time. Force UTC by
  // appending 'Z' if no offset is present.
  const parseUtc = (s: string) =>
    new Date(s.endsWith('Z') || s.includes('+') ? s : s + 'Z');
  const timeAgo = formatDistanceToNow(parseUtc(post.created_at), { addSuffix: true });

  return (
    <div className="feed-card">
      {/* Author row */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
        <div style={{ width: 36, height: 36, borderRadius: '50%', background: 'rgba(16,185,129,0.12)', border: '1px solid rgba(16,185,129,0.2)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, fontWeight: 700, color: '#059669', flexShrink: 0 }}>
          {initial}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 14, fontWeight: 700, color: '#111827' }}>{authorName}</span>
            {post.domain && (
              <span style={{ fontSize: 10, fontWeight: 700, padding: '2px 7px', borderRadius: 7, background: 'rgba(16,185,129,0.1)', color: '#059669' }}>
                {post.domain}
              </span>
            )}
          </div>
          <p style={{ fontSize: 11, color: '#9CA3AF', marginTop: 1 }}>{timeAgo}</p>
        </div>
      </div>

      {/* Content */}
      <p style={{ fontSize: 14, color: '#374151', lineHeight: 1.6, whiteSpace: 'pre-wrap', marginBottom: post.media_urls?.length ? 10 : 12 }}>
        {post.content}
      </p>

      {/* Media */}
      {post.media_urls?.length > 0 && (
        <div style={{ borderRadius: 12, overflow: 'hidden', marginBottom: 12 }}>
          <img src={post.media_urls[0]} alt="post media" style={{ width: '100%', objectFit: 'cover', maxHeight: 220, display: 'block' }} />
        </div>
      )}

      {/* Reactions row */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
        {EMOJIS.map((emoji) => {
          const count = post.top_reactions?.[emoji] ?? 0;
          const isActive = post.my_reaction === emoji;
          return (
            <button
              key={emoji}
              onClick={() => react(emoji)}
              className={`reaction-btn${isActive ? ' active' : ''}`}
            >
              {emoji}{count > 0 ? ` ${count}` : ''}
            </button>
          );
        })}
        <button
          onClick={() => setShowComments(!showComments)}
          style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 5, fontSize: 12, color: '#9CA3AF', background: 'none', border: 'none', cursor: 'pointer', padding: '4px 6px' }}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
          {post.comment_count}
        </button>
      </div>

      {/* Comments */}
      {showComments && (
        <div style={{ borderTop: '1px solid rgba(0,0,0,0.06)', marginTop: 12, paddingTop: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
          {(comments ?? []).map((c) => (
            <div key={c.id} style={{ display: 'flex', gap: 8 }}>
              <div style={{ width: 26, height: 26, borderRadius: '50%', background: '#F3F4F6', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, fontWeight: 700, color: '#6B7280', flexShrink: 0 }}>
                {c.author_name[0]?.toUpperCase()}
              </div>
              <div style={{ background: '#F9FAFB', borderRadius: 10, padding: '6px 10px', flex: 1 }}>
                <p style={{ fontSize: 11, fontWeight: 700, color: '#374151', marginBottom: 2 }}>{c.author_name}</p>
                <p style={{ fontSize: 12, color: '#6B7280' }}>{c.content}</p>
              </div>
            </div>
          ))}
          <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
            <input
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && commentText.trim() && comment()}
              placeholder="Add a comment..."
              className="input-base"
              style={{ flex: 1, padding: '7px 10px', fontSize: 12 }}
            />
            <button
              onClick={() => comment()}
              disabled={commenting || !commentText.trim()}
              className="btn-accent"
              style={{ padding: '7px 12px', fontSize: 12 }}
            >
              Post
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Cohort Detail ────────────────────────────────────────────────────────────

function CohortDetail({ cohort, onBack }: { cohort: Cohort; onBack: () => void }) {
  const [activeChannel, setActiveChannel] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  const qc = useQueryClient();

  const { data: channels } = useQuery({ queryKey: ['cohort-channels', cohort.id], queryFn: () => getCohortChannels(cohort.id) });
  const { data: messages } = useQuery({
    queryKey: ['channel-messages', cohort.id, activeChannel],
    queryFn: () => getChannelMessages(cohort.id, activeChannel!),
    enabled: !!activeChannel,
    refetchInterval: 5000,
  });

  const { mutate: send, isPending } = useMutation({
    mutationFn: () => sendChannelMessage(cohort.id, activeChannel!, msg),
    onSuccess: () => { setMsg(''); void qc.invalidateQueries({ queryKey: ['channel-messages', cohort.id, activeChannel] }); },
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 0', borderBottom: '1px solid rgba(0,0,0,0.07)', marginBottom: 12 }}>
        <button onClick={activeChannel ? () => setActiveChannel(null) : onBack} style={{ width: 32, height: 32, borderRadius: 10, border: '1px solid rgba(0,0,0,0.1)', background: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#6B7280' }}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="15 18 9 12 15 6" /></svg>
        </button>
        <div>
          <h3 style={{ fontSize: 15, fontWeight: 700, color: '#111827' }}>{cohort.name}</h3>
          {activeChannel && (
            <p style={{ fontSize: 11, color: '#9CA3AF' }}>#{channels?.find((c) => c.id === activeChannel)?.name}</p>
          )}
        </div>
      </div>

      {!activeChannel ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <p className="section-label">Channels</p>
          {(channels ?? []).map((ch) => (
            <button
              key={ch.id}
              onClick={() => setActiveChannel(ch.id)}
              style={{ textAlign: 'left', background: '#FFFFFF', border: '1px solid rgba(0,0,0,0.07)', borderRadius: 12, padding: '12px 14px', cursor: 'pointer', transition: 'border-color 0.15s' }}
            >
              <p style={{ fontSize: 13, fontWeight: 600, color: '#111827' }}>#{ch.name}</p>
              {ch.description && <p style={{ fontSize: 11, color: '#9CA3AF', marginTop: 2 }}>{ch.description}</p>}
            </button>
          ))}
          {(!channels || channels.length === 0) && (
            <p style={{ fontSize: 13, color: '#9CA3AF', fontStyle: 'italic' }}>No channels yet</p>
          )}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
          <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8, paddingBottom: 8 }}>
            {(messages ?? []).map((m) => (
              <div key={m.id} style={{ display: 'flex', gap: 8 }}>
                <div style={{ width: 28, height: 28, borderRadius: '50%', background: 'rgba(16,185,129,0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 700, color: '#059669', flexShrink: 0 }}>
                  {m.author_name[0]?.toUpperCase()}
                </div>
                <div>
                  <p style={{ fontSize: 11, fontWeight: 700, color: '#374151', marginBottom: 2 }}>{m.author_name}</p>
                  <div style={{ background: '#F3F4F6', borderRadius: 10, padding: '7px 10px', fontSize: 13, color: '#374151' }}>{m.content}</div>
                </div>
              </div>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 8, paddingTop: 8, borderTop: '1px solid rgba(0,0,0,0.07)' }}>
            <input value={msg} onChange={(e) => setMsg(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && msg.trim() && send()} placeholder="Message..." className="input-base" style={{ flex: 1 }} />
            <button onClick={() => send()} disabled={isPending || !msg.trim()} className="btn-icon accent">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="22" y1="2" x2="11" y2="13" /><polygon points="22 2 15 22 11 13 2 9 22 2" /></svg>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Circle Chat ──────────────────────────────────────────────────────────────

function CircleChat({ circle, onBack }: { circle: Circle; onBack: () => void }) {
  const [msg, setMsg] = useState('');
  const qc = useQueryClient();
  const userId = useAuthStore((s) => s.user?.id);

  const { data } = useQuery({
    queryKey: ['circle-messages', circle.id],
    queryFn: () => getCircleMessages(circle.id),
    refetchInterval: 5000,
  });

  const { mutate: send, isPending } = useMutation({
    mutationFn: () => sendCircleMessage(circle.id, msg),
    onSuccess: () => { setMsg(''); void qc.invalidateQueries({ queryKey: ['circle-messages', circle.id] }); },
  });

  const messages = [...(data?.messages ?? [])].reverse();
  const otherName = circle.other_user?.name ?? circle.name ?? 'DM';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 0', borderBottom: '1px solid rgba(0,0,0,0.07)', marginBottom: 12 }}>
        <button onClick={onBack} style={{ width: 32, height: 32, borderRadius: 10, border: '1px solid rgba(0,0,0,0.1)', background: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#6B7280' }}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="15 18 9 12 15 6" /></svg>
        </button>
        <h3 style={{ fontSize: 15, fontWeight: 700, color: '#111827' }}>{otherName}</h3>
      </div>
      <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8, paddingBottom: 8 }}>
        {messages.map((m) => {
          const isMe = m.user_id === userId;
          return (
            <div key={m.id} style={{ display: 'flex', justifyContent: isMe ? 'flex-end' : 'flex-start' }}>
              <div style={{ maxWidth: '72%', padding: '8px 12px', borderRadius: isMe ? '16px 16px 4px 16px' : '16px 16px 16px 4px', fontSize: 13, background: isMe ? '#10B981' : '#F3F4F6', color: isMe ? 'white' : '#374151', lineHeight: 1.5 }}>
                {m.content}
              </div>
            </div>
          );
        })}
        {messages.length === 0 && (
          <p style={{ fontSize: 13, color: '#9CA3AF', fontStyle: 'italic', textAlign: 'center', paddingTop: 24 }}>No messages yet. Say hi!</p>
        )}
      </div>
      <div style={{ display: 'flex', gap: 8, paddingTop: 8, borderTop: '1px solid rgba(0,0,0,0.07)' }}>
        <input value={msg} onChange={(e) => setMsg(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && msg.trim() && send()} placeholder="Message..." className="input-base" style={{ flex: 1 }} />
        <button onClick={() => send()} disabled={isPending || !msg.trim()} className="btn-icon accent">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="22" y1="2" x2="11" y2="13" /><polygon points="22 2 15 22 11 13 2 9 22 2" /></svg>
        </button>
      </div>
    </div>
  );
}

// ── Community Page ───────────────────────────────────────────────────────────

type Tab = 'feed' | 'cohorts' | 'circle';

export default function Community() {
  const [tab, setTab] = useState<Tab>('feed');
  const [selectedCohort, setSelectedCohort] = useState<Cohort | null>(null);
  const [selectedCircle, setSelectedCircle] = useState<Circle | null>(null);
  const [newPost, setNewPost] = useState('');
  const [showNewPost, setShowNewPost] = useState(false);
  const [cohortSearch, setCohortSearch] = useState('');
  const [peopleSearch, setPeopleSearch] = useState('');
  const qc = useQueryClient();

  const { data: feedData, fetchNextPage, hasNextPage, isFetchingNextPage, isLoading: feedLoading } = useInfiniteQuery({
    queryKey: ['feed'],
    queryFn: ({ pageParam }) => getFeed(pageParam as string | undefined),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.next_cursor,
    enabled: tab === 'feed',
  });

  const { data: cohorts } = useQuery({ queryKey: ['cohorts', 'mine'], queryFn: getMyCohorts, enabled: tab === 'cohorts' });
  const { data: searchResults } = useQuery({ queryKey: ['cohorts', 'search', cohortSearch], queryFn: () => searchCohorts(cohortSearch), enabled: tab === 'cohorts' && cohortSearch.length > 1 });
  const { data: circles } = useQuery({ queryKey: ['circles'], queryFn: getCircles, enabled: tab === 'circle' });
  const { data: suggestions } = useQuery({ queryKey: ['match-suggestions'], queryFn: getMatchSuggestions, enabled: tab === 'circle' });
  const { data: peopleResults } = useQuery({ queryKey: ['users', 'search', peopleSearch], queryFn: () => searchUsers(peopleSearch), enabled: tab === 'circle' && peopleSearch.length >= 2 });

  const { mutate: post, isPending: posting } = useMutation({
    mutationFn: () => createPost(newPost),
    onSuccess: () => { setNewPost(''); setShowNewPost(false); void qc.invalidateQueries({ queryKey: ['feed'] }); },
  });

  const { mutate: join } = useMutation({
    mutationFn: (id: string) => joinCohort(id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['cohorts'] }),
  });

  const { mutate: respond } = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'accept' | 'reject' }) => respondToMatch(id, action),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['match-suggestions'] }); void qc.invalidateQueries({ queryKey: ['circles'] }); },
  });

  const { mutate: startDm, isPending: startingDm } = useMutation({
    mutationFn: (targetId: string) => createDirectDm(targetId),
    onSuccess: () => {
      setPeopleSearch('');
      void qc.invalidateQueries({ queryKey: ['circles'] });
    },
  });

  const allPosts = feedData?.pages.flatMap((p) => p.posts) ?? [];

  // Sub-views
  if (selectedCohort) {
    return (
      <div className="page" style={{ height: 'calc(100vh - 120px)', display: 'flex', flexDirection: 'column' }}>
        <CohortDetail cohort={selectedCohort} onBack={() => setSelectedCohort(null)} />
      </div>
    );
  }

  if (selectedCircle) {
    return (
      <div className="page" style={{ height: 'calc(100vh - 120px)', display: 'flex', flexDirection: 'column' }}>
        <CircleChat circle={selectedCircle} onBack={() => setSelectedCircle(null)} />
      </div>
    );
  }

  return (
    <div>
      {/* Header */}
      <div style={{ padding: '20px 16px 0', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <h1 style={{ fontSize: 26, fontWeight: 800, color: '#111827', letterSpacing: '-0.02em' }}>Community</h1>
        {tab === 'feed' && (
          <button
            onClick={() => setShowNewPost(!showNewPost)}
            style={{ width: 36, height: 36, borderRadius: 10, background: '#7C3AED', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'white' }}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
          </button>
        )}
      </div>

      {/* Sub-tabs */}
      <div className="comm-tabs" style={{ margin: '12px 0 0' }}>
        {(['feed', 'cohorts', 'circle'] as Tab[]).map((t) => (
          <button key={t} onClick={() => setTab(t)} className={`comm-tab${tab === t ? ' active' : ''}`}>
            {t.charAt(0).toUpperCase() + t.slice(1)}
          </button>
        ))}
      </div>

      <div className="page" style={{ paddingTop: 16 }}>
        {/* ── FEED ── */}
        {tab === 'feed' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {showNewPost && (
              <div className="card">
                <textarea
                  autoFocus
                  value={newPost}
                  onChange={(e) => setNewPost(e.target.value)}
                  placeholder="Share an update, achievement, or question..."
                  rows={3}
                  className="input-base"
                  style={{ resize: 'none', marginBottom: 10 }}
                />
                <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                  <button onClick={() => setShowNewPost(false)} className="btn-ghost">Cancel</button>
                  <button onClick={() => post()} disabled={posting || !newPost.trim()} className="btn-accent">
                    {posting ? 'Posting...' : 'Post'}
                  </button>
                </div>
              </div>
            )}
            {feedLoading ? (
              [1, 2, 3].map((i) => <div key={i} className="skeleton" style={{ height: 130 }} />)
            ) : allPosts.length ? (
              <>
                {allPosts.map((p) => <FeedPost key={p.post_id} post={p} />)}
                {hasNextPage && (
                  <button
                    onClick={() => void fetchNextPage()}
                    disabled={isFetchingNextPage}
                    style={{ width: '100%', padding: '10px', fontSize: 13, fontWeight: 600, color: '#10B981', background: 'none', border: '1px solid rgba(16,185,129,0.2)', borderRadius: 12, cursor: 'pointer' }}
                  >
                    {isFetchingNextPage ? 'Loading...' : 'Load more'}
                  </button>
                )}
              </>
            ) : (
              <div className="empty-state">
                <div className="empty-icon">
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#10B981" strokeWidth="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
                </div>
                <h3 style={{ fontSize: 15, fontWeight: 700, color: '#111827', marginBottom: 4 }}>No posts yet</h3>
                <p style={{ fontSize: 13, color: '#9CA3AF' }}>Be the first to share something!</p>
              </div>
            )}
          </div>
        )}

        {/* ── COHORTS ── */}
        {tab === 'cohorts' && (
          <div>
            <input
              value={cohortSearch}
              onChange={(e) => setCohortSearch(e.target.value)}
              placeholder="Search cohorts..."
              className="input-base"
              style={{ marginBottom: 16 }}
            />
            {cohortSearch.length > 1 && searchResults ? (
              <div>
                <p className="section-label">Search Results</p>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {searchResults.map((c) => (
                    <div key={c.id} className="card" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <div>
                        <p style={{ fontSize: 14, fontWeight: 700, color: '#111827' }}>{c.name}</p>
                        <p style={{ fontSize: 11, color: '#9CA3AF', marginTop: 2 }}>{c.member_count} members · {c.join_mode}</p>
                      </div>
                      <button onClick={() => join(c.id)} className="btn-accent" style={{ padding: '7px 14px', fontSize: 12 }}>
                        Join
                      </button>
                    </div>
                  ))}
                  {searchResults.length === 0 && (
                    <p style={{ fontSize: 13, color: '#9CA3AF', fontStyle: 'italic' }}>No results found</p>
                  )}
                </div>
              </div>
            ) : (
              <div>
                <p className="section-label">My Cohorts</p>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {(cohorts ?? []).map((c) => (
                    <button
                      key={c.id}
                      onClick={() => setSelectedCohort(c)}
                      style={{ textAlign: 'left', background: '#FFFFFF', border: '1px solid rgba(0,0,0,0.07)', borderRadius: 14, padding: '12px 14px', boxShadow: '0 1px 3px rgba(0,0,0,0.05)', cursor: 'pointer', transition: 'border-color 0.15s' }}
                    >
                      <p style={{ fontSize: 14, fontWeight: 700, color: '#111827' }}>{c.name}</p>
                      <p style={{ fontSize: 11, color: '#9CA3AF', marginTop: 2 }}>{c.member_count} members</p>
                    </button>
                  ))}
                  {!cohorts?.length && (
                    <div className="empty-state" style={{ padding: '32px 0' }}>
                      <p style={{ fontSize: 13, color: '#9CA3AF' }}>No cohorts yet — search to find some!</p>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* ── CIRCLE ── */}
        {tab === 'circle' && (
          <div>
            {/* Find People search */}
            <div style={{ marginBottom: 20 }}>
              <p className="section-label">Find People</p>
              <input
                value={peopleSearch}
                onChange={(e) => setPeopleSearch(e.target.value)}
                placeholder="Search by name..."
                style={{ width: '100%', padding: '10px 14px', borderRadius: 12, border: '1px solid rgba(0,0,0,0.1)', fontSize: 13, fontFamily: 'inherit', outline: 'none', marginBottom: 8 }}
              />
              {peopleSearch.length >= 2 && (peopleResults ?? []).length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {(peopleResults ?? []).map((u) => (
                    <div key={u.id} className="card" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <div style={{ width: 34, height: 34, borderRadius: '50%', background: 'rgba(16,185,129,0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, fontWeight: 700, color: '#10B981' }}>
                          {u.name[0]?.toUpperCase()}
                        </div>
                        <div>
                          <p style={{ fontSize: 13, fontWeight: 700, color: '#111827' }}>{u.name}</p>
                          <p style={{ fontSize: 11, color: '#9CA3AF' }}>{u.email}</p>
                        </div>
                      </div>
                      <button
                        onClick={() => startDm(u.id)}
                        disabled={startingDm}
                        className="btn-accent"
                        style={{ padding: '6px 14px', fontSize: 12 }}
                      >
                        Message
                      </button>
                    </div>
                  ))}
                </div>
              )}
              {peopleSearch.length >= 2 && (peopleResults ?? []).length === 0 && (
                <p style={{ fontSize: 12, color: '#9CA3AF', padding: '4px 0' }}>No users found</p>
              )}
            </div>

            {/* Suggestions */}
            {(suggestions ?? []).length > 0 && (
              <div style={{ marginBottom: 24 }}>
                <p className="section-label">Suggested Connections</p>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {(suggestions ?? []).slice(0, 3).map((m) => (
                    <div key={m.id} className="card" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                        <div style={{ width: 36, height: 36, borderRadius: '50%', background: 'rgba(124,58,237,0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, fontWeight: 700, color: '#7C3AED', flexShrink: 0 }}>
                          {(m.candidate_name ?? '?')[0]?.toUpperCase()}
                        </div>
                        <div style={{ minWidth: 0 }}>
                          <p style={{ fontSize: 13, fontWeight: 700, color: '#111827' }}>{m.candidate_name ?? 'User'}</p>
                          {m.candidate_domain && <p style={{ fontSize: 11, color: '#9CA3AF' }}>{m.candidate_domain}</p>}
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                        <button onClick={() => respond({ id: m.id, action: 'accept' })} className="btn-accent" style={{ padding: '6px 12px', fontSize: 12 }}>Connect</button>
                        <button onClick={() => respond({ id: m.id, action: 'reject' })} className="btn-ghost" style={{ padding: '6px 12px', fontSize: 12 }}>Skip</button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Circles */}
            <p className="section-label">Your Circle</p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {(circles ?? []).map((c) => (
                <button
                  key={c.id}
                  onClick={() => setSelectedCircle(c)}
                  style={{ textAlign: 'left', background: '#FFFFFF', border: '1px solid rgba(0,0,0,0.07)', borderRadius: 14, padding: '12px 14px', display: 'flex', alignItems: 'center', gap: 12, boxShadow: '0 1px 3px rgba(0,0,0,0.05)', cursor: 'pointer', transition: 'border-color 0.15s' }}
                >
                  <div style={{ width: 36, height: 36, borderRadius: '50%', background: '#F3F4F6', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, fontWeight: 700, color: '#6B7280', flexShrink: 0 }}>
                    {(c.other_user?.name ?? c.name ?? '?')[0]?.toUpperCase()}
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <p style={{ fontSize: 13, fontWeight: 700, color: '#111827' }}>{c.other_user?.name ?? c.name ?? 'DM'}</p>
                    {c.last_message && <p style={{ fontSize: 11, color: '#9CA3AF', overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>{c.last_message}</p>}
                  </div>
                </button>
              ))}
              {!circles?.length && (
                <div className="empty-state" style={{ padding: '32px 0' }}>
                  <p style={{ fontSize: 13, color: '#9CA3AF' }}>No connections yet — connect with people above!</p>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
