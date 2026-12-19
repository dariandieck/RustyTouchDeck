// Writes THIRD-PARTY-LICENSES.txt: the notices of everything that ends up in the .exe, the web
// app and the installer. Fails when a license isn't accepted or a notice can't be found.
// Usage from the repo root, after `npm ci` in ui/ (needs `cargo install --locked cargo-about`):
//   node licenses/generate.mjs           writes the file
//   node licenses/generate.mjs --check   the same, but fails if the committed file was out of date
// The part about Rust's standard library follows the installed toolchain, so --check skips it.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const OUT = path.join(root, 'THIRD-PARTY-LICENSES.txt');
const TARGET = 'x86_64-pc-windows-msvc';
const STD_TITLE = "Rust's standard library";
const WEB_LICENSES = ['MIT', 'ISC', 'BSD-2-Clause', 'BSD-3-Clause', 'Apache-2.0'];
/** Crates published without their license file, texts from their repositories. */
const MISSING_FILES = { include_dir: 'include_dir', include_dir_macros: 'include_dir', dasp_sample: 'dasp_sample' };

const read = (...p) => fs.readFileSync(path.join(...p), 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
const ownText = (name) => read(root, 'licenses', 'texts', `${name}.txt`);
const run = (cmd, args) => execFileSync(cmd, args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 });
const problems = [];

/** A part of the file: packages that refer to numbered license texts, each text only once. */
function part(title, intro, groups) {
  const texts = [];
  const number = (raw) => {
    // Git checks out the vendored license files with CRLF on Windows, also in CI.
    const text = raw.replace(/\r\n?/g, '\n');
    const key = text.replace(/\s+/g, ' ').trim();
    let i = texts.findIndex((t) => t.key === key);
    if (i < 0) i = texts.push({ key, text: text.replace(/[ \t]+$/gm, '').replace(/^\n+|\s+$/g, ''), used: [] }) - 1;
    return i;
  };
  let list = '';
  for (const g of groups) {
    list += `\n${g.title}\n${'-'.repeat(g.title.length)}\n${g.note ? `${g.note}\n` : ''}\n`;
    for (const p of g.packages) {
      if (!p.texts.length) problems.push(`${p.name}: no license text`);
      for (const t of p.texts) if (/<year>|<copyright holders?>/i.test(t)) problems.push(`${p.name}: license text without the copyright holder`);
      const refs = [...new Set(p.texts.map(number))].sort((a, b) => a - b);
      for (const i of refs) if (!texts[i].used.includes(p.name)) texts[i].used.push(p.name);
      const label = `${p.name} ${p.version ?? ''}`.trim();
      list += `${label}\n  License: ${p.license}, texts ${refs.map((i) => `[${i + 1}]`).join(' ')}\n${p.by ? `  By: ${p.by}\n` : ''}  Source: ${p.source}\n`;
    }
  }
  const line = '='.repeat(80);
  const body = texts.map((t, i) => `${line}\n[${i + 1}] ${t.used.join(', ')}\n${line}\n\n${t.text}\n`).join('\n');
  return `${line}\n${title}\n${line}\n\n${intro}\n${list}\n${body}`;
}

// --- Rust crates -------------------------------------------------------------------

/** The file of a chosen license in a crate that cargo-about didn't recognize. */
function licenseFile(dir, id) {
  const files = fs.readdirSync(dir).filter((f) => /^(licen[sc]e|copying)/i.test(f));
  const named = files.find((f) => f.toLowerCase().includes(id.split('-')[0].toLowerCase()));
  const only = files.length === 1 ? files[0] : undefined;
  return named ?? only;
}

