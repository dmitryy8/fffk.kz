/* Собирает шаблон страницы-материала из существующей страницы сайта.
   Запуск: node admin/tools/make-template.js [news28.html]
   Берётся шапка, меню, подвал и общие стили; содержимое статьи заменяется плейсхолдерами. */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const SRC = process.argv[2] || 'news28.html';
let doc = fs.readFileSync(path.join(ROOT, SRC), 'utf8').replace(/\r\n/g, '\n');

function cut(from, to, repl, label) {
  const a = doc.indexOf(from);
  const b = doc.indexOf(to, a + 1);
  if (a < 0 || b < 0) throw new Error('Не найдена граница: ' + label);
  doc = doc.slice(0, a) + repl + doc.slice(b);
}

/* <title> и все мета-теги до favicon -> плейсхолдеры */
cut('<title', '        <!-- Favicon -->', '{{HEAD_META}}\n    \n', 'head-meta');

/* стили конкретной статьи (a28) — они не нужны, у материалов свой cms.css */
const cssFrom = doc.search(/ {8}\/\* --- Статья [^\n]*---? \*\/\n/);
const cssTo = doc.indexOf('        /* Контент страницы */');
if (cssFrom < 0 || cssTo < 0) throw new Error('Не найден блок CSS статьи');
doc = doc.slice(0, cssFrom) + doc.slice(cssTo);

/* содержимое статьи */
cut('    <!-- Контент страницы -->', '    <!-- Футер -->', '    <!-- Контент страницы -->\n{{ARTICLE}}\n\n', 'article');

/* у шапки на новостных страницах опечатка в ключах перевода */
doc = doc.replace('data-translate="fed_kz"', 'data-translate="fed_name_kz"')
         .replace('data-translate="fed_ru"', 'data-translate="fed_name_ru"')
         .replace('data-translate="fed_en"', 'data-translate="fed_name_en"');

doc = doc.replace('</head>', '{{HEAD_EXTRA}}\n</head>').replace('</body>', '{{BODY_EXTRA}}\n</body>');

if (/a2[0-9]\b|a28/.test(doc.replace(/data-[a-z-]+/g, ''))) {
  console.warn('Внимание: в шаблоне остались упоминания классов статьи (a2x)');
}
for (const p of ['{{HEAD_META}}', '{{ARTICLE}}', '{{HEAD_EXTRA}}', '{{BODY_EXTRA}}']) {
  if (!doc.includes(p)) throw new Error('Нет плейсхолдера ' + p);
}
fs.writeFileSync(path.join(ROOT, 'admin', 'templates', 'page.html'), doc, 'utf8');
console.log('Шаблон записан:', doc.length, 'символов, из', SRC);
