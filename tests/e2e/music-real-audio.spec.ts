import { expect, test, type Page } from '@playwright/test';

// Unlike sound.spec.ts, these tests use the browser's real Web Audio engine. They catch mistakes
// that a fake cannot, such as an invalid parameter ramp, a note scheduled badly, or a context
// created before the player has interacted (which browsers warn about).

type Spied = { __ctx?: AudioContext; __oscillators: number };

async function watchAudio(page: Page) {
	const problems: string[] = [];
	page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
	page.on('console', (message) => {
		if (message.type() === 'error' || message.type() === 'warning') {
			problems.push(`${message.type()}: ${message.text()}`);
		}
	});

	// Keep a handle on the context the game creates, and count the notes it plays.
	await page.addInitScript(() => {
		const spied = window as unknown as Spied;
		spied.__oscillators = 0;
		const Real = window.AudioContext;
		class Spy extends Real {
			constructor(...args: ConstructorParameters<typeof AudioContext>) {
				super(...args);
				spied.__ctx = this;
			}
			createOscillator() {
				spied.__oscillators++;
				return super.createOscillator();
			}
		}
		Object.assign(window, { AudioContext: Spy });
	});

	await page.goto('/');
	await page.locator('main[data-ready="true"]').waitFor();

	return {
		problems,
		audio: () =>
			page.evaluate(() => {
				const { __ctx: ctx, __oscillators: notes } = window as unknown as Spied;
				return { exists: Boolean(ctx), state: ctx?.state, time: ctx?.currentTime ?? 0, notes };
			})
	};
}

test('the menu music runs on a real audio context without errors', async ({ page }) => {
	const { problems, audio } = await watchAudio(page);
	await page.getByRole('button', { name: 'Menu' }).click();
	await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible();

	await expect.poll(async () => (await audio()).state).toBe('running');
	const before = await audio();
	await page.waitForTimeout(1500);
	const after = await audio();

	expect(after.time - before.time).toBeGreaterThan(1); // the audio clock is really advancing
	expect(after.notes).toBeGreaterThan(before.notes); // and notes keep being scheduled
	expect(problems).toEqual([]);
});

test('the Ready screen music waits for the first interaction, then runs without errors', async ({
	page
}) => {
	const { problems, audio } = await watchAudio(page);

	// Before any key press or tap, no audio context may exist: browsers would warn and block it.
	await page.waitForTimeout(900);
	expect((await audio()).exists).toBe(false);
	expect(problems).toEqual([]);

	await page.keyboard.press('Tab');
	await expect.poll(async () => (await audio()).state).toBe('running');
	await expect.poll(async () => (await audio()).notes).toBeGreaterThan(10);
	const before = await audio();
	await page.waitForTimeout(1500);
	const after = await audio();

	expect(after.time - before.time).toBeGreaterThan(1);
	expect(after.notes).toBeGreaterThan(before.notes);
	expect(problems).toEqual([]);
});
