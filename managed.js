/**
 * 覆写脚本源作者及仓库：@AIsouler   https://github.com/AIsouler/MyClash 
 * 分流管理自定义图标集：@aaANDkk    https://github.com/aaANDkk/Qure_Style_SVG
 * 自定义分流远程规则集：@appshubcc  https://github.com/appshubcc/bett-rules 
 */

const Compatible_With_Bettbox = { ruleOptionsEnable: true };

// ===== 提前跟进 AIsouler/MyClash 改动标记（非 appshubcc/Bettbox 上游内置脚本）=====
// 以下改动来源为 https://github.com/AIsouler/MyClash 或个人自定义，而非 Bettbox 上游内置脚本：
//   1. [2026-12-24] tolerance: 50 -> 30（AIsouler/MyClash 1fcac0a）
//   2. [2026-12-24] deriveNodeDnsFallback 增强：拆分公共 DNS IP/关键字、严格 IPv4/IPv6 校验、
//      全段回环过滤与 isCommonDns、# 空前缀防护（AIsouler/MyClash 3559d6a / 15cc30b / 18e2950 / 8194122）
//   3. [2026-12-24] 移除 douyin 规则集与 douyinDNS 专用 DNS 策略（AIsouler/MyClash b4311ed）
//   4. [2026-12-24] chinaDNS 改为明文 UDP（223.5.5.5、119.29.29.29）（AIsouler/MyClash）；CN 直连 DNS 改为 system（自定义）
// 提示：后续若 Bettbox 上游同步了相同改动导致 sync.sh 三方合并冲突，直接采用上游对应改动并移除对应标记即可。
// ===== 标记结束 =====

// ===== 面板内容（远程脚本收不到 App 面板注入的数据，这里手动写入）=====
// 格式与 App 在内置托管脚本前注入的完全一致。
// 注意：若把本脚本粘贴进 App 的"托管模式"编辑器，需删掉这一段，否则会与 App 注入的同名常量冲突。
const bettboxRoutes = [
  {
    name: 'Porn',
    icon: 'https://cdn.jsdelivr.net/gh/appshubcc/Qure_Style_SVG@main/icon/svg/common/Pornhub.svg',
    direct: false,
    smartGroup: '智能-新台',
    preferredProxies: ['智能-新台', '新加坡', '台湾'],
    sets: [
      {
        type: 'geosite',
        tag: 'porn',
        url: 'https://raw.githubusercontent.com/frostmage1250/proxy-rules-converter/refs/heads/main/dist/mihomo/porn.mrs',
        format: 'mrs',
      },
    ],
  },
  {
    name: 'EHentai',
    icon: 'https://cdn.jsdelivr.net/gh/appshubcc/Qure_Style_SVG@main/icon/svg/common/EHentai.svg',
    direct: false,
    target: '新加坡',
    preferredProxies: ['新加坡'],
    sets: [{ type: 'geosite', tag: 'ehentai' }],
  },
];
const bettboxRegions = ['香港', '日本', '美国', '新加坡', '台湾', '家宽'];
const bettboxCustomRegions = [{ name: '家宽', regex: '家宽' }];
const bettboxOrder = [
  '手动选择', '自动选择', 'Claude', 'AI', 'YouTube', 'Google', 'Telegram', 'GitHub', 'Microsoft',
  'Apple', 'AppleTV', 'ApplePodcasts', 'Steam', 'TikTok', 'Twitter', 'Meta', 'PikPak',
  'Porn', 'EHentai', 'Netflix', 'Spotify', 'Crypto', 'AdBlock', 'FCM', '直连',
  '香港', '日本', '美国', '新加坡', '台湾', '家宽', '低倍率节点', '高倍率节点', '其他节点',
];
const bettboxRuleDeps = [
  ['Claude', 'AI'],
  ['AppleTV', 'RULE-SET,geolocation-cn,直连'],
  ['AppleTV', 'RULE-SET,apple_cn,直连'],
  ['AppleTV', 'Apple'],
  ['ApplePodcasts', 'RULE-SET,geolocation-cn,直连'],
  ['ApplePodcasts', 'RULE-SET,apple_cn,直连'],
  ['ApplePodcasts', 'Apple'],
];
// 纯吹雪移联智能优选组定义（当合并配置含「吹雪」前缀时仅匹配吹雪节点，单吹雪订阅自动降级按线路正则匹配）
const smartGroupDefinitions = [
  {
    name: '智能-日新台',
    providerRegex: /吹雪/i,
    regex: /(?:日本|新加坡|台湾)•移联/i,
    icon: 'https://cdn.jsdelivr.net/gh/appshubcc/Qure_Style_SVG@main/icon/svg/common/Auto.svg',
  },
  {
    name: '智能-新台',
    providerRegex: /吹雪/i,
    regex: /(?:新加坡|台湾)•移联/i,
    icon: 'https://cdn.jsdelivr.net/gh/appshubcc/Qure_Style_SVG@main/icon/svg/common/Auto.svg',
  },
  {
    name: '智能-日本',
    providerRegex: /吹雪/i,
    regex: /日本•移联/i,
    icon: 'https://cdn.jsdelivr.net/gh/appshubcc/Qure_Style_SVG@main/icon/svg/flag/Japan.svg',
  },
  {
    name: '智能-新加坡',
    providerRegex: /吹雪/i,
    regex: /新加坡•移联/i,
    icon: 'https://cdn.jsdelivr.net/gh/appshubcc/Qure_Style_SVG@main/icon/svg/flag/Singapore.svg',
  },
  {
    name: '智能-香港',
    providerRegex: /吹雪/i,
    regex: /香港•移联/i,
    icon: 'https://cdn.jsdelivr.net/gh/appshubcc/Qure_Style_SVG@main/icon/svg/flag/Hong_Kong.svg',
  },
];
// ===== 面板内容结束 =====

