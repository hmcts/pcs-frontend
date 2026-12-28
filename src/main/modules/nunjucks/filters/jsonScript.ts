/** JSON for a `<script type="application/json">`: `<` escaped so no text in it can end the script, and the line separators JSON allows but older scripts do not. */
export const jsonScript = (value: unknown): string =>
  JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
