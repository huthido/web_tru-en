import { getSiteUrl } from '@/lib/seo/site-url';

/** Store the story path on its own caption line so it survives the existing posts API. */
export function getArtStoryPath(value: string, currentOrigin?: string): string | null {
  const input = value.trim();
  if (!/^(?:\/truyen\/|https?:\/\/)/i.test(input) || /[\s\\]/.test(input)) return null;

  try {
    const site = new URL(getSiteUrl());
    const url = new URL(input, site);
    const allowed = url.origin === site.origin || url.origin === currentOrigin ||
      ['yeuyeu.net', 'www.yeuyeu.net'].includes(url.host);
    if (!allowed || url.username || url.password) return null;
    return /^\/truyen\/[\w%-]+\/?$/.test(url.pathname) ? url.pathname.replace(/\/$/, '') : null;
  } catch {
    return null;
  }
}
