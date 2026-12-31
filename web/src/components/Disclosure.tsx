import type { AssistantSettings } from "../api";

/**
 * What is sent to the AI provider when the assistant is on. In hosted mode (`kept` is "account") the
 * round itself is not on this machine, so the last sentence differs. Shown wherever the assistant is
 * offered (the challenge picker and the settings screen), worded the same in both.
 */
export function Disclosure({ provider = "Google Gemini", kept }: { provider?: string | string[]; kept: AssistantSettings["keysKept"] }) {
  // Several providers: the attempt can use any of them, one per prompt.
  const names = Array.isArray(provider) ? provider : [provider];
  const to = names.length > 1 ? `${names.join(" or ")}, whichever answers the prompt` : names[0];
  return (
    <p className="disclosure">
      With the assistant on, your prompts, any file content or test output you attach, and the files the assistant reads are sent to {to}.
      Asking for a written narrative of a report also sends its scores and a summary of that session's log. {kept === "account" ? "Nothing else is sent there." : "Nothing else leaves this machine."}
    </p>
  );
}
