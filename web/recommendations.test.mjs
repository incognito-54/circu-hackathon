import assert from 'node:assert/strict';
import { test } from 'node:test';
import merrec from './merrec-category-transitions.json' with { type: 'json' };
import { evaluateMatching } from './recommendation-evaluation.mjs';
import { matchWant, similarListings, suggestWants } from './recommendations.mjs';

const camera = { id: 1, title: 'フィルムカメラ入門セット', description: '街のスナップ写真に', category: '家電', price: 9800 };
const cameraWant = { id: 10, title: 'フィルムカメラで街の写真を撮りたい', budget: 12000, category: '家電' };

test('buyers see relevant, available listings within their budget', () => {
  const results = matchWant([
    camera,
    { ...camera, id: 2, price: 13000 },
    { ...camera, id: 3, sold: true },
    { ...camera, id: 4, want_id: cameraWant.id },
    { ...camera, id: 5, category: '暮らし' },
  ], cameraWant);

  assert.deepEqual(results.map(({ item }) => item.id), [1]);
  assert.equal(results[0].reason, '「フィルムカメラ」が共通 · 家電に一致 · 予算内');
});

test('a category-only fallback explains the actual conditions', () => {
  const [entry] = matchWant([camera], { ...cameraWant, title: '電気ケトルを探しています' });

  assert.equal(entry.reason, '家電に一致 · 予算内');
});

test('similar items prioritize shared text and exclude sold or current items', () => {
  const related = { ...camera, id: 2, title: '街歩き用フィルムカメラ' };
  const unrelated = { ...camera, id: 3, title: '掃除機', description: '集じんフィルター付き' };
  const results = similarListings([camera, related, unrelated, { ...related, id: 4, sold: true }], camera);

  assert.deepEqual(results.map(item => item.id), [2, 3]);
});

test('related listings with equal content scores are ranked by MerRec viewing transitions', () => {
  const otherCategories = Object.entries(merrec.probabilities[camera.category])
    .filter(([category]) => category !== camera.category)
    .sort((first, second) => second[1] - first[1]);
  const [moreLikely, lessLikely] = [otherCategories[0], otherCategories.at(-1)];
  assert.ok(moreLikely[1] > lessLikely[1]);

  const items = [camera, { ...camera, id: 2, category: moreLikely[0] },
    { ...camera, id: 3, category: lessLikely[0] }];
  assert.deepEqual(similarListings(items, camera).map(item => item.id), [2, 3]);
});

test('sellers see matching open requests and can offer at the budget boundary', () => {
  const results = suggestWants([
    { ...cameraWant, id: 11, budget: 9799 },
    { ...cameraWant, id: 12, mine: true },
    { ...cameraWant, id: 13, closed: true },
    { ...cameraWant, id: 14, category: '暮らし' },
    { ...cameraWant, id: 15, title: '丈夫な電子レンジが欲しい' },
    { ...cameraWant, id: 16, budget: 9800 },
    { ...cameraWant, id: 17, category: '' },
  ], camera);

  assert.deepEqual(results.map(want => want.id), [17, 16]);
});

test('suggestions wait for a product name and valid price', () => {
  for (const fields of [{ title: ' ' }, { price: '' }, { price: '9800.5' }]) {
    assert.deepEqual(suggestWants([cameraWant], { ...camera, ...fields }), []);
  }
});

test('matching beats newest-first on the hand-labelled demo scenarios', context => {
  const result = evaluateMatching();
  const { model, recent, positive, negative, catalogueSize } = result;
  context.diagnostic(`${catalogueSize} demo listings, ${positive} positive and ${negative} no-match queries`);
  for (const [name, stats] of [['TF-IDF', model], ['Newest first', recent]]) {
    context.diagnostic(`${name}: Hit@1 ${stats.hitAt1}/${positive}, MRR@3 ${stats.mrrAt3.toFixed(3)}, empty ${stats.correctEmpty}/${negative}`);
  }

  assert.ok(model.hitAt1 > recent.hitAt1);
  assert.ok(model.mrrAt3 > recent.mrrAt3);
  assert.equal(model.correctEmpty, negative);
});
