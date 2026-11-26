/* Один раз подготавливает страницы-приёмники: ставит маркеры для карточек и подключает cms.css / cms.js.
   Безопасно запускать повторно — уже установленное не дублируется.
   Запуск: node admin/tools/install.js [папка-сайта] */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..', '..'));

/* файл -> [маркер, строка-якорь, вставить 'after' или 'before' якоря] */
const PLAN = {
    'index.html': [
        ['home-news', '<div class="news-grid" id="newsGrid">', 'after'],
        ['home-docs', '<div class="docs-grid" id="docsGrid">', 'after'],
    ],
    'news.html': [['news', '<div class="news-container">', 'after']],
    'competitions.html': [['competitions', '<div class="news-container">', 'after']],
    'docs.html': [['docs', '<div class="docs-container">', 'after']],
    'media.html': [['media', '<div class="asian-gallery-section fade-in" id="team-aruba-2026"', 'before']],
};

let touched = 0;

function patch(rel, fn) {
    const file = path.join(ROOT, rel);
    const src = fs.readFileSync(file, 'utf8');
    const eol = src.includes('\r\n') ? '\r\n' : '\n';
    const out = fn(src, eol);
    if (out !== src) { fs.writeFileSync(file, out); touched++; console.log('обновлён', rel); }
    else console.log('без изменений', rel);
}

for (const [rel, items] of Object.entries(PLAN)) {
    patch(rel, (src, eol) => {
        let s = src;
        for (const [name, anchor, where] of items) {
            if (s.includes(`<!--CMS:${name}:start-->`)) continue;
            const i = s.indexOf(anchor);
            if (i < 0) throw new Error(`${rel}: не найден якорь «${anchor}»`);
            if (s.indexOf(anchor, i + 1) >= 0) throw new Error(`${rel}: якорь «${anchor}» встречается несколько раз`);
            const block = `<!--CMS:${name}:start-->${eol}<!--CMS:${name}:end-->`;
            if (where === 'after') {
                const at = i + anchor.length;
                s = s.slice(0, at) + eol + block + s.slice(at);
            } else {
                // вставляем перед строкой якоря, сохраняя её отступ
                const lineStart = s.lastIndexOf('\n', i) + 1;
                const indent = s.slice(lineStart, i);
                s = s.slice(0, lineStart) + indent + block + eol + eol + s.slice(lineStart);
            }
        }
        if (!/\/cms\.css\?v=/.test(s)) s = s.replace('</head>', `    <link rel="stylesheet" href="/cms.css?v=0">${eol}</head>`);
        if (!/\/cms\.js\?v=/.test(s)) s = s.replace('</body>', `    <script src="/cms.js?v=0" defer></script>${eol}</body>`);
        return s;
    });
}

patch('sitemap.xml', (src, eol) => {
    if (src.includes('<!--CMS:sitemap:start-->')) return src;
    return src.replace('</urlset>', `  <!--CMS:sitemap:start-->${eol}  <!--CMS:sitemap:end-->${eol}</urlset>`);
});

console.log(touched ? `Готово, файлов обновлено: ${touched}` : 'Всё уже установлено');
