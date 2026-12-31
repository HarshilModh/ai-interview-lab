import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { ChallengeInfo } from "../api";
import { StackChoice } from "./StackChoice";
import { chosenVersion, groupProblems, nextIndex, stackNames } from "./stacks";

const c = (id: string, problem: string, stackName: string | null): ChallengeInfo => ({
  id, problem, stackName, title: problem === "movies" ? "Movies" : "Maze", summary: "", stack: stackName ?? "Python", mode: "bugfix", bugCount: 6, poolSize: 10,
});
const list = [c("maze", "maze", null), c("movies-spring", "movies", "Spring Boot"), c("movies", "movies", "Express"), c("movies-django", "movies", "Django")];

describe("choosing the tech stack", () => {
  const [maze, movies] = groupProblems(list);

  it("shows each problem once, with its stacks in a fixed order", () => {
    expect(groupProblems(list).map((p) => p.id)).toEqual(["maze", "movies"]);
    expect(movies.versions.map((v) => v.stackName)).toEqual(["Express", "Django", "Spring Boot"]);
    expect(maze.versions).toHaveLength(1);
  });

  it("selects the remembered stack where the problem has it, and one of its own where it does not", () => {
    expect(chosenVersion(movies, "Django").id).toBe("movies-django");
    expect(chosenVersion(maze, "Django").id).toBe("maze");
    expect(chosenVersion(movies, null).id).toBe("movies");
    expect(chosenVersion(movies, "Rails").id).toBe("movies");
  });

  it("falls back to the version the problem was first written in", () => {
    const [events] = groupProblems([c("events-express", "events", "Express"), c("events", "events", "Django")]);
    expect(chosenVersion(events, "Spring Boot").id).toBe("events");
  });

  it("moves with the arrow keys, around the ends, and leaves other keys alone", () => {
    expect([nextIndex("ArrowRight", 2, 3), nextIndex("ArrowLeft", 0, 3), nextIndex("Home", 2, 3), nextIndex("End", 0, 3)]).toEqual([0, 2, 0, 2]);
    expect(nextIndex("Tab", 0, 3)).toBeNull();
    expect(nextIndex("Enter", 0, 3)).toBeNull();
  });

  it("offers every stack once, and none where there is no choice", () => {
    expect(stackNames(groupProblems(list))).toEqual(["Express", "Django", "Spring Boot"]);
    expect(stackNames(groupProblems([c("maze", "maze", "Python"), c("a", "a", "Rails"), c("a-d", "a", "Django")]))).toEqual(["Django", "Rails"]);
    expect(stackNames([maze])).toEqual([]);
  });

  it("is a radio group with only the chosen stack in the tab order", () => {
    const html = renderToStaticMarkup(createElement(StackChoice, { names: stackNames([movies]), chosen: "Django", onChoose: () => {} }));
    expect(html).toContain('role="radiogroup"');
    expect(html).toContain('aria-label="Tech stack"');
    expect(html.match(/aria-checked="true"/g)).toHaveLength(1);
    expect(html.replace(/<svg.*?<\/svg>/g, "")).toMatch(/aria-checked="true" tabindex="0">Django</i);
    expect(html.match(/tabindex="-1"/gi)).toHaveLength(2);
  });

  it("has a logo for every stack that ships, hidden from screen readers, and only the name for another one", () => {
    const html = (names: string[]) => renderToStaticMarkup(createElement(StackChoice, { names, chosen: names[0], onChoose: () => {} }));
    const shipped = stackNames([movies]);
    expect(html(shipped).match(/<svg aria-hidden="true"/g)).toHaveLength(shipped.length);
    expect(html(["Rails"])).not.toContain("<svg");
    expect(html(["Rails"])).toContain(">Rails<");
  });
});
