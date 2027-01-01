// Checks that every Tauri API the page calls is allowed by src-tauri/capabilities, after a build has written src-tauri/gen/schemas: node tools/check-permissions.mjs
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const manifests = 'src-tauri/gen/schemas/acl-manifests.json';
if (!existsSync(manifests)) throw Error(`${manifests} is missing: build the app first (cargo build or cargo test).`);
const acl = JSON.parse(readFileSync(manifests, 'utf8'));

const granted = new Set(), denied = new Set(), seen = new Set();
const pluginOf = name => acl[`core:${name}`] ? `core:${name}` : name;
function grant(id, within = '__app-acl__') {
  const at = id.lastIndexOf(':'), plugin = at < 0 ? within : id.slice(0, at), name = at < 0 ? id : id.slice(at + 1);
  if (seen.has(`${plugin}:${name}`)) return;
  seen.add(`${plugin}:${name}`);
  const manifest = acl[plugin];
  if (!manifest) throw Error(`The capabilities grant ${id}, but no plugin ${plugin} is built into the app.`);
  const set = name === 'default' ? manifest.default_permission : manifest.permission_sets?.[name];
  if (set) return set.permissions.forEach(inner => grant(inner, plugin));
  const permission = manifest.permissions?.[name];
  if (!permission) throw Error(`The capabilities grant ${id}, which ${plugin} doesn't define.`);
  for (const command of permission.commands?.allow ?? []) granted.add(`${plugin}|${command}`);
  for (const command of permission.commands?.deny ?? []) denied.add(`${plugin}|${command}`);
}
for (const file of readdirSync('src-tauri/capabilities').filter(name => name.endsWith('.json')))
  for (const entry of JSON.parse(readFileSync(join('src-tauri/capabilities', file), 'utf8')).permissions)
    grant(typeof entry === 'string' ? entry : entry.identifier);

function inside(text, start) {
  let depth = 0;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (c === '"' || c === "'" || c === '`') for (i++; text[i] !== c; i++) { if (text[i] === '\\') i++; }
    else if (c === '/' && text[i + 1] === '/') i = text.indexOf('\n', i);
    else if (c === '/' && text[i + 1] === '*') i = text.indexOf('*/', i) + 1;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return text.slice(start + 1, i);
  }
  throw Error(`Unclosed { at: ${text.slice(start, start + 60)}`);
}

const modules = new Map();
function load(file) {
  if (modules.has(file)) return modules.get(file);
  const text = readFileSync(file, 'utf8'), functions = new Map(), classes = new Map(), imports = new Map();
  for (const m of text.matchAll(/^(?:export )?(?:async )?function\s*\*?\s*(\w+)\s*\([^)]*\)\s*\{/gm))
    functions.set(m[1], inside(text, m.index + m[0].length - 1));
  for (const m of text.matchAll(/^class (\w+)(?: extends (\w+))? \{/gm)) {
    const body = inside(text, m.index + m[0].length - 1), methods = new Map();
    for (const method of body.matchAll(/^ {4}(?:static )?(?:async )?(\w+)\s*\([^)]*\)\s*\{/gm))
      if (!methods.has(method[1])) methods.set(method[1], inside(body, method.index + method[0].length - 1));
    classes.set(m[1], { base: m[2], methods });
  }
  for (const m of text.matchAll(/^import \{([^}]*)\} from '(\.[^']+)'/gm))
    for (const name of m[1].split(',').map(part => part.trim().split(/\s+as\s+/)[0]).filter(Boolean))
      imports.set(name, join(dirname(file), m[2]));
  const module = { file, functions, classes, imports };
  modules.set(file, module);
  return module;
}

