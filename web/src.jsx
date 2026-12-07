import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { similarListings } from './recommendations.mjs';
import './style.css';

const yen = new Intl.NumberFormat('ja-JP', { style: 'currency', currency: 'JPY' });
const icons = { ファッション: '◒', '本・ホビー': '▤', 家電: '◉', 暮らし: '◇' };

async function api(path, data) {
  const response = await fetch(`/api/${path}`, data === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || '操作を完了できませんでした。');
  return result;
}

function Auth({ mode, setMode, onAuth, busy }) {
  return <form className="form" onSubmit={event => {
    event.preventDefault();
    onAuth(mode, Object.fromEntries(new FormData(event.currentTarget)));
  }}>
    <h1>{mode === 'register' ? 'アカウントを作る' : 'ログイン'}</h1>
    <label>ユーザー名<input name="name" required minLength={2} maxLength={40} autoComplete="username" /></label>
    <label>パスワード<input name="password" required type="password" minLength={10} maxLength={128}
      autoComplete={mode === 'register' ? 'new-password' : 'current-password'} /></label>
    <button type="submit" disabled={busy}>{mode === 'register' ? '登録する' : 'ログイン'}</button>
    <button type="button" className="secondary" onClick={() => setMode(mode === 'register' ? 'login' : 'register')}>
      {mode === 'register' ? '登録済みの方はこちら' : 'はじめての方はこちら'}
    </button>
  </form>;
}

function ListingForm({ categories, conditions, onSave, run, busy }) {
  const [fields, setFields] = useState({ title: '', description: '', category: categories[0], condition: conditions[0], price: '' });
  const [priceGuide, setPriceGuide] = useState(null);
  const change = event => {
    const { name, value } = event.target;
    setFields({ ...fields, [name]: value });
    if (name === 'category' || name === 'condition') setPriceGuide(null);
  };
  // Only send the three fields needed by Gemini.
  const { title, category, condition } = fields;
  return <form className="form" onSubmit={event => {
    event.preventDefault();
    onSave({ ...fields, price: Number(fields.price) });
  }}>
    <h1>商品を出品する</h1>
    <label>商品名<input name="title" value={title} onChange={change} required minLength={2} maxLength={80} /></label>
    <div className="columns">
      <label>カテゴリ<select name="category" value={category} onChange={change}>
        {categories.map(option => <option key={option}>{option}</option>)}
      </select></label>
      <label>商品の状態<select name="condition" value={condition} onChange={change}>
        {conditions.map(option => <option key={option}>{option}</option>)}
      </select></label>
    </div>
    <label>商品説明<textarea name="description" value={fields.description} onChange={change} required maxLength={800} rows={4} /></label>
    <button type="button" className="secondary" disabled={busy || title.trim().length < 2} onClick={() => run(async () => {
      const result = await api('description', { title, category, condition });
      setFields(current => ({ ...current, description: result.description }));
    })}>Geminiで説明の下書きを作る</button>
    <p className="meta">下書きの生成には、商品名・カテゴリ・状態をGeminiに送ります。</p>
    <label>価格（円）<input type="number" name="price" value={fields.price} onChange={change} required min="100" max="1000000" /></label>
    <button type="button" className="secondary" disabled={busy} onClick={() => run(async () => {
      setPriceGuide(await api('estimate', { category, condition }));
    })}>デモ価格を推定する</button>
    {priceGuide && <div className="guide"><strong>{yen.format(priceGuide.price)}</strong><p>合成データで学習した参考値です。実際の相場とは異なります。</p>
      <button type="button" className="secondary" onClick={() => setFields(current => ({ ...current, price: priceGuide.price }))}>価格欄に入れる</button>
    </div>}
    <button disabled={busy}>出品する</button>
  </form>;
}

function ItemCard({ item, onOpen }) {
  return <article className="card">
    <div className={`card-image tone-${Object.keys(icons).indexOf(item.category)}`} aria-hidden="true">{icons[item.category]}</div>
    <div className="card-body">
      <p className="meta">{item.category} · {item.condition}</p>
      <h3><button className="title-button" onClick={onOpen}>{item.title}</button></h3>
      <div className="price-row"><strong>{yen.format(item.price)}</strong><span>{item.sold ? '売り切れ' : item.segment}</span></div>
    </div>
  </article>;
}

