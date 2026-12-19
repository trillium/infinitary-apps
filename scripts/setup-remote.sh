#!/usr/bin/env bash
# Set Infinitary up on a Mac you can already reach with ssh (a tailnet name
# works): install a build, keep a pool of Claude setup tokens, start it and
# check it runs. Usage and the rules it keeps: docs/setup-remote.md.
set -euo pipefail

usage() {
  cat <<'EOF'
Usage: scripts/setup-remote.sh [options] HOST

Installs Infinitary on the Mac HOST (a tailnet name, or user@name) over ssh.

Options:
  --app PATH        the build to install: an Infinitary .app folder or a .zip
                    of one (default: the newest build in dist/ of this checkout)
  --tokens FILE     Claude setup tokens, one "name token" per line (# starts a
                    comment); sent over ssh stdin, never printed or put in argv
  --apps-dir DIR    where the app is installed on HOST (default /Applications)
  --config-dir DIR  where tokens and the run's settings file live on HOST
                    (default ~/.infinitary-setup, as the HOST's user sees ~)
  --no-launch       install and configure, but do not start the app
  --quit-running    quit a running copy of the app on HOST before replacing it
  --ssh-option OPT  an extra ssh -o option, such as ConnectTimeout=30 (repeatable)
  --dry-run         print each step and change nothing; contacts no machine
  -h, --help        this text
EOF
}

die() {
  printf 'setup-remote: %s\n' "$*" >&2
  exit 1
}

step() { printf '\n== %s\n' "$*"; }
say() { printf '   %s\n' "$*"; }

app=""
tokens=""
apps_dir="/Applications"
config_dir=""
launch=1
quit_running=0
dry=0
host=""
ssh_extra=()

while [ $# -gt 0 ]; do
  case "$1" in
    --app) app="${2:?--app needs a path}"; shift 2 ;;
    --tokens) tokens="${2:?--tokens needs a file}"; shift 2 ;;
    --apps-dir) apps_dir="${2:?--apps-dir needs a folder}"; shift 2 ;;
    --config-dir) config_dir="${2:?--config-dir needs a folder}"; shift 2 ;;
    --ssh-option) ssh_extra+=(-o "${2:?--ssh-option needs a value}"); shift 2 ;;
    --no-launch) launch=0; shift ;;
    --quit-running) quit_running=1; shift ;;
    --dry-run) dry=1; shift ;;
    -h | --help) usage; exit 0 ;;
    -*) usage >&2; die "unknown option $1" ;;
    *)
      [ -z "$host" ] || die "one host only (got $host and $1)"
      host="$1"; shift ;;
  esac
done
[ -n "$host" ] || { usage >&2; exit 2; }
case "$host" in -*) die "host $host looks like an option" ;; esac

here="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
# ssh keeps the first value it gets for each option. BatchMode=yes comes before the
# --ssh-option values, so none of them can turn BatchMode off; ConnectTimeout and
# ServerAliveInterval come after them, so an --ssh-option naming either replaces
# the script's own.
ssh_cmd=(ssh -o BatchMode=yes "${ssh_extra[@]+"${ssh_extra[@]}"}" -o ConnectTimeout=10 -o ServerAliveInterval=15)

# Single-quote a value for a remote shell.
sq() { printf "'%s'" "${1//\'/\'\\\'\'}"; }

# Run a script on HOST without putting it in a file. The script travels as
# base64 in the command, so ssh's stdin stays free for the caller (tokens).
remote() {
  local b64
  b64="$(printf '%s\n' "$1" | base64 | tr -d '\n')"
  "${ssh_cmd[@]}" -- "$host" "sh -c \"\$(printf %s $b64 | { base64 -d 2>/dev/null || base64 -D; })\""
}

