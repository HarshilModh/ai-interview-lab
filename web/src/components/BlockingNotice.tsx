import type { Health } from "../api";

export function BlockingNotice({ health, error }: { health: Health | null; error: string | null }) {
  const title = error ? "Cannot reach the server" : !health?.engine ? "Start Docker" : "Finish setup";
  const body = error ?? health?.action ?? "";
  return (
    <div className="blocking" role="alertdialog" aria-label={title}>
      <div className="blocking-card">
        <h2>{title}</h2>
        <p>{body}</p>
        <p className="muted">
          Your code only ever runs inside a sandbox. Nothing can be started or tested until this is fixed; this page
          checks again every few seconds.
        </p>
      </div>
    </div>
  );
}
