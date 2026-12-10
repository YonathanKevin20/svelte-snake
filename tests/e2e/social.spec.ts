import { expect, test } from '@playwright/test';

/** Reads the <meta> and <link> tags from raw HTML, the way a link-preview crawler would (no JavaScript). */
function parseHead(html: string) {
	const tags = [...html.matchAll(/<(meta|link)\s+([^>]*?)\/?>/g)];
	const attributes = (source: string) =>
		Object.fromEntries(
			[...source.matchAll(/([\w:-]+)=(?:"([^"]*)"|([^\s>]+))/g)].map((m) => [m[1], m[2] ?? m[3]])
		) as Record<string, string>;

	const meta: Record<string, string> = {};
	let canonical = '';
	for (const [, kind, source] of tags) {
		const attrs = attributes(source as string);
		if (kind === 'meta') {
			const key = attrs.property ?? attrs.name;
			if (key && attrs.content !== undefined) meta[key] = attrs.content;
		} else if (attrs.rel === 'canonical') {
			canonical = attrs.href ?? '';
		}
	}
	return { meta, canonical };
}

test('the prerendered HTML carries Open Graph and Twitter card tags', async ({ request }) => {
	const html = await (await request.get('/')).text();
	const { meta, canonical } = parseHead(html);

	expect(meta['og:type']).toBe('website');
	expect(meta['og:title']).toBe('Svelte Snake');
	expect(meta['og:description']).toBe(meta['description']);
	expect(meta['og:image:width']).toBe('1280');
	expect(meta['og:image:height']).toBe('640');
	expect(meta['og:image:alt']?.length).toBeGreaterThan(20);

	// Absolute URLs, because the crawler is not on this page when it reads them.
	for (const key of ['og:url', 'og:image', 'twitter:image']) {
		expect(meta[key], key).toMatch(/^https:\/\/[^/]+\/svelte-snake\//);
	}
	expect(meta['og:image']).toMatch(/\/social-preview\.png$/);
	expect(meta['twitter:image']).toBe(meta['og:image']);
	expect(meta['og:url']).toBe(canonical);

	expect(meta['twitter:card']).toBe('summary_large_image');
	expect(meta['twitter:title']).toBe(meta['og:title']);
	expect(meta['twitter:description']).toBe(meta['og:description']);
});

test('the link-preview image is served and is 1280 by 640', async ({ page, request }) => {
	await page.goto('/');
	// Same file the absolute URL points at, but reached relative to wherever this build is served.
	const response = await request.get(new URL('social-preview.png', page.url()).toString());
	expect(response.ok()).toBe(true);
	expect(response.headers()['content-type']).toContain('image/png');

	const bytes = await response.body();
	expect({ width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) }).toEqual({
		width: 1280,
		height: 640
	});
	expect(bytes.length).toBeLessThan(1_000_000); // GitHub's limit for its own social preview
});
