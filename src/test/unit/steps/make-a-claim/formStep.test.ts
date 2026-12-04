import type { NextFunction, Request, Response } from 'express';

import { createMakeAClaimStep } from '../../../../main/steps/make-a-claim/formStep';

const post = jest.fn();

jest.mock('@modules/steps', () => ({
  ...jest.requireActual('@modules/steps'),
  createFormStep: () => ({ name: 'remove-defendant', postController: { post } }),
}));

describe('a page that redirects requests it cannot be shown for', () => {
  const step = (redirect?: string) =>
    createMakeAClaimStep({ stepName: 'remove-defendant', fields: [], redirectWhen: () => redirect });
  const res = () => ({ redirect: jest.fn() }) as unknown as Response;
  const settle = () => new Promise(resolve => setImmediate(resolve));

  beforeEach(() => post.mockReset());

  it('passes a failed save on to the error handler rather than leaving it unhandled', async () => {
    const failure = new Error('save failed');
    post.mockRejectedValue(failure);
    const next = jest.fn() as NextFunction;
    await step().postController!.post({} as Request, res(), next);
    await settle();
    expect(next).toHaveBeenCalledWith(failure);
  });

  it('redirects without saving when the page cannot be shown', async () => {
    const response = res();
    await step('/summary').postController!.post({} as Request, response, jest.fn());
    expect(response.redirect).toHaveBeenCalledWith(303, '/summary');
    expect(post).not.toHaveBeenCalled();
  });
});
