import { describe, expect, it } from "vitest";
import type { TreeNode } from "../api";
import { filterTree, joinFolders } from "./FileTree";

const file = (path: string): TreeNode => ({ name: path.split("/").pop()!, path, type: "file" });
const dir = (path: string, ...children: TreeNode[]): TreeNode => ({ name: path.split("/").pop()!, path, type: "dir", children });
const rows = (nodes: TreeNode[], depth = 0): string[] =>
  nodes.flatMap((n) => [`${"  ".repeat(depth)}${n.name}`, ...rows(n.children ?? [], depth + 1)]);

const java = [
  dir("src",
    dir("src/main",
      dir("src/main/java", dir("src/main/java/dev", dir("src/main/java/dev/practice",
        dir("src/main/java/dev/practice/web", file("src/main/java/dev/practice/web/ListController.java")),
        file("src/main/java/dev/practice/Application.java")))),
      dir("src/main/resources", file("src/main/resources/data.sql")))),
  file("pom.xml"),
];

describe("joinFolders", () => {
  it("shows a folder that holds only a folder in one row with it", () => {
    expect(rows(joinFolders(java))).toEqual([
      "src/main",
      "  java/dev/practice",
      "    web",
      "      ListController.java",
      "    Application.java",
      "  resources",
      "    data.sql",
      "pom.xml",
    ]);
  });

  it("the row stands for the innermost folder, so its path is still unique", () => {
    expect(joinFolders(java)[0]!.path).toBe("src/main");
  });

  it("leaves a folder with one file, an empty folder and a mixed folder alone", () => {
    const tree = [dir("a", file("a/one.ts")), dir("b"), dir("c", dir("c/d", file("c/d/x.ts")), file("c/y.ts"))];
    expect(joinFolders(tree)).toEqual(tree);
  });

  it("joins what a search leaves over", () => {
    expect(rows(joinFolders(filterTree(java, "listcontroller")))).toEqual(["src/main/java/dev/practice/web", "  ListController.java"]);
  });
});
