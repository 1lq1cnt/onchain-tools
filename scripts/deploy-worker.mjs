import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const configPath = path.join(ROOT, 'config.json');
const workerPath = path.join(ROOT, 'worker', 'worker.mjs');
const envPath = path.join(ROOT, '.env');

function loadEnvToken() {
  if (process.env.CLOUDFLARE_API_TOKEN) return process.env.CLOUDFLARE_API_TOKEN.trim();
  if (fs.existsSync(envPath)) {
    const content = fs.readFileSync(envPath, 'utf8');
    const match = content.match(/^CLOUDFLARE_API_TOKEN=(.+)$/m);
    if (match) return match[1].trim().replace(/^["']|["']$/g, '');
  }
  return '';
}

const token = loadEnvToken();
if (!token) {
  console.log([
    'CLOUDFLARE_API_TOKEN не найден.',
    'Чтобы задеплоить бесплатный бэкенд DirectUSDT (Cloudflare Workers + KV, $0 без карты):',
    '1. Откройте https://dash.cloudflare.com/profile/api-tokens -> Create Token -> шаблон "Edit Cloudflare Workers".',
    '2. Передайте токен в .env (CLOUDFLARE_API_TOKEN=...) или переменной окружения.',
    '3. Запустите: node scripts/deploy-worker.mjs'
  ].join('\n'));
  process.exit(2);
}

const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
const SCRIPT_NAME = 'directusdt-api';
const KV_TITLE = 'DIRECTUSDT_KV';
const CF_API = 'https://api.cloudflare.com/client/v4';

async function cf(endpoint, options = {}) {
  const headers = { Authorization: `Bearer ${token}`, ...(options.headers || {}) };
  const res = await fetch(`${CF_API}${endpoint}`, { ...options, headers });
  const data = await res.json();
  if (!res.ok || data.success === false) {
    throw new Error(`Cloudflare API ${endpoint} failed (${res.status}): ${JSON.stringify(data.errors || data)}`);
  }
  return data.result;
}

// 1. Account ID
const accounts = await cf('/accounts');
if (!accounts?.length) throw new Error('No Cloudflare accounts accessible by this token');
const accountId = accounts[0].id;

// 2. workers.dev subdomain
let subdomain = '';
try {
  const sub = await cf(`/accounts/${accountId}/workers/subdomain`);
  subdomain = sub.subdomain;
} catch {
  const desired = `directusdt-${accountId.slice(0, 6).toLowerCase()}`;
  const created = await cf(`/accounts/${accountId}/workers/subdomain`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ subdomain: desired })
  });
  subdomain = created.subdomain;
}

// 3. KV namespace
const namespaces = await cf(`/accounts/${accountId}/storage/kv/namespaces?per_page=50`);
let kv = namespaces.find((n) => n.title === KV_TITLE);
if (!kv) {
  kv = await cf(`/accounts/${accountId}/storage/kv/namespaces`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: KV_TITLE })
  });
  console.log(`[deploy-worker] Created KV namespace ${KV_TITLE} (${kv.id})`);
}

// 4. Upload ES module Worker via FormData
const workerCode = fs.readFileSync(workerPath, 'utf8');
const metadata = {
  main_module: 'worker.mjs',
  compatibility_date: '2025-01-01',
  bindings: [
    { type: 'kv_namespace', name: 'PAY_KV', namespace_id: kv.id },
    { type: 'plain_text', name: 'PLATFORM_WALLET', text: config.payment.platformWallet },
    { type: 'plain_text', name: 'USDT_CONTRACT', text: config.payment.usdtContract },
    { type: 'plain_text', name: 'SITE_URL', text: config.siteUrl }
  ]
};

const form = new FormData();
form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }), 'metadata.json');
form.append('worker.mjs', new Blob([workerCode], { type: 'application/javascript+module' }), 'worker.mjs');

await cf(`/accounts/${accountId}/workers/scripts/${SCRIPT_NAME}`, {
  method: 'PUT',
  body: form
});

// 5. Enable workers.dev route
await cf(`/accounts/${accountId}/workers/scripts/${SCRIPT_NAME}/subdomain`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ enabled: true })
});

const workerUrl = `https://${SCRIPT_NAME}.${subdomain}.workers.dev`;
config.workerUrl = workerUrl;
fs.writeFileSync(configPath, JSON.stringify(config, null, 2) + '\n', 'utf8');
console.log(`[deploy-worker] LIVE at ${workerUrl}`);

// Rebuild static site with live workerUrl baked in
const { execFileSync } = await import('node:child_process');
execFileSync('node', [path.join(ROOT, 'scripts', 'build.mjs')], { stdio: 'inherit' });
