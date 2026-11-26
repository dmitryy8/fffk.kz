'use strict';
/* Работа с git: что изменилось, коммит только нужных файлов, отправка на GitHub. */

const { execFile } = require('child_process');

/* Что считается «своим» для админки: сгенерированное и сама админка */
const MINE = [
    /^p\//, /^images\/cms\//, /^videos\/cms\//, /^files\/cms\//, /^admin\//,
    /^(index|news|competitions|docs|media)\.html$/, /^sitemap\.xml$/, /^cms\.(css|js)$/,
    /^start-admin\.bat$/, /^\.gitignore$/, /^\.vercelignore$/,
];
const isMine = (p) => MINE.some((re) => re.test(p));

function makeGit(ROOT) {
    function run(args, opts) {
        opts = opts || {};
        return new Promise((resolve) => {
            execFile('git', args, {
                cwd: ROOT,
                maxBuffer: 64 * 1024 * 1024,
                timeout: opts.timeout || 120000,
                windowsHide: true,
                env: Object.assign({}, process.env, { GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C.UTF-8' }),
            }, (err, stdout, stderr) => {
                resolve({ ok: !err, code: err ? (err.code === undefined ? 1 : err.code) : 0, out: String(stdout || ''), err: String(stderr || '') });
            });
        });
    }

    async function branch() {
        const r = await run(['rev-parse', '--abbrev-ref', 'HEAD']);
        return r.ok ? r.out.trim() : '';
    }

    async function remote() {
        const r = await run(['remote', 'get-url', 'origin']);
        if (!r.ok) return null;
        const url = r.out.trim();
        const m = /github\.com[:/]([^/]+)\/([^/.]+?)(?:\.git)?$/.exec(url);
        return { url, owner: m && m[1], repo: m && m[2] };
    }

    async function status() {
        const r = await run(['status', '--porcelain=v1', '-z', '-uall']);
        if (!r.ok) return { error: (r.err || r.out || 'git status не выполнился').trim() };
        const parts = r.out.split('\0').filter(Boolean);
        const files = [];
        for (let i = 0; i < parts.length; i++) {
            const e = parts[i];
            const x = e[0], y = e[1];
            const p = e.slice(3);
            if (x === 'R' || x === 'C') i++; // следующий элемент — прежнее имя
            const kind = x === '?' ? 'new' : (x === 'D' || y === 'D') ? 'deleted' : (x === 'A') ? 'new' : 'changed';
            files.push({ path: p, kind, mine: isMine(p) });
        }
        const b = await branch();
        let ahead = 0, behind = 0;
        const c = await run(['rev-list', '--left-right', '--count', 'HEAD...@{u}']);
        if (c.ok) { const m = c.out.trim().split(/\s+/); ahead = +m[0] || 0; behind = +m[1] || 0; }
        return { branch: b, files, ahead, behind };
    }

    async function head() {
        const r = await run(['rev-parse', 'HEAD']);
        return r.ok ? r.out.trim() : '';
    }

    /* Коммит выбранных файлов и отправка. Возвращает журнал шагов. */
    async function publish(paths, message) {
        const log = [];
        const step = (title, r) => log.push({ title, ok: r.ok, text: (r.out + '\n' + r.err).trim().slice(-1500) });

        let r = await run(['add', '-A', '--', ...paths]);
        step('Добавление файлов', r);
        if (!r.ok) return { ok: false, log };

        const staged = await run(['diff', '--cached', '--quiet', '--', ...paths]);
        if (staged.ok) {
            log.push({ title: 'Коммит', ok: true, text: 'Новых изменений нет — коммит не нужен.' });
        } else {
            r = await run(['commit', '-m', message, '--', ...paths]);
            step('Коммит', r);
            if (!r.ok) return { ok: false, log };
        }

        let push = await run(['push', 'origin', 'HEAD'], { timeout: 600000 });
        step('Отправка на GitHub', push);

        if (!push.ok && /non-fast-forward|fetch first|rejected|behind/i.test(push.err + push.out)) {
            const pull = await run(['pull', '--rebase', '--autostash', 'origin', await branch()], { timeout: 300000 });
            step('Обновление с GitHub (кто-то отправил изменения раньше)', pull);
            if (!pull.ok) {
                const ab = await run(['rebase', '--abort']);
                step('Отмена слияния', ab);
                return { ok: false, log, conflict: true };
            }
            push = await run(['push', 'origin', 'HEAD'], { timeout: 600000 });
            step('Повторная отправка', push);
        }
        if (!push.ok) return { ok: false, log };
        return { ok: true, log, sha: await head() };
    }

    return { run, status, branch, remote, head, publish };
}

module.exports = { makeGit, isMine };