function App() {
  const [catalog, setCatalog] = useState({ items: [], categories: [], conditions: [] });
  const [user, setUser] = useState(null);
  const [view, setView] = useState('catalog');
  const [filter, setFilter] = useState('');
  const [term, setTerm] = useState('');
  const [selected, setSelected] = useState(null);
  const [afterAuth, setAfterAuth] = useState({ view: 'catalog', item: null });
  const [purchases, setPurchases] = useState([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const refresh = async () => setCatalog(await api('catalog'));

  useEffect(() => {
    Promise.all([refresh(), api('me').then(result => setUser(result.user))]).catch(err => setError(err.message));
  }, []);

  async function run(operation) {
    setBusy(true);
    setError('');
    setMessage('');
    try { await operation(); }
    catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  function navigate(next) {
    setView(next);
    setSelected(null);
    setError('');
    setMessage('');
  }

  function authenticate(mode, next, itemId = null) {
    setAfterAuth({ view: next, item: itemId });
    navigate(mode);
  }

  const matches = catalog.items.filter(item => (!filter || item.category === filter) &&
    `${item.title} ${item.description}`.toLowerCase().includes(term.trim().toLowerCase()));
  const item = catalog.items.find(entry => entry.id === selected);
  const recommendations = useMemo(() => view === 'item' && item ? similarListings(catalog.items, item) : [],
    [catalog.items, item, view]);

  function openItem(entry) {
    navigate('item');
    setSelected(entry.id);
  }

  return <>
    <header><nav aria-label="メインナビゲーション">
      <button className="wordmark" onClick={() => navigate('catalog')}>Circu<span>.</span></button>
      <div className="navigation">
        {user ? <>
          <button className="secondary" disabled={busy} onClick={() => run(async () => {
            const result = await api('purchases');
            setPurchases(result.items);
            navigate('purchases');
          })}>購入履歴</button>
          <button className="secondary" disabled={busy} onClick={() => run(async () => {
            await api('logout', {});
            setUser(null);
            navigate('catalog');
          })}>ログアウト</button>
        </> : <button className="secondary" onClick={() => authenticate('login', 'catalog')}>ログイン</button>}
        <button onClick={() => user ? navigate('listing') : authenticate('register', 'listing')}
          disabled={!catalog.categories.length}>出品する</button>
      </div>
    </nav></header>
    <main>
      {error && <div className="notice error" role="alert">{error}</div>}
      {message && <div className="notice" role="status">{message}</div>}
      {view === 'catalog' && <>
        <section className="hero">
          <h1>使わなくなったものを、<br />次の人へ。</h1>
          <label className="search">商品を検索<input type="search" placeholder="例：カメラ、コーヒー" value={term}
            onChange={event => setTerm(event.target.value)} /></label>
        </section>
        <section aria-labelledby="market-title">
          <div className="section-title"><h2 id="market-title">出品された商品</h2><span>{matches.length}件</span></div>
          <div className="filters" aria-label="カテゴリで絞る">{['', ...catalog.categories].map(option =>
            <button key={option} aria-pressed={option === filter} onClick={() => setFilter(option)}>{option || 'すべて'}</button>)}</div>
          {matches.length ? <div className="grid">{matches.map(entry =>
            <ItemCard key={entry.id} item={entry} onOpen={() => openItem(entry)} />)}</div> :
            <p className="meta">表示できる商品がありません。</p>}
        </section>
      </>}
      {view === 'item' && item && <>
        <section className="form">
          <button className="secondary back" onClick={() => navigate('catalog')}>← 商品一覧</button>
          <h1>{item.title}</h1><p className="meta">{item.category} · {item.condition} · 出品者 {item.seller}</p>
          <p className="description">{item.description}</p><strong className="total">{yen.format(item.price)}</strong>
          {item.sold ? <p>売り切れ</p> : user?.id === item.seller_id ? <p>あなたの出品です。</p> :
            user ? <button onClick={() => setView('checkout')}>購入手続きへ</button> :
              <button onClick={() => authenticate('login', 'item', item.id)}>ログインして購入</button>}
        </section>
        {!!recommendations.length && <section className="related" aria-labelledby="related-title">
          <h2 id="related-title">似ている商品</h2>
          <p className="meta">商品名・説明・カテゴリ・価格から近い出品を表示します。</p>
          <div className="grid">{recommendations.map(entry =>
            <ItemCard key={entry.id} item={entry} onOpen={() => {
              openItem(entry);
              window.scrollTo(0, 0);
            }} />)}</div>
        </section>}
      </>}
      {view === 'checkout' && item && <section className="form">
        <button className="secondary back" onClick={() => setView('item')}>← 商品詳細</button>
        <h1>購入内容を確認</h1><p>{item.title}</p><strong className="total">{yen.format(item.price)}</strong>
        <p className="meta">デモ購入です。請求や配送は発生しません。</p>
        <button disabled={busy} onClick={() => run(async () => {
          await api('purchase', { id: item.id });
          const result = await api('purchases');
          setPurchases(result.items);
          navigate('purchases');
          setMessage('購入が完了しました。');
          await refresh();
        })}>デモ購入を確定する</button>
      </section>}
      {view === 'purchases' && <section className="form"><h1>購入履歴</h1>
        {purchases.length ? <ul className="receipts">{purchases.map(entry => <li key={entry.id}>
          <span>{entry.title}</span><strong>{yen.format(entry.price)}</strong>
        </li>)}</ul> : <p>購入履歴はまだありません。</p>}
      </section>}
      {(view === 'register' || view === 'login') && <Auth mode={view} setMode={navigate} busy={busy} onAuth={(mode, credentials) => {
        if (!busy) run(async () => {
          setUser((await api(mode, credentials)).user);
          navigate(afterAuth.view);
          setSelected(afterAuth.item);
        });
      }} />}
      {view === 'listing' && <ListingForm {...catalog} run={run} busy={busy} onSave={fields => run(async () => {
        await api('listings', fields);
        navigate('catalog');
        setFilter('');
        setTerm('');
        setMessage('商品を出品しました。');
        await refresh();
      })} />}
    </main>
  </>;
}

createRoot(document.getElementById('root')).render(<App />);
