"use strict";
// Runs after electron-builder has laid out the app. Flips Electron "fuses" in the packaged executable, which turns off
// features PassKeeper never uses and that an attacker could otherwise abuse (running the app as plain Node, attaching
// a Node debugger, loading code from outside the app archive).
const path = require('path');
const { flipFuses, FuseVersion, FuseV1Options } = require('@electron/fuses');

exports.default = async function afterPack(context) {
    const exe = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.exe`);
    await flipFuses(exe, {
        version: FuseVersion.V1,
        resetAdHocDarwinSignature: false,
        [FuseV1Options.RunAsNode]: false,
        [FuseV1Options.EnableNodeCliInspectArguments]: false,
        [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
        [FuseV1Options.EnableCookieEncryption]: true,
        [FuseV1Options.OnlyLoadAppFromAsar]: true
    });
    console.log('  • fuses flipped on', path.basename(exe));
};
