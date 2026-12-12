"""Select short examples from public listings for the description prompt."""

import re
import unicodedata


def title_bigrams(title):
    words = re.findall(r"[^\W_]+", unicodedata.normalize("NFKC", title).casefold())
    return {word[index:index + 2] for word in words for index in range(len(word) - 1)}


def description_examples(db, title, category):
    query = title_bigrams(title)
    if not query:
        return []

    candidates = db.execute("""SELECT title, substr(description, 1, 240) AS excerpt
        FROM listings WHERE category = ? ORDER BY id DESC LIMIT 200""", (category,))
    ranked = []
    for candidate in candidates:
        terms = title_bigrams(candidate["title"])
        similarity = 2 * len(query & terms) / (len(query) + len(terms))
        if similarity >= 0.25:
            ranked.append((similarity, {"商品名": candidate["title"], "説明の抜粋": candidate["excerpt"]}))

    ranked.sort(key=lambda entry: entry[0], reverse=True)
    return [example for _, example in ranked[:3]]
