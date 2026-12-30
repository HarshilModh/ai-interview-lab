# Sandbox image: runs all challenge code, for every runtime (Node, Python and
# Java). A challenge's packages are not in the image: setup installs them into
# a volume mounted read-only at run time.

# Debian has no Java 21, so the JDK and Maven come from the official Maven image.
FROM maven:3.9.16-eclipse-temurin-21 AS java

FROM node:22-bookworm-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends git ca-certificates curl procps python3 python3-venv make g++ \
 && rm -rf /var/lib/apt/lists/*

# Containers run as the host user's UID, which has no passwd entry and no home.
# HOME is a tmpfs at run time; the directory exists so the mount point is there.
RUN mkdir -p /workspace /out /home/sandbox && chmod 1777 /home/sandbox /out
ENV HOME=/home/sandbox \
    NPM_CONFIG_UPDATE_NOTIFIER=false \
    NPM_CONFIG_FUND=false \
    CI=true \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    PATH=/opt/venv/bin:$PATH

# Java. Linked into /usr/local/bin because a login shell resets PATH.
COPY --from=java /opt/java/openjdk /opt/java
COPY --from=java /usr/share/maven /opt/maven
RUN ln -s /opt/java/bin/java /opt/java/bin/javac /opt/java/bin/jar /opt/java/bin/jshell /opt/maven/bin/mvn /usr/local/bin/
# Maven in the terminal: no network, and the packages in the read-only volume at
# /opt/m2 behind a writable repository in the home folder.
ENV JAVA_HOME=/opt/java \
    MAVEN_ARGS="-B -o -Dmaven.repo.local=/home/sandbox/.m2/repository -Dmaven.repo.local.tail=/opt/m2/repository"
# Scored runs of Java challenges.
COPY --chmod=755 lab-java-test /usr/local/bin/lab-java-test

# Terminal startup file (prompt and command markers for the session log).
COPY bashrc /etc/lab/bashrc

# Bump together with imageVersion in server/src/config.ts and scripts/lib.mjs.
LABEL lab.image.version="4"

WORKDIR /workspace
CMD ["sleep", "infinity"]
