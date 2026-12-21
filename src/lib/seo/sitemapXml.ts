import type { MetadataRoute } from 'next';

// Next 16.5 writes <loc> and <image:loc> values verbatim. A single unescaped
// query separator in a logo URL can prevent parsers from reading the entire file.
function xmlUrl(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&apos;');
}

export function publicMediaUrl(value?: string): string | undefined {
  if (!value) return;
  try {
    const image = new URL(value);
    if (!['http:', 'https:'].includes(image.protocol) || image.username || image.password) return;
    if (image.origin === 'https://firebasestorage.googleapis.com') {
      // Only publicly readable company paths in storage.rules can be used
      // without a bearer token. Never try to publish proofs or resumes.
      const path = decodeURIComponent(image.pathname);
      if (!/^\/v0\/b\/[^/]+\/o\/companies\/[^/]+\/(?:logo|cover|gallery|founder|products|services)\/[^/]+$/.test(path)) return;
      image.searchParams.delete('token');
    }
    // Download tokens and temporary signed links do not belong in a public feed.
    for (const key of image.searchParams.keys()) {
      if (/^(?:token|access_token|key|signature|sig|x-goog-.+|x-amz-.+)$/i.test(key)) return;
    }
    image.hash = '';
    return image.href;
  } catch {
    return;
  }
}

export function prepareSitemap(entries: MetadataRoute.Sitemap): MetadataRoute.Sitemap {
  const seen = new Set<string>();
  const result: MetadataRoute.Sitemap = [];
  for (const { url, images, ...fields } of entries) {
    let page: URL;
    try {
      page = new URL(url);
    } catch {
      continue;
    }
    if (page.origin !== 'https://www.thenijobs.com' || page.username || page.password ||
        page.search || page.hash || page.href.length >= 2048 || seen.has(page.href)) continue;
    seen.add(page.href);
    const publicImages = images?.flatMap(value => {
      const image = publicMediaUrl(value);
      return image ? [xmlUrl(image)] : [];
    });
    result.push({
      ...fields,
      url: xmlUrl(page.href),
      ...(publicImages?.length ? { images: publicImages } : {}),
    });
  }
  return result;
}
