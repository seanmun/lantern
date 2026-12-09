/**
 * Asks one of Lantern's lookup routes about an address.
 *
 * The address goes in the body of a POST, never in the URL: hosts log the URL
 * of every request, and they do not log bodies.
 */
export function postLookup(path: string, fields: Record<string, string | boolean | null | undefined>): Promise<Response> {
  return fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(fields), cache: 'no-store' });
}
