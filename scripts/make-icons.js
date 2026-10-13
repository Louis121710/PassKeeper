"use strict";
// Renders assets/icon.svg into the PNG and ICO files the app and installer need.
//   npx electron scripts/make-icons.js
const fs = require('fs');
const path = require('path');
const { app, BrowserWindow } = require('electron');

const ASSETS = path.join(__dirname, '..', 'assets');
const SIZES = [16, 24, 32, 48, 64, 128, 256];

// An .ico file is a small header followed by PNG images (this is valid for Windows Vista and newer)
function buildIco(images) {
    const header = Buffer.alloc(6);
    header.writeUInt16LE(1, 2);                 // type: icon
    header.writeUInt16LE(images.length, 4);
    const dir = Buffer.alloc(16 * images.length);
    let offset = 6 + dir.length;
    images.forEach(({ size, png }, i) => {
        const e = i * 16;
        dir[e] = size >= 256 ? 0 : size;        // width  (0 means 256)
        dir[e + 1] = size >= 256 ? 0 : size;    // height
        dir.writeUInt16LE(1, e + 4);            // colour planes
        dir.writeUInt16LE(32, e + 6);           // bits per pixel
        dir.writeUInt32LE(png.length, e + 8);
        dir.writeUInt32LE(offset, e + 12);
        offset += png.length;
    });
    return Buffer.concat([header, dir, ...images.map((i) => i.png)]);
}

app.whenReady().then(async () => {
    const svg = fs.readFileSync(path.join(ASSETS, 'icon.svg'), 'utf8');
    const win = new BrowserWindow({ show: false, width: 512, height: 512, transparent: true, frame: false, webPreferences: { offscreen: false } });
    await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(`<style>html,body{margin:0;background:transparent}svg{display:block;width:512px;height:512px}</style>${svg}`));
    await new Promise((r) => setTimeout(r, 400));
    const big = await win.webContents.capturePage({ x: 0, y: 0, width: 512, height: 512 });
    fs.writeFileSync(path.join(ASSETS, 'icon.png'), big.toPNG());
    fs.writeFileSync(path.join(ASSETS, 'tray.png'), big.resize({ width: 32, height: 32, quality: 'best' }).toPNG());
    const images = SIZES.map((size) => ({ size, png: big.resize({ width: size, height: size, quality: 'best' }).toPNG() }));
    fs.writeFileSync(path.join(ASSETS, 'icon.ico'), buildIco(images));
    console.log('icons written:', fs.readdirSync(ASSETS).join(', '));
    app.quit();
});
