// Rebuilds the profile: two SVGs per theme and the project table in README.md.
// Run: GITHUB_TOKEN=... node scripts/build.mjs   (no dependencies, Node 20+)
import { readFile, writeFile, mkdir } from 'node:fs/promises';

const LOGIN = process.env.GH_LOGIN || 'thadoom';
const TOKEN = process.env.GITHUB_TOKEN;
if (!TOKEN) throw new Error('GITHUB_TOKEN is not set');

// My own one-liners win over the repo description; "stack" wins over GitHub's language guess.
const NOTES = {
  ombra: { what: 'Full-body tracking in SteamVR from IMU body trackers. Free Windows app, replaces the vendor software.', stack: 'Rust, C++' },
  radar: { what: 'Desktop reader for RSS and Atom feeds, with keyword alerts and OSV checks on lockfiles.', stack: 'Rust, egui' },
  ovhelm: { what: 'Unofficial Windows panel for OVHcloud VPS and dedicated servers, with tray alerts. 7 languages.', stack: 'Rust' },
  njschedule: { what: 'Weekly schedule maker I built for a streamer. Exports a 1920×1080 PNG.' },
  'haritorax-guide': { what: 'Community guide to setting up and tuning HaritoraX 2 Pro trackers.' },
};
const SKIP = new Set([LOGIN, 'json_local_network']);

const THEMES = {
  dark: { fg: '#e6edf3', muted: '#7d8590', line: '#30363d', zero: '#262c34', accent: '#ff7a45' },
  light: { fg: '#1f2328', muted: '#59636e', line: '#d1d9e0', zero: '#e3e8ed', accent: '#cf4a1c' },
};
const SANS = "-apple-system,BlinkMacSystemFont,'Segoe UI','Helvetica Neue',Helvetica,Arial,sans-serif";
const MONO = "ui-monospace,SFMono-Regular,'SF Mono',Menlo,Consolas,'Liberation Mono',monospace";
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const day = (iso) => { const d = new Date(iso); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
const num = (n) => n.toLocaleString('en-US');

async function fetchData() {
  const query = `query($login:String!){user(login:$login){createdAt
    contributionsCollection{contributionCalendar{totalContributions weeks{contributionDays{date contributionCount}}}}
    repositories(ownerAffiliations:OWNER,privacy:PUBLIC,isFork:false,first:100,orderBy:{field:PUSHED_AT,direction:DESC}){
      nodes{name description url pushedAt isArchived primaryLanguage{name} latestRelease{tagName publishedAt url}}}}}`;
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { authorization: `bearer ${TOKEN}`, 'content-type': 'application/json', 'user-agent': 'profile-build' },
    body: JSON.stringify({ query, variables: { login: LOGIN } }),
  });
  const body = await res.json();
  if (!res.ok || body.errors) throw new Error(`GitHub API: ${res.status} ${JSON.stringify(body.errors ?? body)}`);
  return body.data.user;
}

// Each SVG carries two layouts: .d for desktop, .m with larger type when the image is drawn narrower than 640px.
const SWITCH = '.m{display:none}@media (max-width:640px){.d{display:none}.m{display:inline}}';

function masthead(t, { since, lastPush }) {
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
<text x="0" y="300"><tspan fill="${t.muted}">WEB </tspan><tspan fill="${t.fg}"> TypeScript, Next.js</tspan></text>
<text x="420" y="300"><tspan fill="${t.muted}">DESKTOP </tspan><tspan fill="${t.fg}"> Rust</tspan></text>
<text x="1200" y="300" text-anchor="end"><tspan fill="${t.muted}">LAST PUSH </tspan><tspan fill="${t.fg}"> ${esc(lastPush)}</tspan></text>
</g>
<text class="f m" x="0" y="318" ${big}>LAST PUSH <tspan fill="${t.fg}">${esc(lastPush)}</tspan></text>
</svg>`;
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
  const peak = `${day(top.date).slice(0, -5)} · ${top.contributionCount}`;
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

function table(repos) {
  const rows = repos.map((r) => {
    const n = NOTES[r.name] ?? {};
    const what = n.what ?? r.description;
    const stack = n.stack ?? r.primaryLanguage?.name ?? '';
    const rel = r.latestRelease;
    const nb = (iso) => day(iso).replace(/ /g, '&nbsp;'); // keep the date on one line in the table
    const latest = rel ? `[${esc(rel.tagName)}](${rel.url}), ${nb(rel.publishedAt)}` : `pushed&nbsp;${nb(r.pushedAt)}`;
    const meta = [stack && esc(stack), latest].filter(Boolean).join('<br>');
    return `| [**${esc(r.name)}**](${r.url})<br><sub>${meta}</sub> | ${esc(what).replace(/\|/g, '\\|')} |`;
  });
  return ['| Project | What it does |', '| :-- | :-- |', ...rows].join('\n');
}

function replaceBlock(md, name, content) {
  const re = new RegExp(`(<!-- ${name}:start -->)[\\s\\S]*?(<!-- ${name}:end -->)`);
  if (!re.test(md)) throw new Error(`README.md has no ${name} markers`);
  return md.replace(re, `$1\n${content}\n$2`);
}

const user = await fetchData();
const days = user.contributionsCollection.contributionCalendar.weeks.flatMap((w) => w.contributionDays);
const total = user.contributionsCollection.contributionCalendar.totalContributions;
const repos = user.repositories.nodes.filter((r) => !SKIP.has(r.name) && !r.isArchived && (NOTES[r.name] || r.description));
if (!days.length || !repos.length) throw new Error('GitHub returned no days or no repos, refusing to overwrite the profile');
const last = repos[0];
const info = { since: new Date(user.createdAt).getUTCFullYear(), lastPush: `${last.name}, ${day(last.pushedAt).slice(0, -5)}` };

await mkdir('assets', { recursive: true });
for (const [name, t] of Object.entries(THEMES)) {
  await writeFile(`assets/masthead-${name}.svg`, masthead(t, info));
  await writeFile(`assets/year-${name}.svg`, year(t, days, total));
}
const md = await readFile('README.md', 'utf8');
await writeFile('README.md', replaceBlock(md, 'projects', table(repos)));
console.log(`ok: ${repos.length} repos, ${total} contributions, last push ${info.lastPush}`);