# Ask HOST whether a shell test holds: 0 yes, 1 no, 2 when no answer came back,
# with whatever came back instead in remote_said. Only the answer line the
# target prints counts: a check that read ssh's exit status alone once reported
# a run settings file that was not there.
remote_said=""
remote_test() {
  local line
  remote_said="$(remote "if $1; then echo 'ANSWER yes'; else echo 'ANSWER no'; fi" 2>&1)" || true
  while IFS= read -r line; do
    case "$line" in
      'ANSWER yes') return 0 ;;
      'ANSWER no') return 1 ;;
    esac
  done <<<"$remote_said"
  return 2
}

# A shell function for the target: app_pids FOLDER prints the process number of each process
# whose command line holds FOLDER, as pgrep -f finds them. It reads ps, never pgrep or pkill:
# macOS's pgrep and pkill ask the sysmond daemon for the process list, which a shell in
# launchd's system domain (one a launchd daemon started) cannot reach, and their "Cannot get
# process list" with exit 3 reads as no process at all. The asking shell's own script names
# FOLDER, so the shell is left out with its ancestors, as pgrep leaves them out, and with its
# children: its $(...) subshells, and this pipeline's ps and awk until they exec. FOLDER
# reaches awk through its environment, so awk's command line never holds it.
# shellcheck disable=SC2016 # the target's shell expands this text, not this one
app_pids_sh='app_pids() {
  ps -axo pid=,ppid=,command= | F="$1" S="$$" awk '"'"'
    { up[$1] = $2; c = $0; sub(/^ *[0-9]+ +[0-9]+ /, "", c); if (index(c, ENVIRON["F"]) > 0) hit[$1] = 1 }
    END {
      s = ENVIRON["S"] + 0
      for (p = s; p > 1 && !(p in mine); p = up[p] + 0) mine[p] = 1
      for (p in hit) {
        if (p in mine) continue
        for (q = up[p] + 0; q > 1 && q != s; q = up[q] + 0) ;
        if (q != s) print p
      }
    }'"'"'
}'

# --- Tokens file: check it here, name the lines that are wrong, never show a value.
names=()
if [ -n "$tokens" ]; then
  [ -f "$tokens" ] && [ -r "$tokens" ] || die "tokens file $tokens is not a readable file"
  n=0
  while IFS= read -r line || [ -n "$line" ]; do
    n=$((n + 1))
    case "$line" in '' | '#'*) continue ;; esac
    read -r name token extra <<<"$line" || true
    [ -n "${name:-}" ] && [ -n "${token:-}" ] && [ -z "${extra:-}" ] ||
      die "tokens file line $n must be: name token (two words)"
    [[ "$name" =~ ^[A-Za-z0-9._-]+$ ]] ||
      die "tokens file line $n: the name may hold letters, digits, dot, dash and underscore only"
    for seen in ${names[@]+"${names[@]}"}; do
      [ "$seen" != "$name" ] || die "tokens file line $n repeats the name $name"
    done
    names+=("$name")
  done <"$tokens"
  [ ${#names[@]} -gt 0 ] || die "tokens file $tokens holds no tokens"
  mode="$(stat -f '%Lp' "$tokens" 2>/dev/null || stat -c '%a' "$tokens")"
  case "$mode" in
    *00) ;;
    *) say "warning: $tokens is readable by others (mode $mode); consider chmod 600" ;;
  esac
fi

# --- Which build to send. The target's architecture picks among dist/ folders.
find_app() {
  local arch="$1" dir cand
  case "$arch" in arm64) set -- mac-universal mac-arm64 ;; *) set -- mac-universal mac ;; esac
  for dir in "$@"; do
    cand="$(ls -dt "$here"/dist/"$dir"/*.app 2>/dev/null | head -1 || true)"
    [ -z "$cand" ] || { printf '%s' "$cand"; return 0; }
  done
  return 1
}

if [ -n "$app" ]; then
  case "$app" in
    *.zip) [ -f "$app" ] || die "build $app is not a file" ;;
    *.app | *.app/) app="${app%/}"; [ -d "$app" ] || die "build $app is not a folder" ;;
    *) die "build $app must be an Infinitary .app folder or a .zip of one" ;;
  esac
fi

