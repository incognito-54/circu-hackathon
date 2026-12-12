import React, { useEffect, useRef, useState } from 'react';

const timestampFormat = new Intl.DateTimeFormat('ja-JP', {
  month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit',
});

function MessageTime({ seconds }) {
  const date = new Date(seconds * 1000);
  return <time dateTime={date.toISOString()}>{timestampFormat.format(date)}</time>;
}

function Inbox({ conversations, onOpen, onBrowse }) {
  if (!conversations.length) return <div className="empty-state">
    <p>メッセージはまだありません。気になる商品の詳細から出品者に連絡できます。</p>
    <button type="button" className="secondary" onClick={onBrowse}>商品一覧を見る</button>
  </div>;

  return <ul className="inbox-list">{conversations.map(entry => <li key={entry.id}>
    <button type="button" onClick={() => onOpen(entry.id)}>
      <strong>{entry.title}</strong>
      <span className="meta inbox-time"><MessageTime seconds={entry.updated_at} /></span>
      <span className="meta">相手 {entry.counterpart}</span>
      <span className="inbox-preview">{entry.last_message || 'メッセージはまだありません'}</span>
    </button>
  </li>)}</ul>;
}

export function Messages({ api, conversationId, onOpen, onBack, onBrowse, onProduct }) {
  const path = conversationId == null ? 'conversations' : `conversations/${conversationId}`;
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [revision, setRevision] = useState(0);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [sendStatus, setSendStatus] = useState('');
  const [sendError, setSendError] = useState('');
  const history = useRef(null);
  const count = data?.messages?.length;

  useEffect(() => {
    let current = true;
    api(path).then(result => {
      if (current) setData(result);
    }).catch(error => {
      if (current) setLoadError(error.message);
    }).finally(() => {
      if (current) setLoading(false);
    });
    return () => { current = false; };
  }, [api, path, revision]);

  useEffect(() => {
    if (history.current) history.current.scrollTop = history.current.scrollHeight;
  }, [count]);

  function refresh() {
    setLoadError('');
    setLoading(true);
    setRevision(current => current + 1);
  }

  async function send(event) {
    event.preventDefault();
    const body = draft.trim();
    if (!body || sending) return;
    setSending(true);
    setSendStatus('');
    setSendError('');
    try {
      await api(path, { body });
      setDraft('');
      setSendStatus('メッセージを送信しました。');
      refresh();
    } catch (error) {
      setSendError(error.message);
    } finally {
      setSending(false);
    }
  }

  return <section className="form messages-panel" aria-labelledby="messages-title">
    <div className="messages-heading">
      <h1 id="messages-title">メッセージ</h1>
      <button type="button" className="secondary" onClick={refresh} disabled={loading || sending}>更新</button>
    </div>
    {conversationId != null && <button type="button" className="text-button back" onClick={onBack}>← メッセージ一覧</button>}
    {loadError && <p className="notice error" role="alert">読み込めませんでした。{loadError}</p>}
    {loading && <p className="meta" role="status">読み込み中…</p>}
    {data?.conversations && <Inbox conversations={data.conversations} onOpen={onOpen} onBrowse={onBrowse} />}
    {data?.conversation && <>
      <div className="message-product">
        <h2><button type="button" className="title-button" onClick={() => onProduct(data.conversation.listing_id)}>{data.conversation.title}</button></h2>
        <p className="meta">相手 {data.conversation.counterpart}</p>
      </div>
      {count ? <ul className="message-history" ref={history} tabIndex={0} aria-label="メッセージ履歴">
        {data.messages.map(entry => <li key={entry.id} className={entry.mine ? 'message-mine' : undefined}>
          <span className="meta">{entry.mine ? 'あなた' : entry.sender_name} <MessageTime seconds={entry.created_at} /></span>
          <p>{entry.body}</p>
        </li>)}
      </ul> : <p className="meta">メッセージはまだありません。</p>}
      <form className="message-compose" onSubmit={send}>
        <label>メッセージを入力<textarea value={draft} onChange={event => setDraft(event.target.value)}
          disabled={sending} required maxLength={1000} rows={3} /></label>
        {sendError && <p className="notice error" role="alert">送信できませんでした。{sendError}</p>}
        {sendStatus && <p className="meta" role="status">{sendStatus}</p>}
        <button type="submit" disabled={sending || !draft.trim()}>{sending ? '送信中…' : '送信する'}</button>
      </form>
    </>}
  </section>;
}
