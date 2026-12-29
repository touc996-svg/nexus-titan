#!/bin/sh
# Called after all final image copies, and again in the running scanned image.
# Package checks and filesystem checks are both mandatory. No VEX/ignore file.
set -eu
for p in apt libapt-pkg6.0t64 libgnutls30t64; do
  status=$(dpkg-query -W -f='${db:Status-Abbrev}' "$p" 2>/dev/null || true)
  case "$status" in ""|"un "|"pn ") ;; *) echo "Unexpected package state: $p $status" >&2; exit 1;; esac
done
test ! -e /usr/bin/apt
test ! -e /usr/bin/apt-get
matches=$(find /usr /opt /app -iname '*gnutls*.so*' -o -iname '*gnutls*.a' -o -iname '*gnutls*.dll')
test -z "$matches"
cache=$(ldconfig -p)
case "$cache" in *gnutls*) echo 'GnuTLS linker cache entry remains' >&2; exit 1;; esac
printf '%s\n' '{"aptAndGnutlsPackagesAbsent":true,"aptExecutablesAbsent":true,"gnutlsLibraryFilesAbsent":true,"gnutlsLinkerCacheAbsent":true,"scope":"Ubuntu OS packages and named native files in /usr /opt /app; not proof of absence of statically linked code"}'
