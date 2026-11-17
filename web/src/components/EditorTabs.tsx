import Editor, { type OnMount } from "@monaco-editor/react";
import { CloseIcon, FileIcon } from "./Icons";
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
  onPaste: (path: string, chars: number, lines: number) => void;
  theme: ThemeName;
}

export function EditorTabs({ attemptId, tabs, activePath, buffers, readOnly, onSelect, onClose, onChange, onSave, onPaste, theme }: Props) {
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

  const onMount: OnMount = (editor, monaco) => {
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => saveRef.current());
    editor.onDidPaste((e) => {
      const { onPaste: report, activePath: path } = pasteRef.current;
      const text = editor.getModel()?.getValueInRange(e.range) ?? "";
      if (path && text) report(path, text.length, text.split("\n").length);
    });
  };

  const active = activePath ? buffers[activePath] : undefined;

  return (
    <section className="editor">
      <div className="tabs" role="tablist">
        {tabs.map((p) => {
          const b = buffers[p];
          const dirty = b && b.current !== b.saved;
          return (
            <div key={p} role="tab" aria-selected={p === activePath} className={`tab ${p === activePath ? "active" : ""}`} title={p}>
              <button className="tab-name" onClick={() => onSelect(p)}>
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
