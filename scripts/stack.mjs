// Which dependencies count as "stack", and how they are shown. Keys come from manifests:
// npm package names as written, "crate:<name>" from Cargo.toml, "py:<name>" from Python files,
// "image:<name>" from Dockerfile/compose, "file:<name>" for files whose presence says enough.
// slug = simple-icons slug; a key whose slug is missing from simple-icons is skipped at build time.
const E = (group, label, slug, keys) => keys.map((k) => [k, { group, label, slug }]);

export const GROUPS = ['Frontend', 'Backend', 'Data', 'Platform', 'Tooling'];

export const STACK = new Map([
  ...E('Frontend', 'React', 'react', ['react']),
  ...E('Frontend', 'Next.js', 'nextdotjs', ['next']),
  ...E('Frontend', 'Tailwind CSS', 'tailwindcss', ['tailwindcss', '@tailwindcss/postcss', '@tailwindcss/vite']),
  ...E('Frontend', 'three.js', 'threedotjs', ['three', '@react-three/fiber']),
  ...E('Frontend', 'Motion', 'framer', ['motion', 'framer-motion']),
  ...E('Frontend', 'GSAP', 'greensock', ['gsap']),
  ...E('Frontend', 'Vue', 'vuedotjs', ['vue']),
  ...E('Frontend', 'Svelte', 'svelte', ['svelte']),
  ...E('Frontend', 'Astro', 'astro', ['astro']),
  ...E('Frontend', 'Redux', 'redux', ['redux', '@reduxjs/toolkit']),
  ...E('Frontend', 'TanStack Query', 'reactquery', ['@tanstack/react-query']),
  ...E('Frontend', 'Sass', 'sass', ['sass']),
  ...E('Frontend', 'Electron', 'electron', ['electron']),
  ...E('Frontend', 'Tauri', 'tauri', ['crate:tauri', '@tauri-apps/api']),

  ...E('Backend', 'Node.js', 'nodedotjs', ['file:package.json']),
  ...E('Backend', 'Express', 'express', ['express']),
  ...E('Backend', 'Fastify', 'fastify', ['fastify']),
  ...E('Backend', 'Hono', 'hono', ['hono']),
  ...E('Backend', 'discord.js', 'discorddotjs', ['discord.js']),
  ...E('Backend', 'Prisma', 'prisma', ['prisma', '@prisma/client']),
  ...E('Backend', 'Drizzle', 'drizzle', ['drizzle-orm']),
  ...E('Backend', 'Socket.IO', 'socketdotio', ['socket.io', 'socket.io-client']),
  ...E('Backend', 'GraphQL', 'graphql', ['graphql']),
  ...E('Backend', 'Zod', 'zod', ['zod']),
  ...E('Backend', 'Stripe', 'stripe', ['stripe', '@stripe/stripe-js']),
  ...E('Backend', 'FastAPI', 'fastapi', ['py:fastapi']),
  ...E('Backend', 'Flask', 'flask', ['py:flask']),
  ...E('Backend', 'Django', 'django', ['py:django']),

  ...E('Data', 'PostgreSQL', 'postgresql', ['pg', 'postgres', '@neondatabase/serverless', 'crate:sqlx', 'crate:postgres', 'crate:tokio-postgres', 'py:psycopg', 'py:psycopg2', 'image:postgres']),
  ...E('Data', 'Firebase', 'firebase', ['firebase', 'firebase-admin', 'file:firebase.json']),
  ...E('Data', 'Redis', 'redis', ['redis', 'ioredis', '@upstash/redis', 'crate:redis', 'py:redis', 'image:redis', 'image:valkey']),
  ...E('Data', 'MySQL', 'mysql', ['mysql', 'mysql2', 'image:mysql', 'image:mariadb']),
  ...E('Data', 'SQLite', 'sqlite', ['better-sqlite3', 'sqlite3', 'sqlite', 'crate:rusqlite', 'file:d1']),
  ...E('Data', 'MongoDB', 'mongodb', ['mongodb', 'mongoose', 'py:pymongo', 'image:mongo']),
  ...E('Data', 'Supabase', 'supabase', ['@supabase/supabase-js']),

  ...E('Platform', 'Docker', 'docker', ['file:docker']),
  ...E('Platform', 'GitHub Actions', 'githubactions', ['file:workflows']),
  ...E('Platform', 'CF Workers', 'cloudflareworkers', ['file:wrangler', 'wrangler', '@cloudflare/workers-types']),
  ...E('Platform', 'nginx', 'nginx', ['image:nginx']),
  ...E('Platform', 'Vercel', 'vercel', ['@vercel/analytics', '@vercel/speed-insights', 'file:vercel.json']),
  ...E('Platform', 'Caddy', 'caddy', ['image:caddy']),

  ...E('Tooling', 'ESLint', 'eslint', ['eslint']),
  ...E('Tooling', 'Vitest', 'vitest', ['vitest']),
  ...E('Tooling', 'Vite', 'vite', ['vite']),
  ...E('Tooling', 'Prettier', 'prettier', ['prettier']),
  ...E('Tooling', 'Jest', 'jest', ['jest']),
  ...E('Tooling', 'Biome', 'biome', ['@biomejs/biome']),
  ...E('Tooling', 'Turborepo', 'turborepo', ['turbo']),
  ...E('Tooling', 'Webpack', 'webpack', ['webpack']),
  ...E('Tooling', 'pnpm', 'pnpm', ['file:pnpm-lock.yaml']),
]);

// Manifests worth reading. Shallow paths only: deep ones are usually vendored code.
export const MANIFEST = /(^|\/)(package\.json|Cargo\.toml|pyproject\.toml|requirements\.txt|wrangler\.(toml|jsonc?)|firebase\.json|vercel\.json|pnpm-lock\.yaml|Dockerfile|(docker-)?compose\.ya?ml)$/;
export const SKIP_PATH = /(^|\/)(node_modules|vendor|third_party|target|dist|build|out|\.next|examples?|fixtures)\//;

// Turns one manifest file into dictionary keys.
export function keysOf(base, text) {
  if (base === 'package.json') {
    try { const j = JSON.parse(text); return ['file:package.json', ...Object.keys({ ...j.dependencies, ...j.devDependencies })]; } catch { return []; }
  }
  if (base === 'Cargo.toml') {
    const out = []; let on = false;
    for (const line of text.split('\n')) {
      const sec = line.match(/^\s*\[(.+)\]/);
      if (sec) { on = /dependencies$/.test(sec[1]); const m = sec[1].match(/dependencies\.([\w-]+)$/); if (m) out.push('crate:' + m[1]); continue; }
      const m = on && line.match(/^\s*([\w-]+)\s*[=.]/);
      if (m) out.push('crate:' + m[1]);
    }
    return out;
  }
  if (base === 'requirements.txt' || base === 'pyproject.toml') {
    return [...text.matchAll(/^\s*"?([A-Za-z][\w.-]*)\s*(?:[=<>~![;,"]|$)/gm)].map((m) => 'py:' + m[1].toLowerCase());
  }
  if (base === 'Dockerfile' || /compose\.ya?ml$/.test(base)) {
    return ['file:docker', ...[...text.matchAll(/(?:image:|FROM)\s+["']?([\w./-]+)/g)].map((m) => 'image:' + m[1].split('/').pop())];
  }
  if (base.startsWith('wrangler.')) return ['file:wrangler', ...(/d1_databases/.test(text) ? ['file:d1'] : [])];
  return ['file:' + base];
}
