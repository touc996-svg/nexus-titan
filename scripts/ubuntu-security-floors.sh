#!/bin/sh
# Canonical noble security backports. Lower version numbers than Debian do
# not imply a downgrade in patch level; dpkg compares within this release.
set -eu
check() {
  actual=$(dpkg-query -W -f='${Version}' "$1")
  dpkg --compare-versions "$actual" ge "$2" || {
    echo "Security floor failed: $1 $actual requires >= $2" >&2
    exit 1
  }
  printf '%s %s (floor %s)\n' "$1" "$actual" "$2"
}
optional() {
  if status=$(dpkg-query -W -f='${db:Status-Abbrev}' "$1" 2>/dev/null) && test "$status" = 'ii '; then
    check "$1" "$2"
  fi
}
check dpkg 1.22.6ubuntu6.7                # USN-9815-1
check util-linux 2.39.3-9ubuntu6.7        # USN-9444-1
check libexpat1 2.6.1-2ubuntu0.8        # USN-9276-1
check libsqlite3-0 3.45.1-1ubuntu2.12    # USN-9259-2
check libc6 2.39-0ubuntu8.14            # USN-9923-1
check python3.12-minimal 3.12.3-1ubuntu0.18 # USN-9293-1
check libpython3.12-stdlib 3.12.3-1ubuntu0.18
check libpython3.12-minimal 3.12.3-1ubuntu0.18
optional perl-base 5.38.2-3.2ubuntu0.4  # CVE-2026-9538
optional libsystemd0 255.4-1ubuntu8.17  # CVE-2026-16742
optional libudev1 255.4-1ubuntu8.17
optional libncursesw6 6.4+20240113-1ubuntu2.1 # CVE-2025-69720
optional libtinfo6 6.4+20240113-1ubuntu2.1
optional ncurses-base 6.4+20240113-1ubuntu2.1
optional ncurses-bin 6.4+20240113-1ubuntu2.1
