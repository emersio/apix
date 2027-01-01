// Regenerate THIRD_PARTY_NOTICES.txt whenever package-lock.json or src-tauri/Cargo.lock changes: node tools/notices.mjs
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { inflateRawSync } from 'node:zlib';

const commits = {
  'winapi-i686-pc-windows-gnu 0.4.0': '9497609ef44cc9bcd16cd2411c0ee6ccaf5483aa',
  'winapi-x86_64-pc-windows-gnu 0.4.0': '9497609ef44cc9bcd16cd2411c0ee6ccaf5483aa',
};
const unfiled = {
  'io_tee 0.1.1': 'Apache-2.0',
};
const terms = {
  '0BSD': { name: 'BSD Zero Clause License', wording: /Permission to use, copy, modify, and\/or distribute this software for any/ },
  'Apache-2.0': { name: 'Apache License 2.0', wording: /Apache License\s+Version 2\.0/ },
  'BSD-2-Clause': { name: 'BSD 2-Clause "Simplified" License', wording: /Redistribution and use in source and binary forms(?![\s\S]*Neither the name)/ },
  'BSD-3-Clause': { name: 'BSD 3-Clause "New" or "Revised" License', wording: /Neither the name/ },
  'BSL-1.0': { name: 'Boost Software License 1.0', wording: /Boost Software License - Version 1\.0/ },
  'CC0-1.0': { name: 'Creative Commons Zero v1.0 Universal', wording: /CC0 1\.0 Universal/ },
  'EPL-2.0': { name: 'Eclipse Public License 2.0', wording: /Eclipse Public License - v 2\.0/ },
  ISC: { name: 'ISC License', wording: /Permission to use, copy, modify, and\/?or distribute this software for any purpose with or without fee is hereby granted, provided that/ },
  MIT: { name: 'MIT License', wording: /Permission is hereby granted, free of charge/ },
  'OFL-1.1': { name: 'SIL Open Font License 1.1', wording: /SIL Open Font License,? Version 1\.1/i },
  'MPL-2.0': { name: 'Mozilla Public License 2.0', wording: /Mozilla Public License,? [Vv]ersion 2\.0/ },
  Zlib: { name: 'zlib License', wording: /This software is provided 'as-is'/ },
};
const own = {
  'GPL-3.0-or-later': 'the GNU General Public License, version 3 or later',
  MIT: 'the MIT License',
};
const blank = /^.*<(?:year|copyright holders?|owner)>.*$/m;
const says = (id, text) => terms[id]?.wording.test(text.replace(/\s+/g, ' '));

const clean = text => text.replace(/^﻿/, '').replace(/\r\n?/g, '\n').replace(/^\s*\n/, '').trimEnd();
const label = crate => `${crate.name} ${crate.version}`;
const github = path => `https://raw.githubusercontent.com/${path}`;

async function fetchFile(url, options) {
  const response = await fetch(url, options);
  if (response.status === 404) return null;
  if (!response.ok) throw Error(`${response.status} ${url}`);
  return response;
}
async function download(url) {
  const response = await fetchFile(url);
  if (!response) throw Error(`404 ${url}`);
  return clean(await response.text());
}
function found(text, pattern, what) {
  const match = pattern.exec(text);
  if (!match) throw Error(`Could not find ${what}.`);
  return match[1];
}

async function nugetTexts(id, version, names) {
  const name = id.toLowerCase(), url = `https://api.nuget.org/v3-flatcontainer/${name}/${version}/${name}.${version}.nupkg`;
  const head = await fetchFile(url, { method: 'HEAD' });
  if (!head) throw Error(`${id} ${version} is not on NuGet.`);
  const size = Number(head.headers.get('content-length'));
  const bytes = async (start, length) => {
    const response = await fetchFile(url, { headers: { Range: `bytes=${start}-${start + length - 1}` } });
    if (response?.status !== 206) throw Error(`${url} does not serve ranges.`);
    return Buffer.from(await response.arrayBuffer());
  };
  const tail = await bytes(size - 22, 22);
  if (tail.readUInt32LE(0) !== 0x06054b50) throw Error(`${url} has no zip directory at its end.`);
  const directory = await bytes(tail.readUInt32LE(16), tail.readUInt32LE(12));
  const texts = new Map();
  for (let at = 0; at < directory.length;) {
    const nameEnd = at + 46 + directory.readUInt16LE(at + 28), entry = directory.toString('utf8', at + 46, nameEnd);
    if (names.includes(entry)) {
      const offset = directory.readUInt32LE(at + 42), header = await bytes(offset, 30);
      const data = await bytes(offset + 30 + header.readUInt16LE(26) + header.readUInt16LE(28), directory.readUInt32LE(at + 20));
      texts.set(entry, clean((directory.readUInt16LE(at + 10) === 8 ? inflateRawSync(data) : data).toString('utf8')));
    }
    at = nameEnd + directory.readUInt16LE(at + 30) + directory.readUInt16LE(at + 32);
  }
  return names.map(entry => {
    if (!texts.has(entry)) throw Error(`${url} has no ${entry}.`);
    return texts.get(entry);
  });
}