# --- Dry run: say what each step would do, touch nothing, contact nothing.
if [ "$dry" = 1 ]; then
  printf 'Dry run: nothing is contacted and nothing changes.\n'
  step "1. Reach $host and check it"
  say "ssh $host: refuse unless it answers, runs macOS (Darwin) and is arm64 or x86_64"
  step "2. Choose the build"
  if [ -n "$app" ]; then say "send $app"; else say "send the newest build in $here/dist/ that matches $host's architecture"; fi
  step "3. Copy it over"
  say "rsync (or scp for a .zip) to ${config_dir:-~/.infinitary-setup}/incoming/ on $host"
  step "4. Install into $apps_dir"
  say "leave it alone when the installed copy is already this build"
  say "otherwise move any existing bundle to <name>.app.bak (replacing an older .bak) and put the new one in place"
  if [ "$quit_running" = 1 ]; then say "quit a running copy first (--quit-running)"; else say "refuse if a copy is running (pass --quit-running to quit it)"; fi
  step "5. Clear quarantine"
  say "remove com.apple.quarantine from the installed bundle, saying so when it was set (an unsigned local build is otherwise blocked by Gatekeeper)"
  step "6. Token pool"
  if [ ${#names[@]} -gt 0 ]; then
    say "send ${#names[@]} token(s) over ssh stdin: ${names[*]}"
    say "write each to ${config_dir:-~/.infinitary-setup}/tokens/<name> (mode 600) and the run settings file ${config_dir:-~/.infinitary-setup}/run-settings.json"
  else
    say "no --tokens: leave any existing token files and run settings file as they are"
    say "use an earlier run settings file only when $host answers that it is there"
  fi
  step "7. Launch"
  if [ "$launch" = 1 ]; then
    say "start the app with 'start-at-boot --settings <run settings file>' when a pool exists, else open it"
    say "stop with exit 1 and the app's words when start-at-boot fails"
  else
    say "skipped (--no-launch)"
  fi
  step "8. Verify"
  say "read the installed version, then check that the app's process is running"
  exit 0
fi

# --- 1. Reach the target and check it.
step "1. Reach $host and check it"
probe="$(remote 'printf "%s %s %s" "$(uname -s)" "$(uname -m)" "$(sw_vers -productVersion 2>/dev/null || echo unknown)"' 2>&1)" ||
  die "cannot reach $host over ssh without a password prompt: ${probe:-no answer}. Check the tailnet name, that Tailscale is up on both machines, and that Remote Login and your ssh key are set on $host."
read -r os arch osver <<<"$probe"
[ "$os" = Darwin ] || die "$host runs $os, not macOS; this script sets up Macs only"
case "$arch" in arm64 | x86_64) ;; *) die "$host reports architecture $arch; expected arm64 or x86_64" ;; esac
say "$host: macOS $osver on $arch"

# --- 2. Choose the build.
step "2. Choose the build"
if [ -z "$app" ]; then
  app="$(find_app "$arch")" || die "no build found in $here/dist/ for $arch; pass --app PATH"
  say "using the newest local build: $app"
else
  say "using $app"
fi
if [ -d "$app" ] && command -v lipo >/dev/null 2>&1; then
  exe="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$app/Contents/Info.plist" 2>/dev/null || true)"
  if [ -n "$exe" ] && [ -f "$app/Contents/MacOS/$exe" ]; then
    archs="$(lipo -archs "$app/Contents/MacOS/$exe" 2>/dev/null || true)"
    case " $archs " in
      "  ") ;;
      *" $arch "*) ;;
      *) die "this build holds $archs but $host is $arch" ;;
    esac
  fi
fi

app_name="$(basename "$app")"
[ "${app_name%.zip}" = "$app_name" ] || app_name="" # a zip names its own app once opened

# --- 3. Copy it over.
step "3. Copy it over"
conf_expr="${config_dir:-}"
conf="$(remote "d=$(sq "$conf_expr"); [ -n \"\$d\" ] || d=\"\$HOME/.infinitary-setup\"; mkdir -p \"\$d/incoming\" && cd \"\$d\" && pwd -P")" ||
  die "cannot make the config folder on $host"
