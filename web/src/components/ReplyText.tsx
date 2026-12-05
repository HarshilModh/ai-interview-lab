import { useEffect, useState } from "react";
import { colorCode, type CodePiece } from "../monaco";
import { inlinePieces, paragraphs, parseReply } from "./chatModel";
import { CheckIcon, CopyIcon } from "./Icons";

/**
 * A REPLY, DRAWN.
 *
 * The model's text is turned into three things only: paragraphs, `inline code` and fenced
 * code blocks. Everything is built as ordinary React elements from plain strings, so
 * nothing the model writes can ever become HTML or run. There is deliberately no "Apply"
 * control: a code block can be copied, never written into a file for the candidate.
 */

/** One fenced code block: its language label, a Copy button and the code, coloured by Monaco. */
function CodeBlock({ lang, code, open }: { lang: string | null; code: string; open: boolean }) {
  const [lines, setLines] = useState<CodePiece[][] | null>(null);
  const [copy, setCopy] = useState<"idle" | "copied" | "failed">("idle");

  // Colour the block once it is complete. While it is still streaming (no closing fence yet)
  // it stays plain, so Monaco is not asked to tokenize on every word that arrives.
  useEffect(() => {
    if (open) return;
    let stale = false;
    colorCode(code, lang).then(
      (l) => !stale && setLines(l),
      () => !stale && setLines(null), // colouring is decoration: on any failure the block stays plain
    );
    return () => {
      stale = true;
    };
  }, [code, lang, open]);

  // "Copied" goes away by itself, so the button is ready for the next copy.
  useEffect(() => {
    if (copy === "idle") return;
    const t = setTimeout(() => setCopy("idle"), 1600);
    return () => clearTimeout(t);
  }, [copy]);

  const doCopy = () =>
    navigator.clipboard.writeText(code).then(
      () => setCopy("copied"),
      () => setCopy("failed"),
    );

  return (
    <figure className="codeblock">
      <figcaption>
        <span className="codeblock-lang">{lang ?? "code"}</span>
        <button type="button" className="small codeblock-copy" onClick={doCopy} disabled={open} aria-label={`Copy ${lang ?? "code"} block`}>
          {copy === "copied" ? <CheckIcon width={12} height={12} /> : <CopyIcon width={12} height={12} />}
          <span aria-live="polite">{copy === "copied" ? "Copied" : copy === "failed" ? "Copy failed" : "Copy"}</span>
        </button>
      </figcaption>
      <pre tabIndex={0}>
        <code>
          {lines
            ? lines.map((pieces, i) => (
                <span key={i} className="codeline">
                  {pieces.map((p, k) => (p.kind ? <span key={k} className={`tok-${p.kind}`}>{p.text}</span> : p.text))}
                  {"\n"}
                </span>
              ))
            : code}
        </code>
      </pre>
    </figure>
  );
}

/** The text of one stretch of a reply. `open` is true while the reply is still streaming. */
export function ReplyText({ text, open }: { text: string; open: boolean }) {
  return (
    <>
      {parseReply(text).map((seg, i, all) =>
        seg.kind === "code" ? (
          <CodeBlock key={i} lang={seg.lang} code={seg.text} open={open && i === all.length - 1 && !seg.closed} />
        ) : (
          paragraphs(seg.text).map((para, j) => (
            <p key={`${i}-${j}`} className="reply-p">
              {inlinePieces(para).map((piece, k) => (piece.code ? <code key={k}>{piece.text}</code> : piece.text))}
            </p>
          ))
        ),
      )}
    </>
  );
}
