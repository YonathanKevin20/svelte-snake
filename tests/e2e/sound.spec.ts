import { expect, test, type Page } from '@playwright/test';

type Counted = { __beeps: number; __contexts: number };

// A stand-in for AudioContext that counts what the game schedules, so the tests can tell
// whether sound was requested without needing real audio hardware.
test.beforeEach(async ({ page }) => {
	await page.addInitScript(() => {
		const counters = window as unknown as Counted;
		counters.__beeps = 0;
		counters.__contexts = 0;

		class FakeAudioContext {
			destination = {};
			sampleRate = 8000;
			state = 'running';
			#started = performance.now();
			constructor() {
				counters.__contexts++;
			}
			// A real clock, so the music's lookahead scheduler keeps finding work to schedule.
			get currentTime() {
				return (performance.now() - this.#started) / 1000;
			}
			resume() {
				return Promise.resolve();
			}
			createGain() {
				return {
					gain: { setValueAtTime() {}, linearRampToValueAtTime() {} },
					connect() {},
					disconnect() {}
				};
			}
			createOscillator() {
				counters.__beeps++;
				return {
					type: '',
					frequency: { value: 0, setValueAtTime() {}, linearRampToValueAtTime() {} },
					connect() {},
					disconnect() {},
					start() {},
					stop() {},
					onended: null
				};
			}
			createBuffer() {
				return { getChannelData: () => new Float32Array(8) };
			}
			createBufferSource() {
				return {
					buffer: null,
					connect() {},
					disconnect() {},
					start() {},
					stop() {},
					onended: null
				};
			}
		}
		Object.assign(window, { AudioContext: FakeAudioContext });
	});
	await page.goto('/');
	await page.locator('main[data-ready="true"]').waitFor();
});

const beeps = (page: Page) => page.evaluate(() => (window as unknown as Counted).__beeps);
const contexts = (page: Page) => page.evaluate(() => (window as unknown as Counted).__contexts);
const start = (page: Page) => page.getByRole('button', { name: 'Start', exact: true });
const muteTag = (page: Page) => page.locator('.hud').getByText('Mute');

test('makes no audio context before the player does anything', async ({ page }) => {
	await page.waitForTimeout(300);
	expect(await contexts(page)).toBe(0);
	expect(await beeps(page)).toBe(0);
});

test('beeps when the game starts', async ({ page }) => {
	await start(page).click();
	await expect.poll(() => beeps(page)).toBeGreaterThan(0);
});

test('M mutes and unmutes, with a visible tag', async ({ page }) => {
	await expect(muteTag(page)).toBeHidden();
	await page.keyboard.press('m');
	await expect(muteTag(page)).toBeVisible();

	await start(page).click();
	await page.keyboard.press('Space'); // pause: would beep if sound were on
	await expect(page.getByRole('heading', { name: 'Paused' })).toBeVisible();
	expect(await beeps(page)).toBe(0);

	await page.keyboard.press('m');
	await expect(muteTag(page)).toBeHidden();
	await page.keyboard.press('Enter'); // resume: beeps again
	await expect.poll(() => beeps(page)).toBeGreaterThan(0);
});

test('the sound setting is in the dialog and survives a reload', async ({ page }) => {
	await page.getByRole('button', { name: 'Menu' }).click();
	const dialog = page.getByRole('dialog', { name: 'Settings' });
	const checkbox = dialog.getByRole('checkbox', { name: 'Sound', exact: true });
	await expect(checkbox).toBeChecked();
	await checkbox.uncheck();
	await expect(muteTag(page)).toBeVisible();
	await dialog.getByRole('button', { name: 'Close' }).click();

	await page.reload();
	await page.locator('main[data-ready="true"]').waitFor();
	await expect(muteTag(page)).toBeVisible();
	await start(page).click();
	await page.waitForTimeout(300);
	expect(await beeps(page)).toBe(0);
});

test('plays the game-over sound when the snake crashes', async ({ page }) => {
	await start(page).click();
	await expect.poll(() => beeps(page)).toBeGreaterThan(0);
	const before = await beeps(page);

	await expect(page.getByRole('heading', { name: 'Game over' })).toBeVisible({ timeout: 10_000 });
	// The game-over jingle has four notes.
	await expect.poll(() => beeps(page)).toBeGreaterThanOrEqual(before + 4);
});

test.describe('menu music', () => {
	const menu = (page: Page) => page.getByRole('button', { name: 'Menu' });
	const dialog = (page: Page) => page.getByRole('dialog', { name: 'Settings' });
	const musicBox = (page: Page) => dialog(page).getByRole('checkbox', { name: 'Menu music' });
	const start = (page: Page) => page.getByRole('button', { name: 'Start', exact: true });
	const hideTab = (page: Page) =>
		page.evaluate(() => {
			Object.defineProperty(document, 'hidden', { value: true, configurable: true });
			document.dispatchEvent(new Event('visibilitychange'));
		});

	/** True when no new notes have been scheduled for a while. */
	async function isSilent(page: Page) {
		await page.waitForTimeout(150); // let the last scheduled batch land
		const before = await beeps(page);
		await page.waitForTimeout(800);
		return (await beeps(page)) === before;
	}

	test.describe('while the menu is open', () => {
		test('plays, and keeps scheduling new notes', async ({ page }) => {
			await menu(page).click();
			await expect.poll(() => beeps(page)).toBeGreaterThan(3);
			const first = await beeps(page);
			await page.waitForTimeout(600);
			expect(await beeps(page)).toBeGreaterThan(first);
		});

		test('mid-game, it plays only until the menu closes', async ({ page }) => {
			await start(page).click();
			await page.waitForTimeout(500);
			expect(await isSilent(page)).toBe(true); // playing the game is quiet

			await page.keyboard.press('Escape'); // opens the menu and pauses
			await expect(dialog(page)).toBeVisible();
			await expect.poll(async () => !(await isSilent(page))).toBe(true);

			await page.keyboard.press('Escape');
			await expect(dialog(page)).toBeHidden();
			expect(await isSilent(page)).toBe(true);
		});

		test('stays silent when sound is off, and M inside the menu turns it back on', async ({
			page
		}) => {
			await page.keyboard.press('m');
			await menu(page).click();
			await expect(musicBox(page)).toBeDisabled();
			await page.waitForTimeout(700);
			expect(await beeps(page)).toBe(0);

			await page.keyboard.press('m');
			await expect(dialog(page).locator('.sr-only[role="status"]')).toHaveText('Sound on');
			await expect(musicBox(page)).toBeEnabled();
			await expect.poll(() => beeps(page)).toBeGreaterThan(3);
		});

		test('the Menu music setting switches it off, and is remembered', async ({ page }) => {
			await menu(page).click();
			await expect.poll(() => beeps(page)).toBeGreaterThan(3);
			await musicBox(page).uncheck();
			expect(await isSilent(page)).toBe(true);
			await dialog(page).getByRole('button', { name: 'Close' }).click();

			await page.reload();
			await page.locator('main[data-ready="true"]').waitFor();
			await menu(page).click();
			await expect(musicBox(page)).not.toBeChecked();
			await page.waitForTimeout(700);
			expect(await beeps(page)).toBe(0);
		});

		test('goes quiet when the tab is hidden', async ({ page }) => {
			await menu(page).click();
			await expect.poll(() => beeps(page)).toBeGreaterThan(3);
			await hideTab(page);
			expect(await isSilent(page)).toBe(true);
		});
	});

	test.describe('on the Ready screen', () => {
		test('is silent until the player first interacts', async ({ page }) => {
			await page.waitForTimeout(900);
			expect(await contexts(page)).toBe(0);
			expect(await beeps(page)).toBe(0);
		});

		test('starts after the first key press, and stops when the game starts', async ({ page }) => {
			await page.keyboard.press('Tab'); // any interaction unlocks audio
			await expect.poll(() => beeps(page)).toBeGreaterThan(3);

			await start(page).click();
			await expect(start(page)).toBeHidden();
			expect(await isSilent(page)).toBe(true);
		});

		test('a quick tap on Start never plays a blip of music', async ({ page }) => {
			await start(page).click(); // the very first interaction
			await page.waitForTimeout(1000);
			// Only the two-note start jingle; the music would add dozens of notes.
			expect(await beeps(page)).toBeLessThan(6);
		});

		test('stays quiet when sound is off', async ({ page }) => {
			await page.keyboard.press('m');
			await page.waitForTimeout(900);
			expect(await beeps(page)).toBe(0);
		});

		test('goes quiet when the tab is hidden', async ({ page }) => {
			await page.keyboard.press('Tab');
			await expect.poll(() => beeps(page)).toBeGreaterThan(3);
			await hideTab(page);
			expect(await isSilent(page)).toBe(true);
		});
	});

	test('stays quiet on the paused and game over screens', async ({ page }) => {
		await start(page).click();
		await page.keyboard.press('Space');
		await expect(page.getByRole('heading', { name: 'Paused' })).toBeVisible();
		expect(await isSilent(page)).toBe(true);

		await page.keyboard.press('Enter');
		await expect(page.getByRole('heading', { name: 'Game over' })).toBeVisible({ timeout: 10_000 });
		expect(await isSilent(page)).toBe(true);
	});
});
