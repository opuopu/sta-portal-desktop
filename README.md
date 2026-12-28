# STA PORTAL for Windows

A Windows program that opens the live portal (https://portal.sparktech.agency) in its own window.
The page is the website itself, so every portal deploy shows up here with no new installer.

What the program adds:

- Start menu and desktop icon, its own window, one window only.
- Stays logged in (the portal's refresh cookie is kept on disk until it expires).
- Closing the window keeps it in the tray, so notifications keep coming; Quit is in the tray menu.
- Starts with Windows (hidden in the tray); the tray menu turns it off.
- Unread count from the page title shows as an amber dot on the taskbar icon.
- Links outside the portal open in the default browser.
- An offline page that retries by itself.
- Its own updates from GitHub Releases (electron-updater): checked at start and every 4 hours, installed on restart.

## Commands

| Task | Command |
|---|---|
| Install | `npm install`, then `node node_modules/electron/install.js` (install scripts are off on this PC) |
| Run from source | `npm start` (set `STA_PORTAL_URL` to open another address) |
| Build the installer | `npm run dist`, output `dist/STA-PORTAL-Setup-<version>.exe` |
| Release an update | raise `version` in package.json, set `GH_TOKEN`, `npm run release` |

Icons: `build/make-icons.mjs` draws `build/icon.png` and the tray icons from the portal logo (run it with Playwright).
The installer is not code-signed, so Windows shows "Windows protected your PC" once: More info, then Run anyway.
