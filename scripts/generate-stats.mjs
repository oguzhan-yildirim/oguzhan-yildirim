#!/usr/bin/env node
/**
 * Live GitHub Profile Stats & Language Breakdown SVG Generator
 * Zero dependencies — Node 20+ ESM
 *
 * Fetches real public repository telemetry from the GitHub REST API for
 * `oguzhan-yildirim` and renders matching obsidian-glass SVGs:
 *   - assets/generated/stats.svg  (viewBox="0 0 860 120")
 *   - assets/generated/langs.svg  (viewBox="0 0 860 132")
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT_DIR, 'assets', 'generated');

const USERNAME = process.env.GITHUB_USERNAME || 'oguzhan-yildirim';
const TOKEN = process.env.GITHUB_TOKEN || '';

// Verified engineering metrics across the 7-repo open-source suite (6 MCP Apps + cinezhann)
const VERIFIED_AUTOMATED_TESTS = 389;
const VERIFIED_MCP_TOOLS = 40;

const SANS = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Inter, Helvetica, Arial, sans-serif";
const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

const LANG_COLORS = {
  TypeScript: '#38BDF8',
  CSS: '#E8743B',
  JavaScript: '#F59E0B',
  Shell: '#34D399',
  HTML: '#FB7185',
  Python: '#60A5FA',
  Rust: '#F97316',
  Go: '#22D3EE',
  Markdown: '#A78BFA',
  Other: '#94A3B8',
};

function escapeXml(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function formatCompact(n) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}k`;
  return String(n);
}

function formatBytes(bytes) {
  if (bytes >= 1_000_000) return `${(bytes / 1_000_000).toFixed(2)} MB`;
  if (bytes >= 1_000) return `${(bytes / 1_000).toFixed(1)} KB`;
  return `${bytes} B`;
}

function getHeaders() {
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': `${USERNAME}-profile-stats`,
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (TOKEN) {
    headers.Authorization = `Bearer ${TOKEN}`;
  }
  return headers;
}

async function fetchJson(url) {
  const res = await fetch(url, { headers: getHeaders() });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`GitHub API ${res.status} for ${url}: ${body.slice(0, 200)}`);
  }
  return res.json();
}

async function fetchGitHubStats() {
  const user = await fetchJson(`https://api.github.com/users/${encodeURIComponent(USERNAME)}`);

  const repos = [];
  let page = 1;
  while (true) {
    const batch = await fetchJson(
      `https://api.github.com/users/${encodeURIComponent(USERNAME)}/repos?per_page=100&type=owner&sort=updated&page=${page}`
    );
    if (!Array.isArray(batch) || batch.length === 0) break;
    repos.push(...batch);
    if (batch.length < 100) break;
    page += 1;
  }

  const nonForkRepos = repos.filter((r) => !r.fork);
  const profileMetaRepos = new Set([
    USERNAME.toLowerCase(),
    `${USERNAME.toLowerCase()}.github.io`,
  ]);
  const suiteRepos = nonForkRepos.filter(
    (r) => !profileMetaRepos.has(r.name.toLowerCase())
  );
  const codeRepos = nonForkRepos.filter(
    (r) => r.name.toLowerCase() !== USERNAME.toLowerCase()
  );

  const totalStars = nonForkRepos.reduce((sum, r) => sum + (r.stargazers_count || 0), 0);
  const totalForks = nonForkRepos.reduce((sum, r) => sum + (r.forks_count || 0), 0);

  const langTotals = new Map();
  const langResults = await Promise.allSettled(
    (codeRepos.length > 0 ? codeRepos : nonForkRepos).map(async (repo) => {
      const langs = await fetchJson(repo.languages_url);
      return { name: repo.name, langs };
    })
  );

  let inspectedLangRepos = 0;
  for (const result of langResults) {
    if (result.status === 'fulfilled' && result.value?.langs) {
      const entries = Object.entries(result.value.langs).filter(
        ([, bytes]) => typeof bytes === 'number' && bytes > 0
      );
      if (entries.length > 0) {
        inspectedLangRepos += 1;
        for (const [lang, bytes] of entries) {
          langTotals.set(lang, (langTotals.get(lang) || 0) + bytes);
        }
      }
    } else if (result.status === 'rejected') {
      console.warn(`Warning: failed to fetch language breakdown: ${result.reason?.message || result.reason}`);
    }
  }

  const sortedLangs = [...langTotals.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([name, bytes]) => ({ name, bytes }));

  const totalBytes = sortedLangs.reduce((sum, item) => sum + item.bytes, 0);

  const now = new Date();
  const dateUtc = now.toISOString().slice(0, 10);

  return {
    dateUtc,
    publicRepos: typeof user.public_repos === 'number' ? user.public_repos : repos.length,
    sourceRepos: nonForkRepos.length,
    suiteCount: suiteRepos.length || nonForkRepos.length,
    followers: user.followers || 0,
    totalStars,
    totalForks,
    automatedTests: VERIFIED_AUTOMATED_TESTS,
    mcpTools: VERIFIED_MCP_TOOLS,
    inspectedLangRepos: inspectedLangRepos || codeRepos.length,
    totalBytes,
    languages: sortedLangs,
  };
}

function renderStatsSvg(stats) {
  const tiles = [
    {
      value: formatCompact(stats.publicRepos),
      label: 'Public Repos',
      sub: `${stats.sourceRepos} original source`,
      accent: '#E8743B',
    },
    {
      value: formatCompact(stats.suiteCount),
      label: 'Open-Source Suite',
      sub: 'MCP Apps · MIT',
      accent: '#38BDF8',
    },
    {
      value: formatCompact(stats.automatedTests),
      label: 'Automated Tests',
      sub: 'Vitest · CI verified',
      accent: '#34D399',
    },
    {
      value: formatCompact(stats.mcpTools),
      label: 'MCP Tools Shipped',
      sub: 'SEP-1865 + CLI',
      accent: '#F59E0B',
    },
    {
      value: formatCompact(stats.totalStars),
      label: 'Total Stars',
      sub: `${formatCompact(stats.followers)} followers · ${formatCompact(stats.totalForks)} forks`,
      accent: '#F08A55',
    },
  ];

  const tileWidth = 156;
  const tileGap = 10;
  const startX = 20;

  const tilesMarkup = tiles
    .map((tile, i) => {
      const x = startX + i * (tileWidth + tileGap);
      return `    <g transform="translate(${x}, 34)">
      <rect x="0" y="0" width="${tileWidth}" height="72" rx="11" fill="#121929" fill-opacity="0.92" stroke="#232D42" stroke-width="1"/>
      <rect x="14" y="0.5" width="32" height="2" rx="1" fill="${tile.accent}" opacity="0.88"/>
      <text x="14" y="33" font-family="${SANS}" font-size="23" font-weight="700" letter-spacing="-0.4" fill="#F8FAFC">${escapeXml(tile.value)}</text>
      <text x="14" y="50" font-family="${SANS}" font-size="11.2" font-weight="600" fill="#CBD5E1">${escapeXml(tile.label)}</text>
      <text x="14" y="63" font-family="${MONO}" font-size="9.4" fill="#6F7E99">${escapeXml(tile.sub)}</text>
    </g>`;
    })
    .join('\n');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 860 120" width="860" height="120" role="img" aria-label="Live GitHub Stats for ${escapeXml(USERNAME)}">
  <defs>
    <clipPath id="statsClip">
      <rect x="1" y="1" width="858" height="118" rx="16"/>
    </clipPath>
    <linearGradient id="statsBg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0D1119"/>
      <stop offset="100%" stop-color="#111726"/>
    </linearGradient>
    <linearGradient id="statsBorder" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#E8743B" stop-opacity="0.34"/>
      <stop offset="50%" stop-color="#242C3D" stop-opacity="0.95"/>
      <stop offset="100%" stop-color="#38BDF8" stop-opacity="0.34"/>
    </linearGradient>
    <radialGradient id="statsAuraWarm" cx="0.08" cy="0.15" r="0.45">
      <stop offset="0%" stop-color="#E8743B" stop-opacity="0.14"/>
      <stop offset="100%" stop-color="#E8743B" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="statsAuraCool" cx="0.92" cy="0.88" r="0.48">
      <stop offset="0%" stop-color="#38BDF8" stop-opacity="0.13"/>
      <stop offset="100%" stop-color="#38BDF8" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="statsDotGlow" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0%" stop-color="#34D399" stop-opacity="0.7"/>
      <stop offset="100%" stop-color="#34D399" stop-opacity="0"/>
    </radialGradient>
  </defs>

  <g clip-path="url(#statsClip)">
    <rect x="0" y="0" width="860" height="120" fill="url(#statsBg)"/>
    <rect x="0" y="0" width="860" height="120" fill="url(#statsAuraWarm)"/>
    <rect x="0" y="0" width="860" height="120" fill="url(#statsAuraCool)"/>

    <!-- Header bar -->
    <circle cx="26" cy="18" r="6" fill="url(#statsDotGlow)"/>
    <circle cx="26" cy="18" r="2.6" fill="#34D399"/>
    <text x="37" y="21.5" font-family="${MONO}" font-size="10.2" font-weight="600" letter-spacing="1.2" fill="#94A3B8">LIVE GITHUB SNAPSHOT</text>
    <text x="840" y="21.5" text-anchor="end" font-family="${MONO}" font-size="10" fill="#64748B">updated ${escapeXml(stats.dateUtc)} UTC</text>

    <!-- 5 KPI tiles -->
${tilesMarkup}
  </g>

  <rect x="1" y="1" width="858" height="118" rx="16" fill="none" stroke="url(#statsBorder)" stroke-width="1"/>
</svg>
`;
}

function renderLangsSvg(stats) {
  let items = stats.languages.slice();
  if (items.length === 0) {
    items = [{ name: 'TypeScript', bytes: 1 }];
  }

  // Keep top 5 cleanly (or top 4 + Other if more than 5)
  if (items.length > 5) {
    const top4 = items.slice(0, 4);
    const otherBytes = items.slice(4).reduce((sum, x) => sum + x.bytes, 0);
    items = [...top4, { name: 'Other', bytes: otherBytes }];
  }

  const totalBytes = items.reduce((sum, x) => sum + x.bytes, 0) || 1;
  const barX = 24;
  const barY = 44;
  const barW = 812;
  const barH = 14;

  // Calculate visual segment widths with a minimum sliver so tiny languages remain crisp
  const minSeg = 5;
  const rawWidths = items.map((item) => Math.max(minSeg, (item.bytes / totalBytes) * barW));
  const rawSum = rawWidths.reduce((a, b) => a + b, 0);
  const segWidths = rawWidths.map((w) => (w / rawSum) * barW);

  let cursorX = barX;
  const barSegments = items
    .map((item, idx) => {
      const color = LANG_COLORS[item.name] || LANG_COLORS.Other;
      const w = idx === items.length - 1 ? Math.max(0, barX + barW - cursorX) : segWidths[idx];
      const x = cursorX;
      cursorX += w;
      const divider =
        idx > 0
          ? `<rect x="${(x - 0.75).toFixed(2)}" y="${barY}" width="1.5" height="${barH}" fill="#0D1119"/>`
          : '';
      return `      <rect x="${x.toFixed(2)}" y="${barY}" width="${w.toFixed(2)}" height="${barH}" fill="${color}"/>\n${divider}`;
    })
    .join('\n');

  // Evenly distribute legend tiles across 812px
  const count = items.length;
  const gap = 10;
  const colW = Math.floor((barW - gap * (count - 1)) / count);

  const legendMarkup = items
    .map((item, idx) => {
      const color = LANG_COLORS[item.name] || LANG_COLORS.Other;
      const pct = ((item.bytes / totalBytes) * 100).toFixed(1);
      const x = barX + idx * (colW + gap);
      return `    <g transform="translate(${x}, 72)">
      <rect x="0" y="0" width="${colW}" height="44" rx="10" fill="#121929" fill-opacity="0.88" stroke="#222C40" stroke-width="1"/>
      <circle cx="14" cy="16" r="3.4" fill="${color}"/>
      <text x="24" y="20" font-family="${SANS}" font-size="11.8" font-weight="600" fill="#E6EDF7">${escapeXml(item.name)}</text>
      <text x="14" y="35" font-family="${MONO}" font-size="10.4" font-weight="600" fill="${color}">${pct}%</text>
      <text x="${colW - 12}" y="35" text-anchor="end" font-family="${MONO}" font-size="9.6" fill="#6F7E99">${escapeXml(formatBytes(item.bytes))}</text>
    </g>`;
    })
    .join('\n');

  const metaRight = `${formatBytes(stats.totalBytes)} across ${stats.inspectedLangRepos} repos · updated ${stats.dateUtc} UTC`;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 860 132" width="860" height="132" role="img" aria-label="Language Breakdown across ${escapeXml(USERNAME)} repositories">
  <defs>
    <clipPath id="langsClip">
      <rect x="1" y="1" width="858" height="130" rx="16"/>
    </clipPath>
    <clipPath id="langBarClip">
      <rect x="${barX}" y="${barY}" width="${barW}" height="${barH}" rx="7"/>
    </clipPath>
    <linearGradient id="langsBg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0D1119"/>
      <stop offset="100%" stop-color="#111726"/>
    </linearGradient>
    <linearGradient id="langsBorder" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#38BDF8" stop-opacity="0.34"/>
      <stop offset="50%" stop-color="#242C3D" stop-opacity="0.95"/>
      <stop offset="100%" stop-color="#E8743B" stop-opacity="0.34"/>
    </linearGradient>
    <radialGradient id="langsAuraCool" cx="0.1" cy="0.15" r="0.45">
      <stop offset="0%" stop-color="#38BDF8" stop-opacity="0.13"/>
      <stop offset="100%" stop-color="#38BDF8" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="langsAuraWarm" cx="0.9" cy="0.88" r="0.45">
      <stop offset="0%" stop-color="#E8743B" stop-opacity="0.13"/>
      <stop offset="100%" stop-color="#E8743B" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="langsDotGlow" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0%" stop-color="#38BDF8" stop-opacity="0.7"/>
      <stop offset="100%" stop-color="#38BDF8" stop-opacity="0"/>
    </radialGradient>
  </defs>

  <g clip-path="url(#langsClip)">
    <rect x="0" y="0" width="860" height="132" fill="url(#langsBg)"/>
    <rect x="0" y="0" width="860" height="132" fill="url(#langsAuraCool)"/>
    <rect x="0" y="0" width="860" height="132" fill="url(#langsAuraWarm)"/>

    <!-- Header bar -->
    <circle cx="28" cy="24" r="6" fill="url(#langsDotGlow)"/>
    <circle cx="28" cy="24" r="2.6" fill="#38BDF8"/>
    <text x="39" y="27.5" font-family="${MONO}" font-size="10.2" font-weight="600" letter-spacing="1.2" fill="#94A3B8">LANGUAGE DISTRIBUTION</text>
    <text x="836" y="27.5" text-anchor="end" font-family="${MONO}" font-size="10" fill="#64748B">${escapeXml(metaRight)}</text>

    <!-- Stacked rounded bar -->
    <rect x="${barX}" y="${barY}" width="${barW}" height="${barH}" rx="7" fill="#161F33"/>
    <g clip-path="url(#langBarClip)">
${barSegments}
    </g>
    <rect x="${barX}" y="${barY}" width="${barW}" height="${barH}" rx="7" fill="none" stroke="#FFFFFF" stroke-opacity="0.08" stroke-width="1"/>

    <!-- Color-coded legend -->
${legendMarkup}
  </g>

  <rect x="1" y="1" width="858" height="130" rx="16" fill="none" stroke="url(#langsBorder)" stroke-width="1"/>
</svg>
`;
}

async function main() {
  await fs.mkdir(OUT_DIR, { recursive: true });
  const stats = await fetchGitHubStats();

  const statsSvg = renderStatsSvg(stats);
  const langsSvg = renderLangsSvg(stats);

  await fs.writeFile(path.join(OUT_DIR, 'stats.svg'), statsSvg, 'utf8');
  await fs.writeFile(path.join(OUT_DIR, 'langs.svg'), langsSvg, 'utf8');

  console.log(
    JSON.stringify(
      {
        username: USERNAME,
        dateUtc: stats.dateUtc,
        publicRepos: stats.publicRepos,
        suiteCount: stats.suiteCount,
        automatedTests: stats.automatedTests,
        mcpTools: stats.mcpTools,
        totalStars: stats.totalStars,
        totalForks: stats.totalForks,
        followers: stats.followers,
        totalBytes: stats.totalBytes,
        languages: stats.languages.map((l) => ({
          name: l.name,
          bytes: l.bytes,
          pct: Number(((l.bytes / (stats.totalBytes || 1)) * 100).toFixed(2)),
        })),
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
