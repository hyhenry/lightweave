// Playback: decides per device whether a pattern is sent once (still), streamed
// as frames (animated) or run as WLED's own effect (sound), and keeps streams going.

import type { Device, DeviceStatus, Pattern } from '../shared/types.ts';
import { hexToRgb, isStatic, isWledEffect, render, reverseFrame, toWledRanges } from '../shared/engine.ts';
import { DEFAULT_PARAMS, effectSpeed, soundEffect } from '../shared/sound.ts';
import { hostOnly, setState, toWledBri } from './wled/client.ts';
import { sendEffect, sendStatic } from './wled/show.ts';
import { sendDdpFrame } from './wled/ddp.ts';
import { canHear, getAudio } from './wled/audio.ts';
import { store } from './store.ts';

const FPS = 30;
const DEFAULT_BRIGHTNESS = 80;

export interface Result {
  deviceId: string;
  ok: boolean;
  error?: string;
}

interface Stream {
  timer: NodeJS.Timeout;
  pattern: Pattern; // read every frame, so brightness changes apply immediately
}

const streams = new Map<string, Stream>();
const lastError = new Map<string, string>();

// Each light does one thing at a time. Requests that arrive close together (two quick
// taps, "off" while a pattern is starting, a schedule firing mid-tap) would otherwise
// interleave their WLED calls, and the lights could end up showing the older request.
// `latest` counts requests that replace what a light shows; one that has been replaced
// before (or while) it runs leaves the light alone.
const queues = new Map<string, Promise<unknown>>();
const latest = new Map<string, number>();

function bump(deviceId: string) {
  const n = (latest.get(deviceId) ?? 0) + 1;
  latest.set(deviceId, n);
  return n;
}

/** Runs `job` after anything already queued for this light. */
function queued<T>(deviceId: string, job: () => Promise<T>): Promise<T> {
  const next = (queues.get(deviceId) ?? Promise.resolve()).then(job, job);
  const tail = next.catch(() => {});
  queues.set(deviceId, tail);
  void tail.then(() => queues.get(deviceId) === tail && queues.delete(deviceId));
  return next;
}

/** Queues a request that replaces what the light shows. `job` gets a check for whether it's still the latest. */
function replacing<T>(deviceId: string, job: (current: () => boolean) => Promise<T>, superseded: () => T): Promise<T> {
  const mine = bump(deviceId);
  const current = () => latest.get(deviceId) === mine;
  return queued(deviceId, () => (current() ? job(current) : Promise.resolve(superseded())));
}

function stopStream(deviceId: string) {
  clearInterval(streams.get(deviceId)?.timer);
  streams.delete(deviceId);
}

function startStream(device: Device, pattern: Pattern, epoch: number) {
  stopStream(device.id);
  const host = hostOnly(device.host);
  const buf = new Uint8Array(device.ledCount * 3);
  const stream: Stream = { pattern, timer: setInterval(() => sendFrame(), 1000 / FPS) };
  function sendFrame() {
    try {
      const frame = render(stream.pattern, device.ledCount, (Date.now() - epoch) / 1000, buf);
      sendDdpFrame(host, device.reverse ? reverseFrame(frame, device.ledCount) : frame);
    } catch (e) {
      lastError.set(device.id, (e as Error).message);
    }
  }
  streams.set(device.id, stream);
}

/** The controller's own brightness (the "Now showing" slider), which carries over between patterns. */
export function deviceBrightness(device: Device) {
  return device.brightness ?? DEFAULT_BRIGHTNESS;
}

/** A pattern's own brightness is relative, so softer themes stay softer at any light level. */
function effective(pattern: Pattern, device: Device): Pattern {
  return { ...pattern, brightness: (pattern.brightness * deviceBrightness(device)) / 100 };
}

async function sendSound(device: Device, p: Pattern) {
  const fx = soundEffect(p.sound);
  await sendEffect(device.host, {
    effect: fx.wled,
    colors: p.blocks.slice(0, 3).map((b) => hexToRgb(b.color)),
    ownColors: !fx.usesColors,
    speed: effectSpeed(fx, p.speed),
    brightness: p.brightness,
    params: { ...DEFAULT_PARAMS, ...fx.params },
  });
}

/** Returns false if a newer request replaced this one before it was done. */
async function show(device: Device, pattern: Pattern, epoch: number, current: () => boolean): Promise<boolean> {
  const shown = effective(pattern, device);
  if (isWledEffect(pattern)) {
    stopStream(device.id);
    await sendSound(device, shown);
  } else if (isStatic(pattern)) {
    stopStream(device.id);
    let frame = render(pattern, device.ledCount, 0, undefined, false);
    if (device.reverse) frame = reverseFrame(frame, device.ledCount);
    await sendStatic(device.host, toWledRanges(frame, device.ledCount), shown.brightness);
  } else {
    // DDP data alone won't power the strip on; brightness is applied in the frames.
    await setState(device.host, { on: true, bri: 255 });
    if (!current()) return false;
    startStream(device, shown, epoch);
  }
  return current();
}

