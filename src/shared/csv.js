"use strict";
// CSV reading and writing (no dependencies)

// ---------- CSV (handles quotes, escaped quotes and commas/newlines inside quotes) ----------
function parseCSV(text) {
    text = text.replace(/^\uFEFF/, '');
    const rows = [];
    let row = [], field = '', inQuotes = false;

    for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (inQuotes) {
            if (ch === '"') {
                if (text[i + 1] === '"') { field += '"'; i++; }
                else inQuotes = false;
            } else field += ch;
        } else if (ch === '"') {
            inQuotes = true;
        } else if (ch === ',') {
            row.push(field); field = '';
        } else if (ch === '\n' || ch === '\r') {
            if (ch === '\r' && text[i + 1] === '\n') i++;
            row.push(field); rows.push(row); row = []; field = '';
        } else field += ch;
    }
    if (field !== '' || row.length) { row.push(field); rows.push(row); }
    return rows.filter(r => r.some(cell => cell.trim() !== ''));
}

// ---------- CSV export (same columns as Chrome's password export, so other managers can import it) ----------
function toCSV(credentials) {
    const cell = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
    const lines = [['name', 'url', 'username', 'password', 'note'].join(',')];
    credentials.forEach((c) => {
        const note = [c.phone && `Phone: ${c.phone}`, c.location && `Location: ${c.location}`, c.card && `Card: ${c.card}`,
            c.security_keys && `Recovery keys: ${String(c.security_keys).replace(/\r?\n/g, ' ')}`].filter(Boolean).join(' | ');
        lines.push([c.site_name, c.url, c.username, c.password, note].map(cell).join(','));
    });
    return lines.join('\r\n') + '\r\n';
}

module.exports = { parseCSV, toCSV };
