// Отдельные страницы /tv/, /play/, /host/ — статический хостинг не умеет маршрутизацию.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
const html = readFileSync('docs/index.html', 'utf8');
for (const page of ['tv', 'play', 'host']) {
  mkdirSync(`docs/${page}`, { recursive: true });
  writeFileSync(`docs/${page}/index.html`, html.replace('<html lang="ru">', `<html lang="ru" data-page="${page}" data-root="../">`).replace(/(src|href)="\.\//g, '$1="../'));
}
writeFileSync('docs/.nojekyll', '');
