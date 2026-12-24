import assert from 'node:assert/strict'
import { test } from 'node:test'
import { foldersFor, readSitemap, scanHtml } from './scan.ts'

test('a sitemap index is followed, entities are decoded, and the limit is reported', async () => {
  const files: Record<string, string> = {
    index: '<sitemapindex><sitemap><loc>one</loc></sitemap></sitemapindex>',
    one: '<urlset><url><loc> https://x.test/a?b=1&amp;c=2 </loc></url><url><loc><![CDATA[https://x.test/b]]></loc></url><url><loc>https://x.test/b</loc></url><url><loc>javascript:1</loc></url><url><loc>https://x.test/c</loc></url></urlset>',
  }
  assert.deepEqual(await readSitemap('index', 2, async (u) => files[u]), { pages: ['https://x.test/a?b=1&c=2', 'https://x.test/b'], left: 1, skipped: 0, failed: 0 })
})

test('a sitemap that fails does not cost the others, and unread ones are counted', async () => {
  const get = async (u: string) => {
    if (u === 'index') return `<sitemapindex>${Array.from({ length: 25 }, (_, i) => `<loc>${i}</loc>`).join('')}</sitemapindex>`
    if (u === '3') throw new Error('3 answered 500')
    return `<urlset><loc>https://x.test/${u}</loc></urlset>`
  }
  const { pages, skipped, failed } = await readSitemap('index', 100, get)
  assert.deepEqual([pages.length, skipped, failed], [19, 5, 1])
  await assert.rejects(readSitemap('index', 100, async (u) => (u === 'index' ? get(u) : get('3'))), /answered 500/)
})

test('folders are unique and cannot leave the report folder', () => {
  assert.deepEqual(foldersFor(['https://x.test/', 'https://x.test/a/b', 'https://x.test/a-b', 'https://x.test/%2e%2e/x']), ['home', 'a-b', 'a-b-2', 'x'])
})

test('a folder name never holds the query, which can be a token', () => {
  assert.deepEqual(foldersFor(['https://x.test/a?token=SECRET', 'https://x.test/a?token=OTHER']), ['a', 'a-2'])
})

test('the summary page escapes what the server said', () => {
  assert.ok(!scanHtml([{ url: 'https://x.test/', folder: 'home', error: '<img src=x>' }]).includes('<img'))
})
