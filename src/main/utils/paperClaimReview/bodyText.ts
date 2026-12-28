/** A posted text field with its line breaks as one character each, as the character count counts them, and trimmed. */
export function normaliseText(value: string): string {
  return value.replace(/\r\n?/g, '\n').trim();
}

export function bodyText(body: Record<string, unknown> | undefined, name: string): string {
  const value = body?.[name];
  return typeof value === 'string' ? normaliseText(value) : '';
}
