import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { matchWant, similarListings, suggestWants } from './recommendations.mjs';
import { ListingPhotoInput } from './listing-photo.jsx';
import { Messages } from './messages.jsx';
import { Notifications, useNotifications } from './notifications.jsx';
import { featuredPhoto, findProductPhoto } from './product-photos.mjs';
import heroPhoto from './assets/circu-market.webp';
import './style.css';

const yen = new Intl.NumberFormat('ja-JP', { style: 'currency', currency: 'JPY' });
const emptyWant = { title: '', category: '', budget: '' };

async function api(path, data) {
  const response = await fetch(`/api/${path}`, data === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || result == null) throw new Error(result?.error || '操作を完了できませんでした。');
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

function ListingForm({ categories, conditions, want, wants, onSave, run, busy }) {
  const [fields, setFields] = useState({
    title: '', description: '', category: want?.category || categories[0], condition: conditions[0], price: '',
  });
  const [priceGuide, setPriceGuide] = useState(null);
  const [offerId, setOfferId] = useState('');
  const [photo, setPhoto] = useState('');
  const [preparingPhoto, setPreparingPhoto] = useState(false);
  const suggestedWants = useMemo(() => want || !wants ? [] : suggestWants(wants, fields), [want, wants, fields]);
  const offerUnavailable = offerId !== '' && !suggestedWants.some(entry => String(entry.id) === offerId);
  const change = event => {
    const { name, value } = event.target;
    setFields({ ...fields, [name]: value });
    if (name === 'category' || name === 'condition') setPriceGuide(null);
  };
  // Only send the three fields needed by Gemini.
  const { title, category, condition } = fields;
  return <form className="form" onSubmit={event => {
    event.preventDefault();
    if (busy || offerUnavailable || preparingPhoto) return;
    const listing = { ...fields, price: Number(fields.price) };
    if (photo) listing.photo = photo.slice('data:image/jpeg;base64,'.length);
    onSave(listing, want?.id ?? (Number(offerId) || null));
  }}>
    <h1>商品を出品する</h1>
    {want && <div className="guide offer-summary">
      <strong>{want.title}</strong>
      <p>この探しものへの出品 · 予算 {yen.format(want.budget)} まで</p>
    </div>}
    <label>商品名<input name="title" value={title} onChange={change} required minLength={2} maxLength={80} /></label>
    <ListingPhotoInput photo={photo} onChange={setPhoto} preparing={preparingPhoto} onPreparing={setPreparingPhoto} busy={busy} />
    <div className="columns">
      <label>カテゴリ<select name="category" value={category} onChange={change} disabled={!!want?.category}>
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
    <p className="meta">商品名・カテゴリ・状態と、似た出品があれば説明の一部をGeminiに送ります。</p>
    <label>価格（円）<input type="number" name="price" value={fields.price} onChange={change} required
      min="100" max={want?.budget ?? 1000000} /></label>
    <button type="button" className="secondary" disabled={busy} onClick={() => run(async () => {
      setPriceGuide(await api('estimate', { category, condition }));
    })}>デモ価格を推定する</button>
    {priceGuide && <div className="guide"><strong>{yen.format(priceGuide.price)}</strong><p>合成データで学習した参考値です。実際の相場とは異なります。</p>
      <button type="button" className="secondary" onClick={() => setFields(current => ({ ...current, price: priceGuide.price }))}>価格欄に入れる</button>
      {priceGuide.metrics && <details className="model-details">
        <summary>価格の推定方法と検証結果</summary>
        <p>カテゴリと商品の状態ごとの価格を学習しています。検証用の合成データ{priceGuide.metrics.test_count}件で平均絶対誤差は{yen.format(priceGuide.metrics.mae)}でした。全体の平均価格を使う場合は{yen.format(priceGuide.metrics.baseline_mae)}でした。</p>
      </details>}
    </div>}
    {!want && (suggestedWants.length > 0 || offerId !== '') && <div className="guide offer-picker">
      <label>探しものに応える（任意）
        <select value={offerId} onChange={event => setOfferId(event.target.value)} aria-describedby="offer-picker-help">
          <option value="">通常の出品にする</option>
          {offerUnavailable && <option value={offerId} disabled>選んだ探しものは現在の条件に合いません</option>}
          {suggestedWants.map(entry => <option key={entry.id} value={entry.id}>
            {entry.title}（{yen.format(entry.budget)}まで{entry.sample ? '・サンプル' : ''}）
          </option>)}
        </select>
      </label>
      <p id="offer-picker-help" className="meta">{offerUnavailable ?
        '候補を選び直すか、通常の出品に切り替えてください。' :
        '商品名や説明が近く、予算とカテゴリの条件に合う投稿です。選ぶと探しものにも出品が表示されます。'}</p>
    </div>}
    <button disabled={busy || offerUnavailable || preparingPhoto}>出品する</button>
  </form>;
}

function ProductPhoto({ item, eager = false, describe = false }) {
  const photo = findProductPhoto(item);
  const [failedPhoto, setFailedPhoto] = useState('');
  return <div className={`product-photo${describe && photo && !photo.demo ? ' product-photo-full' : ''}`}>
    {photo && photo.src !== failedPhoto ? <img key={photo.src} src={photo.src} alt={describe ? photo.alt : ''}
      width="960" height="720" decoding="async" loading={eager ? 'eager' : 'lazy'} onError={() => setFailedPhoto(photo.src)} /> :
      <span className="photo-unavailable">{photo ? '写真を読み込めませんでした' : '写真の登録なし'}</span>}
  </div>;
}

function ItemCard({ item, onOpen, reason }) {
  return <article className="card">
    <ProductPhoto item={item} />
    <div className="card-body">
      <p className="meta">{item.category} · {item.condition}</p>
      <h3><button className="title-button" onClick={onOpen}>{item.title}</button></h3>
      <div className="price-row">
        <strong>{yen.format(item.price)}</strong>
        <span className={item.sold ? 'sold-label' : undefined}>{item.sold ? '売り切れ' : item.segment}</span>
      </div>
      {reason && <p className="match-reason">{reason}</p>}
    </div>
  </article>;
}

function WantCard({ want, onOpen }) {
  return <article className="want-card">
    <div className="want-meta">
      <span>{want.category || 'カテゴリ指定なし'}</span>
      {want.sample ? <span>サンプル</span> : want.mine && <span>あなたの投稿</span>}
    </div>
    <h3><button className="title-button" onClick={onOpen}>{want.title}</button></h3>
    <div className="want-footer">
      <span>予算 <strong>{yen.format(want.budget)}</strong> まで</span>
      {want.closed && <span>受付終了</span>}
    </div>
  </article>;
}

function SearchBox({ label, placeholder, value, onChange }) {
  return <label className="search">
    <span className="visually-hidden">{label}</span>
    <span className="search-icon" aria-hidden="true" />
    <input type="search" placeholder={placeholder} value={value} onChange={event => onChange(event.target.value)} />
  </label>;
}

function WantForm({ categories, draft, setDraft, items, openItem, onPost, user, busy, onBack }) {
  const [preview, setPreview] = useState(null);
  const matches = useMemo(() => preview ? matchWant(items, preview) : [], [items, preview]);
  function change(event) {
    const { name, value } = event.target;
    setDraft(current => ({ ...current, [name]: value }));
    setPreview(null);
  }

  return <>
    <form className="form" onSubmit={event => {
      event.preventDefault();
      const request = { ...draft, title: draft.title.trim(), budget: Number(draft.budget) };
      if (event.nativeEvent.submitter?.value === 'post') onPost(request);
      else setPreview(request);
    }}>
      <button type="button" className="secondary back" onClick={onBack}>← 探しものポスト</button>
      <h1>探しものを書く</h1>
      <label>どんなものを探していますか？
        <textarea name="title" value={draft.title} onChange={change} rows={3} minLength={3} maxLength={100} required
          placeholder="例：家でコーヒーを淹れるための道具が欲しい" />
      </label>
      <div className="columns">
        <label>予算の上限（円）
          <input type="number" name="budget" value={draft.budget} onChange={change} min="100" max="1000000" required
            placeholder="3500" />
        </label>
        <label>カテゴリ
          <select name="category" value={draft.category} onChange={change}>
            <option value="">指定なし</option>
            {categories.map(category => <option key={category}>{category}</option>)}
          </select>
        </label>
      </div>
      <p className="meta">公開すると、条件に合う新しい出品をメニューの「通知」でお知らせします。投稿には住所や連絡先を含めないでください。</p>
      <div className="form-actions">
        <button type="submit" className="secondary" value="preview">候補を探す</button>
        <button type="submit" value="post" disabled={busy}>{user ? '探しものを公開' : '登録・ログインして投稿'}</button>
      </div>
    </form>
    {preview && <section className="related" aria-labelledby="preview-title" aria-live="polite">
      <h2 id="preview-title">予算内で見つかった候補</h2>
      {matches.length ? <div className="grid">{matches.map(({ item, reason }) =>
        <ItemCard key={item.id} item={item} reason={reason} onOpen={() => openItem(item)} />)}</div> :
        <p className="meta">いまは条件に合う出品が見つかりません。探しものを投稿すると、持っている人に希望が届きます。</p>}
    </section>}
  </>;
}

function WantDetail({ want, items, openItem, onPostOffer, onClose, onBack, busy }) {
  const offers = items.filter(item => item.want_id === want.id);
  const matches = useMemo(() => want.closed ? [] : matchWant(items, want), [items, want]);
  return <>
    <section className="form want-detail">
      <button type="button" className="secondary back" onClick={onBack}>← 探しものポスト</button>
      <div className="want-meta">
        <span>{want.category || 'カテゴリ指定なし'}</span>
        {want.sample && <span>サンプル</span>}
      </div>
      <h1>{want.title}</h1>
      <p>予算 <strong className="total">{yen.format(want.budget)}</strong> まで</p>
      {want.closed ? <p className="closed-note">受付を終了しました</p> : want.mine ?
        <button type="button" className="secondary back" onClick={onClose} disabled={busy}>受付を終了する</button> :
        <button type="button" onClick={onPostOffer} disabled={busy}>この探しものに出品する</button>}
    </section>
    {!!offers.length && <section className="related" aria-labelledby="offer-title">
      <h2 id="offer-title">この探しものへの出品</h2>
      <div className="grid">{offers.map(item => <ItemCard key={item.id} item={item} onOpen={() => openItem(item)} />)}</div>
    </section>}
    {!want.closed && <section className="related" aria-labelledby="want-match-title">
      <h2 id="want-match-title">{offers.length ? 'ほかに条件の近い商品' : '条件の近い商品'}</h2>
      {matches.length ? <div className="grid">{matches.map(({ item, reason }) =>
        <ItemCard key={item.id} item={item} reason={reason} onOpen={() => openItem(item)} />)}</div> :
        <p className="meta">いまは条件に合う別の出品が見つかりません。</p>}
    </section>}
  </>;
}

function App() {
  const [catalog, setCatalog] = useState({ items: [], categories: [], conditions: [] });
  const [wants, setWants] = useState(null);
  const [wantDraft, setWantDraft] = useState(emptyWant);
  const [user, setUser] = useState(null);
  const [view, setView] = useState('catalog');
  const [filter, setFilter] = useState('');
  const [term, setTerm] = useState('');
  const [priceOrder, setPriceOrder] = useState('');
  const [wantTerm, setWantTerm] = useState('');
  const [selected, setSelected] = useState(null);
  const [afterAuth, setAfterAuth] = useState({ view: 'catalog', id: null });
  const [purchases, setPurchases] = useState([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const notificationFeed = useNotifications(api, user?.id);
  const unreadNotifications = notificationFeed.data?.unread_count ?? 0;
  const refreshWants = async () => setWants((await api('wants')).wants);
  const refresh = () => Promise.all([api('catalog').then(setCatalog), refreshWants()]);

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

  function navigate(next, id = null) {
    setView(next);
    setSelected(id);
    setError('');
    setMessage('');
    window.scrollTo(0, 0);
  }

  function authenticate(mode, next, id = null) {
    setAfterAuth({ view: next, id });
    navigate(mode);
  }

  const keyword = term.normalize('NFKC').trim().toLowerCase();
  const matches = catalog.items.filter(item => (!filter || item.category === filter) &&
    `${item.title} ${item.description}`.normalize('NFKC').toLowerCase().includes(keyword));
  if (priceOrder === 'low') matches.sort((a, b) => a.price - b.price);
  if (priceOrder === 'high') matches.sort((a, b) => b.price - a.price);
  const wantKeyword = wantTerm.normalize('NFKC').trim().toLowerCase();
  const matchingWants = wantKeyword ? wants?.filter(entry =>
    `${entry.title} ${entry.category}`.normalize('NFKC').toLowerCase().includes(wantKeyword)) : wants;
  const pictured = catalog.items.filter(entry => !entry.sold && findProductPhoto(entry));
  const featured = pictured.find(entry => entry.title === 'フィルムカメラ入門セット') ?? pictured[0];
  const item = catalog.items.find(entry => entry.id === selected);
  const want = wants?.find(entry => entry.id === selected);
  const recommendations = useMemo(() => view === 'item' && item ? similarListings(catalog.items, item) : [],
    [catalog.items, item, view]);

  function openItem(entry) {
    navigate('item', entry.id);
  }

  async function openSellerMessage(listingId) {
    const conversation = await api('conversations', { listing_id: listingId });
    navigate('conversation', conversation.id);
  }

  async function openNotifiedListing(entry) {
    const latest = await api('catalog');
    if (!latest.items.some(item => item.id === entry.listing_id)) throw new Error('この商品は表示できません。');
    setCatalog(latest);

    let needsReadRetry = false;
    if (entry.read_at == null) {
      try { await notificationFeed.markRead(entry.id); }
      catch { needsReadRetry = true; }
    }
    navigate('item', entry.listing_id);
    if (needsReadRetry) setMessage('通知の既読を反映できませんでした。');
  }

  return <>
    <header className="site-header"><nav aria-label="メインナビゲーション">
      <div className="nav-browse">
        <button className="wordmark" onClick={() => navigate('catalog')}>Circu<span>.</span></button>
        <div className="nav-sections">
          <button className="nav-link" aria-current={view === 'catalog' ? 'page' : undefined}
            onClick={() => navigate('catalog')}>商品一覧</button>
          <button className="nav-link" aria-current={view.startsWith('want') ? 'page' : undefined}
            onClick={() => navigate('wants')}>探しものポスト</button>
          {user && <button className="nav-link" aria-current={view === 'messages' || view === 'conversation' ? 'page' : undefined}
            onClick={() => navigate('messages')}>メッセージ</button>}
          {user && <>
            <button className="nav-link notification-nav" aria-current={view === 'notifications' ? 'page' : undefined}
              aria-describedby={unreadNotifications ? 'notification-count' : undefined}
              onClick={() => {
                navigate('notifications');
                notificationFeed.refresh();
              }}>通知{unreadNotifications > 0 && <span className="notification-badge" aria-hidden="true">
                {unreadNotifications > 99 ? '99+' : unreadNotifications}
              </span>}</button>
            <span id="notification-count" className="visually-hidden" role="status">
              {unreadNotifications > 0 ? `未読の通知が${unreadNotifications}件あります。` : ''}
            </span>
          </>}
        </div>
      </div>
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
            setWantDraft(emptyWant);
            setWants(current => current?.filter(entry => !entry.closed).map(entry => ({ ...entry, mine: false })) ?? null);
            navigate('catalog');
            await refreshWants();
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
        <section className="hero" aria-label="商品を探す">
          <div className="hero-actions">
            <button onClick={() => navigate('want-form')}>探しものを書く</button>
            <a href="#market-title">出品を見る <span aria-hidden="true">↓</span></a>
          </div>
          <div className="hero-media">
            {featured ? <button type="button" className="featured-product" onClick={() => openItem(featured)}
              aria-label={`おすすめの出品、${featured.title}を見る`}>
              <ProductPhoto item={featured} eager />
              <span className="feature-info">
                <span><strong>{featured.title}</strong><span>{yen.format(featured.price)}</span></span>
                <span className="feature-arrow" aria-hidden="true">↗</span>
              </span>
            </button> : <div className="product-photo">
              <img src={catalog.categories.length ? heroPhoto : featuredPhoto} alt="" fetchPriority="high" />
            </div>}
          </div>
        </section>
        <section className="catalog" aria-labelledby="market-title">
          <div className="section-title catalog-title">
            <div><h1 id="market-title">出品された商品</h1>
              <span className="result-count" aria-live="polite">{catalog.categories.length ? `${matches.length}件` : '読み込み中…'}</span>
            </div>
            <SearchBox label="商品を検索" placeholder="商品名・説明で検索" value={term} onChange={setTerm} />
          </div>
          <div className="catalog-controls">
            <div className="filters" role="group" aria-label="カテゴリで絞る">{['', ...catalog.categories].map(option =>
              <button key={option} aria-pressed={option === filter} onClick={() => setFilter(option)}>{option || 'すべて'}</button>)}</div>
            <label className="catalog-order">
              <span className="visually-hidden">商品の並び順</span>
              <select value={priceOrder} onChange={event => setPriceOrder(event.target.value)}>
                <option value="">新着順</option>
                <option value="low">価格が安い順</option>
                <option value="high">価格が高い順</option>
              </select>
            </label>
          </div>
          {matches.length ? <div className="grid">{matches.map(entry =>
            <ItemCard key={entry.id} item={entry} onOpen={() => openItem(entry)} />)}</div> :
            !!catalog.categories.length && <div className="empty-state">
              <p>条件に合う出品が見つかりません。</p>
              {(term || filter) && <button type="button" className="secondary" onClick={() => {
                setTerm('');
                setFilter('');
              }}>検索条件をクリア</button>}
            </div>}
        </section>
        {!!wants?.some(entry => !entry.closed) && <section className="home-wants" aria-labelledby="home-want-title">
          <div className="section-title">
            <h2 id="home-want-title">募集中の探しもの</h2>
            <button className="text-button" onClick={() => navigate('wants')}>すべて見る <span aria-hidden="true">↗</span></button>
          </div>
          <div className="wants-grid">{wants.filter(entry => !entry.closed).slice(0, 2).map(entry =>
            <WantCard key={entry.id} want={entry} onOpen={() => navigate('want', entry.id)} />)}</div>
        </section>}
      </>}
      {view === 'wants' && <section aria-labelledby="want-board-title">
        <div className="board-heading">
          <div>
            <h1 id="want-board-title">探しものポスト</h1>
            <p>近い出品を探したり、手元にあるものを探している人に届けたりできます。</p>
          </div>
          <button onClick={() => navigate('want-form')}>探しものを書く</button>
        </div>
        <div className="board-search">
          <SearchBox label="探しものを検索" placeholder="投稿内容・カテゴリで検索" value={wantTerm} onChange={setWantTerm} />
          <span className="result-count" aria-live="polite">{matchingWants ? `${matchingWants.length}件` : '読み込み中…'}</span>
        </div>
        {matchingWants?.length ? <div className="wants-grid">{matchingWants.map(entry =>
          <WantCard key={entry.id} want={entry} onOpen={() => navigate('want', entry.id)} />)}</div> :
          wants && <div className="empty-state">
            <p>{wantKeyword ? '条件に合う探しものが見つかりません。' : 'まだ探しものがありません。'}</p>
            {wantKeyword && <button type="button" className="secondary" onClick={() => setWantTerm('')}>検索条件をクリア</button>}
          </div>}
      </section>}
      {view === 'want-form' && <WantForm categories={catalog.categories} draft={wantDraft} setDraft={setWantDraft}
        items={catalog.items} openItem={openItem} onBack={() => navigate('wants')} user={user} busy={busy}
        onPost={fields => {
          if (!user) return authenticate('register', 'want-form');
          run(async () => {
            const result = await api('wants', fields);
            setWantDraft(emptyWant);
            await refreshWants();
            navigate('want', result.id);
            setMessage('探しものを公開しました。条件に合う新しい出品は「通知」でお知らせします。');
          });
        }} />}
      {view === 'want' && (want ? <WantDetail want={want} items={catalog.items} openItem={openItem}
        busy={busy || !catalog.categories.length}
        onBack={() => navigate('wants')}
        onPostOffer={() => user ? navigate('listing', want.id) : authenticate('login', 'listing', want.id)}
        onClose={() => run(async () => {
          await api('wants/close', { id: want.id });
          await refreshWants();
          setMessage('受付を終了しました。');
        })} /> : <section className="form">
          <p>この探しものは受付を終了したか、表示できません。</p>
          <button className="secondary" onClick={() => navigate('wants')}>探しものポストに戻る</button>
        </section>)}
      {view === 'item' && item && <>
        <section className="item-page" aria-labelledby="item-title">
          <button className="text-button back" onClick={() => navigate('catalog')}>← 商品一覧</button>
          <div className="item-layout">
            <ProductPhoto item={item} eager describe />
            <div className="item-panel">
              <p className="meta">{item.category} · {item.condition}</p>
              <h1 id="item-title">{item.title}</h1>
              <strong className="total">{yen.format(item.price)}</strong>
              <p className="description">{item.description}</p>
              <p className="item-seller">出品者 {item.seller}{findProductPhoto(item)?.demo && <span>デモ商品のイメージ画像</span>}</p>
              {item.sold && <p className="sold-label">売り切れ</p>}
              {user?.id === item.seller_id ? !item.sold && <p>あなたの出品です。</p> :
                <div className="item-actions">
                  {!item.sold && (user ? <button disabled={busy} onClick={() => setView('checkout')}>購入手続きへ</button> :
                    <button onClick={() => authenticate('login', 'item', item.id)}>ログインして購入</button>)}
                  <button type="button" className="secondary" disabled={busy} onClick={() => user ?
                    run(() => openSellerMessage(item.id)) : authenticate('login', 'message-start', item.id)}>出品者にメッセージ</button>
                </div>}
            </div>
          </div>
        </section>
        {!!recommendations.length && <section className="related" aria-labelledby="related-title">
          <h2 id="related-title">似ている商品</h2>
          <p className="meta">商品の近さに、米国Mercariの公開データ <a href="https://huggingface.co/datasets/mercari-us/merrec" target="_blank" rel="noreferrer">MerRec</a> の閲覧傾向を加えています。</p>
          <div className="grid">{recommendations.map(entry =>
            <ItemCard key={entry.id} item={entry} onOpen={() => openItem(entry)} />)}</div>
        </section>}
      </>}
      {view === 'checkout' && item && <section className="form">
        <button className="text-button back" onClick={() => setView('item')}>← 商品詳細</button>
        <h1>購入内容を確認</h1>
        <div className="checkout-item"><ProductPhoto item={item} eager />
          <div><p>{item.title}</p><strong className="total">{yen.format(item.price)}</strong></div>
        </div>
        <p className="meta">デモ購入です。請求や配送は発生しません。</p>
        <button disabled={busy} onClick={() => run(async () => {
          const order = await api('purchase', { id: item.id });
          const result = await api('purchases');
          setPurchases(result.items);
          navigate('purchases');
          setMessage(order.closed_want_id ? '購入が完了し、探しものの受付を終了しました。' : '購入が完了しました。');
          await refresh();
        })}>デモ購入を確定する</button>
      </section>}
      {view === 'purchases' && <section className="form"><h1>購入履歴</h1>
        {purchases.length ? <ul className="receipts">{purchases.map(entry => <li key={entry.id}>
          <ProductPhoto item={entry} /><span>{entry.title}</span><strong>{yen.format(entry.price)}</strong>
        </li>)}</ul> : <p>購入履歴はまだありません。</p>}
      </section>}
      {user && (view === 'messages' || view === 'conversation') && <Messages key={view === 'messages' ? 'inbox' : selected}
        api={api} conversationId={selected} onOpen={id => navigate('conversation', id)} onBack={() => navigate('messages')}
        onBrowse={() => navigate('catalog')} onProduct={id => navigate('item', id)} />}
      {user && view === 'notifications' && <Notifications feed={notificationFeed} onOpen={openNotifiedListing} />}
      {(view === 'register' || view === 'login') && <Auth mode={view} setMode={navigate} busy={busy} onAuth={(mode, credentials) => {
        if (!busy) run(async () => {
          const account = (await api(mode, credentials)).user;
          setUser(account);
          await refreshWants();
          if (afterAuth.view === 'message-start') {
            const listing = catalog.items.find(entry => entry.id === afterAuth.id);
            navigate('item', afterAuth.id);
            if (listing && listing.seller_id !== account.id) await openSellerMessage(listing.id);
          } else {
            navigate(afterAuth.view, afterAuth.id);
          }
        });
      }} />}
      {view === 'listing' && (selected && (!want || want.closed) ? <section className="form">
        <p>この探しものへの受付は終了しました。</p>
        <button className="secondary" onClick={() => navigate('wants')}>探しものポストに戻る</button>
      </section> : <ListingForm key={selected ?? 'new'} {...catalog} want={selected ? want : null} wants={wants}
        run={run} busy={busy} onSave={(fields, requested) => run(async () => {
          await api('listings', requested ? { ...fields, want_id: requested } : fields);
          await refresh();
          navigate(requested ? 'want' : 'catalog', requested);
          setFilter('');
          setTerm('');
          setMessage('商品を出品しました。');
        })} />)}
    </main>
  </>;
}

createRoot(document.getElementById('root')).render(<App />);