function crates() {
  // Through a file: started from PowerShell (as in CI), cargo-about refuses to write to stdout.
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'licenses-'));
  const file = path.join(tmp, 'about.json');
  let about;
  try {
    run('cargo', ['about', '-L', 'error', 'generate', '-c', 'licenses/about.toml', '--fail', '--locked', '--format', 'json', '-o', file]);
    about = JSON.parse(read(file));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  const texts = new Map(about.crates.map((c) => [c.package.id, []]));
  for (const l of about.licenses) {
    for (const { crate } of l.used_by) {
      const dir = path.dirname(crate.manifest_path);
      const add = (t) => texts.get(crate.id).push(t);
      if (l.source_path) {
        add(l.text);
      } else if (MISSING_FILES[crate.name]) {
        add(ownText(MISSING_FILES[crate.name]));
      } else if (licenseFile(dir, l.id)) {
        add(read(dir, licenseFile(dir, l.id)));
      } else if (l.id === 'MPL-2.0') {
        // The MPL text names no one; the copyright stands in the source files.
        const header = read(dir, 'src', 'lib.rs').match(/^(\/\/.*\n)+/)?.[0].replace(/^\/\/ ?/gm, '') ?? '';
        if (!/copyright/i.test(header)) problems.push(`${crate.name}: no copyright notice in src/lib.rs`);
        add(header);
        add(l.text);
      } else {
        problems.push(`${crate.name}: no file for ${l.id}`);
      }
    }
  }
  const packages = about.crates
    .filter((c) => c.package.name !== 'rustytouchdeck')
    .map(({ package: p, license }) => {
      const dir = path.dirname(p.manifest_path);
      for (const f of fs.readdirSync(dir).filter((f) => /^(copyright|notice)/i.test(f))) texts.get(p.id).push(read(dir, f));
      const vendored = !p.source;
      return {
        name: p.name,
        version: p.version,
        license,
        by: p.authors.map((a) => a.replace(/\s*<[^>]*>/, '').replace(/@.*/, '').trim()).filter(Boolean).join(', '),
        source: `https://crates.io/crates/${p.name}/${p.version}${vendored ? ` (changed copy in ${path.relative(root, dir).replaceAll('\\', '/')}/ of RustyTouchDeck's source code)` : ''}`,
        texts: texts.get(p.id),
      };
    });
  return packages.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : a.version < b.version ? -1 : 1));
}

// --- Web app -----------------------------------------------------------------------

