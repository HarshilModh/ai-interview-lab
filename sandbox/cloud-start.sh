#!/bin/bash
# Runs once, as root, while a cloud image is finished. The running machine is then stored, and
# every sandbox continues from there.
#
# The cloud service has steps of its own after ours: they empty the passwords of root and user,
# give user sudo, and let everyone write to /usr/local and other places. This runs after them and
# takes all of it back.
passwd -l root
passwd -l user
rm -f /etc/sudoers.d/*
sed -i '/^user /d; /^%sudo/d' /etc/sudoers
systemctl disable --now ssh.socket ssh sshd rpcbind.socket rpcbind 2>/dev/null
# No program may give its caller more rights than the caller has.
find / -xdev -perm /6000 -type f -exec chmod ug-s {} +
# Nobody but the owner writes to a file or folder, except in shared folders such as /tmp.
find / -xdev \( -type f -o -type d ! -perm -1000 \) -perm /0022 -exec chmod go-w {} +
touch /run/lab-ready
exec sleep infinity
