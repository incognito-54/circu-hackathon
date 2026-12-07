import React, { useState } from 'react';

const allowedFormats = ['image/jpeg', 'image/png', 'image/webp'];
const maximumOriginalSize = 12 * 1024 * 1024;
const maximumPhotoSize = 400 * 1024;

async function preparePhoto(file) {
  if (!allowedFormats.includes(file.type) || !file.size || file.size > maximumOriginalSize) {
    throw new Error('12 MB以下のJPEG・PNG・WebPの写真を選んでください。');
  }

  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error('写真を読み込めませんでした。別の写真を選んでください。');
  });
  try {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d', { alpha: false });
    for (const edge of [1280, 960, 720]) {
      const ratio = Math.min(1, edge / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
      canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.83));
      if (blob?.type === 'image/jpeg' && blob.size <= maximumPhotoSize) {
        return await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = reject;
          reader.readAsDataURL(blob);
        });
      }
    }
  } finally {
    bitmap.close();
  }
  throw new Error('写真の容量を調整できませんでした。別の写真を選んでください。');
}

export function ListingPhotoInput({ photo, onChange, preparing, onPreparing, busy }) {
  const [error, setError] = useState('');

  async function choose(event) {
    const file = event.currentTarget.files[0];
    event.currentTarget.value = '';
    if (!file) return;
    onPreparing(true);
    setError('');
    try { onChange(await preparePhoto(file)); }
    catch (failure) { setError(failure.message || '写真を読み込めませんでした。'); }
    finally { onPreparing(false); }
  }

  return <div className="listing-photo-field">
    <label>商品写真（任意・1枚）
      <input className="photo-input" type="file" accept={allowedFormats.join(',')} onChange={choose}
        aria-describedby="photo-input-help" disabled={busy || preparing} />
    </label>
    <p id="photo-input-help" className="meta">JPEG・PNG・WebP、12 MBまで。写真は出品時に公開されます。</p>
    {preparing && <p className="meta" role="status">写真を準備しています…</p>}
    {error && <p className="photo-error" role="alert">{error}</p>}
    {photo && <div className="listing-photo-preview">
      <img src={photo} alt="添付した商品写真のプレビュー" />
      <button type="button" className="secondary" disabled={busy || preparing} onClick={() => {
        onChange('');
        setError('');
      }}>写真を外す</button>
    </div>}
  </div>;
}
