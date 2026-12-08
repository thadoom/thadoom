// Rebuilds the profile from GitHub data: masthead, stack columns, project list, year chart.
// Run: GITHUB_TOKEN=... [STATS_TOKEN=...] node scripts/build.mjs
// STATS_TOKEN (fine-grained PAT, read-only) lets the stack and languages include private repos.
// Only aggregates are ever printed or committed: this repo and its Actions logs are public.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import * as icons from 'simple-icons';
import { STACK, GROUPS, MANIFEST, SKIP_PATH, keysOf } from './stack.mjs';

const LOGIN = process.env.GH_LOGIN || 'thadoom';
const PAT = process.env.STATS_TOKEN || '';
const TOKEN = PAT || process.env.GITHUB_TOKEN;
if (!TOKEN) throw new Error('Set GITHUB_TOKEN (and optionally STATS_TOKEN)');

// Hand-written one-liners for the public projects; any other public repo uses its own description.
const NOTES = {
  ombra: { what: 'Full-body tracking in SteamVR from IMU body trackers. Free Windows app, replaces the vendor software.', stack: 'Rust, C++' },
  radar: { what: 'Desktop reader for RSS and Atom feeds, with keyword alerts and OSV checks on lockfiles.', stack: 'Rust, egui' },
  ovhelm: { what: 'Unofficial Windows panel for OVHcloud VPS and dedicated servers, with tray alerts. 7 languages.', stack: 'Rust' },
  njschedule: { what: 'Weekly schedule maker I built for a streamer. Exports a 1920×1080 PNG.' },
  'haritorax-guide': { what: 'Community guide to setting up and tuning HaritoraX 2 Pro trackers.' },
};
const SKIP = new Set([LOGIN, 'json_local_network']);
const LANG_ICON = { TypeScript: 'typescript', JavaScript: 'javascript', Rust: 'rust', CSS: 'css', HTML: 'html5', Python: 'python', 'C++': 'cplusplus', C: 'c', Go: 'go', Shell: 'gnubash', PowerShell: 'powershell', Java: 'openjdk', Kotlin: 'kotlin', Swift: 'swift', PHP: 'php', Lua: 'lua', SCSS: 'sass', Vue: 'vuedotjs', Svelte: 'svelte', Astro: 'astro', Dockerfile: 'docker', MDX: 'mdx' };

