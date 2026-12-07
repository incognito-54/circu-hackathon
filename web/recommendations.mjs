const limit = 3;

function textFeatures(item) {
  const text = `${item.title} ${item.description}`.normalize('NFKC').toLowerCase();
  const terms = new Set();
  for (const word of text.match(/[\p{L}\p{N}]+/gu) ?? []) {
    const characters = Array.from(word);
    for (let index = 1; index < characters.length; index += 1) {
      terms.add(characters[index - 1] + characters[index]);
    }
  }
  return terms;
}

// Learn term weights from the current catalog for a content-based nearest-neighbor ranking.
export function similarListings(items, current) {
  const features = items.map(item => ({ item, terms: textFeatures(item) }));
  const documentFrequency = new Map();
  for (const { terms } of features) {
    for (const term of terms) {
      documentFrequency.set(term, (documentFrequency.get(term) ?? 0) + 1);
    }
  }
  const weights = new Map(Array.from(documentFrequency, ([term, count]) =>
    [term, (1 + Math.log((items.length + 1) / (count + 1))) ** 2]));
  const squaredLength = terms => Array.from(terms).reduce((sum, term) => sum + weights.get(term), 0);
  const reference = features.find(({ item }) => item.id === current.id);
  if (!reference) return [];
  const referenceLength = squaredLength(reference.terms);

  return features
    .filter(({ item }) => item.id !== current.id && !item.sold)
    .map(({ item, terms }) => {
      const sharedWeight = Array.from(terms).reduce((sum, term) =>
        reference.terms.has(term) ? sum + weights.get(term) : sum, 0);
      const length = Math.sqrt(referenceLength * squaredLength(terms));
      const textSimilarity = length ? sharedWeight / length : 0;
      const categorySimilarity = item.category === current.category ? 1 : 0;
      const priceSimilarity = 1 / (1 + Math.abs(Math.log(item.price / current.price)));
      return { item, score: 0.7 * textSimilarity + 0.2 * categorySimilarity + 0.1 * priceSimilarity };
    })
    .sort((first, second) => second.score - first.score || second.item.id - first.item.id)
    .slice(0, limit)
    .map(({ item }) => item);
}
