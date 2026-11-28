export async function fetcher<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error ?? `Request failed: ${res.status}`);
  }
  return res.json() as Promise<T>;
}

/**
 * Items per page the UI asks the paginated list APIs for. It matches the
 * APIs' default `limit`, so a page fetched without `limit` is the same size.
 */
export const PAGE_SIZE = 200;

/** The largest `limit` the paginated list APIs accept. */
export const MAX_PAGE_SIZE = 1000;
