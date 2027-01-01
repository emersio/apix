// Checks that the page and the Rust core stay wired: command names, argument names and event names: node tools/check-contract.mjs
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const files = (dir, ext) => readdirSync(dir, { recursive: true, withFileTypes: true })
  .filter(entry => entry.isFile() && ext.test(entry.name) && !/\.test\.tsx?$/.test(entry.name))
  .map(entry => readFileSync(join(entry.parentPath, entry.name), 'utf8').replace(/^\s*\/\/.*$/gm, ''));
const pages = files('src', /\.(?:tsx?|svelte)$/), page = pages.join('\n');
const core = files('src-tauri/src', /\.rs$/).join('\n').replace(/'[a-z_]+\b(?!')/g, '');

const close = { '(': ')', '[': ']', '{': '}', '<': '>' };
function inside(text, start) {
  const stack = [];
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (c === '"' || c === "'" || c === '`') {
      for (i++; text[i] !== c; i++) if (text[i] === '\\') i++;
    } else if (close[c] && (c !== '<' || stack.length === 0 || stack.at(-1) === '>')) stack.push(close[c]);
    else if (c === stack.at(-1) && (c !== '>' || text[i - 1] !== '=')) {
      stack.pop();
      if (!stack.length) return [text.slice(start + 1, i), i + 1];
    }
  }
  throw Error(`Unclosed ${text[start]} at: ${text.slice(start, start + 60)}`);
}
function parts(text, angles) {
  const out = [];
  let depth = 0, from = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"' || c === "'" || c === '`') for (i++; text[i] !== c; i++) { if (text[i] === '\\') i++; }
    else if ('([{'.includes(c) || (angles && c === '<')) depth++;
    else if (')]}'.includes(c) || (angles && c === '>' && text[i - 1] !== '-')) depth--;
    else if (c === ',' && depth === 0) { out.push(text.slice(from, i)); from = i + 1; }
  }
  out.push(text.slice(from));
  return out.map(part => part.trim()).filter(Boolean);
}

const calls = (text, name) => [...text.matchAll(new RegExp(`(?<!function\\s+)\\b${name}\\s*(?=[<(])`, 'g'))].map(match => {
  let at = match.index + match[0].length;
  if (text[at] === '<') at = inside(text, at)[1];
  return text[at] === '(' ? parts(inside(text, at)[0], false) : [];
}).filter(args => args.length);
const callers = pages.map(() => new Map([['invoke', true]]));
for (let grown = true; grown;) {
  grown = false;
  pages.forEach((text, i) => {
    const handed = [...callers[i].keys()].flatMap(name => calls(text, name));
    for (const match of text.matchAll(
      /(export\s+)?(?:async\s+)?(?:function\s+(\w+)\s*(?:<\w+>)?|const\s+(\w+)\s*=\s*(?:async\s*)?)(?=\(\s*\w+\s*:)/g)) {
      const [, exported, declared, assigned] = match, name = declared ?? assigned;
      const [first, second] = parts(inside(text, match.index + match[0].length)[0], false).map(param => /^\w+/.exec(param)?.[0]);
      const through = handed.filter(args => args[0] === first);
      if (!through.length) continue;
      const whole = second !== undefined && through.every(args => args[1] === second);
      for (const known of exported ? callers : [callers[i]]) if (!known.has(name)) { known.set(name, whole); grown = true; }
    }
  });
}

const invoked = new Map();
let indirect = false;
const passed = arg => arg === undefined ? [] : arg.startsWith('{') && !/^\{\s*\.\.\./.test(arg)
  ? parts(inside(arg, 0)[0], false).map(entry => /^['"]?([A-Za-z_$][\w$]*)['"]?\s*(?::|$)/.exec(entry)?.[1] ?? null)
  : [null];
const invoke = (command, keys) => invoked.set(command, [...invoked.get(command) ?? [], keys.includes(null) ? null : keys]);
pages.forEach((text, i) => {
  for (const [name, arg, whole] of [...callers[i]].flatMap(([caller, whole]) => calls(text, caller).map(args => [args[0], args[1], whole]))) {
    const command = /^['"]([a-z_]+)['"]$/.exec(name)?.[1];
    if (command) invoke(command, whole ? passed(arg) : [null]);
    else if (/^\w+$/.test(name)) indirect = true;
    else throw Error(`invoke with a command name that is neither a string literal nor a variable: ${name}`);
  }
  for (const match of text.matchAll(/\b(?:command|\w+Command)=["']([a-z_]+)["'](\s+args=(?=\{\{))?/g))
    invoke(match[1], match[2] ? passed(inside(text, match.index + match[0].length)[0].trim()) : [null]);
});

const injected = /^(?:&?(?:tauri::)?(?:ipc::)?)(AppHandle|State|Window|WebviewWindow|Webview|Request)\b/;
const defined = new Map();
for (const match of core.matchAll(/#\[tauri::command[^\]]*\]\s*(?:#\[[^\]]*\]\s*)*(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?fn\s+([a-z_][a-z0-9_]*)\s*(?=[<(])/g)) {
  let at = match.index + match[0].length;
  if (core[at] === '<') at = inside(core, at)[1];
  const params = parts(inside(core, at)[0], true).map(param => /^(?:mut\s+)?([a-z_][a-z0-9_]*)\s*:\s*(.+)$/s.exec(param));
  defined.set(match[1], {
    body: params.some(([, , type]) => /^(?:tauri::)?(?:ipc::)?Request\b/.test(type)),
    params: params.filter(([, , type]) => !injected.test(type))
      .map(([, name, type]) => ({ key: name.replace(/_([a-z])/g, (_, c) => c.toUpperCase()), optional: /^Option\s*</.test(type) })),
  });
}
const handler = /generate_handler!\s*(?=\[)/.exec(core);
if (!handler) throw Error('No generate_handler! in src-tauri/src.');
const registered = parts(inside(core, handler.index + handler[0].length)[0], true).map(path => path.split('::').pop());

if (indirect) for (const name of registered) if (!invoked.has(name) && new RegExp(`['"]${name}['"]`).test(page)) invoke(name, [null]);

const emitted = [...core.matchAll(/\.emit(?:_to\s*\(\s*"[^"]*"\s*,|\s*\()\s*"([a-z0-9_:-]+)"/g)].map(m => m[1]);
const listened = [...page.matchAll(/\blisten\s*(?:<[^(]*>)?\s*\(\s*['"]([a-z0-9_:-]+)['"]/g)].map(m => m[1]);

let failed = false;
function same(label, left, right) {
  const a = [...new Set(left)].sort(), b = [...new Set(right)].sort();
  const onlyLeft = a.filter(x => !b.includes(x)), onlyRight = b.filter(x => !a.includes(x));
  if (!onlyLeft.length && !onlyRight.length) return console.log(`ok   ${label} (${a.length})`);
  failed = true;
  console.log(`FAIL ${label}`);
  for (const x of onlyLeft) console.log(`    < ${x}`);
  for (const x of onlyRight) console.log(`    > ${x}`);
}

same('commands  invoked == generate_handler!', invoked.keys(), registered);
same('commands  generate_handler! == #[tauri::command]', registered, defined.keys());

const wrong = [];
let checked = 0;
for (const [command, calls] of invoked) {
  const fn = defined.get(command);
  if (!fn || fn.body) continue;
  for (const keys of calls) {
    if (!keys) continue;
    checked++;
    for (const key of keys) if (!fn.params.some(p => p.key === key)) wrong.push(`${command}: passes ${key}, which it doesn't take`);
    for (const p of fn.params) if (!p.optional && !keys.includes(p.key)) wrong.push(`${command}: leaves out ${p.key}`);
  }
}
if (wrong.length) { failed = true; console.log('FAIL arguments  invoke keys == command parameters'); for (const w of wrong) console.log(`    ${w}`); }
else console.log(`ok   arguments  invoke keys == command parameters (${checked} calls)`);

same('events    emit(...) == listen(...)', emitted, listened);
process.exit(failed ? 1 : 0);
