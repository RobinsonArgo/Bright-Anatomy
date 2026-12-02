#!/bin/zsh
# Install Bright Anatomy into an Obsidian vault on a Mac (or Linux).
# One line, in Terminal:
#   curl -fsSL https://raw.githubusercontent.com/RobinsonArgo/Bright-Anatomy/main/install.sh | zsh
# Or double-click "Install Bright Anatomy.command".
# It downloads the latest release from GitHub, puts it in the vault you pick, turns it on,
# and, if you use BRAT, adds it to BRAT so it updates itself.
# Answers can be preset for scripts: BA_VAULT=/path/to/vault BA_YES=1.
set -e
REPO="${BA_REPO:-RobinsonArgo/Bright-Anatomy}"
ID="bright-anatomy"
BASE="${BA_RELEASE_URL:-https://github.com/$REPO/releases/latest/download}"

ask() { # ask "question" default -> REPLY
  if [[ -n "$BA_YES" ]]; then REPLY="$2"; return; fi
  print -n "$1 "
  if [[ -r /dev/tty ]]; then read -r REPLY < /dev/tty; else read -r REPLY; fi
  [[ -z "$REPLY" ]] && REPLY="$2"
  return 0
}

print "\nBright Anatomy: your vault as a glowing 3D brain and body\n"

# 1. Find the vault
VAULT="$BA_VAULT"
if [[ -z "$VAULT" ]]; then
  CONF="$HOME/Library/Application Support/obsidian/obsidian.json"
  [[ -f "$CONF" ]] || CONF="$HOME/.config/obsidian/obsidian.json"
  VAULTS=()
  if [[ -f "$CONF" ]]; then
    # every "path":"..." in Obsidian's list of vaults
    VAULTS=("${(@f)$(grep -o '"path":"[^"]*"' "$CONF" | sed 's/"path":"//; s/"$//' | sed 's/\\\//\//g')}")
  fi
  VAULTS=(${VAULTS:#})
  if (( ${#VAULTS} == 0 )); then
    ask "Drag your vault folder into this window (or type its path), then press Return:" ""
    VAULT="${REPLY//\\ / }"; VAULT="${VAULT%% }"; VAULT="${VAULT#\'}"; VAULT="${VAULT%\'}"
  elif (( ${#VAULTS} == 1 )); then
    VAULT="${VAULTS[1]}"
  else
    print "Your Obsidian vaults:"
    for i in {1..${#VAULTS}}; do print "  $i. ${VAULTS[$i]}"; done
    ask "Which one? [1]" "1"
    VAULT="${VAULTS[$REPLY]}"
  fi
fi
[[ -d "$VAULT" ]] || { print "Couldn't find the vault folder: $VAULT"; exit 1; }
print "✓ Vault: $VAULT"

# 2. Obsidian rewrites its plugin list when it quits, so it has to be closed while we change it
if [[ -z "$BA_YES" ]] && pgrep -x Obsidian >/dev/null 2>&1; then
  print "Obsidian is open. Quit it (Cmd+Q)."
  while pgrep -x Obsidian >/dev/null 2>&1; do sleep 1; done
fi

# 3. Download the latest release
CFG="$VAULT/.obsidian"
DIR="$CFG/plugins/$ID"
mkdir -p "$DIR"
for f in main.js manifest.json styles.css; do
  curl -fsSL -o "$DIR/$f" "$BASE/$f" || { print "Couldn't download $f from github.com/$REPO. Check your internet and try again."; exit 1; }
done
VER="$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' "$DIR/manifest.json" | head -1)"
print "✓ Downloaded Bright Anatomy $VER"

# 4. Turn it on
LIST="$CFG/community-plugins.json"
if [[ ! -s "$LIST" ]]; then
  print '[\n  "bright-anatomy"\n]' > "$LIST"
elif ! grep -q "\"$ID\"" "$LIST"; then
  perl -0pi -e 's/\[\s*\]/["bright-anatomy"]/s or s/\s*\]\s*$/,\n  "bright-anatomy"\n]\n/s' "$LIST"
fi
print "✓ Turned on"

# 5. Updates through BRAT, if it's installed
BRAT="$CFG/plugins/obsidian42-brat/data.json"
if [[ -f "$BRAT" ]] && ! grep -q "$REPO" "$BRAT"; then
  perl -0pi -e 's/("pluginList"\s*:\s*\[)\s*\]/$1"'"${REPO//\//\\/}"'"]/s or s/("pluginList"\s*:\s*\[)/$1"'"${REPO//\//\\/}"'",/s' "$BRAT"
  print "✓ Added to BRAT, so it updates itself when Obsidian starts"
elif [[ ! -f "$BRAT" ]]; then
  print "  To get updates: run this installer again, or install BRAT and add $REPO."
fi

print "\nDone. Open Obsidian and click the brain icon (or Cmd+P → \"Open brain view\")."
print "If plugins are off: Settings → Community plugins → Turn on community plugins.\n"
print "Set your own areas of life in Settings → Bright Anatomy."
