/** Where the choice is kept. Without one, it snows until SNOWS_UNTIL and not after. */
const SNOW_KEY = "rehearse.snow";
/** Set once the note beside the switch has been shown. */
const NOTE_KEY = "rehearse.snow-note";

/** The end of 6 January 2027 in New York: snow is on by default for the first days of the year. */
export const SNOWS_UNTIL = Date.parse("2027-01-07T00:00:00-05:00");

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null; // storage blocked: use the default
  }
}

/**
 * Whether it snows when a round opens. The person's own choice always wins. Somebody who asks for
 * less motion gets no snow they did not choose. `note`: nobody chose it, so say once where to turn it off.
 */
export function firstSnow(stored: string | null, noteShown: boolean, now: number, lessMotion: boolean): { on: boolean; note: boolean } {
  if (stored === "on" || stored === "off") return { on: stored === "on", note: false };
  const on = now < SNOWS_UNTIL && !lessMotion;
  return { on, note: on && !noteShown };
}

export const snowNow = () =>
  firstSnow(read(SNOW_KEY), read(NOTE_KEY) !== null, Date.now(), window.matchMedia("(prefers-reduced-motion: reduce)").matches);

function write(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* storage blocked: it lasts for this session */
  }
}
export const rememberSnow = (on: boolean) => write(SNOW_KEY, on ? "on" : "off");
export const rememberNote = () => write(NOTE_KEY, "shown");

export interface Flake {
  x: number;
  y: number;
  /** Radius in px. Larger flakes look nearer: they fall faster and are more opaque. */
  r: number;
  /** Fall speed in px per second. */
  speed: number;
  /** Where the flake is in its sideways sway, in radians. */
  phase: number;
  alpha: number;
}

const MAX_FLAKES = 320;
/** Sideways sway in px per second. */
const SWAY = 9;

/** Flakes for an area of this size, already spread over it, so snow does not start as a falling line. */
export function makeFlakes(width: number, height: number, random: () => number = Math.random): Flake[] {
  const count = Math.min(MAX_FLAKES, Math.round((width * height) / 4000));
  return Array.from({ length: count }, () => {
    const near = random() ** 2; // most flakes are far away
    return {
      x: random() * width,
      y: random() * height,
      r: 1.1 + near * 2,
      speed: 16 + near * 34,
      phase: random() * Math.PI * 2,
      alpha: 0.35 + near * 0.65,
    };
  });
}

/** Move a flake by `dt` seconds. One that leaves the area comes back on the other side. */
export function moveFlake(f: Flake, dt: number, width: number, height: number, random: () => number = Math.random) {
  f.phase += dt * 0.9;
  f.x += Math.sin(f.phase) * SWAY * dt;
  f.y += f.speed * dt;
  if (f.y > height + f.r) {
    f.y = -f.r;
    f.x = random() * width;
  }
  if (f.x > width + f.r) f.x = -f.r;
  else if (f.x < -f.r) f.x = width + f.r;
}
