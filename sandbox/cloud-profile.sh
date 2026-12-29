# Loaded from /etc/profile.d by every login shell of a cloud sandbox: the terminals and the test
# command of a scored run. In the local container Docker does all this.
if [ "$(id -u)" != 0 ]; then
  # At most 512 processes. dash has another letter for it than bash.
  if [ -n "${BASH_VERSION:-}" ]; then ulimit -u 512; else ulimit -p 512; fi
  # /etc/profile has just replaced PATH.
  export PATH=/opt/venv/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
  case $- in
    *i*) if [ -n "${BASH_VERSION:-}" ]; then . /etc/lab/bashrc; fi ;;
  esac
fi
