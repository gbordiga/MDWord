# fpm wraps this file in post_remove().
if [[ ${MDWORD_SKIP_SYSTEM:-} != 1 ]]; then
  if hash update-mime-database 2>/dev/null; then
    update-mime-database /usr/share/mime || true
  fi

  if hash update-desktop-database 2>/dev/null; then
    update-desktop-database /usr/share/applications || true
  fi
fi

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

mdword_owned_template() {
  [[ -f $1 ]] && grep -Fq 'MDWord themed icon' "$1"
}

mdword_remove_templates() {
  local home=$1
  local config=${MDWORD_CONFIG_HOME:-$home/.config}
  local set dest
  for set in papercraft arcade; do
    dest="$config/omarchy/icons/$set/MDWord.svg.tpl"
    mdword_owned_template "$dest" || continue
    rm -f "$dest"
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
  if [[ -n ${mdword_home:-} ]]; then
    mdword_remove_templates "$mdword_home"
    mdword_redraw_icons "$mdword_user" "$mdword_home"
  fi
fi