say "config folder on $host: $conf"
if [ -d "$app" ]; then
  command -v rsync >/dev/null 2>&1 || die "rsync is not installed here"
  # rsync takes its ssh command as one string and splits it into words itself,
  # dropping the quotes an --ssh-option value keeps for ssh, such as
  # IdentityFile="/path/key folder/id", so ssh split that value at the space.
  # rsync runs this program instead, which hands ssh_cmd's words to ssh whole.
  # Its own path goes through rsync's split, so it lives under /tmp rather than
  # TMPDIR, which may hold a space; it is named ssh because rsync 3 turns on
  # blocking I/O for one named rsh.
  rsh_dir="$(mktemp -d /tmp/setup-remote.XXXXXX)" || die "cannot make a folder in /tmp for rsync's ssh command"
  trap 'rm -rf "$rsh_dir"' EXIT
  {
    printf '#!/bin/sh\nexec'
    for word in "${ssh_cmd[@]}"; do printf ' %s' "$(sq "$word")"; done
    printf ' "$@"\n'
  } >"$rsh_dir/ssh"
  chmod 700 "$rsh_dir/ssh"
  # macOS's rsync (openrsync, which has no --protect-args) hands the remote path
  # to the target's shell as written, so it is quoted like every other remote
  # path. RSYNC_OLD_ARGS=1 stops rsync 3.2.4 and later from escaping those quotes
  # as well, which copies into a folder named after them; RSYNC_PROTECT_ARGS=0
  # keeps an older rsync 3 from sending -s, which openrsync refuses.
  RSYNC_OLD_ARGS=1 RSYNC_PROTECT_ARGS=0 rsync -a --delete -e "$rsh_dir/ssh" \
    "$app/" "$host:$(sq "$conf/incoming/$app_name/")" || die "copying the build to $host failed"
else
  "${ssh_cmd[@]}" -- "$host" "rm -rf $(sq "$conf/incoming/unzipped") && mkdir -p $(sq "$conf/incoming/unzipped")" || die "cannot prepare the incoming folder"
  "${ssh_cmd[@]}" -- "$host" "cat > $(sq "$conf/incoming/build.zip")" <"$app" || die "copying the build to $host failed"
  remote "cd $(sq "$conf/incoming") && ditto -x -k build.zip unzipped && rm -f build.zip" || die "could not open the zip on $host"
fi
say "copied"

