/**
 * The Rehearse mark: an R whose bowl loops back with an arrowhead.
 * Stem and leg use the current text colour; the loop uses the accent.
 */
export function Logo({ size = 22, title }: { size?: number; title?: string }) {
  // Thicker strokes at small sizes so the loop does not fill in.
  const stroke = size <= 16 ? 3.2 : size <= 24 ? 2.6 : 2.4;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={stroke}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      className="logo-mark"
    >
      <path d="M6.5 20V4.5" stroke="currentColor" />
      <path d="M15.4 17.2L18.4 20.6" stroke="currentColor" />
      <path d="M6.5 4.5H12a4.75 4.75 0 0 1 0 9.5H10.2" stroke="var(--accent)" />
      <path d="M12.2 11.9L10.2 14L12.2 16.1" stroke="var(--accent)" />
    </svg>
  );
}

/** Logo and name together, as in the header. */
export function Wordmark({ size = 22 }: { size?: number }) {
  return (
    <span className="wordmark">
      <Logo size={size} />
      <span>Rehearse</span>
    </span>
  );
}
