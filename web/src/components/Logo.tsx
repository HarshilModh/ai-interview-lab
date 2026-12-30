/** Stem and leg, then the line that runs along the top and round the bowl, on a 64 grid. */
const MARK = {
  letter:
    "M4.5 14.1H13.3V61H4.5ZM30.74 48.26A18 18 0 0 0 40.3 44.7L54.6 61H41.4Z",
  line: "M12.9 14.1H35A8.9 8.9 0 0 0 41.29 11.49L46.06 6.73L51.86 12.53L47.09 17.29A17.1 17.1 0 0 1 35 22.3H29.5A8 8 0 1 0 34.56 24.1H35A18.9 18.9 0 0 0 43.47 22.1A16.2 16.2 0 0 1 29.5 46.5A16.2 16.2 0 0 1 13.3 30.3H12.9Z",
};
/** The same mark without the thin gaps, which would blur at small sizes. */
const SMALL_MARK = {
  letter:
    "M4.5 14.1H13.3V61H4.5ZM29.14 46.35A16.05 16.05 0 0 0 39.01 43.23L54.6 61H41.4Z",
  line: "M12.9 14.1H35A8.9 8.9 0 0 0 41.29 11.49L46.06 6.73L51.86 12.53L47.09 17.29A17.1 17.1 0 0 1 42.46 20.59A16.2 16.2 0 0 1 29.5 46.5A16.2 16.2 0 0 1 13.3 30.3H12.9ZM29.5 22.3A8 8 0 1 0 29.5 38.3A8 8 0 1 0 29.5 22.3Z",
};
const ARROWHEAD =
  "M55.75 1.75A0.9 0.9 0 0 1 56.83 2.83L53.3 17.68A0.9 0.9 0 0 1 51.79 18.11L40.47 6.8A0.9 0.9 0 0 1 40.9 5.29Z";

/**
 * The Rehearse mark: an R whose bowl is one full loop. The line runs along the
 * top, goes round once and leaves to the top right: do the run again, come out
 * better. Dark theme: the whole line is orange. Light theme: only the arrowhead
 * is, because orange beside near-black splits the letter on white;
 * components.css does the switch. The same paths are in site/index.html and in
 * both favicon.svg files.
 */
export function Logo({ size = 32, title }: { size?: number; title?: string }) {
  const mark = size <= 22 ? SMALL_MARK : MARK;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      className="logo-mark"
    >
      <path className="logo-line" d={mark.line} />
      <path className="logo-letter" d={mark.letter} />
      <path className="logo-tip" d={ARROWHEAD} />
    </svg>
  );
}

/** Logo and name together, as in the header. */
export function Wordmark({ size = 32 }: { size?: number }) {
  return (
    <span className="wordmark">
      <Logo size={size} />
      <span>Rehearse</span>
    </span>
  );
}
