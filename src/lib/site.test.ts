import { describe, expect, it } from 'vitest';
import { SITE_DESCRIPTION, SITE_TITLE, SITE_URL, SOCIAL_IMAGE } from './site';

describe('site facts', () => {
	it('uses an https URL without a trailing slash, so paths can be appended', () => {
		expect(SITE_URL).toMatch(/^https:\/\/[^/]+(\/[^/]+)*$/);
		expect(SITE_URL.endsWith('/')).toBe(false);
	});

	it('has a description short enough for search and social cards', () => {
		expect(SITE_DESCRIPTION.length).toBeGreaterThan(50);
		expect(SITE_DESCRIPTION.length).toBeLessThanOrEqual(200);
		expect(SITE_TITLE.length).toBeGreaterThan(0);
	});

	it('describes a 2:1 image with alt text, the shape GitHub and most platforms expect', () => {
		expect(SOCIAL_IMAGE.width / SOCIAL_IMAGE.height).toBe(2);
		expect(SOCIAL_IMAGE.alt.length).toBeGreaterThan(20);
		expect(SOCIAL_IMAGE.file).toMatch(/\.png$/);
	});
});
