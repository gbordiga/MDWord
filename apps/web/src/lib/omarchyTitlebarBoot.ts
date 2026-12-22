/** Runs before paint so Omarchy does not treat the MDWord title bar as a Chromium caption. */
export const OMARCHY_TITLEBAR_BOOT_SCRIPT = `(function(){try{var host=window.mdword&&window.mdword.app;if(!host||host.omarchySession!==true)return;document.documentElement.setAttribute("data-omarchy-session","on");}catch(e){}})();`;
