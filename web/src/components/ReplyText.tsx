import { useEffect, useState, type ReactNode } from "react";
import { colorCode, type CodePiece } from "../monaco";
import { inlinePieces, parseReply, proseBlocks, type Block } from "./chatModel";
import { CheckIcon, CopyIcon } from "./Icons";

/**
 * A REPLY, DRAWN.
 *
 * The model's text is turned into fenced code blocks and a few kinds of prose: paragraphs,
 * headings, lists, quotes and tables, with `inline code`, bold and emphasis inside them.
 * Everything is built as ordinary React elements from plain strings, so nothing the model
 * writes can ever become HTML or run, and links are shown as text. There is deliberately no "Apply"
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

/** One line of prose with its styled pieces. */
function Inline({ text, open }: { text: string; open: boolean }) {
  return (
    <>
      {inlinePieces(text, open).map((piece, k) => {
        let node: ReactNode = piece.code ? <code key={k}>{piece.text}</code> : piece.text;
        if (piece.em) node = <em key={k}>{node}</em>;
        if (piece.strong) node = <strong key={k}>{node}</strong>;
        return node;
      })}
    </>
  );
}

/** Blocks of prose, in order. `open`: the last one is still being written. */
function Prose({ blocks, open }: { blocks: Block[]; open: boolean }) {
  return (
    <>
      {blocks.map((b, i) => {
        const live = open && i === blocks.length - 1;
        switch (b.kind) {
          case "p":
            return <p key={i} className="reply-p"><Inline text={b.text} open={live} /></p>;
          case "heading":
            // Not a real heading element: the page's own outline should not change with each reply.
            return <p key={i} className="reply-h"><Inline text={b.text} open={live} /></p>;
          case "list": {
            const items = b.items.map((item, k) => (
              <li key={k}><Prose blocks={item} open={live && k === b.items.length - 1} /></li>
            ));
            return b.ordered ? <ol key={i} className="reply-list" start={b.start}>{items}</ol> : <ul key={i} className="reply-list">{items}</ul>;
          }
          case "quote":
            return <blockquote key={i} className="reply-quote"><Prose blocks={b.blocks} open={live} /></blockquote>;
          case "table":
            return (
              <div key={i} className="reply-table" tabIndex={0} role="region" aria-label="Table">
                <table>
                  <thead><tr>{b.head.map((c, k) => <th key={k} scope="col"><Inline text={c} open={false} /></th>)}</tr></thead>
                  <tbody>{b.rows.map((row, r) => <tr key={r}>{row.map((c, k) => <td key={k}><Inline text={c} open={live} /></td>)}</tr>)}</tbody>
                </table>
              </div>
            );
          case "rule":
            return <hr key={i} className="reply-rule" />;
        }
      })}
    </>
  );
}

/** The text of one stretch of a reply. `open` is true while the reply is still streaming. */
export function ReplyText({ text, open }: { text: string; open: boolean }) {
  return (
    <>
      {parseReply(text).map((seg, i, all) => {
        const live = open && i === all.length - 1;
        return seg.kind === "code"
          ? <CodeBlock key={i} lang={seg.lang} code={seg.text} open={live && !seg.closed} />
          : <Prose key={i} blocks={proseBlocks(seg.text)} open={live} />;
      })}
    </>
  );
}
