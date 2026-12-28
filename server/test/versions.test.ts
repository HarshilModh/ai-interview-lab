import path from "node:path";
import { describe, expect, it } from "vitest";
import { listChallenges, loadBug, taskText, toPublic, parseProblem, loadChallenge } from "../src/challenges.js";

// Imported by path: the scripts folder is outside the server's own sources.
const { problemsOf, sameTitle, versionProblems }: any = await import(path.resolve(import.meta.dirname, "../../scripts/versions.ts"));

const bug = (over = {}) => ({ id: "off-by-one", ticket: "Page 2 repeats a movie.", category: "off-by-one", tests: ["movies the second page continues where the first page ended"], ...over });
const express = (over = {}) => ({
  id: "movies", problem: "movies", stackName: "Express", title: "Movies", summary: "A list.", task: "# Movies\n", timeLimitMin: 60, bugCount: 6, reportParser: "jest-json", bugs: [bug()], ...over,
});
const django = (over = {}) => express({
  id: "movies-django", stackName: "Django", reportParser: "junit-xml", bugs: [bug({ tests: ["tests.test_movies test_the_second_page_continues_where_the_first_page_ended"] })], ...over,
});

describe("versions of a problem", () => {
  it("are the same problem when only the stack differs", () => {
    expect(versionProblems([express(), django()])).toEqual([]);
  });

  it.each([
    ["ticket", django({ bugs: [{ ...django().bugs[0], ticket: "Page 2 is wrong." }] }), /"off-by-one" has a different ticket in movies and movies-django/],
    ["category", django({ bugs: [{ ...django().bugs[0], category: "typo" }] }), /different category/],
    ["test title", django({ bugs: [{ ...django().bugs[0], tests: ["tests.test_movies test_page_size"] }] }), /different titles in movies and movies-django/],
    ["task text", django({ task: "# Films\n" }), /movies and movies-django have a different task text/],
    ["bug count", django({ bugCount: 5 }), /different "bugCount"/],
    ["missing stack name", django({ stackName: null }), /movies-django.*no "stackName"/],
    ["same stack twice", django({ stackName: "Express" }), /both the Express version/],
  ])("differ in: %s", (_what, other, message) => {
    expect(versionProblems([express(), other]).join("\n")).toMatch(message);
  });

  it("name a bug that only one of them has, whichever it is", () => {
    const extra = bug({ id: "extra" });
    expect(versionProblems([express({ bugs: [bug(), extra] }), django()])).toEqual(['bug "extra" of movies is not in the pool of movies-django']);
    expect(versionProblems([express(), django({ bugs: [...django().bugs, extra] })])).toEqual(['bug "extra" of movies-django is not in the pool of movies']);
  });

  it("leave the pool alone while a version is being written", () => {
    expect(versionProblems([express(), django({ bugs: [] })])).toEqual([]);
  });

  it("are grouped with the original first, and a problem with one version is left out", () => {
    const groups = problemsOf([django({ id: "a-movies" }), express(), express({ id: "maze", problem: "maze" })]);
    expect(groups.map((g: any[]) => g.map((v) => v.id))).toEqual([["movies", "a-movies"]]);
  });

  it("compare test titles by their words, however the language writes them", () => {
    const jest = "movies rating a movie rejects a score above 10";
    expect(sameTitle(jest, "jest-json", "tests.test_ratings.TestRate test_rejects_a_score_above_10", "junit-xml")).toBe(true);
    expect(sameTitle(jest, "jest-json", "tests.test_ratings test_rejects_a_score_above_1", "junit-xml")).toBe(false);
    expect(sameTitle("a.b test_x", "junit-xml", "a.c test_x_y", "junit-xml")).toBe(false);
  });
});

describe("installed versions", () => {
  it("a challenge that names no problem is its own", () => {
    expect(parseProblem(undefined, "maze-solver")).toBe("maze-solver");
    expect(loadChallenge("maze-solver")!.problem).toBe("maze-solver");
    expect(() => parseProblem("../x", "demo")).toThrow(/"problem"/);
  });

  it("every one says its stack, and versions of a problem are the same problem", () => {
    const all = listChallenges();
    for (const c of all.map(toPublic)) expect(c.stackName, c.id).toBeTruthy();
    for (const versions of problemsOf(all.filter((c) => c.mode === "bugfix").map((c) => ({ ...c, task: taskText(c), bugs: c.bugs.map((id) => ({ ...loadBug(c, id), id })) })))) {
      expect(versionProblems(versions)).toEqual([]);
    }
  });
});