/** Why a sound pattern can't play on this device, if it can't. */
async function cantHear(device: Device): Promise<string | undefined> {
  const audio = await getAudio(device.host, undefined, 2000).catch(() => 'none' as const);
  if (canHear(audio)) return undefined;
  return audio === 'capable' || audio === 'mic-off' ? `${device.name} isn’t audio reactive yet. Turn it on in Lights.` : `${device.name} isn’t audio reactive.`;
}

/** Shows a pattern on one light now; the caller holds the light's turn in the queue. */
async function playNow(pattern: Pattern, deviceId: string, epoch: number, current: () => boolean): Promise<Result> {
  // Read the light fresh: its brightness or LED count may have changed while this waited.
  const device = store.device(deviceId);
  if (!device) return { deviceId, ok: false, error: 'That light was removed' };
  const refused = isWledEffect(pattern) ? await cantHear(device) : undefined;
  if (refused) return { deviceId, ok: false, error: refused };
  try {
    if (!current() || !(await show(device, pattern, epoch, current))) return { deviceId, ok: true }; // a newer request took over
    store.setActive(deviceId, pattern);
    lastError.delete(deviceId);
    return { deviceId, ok: true };
  } catch (e) {
    const error = `Couldn't reach ${device.name}: ${(e as Error).message}`;
    lastError.set(deviceId, error);
    return { deviceId, ok: false, error };
  }
}

/** Show a pattern on the given devices. Devices started together stay in sync. */
export function play(pattern: Pattern, devices: Device[]): Promise<Result[]> {
  const epoch = Date.now();
  return Promise.all(
    devices.map((d) => replacing(d.id, (current) => playNow(pattern, d.id, epoch, current), () => ({ deviceId: d.id, ok: true }))),
  );
}

/** Stop anything Lightweave is doing and hand the lights back to WLED. */
export function release(device: Device): Promise<void> {
  return replacing(
    device.id,
    async () => {
      stopStream(device.id);
      store.setActive(device.id, undefined);
      await setState(device.host, { live: false });
    },
    () => undefined,
  );
}

/** Turning off keeps the current pattern so turning back on brings it back. */
export function power(device: Device, on: boolean): Promise<void> {
  return replacing(
    device.id,
    async (current) => {
      const active = store.active()[device.id];
      if (!on) {
        stopStream(device.id);
        if (active) store.setOff(device.id, true);
        await setState(device.host, { live: false, on: false });
      } else if (active) {
        const result = await playNow(active, device.id, Date.now(), current);
        if (!result.ok) throw new Error(result.error);
      } else {
        await setState(device.host, { on: true });
      }
    },
    () => undefined,
  );
}

/** A light was removed: stop streaming to it, and anything still queued for it does nothing. */
export function forget(deviceId: string) {
  bump(deviceId);
  stopStream(deviceId);
  lastError.delete(deviceId);
}

/** Re-send the current pattern after a device's settings (LED count, direction…) change. */
export function refresh(device: Device): Promise<void> {
  return replacing(
    device.id,
    async (current) => {
      lastError.delete(device.id);
      const active = store.active()[device.id];
      if (active && !store.isOff(device.id)) await playNow(active, device.id, Date.now(), current);
    },
    () => undefined,
  );
}

/** Set the controller's brightness; it applies right away and to every pattern shown after. */
export async function setBrightness(device: Device, brightness: number) {
  // Saved now, so a pattern still starting picks it up; sent once that's done.
  store.updateDevice(device.id, { brightness });
  await queued(device.id, async () => {
    const updated = store.device(device.id);
    if (!updated || store.isOff(device.id)) return;
    const active = store.active()[device.id];
    // Not showing a Lightweave pattern: just dim whatever WLED is doing.
    if (!active) return void (await setState(updated.host, { bri: toWledBri(brightness) }));
    const shown = effective(active, updated);
    const stream = streams.get(device.id);
    if (stream) stream.pattern = shown;
    else await setState(updated.host, { bri: toWledBri(shown.brightness) });
  });
}

export function playing(deviceId: string): DeviceStatus['playing'] {
  const p = store.active()[deviceId];
  if (!p || store.isOff(deviceId)) return undefined;
  const mode = streams.has(deviceId) ? 'stream' : isWledEffect(p) ? 'wled' : 'static';
  return { patternId: p.id, patternName: p.name, mode, pattern: p };
}

export function errorFor(deviceId: string) {
  return lastError.get(deviceId);
}

/**
 * Pick streamed animations back up after a restart (still and sound ones are already on WLED).
 * Every light is queued before this returns, so the scheduler's catch-up, started after, comes later and wins.
 */
export async function resume() {
  const pending: Promise<Result[]>[] = [];
  for (const [deviceId, pattern] of Object.entries(store.active())) {
    const device = store.device(deviceId);
    if (device && !isStatic(pattern) && !isWledEffect(pattern) && !store.isOff(deviceId)) pending.push(play(pattern, [device]));
  }
  await Promise.all(pending);
}