function webPackages() {
  const modules = path.join(root, 'ui', 'node_modules');
  const lock = JSON.parse(read(root, 'ui', 'package-lock.json')).packages;
  const entry = (name, text) => {
    const pkg = JSON.parse(read(modules, name, 'package.json'));
    if (pkg.version !== lock[`node_modules/${name}`].version) problems.push(`${name}: installed version differs from package-lock.json, run npm ci`);
    if (!WEB_LICENSES.includes(pkg.license)) problems.push(`${name}: license ${pkg.license} is not accepted`);
    return { name, version: pkg.version, license: pkg.license, source: `https://www.npmjs.com/package/${name}/v/${pkg.version}`, texts: [text ?? read(modules, name, 'LICENSE')] };
  };
  const shipped = Object.entries(lock).filter(([p, v]) => p && !v.dev && !v.devOptional && !v.optional);
  const packages = shipped.map(([p]) => entry(p.replace(/^.*node_modules\//, '')));
  // The bundler adds small helpers of its own to the bundle.
  packages.push(entry('rolldown'), entry('vite', read(modules, 'vite', 'LICENSE.md').split(/^# Licenses of bundled/m)[0].replace(/^#.*\n.*\n/, '')));
  return packages.sort((a, b) => (a.name < b.name ? -1 : 1));
}

// --- Rust's standard library ---------------------------------------------------------

function standardLibrary() {
  const sysroot = run('rustc', ['--print', 'sysroot']).trim();
  const version = run('rustc', ['--version']).split(' ')[1];
  const entities = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
  const plain = (html) => html.replace(/<[^>]*>/g, '').replace(/&#(\d+);|&#x([0-9a-f]+);|&(\w+);/gi, (m, d, x, n) => (d ? String.fromCodePoint(+d) : x ? String.fromCodePoint(parseInt(x, 16)) : (entities[n] ?? m)));
  const html = read(sysroot, 'share', 'doc', 'rust', 'COPYRIGHT-library.html');
  const [own, deps] = html.split(/<h2 id="out-of-tree-dependencies">/);
  // Crates the library links on this target, from the files the toolchain ships for it.
  const linked = new Set(fs.readdirSync(path.join(sysroot, 'lib', 'rustlib', TARGET, 'lib')).map((f) => f.match(/^lib(.+)-[0-9a-f]+\.rlib$/)?.[1]).filter(Boolean));
  const packages = [];
  for (const block of deps.split(/<h3>/).slice(1)) {
    const [, name, v] = plain(block.slice(0, block.indexOf('</h3>'))).trim().match(/([\w-]+?)-(\d.*)$/);
    if (!linked.has(name.replaceAll('-', '_'))) continue;
    const notices = [...block.matchAll(/<summary><code>(.*?)<\/code><\/summary>\s*<pre>([\s\S]*?)<\/pre>/g)].map((m) => ({ file: m[1], text: plain(m[2]) }));
    // Of "MIT OR Apache-2.0" the MIT text is enough; anything else keeps all its files.
    const mit = notices.filter((n) => /mit/i.test(n.file));
    const chosen = mit.length ? notices.filter((n) => !/apache|unlicense|zlib/i.test(n.file)) : notices;
    const license = plain(block.match(/<strong>License:<\/strong>([^\n]*)|License:([^\n]*)/)?.[0] ?? '').replace('License:', '').trim();
    packages.push({ name, version: v, license, source: `https://crates.io/crates/${name}/${v}`, texts: chosen.map((n) => n.text) });
  }
  const inTree = plain(own.slice(own.indexOf('<h2 id="in-tree-files">'))).replace(/^[ \t]+/gm, '').replace(/\n{2,}/g, '\n').trim();
  const licenses = ['MIT', 'Unicode-3.0', 'LLVM-exception', 'Apache-2.0'].map((id) => read(sysroot, 'share', 'doc', 'rust', 'licenses', `${id}.txt`));
  // Rust's MIT.txt is the bare template; its holders are named in the list of files above it.
  licenses[0] = licenses[0].replace(/^.*<year>.*$/im, 'Copyright (c) The Rust Project Developers (see https://thanks.rust-lang.org)');
  const std = { name: 'Rust standard library', version, license: 'MIT OR Apache-2.0, parts under Unicode-3.0 and Apache-2.0 WITH LLVM-exception', source: `https://github.com/rust-lang/rust/tree/${version}/library`, texts: [inTree, ...licenses] };
  return part(STD_TITLE, `Built into the .exe by the Rust ${version} compiler.`, [{ title: 'Packages', packages: [std, ...packages] }]);
}

// --- The file ----------------------------------------------------------------------

const wix = read(root, '.github', 'workflows', 'build.yml').match(/WIX_VERSION:\s*(\S+)/)[1];
const header = `RustyTouchDeck is Copyright (C) 2026 Darian Dieck and licensed under the GNU General
Public License, version 3 or any later version (see LICENSE). Its source code:
https://github.com/dariandieck/RustyTouchDeck

It contains the third-party software below, each under its own license. The numbers
refer to the license texts further down. "Source" is where the exact source code of a
package is available, also for the packages under the Mozilla Public License 2.0.

Generated by licenses/generate.mjs.
`;
const main = part('Third-party software', 'Where it is used: the .exe, the web app inside it, and the installer.', [
  { title: 'Rust packages in the .exe', packages: crates() },
  { title: 'Web app', packages: webPackages() },
  {
    title: 'Icons',
    note: 'Some of the built-in button icons (ui/src/svgIcons.ts) are taken from or based on these sets.',
    packages: [
      { name: 'Feather', license: 'MIT', source: 'https://github.com/feathericons/feather', texts: [ownText('feather')] },
      { name: 'Lucide', license: 'ISC', source: 'https://github.com/lucide-icons/lucide', texts: [ownText('lucide')] },
    ],
  },
  {
    title: 'Installer',
    note: 'RustyTouchDeck.msi contains dialogs, pictures and helper libraries of the WiX Toolset.\ninstaller/RustyTouchDeck.wxs contains a changed dialog of it and is under the same license.',
    packages: [{ name: 'WiX Toolset', version: wix, license: 'MS-RL', source: `https://github.com/wixtoolset/wix/tree/v${wix}`, texts: [ownText('wix')] }],
  },
]);
const result = `${header}\n${main}\n${standardLibrary()}`;
if (problems.length) {
  console.error(`THIRD-PARTY-LICENSES.txt not written:\n- ${[...new Set(problems)].join('\n- ')}`);
  process.exit(1);
}
const withoutStd = (s) => s.slice(0, s.lastIndexOf(`\n${STD_TITLE}\n`));
const old = fs.existsSync(OUT) ? read(OUT) : '';
fs.writeFileSync(OUT, result);
console.log(`THIRD-PARTY-LICENSES.txt: ${Math.round(result.length / 1024)} KB`);
if (process.argv.includes('--check') && withoutStd(old) !== withoutStd(result)) {
  console.error('It was out of date. Run `node licenses/generate.mjs` and commit the file.');
  process.exit(1);
}