# --- 4 and 5. Install, keep the old one as .bak, clear quarantine.
step "4. Install into $apps_dir"
install_out="$(remote "
$app_pids_sh
set -eu
conf=$(sq "$conf"); apps=$(sq "$apps_dir"); quit=$quit_running; name=$(sq "$app_name")
if [ -z \"\$name\" ]; then
  name=\$(ls \"\$conf/incoming/unzipped\" | grep '\\.app\$' | head -1) || true
  [ -n \"\$name\" ] || { echo 'FAIL the zip holds no .app'; exit 1; }
  src=\"\$conf/incoming/unzipped/\$name\"
else
  src=\"\$conf/incoming/\$name\"
fi
dest=\"\$apps/\$name\"
[ -d \"\$apps\" ] && [ -w \"\$apps\" ] || { echo \"FAIL \$apps is not writable by this user (no sudo is used)\"; exit 1; }
if [ -d \"\$dest\" ] && cmp -s \"\$src/Contents/Info.plist\" \"\$dest/Contents/Info.plist\" &&
  cmp -s \"\$src/Contents/Resources/app.asar\" \"\$dest/Contents/Resources/app.asar\"; then
  echo \"SAME \$dest\"
  rm -rf \"\$src\"
else
  if [ -n \"\$(app_pids \"\$dest/Contents/MacOS/\")\" ]; then
    if [ \"\$quit\" = 1 ]; then
      kill -TERM \$(app_pids \"\$dest/Contents/MacOS/\") 2>/dev/null || true
      i=0; while [ -n \"\$(app_pids \"\$dest/Contents/MacOS/\")\" ] && [ \$i -lt 20 ]; do sleep 1; i=\$((i+1)); done
      [ -z \"\$(app_pids \"\$dest/Contents/MacOS/\")\" ] || { echo 'FAIL the running copy did not quit'; exit 1; }
      echo 'QUIT a running copy'
    else
      echo 'FAIL a copy is running there; quit it or pass --quit-running'; exit 1
    fi
  fi
  if [ -d \"\$dest\" ]; then
    rm -rf \"\$dest.bak\"
    mv \"\$dest\" \"\$dest.bak\"
    echo \"BACKUP \$dest.bak\"
  fi
  mv \"\$src\" \"\$dest\"
  echo \"INSTALLED \$dest\"
fi
echo \"PATH \$dest\"
if xattr -p com.apple.quarantine \"\$dest\" >/dev/null 2>&1; then
  xattr -dr com.apple.quarantine \"\$dest\"
  echo 'QUARANTINE cleared'
else
  echo 'QUARANTINE none'
fi
")" || die "install failed on $host: ${install_out:-no answer}"
dest=""
quarantine_cleared=0
while IFS= read -r line; do
  case "$line" in
    FAIL*) die "${line#FAIL }" ;;
    SAME*) say "already installed at ${line#SAME }; left as it is" ;;
    QUIT*) say "quit the running copy first" ;;
    BACKUP*) say "kept the previous bundle as ${line#BACKUP }" ;;
    INSTALLED*) say "installed ${line#INSTALLED }" ;;
    PATH*) dest="${line#PATH }" ;;
    "QUARANTINE cleared") quarantine_cleared=1 ;;
  esac
done <<<"$install_out"
[ -n "$dest" ] || die "the install did not report where the app went"

step "5. Clear quarantine"
if [ "$quarantine_cleared" = 1 ]; then
  say "this bundle carried macOS's quarantine mark; I removed it from $dest so Gatekeeper does not block an unsigned local build"
else
  say "no quarantine mark on $dest; nothing to clear"
fi

# --- 6. Token pool.
step "6. Token pool"
settings="$conf/run-settings.json"
have_pool=0
if [ ${#names[@]} -gt 0 ]; then
  pool_out="$(remote "
set -eu
umask 077
conf=$(sq "$conf")
mkdir -p \"\$conf/tokens\"; chmod 700 \"\$conf\" \"\$conf/tokens\"
list=''
while read -r name token; do
  case \"\$name\" in ''|'#'*) continue ;; esac
  f=\"\$conf/tokens/\$name\"
  printf '%s\\n' \"\$token\" > \"\$f.tmp\"
  if cmp -s \"\$f.tmp\" \"\$f\" 2>/dev/null; then rm -f \"\$f.tmp\"; echo \"UNCHANGED \$name\"; else mv \"\$f.tmp\" \"\$f\"; echo \"WROTE \$name\"; fi
  chmod 600 \"\$f\"
  [ -z \"\$list\" ] || list=\"\$list,\"
  list=\"\$list{\\\"account\\\":\\\"\$name\\\",\\\"file\\\":\\\"\$f\\\"}\"
done
[ -n \"\$list\" ] || { echo 'FAIL no tokens arrived'; exit 1; }
printf '{\"path\":[\"/opt/homebrew/bin\",\"/usr/local/bin\",\"%s/.local/bin\",\"%s/.claude/local\",\"/usr/bin\",\"/bin\",\"/usr/sbin\",\"/sbin\"],\"claudeTokenPool\":{\"tokens\":[%s]}}\\n' \"\$HOME\" \"\$HOME\" \"\$list\" > \"\$conf/run-settings.json.tmp\"
if cmp -s \"\$conf/run-settings.json.tmp\" \"\$conf/run-settings.json\" 2>/dev/null; then rm -f \"\$conf/run-settings.json.tmp\"; echo 'SETTINGS unchanged'; else mv \"\$conf/run-settings.json.tmp\" \"\$conf/run-settings.json\"; echo 'SETTINGS written'; fi
for d in /opt/homebrew/bin /usr/local/bin \"\$HOME/.local/bin\" \"\$HOME/.claude/local\"; do [ -x \"\$d/claude\" ] && { echo \"CLAUDE \$d/claude\"; break; }; done
" <"$tokens")" || die "writing the token pool on $host failed"
  claude_found=0
  while IFS= read -r line; do
    case "$line" in
      FAIL*) die "${line#FAIL }" ;;
      WROTE*) say "token ${line#WROTE }: written (mode 600)" ;;
      UNCHANGED*) say "token ${line#UNCHANGED }: already there, unchanged" ;;
      SETTINGS*) say "run settings file: ${line#SETTINGS }" ;;
      CLAUDE*) claude_found=1; say "found Claude Code at ${line#CLAUDE }" ;;
    esac
  done <<<"$pool_out"
  [ "$claude_found" = 1 ] || say "warning: no Claude Code client found in the usual folders on $host; install it there, or the pool has nothing to run"
  have_pool=1
else
  answer=0
  remote_test "[ -f $(sq "$settings") ]" || answer=$?
  case "$answer" in
    0)
      have_pool=1
      say "no --tokens given; keeping the run settings file already on $host"
      ;;
    1) say "no --tokens given and no earlier run settings file; no pool is set up" ;;
    *) die "cannot tell whether $host has a run settings file at $settings: ${remote_said:-no answer}" ;;
  esac
