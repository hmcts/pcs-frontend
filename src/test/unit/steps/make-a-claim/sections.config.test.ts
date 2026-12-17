import { SECTION_APPLIES, makeAClaimSections } from '../../../../main/steps/make-a-claim/sections.config';

describe('SECTION_APPLIES', () => {
  it('has an entry for every section that is not always applicable, and for no other', () => {
    const conditional = makeAClaimSections.filter(section => section.isApplicable).map(section => section.id);
    expect(Object.keys(SECTION_APPLIES).sort()).toEqual(conditional.sort());
  });
});
