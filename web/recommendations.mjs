import merrec from './merrec-category-transitions.json' with { type: 'json' };

const limit = 3;
const minimumTextSimilarity = 0.08;
const categoryTransitionWeight = 0.15;
const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('ja', { granularity: 'word' }) : null;
const contentWord = /^(?:\p{Script=Han}{2,}|[\p{Script=Katakana}ー]{3,}|[a-z][a-z0-9.]{2,})$/iu;

function explanationTerms(text) {
  const terms = new Map();
  if (!segmenter) return terms;

  let previous = '';
  for (const { segment } of segmenter.segment(text.normalize('NFKC'))) {
    if (contentWord.test(segment)) {
      terms.set(segment.toLowerCase(), segment);
      const phrase = previous + segment;
      if (previous && phrase.length <= 18) terms.set(phrase.toLowerCase(), phrase);
      previous = segment;
    } else {
      previous = '';
    }
  }
  return terms;
}

function findSharedTerm(productText, requestedTerms) {
  if (!requestedTerms.size) return '';

  const productTerms = explanationTerms(productText);
  let longest = '';
  for (const [key, term] of requestedTerms) {
    if (productTerms.has(key) && term.length > longest.length) longest = term;
  }
  return longest;
}

function matchReason(want, sharedTerm, textOnlyMatch) {
  const reasons = [];
  if (sharedTerm) reasons.push(`「${sharedTerm}」が共通`);
  else if (textOnlyMatch) reasons.push('商品名・説明が希望に近い');
  if (want.category) reasons.push(`${want.category}に一致`);
  reasons.push('予算内');
  return reasons.join(' · ');
}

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
  const transitions = merrec.probabilities[current.category];
  return compareText(items, listingText(current), listingText)
    .filter(({ item }) => item.id !== current.id && !item.sold)
    .map(({ item, textSimilarity }) => {
      const categorySimilarity = item.category === current.category ? 1 : 0;
      const priceSimilarity = 1 / (1 + Math.abs(Math.log(item.price / current.price)));
      const contentScore = 0.7 * textSimilarity + 0.2 * categorySimilarity + 0.1 * priceSimilarity;
      const score = transitions
        ? (1 - categoryTransitionWeight) * contentScore + categoryTransitionWeight * (transitions[item.category] ?? 0)
        : contentScore;
      return { item, score };
    })
    .sort((first, second) => second.score - first.score || second.item.id - first.item.id)
    .slice(0, limit)
    .map(({ item }) => item);
}

export function matchWant(items, want) {
  const requestedTerms = explanationTerms(want.title);
  return compareText(items, want.title, listingText)
    .filter(({ item, textSimilarity }) => !item.sold && (want.id == null || item.want_id !== want.id) && item.price <= want.budget &&
      (want.category ? item.category === want.category : textSimilarity >= minimumTextSimilarity))
    .map(({ item, textSimilarity }) => ({
      item,
      textSimilarity,
      sharedTerm: textSimilarity >= minimumTextSimilarity ? findSharedTerm(listingText(item), requestedTerms) : '',
    }))
    // With a category we can offer a category and price fallback. Without one,
    // require a shared word when the request contains recognizable content words.
    .filter(({ sharedTerm }) => want.category || !requestedTerms.size || sharedTerm)
    .sort((first, second) => Number(Boolean(second.sharedTerm)) - Number(Boolean(first.sharedTerm)) ||
      second.textSimilarity - first.textSimilarity || first.item.price - second.item.price || second.item.id - first.item.id)
    .slice(0, limit)
    .map(({ item, textSimilarity, sharedTerm }) => ({
      item,
      reason: matchReason(want, sharedTerm, !requestedTerms.size && textSimilarity >= minimumTextSimilarity),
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
