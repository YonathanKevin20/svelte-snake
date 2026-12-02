import type { AudioContextLike } from './sound';

export interface RecordedOscillator {
	frequency: number;
	type: string;
	start: number;
	stop: number;
	/** True when the pitch was swept with a ramp (the kick drum). */
	swept: boolean;
}

export interface RecordedGain {
	ramps: Array<[value: number, time: number]>;
	disconnected: boolean;
}

/** A recording stand-in for AudioContext, so audio code can be tested without hardware. */
export function fakeContext(state = 'running') {
	const oscillators: RecordedOscillator[] = [];
	const noiseSources: Array<{ start: number; stop: number }> = [];
	const gains: RecordedGain[] = [];

	const ctx = {
		currentTime: 2,
		destination: {},
		sampleRate: 8000,
		state,
		resumeCalls: 0,
		resume() {
			this.resumeCalls++;
			this.state = 'running';
			return Promise.resolve();
		},
		createGain() {
			const record: RecordedGain = { ramps: [], disconnected: false };
			gains.push(record);
			return {
				gain: {
					setValueAtTime: () => undefined,
					linearRampToValueAtTime: (value: number, time: number) => {
						record.ramps.push([value, time]);
					}
				},
				connect: () => undefined,
				disconnect: () => {
					record.disconnected = true;
				}
			};
		},
		createOscillator() {
			const record: RecordedOscillator = {
				frequency: 0,
				type: '',
				start: -1,
				stop: -1,
				swept: false
			};
			oscillators.push(record);
			return {
				set type(value: string) {
					record.type = value;
				},
				get type() {
					return record.type;
				},
				frequency: {
					set value(v: number) {
						record.frequency = v;
					},
					get value() {
						return record.frequency;
					},
					setValueAtTime: () => undefined,
					linearRampToValueAtTime: () => {
						record.swept = true;
					}
				},
				connect: () => undefined,
				disconnect: () => undefined,
				start: (when: number) => void (record.start = when),
				stop: (when: number) => void (record.stop = when),
				onended: null
			};
		},
		createBuffer: (_channels: number, length: number) => ({
			getChannelData: () => new Float32Array(length)
		}),
		createBufferSource() {
			const record = { start: -1, stop: -1 };
			noiseSources.push(record);
			return {
				buffer: null as unknown,
				connect: () => undefined,
				disconnect: () => undefined,
				start: (when: number) => void (record.start = when),
				stop: (when: number) => void (record.stop = when),
				onended: null
			};
		}
	};

	return {
		ctx: ctx as unknown as AudioContextLike & { resumeCalls: number },
		oscillators,
		noiseSources,
		gains,
		/** Moves the audio clock forward. */
		advance(seconds: number) {
			ctx.currentTime += seconds;
		},
		now: () => ctx.currentTime
	};
}
