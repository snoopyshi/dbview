/** Text that the execute button should send for a document and selection. */
export function sqlToRun(doc: string, from: number, to: number): string {
  if (from === to) return doc;
  const start = Math.min(from, to);
  const end = Math.max(from, to);
  return doc.slice(start, end);
}

/** True when the editor has a non-empty range, including whitespace-only ranges. */
export function hasTextSelection(from: number, to: number): boolean {
  return from !== to;
}