async function repositoryFile(crate, path) {
  const repository = /^https:\/\/github\.com\/([^/]+\/[^/]+?)(?:\.git)?\/?$/.exec(crate.repository ?? '')?.[1];
  const vcs = join(dirname(crate.manifest_path), '.cargo_vcs_info.json');
  const info = existsSync(vcs) ? JSON.parse(readFileSync(vcs, 'utf8')) : {};
  const commit = info.git?.sha1 ?? commits[label(crate)];
  if (!repository || !commit) throw Error(`${label(crate)} doesn't say which GitHub commit it was published from.`);
  for (const dir of info.path_in_vcs ? [`${info.path_in_vcs}/`, ''] : ['']) {
    const response = await fetchFile(github(`${repository}/${commit}/${dir}${path}`));
    if (response) return clean(await response.text());
  }
  return null;
}

function localLicense(dir, id) {
  const kind = id.split('-')[0].toLowerCase();
  const named = pattern => readdirSync(dir).filter(file => pattern.test(file) && !/\.(spdx|[cm]?js|ts|json)$/i.test(file));
  const licenses = named(/^(licen[cs]e|copying)/i), files = licenses.length ? licenses : named(/^(authors|copyright)/i);
  const file = files.length === 1 ? files[0] : files.find(name => name.toLowerCase().includes(kind));
  if (file) return clean(readFileSync(join(dir, file), 'utf8'));
  if (files.length) throw Error(`No ${id} text among ${files.join(', ')} in ${dir}.`);
  return null;
}

async function crateLicense(crate, { id, text }) {
  let found = localLicense(dirname(crate.manifest_path), id);
  for (const path of [`LICENSE-${id.split('-')[0]}`, `LICENSE_${id.split('-')[0]}`, 'LICENSE', 'LICENSE.md', `LICENSES/${id}.txt`])
    found ??= await repositoryFile(crate, path);
  if (!found) throw Error(`${label(crate)} has no license file.`);
  const choices = / AND /.test(crate.license) ? [] : crate.license.split(' OR ');
  const chosen = [id, ...choices].find(choice => says(choice, found));
  if (chosen) return { name: terms[chosen].name, text: found };
  if (id !== 'MIT' || !/\bMIT\b/.test(found)) throw Error(`${label(crate)}'s license file isn't ${id}.`);
  return { name: terms.MIT.name, text: `${found}\n\n${clean(text).replace(blank, '').replace(/\n{3,}/g, '\n\n')}` };
}

const about = JSON.parse(execFileSync('cargo', ['about', 'generate', '--locked', '--fail', '--manifest-path',
  'src-tauri/Cargo.toml', '-c', 'src-tauri/about.toml', '--format', 'json'],
  { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'inherit'] }));
const crates = new Map(about.crates.map(({ package: crate }) => [crate.name, crate]));
const crateNamed = name => {
  if (!crates.has(name)) throw Error(`${name} is not among the app's crates.`);
  return crates.get(name);
};

function standardLicense(crate, id) {
  const license = about.licenses.find(item => item.id === id && !item.source_path);
  if (!license || !crate.license.split(' OR ').includes(id)) throw Error(`${label(crate)} can't be credited under the standard ${id} text.`);
  return { name: license.name, text: clean(license.text) };
}

const unfilledAppendix = /\s*(?:END OF TERMS AND CONDITIONS)?\s*(?:APPENDIX: How to apply the Apache License to your work\.[\s\S]{0,800}Copyright [[{]yyyy[\]}] [[{]name of copyright owner[\]}][\s\S]{0,700}limitations under the License\.)?\s*$/;
const sameText = text => text.replace(unfilledAppendix, '').replace(/\s+/g, ' ').trim();