function commands(module, body, owner, trail = new Set()) {
  const found = new Set();
  for (const m of body.matchAll(/invoke\(\s*['"]plugin:([\w-]+)\|(\w+)['"]/g)) found.add(`${pluginOf(m[1])}|${m[2]}`);
  for (const m of body.matchAll(/this\.(\w+)\(/g)) for (const c of methodCommands(module, owner, m[1], trail)) found.add(c);
  for (const m of body.matchAll(/(?<![.\w])(\w+)\(/g)) for (const c of functionCommands(module, m[1], trail)) found.add(c);
  return found;
}
function functionCommands(module, name, trail) {
  const key = `${module.file}#${name}`;
  if (trail.has(key)) return [];
  if (module.functions.has(name)) return commands(module, module.functions.get(name), null, new Set([...trail, key]));
  if (module.imports.has(name)) return functionCommands(load(module.imports.get(name)), name, new Set([...trail, key]));
  return [];
}
function methodCommands(module, owner, name, trail) {
  for (let cls = owner; cls; cls = module.classes.get(cls)?.base) {
    const key = `${module.file}#${cls}.${name}`, body = module.classes.get(cls)?.methods.get(name);
    if (trail.has(key)) return [];
    if (body !== undefined) return commands(module, body, cls, new Set([...trail, key]));
  }
  return [];
}

const packageFile = name => name.startsWith('api/')
  ? `node_modules/@tauri-apps/${name}.js`
  : `node_modules/@tauri-apps/${name}/dist-js/index.js`;
const windows = { getCurrentWindow: 'Window', getCurrentWebviewWindow: 'WebviewWindow', getCurrentWebview: 'Webview' };

const used = [];
for (const entry of readdirSync('src', { recursive: true, withFileTypes: true }).filter(e => e.isFile() && /(?<!\.test)\.(?:tsx?|svelte)$/.test(e.name))) {
  const path = join(entry.parentPath, entry.name).replace(/\\/g, '/'), text = readFileSync(path, 'utf8');
  for (const m of text.matchAll(/import \{([^}]*)\} from ['"]@tauri-apps\/([\w/-]+)['"]/g)) {
    if (m[2] === 'api/core') continue;
    const module = load(packageFile(m[2]));
    for (const [name, local] of m[1].split(',').map(part => part.trim()).filter(part => part && !part.startsWith('type '))
      .map(part => part.split(/\s+as\s+/))) {
      const alias = local ?? name;
      if (windows[name]) {
        const owner = windows[name], handles = [...text.matchAll(new RegExp(`(?:const|let)\\s+(\\w+)\\s*=\\s*${alias}\\(\\)`, 'g'))].map(h => h[1]);
        const calls = [...text.matchAll(new RegExp(`\\b${alias}\\(\\)\\s*\\.\\s*(\\w+)\\(`, 'g'))].map(c => c[1]);
        for (const handle of handles) calls.push(...[...text.matchAll(new RegExp(`\\b${handle}\\s*\\.\\s*(\\w+)\\(`, 'g'))].map(c => c[1]));
        for (const method of calls) used.push({ where: path, api: `${owner}.${method}`, commands: methodCommands(module, owner, method, new Set()) });
      } else used.push({ where: path, api: `${m[2]} ${name}`, commands: functionCommands(module, name, new Set()) });
    }
  }
}

const problems = [];
let checked = 0;
if (acl['__app-acl__']) {
  const core = readdirSync('src-tauri/src', { recursive: true, withFileTypes: true }).filter(e => e.isFile() && e.name.endsWith('.rs'))
    .map(e => readFileSync(join(e.parentPath, e.name), 'utf8')).join('\n');
  const commands = /generate_handler!\s*\[([^\]]*)\]/.exec(core)?.[1].split(',').map(path => path.trim().split('::').pop()).filter(Boolean);
  if (!commands) throw Error('No generate_handler! in src-tauri/src.');
  used.push(...commands.map(name => ({ where: 'src-tauri/src', api: name, commands: [`__app-acl__|${name}`] })));
}
for (const { where, api, commands: needed } of used)
  for (const command of needed) {
    checked++;
    if (!granted.has(command) || denied.has(command)) problems.push(`${where}: ${api} runs ${command}, which src-tauri/capabilities doesn't allow`);
  }
if (problems.length) {
  console.log('FAIL permissions  Tauri API calls == capabilities');
  for (const problem of [...new Set(problems)]) console.log(`    ${problem}`);
  process.exit(1);
}
console.log(`ok   permissions  Tauri API calls == capabilities (${checked} commands from ${used.length} calls)`);
