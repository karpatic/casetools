import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const docs = new URL('../docs/', import.meta.url);
const readText = (path) => readFileSync(new URL(path, docs), 'utf8');

const entryPoints = {
    'index.html': [
        /(<meta name="casetools-release" content=")[a-z0-9]+(")/g,
        /(\.\/rsc\/bundless\.sucrase\.min\.js\?v=)[a-z0-9]+(")/g,
        /(\.\/components\/App\.jsx\?v=)[a-z0-9]+(")/g,
    ],
    'pdfjs-case-viewer.html': [
        /(\.\/utils\/pdf\/pdfjsViewerLoader\.js\?v=)[a-z0-9]+(')/g,
        /(\.\/utils\/pdf\/pdfjsCaseViewerBridge\.js\?v=)[a-z0-9]+(')/g,
    ],
};

function stampEntryPoint(html, path, version) {
    for (const field of entryPoints[path]) {
        if ([...html.matchAll(field)].length !== 1) {
            throw new Error(`Expected exactly one release marker for ${field} in ${path}`);
        }
        html = html.replace(field, (_, start, end) => `${start}${version}${end}`);
    }
    return html;
}

const codeFiles = ['components/', 'utils/', 'rsc/'].flatMap(directory =>
    readdirSync(new URL(directory, docs), { recursive: true, withFileTypes: true })
        .filter(entry => entry.isFile() && /\.(?:jsx?|mjs)$/.test(entry.name))
        .map(entry => {
            const parent = entry.parentPath.slice(fileURLToPath(docs).length).replaceAll('\\', '/');
            return `${parent}/${entry.name}`;
        }),
);

const hash = createHash('sha256');
for (const path of [...codeFiles, ...Object.keys(entryPoints)].sort()) {
    const source = readText(path).replace(/\r\n/g, '\n');
    const content = Object.hasOwn(entryPoints, path) ? stampEntryPoint(source, path, 'release') : source;
    hash.update(path).update('\0').update(content).update('\0');
}
const version = hash.digest('hex').slice(0, 16);
const check = process.argv.includes('--check');

for (const path of Object.keys(entryPoints)) {
    const current = readText(path);
    const stamped = stampEntryPoint(current, path, version);
    if (stamped === current) continue;
    if (check) {
        console.error(`${path} has an outdated release version. Run npm run release:prepare.`);
        process.exitCode = 1;
    } else {
        writeFileSync(new URL(path, docs), stamped);
    }
}
