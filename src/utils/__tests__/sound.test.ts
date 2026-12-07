import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const t0 = Date.parse('2026-12-07T02:00:00Z');
const sources: FakeSource[] = [];
class FakeSource {
  loop = false;
  buffer: unknown;
  onended: (() => void) | null = null;
  connect = vi.fn(() => ({ connect: vi.fn() }));
  disconnect = vi.fn();
  start = vi.fn();
  stop = vi.fn();
}
class FakeContext {
  static instance: FakeContext;
  state = 'running'; currentTime = 0; sampleRate = 24000;
  destination = {};
  onstatechange: (() => void) | null = null;
  constructor() { FakeContext.instance = this; }
  resume = vi.fn(async () => {});
  createBufferSource() { const source = new FakeSource(); sources.push(source); return source; }
  createGain() { return {
    gain: { value: 0.5, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn(), cancelScheduledValues: vi.fn(), setTargetAtTime: vi.fn() },
    disconnect: vi.fn(),
  }; }
  decodeAudioData = vi.fn(async () => ({ duration: 4 }));
  createBuffer = vi.fn(() => ({ getChannelData: () => new Float32Array(48000) }));
}

beforeEach(() => {
  vi.resetModules(); vi.useFakeTimers(); vi.setSystemTime(t0); sources.length = 0;
  vi.stubGlobal('window', { AudioContext: FakeContext });
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) })));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('uses one looping source and the audio clock to enforce both lease and 60-second deadline', async () => {
  const { audioPlayer } = await import('../sound');
  await audioPlayer.unlock();
  await audioPlayer.setAlarm('classic', 0.6, t0 + 60000, t0 + 6000);
  expect(sources).toHaveLength(1); expect(sources[0].loop).toBe(true);
  expect(sources[0].stop).toHaveBeenLastCalledWith(6);
  vi.setSystemTime(t0 + 59000); FakeContext.instance.currentTime = 59;
  await audioPlayer.setAlarm('classic', 0.4, t0 + 60000, t0 + 65000);
  expect(sources).toHaveLength(1);
  expect(sources[0].stop).toHaveBeenLastCalledWith(60);
  vi.setSystemTime(t0 + 60000);
  await audioPlayer.setAlarm('classic', 0.4, t0 + 60000, t0 + 65000);
  expect(audioPlayer.getSnapshot().alarmPlaying).toBe(false);
});

it('does not start a stale pending audio download after the user stops the alarm', async () => {
  let resolve!: (value: unknown) => void;
  vi.stubGlobal('fetch', vi.fn(() => new Promise(done => { resolve = done; })));
  const { audioPlayer } = await import('../sound'); await audioPlayer.unlock();
  const pending = audioPlayer.setAlarm('classic', 0.6, t0 + 60000, t0 + 6000);
  audioPlayer.stopAlarm();
  resolve({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) });
  await pending;
  expect(sources).toHaveLength(0);
  expect(audioPlayer.getSnapshot().alarmPlaying).toBe(false);
});

it('cancels music when an alarm arrives and refuses to mix Focus playback over it', async () => {
  const { audioPlayer } = await import('../sound'); await audioPlayer.unlock();
  await audioPlayer.setFocus('piano', 0.3, true, t0 + 6000);
  const music = sources[0];
  expect(audioPlayer.getSnapshot().focusPlaying).toBe(true);
  await audioPlayer.setAlarm('chime', 0.6, t0 + 60000, t0 + 6000);
  expect(music.stop).toHaveBeenLastCalledWith(0.2);
  await audioPlayer.setFocus('piano', 0.3, true, t0 + 6000);
  expect(sources).toHaveLength(2);
  expect(audioPlayer.getSnapshot()).toMatchObject({ alarmPlaying: true, focusPlaying: false });
  audioPlayer.stopAll();
  expect(audioPlayer.getSnapshot()).toMatchObject({ alarmPlaying: false, focusPlaying: false });
});

it('falls back to a local synthesized alarm when a bundled sound cannot load', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline cache unavailable'); }));
  const { audioPlayer } = await import('../sound'); await audioPlayer.unlock();
  await audioPlayer.setAlarm('digital', 0.6, t0 + 60000, t0 + 6000);
  expect(FakeContext.instance.createBuffer).toHaveBeenCalled();
  expect(audioPlayer.getSnapshot().alarmPlaying).toBe(true);
});

it('does not play without audio authorization or after its lease expired', async () => {
  const { audioPlayer } = await import('../sound');
  await audioPlayer.setAlarm('classic', 0.6, t0 + 60000, t0 + 6000);
  expect(sources).toHaveLength(0);
  await audioPlayer.unlock();
  await audioPlayer.setAlarm('classic', 0.6, t0 + 60000, t0);
  await audioPlayer.setFocus('rain', 0.3, true, t0);
  expect(sources).toHaveLength(0);
});

it('does not start a preview after its Settings surface closes during audio authorization', async () => {
  const { audioPlayer } = await import('../sound'); await audioPlayer.unlock();
  const context = FakeContext.instance;
  context.state = 'suspended';
  let resume!: () => void;
  context.resume = vi.fn(() => new Promise<void>(resolve => { resume = resolve; }));
  const pending = audioPlayer.previewAlarm('classic', 0.6);
  audioPlayer.stopPreview();
  context.state = 'running'; resume();
  await pending;
  expect(sources).toHaveLength(0);
});
