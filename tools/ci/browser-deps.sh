#!/usr/bin/env bash
# Installs the Ubuntu packages that Playwright needs for the given browsers, only the missing ones, on the hosted runner.
# Why (CI run 51415729846, browser-webkit and browser-webkit-board (input)): the Azure mirror sent 60-70 KB/s, so APT's
# 30-second idle timeout never fired, it never moved to the next mirror, and 140 MB could not arrive in the 10-minute step.
# Here each download try has its own time limit and the second try puts another mirror first; the files already in
# /var/cache/apt/archives carry over, also from the workflow cache in $APT_DEBS. Only the download can be stopped: the
# install reads local files, so no limit ends dpkg half way.
# Usage: bash tools/ci/browser-deps.sh <browser>...
# Limits: 60 s for each list update and APT_TRY_SECONDS (default 180) for each download try, so two tries end in 8 minutes.
set -euo pipefail
[ "$#" -gt 0 ] || { echo 'usage: browser-deps.sh <browser>...' >&2; exit 2; }
try_seconds=${APT_TRY_SECONDS:-180}
debs=${APT_DEBS:-$HOME/.cache/apt-debs}
archives=/var/cache/apt/archives
mkdir -p "$debs" # The workflow saves this folder, also when nothing was missing.
azure='http://azure.archive.ubuntu.com/ubuntu/' main='https://archive.ubuntu.com/ubuntu/' security='https://security.ubuntu.com/ubuntu/'

echo 'Acquire::http::Timeout "30"; Acquire::https::Timeout "30"; Acquire::Retries "2";' | sudo tee /etc/apt/apt.conf.d/99-ci-downloads >/dev/null
mirrors() { printf '%s\tpriority:1\n%s\tpriority:2\n%s\tpriority:3\n' "$@" | sudo tee /etc/apt/apt-mirrors.txt >/dev/null; }
# Playwright's own list of the packages still to install: install-deps --dry-run simulates the install and prints
# "All system dependencies are installed." or "Missing system dependencies (n):" with one "  <package>" line each.
missing() {
 local out; out=$(npx playwright install-deps --dry-run "$@" 2>&1 || true)
 if grep -q '^All system dependencies are installed' <<<"$out"; then return 0; fi
 grep -q '^Missing system dependencies' <<<"$out" || { echo "$out" >&2; echo 'browser-deps: no package list from Playwright' >&2; return 1; }
 sed -n 's/^  \([a-z0-9][a-z0-9.+:~-]*\)$/\1/p' <<<"$out"
}

if compgen -G "$debs/*.deb" >/dev/null; then sudo cp -n "$debs"/*.deb "$archives"/ || true; fi

updated='' packages=()
for order in "$azure $main $security" "$main $azure $security"; do
 # shellcheck disable=SC2086 # three mirrors on purpose
 mirrors $order
 if ! sudo timeout -k 10 60 apt-get update -q; then echo "::warning::apt-get update took over 60 s from ${order%% *}; the next try starts with another mirror."; continue; fi
 updated=1
 list=$(missing "$@"); read -r -a packages <<<"${list//$'\n'/ }"
 [ "${#packages[@]}" -gt 0 ] || { echo 'All system packages for the browsers are installed.'; exit 0; }
 echo "${#packages[@]} packages to install: ${packages[*]}"
 if sudo timeout -k 10 "$try_seconds" apt-get install -y -q --no-install-recommends --download-only "${packages[@]}"; then break; fi
 echo "::warning::The package download took over ${try_seconds} s from ${order%% *}; the next try starts with another mirror."
done
# The rest runs under the step's own limit: a last update if none finished, what is left to download, then dpkg from local files.
[ -n "$updated" ] || sudo apt-get update -q
if [ "${#packages[@]}" -eq 0 ]; then
 list=$(missing "$@"); read -r -a packages <<<"${list//$'\n'/ }"
 [ "${#packages[@]}" -gt 0 ] || { echo 'All system packages for the browsers are installed.'; exit 0; }
fi
sudo apt-get install -y -q --no-install-recommends "${packages[@]}"
cp -n "$archives"/*.deb "$debs"/ 2>/dev/null || true
