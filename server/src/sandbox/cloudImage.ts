import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Template } from "e2b";
import { config } from "../config.js";
import type { Packages } from "./Sandbox.js";

// ======================================================================
// THE CLOUD IMAGES
// ======================================================================
//
// What a cloud sandbox starts from: the tools of sandbox/Dockerfile plus one set of packages.
// The Dockerfile itself cannot be used, because the cloud service refuses one with two stages.
// A test checks that both name the same versions.
//
// `npm run setup:hosted` builds them, and the server starts sandboxes from them. An image's name
// says what is in it, so changed tools or packages give a new name and are never mixed up.

export const TOOLS = {
  base: "node:22-bookworm-slim",
  apt: ["git", "ca-certificates", "curl", "procps", "python3", "python3-venv", "make", "g++"],
  java: {
    version: "21.0.12.1+1",
    url: "https://github.com/adoptium/temurin21-binaries/releases/download/jdk-21.0.12.1%2B1/OpenJDK21U-jdk_x64_linux_hotspot_21.0.12.1_1.tar.gz",
    sha256: "ce79869e1307ed8ee1e2baa86a412b1eb5b75d10a01006d788a6f968bcfaee94",
  },
  maven: {
    version: "3.9.16",
    url: "https://archive.apache.org/dist/maven/maven-3/3.9.16/binaries/apache-maven-3.9.16-bin.tar.gz",
    sha512: "831a8591fe20c8243b1dbe7d71e3244f31d1665b0804b2e825e38cbbe5ce0cafb8338851f90780735568773e0a6cd07bbec107cda0b896b008b861075358b6f6",
  },
};
/** The same as the container's limits. */
export const MACHINE = { cpuCount: 2, memoryMB: 2048 };

/** The environment of everything that runs in a sandbox. PATH is set again for login shells, by cloud-profile.sh. */
export const CANDIDATE_ENV: Record<string, string> = {
  HOME: "/home/sandbox",
  NPM_CONFIG_UPDATE_NOTIFIER: "false",
  NPM_CONFIG_FUND: "false",
  CI: "true",
  PYTHONDONTWRITEBYTECODE: "1",
  PYTHONUNBUFFERED: "1",
  PIP_DISABLE_PIP_VERSION_CHECK: "1",
  PATH: "/opt/venv/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
  JAVA_HOME: "/opt/java",
  MAVEN_ARGS: "-B -o -Dmaven.repo.local=/home/sandbox/.m2/repository -Dmaven.repo.local.tail=/opt/m2/repository",
};

/** Files of sandbox/ that go into every image. All belong to root. */
const FILES: { name: string; to: string; mode: number }[] = [
  { name: "bashrc", to: "/etc/lab/bashrc", mode: 0o644 },
  { name: "lab-files.mjs", to: "/etc/lab/lab-files.mjs", mode: 0o644 },
  { name: "cloud-profile.sh", to: "/etc/profile.d/zz-lab.sh", mode: 0o644 },
  { name: "lab-java-test", to: "/usr/local/bin/lab-java-test", mode: 0o755 },
  { name: "cloud-start.sh", to: "/etc/lab/start.sh", mode: 0o700 },
];

const TOOL_STEPS = [
  `apt-get update && apt-get install -y --no-install-recommends ${TOOLS.apt.join(" ")} && rm -rf /var/lib/apt/lists/*`,
  [
    "set -e",
    `curl -fsSL '${TOOLS.java.url}' -o /tmp/java.tgz && echo '${TOOLS.java.sha256}  /tmp/java.tgz' | sha256sum -c -`,
    `curl -fsSL '${TOOLS.maven.url}' -o /tmp/maven.tgz && echo '${TOOLS.maven.sha512}  /tmp/maven.tgz' | sha512sum -c -`,
    "mkdir -p /opt/java /opt/maven",
    "tar xzf /tmp/java.tgz -C /opt/java --strip-components=1 && tar xzf /tmp/maven.tgz -C /opt/maven --strip-components=1",
    "ln -s /opt/java/bin/java /opt/java/bin/javac /opt/java/bin/jar /opt/java/bin/jshell /opt/maven/bin/mvn /usr/local/bin/",
    "rm /tmp/java.tgz /tmp/maven.tgz",
  ].join("\n"),
  // The home folder starts empty, as in the container. /var/lib/lab is where the server's uploads
  // arrive: the candidate may read there, but not put a link in the way.
  "useradd -M -d /home/sandbox -s /bin/bash sandbox && mkdir -p /home/sandbox /workspace /out /etc/lab /var/lib/lab /deps && chown sandbox:sandbox /home/sandbox /workspace /out",
];

