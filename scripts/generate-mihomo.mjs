#!/usr/bin/env node
/**
 * 本地 FlClash（v0.9.6+ / Concord 内核）标准配置生成器（proxy-providers 版）
 *
 * 流程：
 *   1. 读取本机机场清单（默认 ~/.config/mihomo/airports.json，物理隔离 Git 仓库）
 *   2. 拉取仓库最新的 managed.js（支持 --local 使用本地版）并加载其配置与兜底提取函数
 *   3. 并发拉取各机场原订阅 YAML，复用 managed.js 的 deriveNodeDnsFallback() 与
 *      Bettbox core/profile/merge.go 的隔离展开/化简算法提取私有 DNS 与 hosts（不把节点写死）
 *   4. 构造骨架占位节点执行 managed.js 的 main()，后处理为 FlClash（Concord）标准 YAML：
 *      - proxies 仅保留直连节点，机场订阅写入 proxy-providers（支持独立更新与流量展示）
 *      - 将手动选择 / 自动选择 / 地区组 / 高低倍率组 / 其他节点转换为 include-all-providers + 兼容正则 filter
 *      - 将吹雪移联智能优选组（智能-*）升级为 Concord 原生 type: smart + use + filter
 *      - 保留 select 组原生的 default-selected（维持候选列表原序）
 *      - 代理测速地址统一为 HTTPS（适配 Concord unified-delay 二次 HEAD 与 smart 探针复用）
 *      - 注入非国内目标 QUIC（UDP 443）拦截规则，避免不支持 UDP 的节点形成 QUIC 黑洞（保留直连 QUIC）
 *      - 清理 Bettbox 专属字段（path-in-bundle、x-region、x-region-nodes）与 MATCH 后不可达规则
 *   5. 输出标准配置（默认 ~/.config/mihomo/mihomo.yaml）
 */

import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import util from 'node:util';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

const DEFAULT_MANAGED_URL =
  'https://raw.githubusercontent.com/frostmage1250/bettbox-managed-script/main/managed.js';
const DEFAULT_CONFIG_DIR = path.join(os.homedir(), '.config', 'mihomo');
const DEFAULT_AIRPORTS_PATH = path.join(DEFAULT_CONFIG_DIR, 'airports.json');
const FALLBACK_AIRPORTS_PATH = path.join(REPO_ROOT, 'airports.json');
const DEFAULT_OUTPUT_PATH = path.join(DEFAULT_CONFIG_DIR, 'mihomo.yaml');
const DEFAULT_UA = 'clash.meta';
const DEFAULT_INTERVAL = 43200; // 12 小时
const DEFAULT_TIMEOUT_MS = 25000;
// FlClash 内置 HTTPS 测速地址，避免 Concord unified-delay 下明文 http:// 二次 HEAD 告警，并让 provider 与 smart 组共享探针结果
const FLCLASH_PROXY_TEST_URL = 'https://www.gstatic.com/generate_204';

// FlClash 顶层运行参数（未开启通用覆写时按此生效）
const TOP_LEVEL_SETTINGS = {
  mode: 'rule',
  'log-level': 'error',
  ipv6: true,
  'unified-delay': true,
  'tcp-concurrent': true,
  'keep-alive-interval': 30,
};

// 仅对含复杂负向前瞻/后行断言、无法自动直转 RE2 的内置正则提供显式 RE2 等价式；
// 其余地区/倍率/智能组/信息节点正则均从 managed.js 动态转换，避免重复维护与漂移。
const RE2_FILTER_OVERRIDES = {
  韩国: '🇰🇷|韩国|南韩|首尔|汉城|仁川|春川|釜山|大邱|大田|光州|济州|(?:^|[^A-Za-z])(?:KR|KOR|ICN|(?i:korean?|seoul|incheon|chuncheon|busan|pusan|jeju))(?:[^A-Za-z]|$)',
  低倍率节点:
    '(?i)(?:^|[^\\d.])0(?:\\.[0-5]|[*×✕✖⨯⨉倍]|x(?:[^A-Za-z]|$))|(?:[*×✕✖⨯⨉]|(?:^|[^A-Za-z])x)0(?:\\.[0-5]\\d*)?(?:[^\\d.]|$)|下载|低倍|免费|(?:^|[^A-Za-z])free(?:[^A-Za-z]|$)',
};

const DUMMY_PREFIX = '__MIHOMO_TEMPLATE_DUMMY__';

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const mapValue = (v) => (isPlainObject(v) ? v : null);
const mapItems = (v) => (Array.isArray(v) ? v.filter(isPlainObject) : []);
const stringValue = (v) => (v == null ? '' : String(v));
const sortedKeys = (obj) => (obj ? Object.keys(obj).sort() : []);
const toNonEmptyList = (raw) =>
  (Array.isArray(raw) ? raw : raw == null ? [] : [raw]).map((v) => String(v ?? '').trim()).filter(Boolean);

function isIpAddress(server) {
  if (typeof server !== 'string') return false;
  let value = server.trim();
  if (!value) return false;
  if (value.startsWith('[') && value.endsWith(']')) value = value.slice(1, -1);
  const zoneIndex = value.indexOf('%');
  if (zoneIndex !== -1) value = value.slice(0, zoneIndex);
  return net.isIP(value) !== 0;
}

