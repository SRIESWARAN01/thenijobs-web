import test from 'node:test';
import assert from 'node:assert/strict';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { resolveSitemap } from 'next/dist/build/webpack/loaders/metadata/resolve-route-data.js';
import { prepareSitemap } from '../src/lib/seo/sitemapXml.ts';

const base = 'https://www.thenijobs.com';

test('Next sitemap XML survives image query strings, special characters and signed downloads', () => {
  const image = 'https://cdn.example.test/shop.jpg?width=320&height=200';
  const page = `${base}/company/arts&crafts`;
  const xml = resolveSitemap(prepareSitemap([
    { url: page, images: [image, 'https://cdn.example.test/o/logo?alt=media&token=private', 'javascript:void(0)'] },
    { url: `${base}/jobs/technician`, images: ['https://storage.example.test/expired?X-Goog-Signature=private'] },
    { url: `${base}/pricing` },
  ]));
  assert.equal(XMLValidator.validate(xml), true);
  assert.doesNotMatch(xml, /private|javascript|&amp;amp;/);
  const rows = new XMLParser().parse(xml).urlset.url;
  assert.deepEqual(rows.map(row => row.loc), [page, `${base}/jobs/technician`, `${base}/pricing`]);
  assert.equal(rows[0]['image:image']['image:loc'], image);
  assert.equal(rows[1]['image:image'], undefined);
});

test('sitemap keeps one canonical URL and its real modification date', () => {
  const url = `${base}/jobs/technician`;
  const lastModified = new Date('2026-12-01T02:00:00Z');
  const result = prepareSitemap([
    { url, lastModified }, { url }, { url: `${url}?search=x` }, { url: `${url}#other` },
    { url: 'https://example.test/jobs/other' }, { url: 'invalid' },
  ]);
  assert.deepEqual(result, [{ url, lastModified }]);
});
