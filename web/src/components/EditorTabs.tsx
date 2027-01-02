import Editor, { type OnMount } from "@monaco-editor/react";
import { ChevronIcon, CloseIcon, FileIcon, FileTypeIcon } from "./Icons";
import { useEffect, useRef } from "react";
import { languageFor } from "../monaco";
import type { ThemeName } from "../theme/tokens";

export interface Buffer {
  saved: string;
  current: string;
  /** Version of the file on disk that `saved` came from. */
  version: string | null;
  /** The file changed on disk while this tab had unsaved edits. */
  changedOnDisk?: boolean;
}

interface Props {
  attemptId: string;
  tabs: string[];
  activePath: string | null;
  buffers: Record<string, Buffer>;
  readOnly: boolean;
  onSelect: (path: string) => void;
  onClose: (path: string) => void;
  onChange: (path: string, value: string) => void;
  onSave: () => void;
  /** A paste into the editor: the file and the pasted text (taken from the pasted range). */
  onPaste: (path: string, text: string) => void;
  /** The selected text, or "" when nothing is selected (the chat shows and sends it in current-file mode). */
  onSelection: (text: string) => void;
  theme: ThemeName;
}

export function EditorTabs({ attemptId, tabs, activePath, buffers, readOnly, onSelect, onClose, onChange, onSave, onPaste, onSelection, theme }: Props) {
  // The editor command is registered once; keep it pointing at the latest handler.
  const saveRef = useRef(onSave);
  useEffect(() => {
    saveRef.current = onSave;
  }, [onSave]);

  // One editor instance serves every tab, so the paste hook needs the current path.
  const pasteRef = useRef({ onPaste, activePath });
  useEffect(() => {
    pasteRef.current = { onPaste, activePath };
  }, [onPaste, activePath]);

  const selectionRef = useRef(onSelection);
  useEffect(() => {
    selectionRef.current = onSelection;
  }, [onSelection]);

  const onMount: OnMount = (editor, monaco) => {
    // Tell the chat what is selected, and clear it when another file's model takes over.
    editor.onDidChangeCursorSelection(() => {
      const sel = editor.getSelection();
      selectionRef.current(sel && !sel.isEmpty() ? (editor.getModel()?.getValueInRange(sel) ?? "") : "");
    });
    editor.onDidChangeModel(() => selectionRef.current(""));
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => saveRef.current());
    editor.onDidPaste((e) => {
      const { onPaste: report, activePath: path } = pasteRef.current;
      const text = editor.getModel()?.getValueInRange(e.range) ?? "";
      if (path && text) report(path, text);
    });
  };

  const active = activePath ? buffers[activePath] : undefined;

  return (
    <section className="editor" data-tour="editor">
      <div className="tabs" role="tablist">
        {tabs.map((p) => {
          const b = buffers[p];
          const dirty = b && b.current !== b.saved;
          return (
            <div key={p} role="tab" aria-selected={p === activePath} className={`tab ${p === activePath ? "active" : ""}`} title={p}>
              <button className="tab-name" onClick={() => onSelect(p)}>
                <FileTypeIcon name={p} />
                {p.split("/").pop()}
                {dirty && <span className="dirty-dot" aria-label="unsaved changes" />}
                {b?.changedOnDisk && (
                  <span className="badge warn" title="This file changed on disk since you opened it. Saving will ask what to do.">
                    changed on disk
                  </span>
                )}
              </button>
              <button className="tab-close" aria-label={`Close ${p}`} onClick={() => onClose(p)}>
                <CloseIcon />
              </button>
            </div>
          );
        })}
      </div>
      {activePath && active && (
        <div className="crumbs" aria-hidden="true">
          {activePath.split("/").map((part, i) => (
            <span key={i}>
              {i > 0 && <ChevronIcon width={9} height={9} />}
              {part}
            </span>
          ))}
        </div>
      )}
      <div className="editor-body">
        {activePath && active ? (
          <Editor
            // One model per file (keyed by path) keeps undo history and unsaved edits per tab.
            path={`${attemptId}/${activePath}`}
            defaultLanguage={languageFor(activePath)}
            defaultValue={active.current}
            theme={`rehearse-${theme}`}
            onMount={onMount}
            onChange={(v) => onChange(activePath, v ?? "")}
            options={{
              readOnly,
              minimap: { enabled: false },
              fontSize: 13,
              fontFamily: '"Geist Mono Variable", ui-monospace, Menlo, monospace',
              lineHeight: 20,
              renderLineHighlight: "line",
              // Finish after VS Code, Zed and Cursor: breathing room at the top,
              // a smooth caret, slim overlay scrollbars and a quiet gutter.
              padding: { top: 12, bottom: 12 },
              cursorBlinking: "smooth",
              cursorSmoothCaretAnimation: "on",
              smoothScrolling: true,
              scrollbar: { verticalScrollbarSize: 8, horizontalScrollbarSize: 8, useShadows: false },
              overviewRulerBorder: false,
              hideCursorInOverviewRuler: true,
              lineNumbersMinChars: 3,
              glyphMargin: false,
              lineDecorationsWidth: 12,
              bracketPairColorization: { enabled: true },
              guides: { bracketPairs: "active", indentation: true },
              scrollBeyondLastLine: false,
              automaticLayout: true,
              tabSize: 2,
            }}
          />
        ) : (
          <div className="empty-editor">
            <FileIcon />
            <p>Open a file from the tree to start.</p>
            <ul>
              <li>
                <kbd>{/Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl"}</kbd> <kbd>S</kbd> saves the open file
              </li>
              <li>Run tests scores your work; the terminal runs anything else</li>
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}
