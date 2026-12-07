// Inventory of every Supabase write in the pages: wrapped in mustChange, or skipped with a reason.
// RLS turns a forbidden update/delete/upsert into "0 rows, no error", so an unwrapped one reports
// success for a change that never happened. Run: node tests/write-sites.mjs
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const PAGES = [
  'admin-dashboard.html', 'coach-dashboard.html', 'user-dashboard.html',
  'auth.html', 'index.html', 'coaches.html', 'services.html', 'facilities.html',
  'js/auth.js', 'js/chat-widget.js', 'js/nutrition.js', 'js/supabase-config.js', 'js/session.js',
];

const OPEN = '([{', CLOSE = ')]}';

// End of the chain that starts at `supabaseClient`: its `;`, or the `)` of a call wrapping it.
function chainEnd(src, from) {
  let depth = 0;
  for (let i = from; i < src.length; i++) {
    if (OPEN.includes(src[i])) depth++;
    else if (CLOSE.includes(src[i]) && --depth < 0) return i;
    else if (src[i] === ';' && depth === 0) return i;
  }
  return src.length;
}

const collapse = (s) => s.replace(/\s+/g, ' ').replace(/\(\s+/g, '(').replace(/\s+\)/g, ')').replace(/\s*\.\s*/g, '.');
const lineOf = (src, i) => src.slice(0, i).split('\n').length;

export function inventory(root = new URL('..', import.meta.url)) {
  const sites = [];
  for (const file of PAGES) {
    const src = readFileSync(new URL(file, root), 'utf8');
    for (const m of src.matchAll(/\.(update|delete|upsert|insert)\(/g)) {
      const start = src.lastIndexOf('supabaseClient', m.index);
      if (start < 0) continue;
      const lineStart = src.lastIndexOf('\n', start) + 1;
      const end = chainEnd(src, start);
      // `supabaseClient` of an earlier statement: this match is not a Supabase write
      if (src.lastIndexOf(';', m.index) > start) continue;
      const prefix = src.slice(src.lastIndexOf(';', start) + 1, start);
      let chain = collapse(src.slice(start, end)).trim().replace(/,$/, '');
      while (/\{[^{}]*\}/.test(chain)) chain = chain.replace(/\{[^{}]*\}/g, '\0');
      chain = chain.replaceAll('\0', '{…}');
      const above = src.slice(0, lineStart).trimEnd().split('\n').pop().trim();
      const note = above.match(/^\/\/ mustChange: (.*)$/)?.[1];
      const verb = m[1];
      let status, reason;
      if (/mustChange\($/.test(prefix.trim())) [status, reason] = ['wrapped', ''];
      else if (note) [status, reason] = ['skipped', note];
      else if (/\.(select|single|maybeSingle)\(/.test(chain)) [status, reason] = ['skipped', 'chain already reads rows back'];
      else if (verb === 'insert' && /\{[^}]*\berror\b/.test(prefix)) [status, reason] = ['skipped', 'insert: an RLS violation is an error, which the caller checks'];
      else [status, reason] = ['UNHANDLED', verb === 'insert' ? 'insert ignores its error' : '0 rows would read as success'];
      sites.push({ at: `${file}:${lineOf(src, m.index)}`, chain, status, reason });
    }
  }
  return sites;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const sites = inventory();
  console.log('| site | chain | status | reason |\n| --- | --- | --- | --- |');
  for (const s of sites) console.log(`| ${s.at} | \`${s.chain}\` | ${s.status} | ${s.reason} |`);
  const bad = sites.filter((s) => s.status === 'UNHANDLED').length;
  console.log(`\n${sites.length} write sites: ${sites.filter((s) => s.status === 'wrapped').length} wrapped, ${sites.filter((s) => s.status === 'skipped').length} skipped, ${bad} unhandled`);
  process.exitCode = bad ? 1 : 0;
}
