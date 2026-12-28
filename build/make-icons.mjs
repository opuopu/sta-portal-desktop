// Draws the app icon from the portal logo (shell/logo.tsx): dark green tile, green and amber circles.
import { chromium } from 'playwright';
const out = process.argv[2];
const svg = (size, tile) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100">
  ${tile ? '<rect x="0" y="0" width="100" height="100" rx="22" fill="#1b3f14"/>' : ''}
  <g transform="translate(${tile ? 14 : 4} ${tile ? 26.5 : 18.5}) scale(${tile ? 1.8947 : 2.4211})">
    <circle cx="13" cy="13" r="12" fill="#7cc56b"/><circle cx="25" cy="13" r="12" fill="#e8a33d"/>
    <path d="M19 2.6a12 12 0 0 1 0 20.8 12 12 0 0 1 0-20.8z" fill="#ffffff"/>
  </g></svg>`;
const b = await chromium.launch();
const p = await b.newPage();
for (const [name, size, tile] of [['icon.png', 512, true], ['icon-256.png', 256, true], ['tray.png', 32, false], ['tray@2x.png', 64, false]]) {
  await p.setViewportSize({ width: size, height: size });
  await p.setContent(`<html><body style="margin:0;background:transparent">${svg(size, tile)}</body></html>`);
  await p.screenshot({ path: `${out}/${name}`, omitBackground: true });
}
await b.close();
console.log('icons written');
