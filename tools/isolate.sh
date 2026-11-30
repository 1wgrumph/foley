#!/bin/sh
# Runs untrusted code with the target's own tools, no network, a confined file
# view and time and memory limits (DES-FOL-R07).
# Usage: isolate.sh RUNNER NODE TARGET CANDIDATE HEAP_MIB TIMEOUT_S FILE...
#        isolate.sh vite-build NODE TARGET CANDIDATE HEAP_MIB TIMEOUT_S APP_DIR OUT
#   RUNNER     node-test or vitest: runs the test FILEs
#   vite-build builds the page in APP_DIR with the target's own Vite into OUT,
#              an empty host directory that is the only writable host path
#   TARGET     target checkout, never written (read-only lower layer)
#   CANDIDATE  directory layered over TARGET: the test file and, for a patch,
#              the patched source files at their target paths
#   FILE, APP_DIR  relative paths inside the target with no empty, hidden or
#              parent segment
#
# New user, mount, PID and network namespaces, then a pivot into a minimal root:
# read-only /usr, the read-only node binary, a private /proc, /dev/null and
# random devices, a tmpfs /tmp, and /work. The host root is unmounted, so no
# other host path is reachable. Loopback is down. /work is an overlay of
# CANDIDATE over TARGET whose writable layer is a size-capped tmpfs, so nothing
# the code writes reaches the host disk and the target needs no copy; a build
# writes only OUT, bound at /out. The code starts with an empty environment, no
# capabilities and no-new-privileges.
# node-test also runs under the Node permission model (file access limited to
# /work; no child processes, workers or addons). Vitest and Vite need child
# processes, workers and native addons, which void that model; they rely on the
# pivoted root and the namespaces.
# The data-segment limit is the effective memory cap: V8 exceeds
# --max-old-space-size for one large allocation. TIMEOUT_S is a backstop if the
# caller dies; the caller enforces the real time limit.
set -eu
usage() {
	echo "usage: isolate.sh RUNNER NODE TARGET CANDIDATE HEAP_MIB TIMEOUT_S FILE..." >&2
	exit 2
}
[ "$#" -ge 7 ] || usage
case $1 in node-test | vitest | vite-build) ;; *)
	echo "isolate.sh: unsupported runner" >&2
	exit 2
	;;
esac
for n in "$5" "$6"; do
	case $n in '' | *[!0-9]*)
		echo "isolate.sh: HEAP_MIB and TIMEOUT_S must be integers" >&2
		exit 2
		;;
	esac
done
runner=$1 node=$2 target=$3 candidate=$4 heap=$5 limit=$6
shift 6
out=-
if [ "$runner" = vite-build ]; then
	[ "$#" -eq 2 ] || usage
	out=$2
	case $out in /*[:,]* | [!/]*)
		echo "isolate.sh: OUT must be an absolute path without : or ," >&2
		exit 2
		;;
	esac
	[ -d "$out" ] || {
		echo "isolate.sh: OUT must be a directory" >&2
		exit 2
	}
	set -- "$1"
fi
# Node runs one script; a second file would only be its argument.
[ "$runner" != node-test ] || [ "$#" -eq 1 ] || usage
for file in "$@"; do
	# A root-level Vite app builds from "." (the target root itself).
	if [ "$runner" = vite-build ] && [ "$file" = "." ]; then continue; fi
	case $file in '' | /* | .* | */.* | *//* | */ | -* | *[!A-Za-z0-9_./@+-]*)
		echo "isolate.sh: FILE must be a relative path inside the target" >&2
		exit 2
		;;
	esac
done
# A leading dash would be parsed as an option by the target runner: prefix
# each test path with ./ so it cannot be read as a flag. Validated paths hold
# no whitespace, so word splitting here is safe.
if [ "$runner" != vite-build ]; then
	# shellcheck disable=SC2046
	set -- $(printf './%s ' "$@")
fi
# shellcheck disable=SC2016 # the inner script expands its own positional arguments
exec unshare --user --map-root-user --net --mount --pid --fork --kill-child --mount-proc \
	sh -eu -c '
		runner=$1 node=$2 target=$3 candidate=$4 heap=$5 limit=$6 out=$7
		shift 7
		root=/mnt
		mount -t tmpfs -o size=1m,mode=755 foley-root "$root"
		mkdir "$root/usr" "$root/work" "$root/rw" "$root/tmp" "$root/proc" \
			"$root/dev" "$root/etc" "$root/old"
		# Vitest resolves localhost; nothing else of the host /etc is visible.
		printf "127.0.0.1 localhost\n::1 localhost\n" > "$root/etc/hosts"
		echo "hosts: files" > "$root/etc/nsswitch.conf"
		for link in bin lib lib64 sbin; do ln -s "usr/$link" "$root/$link"; done
		mount --rbind /usr "$root/usr"
		mount -o remount,bind,ro "$root/usr"
		: > "$root/node"
		mount --bind "$node" "$root/node"
		mount -o remount,bind,ro "$root/node"
		for dev in null zero random urandom; do
			: > "$root/dev/$dev"
			mount --bind "/dev/$dev" "$root/dev/$dev"
		done
		mount -t tmpfs -o size=256m foley-rw "$root/rw"
		mkdir "$root/rw/upper" "$root/rw/scratch"
		mount -t overlay foley-work \
			-o "lowerdir=$candidate:$target,upperdir=$root/rw/upper,workdir=$root/rw/scratch" \
			"$root/work"
		mount -t tmpfs -o size=16m foley-tmp "$root/tmp"
		if [ "$runner" = vite-build ]; then
			mkdir "$root/out"
			mount --bind "$out" "$root/out"
		fi
		mount -t proc proc "$root/proc"
		cd "$root"
		pivot_root . old
		umount -l /old
		rmdir /old
		cd /work
		ulimit -c 0
		# Runtime baseline is about 50 MiB of data; 64 MiB covers it.
		ulimit -d $(( (heap + 64) * 1024 ))
		drop="setpriv --no-new-privs --bounding-set=-all --inh-caps=-all"
		if [ "$runner" = node-test ]; then
			exec timeout -s KILL "$limit" $drop env -i /node --permission \
				--allow-fs-read=/work --allow-fs-write=/work \
				--max-old-space-size="$heap" --test-reporter=tap "$@"
		fi
		if [ "$runner" = vite-build ]; then
			cd "/work/$1"
			exec timeout -s KILL "$limit" $drop env -i PATH=/usr/bin HOME=/tmp /node \
				--max-old-space-size="$heap" /work/node_modules/vite/bin/vite.js build \
				--outDir /out --emptyOutDir
		fi
		# Vite reads the home directory at start; /tmp is the sandbox tmpfs.
		exec timeout -s KILL "$limit" $drop env -i PATH=/usr/bin HOME=/tmp /node \
			--max-old-space-size="$heap" node_modules/vitest/vitest.mjs run "$@" \
			--cache=false --reporter=tap-flat --no-color
	' sh "$runner" "$node" "$target" "$candidate" "$heap" "$limit" "$out" "$@"