// ===== 远程脚本私有 DNS / hosts 兜底（Bettbox v1.20.4 仅给内置托管模式注入 x-node-dns）=====
// [来源标记：私有 DNS / 回环过滤与严格 IP 校验增强来自 AIsouler/MyClash（3559d6a/15cc30b/18e2950/8194122），非 Bettbox 上游内置脚本]
// 当 config['x-node-dns'] 缺失时，从原始订阅提取；上游放开注入后自动优先用上游值。
function deriveNodeDnsFallback(config) {
  const dnsMap = config?.dns && typeof config.dns === 'object' ? config.dns : {};
  const hostsMap =
    (config?.hosts && typeof config.hosts === 'object' ? config.hosts : null) ||
    (dnsMap.hosts && typeof dnsMap.hosts === 'object' ? dnsMap.hosts : {});
  const proxies = Array.isArray(config?.proxies) ? config.proxies : [];
  if (!Object.keys(dnsMap).length && !Object.keys(hostsMap).length) return {};

  const canonicalIp = (ip) => {
    if (typeof ip !== 'string' || !ip.includes(':')) return ip;
    const h = ip.trim().toLowerCase().split('::');
    if (h.length > 2) return ip;
    const a = h[0] ? h[0].split(':') : [], b = h.length === 2 && h[1] ? h[1].split(':') : [];
    const fill = 8 - a.length - b.length;
    if (h.length === 2 ? fill < 1 : fill !== 0) return ip;
    const g = [...a, ...Array(h.length === 2 ? fill : 0).fill('0'), ...b];
    if (!g.every((x) => /^[0-9a-f]{1,4}$/.test(x))) return ip;
    const p = g.map((x) => parseInt(x, 16).toString(16));
    let bi = -1, bl = 1;
    for (let i = 0; i < 8; ) {
      if (p[i] !== '0') { i++; continue; }
      let j = i;
      while (j < 8 && p[j] === '0') j++;
      if (j - i > bl) { bi = i; bl = j - i; }
      i = j;
    }
    return bi < 0 ? p.join(':') : `${p.slice(0, bi).join(':')}::${p.slice(bi + bl).join(':')}`;
  };

  const isIpAddress = (server) => {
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
  };

  // 公共 DNS 的 IP 列表与域名关键字分开维护（与 AIsouler/MyClash 及 Bettbox 对齐）
  const commonDnsIps = new Set(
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
  const commonDnsKeywords = [
    'alidns', 'doh.pub', 'dot.pub', 'dns.pub', 'dnspod', 'dns.baidu', 'cnnic',
    'doh.360', 'dot.360', 'dns.360', 'onedns.net', 'tuna.tsinghua', 'quad101', 'twnic',
    'dns.cloudflare', 'cloudflare-dns', 'one.one.one.one', 'dns.google', 'quad9',
    'opendns', 'adguard', 'controld', 'cleanbrowsing', 'yandex', 'mullvad',
    'ordns.he.net', 'dns.sb', 'doh.sb', 'comodo', 'nextdns', 'dns.apple',
  ];

  const vals = (v) =>
    (Array.isArray(v) ? v : v == null ? [] : [v]).map((x) => String(x ?? '').trim()).filter(Boolean);
  const stripSuffix = (s) => {
    const str = String(s), i = str.indexOf('#');
    if (i < 0) return str.trim();
    const pre = str.slice(0, i).trim();
    if (!pre) return '';
    const suf = str.slice(i + 1).trim().toLowerCase();
    return suf.includes('direct') || suf.includes('直连') ? `${pre}#DIRECT` : pre;
  };
  const parseDnsAddress = (dns) => {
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
  };
  const parseListenValue = (listenValue) => {
    if (typeof listenValue !== 'string') return { host: '', port: '' };
    const value = listenValue.trim().toLowerCase();
    if (!value) return { host: '', port: '' };
    const match = value.match(/^(?:\[([^\]]*)\]|([^:\]]*))(?::(\d+))?$/);
    if (!match) return { host: '', port: '' };
    return { host: canonicalIp((match[1] ?? match[2] ?? '').trim()), port: match[3] ?? '' };
  };
  const isLoopbackHost = (host) => {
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
  };
  const isLocalListenTarget = (target, listen) => {
    if (!listen || !listen.port) return false;
    if (!target.host || target.port !== listen.port) return false;
    if (target.host === listen.host) return true;
    const lh = listen.host;
    return isLoopbackHost(target.host) && (!lh || lh === '0.0.0.0' || lh === '::' || isLoopbackHost(lh));
  };
  const isCommonDns = (dns, listen) => {
    const value = String(dns ?? '').trim().toLowerCase();
    if (!value) return false;
    if (value === 'system' || value.startsWith('system://') || value.startsWith('dhcp://') || value.startsWith('rcode://')) {
      return true;
    }
    const target = parseDnsAddress(value);
    if (isLoopbackHost(target.host) || isLocalListenTarget(target, listen)) return true;
    return target.host.length > 0 && (commonDnsIps.has(target.host) || commonDnsKeywords.some((k) => target.host.includes(k)));
  };
  const listen = parseListenValue(dnsMap.listen);
  const isListen = (s) => isLocalListenTarget(parseDnsAddress(s), listen);
  const spec = (p) => (p.startsWith('+.') ? 2 : p.startsWith('.') ? 1 : p.includes('*') ? 0 : 3);
  const matchWild = (pp, dp) => pp.length === dp.length && pp.every((x, i) => x === '*' || x === dp[i]);
  const makePatterns = () => {
    const exact = new Map(), plus = new Map(), dot = new Map(), wild = [];
    return {
      add(p, t) {
        p = p.trim().toLowerCase();
        const s = spec(p);
        if (s === 3) { if (!exact.has(p)) exact.set(p, t); }
        else if (s === 2) { const k = p.slice(2); if (!plus.has(k)) plus.set(k, t); }
        else if (s === 1) { const k = p.slice(1); if (!dot.has(k)) dot.set(k, t); }
        else wild.push({ pp: p.split('.'), t });
      },
      find(d) {
        if (exact.has(d)) return exact.get(d);
        if (plus.has(d)) return plus.get(d);
        for (let r = d, i; (i = r.indexOf('.')) >= 0; ) {
          r = r.slice(i + 1);
          if (plus.has(r)) return plus.get(r);
          if (dot.has(r)) return dot.get(r);
        }
        const dp = d.split('.');
        return wild.find((w) => matchWild(w.pp, dp))?.t ?? null;
      },
    };
  };
  const hostMap = makePatterns();
  for (const [k, v] of Object.entries(hostsMap)) {
    const t = vals(v).find(Boolean);
    if (t) hostMap.add(k, t.toLowerCase());
  }
  const order = [], exact = new Set(), suffixes = new Set(), proper = new Set();
  const addDomain = (d) => {
    if (!d || isIpAddress(d) || exact.has(d)) return;
    exact.add(d); order.push(d); suffixes.add(d);
    for (let r = d, i; (i = r.indexOf('.')) >= 0; ) { r = r.slice(i + 1); suffixes.add(r); proper.add(r); }
  };
  for (const p of proxies) {
    if (!p || typeof p.server !== 'string') continue;
    const d = p.server.trim().toLowerCase();
    addDomain(d);
    let cur = d, target = '';
    for (let i = 0; i < 8; i++) {
      const nxt = hostMap.find(cur);
      if (!nxt) break;
      if (isIpAddress(nxt)) { target = ''; break; }
      target = cur = nxt;
    }
    addDomain(target);
  }
  const matches = (raw) => {
    const p = String(raw).trim().toLowerCase();
    if (p.startsWith('+.')) return suffixes.has(p.slice(2));
    if (p.startsWith('.')) return proper.has(p.slice(1));
    if (!p.includes('*')) return exact.has(p);
    const pp = p.split('.');
    return order.some((d) => matchWild(pp, d.split('.')));
  };
  const privateDns = [], seenDns = new Set();
  for (const raw of [...vals(dnsMap.nameserver), ...vals(dnsMap['proxy-server-nameserver'])]) {
    const s = stripSuffix(raw);
    if (!s || seenDns.has(s) || isCommonDns(s, listen)) continue;
    seenDns.add(s); privateDns.push(s);
  }
  const merged = new Map(), explicit = new Set();
  for (const [obj, isPsnp] of [[dnsMap['nameserver-policy'], false], [dnsMap['proxy-server-nameserver-policy'], true]]) {
    if (!obj || typeof obj !== 'object') continue;
    for (const [rk, v] of Object.entries(obj)) {
      for (const part of rk.split(',')) {
        const p = part.trim().toLowerCase();
        if (!p) continue;
        merged.set(p, v);
        if (isPsnp && !p.includes(':')) explicit.add(p); else explicit.delete(p);
      }
    }
  }
  const policy = {}, assigned = new Map(), covered = makePatterns();
  for (const [p, rv] of merged.entries()) {
    if (rv == null || (!explicit.has(p) && !matches(p))) continue;
    const v = typeof rv === 'string'
      ? ((s) => (s && !isListen(s) ? s : null))(stripSuffix(rv))
      : ((a) => (a.length ? a : null))(vals(rv).map(stripSuffix).filter((s) => s && !isListen(s)));
    if (!v) continue;
    if (spec(p) === 3) { assigned.set(p, v); continue; }
    covered.add(p, p); policy[p] = v;
  }
  for (const d of order) {
    if (!assigned.has(d) && covered.find(d) === null && privateDns.length) assigned.set(d, privateDns);
  }
  const pKey = (v) => vals(v).slice().sort().join('\n');
  const groups = new Map();
  for (const d of order) {
    const parts = d.split('.');
    if (parts.length < 3) continue;
    const suf = parts.slice(-2).join('.');
    const item = groups.get(suf) || { domains: [], key: '', mixed: false, total: 0 };
    groups.set(suf, item); item.total++;
    if (!assigned.has(d)) { item.mixed = true; continue; }
    const k = pKey(assigned.get(d));
    if (item.domains.length && k !== item.key) item.mixed = true;
    item.key = k; item.domains.push(d);
  }
  for (const [suf, item] of groups.entries()) {
    if (item.mixed || item.domains.length < 2 || item.total !== item.domains.length) continue;
    if (assigned.has(suf)) { if (pKey(assigned.get(suf)) !== item.key) continue; }
    else if (exact.has(suf)) continue;
    if (`+.${suf}` in policy || `.${suf}` in policy) continue;
    assigned.set(`+.${suf}`, assigned.get(item.domains[0]));
    assigned.delete(suf);
    for (const d of item.domains) assigned.delete(d);
  }
  for (const k of [...assigned.keys()].sort()) policy[k] = assigned.get(k);
  const fakeIpFilter = vals(dnsMap['fake-ip-filter']).filter((p) => !/^(?:rule-set|geosite):/i.test(p.trim()) && matches(p));
  const outHosts = {}, pats = makePatterns(), pending = [];
  for (const k of Object.keys(hostsMap).sort()) {
    const v = vals(hostsMap[k]).find(Boolean);
    if (!v) continue;
    pats.add(k, k);
    if (matches(k)) { outHosts[k] = hostsMap[k]; pending.push(v); }
  }
  while (pending.length) {
    const t = pending.pop().toLowerCase();
    if (isIpAddress(t)) continue;
    const k = pats.find(t);
    if (!k || k in outHosts) continue;
    outHosts[k] = hostsMap[k];
    const nv = vals(hostsMap[k]).find(Boolean);
    if (nv) pending.push(nv);
  }
  return { 'proxy-server-nameserver-policy': policy, 'fake-ip-filter': fakeIpFilter, hosts: outHosts };
}
// ===== 兜底结束 =====