/** Setup installs a node challenge's packages here; its programs look for them in the workspace. */
const AFTER_INSTALL: Partial<Record<Packages["runtime"], string>> = { node: "mv /deps/node_modules /workspace/node_modules" };

/** Changes with the tools, whatever the packages are. */
const toolsHash = (sandboxDir: string) => {
  const h = createHash("sha256").update(JSON.stringify([TOOLS.base, TOOL_STEPS, FILES, AFTER_INSTALL, MACHINE]));
  for (const f of FILES) h.update(fs.readFileSync(path.join(sandboxDir, f.name)));
  return h.digest("hex").slice(0, 8);
};

export const imageName = (p: Pick<Packages, "runtime" | "hash">, sandboxDir = config.sandboxDir) =>
  `rehearse-${p.runtime}-${p.hash}-${toolsHash(sandboxDir)}`;

export interface ImagePlan {
  name: string;
  runtime: Packages["runtime"];
  /** The files that decide the packages, as absolute paths. */
  packageFiles: string[];
  /** Installs them as root, with network, from /deps. */
  install: string;
}

/** Copy what the build needs into an empty folder. Nothing else is there, so nothing else can be sent. */
export function prepareContext(plan: ImagePlan, dir: string, sandboxDir = config.sandboxDir): void {
  for (const f of FILES) fs.copyFileSync(path.join(sandboxDir, f.name), path.join(dir, f.name));
  fs.mkdirSync(path.join(dir, "packages"));
  for (const f of plan.packageFiles) fs.copyFileSync(f, path.join(dir, "packages", path.basename(f)));
}

/** The image as E2B's library wants it described. */
export function describeImage(create: typeof Template, plan: ImagePlan, contextDir: string) {
  let t = create({ fileContextPath: contextDir }).fromImage(TOOLS.base).setUser("root");
  for (const step of TOOL_STEPS) t = t.runCmd(step);
  t = t.copy("packages/", "/deps/", { user: "root" });
  // In a file, because the steps are several lines. HOME: some installers write there.
  t = t.runCmd(`cat > /tmp/install.sh <<'END'\nexport JAVA_HOME=/opt/java HOME=/root\n${plan.install}\nEND\nbash -e /tmp/install.sh`);
  const after = AFTER_INSTALL[plan.runtime];
  if (after) t = t.runCmd(after);
  t = t.runCmd("rm -rf /deps /tmp/install.sh /tmp/app /root/.npm /root/.cache");
  // Last, so a change to them does not install everything again.
  for (const f of FILES) t = t.copy(f.name, f.to, { user: "root", mode: f.mode });
  return t.setWorkdir("/workspace").setStartCmd("bash /etc/lab/start.sh", "test -f /run/lab-ready");
}

/**
 * Tries to become root, or to change what belongs to root, as the candidate. Prints a line for each
 * way that works, and nothing in a sound image. The cloud service may change how it finishes an
 * image at any time, so setup runs this in every image it builds.
 */
export const ROOT_CHECK = `
for u in root user; do
  if echo | timeout 5 su "$u" -c id >/dev/null 2>&1; then echo "su $u without a password"; fi
done
if sudo -n id >/dev/null 2>&1; then echo "sudo without a password"; fi
find / -xdev -perm /6000 -type f 2>/dev/null | sed 's/^/runs as somebody else: /'
find / /run -xdev \\( -path /proc -o -path /sys -o -path /dev \\) -prune -o \\( -type f -o -type d \\) -writable ! -user sandbox ! -perm -1000 -print 2>/dev/null | head -20 | sed 's/^/writable: /'
if (exec 3<>/dev/tcp/127.0.0.1/22) 2>/dev/null; then echo "an SSH service answers"; fi
if [ "$(id -u)" = 0 ]; then echo "is root to begin with"; fi
true
`;
