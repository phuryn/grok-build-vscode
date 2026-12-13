/**
 * Strip archive fields so the webview's capability probe
 * (`typeof repo.archived === "boolean"`) reports "host cannot archive".
 * Used when {@link Host.canArchiveRepos} is false.
 */
export function withoutArchiveFields<T extends { archived?: boolean; archivedAt?: number }>(
  entry: T,
): Omit<T, "archived" | "archivedAt"> {
  const { archived: _a, archivedAt: _b, ...rest } = entry;
  return rest;
}