const ruleOptionsEnable = {
  '手动选择': true,
  '自动选择': false,

  'Claude': true,
  'AI': true,
  'FCM': false,
  'YouTube': true,
  'Google': true,
  'GitHub': true,
  'Microsoft': true,
  'AppleTV': true,
  'ApplePodcasts': true,
  'Apple': true,
  'Telegram': true,
  'Steam': true,
  'TikTok': true,
  'Twitter': true,
  'Meta': true,
  'Netflix': false,
  'PikPak': true,
  'Spotify': false,
  'Crypto': false,
  'AdBlock': false,

  '极简国内外分流模式': false,
  '生成吹雪移联智能组': true,
  '生成地区自动选择组': false,
  '隐藏地区手动选择组': false,
  '分流组添加所有节点': false,
  '生成高低倍率组': true,
  '过滤低倍率节点': false,
  '过滤高倍率节点': false,
  '过滤非地区节点': true,
  '优先连接IPv6节点': true,
};

// 代理策略组的默认延迟测试地址
const proxyTestUrl = 'http://www.google.com/blank.html';
// 直连策略组的默认延迟测试地址
const directTestUrl = 'http://wifi.vivo.com.cn/blank.html';

// 用于解析节点自身的域名（明文 UDP）；CN 直连走 system
const chinaDNS = ['223.5.5.5#DIRECT', '119.29.29.29#DIRECT']; // [来源标记：明文 UDP DNS 来自 AIsouler/MyClash，非 Bettbox 上游内置脚本（上游为 DoH）]
// 指定策略组查询，未命中分流规则的域名经默认代理兜底
const policyDNS = (group) => [`tcp://1.1.1.1#${group}`, `8.8.8.8#${group}`];
const groupDNS = (servers, group) => servers.map((server) => server.replace(/#.*$/, `#${encodeURIComponent(group)}`));
// 用于解析其他的 DNS 服务器域名，支持纯IP，无故勿动
const defaultDNS = ['223.6.6.6#DIRECT', '119.29.29.29#DIRECT'];

// 可选 NTP 时间同步服务器
const ntpServer = 'ntp.aliyun.com';

const presetHosts = {
  // 解决国行 Play 商店可能无法下载的问题
  'services.googleapis.cn': 'services.googleapis.com',

  'dns.alidns.com': ['223.5.5.5', '223.6.6.6', '2400:3200::1', '2400:3200:baba::1'],
  'doh.pub': ['120.53.53.53', '1.12.12.12', '2402:4e00:1::', '2402:4e00::'],
};

const prefixRules = [
  'RULE-SET,private,DIRECT',
  'RULE-SET,private_ip,DIRECT,no-resolve',
  // [自定义：放行 B 站相关 MCDN/PCDN 域名走直连，避免 Web 端无非 MCDN 备用源导致无法播放；保留其余平台屏蔽且不影响 Egern]
  'DOMAIN-SUFFIX,mcdn.bilivideo.com,直连',
  'DOMAIN-SUFFIX,mcdn.bilivideo.cn,直连',
  'DOMAIN-SUFFIX,mountaintoys.cn,直连', // 同时覆盖 edge.mountaintoys.cn
  'DOMAIN-SUFFIX,szbdyd.com,直连',
  'DOMAIN-SUFFIX,h2.smtcdns.net,直连',
  'RULE-SET,mcdn-block,REJECT',
];

const directRules = [
  'RULE-SET,geolocation-cn,直连',
  'RULE-SET,microsoft_cn,直连',
  'RULE-SET,games_cn,直连',
  'RULE-SET,games_download_cn,直连',
  'RULE-SET,apple_cn,直连',
  'RULE-SET,nvidia_cn,直连',
  'RULE-SET,synology,直连',
  // 'RULE-SET,google_cn,直连',
];
const cnIpRules = ['GEOIP,CN,直连', 'RULE-SET,private_ip,DIRECT'];

const excludeFilter =
  /群|返利|循环|官网|客服|网站|网址|获取|订阅|流量|到期|机场|下次|版本|官址|备用|过期|已用|联系|邮箱|工单|贩卖|通知|倒卖|防止|国内|地址|频道|电报|无法|说明|提示|访问|支持|教程|关注|更新|作者|加入|超时|收藏|优惠|福利|邀请|好友|失联|选择|剩余|公益|发布|DIZTNA|通路|登录|禁止|定时|渠道|牢记|永久|余额|阁下|本站|刷新|导航|建议|重置|以下|过滤|⚠️|@|t\.me\/\+|\bexpire\b|\bhttps?:\/\/|\.com|\btraffic\b|\d+(?:\.\d+)?\s*[KMGTP]i?B\s*[|\/]/iu;

const ruleSetBaseUrl = 'https://cdn.jsdelivr.net/gh/appshubcc/bett-rules@meta/geo/';
const iconBaseUrl = 'https://cdn.jsdelivr.net/gh/appshubcc/Qure_Style_SVG@main/icon/svg/';

const regionDefinitions = [
  {
    name: '香港',
    flag: '🇭🇰',
    regex: /🇭🇰|香港|(?<![A-Za-z])HKG?(?![A-Za-z])|hong\s*kong/i,
    icon: `${iconBaseUrl}flag/Hong_Kong.svg`,
    default: true,
  },
  {
    name: '日本',
    flag: '🇯🇵',
    regex: /🇯🇵|日本|东京|大阪|京都|(?<![A-Za-z])JPN?(?![A-Za-z])|japan/i,
    icon: `${iconBaseUrl}flag/Japan.svg`,
    default: true,
  },
  {
    name: '美国',
    flag: '🇺🇸',
    regex: /🇺🇸|美国|纽约|洛杉矶|旧金山|芝加哥|休斯顿|迈阿密|西雅图|波士顿|华盛顿|拉斯维加斯|圣何塞|(?<![A-Za-z])USA?(?![A-Za-z])|america|united\s*states/i,
    icon: `${iconBaseUrl}flag/United_States.svg`,
    default: true,
  },
  {
    name: '新加坡',
    flag: '🇸🇬',
    regex: /🇸🇬|新加坡|狮城|(?<![A-Za-z])SGP?(?![A-Za-z])|singapore/i,
    icon: `${iconBaseUrl}flag/Singapore.svg`,
    default: true,
  },
  {
    name: '台湾',
    flag: '🇹🇼',
    regex: /🇹🇼|台湾|台北|高雄|(?<![A-Za-z])TWN?(?![A-Za-z])|taiwan/i,
    icon: `${iconBaseUrl}flag/China_Taiwan.svg`,
    default: true,
  },
  {
    name: '韩国',
    flag: '🇰🇷',
    regex: /🇰🇷|(?<!北)(?:韩国|南韩)|首尔|汉城|仁川|春川|釜山|大邱|大田|光州|济州|(?<![A-Za-z])(?:KR|KOR|ICN|(?i:(?<!north\s*)korean?|seoul|incheon|chuncheon|busan|pusan|jeju))(?![A-Za-z])/,
    icon: `${iconBaseUrl}flag/South_Korea.svg`,
    default: false,
  },
];

const rateRegionDefinitions = [
  {
    name: '低倍率节点',
    regex: /^(?!.*(?:剩|期)).*(?:(?<![\d.])0(?:\.[0-5]|[*×✕✖⨯⨉倍]|x(?![A-Za-z])))|(?:(?:[*×✕✖⨯⨉]|(?<![A-Za-z])x)0(?:\.[0-5]\d*)?(?![\d.]))|^(?!.*(?:客户端|软件)).*下载|低倍|免费|(?<![A-Za-z])free(?![A-Za-z])/i,
    icon: `${iconBaseUrl}common/Available.svg`,
    rate: true,
  },
  {
    name: '高倍率节点',
    regex: /(?:(?:[*×✕✖⨯⨉]|(?<![A-Za-z])x)(?:[2-9]\d*|[1-9]\d+)(?:\.\d+)?)|(?:(?<![\d.])(?:[2-9]\d*|[1-9]\d+)(?:\.\d+)?(?:倍|[*×✕✖⨯⨉]|x(?![A-Za-z])))/i,
    icon: `${iconBaseUrl}common/Airport.svg`,
    rate: true,
  },
];

const directDnsRuleProviders = directRules
  .map((rule) => rule.split(',')[1])
  .filter((provider) => provider !== 'games_download_cn');
const directDnsPolicies = new Map(directDnsRuleProviders.map((provider) => [`RULE-SET,${provider},直连`, [[provider, 'system']]])); // [自定义：CN 直连使用 system，非 Bettbox 上游内置脚本]

const udpOptionalProxyTypes = new Set([
  'ss',
  'ssr',
  'socks5',
  'vmess',
  'vless',
  'trojan',
  'wireguard',
  'gost-relay',
  'mieru',
  'anytls',
  'masque',
  'trusttunnel',
  'tailscale',
  'zerotier',
  'easytier',
]);

const directProxies = [
  {
    name: '🇨🇳 直连 | IPv4优先',
    type: 'direct',
    'ip-version': 'ipv4-prefer',
  },
  {
    name: '🇨🇳 直连 | IPv6优先',
    type: 'direct',
    'ip-version': 'ipv6-prefer',
  },
];

const customRegionDefinitions =
  typeof bettboxCustomRegions !== 'undefined' && Array.isArray(bettboxCustomRegions)
    ? bettboxCustomRegions
      .filter((r) => r && typeof r.name === 'string' && typeof r.regex === 'string')
      .map((r) => {
        let reg;
        try {
          const match = r.regex.match(/^\/(.+)\/([a-z]*)$/i);
          const source = match ? match[1] : r.regex.trim();
          if (!source) throw new SyntaxError('empty pattern');
          reg = new RegExp(source, `${match ? match[2].replace(/[gyi]/gi, '') : ''}i`);
        } catch {
          reg = new RegExp(RegExp.escape(r.name), 'i');
        }
        return {
          name: r.name,
          regex: reg,
          icon: typeof r.icon === 'string' && r.icon ? r.icon : `${iconBaseUrl}common/Airport.svg`,
        };
      })
    : [];

const allAvailableRegions = [...regionDefinitions, ...customRegionDefinitions];

const enabledRegionNames =
  typeof bettboxRegions !== 'undefined' && Array.isArray(bettboxRegions) ? new Set(bettboxRegions) : null;
const activeRegionDefinitions = allAvailableRegions.filter((region) =>
  enabledRegionNames ? enabledRegionNames.has(region.name) : region.default,
);

const allRegionDefinitions = [...activeRegionDefinitions, ...rateRegionDefinitions];

const ruleProviderCommonDomain = {
  type: 'http',
  format: 'mrs',
  interval: 86400,
  behavior: 'domain',
};
const ruleProviderCommonIpcidr = {
  type: 'http',
  format: 'mrs',
  interval: 86400,
  behavior: 'ipcidr',
};

const geosite = (file, path = file) => ({
  ...ruleProviderCommonDomain,
  url: `${ruleSetBaseUrl}geosite/${file}.mrs`,
  path: `./ruleset/${path}.mrs`,
  'path-in-bundle': `geo/geosite/${file}.mrs`,
});
const geoip = (file) => ({
  ...ruleProviderCommonIpcidr,
  url: `${ruleSetBaseUrl}geoip/${file}.mrs`,
  path: `./ruleset/${file}_ip.mrs`,
  'path-in-bundle': `geo/geoip/${file}.mrs`,
});

const baseRuleProviders = {
  private: geosite('private'),
  private_ip: geoip('private'),
  games_cn: geosite('category-games@cn'),
  games_download_cn: geosite('category-game-platforms-download@cn'),
  apple_cn: geosite('apple@cn'),
  nvidia_cn: geosite('nvidia@cn'),
  synology: geosite('synology'),
  ...(directRules.some((r) => r.includes(',google_cn,')) && { google_cn: geosite('google@cn') }),
  microsoft_cn: geosite('microsoft@cn'),
  'geolocation-cn': geosite('geolocation-cn'),
  'proxy-gfw': {
    ...ruleProviderCommonDomain,
    url: 'https://raw.githubusercontent.com/frostmage1250/proxy-rules-converter/refs/heads/main/dist/mihomo/proxy-gfw.mrs',
    path: './ruleset/proxy-gfw.mrs',
  },
  fakeip_filter: geosite('fakeip-filter'),
  connectcheck: geosite('connectivity-check'),
  'mcdn-block': {
    ...ruleProviderCommonDomain,
    url: 'https://raw.githubusercontent.com/frostmage1250/proxy-rules-converter/refs/heads/main/dist/mihomo/mcdn-block.mrs',
    path: './ruleset/mcdn-block.mrs',
  },
};

const groupBaseOption = {
  url: proxyTestUrl,
  'max-failed-times': 3,
  'empty-fallback': 'REJECT',
};

const selectBaseOption = {
  ...groupBaseOption,
  type: 'select',
};

const urlTestBaseOption = {
  ...groupBaseOption,
  type: 'url-test',
  interval: 600,
  lazy: true,
  tolerance: 30, // [来源标记：来自 AIsouler/MyClash 1fcac0a，非 Bettbox 上游内置脚本（上游为 50）]
  'exclude-type': 'DIRECT',
  icon: `${iconBaseUrl}common/Auto.svg`,
  hidden: true,
};

const baseGroups = [
  {
    name: '手动选择',
    baseOption: selectBaseOption,
    includeAll: true,
    icon: `${iconBaseUrl}common/Static.svg`,
  },
  {
    name: '自动选择',
    baseOption: urlTestBaseOption,
    includeAll: true,
    icon: `${iconBaseUrl}common/Auto.svg`,
  },
];

const rejectGroupProxies = ['REJECT', 'PASS', '直连', '默认代理'];
const nonHkRegionPriority = ['美国', '台湾', '新加坡', '日本'];

const createService = (name, set, { file = set, ip, icon = name, ...options } = {}) => ({
  name,
  baseOption: selectBaseOption,
  ...options,
  providers: {
    [set]: geosite(file, set),
    ...(ip && { [`${ip}_ip`]: geoip(ip) }),
  },
  icon: `${iconBaseUrl}common/${icon}.svg`,
  rules: [`RULE-SET,${set},${name}`],
  ...(!options.direct && !options.reject && { dns: [[set, policyDNS(name)]] }),
  ...(ip && { ipRules: [`RULE-SET,${ip}_ip,${name}`] }),
});

const serviceConfigs = [
  ...baseGroups,
  {
    name: 'Claude',
    baseOption: selectBaseOption,
    defaultSelected: ['家宽', ...nonHkRegionPriority],
    preferredProxies: ['家宽'],
    providers: {
      claude: {
        type: 'http',
        behavior: 'classical',
        format: 'text',
        interval: 86400,
        url: 'https://raw.githubusercontent.com/frostmage1250/proxy-rules-converter/refs/heads/main/dist/mihomo/claude.list',
        path: './ruleset/claude.list',
      },
    },
    icon: `${iconBaseUrl}common/Claude.svg`,
    rules: ['RULE-SET,claude,Claude'],
    dns: [['claude', policyDNS('Claude')]],
  },
  createService('AI', 'ai', {
    file: 'category-ai-!cn',
    ip: 'openai',
    icon: 'Anthropic',
    defaultSelected: ['家宽', ...nonHkRegionPriority],
    preferredProxies: ['家宽'],
  }),
  createService('YouTube', 'youtube', {
    smartGroup: '智能-日新台',
    defaultSelected: ['智能-日新台', '日本', '新加坡', '台湾'],
    preferredProxies: ['智能-日新台', '日本', '新加坡', '台湾'],
  }),
  createService('FCM', 'googlefcm', { direct: true, defaultSelected: '直连' }),
  createService('Google', 'google', {
    ip: 'google',
    defaultSelected: ['日本', ...nonHkRegionPriority],
    preferredProxies: ['日本'],
  }),
  createService('Telegram', 'telegram', {
    ip: 'telegram',
    smartGroup: '智能-新加坡',
    defaultSelected: ['智能-新加坡', '新加坡'],
    preferredProxies: ['智能-新加坡', '新加坡'],
  }),
  createService('GitHub', 'github', { defaultSelected: '默认代理' }),
  createService('Microsoft', 'microsoft', { ip: 'microsoft', direct: true, defaultSelected: '默认代理' }),
  createService('AppleTV', 'apple-tvplus', {
    smartGroup: '智能-香港',
    defaultSelected: ['智能-香港', '香港'],
    preferredProxies: ['智能-香港', '香港'],
  }),
  createService('ApplePodcasts', 'apple-podcasts', { defaultSelected: '默认代理' }),
  createService('Apple', 'apple', { ip: 'apple', direct: true, defaultSelected: '默认代理' }),
  createService('Steam', 'steam', { ip: 'steam', direct: true, defaultSelected: '默认代理' }),
  createService('TikTok', 'tiktok', {
    ip: 'tiktok',
    defaultSelected: '美国',
    preferredProxies: ['美国'],
  }),
  createService('Twitter', 'twitter', {
    ip: 'twitter',
    smartGroup: '智能-日本',
    defaultSelected: ['智能-日本', '日本'],
    preferredProxies: ['智能-日本', '日本'],
  }),
  createService('Meta', 'meta', {
    ip: 'facebook',
    smartGroup: '智能-日本',
    defaultSelected: ['智能-日本', '日本'],
    preferredProxies: ['智能-日本', '日本'],
  }),
  createService('Netflix', 'netflix', { ip: 'netflix' }),
  createService('PikPak', 'pikpak', {
    direct: true,
    smartGroup: '智能-新加坡',
    defaultSelected: ['智能-新加坡', '新加坡'],
    preferredProxies: ['智能-新加坡', '新加坡'],
  }),
  createService('Spotify', 'spotify', { ip: 'spotify', direct: true }),
  createService('Crypto', 'cryptocurrency', {
    file: 'category-cryptocurrency',
    icon: 'Bitcoin',
    defaultSelected: '日本',
  }),
  createService('AdBlock', 'category-ads', { reject: true, priority: true }),
];

/**
 * 适配 Bettbox 策略组开关
 * 声明属于策略组的开关：基础策略组与全部分流策略组
 */
Compatible_With_Bettbox.policyGroupOptions = serviceConfigs.map((svc) => svc.name);

const customRoutes = typeof bettboxRoutes !== 'undefined' && Array.isArray(bettboxRoutes) ? bettboxRoutes : [];
const groupOrder = typeof bettboxOrder !== 'undefined' && Array.isArray(bettboxOrder) ? bettboxOrder : [];
const builtinRuleDeps = [
  ['AI', 'Google'],
  ['AI', 'Microsoft'],
  ['YouTube', 'Google'],
  ['FCM', 'Google'],
  ['GitHub', 'Microsoft'],
];
const customRuleDeps =
  typeof bettboxRuleDeps !== 'undefined' && Array.isArray(bettboxRuleDeps) ? bettboxRuleDeps : [];
const allRuleDeps = [...builtinRuleDeps, ...customRuleDeps];
const builtInReservedNames = [
  'GLOBAL',
  'DIRECT',
  'REJECT',
  'REJECT-DROP',
  'PASS',
  'PASS-RULE',
  'COMPATIBLE',
  '默认代理',
  '直连',
  '其他节点',
  '其他节点-自动选择',
  ...serviceConfigs.map((svc) => svc.name),
  ...allRegionDefinitions.flatMap((region) => [region.name, `${region.name}-自动选择`]),
  ...smartGroupDefinitions.map((group) => group.name),
  ...directProxies.map((p) => p.name),
];

/**
 * 零宽/不可见字符：部分机场会在节点名中逐字符插入（如 H\u200BK），打断地区、倍率等正则匹配。
 * 保留三类有语义的字符：ZWNJ/ZWJ（连字与 emoji 组合）、变体选择符（emoji 呈现）、
 * 标签字符（英格兰、苏格兰等地区旗帜）。
 */
const invisibleCharsRegex =
  /[\p{Default_Ignorable_Code_Point}--[\u200C\u200D\uFE00-\uFE0F\u{E0020}-\u{E007F}\u{E0100}-\u{E01EF}]]/gv;

function toMatchableName(name) {
  return typeof name === 'string' ? name.replace(invisibleCharsRegex, '') : name;
}

/**
 * 节点匹配缓存，避免重复执行正则
 */
let matchRegions = activeRegionDefinitions;
const regionMatchCache = new Map();
function getMatchedRegions(proxyName) {
  return regionMatchCache.getOrInsertComputed(proxyName, () => {
    const name = toMatchableName(proxyName);
    return matchRegions.filter((region) => region.regex.test(name));
  });
}

const userNodeNames =
  typeof bettboxNodeNames !== 'undefined' && Array.isArray(bettboxNodeNames)
    ? bettboxNodeNames.filter((name) => typeof name === 'string' && name)
    : [];

Compatible_With_Bettbox.nodeRegions = Object.fromEntries(
  userNodeNames.map((name) => [name, getMatchedRegions(name).map((region) => region.name)]),
);

/**
 * 标准化节点名称：补全地区国旗、折叠多余空格
 */
const flagRegex = /\p{RGI_Emoji_Flag_Sequence}/v;
function normalizeProxyName(name, matchedRegions) {
  const flag = name.match(flagRegex)?.[0];
  const nameWithoutFlag = (flag ? name.replace(flag, '') : name).replace(/\s+/g, ' ').trim();
  const regionFlag = flag || matchedRegions.find((region) => region.flag)?.flag;
  if (!regionFlag) return nameWithoutFlag;
  return nameWithoutFlag ? `${regionFlag} ${nameWithoutFlag}` : regionFlag;
}

/**
 * 解析 dialer-proxy 目标：跟随节点重命名，单成员策略组展开为其成员，无法确定唯一节点时返回 null
 */
function resolveDialerTarget(target, renameMap, proxyNames, singleMembers) {
  const seen = new Set();
  let current = target;
  while (current != null && !seen.has(current)) {
    seen.add(current);
    if (renameMap.has(current)) return renameMap.get(current);
    if (proxyNames.has(current)) return current;
    current = singleMembers.get(current);
  }
  return null;
}

/**
 * 修复 dialer-proxy 引用：目标无法解析时返回 null，由调用方剔除该节点，避免中转失效后直连
 */
function fixDialerProxy(proxy, renameMap, proxyNames, singleMembers) {
  if (proxy['dialer-proxy'] == null || proxy['dialer-proxy'] === '') return proxy;
  const target = resolveDialerTarget(String(proxy['dialer-proxy']), renameMap, proxyNames, singleMembers);
  if (target === null) return null;
  return target === proxy['dialer-proxy'] ? proxy : { ...proxy, 'dialer-proxy': target };
}

/**
 * 过滤并标准化节点：剔除内置与信息节点、按配置过滤、去重并修复 dialer-proxy，无节点时抛错
 */
function filterAndNormalizeProxies(config) {
  regionMatchCache.clear();
  matchRegions = ruleOptionsEnable.生成高低倍率组 ? allRegionDefinitions : activeRegionDefinitions;

  const lowRateRegex = ruleOptionsEnable.过滤低倍率节点 ? rateRegionDefinitions[0].regex : null;
  const highRateRegex = ruleOptionsEnable.过滤高倍率节点 ? rateRegionDefinitions[1].regex : null;
  const filterNonRegionProxiesEnabled = ruleOptionsEnable.过滤非地区节点;
  const preferIpv6 = ruleOptionsEnable.优先连接IPv6节点;

  const reservedProxyNames = new Set([
    ...builtInReservedNames,
    ...customRoutes
      .filter((route) => route && typeof route.name === 'string' && Array.isArray(route.sets) && route.sets.length > 0)
      .map((route) => route.name),
  ]);
  const renameMap = new Map();
  const rawNames = new Set();
  const proxyNames = new Set();
  const proxies = [];

  for (const proxy of Array.isArray(config.proxies) ? config.proxies : []) {
    if (!proxy || typeof proxy !== 'object' || proxy.name == null) continue;
    const type = String(proxy.type ?? '').toLowerCase();
    const rawName = String(proxy.name);
    if (type === 'direct' || type === 'reject' || type === 'rematch' || rawNames.has(rawName)) continue;

    const matchableName = toMatchableName(rawName);
    if (lowRateRegex?.test(matchableName) || highRateRegex?.test(matchableName)) continue;
    const matchedRegions = matchRegions.filter((region) => region.regex.test(matchableName));
    const isRegionProxy = matchedRegions.some((region) => !region.rate);
    if (filterNonRegionProxiesEnabled && !isRegionProxy && excludeFilter.test(matchableName)) continue;
    rawNames.add(rawName);

    const baseName = normalizeProxyName(rawName, matchedRegions) || '节点';
    let name = baseName;
    for (let index = 2; proxyNames.has(name) || reservedProxyNames.has(name); index++) {
      name = `${baseName} ${index}`;
    }
    if (name !== rawName) renameMap.set(rawName, name);
    regionMatchCache.set(name, matchedRegions);
    proxyNames.add(name);

    const needsUdp =
      proxy.udp == null &&
      ((udpOptionalProxyTypes.has(type) &&
        !(type === 'masque' && String(proxy.network ?? '').toLowerCase() === 'h3-l4proxy')) ||
        (type === 'snell' && Number(proxy.version) >= 3));
    const needsIpv6 = preferIpv6 && proxy['ip-version'] !== 'ipv6-prefer';
    proxies.push(
      name !== proxy.name || needsUdp || needsIpv6
        ? {
          ...proxy,
          name,
          ...(needsUdp && { udp: true }),
          ...(needsIpv6 && { 'ip-version': 'ipv6-prefer' }),
        }
        : proxy,
    );
  }

  let filteredProxies = proxies;
  if (proxies.some((proxy) => proxy['dialer-proxy'] != null && proxy['dialer-proxy'] !== '')) {
    const singleMembers = new Map(
      (Array.isArray(config['proxy-groups']) ? config['proxy-groups'] : [])
        .filter((group) => group && group.name != null && Array.isArray(group.proxies))
        .map((group) => [String(group.name), group.proxies.length === 1 ? String(group.proxies[0]) : null]),
    );
    filteredProxies = proxies
      .map((proxy) => fixDialerProxy(proxy, renameMap, proxyNames, singleMembers))
      .filter(Boolean);
    for (; ;) {
      const names = new Set(filteredProxies.map((proxy) => proxy.name));
      const next = filteredProxies.filter((proxy) => !proxy['dialer-proxy'] || names.has(proxy['dialer-proxy']));
      if (next.length === filteredProxies.length) break;
      filteredProxies = next;
    }
  }

  if (!filteredProxies.length) {
    throw new Error('配置文件中未找到任何代理节点');
  }
  return filteredProxies;
}

/**
 * 构建地区策略组，可附带自动选择组
 */
function createRegionGroup(name, icon, proxies, userNodes) {
  const hideManualSelectGroupEnabled = ruleOptionsEnable.隐藏地区手动选择组;
  const generateRegionAutoSelectEnabled = ruleOptionsEnable.生成地区自动选择组 || hideManualSelectGroupEnabled;
  const region = userNodes ? { 'x-region': name } : {};
  const regionNodes = userNodes?.length ? { 'x-region-nodes': userNodes } : {};
  const urlTestName = `${name}-自动选择`;

  return [
    ...(generateRegionAutoSelectEnabled ? [{ ...urlTestBaseOption, name: urlTestName, ...region, proxies }] : []),
    {
      ...selectBaseOption,
      name,
      icon,
      ...region,
      ...regionNodes,
      proxies: generateRegionAutoSelectEnabled ? [urlTestName, ...proxies] : proxies,
      hidden: hideManualSelectGroupEnabled,
    },
  ];
}

/**
 * 将节点按地区/倍率归类，构建地区策略组、倍率策略组与「其他节点」组
 */
function buildRegionGroups(filteredProxies) {
  const regionGroups = Object.fromEntries(matchRegions.map(({ name }) => [name, []]));
  const otherProxies = [];

  for (const proxy of filteredProxies) {
    const matchedRegions = getMatchedRegions(proxy.name);
    for (const region of matchedRegions) regionGroups[region.name].push(proxy.name);
    if (!matchedRegions.some((region) => !region.rate)) otherProxies.push(proxy.name);
  }

  const userRegionNodes = (name) =>
    userNodeNames.filter((node) => Compatible_With_Bettbox.nodeRegions[node].includes(name));

  const regionDefs = [
    ...matchRegions.filter((r) => regionGroups[r.name].length > 0 || userRegionNodes(r.name).length > 0),
    ...(otherProxies.length > 0
      ? [{ name: '其他节点', icon: `${iconBaseUrl}common/WorldMap.svg`, other: true }]
      : []),
  ];

  return sortByGroupOrder(regionDefs).flatMap((r) =>
    r.other
      ? createRegionGroup(r.name, r.icon, otherProxies)
      : createRegionGroup(r.name, r.icon, regionGroups[r.name], r.rate ? undefined : userRegionNodes(r.name)),
  );
}

/**
 * 构建纯吹雪移联智能优选组（url-test，可见，不与常规地区组互斥）
 */
function buildSmartGroups(filteredProxies) {
  if (!ruleOptionsEnable.生成吹雪移联智能组) return [];
  const hasProviderTag = (re) => filteredProxies.some((p) => re.test(toMatchableName(p.name)));
  const groups = [];
  for (const def of smartGroupDefinitions) {
    const requireProvider = def.providerRegex && hasProviderTag(def.providerRegex);
    const proxies = filteredProxies
      .filter((p) => {
        const name = toMatchableName(p.name);
        return (!requireProvider || def.providerRegex.test(name)) && def.regex.test(name);
      })
      .map((p) => p.name);
    if (!proxies.length) continue;
    groups.push({
      ...urlTestBaseOption,
      name: def.name,
      icon: def.icon,
      hidden: false,
      proxies,
    });
  }
  return groups;
}

/**
 * 将首选策略组提升到列表前部（保持去重与原有其余顺序）
 */
function promoteProxies(proxies, preferred) {
  if (!Array.isArray(preferred) || !preferred.length) return proxies;
  const available = new Set(proxies);
  const head = [];
  const headSet = new Set();
  for (const name of preferred) {
    if (available.has(name) && !headSet.has(name)) {
      head.push(name);
      headSet.add(name);
    }
  }
  return head.length ? [...head, ...proxies.filter((name) => !headSet.has(name))] : proxies;
}

/**
 * 构建用户自定义分流策略组与规则集
 */
function buildCustomServices(reservedNames) {
  if (!customRoutes.length) return [];

  const knownProviders = { ...baseRuleProviders };
  for (const svc of serviceConfigs) Object.assign(knownProviders, svc.providers || {});
  const providerByUrl = new Map(Object.entries(knownProviders).map(([name, provider]) => [provider.url, name]));
  const services = [];

  for (const route of customRoutes) {
    if (!route || typeof route.name !== 'string' || reservedNames.has(route.name) || !Array.isArray(route.sets)) continue;

    const providers = {};
    const rules = [];
    const ipRules = [];
    const dns = [];
    for (const set of route.sets) {
      if (!set || typeof set.tag !== 'string') continue;

      const ipcidr = set.type === 'geoip';
      const kind = ipcidr ? 'geoip' : 'geosite';
      const local = typeof set.path === 'string';
      const bundled = !local && typeof set.url !== 'string';
      const url = local ? set.path : bundled ? `${ruleSetBaseUrl}${kind}/${set.tag}.mrs` : set.url;
      const format = !bundled && ['yaml', 'text'].includes(set.format) ? set.format : 'mrs';
      const ext = format === 'text' ? 'list' : format;
      let providerName = providerByUrl.get(url);
      if (!providerName) {
        providerName = ipcidr ? `${set.tag}_ip` : set.tag;
        while (knownProviders[providerName]) providerName = `${providerName}_`;
        knownProviders[providerName] = {
          ...(ipcidr ? ruleProviderCommonIpcidr : ruleProviderCommonDomain),
          ...(local ? { type: 'file' } : { url }),
          format,
          path: local ? set.path : `./ruleset/${kind}/${set.tag}.${ext}`,
          ...(bundled && { 'path-in-bundle': `geo/${kind}/${set.tag}.mrs` }),
        };
        providerByUrl.set(url, providerName);
      }
      providers[providerName] = knownProviders[providerName];
      (ipcidr ? ipRules : rules).push(`RULE-SET,${providerName},${route.name}`);
      if (set.cn === true && !/[&=]/.test(route.name)) dns.push([providerName, groupDNS(chinaDNS, route.name)]);
    }
    if (!rules.length && !ipRules.length) continue;

    reservedNames.add(route.name);
    const reject = route.target === 'REJECT';
    const preferredProxies = Array.isArray(route.preferredProxies) ? route.preferredProxies : undefined;
    const defaultSelected = !reject
      ? preferredProxies || (typeof route.target === 'string' ? route.target : undefined)
      : undefined;
    services.push({
      name: route.name,
      baseOption: selectBaseOption,
      direct: route.direct ?? true,
      reject,
      ...(defaultSelected !== undefined && { defaultSelected }),
      ...(typeof route.smartGroup === 'string' && { smartGroup: route.smartGroup }),
      ...(preferredProxies && { preferredProxies }),
      ...(typeof route.icon === 'string' && route.icon && { icon: route.icon }),
      providers,
      rules,
      ipRules,
      dns,
    });
  }

  return services;
}

/**
 * 按用户保存的策略组顺序排序，未在顺序中的策略组紧随前一项之后
 */
const groupOrderKeys = (() => {
  if (!groupOrder.length) return null;

  const serviceNames = serviceConfigs.map((svc) => svc.name);
  const anchorIndex = serviceNames.indexOf('AdBlock');
  serviceNames.splice(
    anchorIndex < 0 ? serviceNames.length : anchorIndex,
    0,
    ...customRoutes.map((route) => route?.name).filter((name) => typeof name === 'string'),
  );
  const names = [...serviceNames, ...allRegionDefinitions.map((region) => region.name)];

  const rank = new Map(groupOrder.map((name, index) => [name, index]));
  const keys = new Map();
  let last = -1;
  names.forEach((name, index) => {
    const order = rank.get(name);
    if (order !== undefined) last = order;
    keys.getOrInsert(name, [order ?? last + 0.5, index]);
  });

  const directOrder = rank.get('直连') ?? Math.max(-1, ...serviceNames.map((name) => rank.get(name) ?? -1)) + 0.75;
  keys.set('直连', [directOrder, names.length]);

  const otherOrder = rank.get('其他节点');
  keys.set('其他节点', [otherOrder ?? groupOrder.length, names.length + 1]);
  return keys;
})();

function sortByGroupOrder(services) {
  if (!groupOrderKeys) return services;

  const keyOf = (name) =>
    groupOrderKeys.get(name) ?? groupOrderKeys.get(name.replace(/-自动选择$/, '')) ?? [Infinity, Infinity];
  return services.toSorted((a, b) => {
    const [a0, a1] = keyOf(a.name);
    const [b0, b1] = keyOf(b.name);
    return a0 - b0 || a1 - b1 || 0;
  });
}

function sortRuleServices(services) {
  if (services.length <= 1) return services;

  const indexByName = new Map(services.map((svc, index) => [svc.name, index]));
  const adj = Array.from({ length: services.length }, () => new Set());
  const indegree = new Array(services.length).fill(0);

  for (const dep of allRuleDeps) {
    if (!Array.isArray(dep) || dep.length < 2) continue;
    const from = indexByName.get(dep[0]);
    const to = indexByName.get(dep[1]);
    if (from === undefined || to === undefined || from === to || adj[from].has(to)) continue;
    adj[from].add(to);
    indegree[to]++;
  }

  const priority = Array.from({ length: services.length }, (_, index) => index);
  for (let pass = 0; pass < services.length; pass++) {
    let changed = false;
    for (let u = 0; u < services.length; u++) {
      for (const v of adj[u]) {
        if (priority[v] < priority[u]) {
          priority[u] = priority[v];
          changed = true;
        }
      }
    }
    if (!changed) break;
  }

  const placed = new Array(services.length).fill(false);
  const result = [];
  for (let count = 0; count < services.length; count++) {
    let next = -1;
    for (let i = 0; i < services.length; i++) {
      if (!placed[i] && indegree[i] === 0) {
        if (next === -1 || priority[i] < priority[next]) next = i;
      }
    }
    if (next === -1) {
      for (let i = 0; i < services.length; i++) {
        if (!placed[i] && (next === -1 || priority[i] < priority[next])) next = i;
      }
    }
    placed[next] = true;
    result.push(services[next]);
    for (const target of adj[next]) {
      indegree[target]--;
    }
  }
  return result;
}

const createDirectGroup = (hidden) => ({
  ...selectBaseOption,
  name: '直连',
  url: directTestUrl,
  'default-selected': '🇨🇳 直连 | IPv4优先',
  proxies: directProxies.map((p) => p.name),
  icon: `${iconBaseUrl}flag/China.svg`,
  hidden,
});

/**
 * 构建基础与分流策略组、规则集，并汇总分流规则
 */
function buildFunctionalGroups(filteredProxies, generatedRegionGroups, smartGroups = []) {
  const allProxiesNames = filteredProxies.map((p) => p.name);
  const priorityRules = [];
  const dnsPolicies = [];
  const finalRuleProviders = { ...baseRuleProviders };

  if (ruleOptionsEnable.极简国内外分流模式) {
    const autoSelectGroupEnabled = ruleOptionsEnable.自动选择;
    const adBlockService = ruleOptionsEnable.AdBlock ? serviceConfigs.find((svc) => svc.priority) : null;
    if (adBlockService) {
      priorityRules.push(...adBlockService.rules);
      Object.assign(finalRuleProviders, adBlockService.providers);
    }

    const orderedGroups = [
      {
        ...selectBaseOption,
        name: '默认代理',
        proxies: autoSelectGroupEnabled ? [...allProxiesNames, '自动选择'] : allProxiesNames,
        icon: `${iconBaseUrl}common/Proxy.svg`,
      },
      ...(autoSelectGroupEnabled
        ? [{ ...urlTestBaseOption, name: '自动选择', proxies: allProxiesNames, hidden: true }]
        : []),
      ...(adBlockService
        ? [{ ...adBlockService.baseOption, name: adBlockService.name, icon: adBlockService.icon, proxies: rejectGroupProxies }]
        : []),
      createDirectGroup(true),
    ];
    return { orderedGroups, functionalRules: directRules, functionalIpRules: cnIpRules, priorityRules, dnsPolicies, finalRuleProviders };
  }

  const groupNamesOfSelect = generatedRegionGroups.filter((g) => g.type === 'select').map((g) => g.name);
  const baseGroupNames = baseGroups.filter((g) => ruleOptionsEnable[g.name]).map((g) => g.name);
  const reservedNames = new Set([...builtInReservedNames, ...allProxiesNames]);
  const builtinServices = serviceConfigs.filter((svc) => ruleOptionsEnable[svc.name]);
  const anchorIndex = builtinServices.findIndex((svc) => svc.name === 'AdBlock');
  const orderedServices = sortByGroupOrder(
    builtinServices.toSpliced(
      anchorIndex < 0 ? builtinServices.length : anchorIndex,
      0,
      ...buildCustomServices(reservedNames),
    ),
  );

  const priorityServices = sortRuleServices(orderedServices.filter((svc) => svc.priority || svc.reject));
  const cnRouted = orderedServices.some((svc) => svc.direct && svc.dns?.length);
  const domainServices = sortRuleServices([
    ...directRules.map((rule) => ({ name: rule, direct: true, rules: [rule], dns: (cnRouted && directDnsPolicies.get(rule)) || [] })),
    ...orderedServices.filter((svc) => !svc.priority && !svc.reject),
  ]);
  const ipServices = sortRuleServices([{ name: cnIpRules[0], ipRules: cnIpRules }, ...priorityServices, ...domainServices]);

  priorityRules.push(...priorityServices.flatMap((svc) => svc.rules || []));
  const functionalRules = domainServices.flatMap((svc) => svc.rules || []);
  const functionalIpRules = ipServices.flatMap((svc) => svc.ipRules || []);

  for (const svc of [...priorityServices, ...domainServices]) {
    Object.assign(finalRuleProviders, svc.providers || {});
    if (!svc.reject) dnsPolicies.push(...(svc.dns || []));
  }

  const smartGroupNames = new Set(smartGroups.map((g) => g.name));
  const serviceProxies = [
    '默认代理',
    ...baseGroupNames,
    ...groupNamesOfSelect,
    ...(ruleOptionsEnable.分流组添加所有节点 ? allProxiesNames : []),
  ];
  const serviceGroups = orderedServices.map((svc) => {
    let proxies = svc.includeAll
      ? allProxiesNames
      : svc.reject
        ? rejectGroupProxies
        : svc.direct
          ? [...serviceProxies, '直连']
          : serviceProxies;
    if (!svc.includeAll && !svc.reject) {
      if (svc.smartGroup && smartGroupNames.has(svc.smartGroup)) {
        proxies = [svc.smartGroup, ...proxies];
      }
      if (svc.preferredProxies?.length) {
        proxies = promoteProxies(proxies, svc.preferredProxies);
      }
    }
    const selected = [svc.defaultSelected ?? []].flat().find((name) => proxies.includes(name));
    return {
      ...svc.baseOption,
      name: svc.name,
      ...(svc.icon && { icon: svc.icon }),
      proxies,
      ...(selected !== undefined && { 'default-selected': selected }),
    };
  });

  const defaultProxyList = promoteProxies([...groupNamesOfSelect, ...baseGroupNames], ['日本']);
  const orderedGroups = [
    {
      ...selectBaseOption,
      name: '默认代理',
      proxies: defaultProxyList,
      ...(defaultProxyList.includes('日本') && { 'default-selected': '日本' }),
      icon: `${iconBaseUrl}common/Proxy.svg`,
    },
    ...sortByGroupOrder([
      ...serviceGroups,
      createDirectGroup(ruleOptionsEnable.隐藏地区手动选择组),
      ...generatedRegionGroups,
    ]),
    ...smartGroups,
  ];
  return { orderedGroups, functionalRules, functionalIpRules, priorityRules, dnsPolicies, finalRuleProviders };
}

const snifferConfig = {
  enable: true,
  'force-dns-mapping': true,
  'parse-pure-ip': true,
  'override-destination': false,
  sniff: {
    HTTP: {
      ports: ['80', '8080-8880'],
    },
    TLS: {
      ports: ['443', '8443'],
    },
    QUIC: {
      ports: ['443', '8443'],
    },
  },
  'skip-domain': [
    'Mijia Cloud',
    '+.push.apple.com',
  ],
  'skip-dst-address': [
    '91.105.192.0/23',
    '91.108.4.0/22',
    '91.108.8.0/21',
    '91.108.16.0/21',
    '91.108.56.0/22',
    '95.161.64.0/20',
    '149.154.160.0/20',
    '185.76.151.0/24',
    '194.221.250.50/32',
    '2001:67c:4e0::/44',
    '2001:b28:f230::/44',
    '2a0a:f280::/29',
    '127.0.0.0/8',
    '10.0.0.0/8',
    '172.16.0.0/12',
    '192.168.0.0/16',
    '100.64.0.0/10',
    '169.254.0.0/16',
    '::1/128',
    'fc00::/7',
    'fe80::/10',
  ],
};

/**
 * 构建 DNS 与 hosts：兼容节点私有 DNS、fake-ip-filter 与订阅 hosts
 */
function buildDnsAndHostsConfig(config, dnsPolicies) {
  const minimalModeEnabled = ruleOptionsEnable.极简国内外分流模式;

  const nodeDns = config['x-node-dns'] || deriveNodeDnsFallback(config);
  const proxyServerPolicy = nodeDns['proxy-server-nameserver-policy'] || {};

  const nameserverPolicy = { '*': 'system', 'rule-set:private': 'system' }; // [来源标记：移除 douyin 规则与专用 DNS 来自 AIsouler/MyClash b4311ed，非 Bettbox 上游内置脚本]
  for (const [provider, servers] of dnsPolicies) nameserverPolicy[`rule-set:${provider}`] ??= servers;
  nameserverPolicy[`rule-set:${directDnsRuleProviders.join(',')}`] = 'system'; // [自定义：CN 直连使用 system，非 Bettbox 上游内置脚本]

  const dns = {
    enable: true,
    ipv6: true,
    'cache-algorithm': 'arc',
    'default-nameserver': defaultDNS,
    'enhanced-mode': 'fake-ip',
    'fake-ip-filter': [
      '*',
      ...directDnsRuleProviders.map((provider) => `rule-set:${provider}`),
      'rule-set:private',
      'rule-set:fakeip_filter',
      'rule-set:connectcheck',
      ...(minimalModeEnabled ? [] : ruleOptionsEnable.FCM ? ['rule-set:googlefcm'] : []),
      ...(nodeDns['fake-ip-filter'] || []),
    ],
    'fake-ip-range': '198.18.0.1/15',
    'fake-ip-range6': '2001:2::1/48',
    nameserver: policyDNS('默认代理'),
    'nameserver-policy': nameserverPolicy,
    'proxy-server-nameserver': chinaDNS,
    'direct-nameserver': ['system'], // [自定义：CN 直连使用 system，非 Bettbox 上游内置脚本]
    'direct-nameserver-follow-policy': true,
    ...(Object.keys(proxyServerPolicy).length > 0 && {
      'proxy-server-nameserver-policy': proxyServerPolicy,
    }),
  };

  return { dns, hosts: { ...nodeDns.hosts, ...presetHosts } };
}

/**
 * 主入口：覆写订阅配置，生成新的完整 Mihomo 配置
 */
function main(config) {
  const filteredProxies = filterAndNormalizeProxies(config);
  const generatedRegionGroups = ruleOptionsEnable.极简国内外分流模式 ? [] : buildRegionGroups(filteredProxies);
  const smartGroups = ruleOptionsEnable.极简国内外分流模式 ? [] : buildSmartGroups(filteredProxies);
  const { orderedGroups, functionalRules, functionalIpRules, priorityRules, dnsPolicies, finalRuleProviders } =
    buildFunctionalGroups(filteredProxies, generatedRegionGroups, smartGroups);
  const { dns, hosts } = buildDnsAndHostsConfig(config, dnsPolicies);

  return {
    dns,
    hosts,
    sniffer: snifferConfig,
    profile: {
      'store-selected': true,
      'store-fake-ip': true,
    },
    ntp: {
      enable: true,
      'write-to-system': false,
      server: ntpServer,
      port: 123,
      interval: 360,
    },
    proxies: [...filteredProxies, ...directProxies],
    'proxy-groups': orderedGroups,
    'rule-providers': finalRuleProviders,
    rules: [
      ...prefixRules,
      ...priorityRules,
      ...functionalRules,
      'RULE-SET,proxy-gfw,默认代理',
      ...functionalIpRules,
      'MATCH,默认代理',
      'NETWORK,UDP,REJECT',
    ],
  };
}
