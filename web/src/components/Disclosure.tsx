/**
 * What leaves this machine when the assistant is on. Shown wherever the assistant is
 * offered (the challenge picker and the settings screen), worded the same in both.
 */
export function Disclosure({ provider = "Google Gemini" }: { provider?: string }) {
  return (
    <p className="disclosure">
      With the assistant on, your prompts, any file content or test output you attach, and the files the assistant reads are sent to {provider}.
      Nothing else leaves this machine.
    </p>
  );
}
