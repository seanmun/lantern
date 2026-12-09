import { NextRequest } from 'next/server';

/**
 * The fields of a lookup request, read from its JSON body.
 *
 * Wallet addresses travel in the body of a POST, never in the URL: hosts log
 * the URL of every request, and they do not log bodies. Keep it that way when
 * adding a route that takes an address.
 */
export async function lookupFields(request: NextRequest): Promise<Record<string, string>> {
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) return {};
  const fields: Record<string, string> = {};
  for (const [key, value] of Object.entries(body)) {
    if (typeof value === 'string') fields[key] = value.trim();
    else if (value === true) fields[key] = '1';
  }
  return fields;
}
