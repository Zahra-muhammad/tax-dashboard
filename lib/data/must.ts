/**
 * A failed database read must never look like "nothing here" (an empty list, AED 0, a 0 on a
 * card). These throw instead, so the page shows its error message ("Something went wrong on
 * this page", with a reference for the Admin) and the details go to the log.
 */
interface Result<T> {
  data: T | null;
  // optional: a "nothing to read" stand-in like { data: [] } has none
  error?: { message: string } | null;
}

/** The rows of a list read; throws if the read failed. */
export function rowsOf<T>(res: Result<T[]>): T[] {
  if (res.error) throw res.error;
  return res.data ?? [];
}

/** A single-row read (null when there is no such row); throws if the read failed. */
export function rowOf<T>(res: Result<T>): T | null {
  if (res.error) throw res.error;
  return res.data;
}
