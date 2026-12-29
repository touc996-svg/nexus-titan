#!/bin/sh
# Final image only: apt is a build dependency, never a serving dependency.
# Remove actual package payload through dpkg. No force, metadata edits or ignores.
set -eu
set -- apt libapt-pkg6.0t64 libgnutls30t64
if test "$(dpkg-query -W -f='${db:Status-Abbrev}' unminimize 2>/dev/null || true)" = 'ii '; then
  set -- "$@" unminimize
fi
dpkg --purge "$@"
audit=$(dpkg --audit)
test -z "$audit"
ldconfig
sh /usr/local/share/titan/runtime-absence.sh
