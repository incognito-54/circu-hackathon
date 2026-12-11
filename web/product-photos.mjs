import tote from './assets/canvas-tote.webp';
import camera from './assets/film-camera.webp';
import dripper from './assets/coffee-dripper.webp';
import books from './assets/photo-books.webp';
import shirt from './assets/linen-shirt.webp';
import bag from './assets/leather-crossbody.webp';
import sneakers from './assets/trail-sneakers.webp';
import headphones from './assets/wireless-headphones.webp';
import keyboard from './assets/compact-keyboard.webp';
import speaker from './assets/bluetooth-speaker.webp';
import lamp from './assets/dome-lamp.webp';
import plates from './assets/stoneware-plates.webp';
import server from './assets/glass-coffee-server.webp';
import guide from './assets/city-guide.webp';
import watercolor from './assets/watercolor-kit.webp';
import chess from './assets/wood-chess.webp';

const demoPhotos = new Map([
  ['生成りのキャンバストート', { src: tote, alt: '生成りの帆布トートバッグ' }],
  ['フィルムカメラ入門セット', { src: camera, alt: 'フィルムカメラとストラップ、説明書' }],
  ['陶器のコーヒードリッパー', { src: dripper, alt: '深緑の陶器製コーヒードリッパー' }],
  ['週末の写真集 3冊セット', { src: books, alt: '風景写真を表紙にした3冊の写真集' }],
  ['サックスブルーのリネンシャツ', { src: shirt, alt: 'たたんだ淡いブルーの長袖リネンシャツ' }],
  ['ブラウンのレザーショルダーバッグ', { src: bag, alt: 'ストラップ付きの茶色いレザーショルダーバッグ' }],
  ['アイボリーのトレイルスニーカー', { src: sneakers, alt: 'モスグリーンの切り替えが入ったアイボリーのスニーカー' }],
  ['ワイヤレスヘッドホン（サンドベージュ）', { src: headphones, alt: 'サンドベージュのワイヤレスヘッドホン' }],
  ['クリーム色のコンパクトキーボード', { src: keyboard, alt: 'クリーム色の小型キーボード' }],
  ['オリーブ色のBluetoothスピーカー', { src: speaker, alt: '持ち手付きのオリーブ色の小型スピーカー' }],
  ['アイボリーのドーム型デスクライト', { src: lamp, alt: 'アイボリーのドーム型シェードのデスクライト' }],
  ['釉薬の小皿 3枚セット', { src: plates, alt: '緑と赤茶と生成りの陶器の小皿3枚' }],
  ['耐熱ガラスのコーヒーサーバー', { src: server, alt: '透明な耐熱ガラスのコーヒーサーバー' }],
  ['東京の建築さんぽガイド', { src: guide, alt: '表紙に東京の建物が描かれた建築ガイド' }],
  ['携帯用の水彩絵具セット', { src: watercolor, alt: '小さな金属ケースに入った水彩絵具と筆' }],
  ['折りたたみ木製チェスセット', { src: chess, alt: '木の駒を並べた折りたたみ式チェス盤' }],
]);

export function findProductPhoto(item) {
  if (item?.has_photo) return { src: `/api/listing-photos/${item.id}`, alt: `${item.title}の商品写真` };
  const demo = item?.seller === 'デモ出品者' ? demoPhotos.get(item.title) : undefined;
  return demo && { ...demo, demo: true };
}

export const featuredPhoto = camera;
