import escapeHtml from 'escape-html';
import type { Request } from 'express';
import type { TFunction } from 'i18next';

/**
 * The language toggle for the page the request is for. The toggle's link only sets `lang`, so it keeps the rest
 * of the page's query, such as which defendant the page is about.
 */
export function languageToggleFor(req: Request, t: TFunction): string {
  const toggle = t('common:languageToggle');
  const query = req.originalUrl?.split('?')[1]?.split('#')[0];
  if (!query) {
    return toggle;
  }
  return toggle.replace(/href="\?lang=([a-z]+)"/, (_link, lang: string) => {
    const params = new URLSearchParams(query);
    params.set('lang', lang);
    return `href="?${escapeHtml(params.toString())}"`;
  });
}
