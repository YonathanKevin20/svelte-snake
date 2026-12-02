/**
 * The menu music, written as data: an original 8-bar chiptune loop in A minor. Keeping the
 * composition as plain notes (not audio files) makes it tiny, works offline, has no licensing
 * strings attached, and can be tested without any audio hardware.
 */
export type Voice = 'lead' | 'arp' | 'bass' | 'kick' | 'snare' | 'hat';

export interface TrackEvent {
	readonly voice: Voice;
	/** Position in sixteenth notes from the start of the loop. */
	readonly step: number;
	readonly lengthSteps: number;
	/** In hertz. Ignored by the drums. */
	readonly frequency: number;
}

export interface Track {
	readonly bpm: number;
	/** Length of the loop in sixteenth notes. */
	readonly stepCount: number;
	/** Events starting on each step, indexed by step. */
	readonly eventsByStep: readonly (readonly TrackEvent[])[];
}

const SEMITONES: Readonly<Record<string, number>> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** "A4" is 440 Hz. Accepts sharps and flats: "G#5", "Bb3". */
export function noteFrequency(name: string): number {
	const match = /^([A-G])([#b]?)(-?\d)$/.exec(name);
	if (!match) throw new Error(`Not a note: ${name}`);
	const [, letter, accidental, octave] = match;
	const semitone =
		(SEMITONES[letter as string] as number) +
		(accidental === '#' ? 1 : accidental === 'b' ? -1 : 0);
	const midi = 12 * (Number(octave) + 1) + semitone;
	return 440 * 2 ** ((midi - 69) / 12);
}

export const STEPS_PER_BAR = 16;

interface Bar {
	/** The bass note; it also bounces up an octave on the off beats. */
	readonly root: string;
	/** Chord tones the arpeggio cycles through. */
	readonly tones: readonly [string, string, string];
	/** 16 tokens: a note name starts a note, "-" holds it, "." is a rest. */
	readonly melody: string;
	readonly snare: string;
}

const SNARE = '....x.......x...';
const SNARE_FILL = '....x.......xxxx';

// Am | F | C | G | Am | F | G | E, then back around to Am.
const BARS: readonly Bar[] = [
	{
		root: 'A2',
		tones: ['A4', 'C5', 'E5'],
		melody: 'E5 - - D5 C5 - E5 - A5 - - - E5 - D5 .',
		snare: SNARE
	},
	{
		root: 'F2',
		tones: ['F4', 'A4', 'C5'],
		melody: 'C5 - - D5 E5 - F5 - A5 - - - G5 - F5 .',
		snare: SNARE
	},
	{
		root: 'C3',
		tones: ['C5', 'E5', 'G5'],
		melody: 'G5 - - E5 C5 - E5 - G5 - - - E5 - C5 .',
		snare: SNARE
	},
	{
		root: 'G2',
		tones: ['G4', 'B4', 'D5'],
		melody: 'B4 - - D5 G5 - F5 - D5 - - - B4 - D5 .',
		snare: SNARE
	},
	{
		root: 'A2',
		tones: ['A4', 'C5', 'E5'],
		melody: 'A5 - - G5 E5 - G5 - A5 - - - C6 - B5 .',
		snare: SNARE
	},
	{
		root: 'F2',
		tones: ['F4', 'A4', 'C5'],
		melody: 'A5 - - F5 C5 - F5 - A5 - - - G5 - F5 E5',
		snare: SNARE
	},
	{
		root: 'G2',
		tones: ['G4', 'B4', 'D5'],
		melody: 'D5 - - G5 B5 - G5 - D5 - - - F5 - E5 D5',
		snare: SNARE
	},
	{
		root: 'E2',
		tones: ['E4', 'G#4', 'B4'],
		melody: 'E5 - - G#5 B5 - G#5 - E5 - - - D5 - . .',
		snare: SNARE_FILL
	}
];

const KICK = 'x.......x.x.....';
const HAT = 'x.x.x.x.x.x.x.xx';

function hits(pattern: string, voice: Voice, offset: number): TrackEvent[] {
	return [...pattern].flatMap((char, i) =>
		char === 'x' ? [{ voice, step: offset + i, lengthSteps: 1, frequency: 0 }] : []
	);
}

/** Turns the melody notation into notes: a note runs until the next note or rest. */
function melody(notation: string, offset: number): TrackEvent[] {
	const tokens = notation.trim().split(/\s+/);
	if (tokens.length !== STEPS_PER_BAR) {
		throw new Error(`A bar needs ${STEPS_PER_BAR} tokens, got ${tokens.length}: ${notation}`);
	}
	const events: { voice: Voice; step: number; lengthSteps: number; frequency: number }[] = [];
	tokens.forEach((token, i) => {
		if (token === '-') {
			const last = events.at(-1);
			if (last && last.step + last.lengthSteps === offset + i) last.lengthSteps += 1;
		} else if (token !== '.') {
			events.push({
				voice: 'lead',
				step: offset + i,
				lengthSteps: 1,
				frequency: noteFrequency(token)
			});
		}
	});
	return events;
}

export function compileTrack(bars: readonly Bar[], bpm: number): Track {
	const stepCount = bars.length * STEPS_PER_BAR;
	const events: TrackEvent[] = [];

	bars.forEach((bar, index) => {
		const offset = index * STEPS_PER_BAR;
		events.push(...melody(bar.melody, offset));

		// Arpeggio: sixteenth notes cycling up and back down through the chord.
		const [low, mid, high] = bar.tones.map(noteFrequency) as [number, number, number];
		const cycle = [low, mid, high, mid];
		for (let i = 0; i < STEPS_PER_BAR; i++) {
			events.push({
				voice: 'arp',
				step: offset + i,
				lengthSteps: 1,
				frequency: cycle[i % 4] as number
			});
		}

		// Bass: eighth notes, bouncing between the root and the octave above.
		const root = noteFrequency(bar.root);
		for (let i = 0; i < STEPS_PER_BAR; i += 2) {
			events.push({
				voice: 'bass',
				step: offset + i,
				lengthSteps: 2,
				frequency: i % 4 === 0 ? root : root * 2
			});
		}

		events.push(
			...hits(KICK, 'kick', offset),
			...hits(bar.snare, 'snare', offset),
			...hits(HAT, 'hat', offset)
		);
	});

	const eventsByStep: TrackEvent[][] = Array.from({ length: stepCount }, () => []);
	for (const event of events) eventsByStep[event.step]?.push(event);
	return { bpm, stepCount, eventsByStep };
}

export const MENU_TRACK: Track = compileTrack(BARS, 132);

/** Length of one sixteenth note in seconds. */
export function stepSeconds(track: Track): number {
	return 60 / track.bpm / 4;
}
