'use strict';
/* Сборка сайта из материалов: страницы /p/*.html, карточки в лентах, альбомы, sitemap.
   Все вставки идут между маркерами <!--CMS:имя:start--> … <!--CMS:имя:end-->,
   остальной код страниц-приёмников не трогается. */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { writeIfChanged, rmrf } = require('./store');
const { hasPhotos } = require('./model');
const R = require('./render');

/* Куда какая карточка попадает */
const HOSTS = {
    home_news: { file: 'index.html', marker: 'home-news', render: (it) => R.newsCard(it) },
    home_docs: { file: 'index.html', marker: 'home-docs', render: (it) => R.docCard(it) },
    news: { file: 'news.html', marker: 'news', render: (it) => R.newsCard(it) },
    competitions: { file: 'competitions.html', marker: 'competitions', render: (it) => R.newsCard(it) },
    docs: { file: 'docs.html', marker: 'docs', render: (it) => R.docCard(it) },
    media: { file: 'media.html', marker: 'media', render: (it) => R.album(it) },
};

/* Выбранные галочки -> список приёмников для материала */
function targetsOf(item) {
    const d = item.dest || {};
    const out = [];
    if (item.type === 'doc') {
        if (d.docs) out.push('docs');
        if (d.home) out.push('home_docs');
    } else {
        if (d.home) out.push('home_news');
        if (d.news) out.push('news');
        if (d.competitions) out.push('competitions');
        if (d.media && (item.type === 'gallery' || hasPhotos(item) || (item.blocks || []).some((b) => b.type === 'video'))) out.push('media');
    }
    return out;
}

function hasPage(item) {
    return item.type !== 'gallery' && item.options && item.options.page;
}

function sortItems(items) {
    return items.slice().sort((a, b) =>
        (b.date || '').localeCompare(a.date || '') || (b.publishedAt || '').localeCompare(a.publishedAt || ''));
}

function markerRe(name) {
    return new RegExp(`(<!--CMS:${name}:start-->)[\\s\\S]*?(<!--CMS:${name}:end-->)`);
}

function inject(html, name, content) {
    const re = markerRe(name);
    if (!re.test(html)) return null;
    const eol = html.includes('\r\n') ? '\r\n' : '\n';
    const body = content ? eol + content.replace(/\r?\n/g, eol) + eol : eol;
    return html.replace(re, (m, a, b) => a + body + b);
}

function makeBuilder(ROOT, config, store) {
    const abs = (rel) => path.join(ROOT, rel);

    function assetVersion() {
        const h = crypto.createHash('md5');
        for (const f of ['cms.css', 'cms.js']) {
            try { h.update(fs.readFileSync(abs(f))); } catch (e) { /* файла нет */ }
        }
        return h.digest('hex').slice(0, 8);
    }

    function template() {
        return fs.readFileSync(abs('admin/templates/page.html'), 'utf8');
    }

    /* Все занятые адреса: чужие страницы p/*.html, не созданные админкой */
    function slugTaken(slug, selfId) {
        for (const it of store.list()) {
            if (it.id !== selfId && it.slug === slug) return true;
        }
        const f = abs(`p/${slug}.html`);
        if (fs.existsSync(f)) {
            try {
                const head = fs.readFileSync(f, 'utf8').slice(0, 4000);
                const m = /<!-- cms:generated (\S+) -->/.exec(head);
                if (!m) return true;                 // файл не наш
                if (m[1] !== selfId) return true;    // принадлежит другому материалу
            } catch (e) { return true; }
        }
        return false;
    }

    /* Собирает страницу одного материала (без записи) */
    function pageHtml(item, ver) {
        return R.renderPage(item, template(), config, ver || assetVersion());
    }

    /* Карточки для приёмника из набора материалов */
    function cardsFor(hostKey, items) {
        const host = HOSTS[hostKey];
        return sortItems(items.filter((it) => targetsOf(it).includes(hostKey))).map(host.render).join('\n\n');
    }

    /* Подставляет материалы в страницу-приёмник; возвращает новый HTML или null, если маркеров нет */
    function hostHtml(file, html, items) {
        const warnings = [];
        let out = html;
        for (const [key, host] of Object.entries(HOSTS)) {
            if (host.file !== file) continue;
            const next = inject(out, host.marker, cardsFor(key, items));
            if (next === null) warnings.push(`В ${file} нет маркера «${host.marker}» — запустите node admin/tools/install.js`);
            else out = next;
        }
        const v = assetVersion();
        out = out.replace(/(\/cms\.(?:css|js))\?v=[0-9a-f]+/g, `$1?v=${v}`);
        return { html: out, warnings };
    }

    function sitemapXml(xml, items) {
        const site = (config.siteUrl || '').replace(/\/$/, '');
        const rows = sortItems(items.filter(hasPage)).map((it) =>
            `  <url>\n    <loc>${site}${R.pageUrl(it)}</loc>\n    <lastmod>${(it.updatedAt || it.date || '').slice(0, 10)}</lastmod>\n  </url>`).join('\n');
        return inject(xml, 'sitemap', rows);
    }

    /* Полная пересборка: все опубликованные материалы -> файлы сайта */
    function rebuildAll(extraItems) {
        let items = store.list();
        if (extraItems) {
            // подмена для предпросмотра: материал из памяти вместо сохранённого
            items = items.filter((it) => !extraItems.some((e) => e.id === it.id)).concat(extraItems);
        }
        const published = items.filter((it) => it.status === 'published');
        const ver = assetVersion();
        const changed = [];
        const warnings = [];

        // 1. страницы материалов
        const want = new Set();
        for (const it of published.filter(hasPage)) {
            const rel = `p/${it.slug}.html`;
            want.add(rel);
            if (writeIfChanged(abs(rel), pageHtml(it, ver))) changed.push(rel);
        }
        // 2. страницы, у которых больше нет материала
        const pdir = abs('p');
        if (fs.existsSync(pdir)) {
            for (const name of fs.readdirSync(pdir)) {
                if (!name.endsWith('.html')) continue;
                const rel = `p/${name}`;
                if (want.has(rel)) continue;
                let ours = false;
                try { ours = /<!-- cms:generated \S+ -->/.test(fs.readFileSync(abs(rel), 'utf8').slice(0, 4000)); } catch (e) { /* нечитаемый файл пропустим */ }
                if (ours) { rmrf(abs(rel)); changed.push(rel); }
            }
        }
        // 3. страницы-приёмники
        for (const file of [...new Set(Object.values(HOSTS).map((h) => h.file))]) {
            let html;
            try { html = fs.readFileSync(abs(file), 'utf8'); } catch (e) { warnings.push(`Нет файла ${file}`); continue; }
            const r = hostHtml(file, html, published);
            warnings.push(...r.warnings);
            if (writeIfChanged(abs(file), r.html)) changed.push(file);
        }
        // 4. sitemap
        try {
            const xml = fs.readFileSync(abs('sitemap.xml'), 'utf8');
            const next = sitemapXml(xml, published);
            if (next === null) warnings.push('В sitemap.xml нет маркера — запустите node admin/tools/install.js');
            else if (writeIfChanged(abs('sitemap.xml'), next)) changed.push('sitemap.xml');
        } catch (e) { warnings.push('sitemap.xml не обновлён: ' + e.message); }

        return { changed, warnings };
    }

    return { HOSTS, targetsOf, hasPage, slugTaken, pageHtml, hostHtml, cardsFor, rebuildAll, assetVersion, template };
}

module.exports = { makeBuilder, HOSTS, targetsOf, hasPage, inject, markerRe };
