'use strict';
/* Хранилище материалов: JSON-файлы в admin/data и папки загрузок на каждый материал. */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { ID_RE, COLLECTION_FOLDERS, collectFiles } = require('./model');

function writeAtomic(file, data) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp-${crypto.randomBytes(4).toString('hex')}`;
    fs.writeFileSync(tmp, data);
    fs.renameSync(tmp, file);
}

function writeIfChanged(file, text) {
    let old = null;
    try { old = fs.readFileSync(file, 'utf8'); } catch (e) { /* нового файла ещё нет */ }
    if (old === text) return false;
    writeAtomic(file, text);
    return true;
}

function rmrf(p) {
    try { fs.rmSync(p, { recursive: true, force: true }); } catch (e) { /* уже удалено */ }
}

function walkFiles(dir, base, out) {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return out; }
    for (const e of entries) {
        const abs = path.join(dir, e.name);
        if (e.isDirectory()) walkFiles(abs, base, out);
        else out.push(abs);
    }
    return out;
}

function makeStore(ROOT) {
    const DATA = path.join(ROOT, 'admin', 'data');

    const file = (id) => path.join(DATA, `${id}.json`);

    function assertId(id) {
        if (!ID_RE.test(id || '')) throw new Error('Неверный идентификатор материала');
    }

    function list() {
        let names = [];
        try { names = fs.readdirSync(DATA).filter((n) => n.endsWith('.json')); } catch (e) { return []; }
        const out = [];
        for (const n of names) {
            try { out.push(JSON.parse(fs.readFileSync(path.join(DATA, n), 'utf8'))); } catch (e) { /* битый файл пропускаем */ }
        }
        out.sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.updatedAt || '').localeCompare(a.updatedAt || ''));
        return out;
    }

    function get(id) {
        assertId(id);
        try { return JSON.parse(fs.readFileSync(file(id), 'utf8')); } catch (e) { return null; }
    }

    function save(item) {
        assertId(item.id);
        writeAtomic(file(item.id), JSON.stringify(item, null, 2) + '\n');
    }

    function dirsOf(id) {
        return COLLECTION_FOLDERS.map((f) => path.join(ROOT, f, id));
    }

    function remove(id) {
        assertId(id);
        rmrf(file(id));
        dirsOf(id).forEach(rmrf);
    }

    /* Удаляет загруженные файлы, на которые материал больше не ссылается */
    function cleanupFiles(item) {
        const used = collectFiles(item);
        const removed = [];
        for (const dir of dirsOf(item.id)) {
            for (const abs of walkFiles(dir, dir, [])) {
                const web = '/' + path.relative(ROOT, abs).split(path.sep).join('/');
                if (!used.has(web)) { rmrf(abs); removed.push(web); }
            }
        }
        return removed;
    }

    /* Размеры файлов материала — для предупреждений о тяжёлых видео */
    function filesOf(item) {
        const out = [];
        for (const web of collectFiles(item)) {
            try {
                const st = fs.statSync(path.join(ROOT, web));
                out.push({ path: web, size: st.size });
            } catch (e) { /* файла нет */ }
        }
        return out;
    }

    return { DATA, list, get, save, remove, dirsOf, cleanupFiles, filesOf };
}

module.exports = { makeStore, writeAtomic, writeIfChanged, rmrf, walkFiles };
