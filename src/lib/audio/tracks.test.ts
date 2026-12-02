import { describe, expect, it } from 'vitest';
import {
	compileTrack,
	MENU_TRACK,
	noteFrequency,
	STEPS_PER_BAR,
	stepSeconds,
	type Voice
} from './tracks';

describe('noteFrequency', () => {
	it('knows the reference pitches', () => {
		expect(noteFrequency('A4')).toBeCloseTo(440, 5);
		expect(noteFrequency('A5')).toBeCloseTo(880, 5);
		expect(noteFrequency('C4')).toBeCloseTo(261.63, 1);
	});

	it('handles sharps and flats as the same pitch', () => {
		expect(noteFrequency('G#4')).toBeCloseTo(noteFrequency('Ab4'), 8);
		expect(noteFrequency('G#4')).toBeGreaterThan(noteFrequency('G4'));
	});

	it('rejects anything that is not a note', () => {
		expect(() => noteFrequency('H4')).toThrow();
		expect(() => noteFrequency('A')).toThrow();
		expect(() => noteFrequency('-')).toThrow();
	});
});

const all = MENU_TRACK.eventsByStep.flat();
const byVoice = (voice: Voice) => all.filter((event) => event.voice === voice);

describe('MENU_TRACK', () => {
	it('is eight bars of sixteen steps', () => {
		expect(MENU_TRACK.stepCount).toBe(8 * STEPS_PER_BAR);
		expect(MENU_TRACK.eventsByStep).toHaveLength(MENU_TRACK.stepCount);
	});

	it('loops in a sensible length for a menu (10 to 30 seconds)', () => {
		const seconds = MENU_TRACK.stepCount * stepSeconds(MENU_TRACK);
		expect(seconds).toBeGreaterThan(10);
		expect(seconds).toBeLessThan(30);
	});

	it('files every event under the step it starts on', () => {
		MENU_TRACK.eventsByStep.forEach((events, step) => {
			for (const event of events) expect(event.step).toBe(step);
		});
	});

	it('keeps every note inside the loop, so nothing rings past the seam', () => {
		for (const event of all) {
			expect(event.lengthSteps).toBeGreaterThan(0);
			expect(event.step + event.lengthSteps).toBeLessThanOrEqual(MENU_TRACK.stepCount);
		}
	});

	it('uses audible frequencies for every pitched voice', () => {
		for (const voice of ['lead', 'arp', 'bass'] as const) {
			for (const event of byVoice(voice)) {
				expect(event.frequency).toBeGreaterThan(60);
				expect(event.frequency).toBeLessThan(2500);
			}
		}
	});

	it('has all six voices', () => {
		for (const voice of ['lead', 'arp', 'bass', 'kick', 'snare', 'hat'] as const) {
			expect(byVoice(voice).length, voice).toBeGreaterThan(0);
		}
	});

	it('starts every bar with a bass note and a kick drum', () => {
		for (let bar = 0; bar < 8; bar++) {
			const events = MENU_TRACK.eventsByStep[bar * STEPS_PER_BAR] ?? [];
			expect(events.some((e) => e.voice === 'bass')).toBe(true);
			expect(events.some((e) => e.voice === 'kick')).toBe(true);
		}
	});

	it('keeps the bass lower than the lead', () => {
		const loudestBass = Math.max(...byVoice('bass').map((e) => e.frequency));
		const quietestLead = Math.min(...byVoice('lead').map((e) => e.frequency));
		expect(loudestBass).toBeLessThan(quietestLead);
	});

	it('plays one arpeggio note on every step', () => {
		for (const events of MENU_TRACK.eventsByStep) {
			expect(events.filter((e) => e.voice === 'arp')).toHaveLength(1);
		}
	});
});

describe('compileTrack', () => {
	const bar = {
		root: 'A2',
		tones: ['A4', 'C5', 'E5'] as const,
		melody: 'A5 - - - . . . . E5 - . . . . . .',
		snare: '....x.......x...'
	};

	it('turns "-" into a held note and "." into a rest', () => {
		const track = compileTrack([bar], 120);
		const lead = track.eventsByStep.flat().filter((e) => e.voice === 'lead');
		expect(lead.map((e) => [e.step, e.lengthSteps])).toEqual([
			[0, 4],
			[8, 2]
		]);
	});

	it('rejects a bar with the wrong number of tokens', () => {
		expect(() => compileTrack([{ ...bar, melody: 'A5 - -' }], 120)).toThrow(/16 tokens/);
	});
});
