import Fuse from "fuse.js";

const keys = [
  "name",
  "description",
  "keywords",
  "source",
  "extension",
  "category",
  "subCategory",
  "sourceName",
];

export function widgetSearchIndex<T>(items: readonly T[]) {
  return new Fuse(items, {
    keys,
    includeScore: true,
    useExtendedSearch: true,
    distance: 200,
    threshold: 0.2,
    minMatchCharLength: 1,
    findAllMatches: true,
    ignoreLocation: true,
  });
}

export function searchWidgets<T>(index: Fuse<T>, query: string, all: T[]): T[] {
  if (query === "") return all;
  const text = query.trim();
  if (text.length < 2) return [];
  const terms = text.split(/\s+/);
  try {
    return index
      .search({
        $and: terms.map((term) => ({ $or: keys.map((key) => ({ [key]: term })) })),
      })
      .map(({ item }) => item);
  } catch {
    return [];
  }
}

export function moveWidgetSearchFocus(
  event: Pick<KeyboardEvent, "key" | "preventDefault" | "stopPropagation">,
  items: readonly (HTMLButtonElement | null)[],
) {
  if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
  const buttons = items.filter(
    (item): item is HTMLButtonElement => !!item && !item.disabled && item.isConnected,
  );
  if (!buttons.length) return;
  const index = buttons.findIndex((button) => button === document.activeElement);
  const direction = event.key === "ArrowDown" ? 1 : -1;
  const first = direction === 1 ? 0 : buttons.length - 1;
  const next =
    index === -1 ? first : (index + direction + buttons.length) % buttons.length;
  event.preventDefault();
  event.stopPropagation();
  buttons[next].focus();
}

export function widgetCategories(items: readonly { category?: string }[]) {
  const categories = new Map<string, string>();
  for (const item of items) {
    const category = item.category?.trim();
    if (category && !categories.has(category.toLowerCase()))
      categories.set(category.toLowerCase(), category);
  }
  return [...categories.values()];
}
