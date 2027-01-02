/** Where the choice is kept. Snow is off until the candidate turns it on. */
const SNOW_KEY = "rehearse.snow";

export function storedSnow(): boolean {
  try {
    return window.localStorage.getItem(SNOW_KEY) === "on";
  } catch {
    return false; // storage blocked: use the default
  }
}

export function rememberSnow(on: boolean) {
  try {
    window.localStorage.setItem(SNOW_KEY, on ? "on" : "off");
  } catch {
    /* storage blocked: the choice lasts for this session */
  }
}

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
