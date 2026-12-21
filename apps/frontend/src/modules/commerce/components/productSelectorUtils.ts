export function toggleSelection(current: string[], id: string, multiple: boolean): string[] {
  if (!multiple) return [id];
  return current.includes(id) ? current.filter((x) => x !== id) : [...current, id];
}
export function moveIdOrder(ids: string[], id: string, direction: -1 | 1): string[] {
  const index = ids.indexOf(id);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= ids.length) return ids;
  const next = [...ids];
  [next[index], next[target]] = [next[target]!, next[index]!];
  return next;
}