fi

# --- 7. Launch.
step "7. Launch"
exe_name="$(remote "/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' $(sq "$dest")/Contents/Info.plist")" ||
  die "cannot read the installed app's executable name"
exe="$dest/Contents/MacOS/$exe_name"
if [ "$launch" = 0 ]; then
  say "skipped (--no-launch)"
elif [ "$have_pool" = 1 ]; then
  # The app's exit code comes back as a line of its output, as remote_test's answers do.
  out="$(remote "$(sq "$exe") start-at-boot --settings $(sq "$settings") 2>&1; echo \"START_AT_BOOT_EXIT \$?\"")" || true
  code=""
  while IFS= read -r line; do
    case "$line" in
      'START_AT_BOOT_EXIT '*) code="${line#START_AT_BOOT_EXIT }" ;;
      '') ;;
      *) say "app: $line" ;;
    esac
  done <<<"$out"
  case "$code" in
    0) ;;
    '') die "start-at-boot on $host gave no exit code back, so the app may not have started" ;;
    *) die "start-at-boot failed on $host with exit $code, so the app was not started; its words are above" ;;
  esac
else
  remote "open $(sq "$dest")" >/dev/null 2>&1 || die "could not open the app on $host"
  say "opened the app"
fi

# --- 8. Verify.
step "8. Verify"
version="$(remote "/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' $(sq "$dest")/Contents/Info.plist")" ||
  die "cannot read the installed version on $host"
say "installed version: $version"
if [ "$launch" = 0 ]; then
  say "not launched (--no-launch), so no process check"
  printf '\nDone: %s is installed on %s.\n' "$version" "$host"
  exit 0
fi
running=0
answered=0
for _ in 1 2 3 4 5 6 7 8 9 10; do
  answer=0
  remote_test "$app_pids_sh
[ -n \"\$(app_pids $(sq "$dest/Contents/MacOS/"))\" ]" || answer=$?
  case "$answer" in
    0) running=1; break ;;
    1) answered=1 ;;
  esac
  sleep 2
done
if [ "$running" = 1 ]; then
  printf '\nDone: Infinitary %s is installed and running on %s.\n' "$version" "$host"
elif [ "$answered" = 0 ]; then
  die "installed $version on $host, but cannot tell whether its process runs: ${remote_said:-no answer}"
else
  printf '\nInstalled %s on %s, but its process is not running yet.\n' "$version" "$host" >&2
  printf 'If nobody is logged in at %s, it starts at their next login. Otherwise run this script again, or open the app there.\n' "$host" >&2
  exit 3
fi
