import express from 'express';
import { z } from 'zod';

import { I18n } from '@modules/i18n';

describe('i18n boot', () => {
  it('leaves Zod able to report validation errors', async () => {
    const i18n = new I18n();
    i18n.enableFor(express());
    await i18n.ready;

    const result = z.string().safeParse(123);

    expect(result.success).toBe(false);
    expect(typeof result.error?.issues[0].message).toBe('string');
  });
});
