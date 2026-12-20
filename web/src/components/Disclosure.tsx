/**
 * What leaves this machine when the assistant is on. Shown wherever the assistant is
 * offered (the challenge picker and the settings screen), worded the same in both.
 */
export function Disclosure({ provider = "Google Gemini" }: { provider?: string | string[] }) {
  // Several providers: the attempt can use any of them, one per prompt.
  const names = Array.isArray(provider) ? provider : [provider];
  const to = names.length > 1 ? `${names.join(" or ")}, whichever answers the prompt` : names[0];
  return (
    <p className="disclosure">
      With the assistant on, your prompts, any file content or test output you attach, and the files the assistant reads are sent to {to}.
      Asking for a written narrative of a report also sends its scores and a summary of that session's log. Nothing else leaves this machine.
    </p>
  );
}
