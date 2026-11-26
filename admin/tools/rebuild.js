/* Пересобирает всё, что создано админкой: страницы, карточки, альбомы, sitemap.
   Запускайте после правок cms.css / cms.js / шаблона, чтобы обновить версию файлов на страницах.
   Запуск: node admin/tools/rebuild.js */
const path = require('path');
const fs = require('fs');
const { makeStore } = require('../lib/store');
const { makeBuilder } = require('../lib/build');

const ROOT = path.resolve(process.env.FFFK_ROOT || path.join(__dirname, '..', '..'));
let config = { siteUrl: 'https://www.functionalfitness.kz' };
try { config = Object.assign(config, JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'config.json'), 'utf8'))); } catch (e) { /* значения по умолчанию */ }

const store = makeStore(ROOT);
const r = makeBuilder(ROOT, config, store).rebuildAll();
console.log(r.changed.length ? 'Обновлено:\n  ' + r.changed.join('\n  ') : 'Всё уже актуально.');
r.warnings.forEach((w) => console.log('Внимание:', w));
