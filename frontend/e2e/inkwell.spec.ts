import { test, expect } from '@playwright/test';
const story = {
  id: 'abc',
  slug: 'learn',
  title: 'Learn by writing',
  tags: ['React'],
  author: { name: 'Sam' },
  series: { slug: 'react', title: 'React lessons' }
};
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('token', 't.' + btoa(JSON.stringify({ id: 'reader', exp: 4102444800 })) + '.s');
    localStorage.setItem('inkwell-draft', JSON.stringify({ title: 'Private legacy draft' }));
    localStorage.setItem('inkwell:draft:another:new', JSON.stringify({ title: 'Someone else' }));
  });
  await page.route('**/api/v1/**', (route) =>
    route.fulfill({
      json: {
        series: [],
        blogs: [story],
        items: [],
        pagination: { page: 1, total: 1, hasMore: false },
        history: [{ post: story, progress: 0.3 }],
        notes: [{ id: 'n', note: 'Revisit chapter two', post: story }],
        posts: [{ ...story, progress: 0.3 }],
        title: 'React lessons'
      }
    })
  );
});
test('mobile discovery and lesson navigation', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByText('React lessons').click();
  await expect(page.getByText('0 of 1 lessons completed')).toBeVisible();
  await expect(page.getByText('Continue with Learn by writing')).toHaveAttribute('href', '/story/learn');
});
test('library searches private notes', async ({ page }) => {
  await page.goto('/learning/continue');
  await page.getByRole('button', { name: 'Notes' }).click();
  await expect(page.getByText('Revisit chapter two')).toBeVisible();
  await page.getByLabel('Search library').fill('missing');
  await expect(page.getByText('Revisit chapter two')).toHaveCount(0);
});
test('account isolation and edits during a pending save', async ({ page }) => {
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  const writes: { title: string; id?: string }[] = [];
  await page.route('**/blog/drafts/story1', (r) =>
    r.fulfill({
      json: { draft: { id: 'story1', title: writes.at(-1)?.title, updatedAt: '2026-01-01T00:00:00.000Z' } }
    })
  );
  await page.route('**/blog/drafts', async (route) => {
    writes.push(route.request().postDataJSON());
    await pending;
    await route.fulfill({ json: { draft: { id: 'story1', updatedAt: '2026-01-01T00:00:00.000Z' } } });
  });
  await page.goto('/publish');
  const title = page.locator('#story-title');
  await expect(title).toHaveValue('');
  await title.fill('First version');
  const save = page.getByRole('button', { name: 'Save draft' });
  await save.click();
  await expect.poll(() => writes.length).toBe(1);
  await title.fill('Second version');
  release();
  await expect(save).toBeEnabled();
  await expect(title).toHaveValue('Second version');
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('inkwell:draft:reader:story1')))
    .toContain('Second version');
  await save.click();
  await expect.poll(() => writes.length).toBe(2);
  await expect(page).toHaveURL(/write\/story1$/);
  await expect(title).toHaveValue('Second version');
  expect(writes[1]).toMatchObject({
    title: 'Second version',
    id: 'story1',
    expectedUpdatedAt: '2026-01-01T00:00:00.000Z'
  });
});
test('recovery link opens a password form', async ({ page }) => {
  await page.goto('/recover#test');
  await expect(page.getByLabel(/New password/)).toBeVisible();
});

test('recovery requires an explicit choice on a saved draft', async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem('inkwell:draft:reader:d1', JSON.stringify({ id: 'd1', title: 'Unsynced text' }))
  );
  await page.route('**/blog/drafts/d1', (r) =>
    r.fulfill({
      json: { draft: { id: 'd1', title: 'Server version', updatedAt: '2026-01-01T00:00:00.000Z' } }
    })
  );
  await page.goto('/write/d1');
  await expect(page.locator('#story-title')).toBeDisabled();
  await page.getByText('Recover local edits').click();
  await expect(page.getByText('Unsynced text', { exact: true })).toBeVisible();
});
test('analytics links to the published story', async ({ page }) => {
  await page.route('**/learning/analytics', (r) =>
    r.fulfill({ json: { items: [{ ...story, readingProgress: 8, completed: 4, bookmarks: 3, claps: 7 }] } })
  );
  await page.goto('/analytics');
  await expect(page.getByText('Completions')).toBeVisible();
  await expect(page.getByRole('link', { name: story.title })).toHaveAttribute('href', '/story/learn');
});

test('conflicting edits can be recovered as a separate draft', async ({ page }) => {
  await page.route('**/blog/drafts/d1', (r) =>
    r.fulfill({ json: { draft: { id: 'd1', title: 'First', updatedAt: '2026-01-01T00:00:00.000Z' } } })
  );
  await page.route('**/blog/drafts', (r) => r.fulfill({ status: 409, json: { error: 'Conflict' } }));
  await page.goto('/write/d1');
  await page.locator('#story-title').fill('Keep this copy');
  await page.getByRole('button', { name: 'Save draft' }).click();
  await page.getByText('Open my changes as a new story').click();
  await expect(page).toHaveURL(/publish$/);
  await expect(page.locator('#story-title')).toHaveValue('Keep this copy');
});
test('Markdown import and keyboard save include custom tags', async ({ page }) => {
  await page.goto('/publish');
  await page
    .getByLabel('Import Markdown')
    .setInputFiles({
      name: 'test.md',
      mimeType: 'text/markdown',
      buffer: Buffer.from('# My article\n\nHere is the rest of my article.')
    });
  await expect(page.locator('#story-title')).toHaveValue('My article');
  await page.getByPlaceholder('Up to 3, separated by commas').fill('React, TypeScript, React');
  const request = page.waitForRequest('**/blog/drafts');
  await page.locator('#story-body').press('Control+s');
  expect((await request).postDataJSON()).toMatchObject({
    tags: ['React', 'TypeScript'],
    content: 'Here is the rest of my article.'
  });
});