function canonicalJSON(v) {
  if (Array.isArray(v)) return `[${v.map(canonicalJSON).join(',')}]`;
  if (isPlainObject(v)) {
    return `{${sortedKeys(v)
      .map((k) => `${JSON.stringify(k)}:${canonicalJSON(v[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v);
}

// ===== JS 正则转 Mihomo RE2 与骨架样例推导 =====

function jsRegexToRe2(regex) {
  if (!util.types.isRegExp(regex)) return String(regex ?? '');
  const src = regex.source
    .replace(/\\\//g, '/')
    .replace(/\(\?<!\[([^\^\]]+)\]\)/g, '(?:^|[^$1])')
    .replace(/\(\?!\[([^\^\]]+)\]\)/g, '(?:[^$1]|$)');
  return regex.ignoreCase && !src.startsWith('(?i)') ? `(?i)${src}` : src;
}

function toRe2Filter(name, regex) {
  if (name && RE2_FILTER_OVERRIDES[name]) return RE2_FILTER_OVERRIDES[name];
  const pattern = util.types.isRegExp(regex) ? jsRegexToRe2(regex) : name ? `(?i)${name}` : '';
  if (/\(\?[<!=]/.test(pattern)) {
    console.warn(`[警告] 策略组 "${name}" 的正则包含 Mihomo RE2 不支持的零宽断言，建议在 RE2_FILTER_OVERRIDES 中补充等价式`);
  }
  return pattern;
}

function scopeRe2Flags(pattern) {
  return pattern.startsWith('(?i)') ? `(?i:${pattern.slice(4)})` : `(?:${pattern})`;
}

function joinRe2Patterns(patterns) {
  const clean = patterns.filter(Boolean);
  if (clean.length <= 1) return clean[0] || '';
  return clean.map(scopeRe2Flags).join('|');
}

function sampleFromRegex(regex) {
  if (!util.types.isRegExp(regex)) return String(regex ?? '');
  let s = regex.source;
  for (let prev; s !== prev; ) {
    prev = s;
    s = s.replace(/\((?:\?:)?([^()]*)\)/g, (_, inner) => inner.split('|')[0]);
  }
  s = s.split('|')[0];
  return s.replace(/\\(.)/g, '$1').replace(/[$^]/g, '');
}

// ===== 移植自 Bettbox core/profile/node_dns.go 与 merge.go 的节点域名收集与跨机场 DNS 隔离合并 =====

function hostSpecificity(pattern) {
  if (pattern.startsWith('+.')) return 2;
  if (pattern.startsWith('.')) return 1;
  if (pattern.includes('*')) return 0;
  return 3;
}

function matchWildcardParts(patternParts, domainParts) {
  if (patternParts.length !== domainParts.length) return false;
  for (let i = 0; i < patternParts.length; i++) {
    if (patternParts[i] !== '*' && patternParts[i] !== domainParts[i]) return false;
  }
  return true;
}

function createDomainPatterns() {
  const exact = new Map();
  const plus = new Map();
  const dot = new Map();
  const wild = [];
  return {
    add(pattern, target) {
      const p = pattern.trim().toLowerCase();
      const spec = hostSpecificity(p);
      if (spec === 3) {
        if (!exact.has(p)) exact.set(p, target);
      } else if (spec === 2) {
        const k = p.slice(2);
        if (!plus.has(k)) plus.set(k, target);
      } else if (spec === 1) {
        const k = p.slice(1);
        if (!dot.has(k)) dot.set(k, target);
      } else {
        wild.push({ parts: p.split('.'), target });
      }
    },
    find(domain) {
      if (exact.has(domain)) return exact.get(domain);
      if (plus.has(domain)) return plus.get(domain);
      for (let rest = domain; ; ) {
        const idx = rest.indexOf('.');
        if (idx < 0) break;
        rest = rest.slice(idx + 1);
        if (plus.has(rest)) return plus.get(rest);
        if (dot.has(rest)) return dot.get(rest);
      }
      if (wild.length > 0) {
        const parts = domain.split('.');
        for (const item of wild) {
          if (matchWildcardParts(item.parts, parts)) return item.target;
        }
      }
      return null;
    },
  };
}

function hostsDomainTarget(mapping, domain) {
  let target = '';
  let current = domain;
  for (let i = 0; i < 8; i++) {
    const value = mapping.find(current);
    if (!value) return target;
    if (isIpAddress(value)) return '';
    target = value;
    current = value;
  }
  return '';
}

function extractNodeDomains(proxies, hosts) {
  const order = [];
  const exact = new Set();
  const add = (domain) => {
    if (!domain || isIpAddress(domain) || exact.has(domain)) return;
    exact.add(domain);
    order.push(domain);
  };
  const mapping = createDomainPatterns();
  for (const [key, value] of Object.entries(mapValue(hosts) || {})) {
    const target = toNonEmptyList(value)[0] || '';
    if (target) mapping.add(key, target.toLowerCase());
  }
  for (const proxy of mapItems(proxies)) {
    const servers = [proxy.server, ...mapItems(proxy.peers).map((peer) => peer.server)];
    for (const raw of servers) {
      const server = stringValue(raw).trim().toLowerCase();
      add(server);
      add(hostsDomainTarget(mapping, server));
    }
  }
  return order;
}

function domainPatternScore(pattern, domain) {
  if (pattern === domain) return 1000;
  const labels = pattern.split('.').length;
  if (pattern.startsWith('+.')) {
    const base = pattern.slice(2);
    if (domain === base || domain.endsWith(`.${base}`)) return 100 + (labels - 1) * 2 + 1;
    return -1;
  }
  if (pattern.startsWith('.')) {
    if (domain.endsWith(pattern)) return 100 + (labels - 1) * 2;
    return -1;
  }
  if (pattern.includes('*')) {
    const pLabels = pattern.split('.');
    const dLabels = domain.split('.');
    if (pLabels.length !== dLabels.length) return -1;
    for (let i = 0; i < pLabels.length; i++) {
      if (pLabels[i] !== '*' && pLabels[i] !== dLabels[i]) return -1;
    }
    return 100 + labels * 2 - 1;
  }
  return -1;
}

function expandNameserverPolicy(policy, domains) {
  const result = {};
  if (!isPlainObject(policy)) return result;
  const rules = [];
  for (const key of sortedKeys(policy)) {
    for (const rawPattern of key.split(',')) {
      const pattern = rawPattern.trim().toLowerCase();
      if (!pattern || pattern.includes(':')) continue;
      rules.push({ pattern, value: policy[key] });
    }
  }
  for (const domain of domains) {
    let best = -1;
    let score = -1;
    for (let i = 0; i < rules.length; i++) {
      const val = domainPatternScore(rules[i].pattern, domain);
      if (val > score) {
        best = i;
        score = val;
      }
    }
    if (best >= 0) {
      result[domain] = rules[best].value;
    }
  }
  // 保留显式配置在 proxy-server-nameserver-policy 但未出现在当前节点列表的纯域名规则
  for (const r of rules) {
    if (!domains.some((d) => domainPatternScore(r.pattern, d) >= 0) && !(r.pattern in result)) {
      result[r.pattern] = r.value;
    }
  }
  return result;
}

function dnsValueKey(value) {
  if (!Array.isArray(value)) return canonicalJSON(value);
  return canonicalJSON(value.map((item) => String(item)).sort());
}

function simplifyDomainPolicy(policy, allDomains = []) {
  const result = {};
  const groups = new Map();
  const suffixes = [];

  const allDomainSet = new Set(allDomains);
  const suffixTotals = new Map();
  for (const d of allDomainSet) {
    const parts = d.split('.');
    if (parts.length < 3) continue;
    const suf = parts.slice(-2).join('.');
    suffixTotals.set(suf, (suffixTotals.get(suf) || 0) + 1);
  }

  for (const domain of sortedKeys(policy)) {
    const value = policy[domain];
    const parts = domain.split('.');
    if (
      domain.startsWith('+.') ||
      domain.startsWith('.') ||
      domain.includes('*') ||
      domain.includes(':') ||
      parts.length < 3
    ) {
      result[domain] = value;
      continue;
    }
    const suffix = parts.slice(-2).join('.');
    if (!groups.has(suffix)) {
      suffixes.push(suffix);
      groups.set(suffix, []);
    }
    groups.get(suffix).push({ domain, value, key: dnsValueKey(value) });
  }

  for (const suffix of suffixes) {
    const entries = groups.get(suffix);
    let same = entries.length >= 2;
    for (let i = 1; i < entries.length; i++) {
      if (entries[i].key !== entries[0].key) {
        same = false;
        break;
      }
    }
    const wildcard = `+.${suffix}`;
    const totalUnderSuffix = suffixTotals.get(suffix) || 0;
    const bareConflict =
      suffix in result
        ? dnsValueKey(result[suffix]) !== entries[0].key
        : allDomainSet.has(suffix);
    if (
      same &&
      !(wildcard in result) &&
      !(`.${suffix}` in result) &&
      !(totalUnderSuffix > entries.length) &&
      !bareConflict
    ) {
      result[wildcard] = entries[0].value;
      delete result[suffix];
      continue;
    }
    for (const item of entries) {
      result[item.domain] = item.value;
    }
  }
  return result;
}

// ===== CLI 与配置加载 =====

function parseArgs(argv) {
  const opts = {
    airports: null,
    output: DEFAULT_OUTPUT_PATH,
    managed: null,
    local: false,
    skipFetch: false,
    timeout: DEFAULT_TIMEOUT_MS,
    help: false,
  };

  const requireValue = (flag, index) => {
    const val = argv[index + 1];
    if (val == null || val.startsWith('-')) throw new Error(`参数 ${flag} 缺少取值`);
    return val;
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') opts.help = true;
    else if (arg === '--local') opts.local = true;
    else if (arg === '--skip-fetch') opts.skipFetch = true;
    else if (arg === '--airports' || arg === '-a') opts.airports = requireValue(arg, i++);
    else if (arg === '--output' || arg === '-o') opts.output = requireValue(arg, i++);
    else if (arg === '--managed' || arg === '-m') opts.managed = requireValue(arg, i++);
    else if (arg === '--timeout') {
      const parsed = Number(requireValue(arg, i++));
      opts.timeout = Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_TIMEOUT_MS;
    } else throw new Error(`未知参数: ${arg}（使用 --help 查看用法）`);
  }
  return opts;
}

function printHelp() {
  console.log(
    `
用法: node scripts/generate-mihomo.mjs [选项]

选项:
  -a, --airports <路径>    机场清单 JSON 路径
                           默认优先: ${DEFAULT_AIRPORTS_PATH}
                           次选:     ${FALLBACK_AIRPORTS_PATH}
  -o, --output <路径>      输出 YAML 路径（默认: ${DEFAULT_OUTPUT_PATH}）
  -m, --managed <URL|路径> 指定 managed.js 的远程 URL 或本地路径
      --local              直接使用仓库本地的 managed.js（不从 GitHub 拉取）
      --skip-fetch         跳过拉取机场订阅（离线测试用，不提取私有 DNS / hosts）
      --timeout <毫秒>     单个请求超时时间（默认: ${DEFAULT_TIMEOUT_MS}）
  -h, --help               显示此帮助信息
`.trim(),
  );
}

async function fileExists(p) {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

async function loadAirportsConfig(explicitPath) {
  let targetPath = explicitPath;
  if (!targetPath) {
    if (await fileExists(DEFAULT_AIRPORTS_PATH)) targetPath = DEFAULT_AIRPORTS_PATH;
    else if (await fileExists(FALLBACK_AIRPORTS_PATH)) targetPath = FALLBACK_AIRPORTS_PATH;
    else {
      throw new Error(
        `未找到机场清单文件。\n请先创建 ${DEFAULT_AIRPORTS_PATH}（可参考仓库内的 airports.example.json）。`,
      );
    }
  }

  const raw = await fs.readFile(targetPath, 'utf8');
  const parsed = JSON.parse(raw);

  const defaults = !Array.isArray(parsed) && isPlainObject(parsed?.defaults) ? parsed.defaults : {};
  // 仅读取 airports.json 中显式提供的 customOptions 覆写；默认完全遵循 managed.js 自身的 ruleOptionsEnable
  const customOptions = !Array.isArray(parsed) && isPlainObject(parsed?.customOptions) ? parsed.customOptions : {};
  const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.airports) ? parsed.airports : null;
  if (!list || list.length === 0) {
    throw new Error(`机场清单 ${targetPath} 为空或格式不正确（应为数组或 { airports: [...] }）。`);
  }

  const seenNames = new Set();
  const airports = [];
  for (const item of list) {
    if (!item || item.enabled === false) continue;
    const name = String(item.name ?? item.prefix ?? '').trim();
    const url = String(item.url ?? '').trim();
    if (!name || !url) {
      throw new Error(`机场清单中存在缺少 name 或 url 的条目: ${JSON.stringify(item)}`);
    }
    if (seenNames.has(name)) {
      throw new Error(`机场名称重复: "${name}"，请确保每个机场的 name 唯一。`);
    }
    seenNames.add(name);
    airports.push({
      name,
      url,
      ua: String(item.ua ?? defaults.ua ?? DEFAULT_UA),
      interval: Number(item.interval ?? defaults.interval ?? DEFAULT_INTERVAL),
      prefix:
        item.prefix !== undefined && item.name !== undefined
          ? String(item.prefix)
          : defaults.prefix !== undefined
            ? String(defaults.prefix)
            : `[${name}] - `,
      excludeFilter: item.excludeFilter ?? defaults.excludeFilter ?? null,
      // 默认直连拉取订阅，避免配合 empty-fallback: REJECT 在冷启动时死锁；可在 airports.json 显式设 "" 或策略组名覆写
      proxy: item.proxy ?? defaults.proxy ?? 'DIRECT',
      skipDnsExtract: Boolean(item.skipDnsExtract ?? defaults.skipDnsExtract ?? false),
    });
  }

  if (airports.length === 0) {
    throw new Error(`机场清单 ${targetPath} 中没有启用的机场。`);
  }

  return { targetPath, airports, customOptions };
}

function formatBytes(n) {
  const num = Number(n);
  if (!Number.isFinite(num) || num < 0) return '?';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let idx = 0;
  let val = num;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val.toFixed(1)}${units[idx]}`;
}

function summarizeUserinfo(header) {
  if (!header) return '无流量头';
  const kv = {};
  for (const part of header.split(';')) {
    const [k, v] = part.split('=').map((s) => s?.trim());
    if (k && v) kv[k.toLowerCase()] = Number(v);
  }
  if (kv.total > 0) {
    const used = (kv.upload || 0) + (kv.download || 0);
    const remain = Math.max(0, kv.total - used);
    return `剩余 ${formatBytes(remain)} / ${formatBytes(kv.total)}`;
  }
  return '含流量头';
}

function emptyAirportResult(airport) {
  return {
    airportName: airport.name,
    fetched: false,
    domains: [],
    proxyNames: [],
    nodeDns: { hosts: {}, 'fake-ip-filter': [], 'proxy-server-nameserver-policy': {} },
  };
}

async function fetchAirportMetadata(airport, timeoutMs, deriveNodeDnsFallback) {
  if (airport.skipDnsExtract) {
    console.log(`  [跳过提取] ${airport.name}（skipDnsExtract=true）`);
    return emptyAirportResult(airport);
  }

  try {
    const res = await fetch(airport.url, {
      headers: { 'User-Agent': airport.ua },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);

    const userinfo = res.headers.get('subscription-userinfo');
    const text = (await res.text()).replace(/^\uFEFF/, '');

    let doc = null;
    try {
      doc = YAML.parse(text, { uniqueKeys: false });
    } catch {
      console.log(`  [提示] ${airport.name}（${summarizeUserinfo(userinfo)}）: 非标准 YAML，跳过 DNS/hosts 提取，仍保留为 proxy-provider`);
      return emptyAirportResult(airport);
    }

    if (!isPlainObject(doc)) {
      console.log(`  [提示] ${airport.name}（${summarizeUserinfo(userinfo)}）: 无 YAML 对象结构，跳过 DNS/hosts 提取`);
      return emptyAirportResult(airport);
    }

    const proxies = mapItems(doc.proxies);
    const proxyNames = proxies.map((p) => stringValue(p.name)).filter(Boolean);
    const hostsMap = mapValue(doc.hosts) || mapValue(doc.dns?.hosts) || {};
    const domains = extractNodeDomains(proxies, hostsMap);

    const rawNodeDns = typeof deriveNodeDnsFallback === 'function' ? deriveNodeDnsFallback(doc) || {} : {};
    const nodeDns = {
      'proxy-server-nameserver-policy': mapValue(rawNodeDns['proxy-server-nameserver-policy']) || {},
      'fake-ip-filter': Array.isArray(rawNodeDns['fake-ip-filter']) ? rawNodeDns['fake-ip-filter'] : [],
      hosts: mapValue(rawNodeDns.hosts) || {},
    };

    const hCount = Object.keys(nodeDns.hosts).length;
    const pCount = Object.keys(nodeDns['proxy-server-nameserver-policy']).length;
    const fCount = nodeDns['fake-ip-filter'].length;
    console.log(
      `  [成功] ${airport.name}（${summarizeUserinfo(userinfo)}，${proxies.length} 节点）: hosts=${hCount}, 私有DNS=${pCount}, fake-ip-filter=${fCount}`,
    );
    return { airportName: airport.name, fetched: true, domains, proxyNames, nodeDns };
  } catch (err) {
    console.warn(`  [警告] ${airport.name} 拉取失败（${err.message}），该机场仍写入 proxy-providers，但本次未提取其私有 DNS/hosts`);
    return emptyAirportResult(airport);
  }
}

// ===== managed.js 加载、执行与后处理 =====

async function loadManagedScript(opts) {
  const localPath = path.join(REPO_ROOT, 'managed.js');

  if (opts.managed) {
    if (/^https?:\/\//i.test(opts.managed)) {
      console.log(`拉取指定 managed.js: ${opts.managed}`);
      const res = await fetch(opts.managed, { signal: AbortSignal.timeout(opts.timeout) });
      if (!res.ok) throw new Error(`拉取 managed.js 失败: HTTP ${res.status}`);
      return { code: await res.text(), source: opts.managed };
    }
    const resolved = path.resolve(opts.managed);
    console.log(`读取本地 managed.js: ${resolved}`);
    return { code: await fs.readFile(resolved, 'utf8'), source: resolved };
  }

  if (opts.local) {
    console.log(`读取仓库本地 managed.js: ${localPath}`);
    return { code: await fs.readFile(localPath, 'utf8'), source: localPath };
  }

  try {
    console.log(`拉取仓库最新 managed.js: ${DEFAULT_MANAGED_URL}`);
    const res = await fetch(DEFAULT_MANAGED_URL, { signal: AbortSignal.timeout(opts.timeout) });
    if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
    return { code: await res.text(), source: DEFAULT_MANAGED_URL };
  } catch (err) {
    console.warn(`[警告] 远程拉取 managed.js 失败（${err.message}），自动回退到仓库本地版本: ${localPath}`);
    return { code: await fs.readFile(localPath, 'utf8'), source: localPath };
  }
}

function loadManagedModule(code, customOptions) {
  const wrappedCode = `
${code}
;globalThis.__EXPORTED__ = {
  main,
  deriveNodeDnsFallback: typeof deriveNodeDnsFallback === 'function' ? deriveNodeDnsFallback : null,
  activeRegionDefinitions: typeof activeRegionDefinitions !== 'undefined' ? activeRegionDefinitions : [],
  rateRegionDefinitions: typeof rateRegionDefinitions !== 'undefined' ? rateRegionDefinitions : [],
  smartGroupDefinitions: typeof smartGroupDefinitions !== 'undefined' ? smartGroupDefinitions : [],
  excludeFilter: typeof excludeFilter !== 'undefined' ? excludeFilter : null,
  ruleOptionsEnable: typeof ruleOptionsEnable !== 'undefined' ? ruleOptionsEnable : {},
  directProxies: typeof directProxies !== 'undefined' ? directProxies : [],
  prefixRules: typeof prefixRules !== 'undefined' ? prefixRules : [],
  proxyTestUrl: typeof proxyTestUrl !== 'undefined' ? proxyTestUrl : 'http://www.google.com/blank.html',
};
`;

  const sandbox = vm.createContext({ console, URL });
  vm.runInContext(wrappedCode, sandbox, { filename: 'managed.js' });

  const exported = sandbox.__EXPORTED__;
  if (!exported || typeof exported.main !== 'function') {
    throw new Error('managed.js 中未找到 main(config) 函数');
  }

  if (Object.keys(customOptions).length > 0 && isPlainObject(exported.ruleOptionsEnable)) {
    Object.assign(exported.ruleOptionsEnable, customOptions);
  }

  return exported;
}

function planSmartGroups(managed, airports, airportResults, skipFetch) {
  const { smartGroupDefinitions, ruleOptionsEnable } = managed;
  if (ruleOptionsEnable.极简国内外分流模式 || !ruleOptionsEnable.生成吹雪移联智能组) return [];
  if (!Array.isArray(smartGroupDefinitions) || smartGroupDefinitions.length === 0) return [];

  const resultByAirport = new Map(airportResults.map((r) => [r.airportName, r]));
  const plans = [];

  for (const def of smartGroupDefinitions) {
    if (!def || typeof def.name !== 'string' || !util.types.isRegExp(def.regex)) continue;
    const hasProviderRegex = util.types.isRegExp(def.providerRegex);
    const matchedProviders = hasProviderRegex
      ? airports.filter((a) => def.providerRegex.test(a.name) || def.providerRegex.test(a.prefix))
      : [];

    let useProviders = [];
    let matchedSample = null;

    if (matchedProviders.length > 0) {
      useProviders = matchedProviders.map((a) => a.name);
      for (const a of matchedProviders) {
        const res = resultByAirport.get(a.name);
        const hit = res?.proxyNames.find((n) => def.regex.test(n));
        if (hit) {
          matchedSample = `${a.prefix || `[${a.name}] - `}${hit}`;
          break;
        }
      }
    } else if (!hasProviderRegex) {
      useProviders = [];
    } else if (!skipFetch) {
      // 机场名/前缀未显式命中 providerRegex 时，按实际节点内容回退（对齐 managed.js 单订阅降级逻辑）
      const matchingAirports = airports.filter((a) =>
        resultByAirport.get(a.name)?.proxyNames.some((n) => def.regex.test(n)),
      );
      if (matchingAirports.length === 0) continue;
      useProviders = airports.length === 1 ? [] : matchingAirports.map((a) => a.name);
      const first = matchingAirports[0];
      const hit = resultByAirport.get(first.name).proxyNames.find((n) => def.regex.test(n));
      matchedSample = hit;
    } else if (airports.length === 1) {
      // --skip-fetch 且仅单机场时允许降级按线路正则生成骨架
      useProviders = [];
    } else {
      continue;
    }

    const lineSample = sampleFromRegex(def.regex);
    const providerTag =
      useProviders.length > 0 && (!hasProviderRegex || def.providerRegex.test(useProviders[0]))
        ? useProviders[0]
        : hasProviderRegex
          ? sampleFromRegex(def.providerRegex)
          : '';
    const providerPrefix = providerTag ? `[${providerTag}] - ` : '';
    const dummyLabel =
      matchedSample &&
      def.regex.test(matchedSample) &&
      (!hasProviderRegex || useProviders.length === 0 || def.providerRegex.test(matchedSample))
        ? matchedSample
        : `${providerPrefix}${lineSample}`;

    plans.push({
      name: def.name,
      useProviders,
      filter: toRe2Filter(def.name, def.regex),
      dummyLabel,
    });
  }

  return plans;
}

function makeDummyProxy(label) {
  return {
    name: `${DUMMY_PREFIX}${label}`,
    type: 'ss',
    server: '127.0.0.1',
    port: 443,
    cipher: 'aes-128-gcm',
    password: 'dummy',
  };
}

function runManagedMain(managed, mergedNodeDns, smartPlans) {
  const { activeRegionDefinitions, ruleOptionsEnable } = managed;
  const dummyProxies = [];

  for (const region of activeRegionDefinitions) {
    let label = region.flag ? `${region.flag} ${region.name}` : region.name;
    if (util.types.isRegExp(region.regex) && !region.regex.test(label)) {
      label = sampleFromRegex(region.regex) || label;
    }
    dummyProxies.push(makeDummyProxy(label));
  }

  if (ruleOptionsEnable.生成高低倍率组) {
    dummyProxies.push(makeDummyProxy('0.2x 低倍率'));
    dummyProxies.push(makeDummyProxy('2x 高倍率'));
  }

  for (const plan of smartPlans) {
    dummyProxies.push(makeDummyProxy(plan.dummyLabel));
  }

  dummyProxies.push(makeDummyProxy('OTHER_REGION'));

  return managed.main({
    proxies: dummyProxies,
    'x-node-dns': mergedNodeDns,
  });
}

function sanitizeProviderFilename(name, index) {
  const safe = name
    .trim()
    .replace(/[\\/:*?"<>|\s]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return safe || `provider_${index + 1}`;
}

function postProcessConfig({ generated, airports, managed, smartPlans }) {
  const {
    activeRegionDefinitions,
    rateRegionDefinitions,
    excludeFilter,
    ruleOptionsEnable,
    directProxies,
    prefixRules,
    proxyTestUrl,
  } = managed;

  const regionFilterMap = new Map(
    activeRegionDefinitions.map((region) => [region.name, toRe2Filter(region.name, region.regex)]),
  );
  const rateFilterMap = new Map(
    rateRegionDefinitions.map((rate) => [rate.name, toRe2Filter(rate.name, rate.regex)]),
  );
  const smartPlanMap = new Map(smartPlans.map((plan) => [plan.name, plan]));

  const otherExcludeFilter = joinRe2Patterns([...regionFilterMap.values()]);

  // 动态按 managed.js 的 excludeFilter 与过滤开关组合默认 proxy-provider exclude-filter
  const defaultExcludeParts = [];
  if (ruleOptionsEnable.过滤非地区节点 && util.types.isRegExp(excludeFilter)) {
    defaultExcludeParts.push(jsRegexToRe2(excludeFilter));
  }
  if (ruleOptionsEnable.过滤低倍率节点 && rateFilterMap.has('低倍率节点')) {
    defaultExcludeParts.push(rateFilterMap.get('低倍率节点'));
  }
  if (ruleOptionsEnable.过滤高倍率节点 && rateFilterMap.has('高倍率节点')) {
    defaultExcludeParts.push(rateFilterMap.get('高倍率节点'));
  }
  const defaultExcludeFilter = joinRe2Patterns(defaultExcludeParts);

  const cleanProxies = Array.isArray(directProxies) ? directProxies : [];
  const preferIpv6 = Boolean(ruleOptionsEnable.优先连接IPv6节点);
  const effectiveProxyTestUrl = FLCLASH_PROXY_TEST_URL;

  // 1. 构建 proxy-providers
  const proxyProviders = {};
  const usedFilenames = new Set();
  airports.forEach((airport, idx) => {
    let fname = sanitizeProviderFilename(airport.name, idx);
    while (usedFilenames.has(fname)) fname = `${fname}_${idx + 1}`;
    usedFilenames.add(fname);

    const provider = {
      type: 'http',
      url: airport.url,
      path: `./providers/${fname}.yaml`,
      interval: airport.interval,
      header: {
        'User-Agent': [airport.ua],
      },
    };

    if (airport.proxy) provider.proxy = airport.proxy;
    const effectiveExcludeFilter =
      airport.excludeFilter !== null ? airport.excludeFilter : defaultExcludeFilter;
    if (effectiveExcludeFilter) provider['exclude-filter'] = effectiveExcludeFilter;

    const override = { udp: true };
    if (airport.prefix) override['additional-prefix'] = airport.prefix;
    if (preferIpv6) override['ip-version'] = 'ipv6-prefer';
    provider.override = override;

    provider['health-check'] = {
      enable: true,
      url: effectiveProxyTestUrl,
      interval: 300,
      lazy: true,
    };

    proxyProviders[airport.name] = provider;
  });

  // 2. 转换 proxy-groups
  const includeAllNames = new Set(['手动选择', '自动选择']);
  const cleanGroups = (generated['proxy-groups'] || []).map((group) => {
    const next = { ...group };
    delete next['x-region'];
    delete next['x-region-nodes'];

    if (next.url === proxyTestUrl) next.url = effectiveProxyTestUrl;

    const baseName = next.name.replace(/-自动选择$/, '');
    const isAllNodesGroup = includeAllNames.has(next.name);
    const smartPlan = smartPlanMap.get(next.name) || null;
    const isRegionGroup = regionFilterMap.has(baseName);
    const isRateGroup = rateFilterMap.has(baseName);
    const isOtherGroup = baseName === '其他节点';

    const hadDummyProxies =
      Array.isArray(next.proxies) && next.proxies.some((p) => String(p).includes(DUMMY_PREFIX));
    if (Array.isArray(next.proxies)) {
      next.proxies = next.proxies.filter((p) => !String(p).includes(DUMMY_PREFIX));
    }

    // FlClash（Concord）原生支持 select 组的 default-selected，保留原候选顺序，仅清理无效引用
    if (next['default-selected']) {
      const validDefault =
        next.type === 'select' &&
        Array.isArray(next.proxies) &&
        next.proxies.includes(next['default-selected']);
      if (!validDefault) delete next['default-selected'];
    }

    if (isAllNodesGroup) {
      delete next.proxies;
      next['include-all-providers'] = true;
    } else if (smartPlan) {
      // FlClash v0.9.6+（Concord）原生支持 smart 组（真实延迟学习 + 站点粘性 + 失败自动重试，无需 LightGBM）
      next.type = 'smart';
      delete next.proxies;
      if (smartPlan.useProviders.length > 0) next.use = smartPlan.useProviders;
      else next['include-all-providers'] = true;
      if (smartPlan.filter) next.filter = smartPlan.filter;
    } else if (isRegionGroup) {
      if (!next.proxies || next.proxies.length === 0) delete next.proxies;
      next['include-all-providers'] = true;
      next.filter = regionFilterMap.get(baseName);
    } else if (isRateGroup) {
      if (!next.proxies || next.proxies.length === 0) delete next.proxies;
      next['include-all-providers'] = true;
      next.filter = rateFilterMap.get(baseName);
    } else if (isOtherGroup) {
      if (!next.proxies || next.proxies.length === 0) delete next.proxies;
      next['include-all-providers'] = true;
      if (otherExcludeFilter) next['exclude-filter'] = otherExcludeFilter;
    } else if (hadDummyProxies) {
      // 兼容极简国内外分流模式（默认代理）与分流组添加所有节点
      if (!next.proxies || next.proxies.length === 0) delete next.proxies;
      next['include-all-providers'] = true;
    }

    return next;
  });

  // 3. 清理 rule-providers 中 Bettbox 专属的 path-in-bundle
  const cleanRuleProviders = {};
  for (const [key, value] of Object.entries(generated['rule-providers'] || {})) {
    if (isPlainObject(value)) {
      const { 'path-in-bundle': _ignored, ...rest } = value;
      cleanRuleProviders[key] = rest;
    } else {
      cleanRuleProviders[key] = value;
    }
  }

  // 4. 裁剪 MATCH 之后永不可达的规则（如上游遗留的 NETWORK,UDP,REJECT），避免 Concord 记录 rule_unreachable
  const rawRules = Array.isArray(generated.rules) ? generated.rules : [];
  const matchIdx = rawRules.findIndex((r) => typeof r === 'string' && /^MATCH\s*,/i.test(r.trim()));
  const cleanRules = matchIdx >= 0 ? rawRules.slice(0, matchIdx + 1) : [...rawRules];

  // 5. 为 FlClash（Concord）注入屏蔽非国内目标 QUIC（UDP 443）规则，保留国内直连 QUIC，避免不支持 UDP 的节点形成 QUIC 黑洞
  const hasQuicBlockRule = cleanRules.some(
    (r) => typeof r === 'string' && /NETWORK\s*,\s*UDP/i.test(r) && /DST-PORT\s*,\s*443\b/i.test(r),
  );
  if (!hasQuicBlockRule) {
    const directQuicExcludes = [
      ...['geolocation-cn', 'tld-cn']
        .filter((name) => name in cleanRuleProviders)
        .map((name) => `(RULE-SET,${name})`),
      ...('cn_ip' in cleanRuleProviders ? ['(RULE-SET,cn_ip,no-resolve)'] : []),
    ];
    const blockForeignQuicRule =
      directQuicExcludes.length > 1
        ? `AND,((NETWORK,UDP),(DST-PORT,443),(NOT,((OR,(${directQuicExcludes.join(',')}))))),REJECT`
        : directQuicExcludes.length === 1
          ? `AND,((NETWORK,UDP),(DST-PORT,443),(NOT,(${directQuicExcludes[0]}))),REJECT`
          : 'AND,((NETWORK,UDP),(DST-PORT,443)),REJECT';
    let insertIdx = 0;
    if (
      Array.isArray(prefixRules) &&
      prefixRules.length > 0 &&
      prefixRules.every((rule, idx) => cleanRules[idx] === rule)
    ) {
      insertIdx = prefixRules.length;
    } else {
      while (
        insertIdx < cleanRules.length &&
        /^RULE-SET,(?:private|private_ip|mcdn-block),/i.test(cleanRules[insertIdx])
      ) {
        insertIdx++;
      }
    }
    cleanRules.splice(insertIdx, 0, blockForeignQuicRule);
  }

  return {
    ...TOP_LEVEL_SETTINGS,
    dns: generated.dns,
    hosts: generated.hosts,
    sniffer: generated.sniffer,
    profile: generated.profile,
    ntp: generated.ntp,
    proxies: cleanProxies,
    'proxy-providers': proxyProviders,
    'proxy-groups': cleanGroups,
    'rule-providers': cleanRuleProviders,
    rules: cleanRules,
  };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    return;
  }

  console.log('=== 1/4 读取本机机场清单 ===');
  const { targetPath, airports, customOptions } = await loadAirportsConfig(opts.airports);
  console.log(`清单路径: ${targetPath}（共 ${airports.length} 个机场: ${airports.map((a) => a.name).join(', ')}）`);

  console.log('\n=== 2/4 加载最新 managed.js ===');
  const { code, source } = await loadManagedScript(opts);
  const managed = loadManagedModule(code, customOptions);
  if (typeof managed.deriveNodeDnsFallback !== 'function') {
    console.warn('  [提示] 当前 managed.js 不含 deriveNodeDnsFallback，跳过私有 DNS / hosts 自动提取');
  }

  console.log('\n=== 3/4 拉取各机场原订阅，提取私有 DNS 与 hosts ===');
  const mergedPolicyExpanded = {};
  const mergedHosts = {};
  const fakeIpSet = new Set();
  const allDomains = [];
  let airportResults = [];

  if (opts.skipFetch) {
    console.log('已指定 --skip-fetch，跳过网络拉取。');
  } else {
    airportResults = await Promise.all(
      airports.map((a) => fetchAirportMetadata(a, opts.timeout, managed.deriveNodeDnsFallback)),
    );
    for (const r of airportResults) {
      allDomains.push(...r.domains);
      // 按 Bettbox merge.go 逻辑：按各机场自身节点域名展开后再合并，绝不串味
      const expanded = expandNameserverPolicy(r.nodeDns['proxy-server-nameserver-policy'], r.domains);
      for (const key of sortedKeys(expanded)) {
        if (!(key in mergedPolicyExpanded)) {
          mergedPolicyExpanded[key] = expanded[key];
        }
      }
      for (const key of sortedKeys(r.nodeDns.hosts)) {
        if (!(key in mergedHosts)) {
          mergedHosts[key] = r.nodeDns.hosts[key];
        }
      }
      for (const item of r.nodeDns['fake-ip-filter']) {
        fakeIpSet.add(item);
      }
    }
  }

  const mergedNodeDns = {
    hosts: mergedHosts,
    'fake-ip-filter': [...fakeIpSet],
    'proxy-server-nameserver-policy': simplifyDomainPolicy(mergedPolicyExpanded, allDomains),
  };

  console.log('\n=== 4/4 执行 managed.js 并输出标准 Mihomo YAML ===');
  const smartPlans = planSmartGroups(managed, airports, airportResults, opts.skipFetch);
  const generated = runManagedMain(managed, mergedNodeDns, smartPlans);
  const finalConfig = postProcessConfig({
    generated,
    airports,
    managed,
    smartPlans,
  });

  const yamlText =
    `# 自动生成自 managed.js (${source})\n` +
    `# 生成时间: ${new Date().toISOString()}\n` +
    `# 机场数量: ${airports.length} (${airports.map((a) => a.name).join(', ')})\n\n` +
    YAML.stringify(finalConfig, {
      lineWidth: 0,
      aliasDuplicateObjects: false,
    });

  const outputPath = path.resolve(opts.output);
  await fs.mkdir(path.dirname(outputPath), { recursive: true });
  await fs.writeFile(outputPath, yamlText, 'utf8');

  console.log(`\n✅ 已生成标准 Mihomo 配置: ${outputPath}`);
  console.log(
    `   - proxy-providers: ${Object.keys(finalConfig['proxy-providers']).length} 个\n` +
      `   - proxy-groups:    ${finalConfig['proxy-groups'].length} 个` +
      (smartPlans.length ? `（含 ${smartPlans.length} 个智能优选组）` : '') +
      `\n   - rule-providers:  ${Object.keys(finalConfig['rule-providers']).length} 个\n` +
      `   - hosts:           ${Object.keys(finalConfig.hosts || {}).length} 条\n` +
      `   - 私有DNS策略:      ${Object.keys(finalConfig.dns?.['proxy-server-nameserver-policy'] || {}).length} 条`,
  );
}

main().catch((err) => {
  console.error(`\n❌ 生成失败: ${err.message}`);
  process.exit(1);
});
