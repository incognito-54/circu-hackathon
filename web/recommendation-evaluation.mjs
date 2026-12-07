import { matchWant } from './recommendations.mjs';

// A fixed, hand-labelled demo catalogue. Higher IDs simulate newer items.
const catalog = [
  { id: 1, title: 'フィルムカメラ入門セット', description: '35mmフィルム用。街の写真を撮る練習に。', category: '家電', price: 9800 },
  { id: 2, title: '有線イヤホン', description: '通学向け。カナル型でケース付き。', category: '家電', price: 1800 },
  { id: 3, title: 'LEDデスクライト', description: '読書用。明るさを3段階で調節。', category: '家電', price: 2900 },
  { id: 4, title: '録音できるカセットレコーダー', description: '会話の録音とテープの再生が可能。', category: '家電', price: 5800 },
  { id: 5, title: '電子レンジ', description: '一人暮らし向け。温め専用。', category: '家電', price: 6500 },
  { id: 6, title: '充電式電動歯ブラシ', description: '未使用。スタンド付き。', category: '家電', price: 2300 },
  { id: 7, title: '陶器のコーヒードリッパー', description: 'ハンドドリップ用。1〜2杯分。', category: '暮らし', price: 2500 },
  { id: 8, title: 'ステンレス製の水筒', description: '通勤やピクニック向け。容量500ml。', category: '暮らし', price: 1500 },
  { id: 9, title: '折りたたみ傘', description: '軽量タイプ。収納ケース付き。', category: '暮らし', price: 1100 },
  { id: 10, title: 'フロアクッション', description: '丸型で厚みあり。床に座るときに。', category: '暮らし', price: 1900 },
  { id: 11, title: '生成りのキャンバストート', description: 'A4対応の帆布製。内ポケット付き。', category: 'ファッション', price: 3200 },
  { id: 12, title: '帆布の小さなポーチ', description: 'ペンや鍵をまとめられます。', category: 'ファッション', price: 1300 },
  { id: 13, title: '週末の写真集 3冊セット', description: '街並みや風景を収めた作品集。', category: '本・ホビー', price: 1800 },
  { id: 14, title: '入門用チェスセット', description: '木製の駒と折りたたみ式の盤。', category: '本・ホビー', price: 2100 },
  { id: 15, title: 'ペーパークラフトの本', description: '模型を作るための型紙付き。', category: '本・ホビー', price: 1100 },
  { id: 16, title: 'コーヒードリッパーとケトル', description: '箱あり。ハンドドリップの道具一式。', category: '暮らし', price: 6000 },
  { id: 17, title: '限定フィルムカメラ', description: '35mm用。取引済み。', category: '家電', price: 7000, sold: true },
];

const cases = [
  { title: 'フィルムカメラで街の写真を撮りたい', category: '家電', budget: 12000, expected: [1] },
  { title: '古い音声をカセットテープに録音する機械', category: '家電', budget: 6500, expected: [4] },
  { title: 'ゆうべの残り物を加熱できる家電', category: '家電', budget: 7000, expected: [5] },
  { title: '家でハンドドリップのコーヒーを淹れたい', category: '暮らし', budget: 3500, expected: [7] },
  { title: '折りたたみ傘をかばんに入れておきたい', category: '暮らし', budget: 2200, expected: [9] },
  { title: '水筒をピクニックに持って行きたい', category: '', budget: 1800, expected: [8] },
  { title: '資料を持ち歩くA4サイズのキャンバストート', category: 'ファッション', budget: 3500, expected: [11] },
  { title: '街の風景の写真集が欲しい', category: '本・ホビー', budget: 2500, expected: [13] },
  { title: '初心者用のチェス盤を探しています', category: '本・ホビー', budget: 2400, expected: [14] },
  { title: '電動歯ブラシを買い替えたい', category: '家電', budget: 3000, expected: [6] },
  { title: 'フィルムカメラを8000円以内で探したい', category: '', budget: 8000, expected: [] },
  { title: 'スノーボード用のビンディングが欲しい', category: '', budget: 12000, expected: [] },
];

function reciprocalRank(items, expected) {
  const index = items.slice(0, 3).findIndex(item => expected.includes(item.id));
  return index < 0 ? 0 : 1 / (index + 1);
}

export function evaluateMatching() {
  const positive = cases.filter(want => want.expected.length > 0).length;
  const negative = cases.length - positive;
  const rows = cases.map(want => ({
    expected: want.expected,
    model: matchWant(catalog, want).map(({ item }) => item),
    recent: catalog.filter(item => !item.sold && item.price <= want.budget && (!want.category || item.category === want.category))
      .sort((first, second) => second.id - first.id).slice(0, 3),
  }));

  const measure = key => {
    const ranks = rows.filter(row => row.expected.length).map(row => reciprocalRank(row[key], row.expected));
    return {
      hitAt1: ranks.filter(rank => rank === 1).length,
      mrrAt3: ranks.reduce((sum, rank) => sum + rank, 0) / positive,
      correctEmpty: rows.filter(row => !row.expected.length && !row[key].length).length,
    };
  };
  return { catalogueSize: catalog.length, positive, negative, model: measure('model'), recent: measure('recent') };
}
