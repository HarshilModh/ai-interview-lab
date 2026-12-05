import { useState } from "react";
import type { TreeNode } from "../api";
import { ChevronIcon, FileTypeIcon, PlusIcon, RefreshIcon } from "./Icons";

interface Props {
  tree: TreeNode[];
  activePath: string | null;
  dirty: Set<string>;
  readOnly: boolean;
  onOpen: (path: string) => void;
  onCreate: (path: string) => Promise<void>;
  onRefresh: () => void;
}

export function FileTree({ tree, activePath, dirty, readOnly, onOpen, onCreate, onRefresh }: Props) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [adding, setAdding] = useState(false);
  const [newPath, setNewPath] = useState("");
  const [error, setError] = useState<string | null>(null);

  const toggle = (p: string) =>
    setCollapsed((s) => {
      const next = new Set(s);
      if (next.has(p)) next.delete(p);
      else next.add(p);
      return next;
    });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const p = newPath.trim();
    if (!p) return;
    try {
      await onCreate(p);
      setAdding(false);
      setNewPath("");
      setError(null);
    } catch (err: any) {
      setError(err.message);
    }
  };

  const render = (nodes: TreeNode[], depth: number) =>
    nodes.map((n) =>
      n.type === "dir" ? (
        <li key={n.path}>
          <button className="tree-row dir" style={{ paddingLeft: 8 + depth * 14 }} onClick={() => toggle(n.path)}>
            <span className={`caret ${collapsed.has(n.path) ? "" : "open"}`}><ChevronIcon width={12} height={12} /></span>
            {n.name}
          </button>
          {!collapsed.has(n.path) && <ul className="tree-children">{render(n.children ?? [], depth + 1)}</ul>}
        </li>
      ) : (
        <li key={n.path}>
          <button
            className={`tree-row file ${n.path === activePath ? "active" : ""}`}
            style={{ paddingLeft: 22 + depth * 14 }}
            onClick={() => onOpen(n.path)}
            title={n.path}
          >
            <FileTypeIcon name={n.name} />
            {n.name}
            {dirty.has(n.path) && <span className="dirty-dot" aria-label="unsaved" />}
          </button>
        </li>
      ),
    );

  return (
    <nav className="filetree" aria-label="Files">
      <div className="panel-head">
        <span>Files</span>
        <span className="head-actions">
          <button className="small icon" onClick={onRefresh} title="Refresh files" aria-label="Refresh files">
            <RefreshIcon />
          </button>
          {!readOnly && (
            <button className="small" onClick={() => setAdding((a) => !a)} title="New file" aria-expanded={adding}>
              <PlusIcon width={12} height={12} /> New
            </button>
          )}
        </span>
      </div>
      {adding && (
        <form className="new-file" onSubmit={submit}>
          <input
            autoFocus
            value={newPath}
            onChange={(e) => setNewPath(e.target.value)}
            placeholder="src/utils/helper.ts"
            aria-label="New file path"
          />
          {error && <div className="field-error">{error}</div>}
        </form>
      )}
      <ul className="tree-root">{render(tree, 0)}</ul>
    </nav>
  );
}
