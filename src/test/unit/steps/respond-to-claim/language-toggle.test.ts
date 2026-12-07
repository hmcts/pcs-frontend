const TOGGLE = '<a href="?lang=cy" class="govuk-link language">Cymraeg</a>';

const t = ((key: string) => (key === 'languageToggle' ? TOGGLE : key)) as unknown as (key: string) => string;

jest.mock('../../../../main/modules/steps/i18n', () => ({
  loadStepNamespace: jest.fn(),
  getStepTranslations: jest.fn(() => ({})),
  getTranslationFunction: jest.fn(() => t),
}));

jest.mock('../../../../main/modules/i18n', () => ({
  getRequestLanguage: jest.fn(() => 'en'),
  getCommonTranslations: jest.fn(() => ({})),
}));

jest.mock('../../../../main/modules/steps/flow', () => ({
  createStepNavigation: jest.fn(() => ({
    getBackUrl: jest.fn(async () => '/previous-step'),
    getNextStepUrl: jest.fn(async () => '/next-step'),
  })),
}));

import { step } from '../../../../main/steps/respond-to-claim/defendant-name-capture';

describe('the language toggle outside make a claim', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const request = (overrides: Record<string, unknown> = {}): any => ({
    body: {},
    originalUrl: '/case/123/respond-to-claim/defendant-name-capture?index=1',
    query: { index: '1' },
    params: {},
    session: { formData: {}, ccdCase: { id: '123' } },
    app: { locals: { nunjucksEnv: { render: jest.fn() } } },
    i18n: { getResourceBundle: jest.fn(() => ({})) },
    ...overrides,
  });

  it('only sets the language, whatever else the page’s query holds', async () => {
    const controller = typeof step.getController === 'function' ? step.getController() : step.getController;
    const res = { render: jest.fn() };
    await controller.get(request(), res as never);
    expect(res.render).toHaveBeenCalledWith(step.view, expect.objectContaining({ languageToggle: TOGGLE }));
  });

  it('only sets the language when the page is shown again with errors', async () => {
    const res = { status: jest.fn().mockReturnThis(), render: jest.fn() };
    await step.postController!.post(
      request({ body: { action: 'continue', firstName: '', lastName: '' } }),
      res as never,
      jest.fn()
    );
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.render).toHaveBeenCalledWith(step.view, expect.objectContaining({ languageToggle: TOGGLE }));
  });
});
