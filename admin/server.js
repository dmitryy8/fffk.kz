#!/usr/bin/env node
'use strict';
/* Админка сайта КФФМ. Запуск: node admin/server.js  (или start-admin.bat)
   Работает только на этом компьютере (127.0.0.1), без внешних зависимостей. */

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');

const model = require('./lib/model');
const { makeStore, writeAtomic, rmrf } = require('./lib/store');
const { makeBuilder, HOSTS } = require('./lib/build');
const { makeGit } = require('./lib/git');
const video = require('./lib/video');
const R = require('./lib/render');

const ROOT = path.resolve(process.env.FFFK_ROOT || path.join(__dirname, '..'));
const PUBLIC = path.join(__dirname, 'public');
const TMP = path.join(__dirname, '.tmp');

function loadConfig() {
    const def = { siteUrl: 'https://www.functionalfitness.kz', port: 4321 };
    try { return Object.assign(def, JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8'))); } catch (e) { return def; }
}
const config = loadConfig();
const PORT = +process.env.PORT || config.port;
const TOKEN = crypto.randomBytes(24).toString('hex');

const store = makeStore(ROOT);
const builder = makeBuilder(ROOT, config, store);
const git = makeGit(ROOT);
const FFMPEG = video.findFfmpeg();

const MIME = {
    '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif', '.ico': 'image/x-icon',
    '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.pdf': 'application/pdf',
    '.woff': 'font/woff', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml; charset=utf-8',
    '.webmanifest': 'application/manifest+json', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

const UPLOAD_KINDS = {
    image: { dir: 'images/cms', exts: ['.webp', '.jpg', '.jpeg', '.png', '.gif', '.svg'], max: 60 * 1048576 },
    file: { dir: 'files/cms', exts: ['.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.zip', '.rar', '.txt', '.csv', '.rtf', '.odt', '.ods'], max: 95 * 1048576 },
    video: { dir: 'videos/cms', exts: ['.mp4', '.webm'], max: 95 * 1048576 },
};
const RAW_VIDEO_EXTS = ['.mp4', '.mov', '.m4v', '.webm', '.avi', '.mkv', '.mts', '.m2ts', '.3gp', '.wmv'];
const RAW_VIDEO_MAX = 4 * 1024 * 1048576;
const BIG_FILE = 95 * 1048576;

/* ---------- Вспомогательное ---------- */
function sendJson(res, status, obj) {
    const body = JSON.stringify(obj);
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Length': Buffer.byteLength(body) });
    res.end(body);
}

function fail(res, status, msg, extra) { sendJson(res, status, Object.assign({ error: msg }, extra || {})); }

function readBody(req, limit) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        let n = 0;
        req.on('data', (c) => {
            n += c.length;
            if (n > limit) { reject(new Error('Слишком большой запрос')); req.destroy(); return; }
            chunks.push(c);
        });
        req.on('end', () => resolve(Buffer.concat(chunks)));
        req.on('error', reject);
    });
}

async function readJson(req, limit) {
    const buf = await readBody(req, limit || 25 * 1048576);
    try { return JSON.parse(buf.toString('utf8') || '{}'); } catch (e) { throw new Error('Некорректный JSON'); }
}

/* Сохраняет тело запроса в файл потоком, не держа его в памяти */
function pipeToFile(req, file, max) {
    return new Promise((resolve, reject) => {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        const tmp = `${file}.part-${crypto.randomBytes(3).toString('hex')}`;
        const out = fs.createWriteStream(tmp);
        let n = 0;
        let dead = false;
        const abort = (err) => {
            if (dead) return;
            dead = true;
            out.destroy();
            rmrf(tmp);
            reject(err);
        };
        req.on('data', (c) => {
            n += c.length;
            if (n > max) { abort(new Error(`Файл больше ${Math.round(max / 1048576)} МБ`)); req.destroy(); }
        });
        req.on('error', abort);
        req.on('aborted', () => abort(new Error('Загрузка прервана')));
        out.on('error', abort);
        out.on('finish', () => {
            if (dead) return;
            try { fs.renameSync(tmp, file); resolve(n); } catch (e) { abort(e); }
        });
        req.pipe(out);
    });
}

function safeBase(name) {
    const base = path.basename(String(name || ''), path.extname(String(name || '')));
    return model.slugify(base) || 'file';
}

