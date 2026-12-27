#!/usr/bin/env node
/**
 * 本地 Mihomo 标准配置生成器（proxy-providers 版，1:1 对齐 Bettbox 逻辑）
 *
 * 流程：
 *   1. 读取本机机场清单（默认 ~/.config/mihomo/airports.json，物理隔离 Git 仓库）
 *   2. 并发拉取各机场原订阅 YAML，使用移植自 Bettbox core/node_dns.go 的 deriveNodeDns()
 *      与 core/profile_merge.go 的隔离展开/化简算法提取私有 DNS 与 hosts（不把节点写死）
 *   3. 拉取仓库最新的 managed.js（支持 --local 使用本地版），注入 customOptions 后执行 main()
 *   4. 后处理：
 *      - proxies 仅保留直连节点
 *      - 注入 proxy-providers（直连各机场原订阅，支持 iOS 独立更新与流量展示）
 *      - 将手动选择 / 自动选择 / 地区组 / 高低倍率组 / 其他节点转换为 include-all-providers + Mihomo RE2 兼容 filter
 *      - 提升 default-selected 到 proxies 首位（适配标准 Mihomo）
 *      - 注入 APNs 精准分流规则（走 Apple 策略组）
 *      - 清理 Bettbox 专属字段（path-in-bundle、x-region 等）
 *   5. 输出标准 Mihomo YAML（默认 ~/.config/mihomo/mihomo.yaml）
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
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

// 与 Bettbox 当前 scriptProps.custom-options 保持一致（可在 airports.json 的 customOptions 中覆写）
const DEFAULT_CUSTOM_OPTIONS = {
  手动选择: true,
  自动选择: false,
  Claude: true,
  AI: true,
  FCM: false,
  YouTube: true,
  Google: true,
  GitHub: true,
  Microsoft: true,
  AppleTV: true,
  ApplePodcasts: true,
  Apple: true,
  Telegram: true,
  Steam: true,
  TikTok: true,
  Twitter: true,
  Meta: true,
  Netflix: false,
  PikPak: true,
  Porn: true,
  EHentai: true,
  Spotify: false,
  Crypto: false,
  AdBlock: false,
  极简国内外分流模式: false,
  生成地区自动选择组: false,
  隐藏地区手动选择组: false,
  分流组添加所有节点: false,
  生成高低倍率组: true,
  过滤低倍率节点: false,
  过滤高倍率节点: false,
  过滤非地区节点: true,
  优先连接IPv6节点: true,
};

// iOS Clash 需要写入 YAML 顶层的运行参数
const TOP_LEVEL_SETTINGS = {
  mode: 'rule',
  'log-level': 'error',
  ipv6: true,
  'unified-delay': true,
  'tcp-concurrent': true,
  'keep-alive-interval': 30,
};

// 精准 APNs 规则集（走 Apple 策略组，排在 apple_cn / geolocation-cn 之前）
const LOCAL_APNS_RULE_PROVIDERS = {
  apns: {
    type: 'http',
    behavior: 'domain',
    format: 'mrs',
    interval: 86400,
    url: 'https://raw.githubusercontent.com/frostmage1250/proxy-rules-converter/refs/heads/main/dist/mihomo/apns.mrs',
    path: './ruleset/apns.mrs',
  },
  apns_ip: {
    type: 'http',
    behavior: 'ipcidr',
    format: 'mrs',
    interval: 86400,
    url: 'https://raw.githubusercontent.com/frostmage1250/proxy-rules-converter/refs/heads/main/dist/mihomo/apns-ip.mrs',
    path: './ruleset/apns_ip.mrs',
  },
};

const LOCAL_APNS_RULES = ['RULE-SET,apns,Apple', 'RULE-SET,apns_ip,Apple,no-resolve'];

// 与 managed.js 对齐、但兼容 Mihomo RE2 的信息节点过滤正则
const DEFAULT_EXCLUDE_FILTER =
  '(?i)群|返利|循环|官网|客服|网站|网址|获取|订阅|流量|到期|机场|下次|版本|官址|备用|过期|已用|联系|邮箱|工单|贩卖|通知|倒卖|防止|国内|地址|频道|电报|无法|说明|提示|访问|支持|教程|关注|更新|作者|加入|超时|收藏|优惠|福利|邀请|好友|失联|选择|剩余|公益|发布|DIZTNA|通路|登录|禁止|定时|渠道|牢记|永久|余额|阁下|本站|刷新|导航|建议|重置|以下|过滤|⚠️|@|t\\.me/\\+|expire|https?://|\\.com|traffic|\\d+(?:\\.\\d+)?\\s*[KMGTP]i?B\\s*[|/]';

// 内置地区与倍率组的 Mihomo/RE2 兼容正则（避免 JS 零宽断言在部分客户端不兼容）
const RE2_REGION_FILTERS = {
  香港: '(?i)🇭🇰|香港|(?:^|[^A-Za-z])HKG?(?:[^A-Za-z]|$)|hong\\s*kong',
  日本: '(?i)🇯🇵|日本|东京|大阪|京都|(?:^|[^A-Za-z])JPN?(?:[^A-Za-z]|$)|japan',
  美国: '(?i)🇺🇸|美国|纽约|洛杉矶|旧金山|芝加哥|休斯顿|迈阿密|西雅图|波士顿|华盛顿|拉斯维加斯|圣何塞|(?:^|[^A-Za-z])USA?(?:[^A-Za-z]|$)|america|united\\s*states',
  新加坡: '(?i)🇸🇬|新加坡|狮城|(?:^|[^A-Za-z])SGP?(?:[^A-Za-z]|$)|singapore',
  台湾: '(?i)🇹🇼|台湾|台北|高雄|(?:^|[^A-Za-z])TWN?(?:[^A-Za-z]|$)|taiwan',
  韩国: '(?i)🇰🇷|韩国|南韩|首尔|汉城|仁川|春川|釜山|大邱|大田|光州|济州|(?:^|[^A-Za-z])(?:KR|KOR|ICN)(?:[^A-Za-z]|$)|korean?|seoul|incheon|chuncheon|busan|pusan|jeju',
};

const RE2_RATE_FILTERS = {
  低倍率节点:
    '(?i)(?:^|[^\\d.])0\\.[0-5](?:$|[^\\d.])|(?:[*×✕✖⨯⨉]|(?:^|[^A-Za-z])x)0(?:\\.[0-5]\\d*)?(?:$|[^\\d.])|0(?:\\.[0-5])?(?:倍|[*×✕✖⨯⨉]|x(?:$|[^A-Za-z]))|下载|低倍|免费|(?:^|[^A-Za-z])free(?:$|[^A-Za-z])',
  高倍率节点:
    '(?i)(?:[*×✕✖⨯⨉]|(?:^|[^A-Za-z])x)(?:[2-9]\\d*|[1-9]\\d+)(?:\\.\\d+)?|(?:^|[^\\d.])(?:[2-9]\\d*|[1-9]\\d+)(?:\\.\\d+)?(?:倍|[*×✕✖⨯⨉]|x(?:$|[^A-Za-z]))',
};

const DUMMY_REGION_LABELS = {
  香港: '🇭🇰 香港',
  日本: '🇯🇵 日本',
  美国: '🇺🇸 美国',
  新加坡: '🇸🇬 新加坡',
  台湾: '🇹🇼 台湾',
  韩国: '🇰🇷 韩国',
};

const DUMMY_PREFIX = '__MIHOMO_TEMPLATE_DUMMY__';

// ===== 移植自 Bettbox core/node_dns.go 的私有 DNS 提取与隔离逻辑 =====
// [来源标记：公共 DNS IP/关键字拆分、严格 IPv4/IPv6 校验、全段回环过滤与 isCommonDns 增强来自 AIsouler/MyClash（3559d6a/15cc30b/18e2950/8194122），非 Bettbox 上游]

function canonicalIp(ip) {
  if (typeof ip !== 'string' || !ip.includes(':')) return ip;
  const halves = ip.trim().toLowerCase().split('::');
  if (halves.length > 2) return ip;
  const head = halves[0] ? halves[0].split(':') : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const fill = 8 - head.length - tail.length;
  if (halves.length === 2 ? fill < 1 : fill !== 0) return ip;
  const groups = [...head, ...Array(halves.length === 2 ? fill : 0).fill('0'), ...tail];
  if (!groups.every((g) => /^[0-9a-f]{1,4}$/.test(g))) return ip;
  const parts = groups.map((g) => parseInt(g, 16).toString(16));
  let bestStart = -1;
  let bestLength = 1;
  for (let i = 0; i < 8; ) {
    if (parts[i] !== '0') {
      i++;
      continue;
    }
    let end = i;
    while (end < 8 && parts[end] === '0') end++;
    if (end - i > bestLength) {
      bestStart = i;
      bestLength = end - i;
    }
    i = end;
  }
  return bestStart < 0 ? parts.join(':') : `${parts.slice(0, bestStart).join(':')}::${parts.slice(bestStart + bestLength).join(':')}`;
}

function isIpAddress(server) {
  if (typeof server !== 'string') return false;
  const value = server.trim();
  if (!value) return false;
  const isIpv4 = (str) => {
    const octets = str.split('.');
    return octets.length === 4 && octets.every((o) => /^(?:0|[1-9]\d{0,2})$/.test(o) && Number(o) <= 255);
  };
  if (isIpv4(value)) return true;

  let candidate = value;
  if (candidate.startsWith('[') && candidate.endsWith(']')) candidate = candidate.slice(1, -1);
  const zoneIndex = candidate.indexOf('%');
  if (zoneIndex !== -1) {
    const zone = candidate.slice(zoneIndex + 1);
    if (!zone || /[\s%]/.test(zone)) return false;
    candidate = candidate.slice(0, zoneIndex);
  }
  if (!candidate.includes(':')) return false;

  const sections = candidate.split('::');
  if (sections.length > 2) return false;
  const countGroups = (section, allowIpv4Tail) => {
    if (!section) return 0;
    const tokens = section.split(':');
    let groups = 0;
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      if (i === tokens.length - 1 && allowIpv4Tail && token.includes('.')) {
        if (!isIpv4(token)) return null;
        groups += 2;
      } else if (/^[0-9a-fA-F]{1,4}$/.test(token)) {
        groups += 1;
      } else {
        return null;
      }
    }
    return groups;
  };
  if (sections.length === 2) {
    const head = countGroups(sections[0], false);
    const tail = countGroups(sections[1], true);
    return head !== null && tail !== null && head + tail <= 7;
  }
  return countGroups(candidate, true) === 8;
}

const PUBLIC_DNS_IPS = new Set(
  [
    // 国内：阿里 / 腾讯 / 114 / 百度 / CNNIC / 360 / 火山 / OneDNS / 清华 TUNA / 下一代互联网 / 中科大 / Quad101
    '223.5.5.5', '223.6.6.6', '2400:3200::1', '2400:3200:baba::1',
    '119.29.29.29', '119.28.28.28', '182.254.116.116', '182.254.118.118', '1.12.12.12', '120.53.53.53', '2402:4e00::', '2402:4e00:1::',
    '114.114.114.114', '114.114.115.115', '114.114.114.119', '114.114.115.119', '114.114.114.110', '114.114.115.110',
    '180.76.76.76', '2400:da00::6666',
    '1.2.4.8', '210.2.4.8', '2001:dc7:1000::1',
    '101.226.4.6', '218.30.118.6', '123.125.81.6', '140.207.198.6', '2400:8800:1::6', '2400:8800:2::6',
    '180.184.1.1', '180.184.2.2',
    '117.50.11.11', '117.50.22.22', '52.80.66.66', '117.50.10.10', '52.80.52.52', '117.50.60.30', '52.80.60.30',
    '2400:7fc0:849e:200::4', '2404:c2c0:85d8:901::4', '2400:7fc0:849e:200::8', '2404:c2c0:85d8:901::8',
    '101.6.6.6', '2001:da8::666', '2402:f000:1:416:101:6:6:6',
    '240c::6666', '240c::6644', '202.141.162.123', '202.141.178.13',
    '101.101.101.101', '101.102.103.104', '2001:de4::101', '2001:de4::102',
    // 国外：Cloudflare / Google / Quad9 / OpenDNS / AdGuard / Control D / CleanBrowsing / Yandex / UltraDNS / Mullvad / HE / DNS.SB / Level3 / Comodo / Oracle
    '1.1.1.1', '1.0.0.1', '1.1.1.2', '1.0.0.2', '1.1.1.3', '1.0.0.3',
    '2606:4700:4700::1111', '2606:4700:4700::1001', '2606:4700:4700::1112', '2606:4700:4700::1002', '2606:4700:4700::1113', '2606:4700:4700::1003',
    '8.8.8.8', '8.8.4.4', '2001:4860:4860::8888', '2001:4860:4860::8844', '2001:4860:4860::6464', '2001:4860:4860::64',
    '9.9.9.9', '9.9.9.10', '9.9.9.11', '149.112.112.9', '149.112.112.10', '149.112.112.11', '149.112.112.112',
    '2620:fe::fe', '2620:fe::9', '2620:fe::fe:9', '2620:fe::10', '2620:fe::fe:10', '2620:fe::11', '2620:fe::fe:11',
    '208.67.222.222', '208.67.220.220', '208.67.222.123', '208.67.220.123',
    '146.112.41.2', '146.112.41.3', '146.112.41.4', '146.112.41.5',
    '2620:119:35::35', '2620:119:53::53', '2620:119:35::123', '2620:119:53::123',
    '2620:119:fc::2', '2620:119:fc::3', '2620:119:fc::4', '2620:119:fc::5', '2620:0:ccc::2', '2620:0:ccd::2',
    '94.140.14.14', '94.140.15.15', '94.140.14.15', '94.140.15.16', '94.140.14.140', '94.140.14.141',
    '2a10:50c0::ad1:ff', '2a10:50c0::ad2:ff', '2a10:50c0::bad1:ff', '2a10:50c0::bad2:ff', '2a10:50c0::1:ff', '2a10:50c0::2:ff',
    '76.76.2.0', '76.76.2.1', '76.76.2.2', '76.76.2.3', '76.76.2.4', '76.76.2.5', '76.76.2.11',
    '76.76.10.0', '76.76.10.1', '76.76.10.2', '76.76.10.3', '76.76.10.4', '76.76.10.5', '76.76.10.11',
    '76.76.19.19', '76.223.122.150',
    '2606:1a40::', '2606:1a40::1', '2606:1a40::2', '2606:1a40::3', '2606:1a40::4', '2606:1a40::5', '2606:1a40::11',
    '2606:1a40:1::', '2606:1a40:1::1', '2606:1a40:1::2', '2606:1a40:1::3', '2606:1a40:1::4', '2606:1a40:1::5', '2606:1a40:1::11',
    '185.228.168.9', '185.228.169.9', '185.228.168.10', '185.228.169.11', '185.228.168.168', '185.228.169.168',
    '2a0d:2a00:1::', '2a0d:2a00:1::1', '2a0d:2a00:1::2', '2a0d:2a00:2::', '2a0d:2a00:2::1', '2a0d:2a00:2::2',
    '77.88.8.8', '77.88.8.1', '77.88.8.88', '77.88.8.2', '77.88.8.7', '77.88.8.3',
    '2a02:6b8::feed:0ff', '2a02:6b8:0:1::feed:0ff', '2a02:6b8::feed:bad', '2a02:6b8:0:1::feed:bad', '2a02:6b8::feed:a11', '2a02:6b8:0:1::feed:a11',
    '156.154.70.1', '156.154.71.1', '156.154.70.2', '156.154.71.2', '2610:a1:1018::1', '2610:a1:1019::1',
    '194.242.2.2', '194.242.2.3', '194.242.2.4', '194.242.2.5', '194.242.2.6', '194.242.2.9',
    '2a07:e340::2', '2a07:e340::3', '2a07:e340::4', '2a07:e340::5', '2a07:e340::6', '2a07:e340::9',
    '74.82.42.42', '2001:470:20::2',
    '185.222.222.222', '45.11.45.11', '2a09::', '2a11::',
    '4.2.2.1', '4.2.2.2', '4.2.2.3', '4.2.2.4', '4.2.2.5', '4.2.2.6',
    '8.26.56.26', '8.20.247.20',
    '64.6.64.6', '64.6.65.6',
    '216.146.35.35', '216.146.36.36',
  ].map(canonicalIp),
);

const PUBLIC_DNS_KEYWORDS = [
  'alidns', 'doh.pub', 'dot.pub', 'dns.pub', 'dnspod', 'dns.baidu', 'cnnic',
  'doh.360', 'dot.360', 'dns.360', 'onedns.net', 'tuna.tsinghua', 'quad101', 'twnic',
  'dns.cloudflare', 'cloudflare-dns', 'one.one.one.one', 'dns.google', 'quad9',
  'opendns', 'adguard', 'controld', 'cleanbrowsing', 'yandex', 'mullvad',
  'ordns.he.net', 'dns.sb', 'doh.sb', 'comodo', 'nextdns', 'dns.apple',
];

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const mapValue = (v) => (isPlainObject(v) ? v : null);
const mapItems = (v) => (Array.isArray(v) ? v.filter(isPlainObject) : []);
const stringValue = (v) => (v == null ? '' : String(v));
const sortedKeys = (obj) => (obj ? Object.keys(obj).sort() : []);
const toNonEmptyList = (raw) =>
  (Array.isArray(raw) ? raw : raw == null ? [] : [raw]).map((v) => String(v ?? '').trim()).filter(Boolean);

function canonicalJSON(v) {
  if (Array.isArray(v)) return `[${v.map(canonicalJSON).join(',')}]`;
  if (isPlainObject(v)) {
    return `{${sortedKeys(v)
      .map((k) => `${JSON.stringify(k)}:${canonicalJSON(v[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v);
}

function parseDnsAddress(dns) {
  const value = String(dns ?? '').trim().toLowerCase().split('#', 1)[0].trim();
  if (!value) return { host: '', port: '' };
  const schemeMatch = value.match(/^([a-z][a-z0-9+.-]*):\/\//);
  let rest = (schemeMatch ? value.slice(schemeMatch[0].length) : value).split(/[/?]/, 1)[0];
  rest = rest.slice(rest.lastIndexOf('@') + 1);
  if (!rest) return { host: '', port: '' };
  const bracketed = rest.match(/^\[([^\]]*)\](?::(\d+))?$/);
  if (bracketed) return { host: canonicalIp(bracketed[1]), port: bracketed[2] || '53' };
  if (rest.indexOf(':') === rest.lastIndexOf(':')) {
    const [host, port] = rest.split(':');
    return { host: canonicalIp(host), port: port || '53' };
  }
  return { host: canonicalIp(rest), port: '53' };
}

function parseListenValue(listenValue) {
  if (typeof listenValue !== 'string') return { host: '', port: '' };
  const value = listenValue.trim().toLowerCase();
  if (!value) return { host: '', port: '' };
  const match = value.match(/^(?:\[([^\]]*)\]|([^:\]]*))(?::(\d+))?$/);
  if (!match) return { host: '', port: '' };
  return { host: canonicalIp((match[1] ?? match[2] ?? '').trim()), port: match[3] ?? '' };
}

function isLoopbackHost(host) {
  if (host === 'localhost') return true;
  const isLoopbackIpv4 = (addr) => addr.startsWith('127.') && isIpAddress(addr);
  if (isLoopbackIpv4(host)) return true;
  if (!host.includes(':')) return false;
  const zoneIndex = host.indexOf('%');
  if (zoneIndex !== -1) {
    if (zoneIndex === host.length - 1) return false;
    host = host.slice(0, zoneIndex);
  }
  const lastColon = host.lastIndexOf(':');
  const tail = host.slice(lastColon + 1);
  let normalized = host;
  if (tail.includes('.')) {
    if (!isLoopbackIpv4(tail)) return false;
    const octets = tail.split('.').map(Number);
    const hexTail = `${((octets[0] << 8) | octets[1]).toString(16)}:${((octets[2] << 8) | octets[3]).toString(16)}`;
    normalized = `${host.slice(0, lastColon + 1)}${hexTail}`;
  }
  normalized = canonicalIp(normalized);
  return normalized === '::1' || /^::ffff:7f[0-9a-f]{2}:[0-9a-f]{1,4}$/.test(normalized);
}

function isLocalListenTarget(target, listen) {
  if (!listen || !listen.port) return false;
  if (!target.host || target.port !== listen.port) return false;
  if (target.host === listen.host) return true;
  const listenHost = listen.host;
  return (
    isLoopbackHost(target.host) &&
    (!listenHost || listenHost === '0.0.0.0' || listenHost === '::' || isLoopbackHost(listenHost))
  );
}

function isCommonDns(dns, listen) {
  const v = String(dns ?? '').trim().toLowerCase();
  if (!v) return false;
  if (v === 'system' || v.startsWith('system://') || v.startsWith('dhcp://') || v.startsWith('rcode://')) {
    return true;
  }
  const target = parseDnsAddress(v);
  if (isLoopbackHost(target.host) || isLocalListenTarget(target, listen)) return true;
  return (
    target.host.length > 0 &&
    (PUBLIC_DNS_IPS.has(target.host) || PUBLIC_DNS_KEYWORDS.some((kw) => target.host.includes(kw)))
  );
}

function stripDnsSuffix(dns) {
  const s = String(dns);
  const hash = s.indexOf('#');
  if (hash < 0) return s.trim();
  const prefix = s.slice(0, hash).trim();
  if (!prefix) return '';
  const suffix = s.slice(hash + 1).trim().toLowerCase();
  return suffix.includes('direct') || suffix.includes('直连') ? `${prefix}#DIRECT` : prefix;
}

function policyValues(value) {
  return toNonEmptyList(value);
}

function cleanPolicyValue(value, isListen) {
  if (typeof value === 'string') {
    const stripped = stripDnsSuffix(value);
    return stripped && !isListen(stripped) ? { ok: true, value: stripped } : { ok: false };
  }
  const stripped = policyValues(value).map(stripDnsSuffix).filter((item) => item && !isListen(item));
  return stripped.length > 0 ? { ok: true, value: stripped } : { ok: false };
}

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

function createNodeDomainSet(proxies, hosts) {
  const order = [];
  const exact = new Set();
  const suffixes = new Set();
  const proper = new Set();
  const add = (domain) => {
    if (!domain || isIpAddress(domain) || exact.has(domain)) return;
    exact.add(domain);
    order.push(domain);
    suffixes.add(domain);
    for (let rest = domain; ; ) {
      const idx = rest.indexOf('.');
      if (idx < 0) break;
      rest = rest.slice(idx + 1);
      suffixes.add(rest);
      proper.add(rest);
    }
  };
  const mapping = createDomainPatterns();
  for (const [key, value] of Object.entries(mapValue(hosts) || {})) {
    const target = policyValues(value).find(Boolean) || '';
    if (target) mapping.add(key, target.toLowerCase());
  }
  for (const proxy of mapItems(proxies)) {
    const server = stringValue(proxy.server).toLowerCase();
    add(server);
    add(hostsDomainTarget(mapping, server));
  }
  const matches = (rawPattern) => {
    const p = String(rawPattern).trim().toLowerCase();
    if (p.startsWith('+.')) return suffixes.has(p.slice(2));
    if (p.startsWith('.')) return proper.has(p.slice(1));
    if (!p.includes('*')) return exact.has(p);
    const pParts = p.split('.');
    return order.some((d) => matchWildcardParts(pParts, d.split('.')));
  };
  return { order, exact, matches };
}

function deriveNodeDns(dns, hosts, proxies) {
  const dnsMap = mapValue(dns) || {};
  const hostsMap = mapValue(hosts) || mapValue(dnsMap.hosts) || {};
  const listen = parseListenValue(dnsMap.listen);
  const isListen = (server) => isLocalListenTarget(parseDnsAddress(server), listen);
  const domains = createNodeDomainSet(proxies, hostsMap);

  const privateDns = [];
  const seenDns = new Set();
  for (const raw of [...toNonEmptyList(dnsMap.nameserver), ...toNonEmptyList(dnsMap['proxy-server-nameserver'])]) {
    const server = stripDnsSuffix(raw);
    if (!server || seenDns.has(server) || isCommonDns(server, listen)) continue;
    seenDns.add(server);
    privateDns.push(server);
  }

  const merged = new Map();
  const explicit = new Set();
  for (const [policyObj, isPsnp] of [
    [mapValue(dnsMap['nameserver-policy']), false],
    [mapValue(dnsMap['proxy-server-nameserver-policy']), true],
  ]) {
    if (!policyObj) continue;
    for (const [rawKey, value] of Object.entries(policyObj)) {
      for (const part of rawKey.split(',')) {
        const pattern = part.trim().toLowerCase();
        if (!pattern) continue;
        merged.set(pattern, value);
        if (isPsnp && !pattern.includes(':')) explicit.add(pattern);
        else explicit.delete(pattern);
      }
    }
  }

  const policy = {};
  const assigned = new Map();
  const covered = createDomainPatterns();
  for (const [pattern, rawVal] of merged.entries()) {
    if (rawVal == null || (!explicit.has(pattern) && !domains.matches(pattern))) continue;
    const cleaned = cleanPolicyValue(rawVal, isListen);
    if (!cleaned.ok) continue;
    if (hostSpecificity(pattern) === 3) {
      assigned.set(pattern, cleaned.value);
      continue;
    }
    covered.add(pattern, pattern);
    policy[pattern] = cleaned.value;
  }
  for (const domain of domains.order) {
    if (assigned.has(domain) || covered.find(domain) !== null) continue;
    if (privateDns.length > 0) assigned.set(domain, privateDns);
  }

  const policyValueKey = (val) => policyValues(val).slice().sort().join('\n');
  const groups = new Map();
  for (const domain of domains.order) {
    const parts = domain.split('.');
    if (parts.length < 3) continue;
    const suffix = parts.slice(-2).join('.');
    if (!groups.has(suffix)) groups.set(suffix, { domains: [], key: '', mixed: false, total: 0 });
    const item = groups.get(suffix);
    item.total++;
    if (!assigned.has(domain)) {
      item.mixed = true;
      continue;
    }
    const key = policyValueKey(assigned.get(domain));
    if (item.domains.length > 0 && key !== item.key) item.mixed = true;
    item.key = key;
    item.domains.push(domain);
  }
  for (const [suffix, item] of groups.entries()) {
    if (item.mixed || item.domains.length < 2 || item.total !== item.domains.length) continue;
    if (assigned.has(suffix)) {
      if (policyValueKey(assigned.get(suffix)) !== item.key) continue;
    } else if (domains.exact.has(suffix)) {
      continue;
    }
    if (`+.${suffix}` in policy || `.${suffix}` in policy) continue;
    assigned.set(`+.${suffix}`, assigned.get(item.domains[0]));
    assigned.delete(suffix);
    for (const d of item.domains) assigned.delete(d);
  }
  for (const key of [...assigned.keys()].sort()) {
    policy[key] = assigned.get(key);
  }

  const fakeIpFilter = toNonEmptyList(dnsMap['fake-ip-filter']).filter(
    (p) => !/^(?:rule-set|geosite):/i.test(p) && domains.matches(p),
  );

  const outHosts = {};
  const patterns = createDomainPatterns();
  const pending = [];
  for (const key of sortedKeys(hostsMap)) {
    const val = policyValues(hostsMap[key]).find(Boolean) || '';
    if (!val) continue;
    patterns.add(key, key);
    if (domains.matches(key)) {
      outHosts[key] = hostsMap[key];
      pending.push(val);
    }
  }
  while (pending.length > 0) {
    const target = pending.pop().toLowerCase();
    if (isIpAddress(target)) continue;
    const key = patterns.find(target);
    if (!key || key in outHosts) continue;
    outHosts[key] = hostsMap[key];
    const nextVal = policyValues(hostsMap[key]).find(Boolean) || '';
    if (nextVal) pending.push(nextVal);
  }

  return {
    domains: domains.order,
    nodeDns: {
      'proxy-server-nameserver-policy': policy,
      'fake-ip-filter': fakeIpFilter,
      hosts: outHosts,
    },
  };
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
      if (!pattern) continue;
      if (pattern.includes(':')) continue;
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

function simplifyDomainPolicy(policy) {
  const result = {};
  const groups = new Map();
  const suffixes = [];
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
    if (same && !(wildcard in result)) {
      result[wildcard] = entries[0].value;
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

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') opts.help = true;
    else if (arg === '--local') opts.local = true;
    else if (arg === '--skip-fetch') opts.skipFetch = true;
    else if (arg === '--airports' || arg === '-a') opts.airports = argv[++i];
    else if (arg === '--output' || arg === '-o') opts.output = argv[++i];
    else if (arg === '--managed' || arg === '-m') opts.managed = argv[++i];
    else if (arg === '--timeout') opts.timeout = Number(argv[++i]) || DEFAULT_TIMEOUT_MS;
    else throw new Error(`未知参数: ${arg}（使用 --help 查看用法）`);
  }
  return opts;
}

function printHelp() {
  console.log(
    `
用法: node scripts/generate-mihomo.mjs [选项]

选项:
  -a, --airports <路径>   机场清单 JSON 路径
                          默认优先: ${DEFAULT_AIRPORTS_PATH}
                          次选:     ${FALLBACK_AIRPORTS_PATH}
  -o, --output <路径>     输出 YAML 路径（默认: ${DEFAULT_OUTPUT_PATH}）
  -m, --managed <URL|路径> 指定 managed.js 的远程 URL 或本地路径
      --local             直接使用仓库本地的 managed.js（不从 GitHub 拉取）
      --skip-fetch        跳过拉取机场订阅（离线测试用，不提取私有 DNS / hosts）
      --timeout <毫秒>    单个请求超时时间（默认: ${DEFAULT_TIMEOUT_MS}）
  -h, --help              显示此帮助信息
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
  const customOptions = {
    ...DEFAULT_CUSTOM_OPTIONS,
    ...(!Array.isArray(parsed) && isPlainObject(parsed?.customOptions) ? parsed.customOptions : {}),
  };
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
      excludeFilter: item.excludeFilter ?? defaults.excludeFilter ?? DEFAULT_EXCLUDE_FILTER,
      proxy: item.proxy ?? defaults.proxy ?? '',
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

async function fetchAirportMetadata(airport, timeoutMs) {
  if (airport.skipDnsExtract) {
    console.log(`  [跳过提取] ${airport.name}（skipDnsExtract=true）`);
    return { domains: [], nodeDns: { hosts: {}, 'fake-ip-filter': [], 'proxy-server-nameserver-policy': {} } };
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
      doc = YAML.parse(text);
    } catch {
      console.log(`  [提示] ${airport.name}（${summarizeUserinfo(userinfo)}）: 非标准 YAML，跳过 DNS/hosts 提取，仍保留为 proxy-provider`);
      return { domains: [], nodeDns: { hosts: {}, 'fake-ip-filter': [], 'proxy-server-nameserver-policy': {} } };
    }

    if (!isPlainObject(doc)) {
      console.log(`  [提示] ${airport.name}（${summarizeUserinfo(userinfo)}）: 无 YAML 对象结构，跳过 DNS/hosts 提取`);
      return { domains: [], nodeDns: { hosts: {}, 'fake-ip-filter': [], 'proxy-server-nameserver-policy': {} } };
    }

    const derived = deriveNodeDns(doc.dns, doc.hosts, doc.proxies);
    const hCount = Object.keys(derived.nodeDns.hosts).length;
    const pCount = Object.keys(derived.nodeDns['proxy-server-nameserver-policy']).length;
    const fCount = derived.nodeDns['fake-ip-filter'].length;
    const nodeCount = Array.isArray(doc.proxies) ? doc.proxies.length : 0;
    console.log(
      `  [成功] ${airport.name}（${summarizeUserinfo(userinfo)}，${nodeCount} 节点）: hosts=${hCount}, 私有DNS=${pCount}, fake-ip-filter=${fCount}`,
    );
    return derived;
  } catch (err) {
    console.warn(`  [警告] ${airport.name} 拉取失败（${err.message}），该机场仍写入 proxy-providers，但本次未提取其私有 DNS/hosts`);
    return { domains: [], nodeDns: { hosts: {}, 'fake-ip-filter': [], 'proxy-server-nameserver-policy': {} } };
  }
}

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

function runManagedScript(code, mergedNodeDns, customOptions) {
  const wrappedCode = `
${code}
;globalThis.__EXPORTED__ = {
  main,
  activeRegionDefinitions: typeof activeRegionDefinitions !== 'undefined' ? activeRegionDefinitions : [],
  rateRegionDefinitions: typeof rateRegionDefinitions !== 'undefined' ? rateRegionDefinitions : [],
  ruleOptionsEnable: typeof ruleOptionsEnable !== 'undefined' ? ruleOptionsEnable : {},
  directProxies: typeof directProxies !== 'undefined' ? directProxies : [],
  proxyTestUrl: typeof proxyTestUrl !== 'undefined' ? proxyTestUrl : 'http://www.google.com/blank.html',
};
`;

  const sandbox = {
    console,
    URL,
    RegExp,
    Map,
    Set,
    Array,
    Object,
    String,
    Number,
    Boolean,
    Math,
    Date,
    JSON,
    Error,
    SyntaxError,
    TypeError,
  };
  vm.createContext(sandbox);
  vm.runInContext(wrappedCode, sandbox, { filename: 'managed.js' });

  const exported = sandbox.__EXPORTED__;
  if (!exported || typeof exported.main !== 'function') {
    throw new Error('managed.js 中未找到 main(config) 函数');
  }

  // 应用自定义开关（与 Bettbox scriptProps.custom-options 一致）
  if (exported.ruleOptionsEnable && typeof exported.ruleOptionsEnable === 'object') {
    Object.assign(exported.ruleOptionsEnable, customOptions);
  }

  const { activeRegionDefinitions, rateRegionDefinitions, ruleOptionsEnable, directProxies, proxyTestUrl } = exported;

  // 为每个启用地区构造占位节点，以及倍率/其他占位节点，让 managed.js 生成完整策略组骨架
  const dummyProxies = [];
  for (const region of activeRegionDefinitions) {
    const label = DUMMY_REGION_LABELS[region.name] ?? region.name;
    dummyProxies.push({
      name: `${DUMMY_PREFIX}${label}`,
      type: 'ss',
      server: '127.0.0.1',
      port: 443,
      cipher: 'aes-128-gcm',
      password: 'dummy',
    });
  }

  if (ruleOptionsEnable.生成高低倍率组) {
    for (const label of ['0.2x 低倍率', '2x 高倍率']) {
      dummyProxies.push({
        name: `${DUMMY_PREFIX}${label}`,
        type: 'ss',
        server: '127.0.0.1',
        port: 443,
        cipher: 'aes-128-gcm',
        password: 'dummy',
      });
    }
  }

  dummyProxies.push({
    name: `${DUMMY_PREFIX}OTHER_REGION`,
    type: 'ss',
    server: '127.0.0.1',
    port: 443,
    cipher: 'aes-128-gcm',
    password: 'dummy',
  });

  const generated = exported.main({
    proxies: dummyProxies,
    'x-node-dns': mergedNodeDns,
  });

  return {
    generated,
    activeRegionDefinitions,
    rateRegionDefinitions,
    ruleOptionsEnable,
    directProxies,
    proxyTestUrl,
  };
}

function sanitizeProviderFilename(name, index) {
  const safe = name
    .trim()
    .replace(/[\\/:*?"<>|\s]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return safe || `provider_${index + 1}`;
}

function buildRegionFilterMap(activeRegionDefinitions) {
  const map = new Map();
  for (const region of activeRegionDefinitions) {
    if (RE2_REGION_FILTERS[region.name]) {
      map.set(region.name, RE2_REGION_FILTERS[region.name]);
    } else if (region.regex instanceof RegExp) {
      map.set(region.name, `(?i)${region.regex.source}`);
    } else {
      map.set(region.name, `(?i)${region.name}`);
    }
  }
  return map;
}

function stripLeadingCaseFlag(re) {
  return re.replace(/^\(\?i\)/, '');
}

function applyLocalApnsRules(config) {
  const groups = mapItems(config['proxy-groups']);
  if (!groups.some((group) => group.name === 'Apple')) return config;

  const ruleProviders = { ...(config['rule-providers'] || {}) };
  for (const [key, value] of Object.entries(LOCAL_APNS_RULE_PROVIDERS)) {
    if (!(key in ruleProviders)) ruleProviders[key] = value;
  }
  config['rule-providers'] = ruleProviders;

  if (Array.isArray(config.rules)) {
    const existing = new Set(config.rules.map(String));
    const toInsert = LOCAL_APNS_RULES.filter((rule) => !existing.has(rule));
    if (toInsert.length > 0) {
      const rules = [...config.rules];
      let insertAt = rules.findIndex(
        (rule) =>
          typeof rule === 'string' &&
          (rule.startsWith('RULE-SET,geolocation-cn,') || rule.startsWith('RULE-SET,apple_cn,')),
      );
      if (insertAt < 0) {
        const afterPodcasts = rules.findIndex(
          (rule) => typeof rule === 'string' && rule.startsWith('RULE-SET,apple-podcasts,'),
        );
        const afterPrivateIp = rules.findIndex(
          (rule) => typeof rule === 'string' && rule.startsWith('RULE-SET,private_ip,'),
        );
        insertAt = afterPodcasts >= 0 ? afterPodcasts + 1 : afterPrivateIp >= 0 ? afterPrivateIp + 1 : 0;
      }
      rules.splice(insertAt, 0, ...toInsert);
      config.rules = rules;
    }
  }
  return config;
}

function postProcessConfig({
  generated,
  airports,
  activeRegionDefinitions,
  ruleOptionsEnable,
  directProxies,
  proxyTestUrl,
}) {
  const regionFilterMap = buildRegionFilterMap(activeRegionDefinitions);
  const allRegionPatternUnion = [...regionFilterMap.values()]
    .map((p) => `(?:${stripLeadingCaseFlag(p)})`)
    .join('|');
  const otherExcludeFilter = allRegionPatternUnion ? `(?i)${allRegionPatternUnion}` : null;

  const cleanProxies = Array.isArray(directProxies) ? directProxies : [];
  const preferIpv6 = Boolean(ruleOptionsEnable.优先连接IPv6节点);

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
    if (airport.excludeFilter) provider['exclude-filter'] = airport.excludeFilter;

    const override = { udp: true };
    if (airport.prefix) override['additional-prefix'] = airport.prefix;
    if (preferIpv6) override['ip-version'] = 'ipv6-prefer';
    provider.override = override;

    provider['health-check'] = {
      enable: true,
      url: proxyTestUrl,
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

    const baseName = next.name.replace(/-自动选择$/, '');
    const isAllNodesGroup = includeAllNames.has(next.name);
    const isRegionGroup = regionFilterMap.has(baseName);
    const isRateGroup = baseName in RE2_RATE_FILTERS;
    const isOtherGroup = baseName === '其他节点';

    if (Array.isArray(next.proxies)) {
      next.proxies = next.proxies.filter((p) => !String(p).includes(DUMMY_PREFIX));
    }

    // 标准 Mihomo 不识别 Bettbox 的 default-selected，默认选中 proxies[0]
    if (next['default-selected'] && Array.isArray(next.proxies)) {
      const idx = next.proxies.indexOf(next['default-selected']);
      if (idx > 0) {
        next.proxies.splice(idx, 1);
        next.proxies.unshift(next['default-selected']);
      }
    }
    delete next['default-selected'];

    if (isAllNodesGroup) {
      delete next.proxies;
      next['include-all-providers'] = true;
    } else if (isRegionGroup) {
      if (!next.proxies || next.proxies.length === 0) delete next.proxies;
      next['include-all-providers'] = true;
      next.filter = regionFilterMap.get(baseName);
    } else if (isRateGroup) {
      if (!next.proxies || next.proxies.length === 0) delete next.proxies;
      next['include-all-providers'] = true;
      next.filter = RE2_RATE_FILTERS[baseName];
    } else if (isOtherGroup) {
      if (!next.proxies || next.proxies.length === 0) delete next.proxies;
      next['include-all-providers'] = true;
      if (otherExcludeFilter) next['exclude-filter'] = otherExcludeFilter;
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

  return applyLocalApnsRules({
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
    rules: generated.rules,
  });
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

  console.log('\n=== 2/4 拉取各机场原订阅，提取私有 DNS 与 hosts ===');
  const mergedPolicyExpanded = {};
  const mergedHosts = {};
  const fakeIpSet = new Set();

  if (opts.skipFetch) {
    console.log('已指定 --skip-fetch，跳过网络拉取。');
  } else {
    const results = await Promise.all(airports.map((a) => fetchAirportMetadata(a, opts.timeout)));
    for (const r of results) {
      // 按 Bettbox mergeProfileConfigs 逻辑：按各机场自身节点域名展开后再合并，绝不串味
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
    'proxy-server-nameserver-policy': simplifyDomainPolicy(mergedPolicyExpanded),
  };

  console.log('\n=== 3/4 加载并运行最新 managed.js ===');
  const { code, source } = await loadManagedScript(opts);
  const managedResult = runManagedScript(code, mergedNodeDns, customOptions);

  console.log('\n=== 4/4 后处理并输出标准 Mihomo YAML ===');
  const finalConfig = postProcessConfig({
    ...managedResult,
    airports,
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
      `   - proxy-groups:    ${finalConfig['proxy-groups'].length} 个\n` +
      `   - rule-providers:  ${Object.keys(finalConfig['rule-providers']).length} 个\n` +
      `   - hosts:           ${Object.keys(finalConfig.hosts || {}).length} 条\n` +
      `   - 私有DNS策略:      ${Object.keys(finalConfig.dns?.['proxy-server-nameserver-policy'] || {}).length} 条`,
  );
}

main().catch((err) => {
  console.error(`\n❌ 生成失败: ${err.message}`);
  process.exit(1);
});
