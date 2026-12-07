import tote from './assets/canvas-tote.webp';
import camera from './assets/film-camera.webp';
import dripper from './assets/coffee-dripper.webp';
import books from './assets/photo-books.webp';

const demoPhotos = new Map([
  ['生成りのキャンバストート', { src: tote, alt: '生成りの帆布トートバッグ' }],
  ['フィルムカメラ入門セット', { src: camera, alt: 'フィルムカメラとストラップ、説明書' }],
  ['陶器のコーヒードリッパー', { src: dripper, alt: '深緑の陶器製コーヒードリッパー' }],
  ['週末の写真集 3冊セット', { src: books, alt: '風景写真を表紙にした3冊の写真集' }],
]);

export function findProductPhoto(item) {
  if (item?.has_photo) return { src: `/api/listing-photos/${item.id}`, alt: `${item.title}の商品写真` };
  const demo = item?.seller === 'デモ出品者' ? demoPhotos.get(item.title) : undefined;
  return demo && { ...demo, demo: true };
}

export const featuredPhoto = camera;