function insideRoot(abs) {
    const rel = path.relative(ROOT, abs);
    return rel && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function uniqueSlug(base, selfId) {
    const b = base || 'material';
    let s = b;
    let n = 2;
    while (builder.slugTaken(s, selfId)) s = `${b}-${n++}`;
    return s;
}

/* ---------- Раздача файлов ---------- */
function serveFile(req, res, file, extra) {
    fs.stat(file, (err, st) => {
        if (err || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Не найдено'); return; }
        const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
        const headers = Object.assign({ 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' }, extra || {});
        const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
        let start = 0, end = st.size - 1, status = 200;
        if (range && (range[1] || range[2])) {
            if (range[1]) { start = +range[1]; if (range[2]) end = Math.min(+range[2], end); }
            else { start = Math.max(0, st.size - +range[2]); }
            if (start > end || start >= st.size) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }); res.end(); return; }
            status = 206;
            headers['Content-Range'] = `bytes ${start}-${end}/${st.size}`;
        }
        headers['Content-Length'] = end - start + 1;
        res.writeHead(status, headers);
        if (req.method === 'HEAD') { res.end(); return; }
        fs.createReadStream(file, { start, end }).pipe(res);
    });
}

function resolveSite(pathname) {
    let p = decodeURIComponent(pathname);
    if (p.endsWith('/')) p += 'index.html';
    const abs = path.normalize(path.join(ROOT, p));
    if (!insideRoot(abs) && abs !== ROOT) return null;
    const rel = path.relative(ROOT, abs).split(path.sep);
    if (rel.some((s) => s.startsWith('.') || s === 'node_modules')) return null;
    if (rel[0] === 'admin') return null;
    for (const cand of [abs, abs + '.html', path.join(abs, 'index.html')]) {
        try { if (fs.statSync(cand).isFile()) return cand; } catch (e) { /* пробуем следующий вариант */ }
    }
    return null;
}

/* ---------- Предпросмотр ---------- */
function draftOrNull(id) {
    if (!model.ID_RE.test(id || '')) return null;
    return store.get(id);
}

function previewItem(item, host) {
    // для предпросмотра считаем материал опубликованным и принудительно включаем выбранную страницу
    const it = JSON.parse(JSON.stringify(item));
    it.status = 'published';
    if (!it.slug) it.slug = model.slugify(model.plain(it.title.ru)) || 'preview';
    if (host) {
        const key = host === 'home' ? 'home' : host;
        if (model.ALLOWED[it.type].includes(key)) it.dest[key] = true;
    }
    return it;
}

function noStore(res, status, html) {
    res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(html);
}

/* ---------- API ---------- */
function summary(it) {
    return {
        id: it.id, type: it.type, status: it.status, title: it.title.ru || '', date: it.date, slug: it.slug,
        dest: it.dest, updatedAt: it.updatedAt, publishedAt: it.publishedAt,
        dirty: it.status === 'published' && it.updatedAt > it.publishedAt,
        cover: it.cover ? (it.cover.card || it.cover.full) : null,
        url: it.status === 'published' && it.options && it.options.page ? R.pageUrl(it) : null,
        album: it.status === 'published' && (it.dest || {}).media ? `/media#album-${it.slug || it.id}` : null,
    };
}

const routes = [];
function route(method, re, fn) { routes.push({ method, re, fn }); }

route('GET', /^\/api\/state$/, async (req, res) => {
    sendJson(res, 200, {
        items: store.list().map(summary),
        config: { siteUrl: config.siteUrl },
        ffmpeg: !!FFMPEG,
        allowed: model.ALLOWED,
        required: model.REQUIRED,
        installed: ['index.html', 'news.html', 'competitions.html', 'docs.html', 'media.html'].every((f) => {
            try { return fs.readFileSync(path.join(ROOT, f), 'utf8').includes('<!--CMS:'); } catch (e) { return false; }
        }),
    });
});

route('POST', /^\/api\/items$/, async (req, res) => {
    const body = await readJson(req);
    if (!model.ALLOWED[body.type]) return fail(res, 400, 'Неизвестный тип материала');
    const it = model.newItem(body.type);
    store.save(it);
    sendJson(res, 200, it);
});

route('GET', /^\/api\/items\/([^/]+)$/, async (req, res, m) => {
    const it = draftOrNull(m[1]);
    if (!it) return fail(res, 404, 'Материал не найден');
    sendJson(res, 200, it);
});

route('PUT', /^\/api\/items\/([^/]+)$/, async (req, res, m) => {
    const raw = await readJson(req);
    raw.id = m[1];
    const prev = draftOrNull(m[1]);
    const it = model.normalizeItem(raw, prev);
    if (prev) { it.status = prev.status; it.publishedAt = prev.publishedAt; } else { it.status = 'draft'; it.publishedAt = null; }
    store.save(it);
    sendJson(res, 200, { ok: true, updatedAt: it.updatedAt, status: it.status, dirty: it.status === 'published' });
});

route('DELETE', /^\/api\/items\/([^/]+)$/, async (req, res, m) => {
    if (!draftOrNull(m[1])) return fail(res, 404, 'Материал не найден');
    store.remove(m[1]);
    const r = builder.rebuildAll();
    sendJson(res, 200, { ok: true, changed: r.changed, warnings: r.warnings });
});

route('POST', /^\/api\/items\/([^/]+)\/duplicate$/, async (req, res, m) => {
    const src = draftOrNull(m[1]);
    if (!src) return fail(res, 404, 'Материал не найден');
    const copy = JSON.parse(JSON.stringify(src));
    copy.id = model.genId(src.type);
    copy.status = 'draft';
    copy.publishedAt = null;
    copy.slug = '';
    copy.createdAt = new Date().toISOString();
    copy.title.ru = (copy.title.ru || '') + ' (копия)';
    // файлы переезжают в папку копии, ссылки переписываем
    let json = JSON.stringify(copy);
    for (const f of model.COLLECTION_FOLDERS) {
        const from = path.join(ROOT, f, src.id);
        const to = path.join(ROOT, f, copy.id);
        if (fs.existsSync(from)) fs.cpSync(from, to, { recursive: true });
        json = json.split(`/${f}/${src.id}/`).join(`/${f}/${copy.id}/`);
    }
    const out = JSON.parse(json);
    store.save(out);
    sendJson(res, 200, out);
});

route('GET', /^\/api\/slug$/, async (req, res, m, url) => {
    const title = url.searchParams.get('title') || '';
    const id = url.searchParams.get('id') || '';
    sendJson(res, 200, { slug: uniqueSlug(model.slugify(title), id), taken: builder.slugTaken(url.searchParams.get('check') || '', id) });
});

/* Адрес нужен странице материала и якорю альбома. Если он ещё не задан, придумываем из заголовка. */
function ensureSlug(it) {
    if (!it.slug && (it.options.page || it.type === 'gallery')) {
        it.slug = uniqueSlug(model.slugify(model.plain(it.title.ru)) || it.id, it.id);
        return true;
    }
    return false;
}

route('POST', /^\/api\/items\/([^/]+)\/validate$/, async (req, res, m) => {
    const it = draftOrNull(m[1]);
    if (!it) return fail(res, 404, 'Материал не найден');
    if (ensureSlug(it)) store.save(it);
    sendJson(res, 200, Object.assign(checkItem(it), { slug: it.slug }));
});

function checkItem(it) {
    const files = store.filesOf(it);
    const big = files.filter((f) => f.size > BIG_FILE).map((f) => `${path.basename(f.path)} (${Math.round(f.size / 1048576)} МБ)`);
    const res = model.validate(it, { slugTaken: (s) => builder.slugTaken(s, it.id), bigFiles: big });
    res.files = { count: files.length, bytes: files.reduce((s, f) => s + f.size, 0) };
    return res;
}

route('POST', /^\/api\/items\/([^/]+)\/publish$/, async (req, res, m) => {
    const it = draftOrNull(m[1]);
    if (!it) return fail(res, 404, 'Материал не найден');
    ensureSlug(it);
    const check = checkItem(it);
    if (check.errors.length) return fail(res, 422, 'Материал нельзя опубликовать', check);
    it.status = 'published';
    it.publishedAt = new Date().toISOString();
    it.updatedAt = it.publishedAt;
    store.save(it);
    const removed = store.cleanupFiles(it);
    const r = builder.rebuildAll();
    sendJson(res, 200, {
        ok: true, changed: r.changed, warnings: check.warnings.concat(r.warnings), removedFiles: removed.length,
        url: it.options.page ? R.pageUrl(it) : null, slug: it.slug,
    });
});

route('POST', /^\/api\/items\/([^/]+)\/unpublish$/, async (req, res, m) => {
    const it = draftOrNull(m[1]);
    if (!it) return fail(res, 404, 'Материал не найден');
    it.status = 'draft';
    it.updatedAt = new Date().toISOString();
    store.save(it);
    const r = builder.rebuildAll();
    sendJson(res, 200, { ok: true, changed: r.changed, warnings: r.warnings });
});

route('POST', /^\/api\/rebuild$/, async (req, res) => {
    sendJson(res, 200, Object.assign({ ok: true }, builder.rebuildAll()));
});

/* Загрузка файла: тело запроса — сам файл */
route('POST', /^\/api\/upload$/, async (req, res, m, url) => {
    const id = url.searchParams.get('item');
    const kind = url.searchParams.get('kind');
    const spec = UPLOAD_KINDS[kind];
    if (!model.ID_RE.test(id || '') || !spec) return fail(res, 400, 'Неверные параметры загрузки');
    const raw = String(url.searchParams.get('name') || '').toLowerCase();
    const ext = path.extname(raw);
    if (!spec.exts.includes(ext)) return fail(res, 400, `Тип файла ${ext || '(без расширения)'} не поддерживается`);
    const name = safeBase(raw);
    const file = path.join(ROOT, spec.dir, id, name + ext);
    if (!insideRoot(file)) return fail(res, 400, 'Неверный путь');
    const size = await pipeToFile(req, file, spec.max);
    sendJson(res, 200, { ok: true, path: `/${spec.dir}/${id}/${name}${ext}`, size });
});

/* Загрузка видео с автоматическим сжатием */
route('POST', /^\/api\/video$/, async (req, res, m, url) => {
    const id = url.searchParams.get('item');
    const orig = String(url.searchParams.get('name') || 'video.mp4').toLowerCase();
    const ext = path.extname(orig);
    if (!model.ID_RE.test(id || '') || !RAW_VIDEO_EXTS.includes(ext)) return fail(res, 400, `Формат ${ext || '?'} не поддерживается`);
    const name = `${safeBase(orig)}-${crypto.randomBytes(2).toString('hex')}`;
    const dir = path.join(ROOT, 'videos/cms', id);
    fs.mkdirSync(TMP, { recursive: true });
    const raw = path.join(TMP, `${crypto.randomBytes(6).toString('hex')}${ext}`);
    try {
        const rawSize = await pipeToFile(req, raw, RAW_VIDEO_MAX);
        if (FFMPEG) {
            fs.mkdirSync(dir, { recursive: true });
            const out = path.join(dir, `${name}.mp4`);
            const r = await video.compress(FFMPEG, raw, out);
            return sendJson(res, 200, { ok: true, path: `/videos/cms/${id}/${name}.mp4`, size: r.size, originalSize: rawSize, compressed: true, w: r.info.w, h: r.info.h, seconds: r.info.seconds });
        }
        if (!['.mp4', '.webm'].includes(ext)) return fail(res, 400, 'Для этого формата нужен ffmpeg (npm install в папке admin). Загрузите файл в формате MP4.');
        if (rawSize > BIG_FILE) return fail(res, 400, 'Видео больше 95 МБ, а ffmpeg не установлен. Выполните npm install в папке admin или сожмите видео заранее.');
        fs.mkdirSync(dir, { recursive: true });
        const out = path.join(dir, `${name}${ext}`);
        fs.copyFileSync(raw, out);
        return sendJson(res, 200, { ok: true, path: `/videos/cms/${id}/${name}${ext}`, size: rawSize, originalSize: rawSize, compressed: false });
    } finally {
        rmrf(raw);
    }
});

route('GET', /^\/api\/git\/status$/, async (req, res) => {
    sendJson(res, 200, await git.status());
});

route('POST', /^\/api\/git\/push$/, async (req, res) => {
    const body = await readJson(req);
    const st = await git.status();
    if (st.error) return fail(res, 500, st.error);
    const known = new Set(st.files.map((f) => f.path));
    const paths = (Array.isArray(body.paths) ? body.paths : []).filter((p) => typeof p === 'string' && known.has(p));
    if (!paths.length) return fail(res, 400, 'Нет файлов для отправки');
    const message = String(body.message || 'Публикация из админки').replace(/[\r\n]+/g, ' ').slice(0, 200);
    const r = await git.publish(paths, message);
    sendJson(res, r.ok ? 200 : 500, r);
});

route('GET', /^\/api\/deploy$/, async (req, res, m, url) => {
    const sha = (url.searchParams.get('sha') || '').replace(/[^0-9a-f]/gi, '');
    const rem = await git.remote();
    if (!sha || !rem || !rem.owner) return sendJson(res, 200, { state: 'unknown' });
    const hdr = { 'User-Agent': 'fffk-admin', Accept: 'application/vnd.github+json' };
    try {
        const d = await (await fetch(`https://api.github.com/repos/${rem.owner}/${rem.repo}/deployments?sha=${sha}`, { headers: hdr })).json();
        if (!Array.isArray(d) || !d.length) return sendJson(res, 200, { state: 'none' });
        const s = await (await fetch(d[0].statuses_url, { headers: hdr })).json();
        const last = Array.isArray(s) && s[0];
        sendJson(res, 200, { state: last ? last.state : 'pending', url: last && (last.environment_url || last.target_url) });
    } catch (e) {
        sendJson(res, 200, { state: 'unknown' });
    }
});

/* ---------- Главный обработчик ---------- */
async function handle(req, res) {
    const host = String(req.headers.host || '');
    if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)) { res.writeHead(403); res.end('Forbidden'); return; }

    const url = new URL(req.url, 'http://localhost');
    const pathname = url.pathname;

    if (pathname.startsWith('/api/')) {
        if (req.headers['x-admin-token'] !== TOKEN) return fail(res, 403, 'Нет доступа. Обновите страницу админки.');
        for (const r of routes) {
            if (r.method !== req.method) continue;
            const m = r.re.exec(pathname);
            if (m) return r.fn(req, res, m, url);
        }
        return fail(res, 404, 'Неизвестный запрос');
    }

    if (pathname === '/admin') { res.writeHead(302, { Location: '/admin/' }); res.end(); return; }
    if (pathname === '/admin/') {
        const html = fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8').replace('{{TOKEN}}', TOKEN);
        return noStore(res, 200, html);
    }
    if (pathname.startsWith('/admin/')) {
        const abs = path.normalize(path.join(PUBLIC, decodeURIComponent(pathname.slice(7))));
        if (!abs.startsWith(PUBLIC + path.sep)) { res.writeHead(403); res.end(); return; }
        return serveFile(req, res, abs);
    }

    let m;
    if ((m = /^\/preview\/([^/]+)$/.exec(pathname))) {
        const it = draftOrNull(m[1]);
        if (!it) return noStore(res, 404, 'Материал не найден');
        const p = previewItem(it);
        return noStore(res, 200, builder.pageHtml(p));
    }
    if ((m = /^\/preview-page\/([a-z]+)\/([^/]+)$/.exec(pathname))) {
        const it = draftOrNull(m[2]);
        const map = { home: 'index.html', news: 'news.html', competitions: 'competitions.html', docs: 'docs.html', media: 'media.html' };
        if (!it || !map[m[1]]) return noStore(res, 404, 'Не найдено');
        const published = store.list().filter((x) => x.status === 'published' && x.id !== it.id);
        const preview = previewItem(it, m[1]);
        const html = fs.readFileSync(path.join(ROOT, map[m[1]]), 'utf8');
        return noStore(res, 200, builder.hostHtml(map[m[1]], html, published.concat([preview])).html);
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); res.end(); return; }
    let file;
    try { file = resolveSite(pathname); } catch (e) { file = null; }
    if (!file) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Не найдено'); return; }
    serveFile(req, res, file);
}

