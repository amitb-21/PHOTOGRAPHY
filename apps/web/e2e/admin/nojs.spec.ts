import { expect, test } from '@playwright/test';

// Read from the HTML: Chromium under test parses <noscript> as if scripting were on, so it never renders it.
test('without JavaScript the dashboard says what to do', async ({ request }) => {
  const html = await (await request.get('/admin/')).text();
  expect(html).toMatch(/<noscript>\s*<p[^>]*>The dashboard needs JavaScript\. Turn it on and reload\./);
});