function grouped(entries) {
  const byText = new Map();
  for (const [heading, text] of entries) {
    const group = byText.get(sameText(text)) ?? { text, headings: new Set() };
    byText.set(sameText(text), group);
    group.headings.add(heading);
  }
  return [...byText.values()].map(({ text, headings }) => [[...headings].sort().join('\n'), text]).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

const rust = [];
for (const license of about.licenses)
  for (const { crate } of license.used_by) {
    const { name, text } = license.source_path ? { name: license.name, text: clean(license.text) }
      : unfiled[label(crate)] ? standardLicense(crate, unfiled[label(crate)]) : await crateLicense(crate, license);
    if (blank.test(text)) throw Error(`${label(crate)}'s license is a template: ${blank.exec(text)[0].trim()}`);
    rust.push([`${crate.name} — ${name}`, text]);
  }
if (crates.has('libgit2-sys'))
  rust.push(['libgit2, built into the app by libgit2-sys — libgit2 license',
    clean(readFileSync(join(dirname(crateNamed('libgit2-sys').manifest_path), 'libgit2', 'COPYING'), 'utf8'))]);

const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
const npm = [];
for (const [dir, entry] of Object.entries(lock.packages)) {
  const name = dir.split('node_modules/').pop();
  if (!dir || entry.dev || name.startsWith('@types/')) continue;
  const ids = (entry.license ?? JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).license ?? '').replace(/[()]/g, '').split(' OR ');
  let text = localLicense(dir, ids[0]);
  if (!text && name.startsWith('@tauri-apps/plugin-')) text = localLicense(dirname(crateNamed(name.replace('@tauri-apps/', 'tauri-')).manifest_path), ids[0]);
  if (!text) throw Error(`${name} has no license file.`);
  const id = ids.find(choice => says(choice, text)) ?? ids.join(' OR ');
  npm.push([`${name} — ${terms[id]?.name ?? id}`, text]);
}

const loader = crateNamed('webview2-com-sys');
const webview2 = found(await repositoryFile(loader, 'crates/update-bindings/src/main.rs') ?? '', /WEBVIEW2_VERSION: &str = "([\d.]+)"/, 'the WebView2 version');
const [webview2License, webview2Notices] = await nugetTexts('Microsoft.Web.WebView2', webview2, ['LICENSE.txt', 'NOTICE.txt']);
const extra = existsSync('tools/notices-extra.mjs') ? await import(pathToFileURL('tools/notices-extra.mjs').href) : {};
const native = [
  ...(await extra.native?.({ crateNamed, download, found, github, nugetTexts, repositoryFile }) ?? []),
  ['WebView2 loader — BSD 3-Clause License\nWindows only', webview2License],
  ['WebView2 loader — third-party notices\nWindows only', webview2Notices],
  ['Rust standard library — MIT License', await download(github('rust-lang/rust/stable/LICENSE-MIT'))],
];

const credited = new Set(about.crates.map(({ package: crate }) => crate.name));
const unbuilt = [...new Set(readFileSync('src-tauri/Cargo.lock', 'utf8').split('[[package]]').slice(1)
  .filter(block => /^source = /m.test(block)).map(block => /^name = "(.+)"/m.exec(block)[1])
  .filter(name => !credited.has(name)))].sort();

const product = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8')).productName;
const license = own[JSON.parse(readFileSync('package.json', 'utf8')).license];
if (!license) throw Error(`package.json's license isn't one of: ${Object.keys(own).join(', ')}.`);
const rule = '='.repeat(80);
const section = (title, note, entries) => [rule, title, rule, ...(note ? ['', note] : []),
  ...entries.flatMap(([heading, text]) => ['', '-'.repeat(80), '', heading, '', text])].join('\n');
const preface = existsSync('tools/notices-preface.txt') ? clean(readFileSync('tools/notices-preface.txt', 'utf8')) : null;

writeFileSync('THIRD_PARTY_NOTICES.txt', [
  `${product} third-party notices`,
  `${product} is licensed under ${license}. It includes the software below, under the licenses given with each.`,
  ...(preface ? [[rule, 'Adapted source and material', rule, '', preface].join('\n')] : []),
  section('Native libraries', '', native),
  ...(npm.length ? [section('JavaScript packages', '', grouped(npm))] : []),
  section('Rust libraries', 'The source of each library is at https://crates.io/crates/<name>.', grouped(rust)),
  rule,
  `In Cargo.lock but not built into the app: ${unbuilt.join(', ')}.`,
].join('\n\n') + '\n');
