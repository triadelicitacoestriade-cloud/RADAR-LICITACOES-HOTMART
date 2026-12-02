import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';

const output = new URL('./assets/', import.meta.url);
await mkdir(output, { recursive: true });
const assets = ['index.html', 'auth.js', 'app.js', 'admin.js', 'style.css', 'logo-triade.png'];
await Promise.all(assets.map(file => copyFile(new URL('../' + file, import.meta.url), new URL(file, output))));
const home = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const registration = home
  .replace('<title>Radar de Licitações · Tríade</title>', '<title>Criar conta · Radar de Licitações Tríade</title>')
  .replace('<section id="sales-page"', '<section id="sales-page" hidden')
  .replace('class="auth-page" hidden', 'class="auth-page"')
  .replace('Acesso ao Radar de Licitações</h1>', 'Crie sua conta no Radar</h1>')
  .replace('<form id="auth-form">', '<form id="auth-form" hidden>');
await writeFile(new URL('cadastro.html', output), registration);
await writeFile(new URL('_headers', output),
  '/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: strict-origin-when-cross-origin\n');
