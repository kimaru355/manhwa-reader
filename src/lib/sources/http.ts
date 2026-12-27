import { withDeadline } from '../abort';
import { fetchSucceeded, FriendlyError, friendly } from '../errors';

export const UA =
  'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36';

const TIMEOUT_MS = 20_000;

/** The time limit includes reading the body: a response is handed over once its headers are in, and can still stall. */
async function get<T>(url: string, headers: Record<string, string> | undefined, read: (res: Response) => Promise<T>): Promise<T> {
  try {
    const body = await withDeadline(TIMEOUT_MS, async (signal) => {
      const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: '*/*', ...headers }, signal });
      if (!res.ok) throw new Error(`answered ${res.status}`);
      return read(res);
    });
    fetchSucceeded();
    return body;
  } catch (e) {
    throw new FriendlyError(friendly(e));
  }
}

export const getText = (url: string, headers?: Record<string, string>) => get(url, headers, (res) => res.text());
export const getJson = <T>(url: string, headers?: Record<string, string>) => get(url, headers, (res) => res.json() as Promise<T>);

export function qs(params: (readonly [string, string | number])[]): string {
  return params.map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join('&');
}

export { decodeHtml } from './html';
