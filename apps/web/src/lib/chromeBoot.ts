/** Phone-width web layouts. Desktop windows stay desktop even below this. */
export const COMPACT_MAX_WIDTH = 1023;

/** Runs before paint so a phone does not flash the desktop chrome. */
export const CHROME_BOOT_SCRIPT = `(function(){try{var chrome="desktop";if(window.mdword){chrome="desktop"}else if(window.Capacitor&&typeof window.Capacitor.isNativePlatform==="function"&&window.Capacitor.isNativePlatform()){chrome="mobile"}else if(window.matchMedia("(max-width: ${COMPACT_MAX_WIDTH}px)").matches&&(window.matchMedia("(pointer: coarse)").matches||window.matchMedia("(hover: none)").matches)){chrome="mobile"}document.documentElement.setAttribute("data-chrome",chrome)}catch(e){document.documentElement.setAttribute("data-chrome","desktop")}})();`;
