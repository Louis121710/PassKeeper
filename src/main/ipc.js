"use strict";
// Shared plumbing for the main process: one context object that every module receives.
const { ipcMain } = require('electron');

// Every handler answers { ok: true, ...result } or { ok: false, error } so the page never has to guess
function handle(channel, fn) {
    ipcMain.handle(channel, async (event, ...args) => {
        try {
            return { ok: true, ...(await fn(...args)) };
        } catch (error) {
            console.error(`[${channel}]`, error.message);
            return { ok: false, error: error.message };
        }
    });
}

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

module.exports = { handle, pause };
