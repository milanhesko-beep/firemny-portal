// Zostaví FiremnyPortal.exe pre Windows (Node.js Single Executable Application).
// Použitie: node local/build.js   → výsledok v dist/FiremnyPortal.exe
// Potrebuje internet na stiahnutie node.exe (rovnaká verzia ako lokálny node) a balíčka postject.
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process'), https = require('https');
const ROOT = path.join(__dirname, '..'), DIST = path.join(ROOT, 'dist');
fs.mkdirSync(DIST, { recursive: true });
const assets = ['index.html', 'manifest.json', 'icon-192.png', 'icon-512.png', 'local/client.js'];
const embed = {}; for (const a of assets) embed[a] = fs.readFileSync(path.join(ROOT, a)).toString('base64');
const main = path.join(DIST, 'sea-main.js');
fs.writeFileSync(main, 'global.FP_EMBED=' + JSON.stringify(embed) + ';\n' + fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8'));
fs.writeFileSync(path.join(DIST, 'sea-config.json'), JSON.stringify({ main, output: path.join(DIST, 'sea-prep.blob'), disableExperimentalSEAWarning: true, useCodeCache: false, useSnapshot: false }));
execFileSync(process.execPath, ['--experimental-sea-config', path.join(DIST, 'sea-config.json')], { stdio: 'inherit' });
const exe = path.join(DIST, 'FiremnyPortal.exe'), nodeExe = path.join(DIST, 'node-' + process.version + '-win-x64.exe');
const get = (u, f) => new Promise((ok, ko) => https.get(u, r => { if (r.statusCode >= 300 && r.headers.location) return get(r.headers.location, f).then(ok, ko); if (r.statusCode !== 200) return ko(new Error(u + ' ' + r.statusCode)); const w = fs.createWriteStream(f); r.pipe(w); w.on('finish', ok); }).on('error', ko));
(async () => {
  if (!fs.existsSync(nodeExe)) { console.log('Sťahujem node.exe ' + process.version); await get(`https://nodejs.org/dist/${process.version}/win-x64/node.exe`, nodeExe); }
  fs.copyFileSync(nodeExe, exe);
  execFileSync('npx', ['--yes', 'postject@1.0.0-alpha.6', exe, 'NODE_SEA_BLOB', path.join(DIST, 'sea-prep.blob'), '--sentinel-fuse', 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2'], { stdio: 'inherit' });
  console.log('Hotovo: ' + exe);
})().catch(e => { console.error(e); process.exit(1); });
