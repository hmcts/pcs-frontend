import { jsonScript } from '../../../../../main/modules/nunjucks/filters/jsonScript';

describe('jsonScript', () => {
  it('escapes what could end the script or break an older one', () => {
    const json = jsonScript({ text: '</script><b>' + String.fromCharCode(0x2028, 0x2029) });

    expect(json).not.toContain('<');
    expect(json).not.toContain(String.fromCharCode(0x2028));
    expect(json).not.toContain(String.fromCharCode(0x2029));
    expect(JSON.parse(json).text).toBe('</script><b>' + String.fromCharCode(0x2028, 0x2029));
  });
});
