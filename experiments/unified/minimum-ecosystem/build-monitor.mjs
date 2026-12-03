import { readFile, writeFile } from 'node:fs/promises';

const output = process.argv[2];
if (!output) throw new Error('Usage: node build-monitor.mjs OUTPUT_HTML');
const read = name => readFile(new URL(name, import.meta.url), 'utf8');
const config = JSON.parse(await read('trial-config.json'));
const files = await Promise.all(['ledger.mjs', 'plant-cycle.mjs', 'food-web.mjs', 'monitor.mjs'].map(read));
const script = 'globalThis.minimumEcosystemConfig = ' + JSON.stringify(config) + ';\n' +
  files.map(source => source.replace(/^import .*;\r?\n/gm, '').replace(/^export /gm, '')).join('\n');
const entry = '<script type="module" src="./monitor.mjs"></script>';
const html = await read('monitor.html');
if (!html.includes(entry)) throw new Error('Monitor entry missing');
await writeFile(output, html.replace(entry, () => '<script type="module">\n' +
  script.replace(/<\/script/gi, '<\\/script') + '\n</script>'));
