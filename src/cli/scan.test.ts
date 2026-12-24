import assert from 'node:assert/strict'
import { test } from 'node:test'
import { foldersFor, readSitemap, scanHtml } from './scan.ts'

test('a sitemap index is followed, entities are decoded, and the limit is reported', async () => {
  const files: Record<string, string> = {
    index: '<sitemapindex><sitemap><loc>one</loc></sitemap></sitemapindex>',
    one: '<urlset><url><loc> https://x.test/a?b=1&amp;c=2 </loc></url><url><loc><![CDATA[https://x.test/b]]></loc></url><url><loc>https://x.test/b</loc></url><url><loc>javascript:1</loc></url><url><loc>https://x.test/c</loc></url></urlset>',
  }
  assert.deepEqual(await readSitemap('index', 2, async (u) => files[u]), { pages: ['https://x.test/a?b=1&c=2', 'https://x.test/b'], left: 1 })
})

test('folders are unique and cannot leave the report folder', () => {
  assert.deepEqual(foldersFor(['https://x.test/', 'https://x.test/a/b', 'https://x.test/a-b', 'https://x.test/%2e%2e/x']), ['home', 'a-b', 'a-b-2', 'x'])
})

test('the summary page escapes what the server said', () => {
  assert.ok(!scanHtml([{ url: 'https://x.test/', folder: 'home', error: '<img src=x>' }]).includes('<img'))
})
