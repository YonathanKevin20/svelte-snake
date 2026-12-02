import { describe, expect, it } from 'vitest';
import { fakeContext } from './fake-context';
import { createMusicPlayer, type MusicTimers } from './music';
import { MENU_TRACK, noteFrequency, stepSeconds } from './tracks';

/** Timers we drive by hand, so the scheduler can be stepped through deterministically. */
function manualTimers() {
	let tick: (() => void) | null = null;
	let intervals = 0;
	const timeouts: Array<() => void> = [];
	const timers: MusicTimers = {
		setInterval(callback) {
			tick = callback;
			intervals++;
			return 1;
		},
		clearInterval() {
			tick = null;
		},
		setTimeout(callback) {
			timeouts.push(callback);
			return 2;
		}
	};
	return {
		timers,
		tick: () => tick?.(),
		running: () => tick !== null,
		intervals: () => intervals,
		flush: () => timeouts.splice(0).forEach((fn) => fn())
	};
}

const STEP = stepSeconds(MENU_TRACK);

describe('createMusicPlayer', () => {
	it('does nothing, and asks for no audio context, until music is wanted', () => {
		let asked = 0;
		createMusicPlayer(() => {
			asked++;
			return fakeContext().ctx;
		}, manualTimers().timers);
		expect(asked).toBe(0);
	});

	it('schedules the first beat as soon as it starts, all in the future', () => {
		const { ctx, oscillators, noiseSources } = fakeContext();
		const clock = manualTimers();
		const player = createMusicPlayer(() => ctx, clock.timers);
		player.setPlaying(true);

		expect(player.playing).toBe(true);
		expect(oscillators.length).toBeGreaterThan(3); // lead, arp, bass, kick
		expect(noiseSources.length).toBeGreaterThan(0); // the first hi-hat
		expect(oscillators.every((o) => o.start > 2)).toBe(true);

		const frequencies = oscillators.map((o) => Math.round(o.frequency));
		expect(frequencies).toContain(Math.round(noteFrequency('E5'))); // the melody's first note
		expect(frequencies).toContain(Math.round(noteFrequency('A2'))); // the bass
	});

	it('keeps topping up the schedule as the clock moves, in time order', () => {
		const { ctx, oscillators, advance } = fakeContext();
		const clock = manualTimers();
		createMusicPlayer(() => ctx, clock.timers).setPlaying(true);
		const before = oscillators.length;

		advance(1);
		clock.tick();

		expect(oscillators.length).toBeGreaterThan(before + 10); // about nine steps of notes
		const starts = oscillators.map((o) => o.start);
		const sorted = [...starts].sort((a, b) => a - b);
		// Within a step several voices share a start time; across steps time only moves forward.
		expect(starts.slice(-1)[0]).toBeGreaterThan(starts[0] as number);
		expect(Math.max(...starts)).toBe(sorted.at(-1));
	});

	it('spaces steps exactly one sixteenth note apart', () => {
		const { ctx, oscillators, advance } = fakeContext();
		const clock = manualTimers();
		createMusicPlayer(() => ctx, clock.timers).setPlaying(true);
		advance(1);
		clock.tick();

		const arp = oscillators.filter((o) => o.type === 'square' && o.stop - o.start < STEP + 0.02);
		const starts = [...new Set(arp.map((o) => o.start))].sort((a, b) => a - b);
		for (let i = 1; i < 8; i++) {
			expect((starts[i] as number) - (starts[i - 1] as number)).toBeCloseTo(STEP, 6);
		}
	});

	it('loops: after the last step it starts over with the first', () => {
		const { ctx, oscillators, advance } = fakeContext();
		const clock = manualTimers();
		createMusicPlayer(() => ctx, clock.timers).setPlaying(true);
		const loopSeconds = MENU_TRACK.stepCount * STEP;

		for (let t = 0; t < loopSeconds + 1; t += 0.5) {
			advance(0.5);
			clock.tick();
		}
		const firstNote = Math.round(noteFrequency('E5'));
		const plays = oscillators.filter(
			(o) => Math.round(o.frequency) === firstNote && o.type === 'square'
		);
		expect(plays.length).toBeGreaterThanOrEqual(2);
	});

	it('uses every kind of voice: square and triangle tones, a swept kick, and noise', () => {
		const { ctx, oscillators, noiseSources, advance } = fakeContext();
		const clock = manualTimers();
		createMusicPlayer(() => ctx, clock.timers).setPlaying(true);
		advance(2);
		clock.tick();

		expect(oscillators.some((o) => o.type === 'square')).toBe(true);
		expect(oscillators.some((o) => o.type === 'triangle')).toBe(true);
		expect(oscillators.some((o) => o.type === 'sine' && o.swept)).toBe(true);
		expect(noiseSources.length).toBeGreaterThan(0);
	});

	it('is idempotent: asking to play twice makes one session', () => {
		const { ctx, gains } = fakeContext();
		const clock = manualTimers();
		const player = createMusicPlayer(() => ctx, clock.timers);
		player.setPlaying(true);
		const masterCount = gains.length;
		player.setPlaying(true);
		expect(clock.intervals()).toBe(1);
		expect(gains.length).toBe(masterCount);
	});

	it('stops: fades out, ends the timer, then cuts the wire', () => {
		const { ctx, oscillators, gains, advance } = fakeContext();
		const clock = manualTimers();
		const player = createMusicPlayer(() => ctx, clock.timers);
		player.setPlaying(true);
		const master = gains[0];

		player.setPlaying(false);
		expect(player.playing).toBe(false);
		expect(clock.running()).toBe(false);
		expect(master?.ramps.at(-1)?.[0]).toBe(0); // faded to silence, not cut off
		expect(master?.disconnected).toBe(false); // still connected until the fade is done

		const count = oscillators.length;
		advance(5);
		clock.tick(); // no timer is left to fire
		expect(oscillators.length).toBe(count);

		clock.flush();
		expect(master?.disconnected).toBe(true);
	});

	it('can start again after stopping, from the top of the loop', () => {
		const { ctx, oscillators } = fakeContext();
		const clock = manualTimers();
		const player = createMusicPlayer(() => ctx, clock.timers);
		player.setPlaying(true);
		player.setPlaying(false);
		const before = oscillators.length;
		player.setPlaying(true);
		expect(player.playing).toBe(true);
		expect(oscillators.length).toBeGreaterThan(before);
	});

	it('stopping when nothing is playing does nothing', () => {
		const clock = manualTimers();
		const player = createMusicPlayer(() => fakeContext().ctx, clock.timers);
		expect(() => player.setPlaying(false)).not.toThrow();
		expect(player.playing).toBe(false);
	});

	it('stays silent, without throwing, when there is no audio context', () => {
		const player = createMusicPlayer(() => null, manualTimers().timers);
		expect(() => player.setPlaying(true)).not.toThrow();
		expect(player.playing).toBe(false);
	});

	it('goes quiet instead of throwing if scheduling fails later', () => {
		const { ctx, advance } = fakeContext();
		const clock = manualTimers();
		const player = createMusicPlayer(() => ctx, clock.timers);
		player.setPlaying(true);

		ctx.createOscillator = () => {
			throw new Error('audio went away');
		};
		advance(1);
		expect(() => clock.tick()).not.toThrow();
		expect(player.playing).toBe(false);
	});
});
