const limit = 3;

function textFeatures(text) {
  const terms = new Set();
  for (const word of text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []) {
    const characters = Array.from(word);
    for (let index = 1; index < characters.length; index += 1) {
      terms.add(characters[index - 1] + characters[index]);
    }
  }
  return terms;
}

// Learn term weights from the current catalog, then compare any text with each listing.
function compareWithCatalog(items, query) {
  const features = items.map(item => ({ item, terms: textFeatures(`${item.title} ${item.description}`) }));
  const documentFrequency = new Map();
  for (const { terms } of features) {
    for (const term of terms) {
      documentFrequency.set(term, (documentFrequency.get(term) ?? 0) + 1);
    }
  }
  const weights = new Map(Array.from(documentFrequency, ([term, count]) =>
    [term, (1 + Math.log((items.length + 1) / (count + 1))) ** 2]));
  const squaredLength = terms => Array.from(terms).reduce((sum, term) => sum + weights.get(term), 0);
  const reference = new Set(Array.from(textFeatures(query)).filter(term => weights.has(term)));
  const referenceLength = squaredLength(reference);

  return features.map(({ item, terms }) => {
    const sharedWeight = Array.from(terms).reduce((sum, term) =>
      reference.has(term) ? sum + weights.get(term) : sum, 0);
    const length = Math.sqrt(referenceLength * squaredLength(terms));
    return { item, textSimilarity: length ? sharedWeight / length : 0 };
  });
}

export function similarListings(items, current) {
  if (!items.some(item => item.id === current.id)) return [];
  return compareWithCatalog(items, `${current.title} ${current.description}`)
    .filter(({ item }) => item.id !== current.id && !item.sold)
    .map(({ item, textSimilarity }) => {
      const categorySimilarity = item.category === current.category ? 1 : 0;
      const priceSimilarity = 1 / (1 + Math.abs(Math.log(item.price / current.price)));
      return { item, score: 0.7 * textSimilarity + 0.2 * categorySimilarity + 0.1 * priceSimilarity };
    })
    .sort((first, second) => second.score - first.score || second.item.id - first.item.id)
    .slice(0, limit)
    .map(({ item }) => item);
}

export function matchWant(items, want) {
  return compareWithCatalog(items, want.title)
    .filter(({ item, textSimilarity }) => !item.sold && (want.id == null || item.want_id !== want.id) && item.price <= want.budget &&
      (want.category ? item.category === want.category : textSimilarity >= 0.08))
    .sort((first, second) => second.textSimilarity - first.textSimilarity ||
      first.item.price - second.item.price || second.item.id - first.item.id)
    .slice(0, limit)
    .map(({ item, textSimilarity }) => ({
      item,
      reason: textSimilarity >= 0.08 ? '商品名・説明が希望に近い' : '希望のカテゴリに一致',
    }));
}
