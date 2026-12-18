const bannerModules = import.meta.glob('../assets/food-sets/*.png', {
  eager: true,
  import: 'default',
}) as Record<string, string>;

const FOOD_SET_BANNERS: Record<string, string> = {};

for (const [path, url] of Object.entries(bannerModules)) {
  const match = /\/([^/]+)\.png$/i.exec(path);
  if (match) {
    FOOD_SET_BANNERS[match[1].toUpperCase()] = url;
  }
}

/** Resolve a food set name (e.g. "A1", "SET A1", "Food Set A1") to its banner image URL. */
export function getFoodSetBanner(name?: string): string | undefined {
  if (!name) return undefined;
  const trimmed = name.trim().toUpperCase();
  if (FOOD_SET_BANNERS[trimmed]) return FOOD_SET_BANNERS[trimmed];

  const codeMatch = /\b([A-Z]\d+)\b/.exec(trimmed);
  if (codeMatch && FOOD_SET_BANNERS[codeMatch[1]]) {
    return FOOD_SET_BANNERS[codeMatch[1]];
  }
  return undefined;
}
