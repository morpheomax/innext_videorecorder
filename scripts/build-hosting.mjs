/**
 * Builds the site for the production domain and leaves it ready to upload:
 *   hosting/public_html/        -> contents to copy into the hosting folder
 *   hosting/studio-recorder.zip -> same contents, for cPanel "Extract"
 *
 * Usage: npm run build:hosting  (PUBLIC_SITE_URL overrides the domain)
 */
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, rmSync, statSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const site = process.env.PUBLIC_SITE_URL || 'https://video.innext.cl';
const out = join(root, 'hosting');
const publicHtml = join(out, 'public_html');
const zipPath = join(out, 'studio-recorder.zip');

console.log(`Compilando para ${site} ...`);
execFileSync('npx', ['astro', 'build'], { cwd: root, stdio: 'inherit', env: { ...process.env, PUBLIC_SITE_URL: site } });

rmSync(publicHtml, { recursive: true, force: true });
rmSync(zipPath, { force: true });
mkdirSync(out, { recursive: true });
cpSync(join(root, 'dist'), publicHtml, { recursive: true });

if (!existsSync(join(publicHtml, '.htaccess'))) {
  throw new Error('Falta .htaccess en la salida (deberia venir de public/.htaccess).');
}

function folderSize(path) {
  return readdirSync(path, { withFileTypes: true }).reduce((total, entry) => {
    const full = join(path, entry.name);
    return total + (entry.isDirectory() ? folderSize(full) : statSync(full).size);
  }, 0);
}

let zipped = false;
try {
  // -X: no extra attributes. Includes dotfiles (.htaccess).
  execFileSync('zip', ['-rqX', zipPath, '.'], { cwd: publicHtml, stdio: 'inherit' });
  zipped = true;
} catch {
  console.warn('No se encontro el comando "zip": sube la carpeta public_html directamente.');
}

writeFileSync(
  join(out, 'LEEME.txt'),
  `Studio Recorder - archivos listos para ${site}
Generado: ${new Date().toISOString()}

CONTENIDO
  public_html/            Todo el sitio. Su CONTENIDO va dentro de la carpeta publica del dominio.
  studio-recorder.zip     El mismo contenido comprimido, para subir y extraer en cPanel.

SUBIR CON CPANEL (recomendado)
  1. cPanel > Administrador de archivos > abre la carpeta raiz del dominio o subdominio
     (para video.innext.cl suele ser public_html/video o la carpeta que indique
     cPanel > Dominios). Si el dominio apunta a public_html, usa public_html.
  2. Borra los archivos de una version anterior (si existen).
  3. Cargar > studio-recorder.zip. Luego clic derecho sobre el zip > Extraer.
  4. Borra el zip del servidor.
  5. Activa "Mostrar archivos ocultos" y confirma que existe .htaccess.

SUBIR POR FTP / SFTP
  Sube el CONTENIDO de public_html/ (no la carpeta en si), incluido el archivo oculto .htaccess.

REQUISITOS DEL SERVIDOR
  - HTTPS activo (cPanel > SSL/TLS Status > AutoSSL). Sin HTTPS el navegador bloquea
    camara, microfono, captura de pantalla y almacenamiento local.
  - Apache con mod_rewrite y mod_headers (estandar en cPanel).

VERIFICAR
  - Abre ${site}/studio/ en Chrome o Edge: debe pedir permisos de pantalla al grabar.
  - DevTools > Network: los archivos .js deben llegar como text/javascript y .wasm
    como application/wasm.

ACTUALIZAR
  Ejecuta "npm run build:hosting" en el proyecto y vuelve a subir. Los videos de los
  usuarios no se pierden: viven en su navegador, no en el servidor.
`,
);

const sizeMb = (folderSize(publicHtml) / 1024 / 1024).toFixed(1);
console.log(`\nListo: ${publicHtml} (${sizeMb} MB)${zipped ? `\n       ${zipPath}` : ''}\n       ${join(out, 'LEEME.txt')}`);
