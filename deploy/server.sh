#!/bin/bash
# The one server of the public service (Amazon Linux 2023). How it is used: docs/hosting.md.
#
# Pasted as "User data" when the server is made, this file sets the server up and stays there as
# the command `rehearse`:
#
#   rehearse version <image>   change to this version, and go back by itself if it does not answer
#   rehearse back              change to the version before
#   rehearse restart           start the same version again, with the settings as they are now
#   rehearse status            which version runs, and which one was before
#   rehearse check             tell the alarm whether the public address answers (runs every minute)
#   rehearse follow            change to the newest version when there is a new one (runs every minute)
#
# New versions come by themselves: GitHub gives the tag `online` to a version that passed the tests, and
# `follow` looks at it. Nobody, GitHub included, needs a way into this server or a key for AWS.
#
# It holds no secrets. The settings come from AWS's Parameter Store, below /rehearse/.
# Three containers can exist: `rehearse` runs, `rehearse-previous` is stopped and keeps the version
# before, and `rehearse-old` is there only during a change.
set -euo pipefail

REPOSITORY=ghcr.io/harshilmodh/ai-interview-lab
IMAGE_RULE="^${REPOSITORY}@sha256:[0-9a-f]{64}$"
PORT=4310
NAME=rehearse
FOLDER=/var/lib/rehearse
# How long a new version has until it answers.
PATIENCE=90
# The newest version, as the address of exactly that image. Asked without a sign-in, like anybody can.
newest() {
  local path=${REPOSITORY#ghcr.io/} token digest
  token=$(curl -fsS -m 10 "https://ghcr.io/token?scope=repository:$path:pull" | sed -n 's/.*"token":"\([^"]*\)".*/\1/p')
  digest=$(curl -fsSI -m 10 -H "Authorization: Bearer $token" -H "Accept: application/vnd.oci.image.index.v1+json, application/vnd.oci.image.manifest.v1+json, application/vnd.docker.distribution.manifest.list.v2+json, application/vnd.docker.distribution.manifest.v2+json" \
    "https://ghcr.io/v2/$path/manifests/online" | tr -d '\r' | sed -n 's/^[Dd]ocker-[Cc]ontent-[Dd]igest: *//p')
  echo "$REPOSITORY@$digest"
}
# The tests try this file on another computer, without AWS.
if [ -n "${REHEARSE_TRY:-}" ]; then . "$REHEARSE_TRY"; fi
SETTINGS=$FOLDER/settings
# The newest version that `follow` has tried, whether it came online or not.
TRIED=$FOLDER/tried

say() { echo "[rehearse] $*"; }
fail() { say "$*" >&2; exit 1; }

region() {
  local token
  token=$(curl -fsS -m 5 -X PUT http://169.254.169.254/latest/api/token -H "X-aws-ec2-metadata-token-ttl-seconds: 60")
  curl -fsS -m 5 -H "X-aws-ec2-metadata-token: $token" http://169.254.169.254/latest/meta-data/placement/region
}

exists() { docker container inspect "$1" > /dev/null 2>&1; }
image_of() { docker container inspect -f '{{.Config.Image}}' "$1" 2> /dev/null || true; }
running() { [ "$(docker container inspect -f '{{.State.Running}}' "$1" 2> /dev/null)" = true ]; }

# Read the settings into a file that only root can read.
settings() {
  local name value count=0
  umask 077
  aws ssm get-parameters-by-path --region "$AWS_REGION" --path /rehearse --with-decryption \
    --query 'Parameters[].[Name,Value]' --output text > "$SETTINGS.read" || fail "The settings could not be read from the Parameter Store."
  : > "$SETTINGS.new"
  while IFS=$'\t' read -r name value; do
    [ -n "$name" ] || continue
    echo "${name#/rehearse/}=$value" >> "$SETTINGS.new"
    count=$((count + 1))
  done < "$SETTINGS.read"
  rm -f "$SETTINGS.read"
  [ "$count" -gt 0 ] || fail "There are no settings below /rehearse/ in the Parameter Store. Run \`npm run secrets:hosted\` first."
  mv "$SETTINGS.new" "$SETTINGS"
}

# The version before goes back online. Does nothing when no change was left half done.
undo() {
  exists "$NAME-old" || return 0
  docker rm -f "$NAME" > /dev/null 2>&1 || true
  docker rename "$NAME-old" "$NAME"
  docker start "$NAME" > /dev/null
  local end=$((SECONDS + 60))
  until answers; do
    if [ $SECONDS -ge $end ]; then say "The version before was started again, but it does not answer."; return 0; fi
    sleep 1
  done
  say "The version before is online again."
}

answers() { curl -fsS -m 3 -o /dev/null "http://127.0.0.1:$PORT/api/health/live" 2> /dev/null; }

# Only one change at a time.
alone() {
  command -v flock > /dev/null || return 0
  exec 9> "$FOLDER/lock"
  flock -n 9
}

change() {
  local image=$1 before end
  [[ $image =~ $IMAGE_RULE ]] || fail "Not a version of this project: it must look like $REPOSITORY@sha256:..."
  alone || fail "Another change is going on."
  undo # one that was cut off
  before=$(image_of "$NAME")

  settings
  if ! docker image inspect "$image" > /dev/null 2>&1; then
    docker pull -q "$image" > /dev/null || fail "The version could not be downloaded. Nothing was changed. Is the package public at GitHub?"
  fi
  # From here on it counts as tried. Otherwise a broken version would stop the service again every minute.
  if [ -n "${FOLLOWING:-}" ]; then echo "$image" > "$TRIED"; fi
  # New tables come first, while the old version still runs: it works with them too.
  docker run --rm --env-file "$SETTINGS" "$image" node --import tsx src/prepare.ts || fail "The database could not be prepared. Nothing was changed."

  # From here until the end, whatever goes wrong brings the old version back.
  trap undo EXIT
  trap 'exit 1' INT TERM HUP
  if exists "$NAME"; then
    docker rename "$NAME" "$NAME-old"
    # The server says goodbye to open terminals and stores what it still holds. It needs up to 40 seconds.
    docker stop -t 60 "$NAME-old" > /dev/null
  fi
  # shellcheck disable=SC2086
  docker run -d --name "$NAME" --init --env-file "$SETTINGS" -p "$PORT:4310" \
    --memory "$MEMORY" --pids-limit 512 --cap-drop ALL --security-opt no-new-privileges \
    $LOGS "$image" > /dev/null || { docker rm -f "$NAME" > /dev/null 2>&1 || true; fail "The new version could not be started."; }
  end=$((SECONDS + PATIENCE))
  until answers; do
    running "$NAME" || failed "The new version stopped right after its start."
    [ $SECONDS -lt $end ] || failed "The new version did not answer for $PATIENCE seconds."
    sleep 1
  done
  # Only now, so that a version that cannot start is not started again and again.
  docker update --restart unless-stopped "$NAME" > /dev/null
  if exists "$NAME-old"; then
    if [ "$before" = "$image" ]; then
      docker rm "$NAME-old" > /dev/null
    else
      docker rm "$NAME-previous" > /dev/null 2>&1 || true
      docker rename "$NAME-old" "$NAME-previous"
      docker update --restart no "$NAME-previous" > /dev/null
    fi
  fi
  trap - EXIT INT TERM HUP
  say "Online: $image"
  # The two versions that have a container are kept.
  if [ -n "$CLEAN" ]; then docker image prune -af > /dev/null || true; fi
}
# The reason is in the server's log. It is not repeated here, because GitHub shows this output to everybody.
failed() {
  docker stop -t 5 "$NAME" > /dev/null 2>&1 || true
  exists "$NAME-old" || docker rm -f "$NAME" > /dev/null 2>&1 || true
  fail "$1 The reason is in the log group /rehearse/server."
}

check() {
  local url value=0
  # A change that was cut off, by a restart of the server for example.
  if exists "$NAME-old" && alone; then undo; fi
  url=$(sed -n 's/^PUBLIC_URL=//p' "$SETTINGS" 2> /dev/null || true)
  [ -n "$url" ] || exit 0 # nothing is online yet
  # The whole way: name, certificate, CloudFront, server.
  if curl -fsS -m 20 -o /dev/null "$url/api/health/live"; then value=1; fi
  aws cloudwatch put-metric-data --region "$AWS_REGION" --namespace Rehearse --metric-name Answers --value "$value"
}

# Each new version is tried once. So one that does not start, or that was taken back by hand, stays away
# until there is another one.
follow() {
  local image
  image=$(newest) || exit 0 # GitHub does not answer: the next minute will do
  [[ $image =~ $IMAGE_RULE ]] || exit 0
  [ "$image" != "$(cat "$TRIED" 2> /dev/null || true)" ] || exit 0
  if [ "$image" = "$(image_of "$NAME")" ]; then echo "$image" > "$TRIED"; exit 0; fi
  FOLLOWING=yes
  change "$image"
}

# Can be run again on a server that is in use, to give it a newer text of this file.
install() {
  command -v docker > /dev/null || dnf install -y docker
  systemctl enable --now docker
  mkdir -p "$FOLDER"
  chmod 700 "$FOLDER"
  [ "$0" -ef /usr/local/bin/rehearse ] || cp "$0" /usr/local/bin/rehearse
  chmod 755 /usr/local/bin/rehearse
  cat > /etc/systemd/system/rehearse-check.service <<'UNIT'
[Unit]
Description=Tell the alarm whether the public address answers
[Service]
Type=oneshot
ExecStart=/usr/local/bin/rehearse check
UNIT
  cat > /etc/systemd/system/rehearse-check.timer <<'UNIT'
[Unit]
Description=Every minute
[Timer]
OnCalendar=minutely
AccuracySec=1s
[Install]
WantedBy=timers.target
UNIT
  cat > /etc/systemd/system/rehearse-follow.service <<'UNIT'
[Unit]
Description=Change to the newest version when there is a new one
[Service]
Type=oneshot
ExecStart=/usr/local/bin/rehearse follow
UNIT
  sed 's/^Description=.*/Description=Look for a new version every minute/' /etc/systemd/system/rehearse-check.timer > /etc/systemd/system/rehearse-follow.timer
  systemctl daemon-reload
  systemctl enable --now rehearse-check.timer rehearse-follow.timer
  say "Ready. New versions come online by themselves."
}

command=${1:-install}
[ -n "${REHEARSE_TRY:-}" ] || [ "$(id -u)" = 0 ] || fail "Use sudo."
AWS_REGION=${AWS_REGION:-$(region)}
MEMORY=${MEMORY:-1600m}
CLEAN=${CLEAN-yes}
LOGS=${LOGS:-"--log-driver awslogs --log-opt awslogs-region=$AWS_REGION --log-opt awslogs-group=/rehearse/server --log-opt mode=non-blocking"}

case $command in
  install) install ;;
  version) change "${2:-}" ;;
  back)
    before=$(image_of "$NAME-previous")
    [ -n "$before" ] || fail "There is no version before this one on the server."
    change "$before"
    ;;
  restart)
    now=$(image_of "$NAME")
    [ -n "$now" ] || fail "No version runs yet."
    change "$now"
    ;;
  status)
    now=$(image_of "$NAME") before=$(image_of "$NAME-previous")
    say "Now:    ${now:-nothing}$(running "$NAME" && answers && echo ', and it answers')"
    say "Before: ${before:-nothing}"
    tried=$(cat "$TRIED" 2> /dev/null || true)
    if [ -n "$tried" ] && [ "$tried" != "$now" ]; then say "Newest: $tried, which did not start or was taken back"; fi
    ;;
  check) check ;;
  follow) follow ;;
  *) fail "Use one of: version <image>, back, restart, status, check, follow" ;;
esac
