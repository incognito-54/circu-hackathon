import React, { useEffect, useRef, useState } from 'react';

const updateInterval = 30_000;
const initialState = { userId: null, data: null, loading: false, error: '' };
const yen = new Intl.NumberFormat('ja-JP', { style: 'currency', currency: 'JPY' });
const timestampFormat = new Intl.DateTimeFormat('ja-JP', {
  month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit',
});

export function useNotifications(api, userId) {
  const [state, setState] = useState(initialState);
  const sessionRef = useRef(null);

  useEffect(() => {
    if (userId == null) {
      setState(initialState);
      return;
    }

    let pending = null;
    let generation = 0;
    const session = { userId, refresh };
    sessionRef.current = session;

    function refresh(supersede = false) {
      if (pending && !supersede) return pending;
      const version = ++generation;
      const isCurrent = () => sessionRef.current === session && generation === version;
      setState(current => ({ ...(current.userId === userId ? current : initialState), userId, loading: true }));
      pending = api('notifications').then(data => {
        if (isCurrent()) setState({ userId, data, loading: false, error: '' });
      }).catch(() => {
        if (isCurrent()) setState(current => ({ ...current, loading: false, error: '通知を読み込めませんでした。' }));
      }).finally(() => {
        if (isCurrent()) pending = null;
      });
      return pending;
    }

    function refreshWhenVisible() {
      if (document.visibilityState === 'visible') refresh();
    }

    refresh();
    window.addEventListener('focus', refreshWhenVisible);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    const timer = window.setInterval(refreshWhenVisible, updateInterval);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refreshWhenVisible);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
      sessionRef.current = null;
    };
  }, [api, userId]);

  async function markRead(id) {
    const session = sessionRef.current;
    await api('notifications/read', { id });
    if (!session || sessionRef.current !== session) return;

    const readAt = Math.floor(Date.now() / 1000);
    setState(current => {
      if (current.userId !== session.userId || !current.data?.notifications.some(entry => entry.id === id && entry.read_at == null)) return current;
      const notifications = current.data.notifications.map(entry => entry.id === id ? { ...entry, read_at: readAt } : entry);
      return { ...current, data: { notifications, unread_count: Math.max(0, current.data.unread_count - 1) } };
    });
    session.refresh(true);
  }

  return {
    ...(state.userId === userId ? state : initialState),
    refresh: () => sessionRef.current?.refresh(),
    markRead,
  };
}

export function Notifications({ feed, onOpen }) {
  const { data, loading, error, refresh, markRead } = feed;
  const [acting, setActing] = useState(false);
  const [actionError, setActionError] = useState('');

  async function act(work) {
    setActing(true);
    setActionError('');
    try { await work(); }
    catch (failure) { setActionError(failure.message); }
    finally { setActing(false); }
  }

  return <section className="form notifications-panel" aria-labelledby="notifications-title">
    <div className="messages-heading">
      <h1 id="notifications-title">通知</h1>
      <button type="button" className="secondary" onClick={() => refresh()} disabled={loading}>更新</button>
    </div>
    {error && <p className="notice error" role="alert">{error}</p>}
    {actionError && <p className="notice error" role="alert">{actionError}</p>}
    {!data && !error && <p className="meta" role="status">読み込み中…</p>}
    {data && (data.notifications.length ? <ul className="notification-list">{data.notifications.map(entry => {
      const unread = entry.read_at == null;
      const created = new Date(entry.created_at * 1000);
      return <li key={entry.id} className={unread ? 'notification-unread' : undefined}>
        <div className="notification-detail">
          <p className="meta">「{entry.want_title}」に合う出品</p>
          <h2><button type="button" className="title-button" disabled={acting}
            onClick={() => act(() => onOpen(entry))}>{entry.listing_title}</button></h2>
          <strong>{yen.format(entry.price)}</strong>
        </div>
        <div className="notification-controls">
          <p className="meta"><time dateTime={created.toISOString()}>{timestampFormat.format(created)}</time>{unread && ' · 未読'}</p>
          {unread && <button type="button" className="text-button" disabled={acting}
            onClick={() => act(() => markRead(entry.id))}>既読にする</button>}
        </div>
      </li>;
    })}</ul> : <p className="meta">通知はまだありません。探しものに合う新しい出品が見つかると、ここに表示されます。</p>)}
  </section>;
}