const THEMES = {
  dark: { fg: '#e6edf3', muted: '#8b949e', line: '#30363d', zero: '#262c34', accent: '#52cc86' },
  light: { fg: '#1f2328', muted: '#59636e', line: '#d1d9e0', zero: '#e3e8ed', accent: '#1d7c46' }, // #52cc86 on white is 2:1, same hue darker
};
const SANS = "-apple-system,BlinkMacSystemFont,'Segoe UI','Helvetica Neue',Helvetica,Arial,sans-serif";
const MONO = "ui-monospace,SFMono-Regular,'SF Mono',Menlo,Consolas,'Liberation Mono',monospace";
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const YEAR_AGO = Date.now() - 365 * 864e5;

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const day = (iso) => { const d = new Date(iso); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
const short = (iso) => day(iso).slice(0, -5);
const num = (n) => n.toLocaleString('en-US');
const icon = (slug) => slug && icons['si' + slug[0].toUpperCase() + slug.slice(1)];

const headers = (token) => ({ authorization: `bearer ${token}`, 'user-agent': 'profile-build', accept: 'application/vnd.github+json' });
async function gql(query, variables, token = TOKEN) {
  const res = await fetch('https://api.github.com/graphql', { method: 'POST', headers: headers(token), body: JSON.stringify({ query, variables }) });
  const body = await res.json();
  if (!res.ok || body.errors) throw new Error(`GitHub GraphQL ${res.status}: ${body.errors?.[0]?.message ?? body.message}`);
  return body.data;
}

// --- data ---------------------------------------------------------------------------------------

async function profile() {
  const d = await gql(`query($login:String!){user(login:$login){createdAt
    contributionsCollection{contributionCalendar{totalContributions weeks{contributionDays{date contributionCount}}}}
    repositories(ownerAffiliations:OWNER,privacy:PUBLIC,isFork:false,first:100,orderBy:{field:PUSHED_AT,direction:DESC}){
      nodes{name description url pushedAt isArchived languages(first:4,orderBy:{field:SIZE,direction:DESC}){totalSize edges{size node{name}}}
        latestRelease{tagName publishedAt url}}}}}`, { login: LOGIN });
  return d.user;
}

// Languages by bytes and stack by repo count, over every owned repo pushed in the last 12 months.
async function stackData() {
  const owner = PAT ? 'viewer' : 'user(login:$login)';
  const d = await gql(`query${PAT ? '' : '($login:String!)'}{owner:${owner}{login repositories(ownerAffiliations:OWNER,isFork:false,first:100,orderBy:{field:PUSHED_AT,direction:DESC}${PAT ? '' : ',privacy:PUBLIC'}){
    nodes{name isPrivate isArchived pushedAt defaultBranchRef{name} languages(first:12,orderBy:{field:SIZE,direction:DESC}){edges{size node{name}}}}}}}`, PAT ? {} : { login: LOGIN });
  if (d.owner.login.toLowerCase() !== LOGIN.toLowerCase()) throw new Error('STATS_TOKEN belongs to another account');
  const all = d.owner.repositories.nodes.filter((r) => !SKIP.has(r.name));
  const repos = all.filter((r) => !r.isArchived && r.defaultBranchRef && Date.parse(r.pushedAt) > YEAR_AGO);

  const bytes = {};
  for (const r of repos) for (const e of r.languages.edges) bytes[e.node.name] = (bytes[e.node.name] ?? 0) + e.size;
  const totalBytes = Object.values(bytes).reduce((a, b) => a + b, 0) || 1;
  const languages = Object.entries(bytes).sort((a, b) => b[1] - a[1]).slice(0, 5)
    .map(([name, b]) => [name, LANG_ICON[name] ?? null, Math.round((100 * b) / totalBytes)]);

  const count = new Map(); // label -> { slug, group, repos }
  for (const r of repos) {
    const keys = new Set();
    try {
      const tree = await (await fetch(`https://api.github.com/repos/${LOGIN}/${r.name}/git/trees/${r.defaultBranchRef.name}?recursive=1`, { headers: headers(TOKEN) })).json();
      for (const f of tree.tree ?? []) {
        if (f.path.startsWith('.github/workflows/')) keys.add('file:workflows');
        if (f.type !== 'blob' || !MANIFEST.test(f.path) || SKIP_PATH.test(f.path) || f.path.split('/').length > 4) continue;
        const base = f.path.split('/').pop();
        const text = /^(firebase|vercel)\.json$|^pnpm-lock/.test(base) ? '' : await (await fetch(`https://api.github.com/repos/${LOGIN}/${r.name}/contents/${f.path}`, { headers: { ...headers(TOKEN), accept: 'application/vnd.github.raw' } })).text();
        for (const k of keysOf(base, text)) keys.add(k);
      }
    } catch { continue; } // never log r.name: it may be private
    const labels = new Set([...keys].map((k) => STACK.get(k)).filter((e) => e && icon(e.slug)).map((e) => e.label));
    for (const label of labels) {
      const e = [...STACK.values()].find((x) => x.label === label);
      count.set(label, { ...e, repos: (count.get(label)?.repos ?? 0) + 1 });
    }
  }
  const stack = {};
  for (const g of GROUPS) {
    const items = [...count.values()].filter((e) => e.group === g).sort((a, b) => b.repos - a.repos || a.label.localeCompare(b.label)).slice(0, 5);
    if (items.length >= 3) stack[g] = items.map((e) => [e.label, e.slug, e.repos]);
  }
  const last = all[0];
  return {
    scope: PAT ? 'all' : 'public',
    repos: repos.length,
    private: repos.filter((r) => r.isPrivate).length,
    totalRepos: all.length,
    totalPrivate: all.filter((r) => r.isPrivate).length,
    lastPush: last ? { name: last.isPrivate ? null : last.name, at: last.pushedAt } : null,
    languages,
    stack,
  };
}

// --- svg ------------------------------------------------------------------------------------------

// Masthead and year chart carry two layouts: .d, and .m with larger type when drawn narrower than 480px.
const SWITCH = '.m{display:none}@media (max-width:480px){.d{display:none}.m{display:inline}}';

function masthead(t, { since, repoLine, lastPush }) {
  const label = `font-family="${MONO}" font-size="17" letter-spacing="2.2" fill="${t.muted}"`;
  const big = `font-family="${MONO}" font-size="38" letter-spacing="3" fill="${t.muted}"`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 330" role="img" aria-label="thaDoom. Dominik, software developer in Veneto, Italy."><title>thaDoom</title>
<style>${SWITCH}@media (prefers-reduced-motion:no-preference){.n{animation:up 1s cubic-bezier(.16,1,.3,1) both}.r{transform-box:fill-box;transform-origin:left;animation:draw 1.2s cubic-bezier(.16,1,.3,1) .15s both}.f{animation:in .8s ease .5s both}}@keyframes up{from{opacity:0;transform:translateY(18px)}}@keyframes draw{from{transform:scaleX(0)}}@keyframes in{from{opacity:0}}</style>
<text class="d" x="0" y="34" ${label}>DOMINIK · VENETO, ITALY</text>
<text class="d" x="1200" y="34" text-anchor="end" ${label}>ON GITHUB SINCE ${since}</text>
<text class="m" x="0" y="40" ${big}>DOMINIK · VENETO, ITALY</text>
<text class="n" x="-6" y="208" font-family="${SANS}" font-size="156" font-weight="700" letter-spacing="-7" fill="${t.fg}">thaDoom<tspan fill="${t.accent}">.</tspan></text>
<rect class="r" x="0" y="252" width="1200" height="1.5" fill="${t.line}"/>
<g class="f d" font-family="${MONO}" font-size="17" letter-spacing="1.2">
<text x="0" y="300" fill="${t.fg}">${esc(repoLine)}</text>
<text x="1200" y="300" text-anchor="end"><tspan fill="${t.muted}">LAST PUSH </tspan><tspan fill="${t.fg}"> ${esc(lastPush)}</tspan></text>
</g>
<text class="f m" x="0" y="318" ${big}>LAST PUSH <tspan fill="${t.fg}">${esc(lastPush)}</tspan></text>
</svg>`;
}

// One stack column: 132px wide, drawn 1:1, so it needs no narrow layout. They wrap like words.
const COL_W = 132, ROW = 26, TOP = 26, INNER = COL_W - 12, COL_H = TOP + 5 * ROW + 14;
function column(t, title, items, ci, percent) {
  let rows = '';
  items.forEach(([name, slug, v], i) => {
    const y = TOP + i * ROW, delay = ci * 60 + i * 45 + 80;
    const ic = icon(slug);
    const mark = ic
      ? `<path transform="translate(0 ${y + 4}) scale(${15 / 24})" d="${ic.path}" fill="${t.fg}" fill-opacity=".92"/>`
      : `<text x="7.5" y="${y + 16}" text-anchor="middle" font-family="${MONO}" font-size="10" font-weight="700" fill="${t.fg}">${esc(name.slice(0, 2))}</text>`;
    const val = percent ? `<text x="${INNER}" y="${y + 16}" text-anchor="end" font-family="${MONO}" font-size="11" fill="${t.muted}">${v}</text>` : '';
    const bar = percent ? `<rect x="0" y="${y + ROW - 2}" width="${INNER}" height="1" fill="${t.line}"/><rect class="b" style="animation-delay:${delay + 120}ms" x="0" y="${y + ROW - 2.5}" width="${Math.max(2, (v / 100) * INNER).toFixed(1)}" height="2" fill="${t.accent}"/>` : '';
    rows += `<g class="r" style="animation-delay:${delay}ms">${mark}<text x="24" y="${y + 16}" font-family="${SANS}" font-size="13" fill="${t.fg}">${esc(name)}</text>${val}</g>${bar}`;
  });
  const label = items.map((i) => i[0] + (percent ? ` ${i[2]}%` : '')).join(', ');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${COL_W}" height="${COL_H}" viewBox="0 0 ${COL_W} ${COL_H}" role="img" aria-label="${esc(title)}: ${esc(label)}"><title>${esc(title)}</title>
<style>@media (prefers-reduced-motion:no-preference){.r{animation:in .5s cubic-bezier(.16,1,.3,1) both}.b{transform-box:fill-box;transform-origin:left;animation:grow .7s cubic-bezier(.16,1,.3,1) both}}@keyframes in{from{opacity:0;transform:translateY(4px)}}@keyframes grow{from{transform:scaleX(0)}}</style>
<text x="0" y="10" font-family="${MONO}" font-size="10.5" letter-spacing="1.3" fill="${t.muted}">${esc(title.toUpperCase())}</text>${percent ? `<text x="${INNER}" y="10" text-anchor="end" font-family="${MONO}" font-size="10.5" fill="${t.muted}">%</text>` : ''}
<rect x="0" y="17" width="${INNER}" height="1" fill="${t.line}"/><rect x="0" y="16.5" width="12" height="2" fill="${t.accent}"/>
${rows}</svg>`;
}

function year(t, days, total) {
  const W = 1200, base = 250, maxH = 150, step = W / days.length;
  const bw = Math.max(1.4, step * 0.58);
  const max = Math.max(1, ...days.map((d) => d.contributionCount));
  const top = days.reduce((a, d) => (d.contributionCount > a.contributionCount ? d : a), days[0]);
  let bars = '', ticks = '', months = '', monthsM = '';
  days.forEach((d, i) => {
    const x = (i * step).toFixed(2);
    const c = d.contributionCount;
    if (c === 0) bars += `<rect x="${x}" y="${base - 2}" width="${bw.toFixed(2)}" height="2" fill="${t.zero}"/>`;
    else {
      const h = Math.max(4, Math.sqrt(c / max) * maxH); // sqrt: quiet days stay visible next to big ones
      bars += `<rect x="${x}" y="${(base - h).toFixed(1)}" width="${bw.toFixed(2)}" height="${h.toFixed(1)}" fill="${d === top ? t.accent : t.fg}"${d === top ? '' : ' fill-opacity=".82"'}/>`;
    }
    if (d.date.endsWith('-01')) {
      const m = MONTHS[+d.date.slice(5, 7) - 1].toUpperCase();
      ticks += `<rect x="${x}" y="${base + 10}" width="1" height="8" fill="${t.line}"/>`;
      if (i * step < W - 44) months += `<text x="${(i * step + 6).toFixed(1)}" y="${base + 32}">${m}</text>`;
      if (i * step < W - 60) monthsM += `<text x="${(i * step + 6).toFixed(1)}" y="${base + 48}">${m[0]}</text>`;
    }
  });
  const ti = days.indexOf(top), tx = Math.min(W - 4, Math.max(4, ti * step + bw / 2));
  const anchor = tx > W - 300 ? 'end' : tx < 300 ? 'start' : 'middle';
  const topY = base - Math.max(4, Math.sqrt(top.contributionCount / max) * maxH) - 14;
  const peak = `${short(top.date)} · ${top.contributionCount}`;
  const label = `font-family="${MONO}" font-size="17" letter-spacing="2.2" fill="${t.muted}"`;
  const big = `font-family="${MONO}" font-size="36" letter-spacing="2" fill="${t.muted}"`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 305" role="img" aria-label="${num(total)} contributions in the last twelve months. Busiest day: ${day(top.date)}, ${top.contributionCount}."><title>${num(total)} contributions in the last twelve months</title>
<style>${SWITCH}@media (prefers-reduced-motion:no-preference){.w{transform-box:fill-box;transform-origin:left;animation:wipe 1.8s cubic-bezier(.16,1,.3,1) both}.p{animation:in .6s ease 1.4s both}}@keyframes wipe{from{transform:scaleX(0)}}@keyframes in{from{opacity:0}}</style>
<defs><clipPath id="c"><rect class="w" x="0" y="0" width="1200" height="${base + 1}"/></clipPath></defs>
<text class="d" x="0" y="24" ${label}>LAST 12 MONTHS</text>
<text class="d" x="1200" y="24" text-anchor="end" ${label}><tspan fill="${t.fg}">${num(total)}</tspan> CONTRIBUTIONS</text>
<text class="m" x="0" y="36" ${big}>12 MONTHS</text>
<text class="m" x="1200" y="36" text-anchor="end" ${big}><tspan fill="${t.fg}">${num(total)}</tspan> CONTRIB.</text>
<g clip-path="url(#c)">${bars}</g>
<text class="p d" x="${tx.toFixed(1)}" y="${topY.toFixed(1)}" text-anchor="${anchor}" font-family="${MONO}" font-size="15" fill="${t.accent}">${peak}</text>
<text class="p m" x="${tx.toFixed(1)}" y="${topY.toFixed(1)}" text-anchor="${anchor}" font-family="${MONO}" font-size="30" fill="${t.accent}">${peak}</text>
${ticks}
<g class="d" font-family="${MONO}" font-size="14" letter-spacing="1.5" fill="${t.muted}">${months}</g>
<g class="m" font-family="${MONO}" font-size="30" fill="${t.muted}">${monthsM}</g>
</svg>`;
}

// --- markdown -------------------------------------------------------------------------------------

const picture = (name, alt, attrs) => `<picture><source media="(prefers-color-scheme: dark)" srcset="assets/${name}-dark.svg"><img src="assets/${name}-light.svg" ${attrs} alt="${esc(alt)}"></picture>`;

function projects(repos) {
  return repos.map((r) => {
    const n = NOTES[r.name] ?? {};
    const total = r.languages.totalSize || 1;
    const stack = n.stack ?? r.languages.edges.filter((e) => e.size / total >= 0.15).map((e) => e.node.name).join(', ');
    const rel = r.latestRelease;
    const when = rel ? `[${esc(rel.tagName)}](${rel.url}) · ${day(rel.publishedAt)}` : `pushed ${day(r.pushedAt)}`;
    const meta = [stack && esc(stack), when].filter(Boolean).join(' · ');
    return `**[${esc(r.name)}](${r.url})** <sub>${meta}</sub><br>\n${esc(n.what ?? r.description)}`;
  }).join('\n\n');
}

function stackBlock(s) {
  const cols = [['Languages', s.languages, true], ...Object.entries(s.stack).map(([g, items]) => [g, items, false])];
  const pics = cols.map(([title]) => picture(`stack-${title.toLowerCase()}`, title, `width="${COL_W}" align="top"`)).join('\n');
  const scope = s.scope === 'all'
    ? `${s.repos} repositories pushed in the last 12 months, ${s.private} of them private`
    : `my ${s.repos} public repositories pushed in the last 12 months`;
  return `${pics}\n\n<sub>Read from ${scope}. Languages by share of code, the rest by how many repositories use it.</sub>`;
}

function replaceBlock(md, name, content) {
  const re = new RegExp(`(<!-- ${name}:start -->)[\\s\\S]*?(<!-- ${name}:end -->)`);
  if (!re.test(md)) throw new Error(`README.md has no ${name} markers`);
  return md.replace(re, `$1\n${content}\n$2`);
}

// --- main -----------------------------------------------------------------------------------------

const user = await profile();
const days = user.contributionsCollection.contributionCalendar.weeks.flatMap((w) => w.contributionDays);
const total = user.contributionsCollection.contributionCalendar.totalContributions;
const shown = user.repositories.nodes.filter((r) => !SKIP.has(r.name) && !r.isArchived && (NOTES[r.name] || r.description));
if (!days.length || !shown.length) throw new Error('GitHub returned no days or no repos, refusing to overwrite the profile');

// The stack keeps the last good private-scope result if the token is missing or revoked.
await mkdir('data', { recursive: true });
const cached = await readFile('data/stack.json', 'utf8').then(JSON.parse).catch(() => null);
let s;
try {
  s = await stackData();
  if (s.scope === 'public' && cached?.scope === 'all') { console.log('::warning::No STATS_TOKEN, keeping the last stack read with it'); s = { ...cached, lastPush: s.lastPush }; }
} catch (err) {
  if (!cached) throw err;
  console.log(`::warning::Stack not refreshed (${err.message}), keeping the last one`);
  s = cached;
}
await writeFile('data/stack.json', JSON.stringify(s, null, 2) + '\n');

const repoLine = s.scope === 'all' ? `${s.totalRepos} REPOS · ${s.totalPrivate} PRIVATE` : `${shown.length} PUBLIC REPOS`;
const lp = s.lastPush ?? { name: shown[0].name, at: shown[0].pushedAt };
const info = { since: new Date(user.createdAt).getUTCFullYear(), repoLine, lastPush: `${lp.name ?? 'private repo'}, ${short(lp.at)}` };

await mkdir('assets', { recursive: true });
for (const [name, t] of Object.entries(THEMES)) {
  await writeFile(`assets/masthead-${name}.svg`, masthead(t, info));
  await writeFile(`assets/year-${name}.svg`, year(t, days, total));
  await writeFile(`assets/stack-languages-${name}.svg`, column(t, 'Languages', s.languages, 0, true));
  for (const [i, [g, items]] of Object.entries(s.stack).entries()) await writeFile(`assets/stack-${g.toLowerCase()}-${name}.svg`, column(t, g, items, i + 1, false));
}
let md = await readFile('README.md', 'utf8');
md = replaceBlock(md, 'stack', stackBlock(s));
md = replaceBlock(md, 'projects', projects(shown));
await writeFile('README.md', md);
console.log(`ok: scope ${s.scope}, ${s.repos} repos read, ${Object.keys(s.stack).length} stack groups, ${shown.length} public projects, ${total} contributions`);
