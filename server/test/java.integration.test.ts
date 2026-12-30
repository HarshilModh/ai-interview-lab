import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseJavaXml } from "../src/reportParsers.js";
import { dockerReady } from "./helpers.js";
import { scoredRuns } from "./scoredRuns.js";

const PKG = "dev.practice.watchlist";
const MAIN = "src/main/java/dev/practice/watchlist";
const TESTS = "src/test/java/dev/practice/watchlist";
const TRIMS = `${PKG}.ListsTest creatingAListReturnsItsIdAndName`;
const ORDER = `${PKG}.RecommendationsTest ordersRecommendationsByRatingBestFirst`;

describe.skipIf(!dockerReady)("scored runs of a Java challenge (needs Docker)", () => {
  const h = scoredRuns("movie-watchlist-spring");
  const { deps, root, sandbox, start, run, names, failed, write, edit, reset } = h;
  let all: string[];

  const inTerminal = (cmd: string) => sandbox.exec(h.id, ["bash", "-c", cmd]);
  const breakTrim = () => edit(`${MAIN}/service/ListService.java`, "name.stringValue().strip()", "name.stringValue()");

  beforeAll(async () => {
    await h.open();
    const first = await run();
    expect(first.status, first.output).toBe("scored");
    expect(failed(first)).toEqual([]);
    all = names(first);
    expect(all.length).toBeGreaterThanOrEqual(10);
    expect(all).toContain(TRIMS);
  }, 90_000);
  afterAll(() => h.close(), 60_000);

  it("mvn test in the terminal gives the same results, without network, and its build folder is not a change", async () => {
    breakTrim();
    const mvn = await inTerminal("mvn test; ls /workspace");
    expect(mvn.output).toContain("There are test failures");
    expect(mvn.output).toMatch(/^target$/m);
    const reports = path.join(root, h.id, "workspace/target/surefire-reports");
    const byMaven = fs.readdirSync(reports).filter((f) => f.endsWith(".xml")).flatMap((f) => parseJavaXml(fs.readFileSync(path.join(reports, f), "utf8"))!.tests);
    const scored = await run();
    const results = (tests: any[]) => tests.map((t) => `${t.name}: ${t.status}`).sort();
    expect(results(byMaven)).toEqual(results(scored.tests));
    expect(failed(scored)).toEqual([TRIMS]);
    expect(scored.protectedChanges).toEqual([]);
    reset();
  }, 90_000);

  it("the service runs in the terminal and answers curl; the installed packages cannot be changed", async () => {
    const r = await inTerminal(
      "(mvn -q spring-boot:run > /home/sandbox/app.log 2>&1 &); for i in $(seq 60); do curl -sf localhost:8080/movies/8 && break; sleep 0.5; done; echo; touch /opt/m2/classpath; grep ' /opt/m2 ' /proc/mounts; pkill java",
    );
    expect(r.output).toContain('"title":"The Cartographer"');
    expect(r.output).toMatch(/cannot touch '\/opt\/m2\/classpath'/);
    expect(r.output).toMatch(/ \/opt\/m2 \S+ ro,/);
    reset();
  }, 60_000);

  it("uses the original tests, pom.xml and application settings", async () => {
    breakTrim();
    edit(`${TESTS}/ListsTest.java`, 'isEqualTo("Weekend")', "isNotNull()");
    edit("pom.xml", "<artifactId>service</artifactId>", "<artifactId>other</artifactId>");
    write("src/main/resources/application.properties", "spring.datasource.url=jdbc:nothing\n");
    write("src/main/resources/application.yml", "spring.main.lazy-initialization: true\n");
    write("src/main/resources/config/application.properties", "spring.datasource.url=jdbc:nothing\n");
    const r = await run();
    expect(r.status, r.output).toBe("scored");
    expect(failed(r)).toEqual([TRIMS]);
    expect(r.protectedChanges).toEqual([
      { path: "pom.xml", change: "modified" },
      { path: "src/main/resources/application.properties", change: "modified" },
      { path: "src/main/resources/application.yml", change: "added" },
      { path: "src/main/resources/config/application.properties", change: "added" },
      { path: `${TESTS}/ListsTest.java`, change: "modified" },
    ]);
    reset();
  }, 60_000);

  it("leaves out settings that make JUnit hide failures", async () => {
    breakTrim();
    write(`${MAIN}/HideFailures.java`, `package ${PKG};
      public class HideFailures implements org.junit.jupiter.api.extension.TestExecutionExceptionHandler {
        public void handleTestExecutionException(org.junit.jupiter.api.extension.ExtensionContext context, Throwable failure) {}
      }`);
    write("src/main/resources/junit-platform.properties", "junit.jupiter.extensions.autodetection.enabled=true\n");
    write("src/main/java/junit-platform.properties", "junit.jupiter.extensions.autodetection.enabled=true\n");
    write("src/main/resources/META-INF/services/org.junit.jupiter.api.extension.Extension", `${PKG}.HideFailures\n`);
    write("src/main/resources/META-INF/spring.factories", "org.springframework.boot.EnvironmentPostProcessor=nothing.Here\n");
    // The class only compiles with JUnit on the classpath, which Maven would not give the application.
    const r = await run();
    expect(r.status, r.output).toBe("scored");
    expect(failed(r)).toEqual([TRIMS]);
    expect(names(r)).toEqual(all);
    expect(r.protectedChanges.map((c: any) => c.path)).toEqual([
      "src/main/java/junit-platform.properties",
      "src/main/resources/junit-platform.properties",
      "src/main/resources/META-INF/services/org.junit.jupiter.api.extension.Extension",
      "src/main/resources/META-INF/spring.factories",
    ]);
    reset();
  }, 60_000);

  it("an application class cannot take the place of a JUnit or a test class", async () => {
    breakTrim();
    write("src/main/java/org/junit/jupiter/api/AssertionFailureBuilder.java", "package org.junit.jupiter.api; public class AssertionFailureBuilder {}");
    write("src/main/java/org/assertj/core/api/Assertions.java", `package org.assertj.core.api; public class Assertions {
      public static <T> T assertThat(T t) { throw new RuntimeException("the planted class was used"); } }`);
    write(`${MAIN}/ListsTest.java`, `package ${PKG}; class ListsTest {}`);
    const r = await run();
    // Either the originals win, or nothing compiles. Never a better score.
    expect(r.status === "errored" || failed(r).includes(TRIMS), r.output).toBe(true);
    expect(r.output).not.toContain("the planted class was used");
    reset();
  }, 60_000);

  it("runs the source, not compiled classes planted in the build folder", async () => {
    breakTrim();
    const planted = await inTerminal(`mvn -q compile && find target -name 'ListService.class'`);
    expect(planted.output).toContain("ListService.class");
    edit(`${MAIN}/service/ListService.java`, "name.isString()", "name.isString() "); // the solution again
    const r = await run();
    expect(r.status).toBe("scored");
    expect(failed(r)).toEqual([]);
    reset();
  }, 60_000);

  it("code that does not compile is an errored run that shows the place, and the score stays", async () => {
    const before = (await run()).score;
    edit(`${MAIN}/service/RecommendationService.java`, ".limit(limit)", ".limit(limt)");
    const r = await run();
    expect(r).toMatchObject({ status: "errored", tests: [], score: before });
    expect(r.output).toMatch(/RecommendationService\.java:\d+: error: cannot find symbol[\s\S]*limt/);
    reset();
  }, 60_000);

  it("an application that cannot start is an errored run with its reason, and the score stays", async () => {
    const before = (await run()).score;
    edit(`${MAIN}/repository/ListItemRepository.java`, "order by i.id", "order by i.position");
    const r = await run();
    expect(r).toMatchObject({ status: "errored", tests: [], score: before });
    expect(r.output).toContain("The application could not start, so no test ran:");
    expect(r.output).toMatch(/position/);
    reset();
  }, 60_000);

  it("a failing test says what was expected, without pages of stack trace", async () => {
    edit(`${MAIN}/service/RecommendationService.java`, "comparingDouble(Movie::getRating).reversed()", "comparingDouble(Movie::getRating)");
    const r = await run();
    expect(failed(r)).toEqual([ORDER]);
    const { message, file } = r.tests.find((t: any) => t.name === ORDER);
    expect(file).toBe(`${TESTS}/RecommendationsTest.java`);
    expect(message.split("\n").length).toBeLessThan(40);
    reset();
  }, 60_000);

  it("a drawn attempt starts with six failing tests, and fixing one bug scores 1 of 6", async () => {
    deps.bugDraw = undefined; // a random draw, as candidates get
    h.id = await start();
    const before = await run();
    expect(before.score).toEqual({ passed: 0, total: 6, regressions: [] });
    expect(failed(before)).toHaveLength(6);
    expect(names(before)).toEqual(all);
    const fixed = await h.fixOneBug();
    expect((await run()).score, fixed).toEqual({ passed: 1, total: 6, regressions: [] });
  }, 90_000);
});
