#!/usr/bin/env bash
# True Midnight Clock - install helper for Plasma 6 (Fedora KDE)
#
#   ./install.sh                install, or upgrade if already installed
#   ./install.sh uninstall      remove the widget
#   ./install.sh test           run it in plasmoidviewer (no install needed)
#   ./install.sh restart-shell  restart plasmashell (needed after an upgrade)
#
# Works without the executable bit too:  bash install.sh

set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ID="local.truemidnightclock"
PKG="$HERE/$ID"

die() { echo "error: $*" >&2; exit 1; }

need() {
    command -v "$1" >/dev/null 2>&1 || die "'$1' not found. $2"
}

is_installed() {
    kpackagetool6 --type Plasma/Applet --list 2>/dev/null | grep -Fq "$ID"
}

[[ -f "$PKG/metadata.json" ]] || die "can't find $PKG/metadata.json - run this script from the project folder."

case "${1:-install}" in
    install|upgrade)
        need kpackagetool6 "Install it with: sudo dnf install kf6-kpackage"
        if is_installed; then
            echo "Upgrading $ID ..."
            kpackagetool6 --type Plasma/Applet --upgrade "$PKG"
        else
            echo "Installing $ID ..."
            kpackagetool6 --type Plasma/Applet --install "$PKG"
        fi
        cat <<EOF

Installed to ~/.local/share/plasma/plasmoids/$ID

Next:
  * First install:  right-click the panel -> Add or Manage Widgets -> search
                    "True Midnight Clock" -> drag it onto the panel.
                    (If it doesn't show up, run:  $0 restart-shell)
  * After upgrade:  $0 restart-shell   (plasmashell caches widget code)
  * Then right-click the widget -> Configure to set your location.
EOF
        ;;

    uninstall|remove)
        need kpackagetool6 "Install it with: sudo dnf install kf6-kpackage"
        if is_installed; then
            kpackagetool6 --type Plasma/Applet --remove "$ID"
            echo "Removed. Run '$0 restart-shell' if the widget is still on a panel."
        else
            echo "$ID is not installed."
        fi
        ;;

    test|view)
        need plasmoidviewer "Install it with: sudo dnf install plasma-sdk"
        shift || true
        echo "Starting plasmoidviewer (errors print in this terminal) ..."
        exec plasmoidviewer --applet "$PKG" --location topedge --formfactor horizontal "$@"
        ;;

    restart-shell)
        echo "Restarting plasmashell (panels will flicker for a moment) ..."
        if systemctl --user is-active --quiet plasma-plasmashell.service 2>/dev/null; then
            systemctl --user restart plasma-plasmashell.service
        else
            nohup plasmashell --replace >/dev/null 2>&1 &
        fi
        ;;

    -h|--help|help)
        sed -n '2,10p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
        ;;

    *)
        die "unknown command '$1' (try: install, uninstall, test, restart-shell)"
        ;;
esac