const server = http.createServer((req, res) => {
    handle(req, res).catch((e) => {
        if (res.headersSent) { res.end(); return; }
        fail(res, 500, e.message || 'Ошибка сервера');
    });
});
server.requestTimeout = 0;
server.headersTimeout = 60000;

function listen(port, tries) {
    server.once('error', (e) => {
        if (e.code === 'EADDRINUSE' && tries > 0) listen(port + 1, tries - 1);
        else { console.error('Не удалось запустить сервер:', e.message); process.exit(1); }
    });
    server.listen(port, '127.0.0.1', () => {
        const addr = `http://localhost:${server.address().port}/admin/`;
        console.log('');
        console.log('  Админка сайта КФФМ запущена');
        console.log('  ' + addr);
        console.log('  Сайт: ' + ROOT);
        console.log(FFMPEG ? '  Видео: сжатие включено (ffmpeg найден)' : '  Видео: ffmpeg не найден, сжатие отключено (npm install в папке admin)');
        console.log('  Остановить: Ctrl+C');
        console.log('');
        if (!process.argv.includes('--no-open') && !process.env.FFFK_NO_OPEN) {
            if (process.platform === 'win32') spawn('cmd', ['/c', 'start', '', addr], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
            else if (process.platform === 'darwin') spawn('open', [addr], { detached: true, stdio: 'ignore' }).unref();
            else spawn('xdg-open', [addr], { detached: true, stdio: 'ignore' }).unref();
        }
    });
}

if (require.main === module) { fs.mkdirSync(TMP, { recursive: true }); listen(PORT, 10); }

module.exports = { server, TOKEN, ROOT, store, builder, HOSTS };
