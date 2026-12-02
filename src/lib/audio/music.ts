import type { AudioContextLike } from './sound';
import { MENU_TRACK, stepSeconds, type Track, type TrackEvent, type Voice } from './tracks';

/** Per-voice loudness. Square waves are loud, so everything here is deliberately quiet. */
const LEVEL: Readonly<Record<Voice, number>> = {
	lead: 0.035,
	arp: 0.016,
	bass: 0.07,
	kick: 0.12,
	snare: 0.04,
	hat: 0.014
};
const MASTER = 0.5;
const FADE_IN_S = 0.04;
const FADE_OUT_S = 0.25;
/** How far ahead notes are scheduled, and how often we top the schedule up. */
const LOOKAHEAD_S = 0.15;
const TICK_MS = 30;
/** Notes stop a hair early so repeated notes stay distinct. */
const ARTICULATION = 0.92;

/** A short buffer of white noise, shared by the snare and hi-hat. */
export function makeNoise(ctx: AudioContextLike): unknown {
	const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate / 2), ctx.sampleRate);
	const data = buffer.getChannelData(0);
	for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
	return buffer;
}

function envelope(
	gain: ReturnType<AudioContextLike['createGain']>['gain'],
	time: number,
	duration: number,
	level: number
): void {
	const attack = 0.004;
	gain.setValueAtTime(0, time);
	gain.linearRampToValueAtTime(level, time + attack);
	gain.setValueAtTime(level, time + Math.max(attack, duration - 0.012));
	gain.linearRampToValueAtTime(0, time + duration);
}

/** Schedules one note or drum hit to sound at `time` (in the audio context's clock). */
export function scheduleEvent(
	ctx: AudioContextLike,
	out: unknown,
	noise: unknown,
	event: TrackEvent,
	time: number,
	stepSecs: number
): void {
	const gainNode = ctx.createGain();
	const level = LEVEL[event.voice];
	let source: {
		connect(destination: unknown): unknown;
		disconnect(): void;
		start(when: number): void;
		stop(when: number): void;
		onended: ((event: Event) => void) | null;
	};
	let duration: number;

	if (event.voice === 'snare' || event.voice === 'hat') {
		const noiseSource = ctx.createBufferSource();
		noiseSource.buffer = noise;
		source = noiseSource;
		duration = event.voice === 'snare' ? 0.09 : 0.03;
	} else if (event.voice === 'kick') {
		const osc = ctx.createOscillator();
		osc.type = 'sine';
		// A quick downward pitch sweep is what makes a synthesized thump sound like a drum.
		osc.frequency.setValueAtTime(150, time);
		osc.frequency.linearRampToValueAtTime(45, time + 0.09);
		source = osc;
		duration = 0.12;
	} else {
		const osc = ctx.createOscillator();
		osc.type = event.voice === 'bass' ? 'triangle' : 'square';
		osc.frequency.value = event.frequency;
		source = osc;
		duration = event.lengthSteps * stepSecs * ARTICULATION;
	}

	envelope(gainNode.gain, time, duration, level);
	source.connect(gainNode);
	gainNode.connect(out);
	source.onended = () => {
		source.disconnect();
		gainNode.disconnect();
	};
	source.start(time);
	source.stop(time + duration + 0.01);
}

export interface MusicTimers {
	setInterval(callback: () => void, ms: number): unknown;
	clearInterval(id: unknown): void;
	setTimeout(callback: () => void, ms: number): unknown;
}

const browserTimers: MusicTimers = {
	setInterval: (callback, ms) => setInterval(callback, ms),
	clearInterval: (id) => clearInterval(id as ReturnType<typeof setInterval>),
	setTimeout: (callback, ms) => setTimeout(callback, ms)
};

export interface MusicPlayer {
	/** Starts or stops the loop. Idempotent: asking for what is already happening does nothing. */
	setPlaying(playing: boolean): void;
	readonly playing: boolean;
}

interface Session {
	ctx: AudioContextLike;
	master: ReturnType<AudioContextLike['createGain']>;
	noise: unknown;
	timer: unknown;
	nextStep: number;
	nextTime: number;
}

/**
 * Plays a looping track with a lookahead scheduler: a short timer keeps topping up the notes
 * due in the next fraction of a second, which keeps the tempo steady even when the page is
 * busy. The audio context comes from `getContext` (the shared sound player's), so nothing is
 * created until music is actually wanted, which is after a user gesture.
 */
export function createMusicPlayer(
	getContext: () => AudioContextLike | null,
	timers: MusicTimers = browserTimers,
	track: Track = MENU_TRACK
): MusicPlayer {
	const stepSecs = stepSeconds(track);
	let session: Session | null = null;

	function topUp(s: Session): void {
		while (s.nextTime < s.ctx.currentTime + LOOKAHEAD_S) {
			for (const event of track.eventsByStep[s.nextStep % track.stepCount] ?? []) {
				scheduleEvent(s.ctx, s.master, s.noise, event, s.nextTime, stepSecs);
			}
			s.nextStep += 1;
			s.nextTime += stepSecs;
		}
	}

	function start(): void {
		const ctx = getContext();
		if (!ctx) return;
		try {
			const master = ctx.createGain();
			master.gain.setValueAtTime(0, ctx.currentTime);
			master.gain.linearRampToValueAtTime(MASTER, ctx.currentTime + FADE_IN_S);
			master.connect(ctx.destination);
			const s: Session = {
				ctx,
				master,
				noise: makeNoise(ctx),
				timer: null,
				nextStep: 0,
				nextTime: ctx.currentTime + 0.05
			};
			session = s;
			topUp(s);
			s.timer = timers.setInterval(() => {
				try {
					topUp(s);
				} catch {
					// Music is decoration: if scheduling ever fails, go quiet rather than spam errors.
					stop();
				}
			}, TICK_MS);
		} catch {
			stop();
		}
	}

	function stop(): void {
		const s = session;
		if (!s) return;
		session = null;
		timers.clearInterval(s.timer);
		try {
			const now = s.ctx.currentTime;
			s.master.gain.setValueAtTime(MASTER, now);
			s.master.gain.linearRampToValueAtTime(0, now + FADE_OUT_S);
		} catch {
			// Nothing to fade; the disconnect below still silences it.
		}
		// Let the fade (and any note already scheduled ahead) finish before cutting the wire.
		timers.setTimeout(() => s.master.disconnect(), (FADE_OUT_S + LOOKAHEAD_S + 0.1) * 1000);
	}

	return {
		setPlaying(playing) {
			if (playing === (session !== null)) return;
			if (playing) start();
			else stop();
		},
		get playing() {
			return session !== null;
		}
	};
}
