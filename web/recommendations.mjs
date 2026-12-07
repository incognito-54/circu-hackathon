const limit = 3;
const minimumTextSimilarity = 0.08;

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

// Learn term weights from the current collection before comparing the query with it.
function compareText(items, query, documentText) {
  const features = items.map(item => ({ item, terms: textFeatures(documentText(item)) }));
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

const listingText = item => `${item.title} ${item.description}`;

export function similarListings(items, current) {
  if (!items.some(item => item.id === current.id)) return [];
  return compareText(items, listingText(current), listingText)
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
  return compareText(items, want.title, listingText)
    .filter(({ item, textSimilarity }) => !item.sold && (want.id == null || item.want_id !== want.id) && item.price <= want.budget &&
      (want.category ? item.category === want.category : textSimilarity >= minimumTextSimilarity))
    .sort((first, second) => second.textSimilarity - first.textSimilarity ||
      first.item.price - second.item.price || second.item.id - first.item.id)
    .slice(0, limit)
    .map(({ item, textSimilarity }) => ({
      item,
      reason: textSimilarity >= minimumTextSimilarity ? '商品名・説明が希望に近く、予算内' : '希望のカテゴリに一致し、予算内',
    }));
}

export function suggestWants(wants, listing) {
  const price = Number(listing.price);
  if (listing.title.trim().length < 2 || !Number.isInteger(price) || price < 100 || price > 1000000) return [];

  const openWants = wants.filter(want => !want.closed && !want.mine);
  return compareText(openWants, listingText(listing), want => want.title)
    .filter(({ item: want, textSimilarity }) => textSimilarity >= minimumTextSimilarity && price <= want.budget &&
      (!want.category || want.category === listing.category))
    .sort((first, second) => second.textSimilarity - first.textSimilarity || second.item.id - first.item.id)
    .slice(0, limit)
    .map(({ item }) => item);
}
