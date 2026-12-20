# fpm wraps this file in post_install() and, with --after-upgrade, post_upgrade().
if [[ ${MDWORD_SKIP_SYSTEM:-} != 1 ]]; then
  if ! { [[ -L /proc/self/ns/user ]] && unshare --user true; }; then
    chmod 4755 '/opt/MDWord/chrome-sandbox' || true
  else
    chmod 0755 '/opt/MDWord/chrome-sandbox' || true
  fi

  if hash update-mime-database 2>/dev/null; then
    update-mime-database /usr/share/mime || true
  fi

  if hash update-desktop-database 2>/dev/null; then
    update-desktop-database /usr/share/applications || true
  fi
fi

# The launcher draws Omarchy icons from ~/.config/omarchy/icons, which pacman
# does not own. Refresh a template MDWord wrote earlier, and leave a drawing
# the user replaced.
mdword_install_user() {
  if [[ -n ${MDWORD_INSTALL_USER:-} ]]; then
    printf '%s\n' "$MDWORD_INSTALL_USER"
    return
  fi
  if [[ $(id -u) -ne 0 ]]; then
    id -un
    return
  fi
  if [[ -n ${SUDO_USER:-} && $SUDO_USER != root ]]; then
    printf '%s\n' "$SUDO_USER"
    return
  fi
  if [[ -n ${PKEXEC_UID:-} ]]; then
    getent passwd "$PKEXEC_UID" | cut -d: -f1
  fi
}

mdword_user_home() {
  local user=$1
  if [[ -n ${MDWORD_TARGET_HOME:-} ]]; then
    printf '%s\n' "$MDWORD_TARGET_HOME"
    return
  fi
  getent passwd "$user" | cut -d: -f6
}

mdword_omarchy_present() {
  local home=$1
  [[ -n ${OMARCHY_PATH:-} && -d $OMARCHY_PATH ]] && return 0
  [[ -d /usr/share/omarchy ]] && return 0
  [[ -d $home/.config/omarchy ]] && return 0
  [[ -d $home/.local/state/omarchy ]] && return 0
  [[ -d $home/.local/share/omarchy ]] && return 0
  return 1
}

mdword_owned_template() {
  [[ -f $1 ]] && grep -Fq 'MDWord themed icon' "$1"
}

mdword_chown_user() {
  local user=$1
  shift
  [[ $(id -u) -eq 0 && -n $user ]] || return 0
  chown "$user:" "$@" 2>/dev/null || true
}

mdword_refresh_templates() {
  local user=$1 home=$2
  local root=${MDWORD_ICON_ROOT:-/opt/MDWord/resources/omarchy-icons}
  local config=${MDWORD_CONFIG_HOME:-$home/.config}
  local set src dest dir
  for set in papercraft arcade; do
    src="$root/$set/MDWord.svg.tpl"
    dir="$config/omarchy/icons/$set"
    dest="$dir/MDWord.svg.tpl"
    [[ -f $src ]] || continue
    if [[ -f $dest ]]; then
      cmp -s "$src" "$dest" && continue
      mdword_owned_template "$dest" || continue
    fi
    mkdir -p "$dir"
    cp "$src" "$dest"
    mdword_chown_user "$user" "$config/omarchy" "$config/omarchy/icons" "$dir" "$dest"
  done
}

mdword_redraw_icons() {
  local user=$1 home=$2
  [[ ${MDWORD_SKIP_REDRAW:-} == 1 ]] && return 0
  local cmd=""
  if [[ -n ${OMARCHY_PATH:-} && -x $OMARCHY_PATH/bin/omarchy-theme-set-icons ]]; then
    cmd="$OMARCHY_PATH/bin/omarchy-theme-set-icons"
  elif command -v omarchy-theme-set-icons >/dev/null 2>&1; then
    cmd=$(command -v omarchy-theme-set-icons)
  else
    return 0
  fi
  if [[ $(id -un) == "$user" ]]; then
    HOME="$home" "$cmd" >/dev/null 2>&1 || true
  elif command -v runuser >/dev/null 2>&1; then
    runuser -u "$user" -- env HOME="$home" "$cmd" >/dev/null 2>&1 || true
  fi
}

mdword_user=$(mdword_install_user || true)
if [[ -n ${mdword_user:-} ]]; then
  mdword_home=$(mdword_user_home "$mdword_user" || true)
  if [[ -n ${mdword_home:-} ]] && mdword_omarchy_present "$mdword_home"; then
    mdword_refresh_templates "$mdword_user" "$mdword_home"
    mdword_redraw_icons "$mdword_user" "$mdword_home"
  fi
fi
