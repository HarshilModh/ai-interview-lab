import { useState } from "react";
import type { TreeNode } from "../api";
import { ChevronIcon, CloseIcon, FileTypeIcon, FolderIcon, PlusIcon, RefreshIcon, SearchIcon } from "./Icons";

interface Props {
  tree: TreeNode[];
  activePath: string | null;
  dirty: Set<string>;
  readOnly: boolean;
  onOpen: (path: string) => void;
  onCreate: (path: string) => Promise<void>;
  onRefresh: () => void;
}

/** The part of the tree whose file paths contain the query; folders stay only when a file inside matches. */
export function filterTree(nodes: TreeNode[], query: string): TreeNode[] {
  const q = query.trim().toLowerCase();
  if (!q) return nodes;
  return nodes.flatMap((n) => {
    if (n.type !== "dir") return n.path.toLowerCase().includes(q) ? [n] : [];
    const children = filterTree(n.children ?? [], q);
    return children.length > 0 ? [{ ...n, children }] : [];
  });
}

/**
 * Shows a folder that holds only another folder in one row with it, as in `java/dev/practice`.
 * Java's packages are nested so deeply that the file names would otherwise be cut off.
 */
export function joinFolders(nodes: TreeNode[]): TreeNode[] {
  return nodes.map((n) => {
    if (n.type !== "dir") return n;
    let folder = n;
    let name = n.name;
    while (folder.children?.length === 1 && folder.children[0]!.type === "dir") {
      folder = folder.children[0]!;
      name += `/${folder.name}`;
    }
    return { ...folder, name, children: joinFolders(folder.children ?? []) };
  });
}

export function FileTree({ tree, activePath, dirty, readOnly, onOpen, onCreate, onRefresh }: Props) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [adding, setAdding] = useState(false);
  const [newPath, setNewPath] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const filtering = query.trim() !== "";
  const shown = joinFolders(filterTree(tree, query));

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
          <button className="tree-row dir" style={{ paddingLeft: 8 + depth * 14 }} onClick={() => toggle(n.path)} title={n.path}>
            <span className={`caret ${collapsed.has(n.path) && !filtering ? "" : "open"}`}><ChevronIcon width={10} height={10} /></span>
            <FolderIcon className="ft" />
            <span className="tree-name">{n.name}</span>
          </button>
          {(filtering || !collapsed.has(n.path)) && <ul className="tree-children">{render(n.children ?? [], depth + 1)}</ul>}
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
            <span className="tree-name">{n.name}</span>
            {dirty.has(n.path) && <span className="dirty-dot" aria-label="unsaved" />}
          </button>
        </li>
      ),
    );

  return (
    <nav className="filetree" aria-label="Files" data-tour="files">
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
      <div className="tree-find">
        <SearchIcon width={13} height={13} />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === "Escape" && setQuery("")}
          placeholder="Find a file"
          aria-label="Find a file"
          spellCheck={false}
        />
        {filtering && (
          <button onClick={() => setQuery("")} aria-label="Clear the search">
            <CloseIcon width={11} height={11} />
          </button>
        )}
      </div>
      {filtering && shown.length === 0 && <p className="tree-none" role="status">No file matches.</p>}
      <ul className="tree-root">{render(shown, 0)}</ul>
    </nav>
  );
}
