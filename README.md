# Bettbox 托管脚本（自定义版）

自动跟进 [appshubcc/Bettbox](https://github.com/appshubcc/Bettbox) 的内置托管脚本
[`assets/scripts/managed.js`](https://github.com/appshubcc/Bettbox/blob/main/assets/scripts/managed.js)，
并在每次上游更新后自动套用自定义修改。

## 订阅地址

```
https://raw.githubusercontent.com/frostmage1250/bettbox-managed-script/main/managed.js
```

## 工作方式

GitHub Actions 每 3 小时运行一次 [`scripts/sync.sh`](scripts/sync.sh)，也可以在 Actions 页面手动运行：

1. 抓取上游最新的 `managed.js`，与 `upstream/managed.js`（上次同步的原版）比较，没有变化就结束。
2. 有变化时做三方合并：把"上次的原版 → 自定义版"之间的差异套到最新原版上。
3. 自定义版的 `@version` 跟随最新上游版本号。
4. 通过 `node --check` 语法检查后提交。

## 修改自定义内容

直接编辑仓库里的 `managed.js` 并提交即可，以后的同步会自动保留这些修改。
不要改 `upstream/managed.js`，它是合并基准。

## 合并冲突

如果上游改动了你自定义过的同一处代码，同步会失败并保留旧版本，GitHub 会发邮件通知。
在 Actions 运行记录的摘要里能看到冲突位置。处理方法：

1. 手动把自定义修改应用到最新的上游脚本上，保存为 `managed.js`。
2. 把最新的上游原版保存为 `upstream/managed.js`。
3. 一起提交。

## 提前跟进 AIsouler/MyClash 变更日志（非 Bettbox 上游内置脚本）

以下改动**来源于 [AIsouler/MyClash](https://github.com/AIsouler/MyClash)**，并非来自 `appshubcc/Bettbox` 上游内置脚本。后续若 Bettbox 上游也同步了相同改动导致 `sync.sh` 冲突，直接保留上游对应改动并更新此表即可：

| 日期 | 改动内容 | 来源（AIsouler/MyClash） | 本仓库提交 | 涉及文件 |
| --- | --- | --- | --- | --- |
| 2026-12-24 | `urlTestBaseOption.tolerance` 从 `50` 调整为 `30` | `1fcac0a` | `3a87173` | `managed.js` |
| 2026-12-24 | 私有 DNS 兜底增强：拆分公共 DNS IP/关键字、严格 IPv4/IPv6 校验、全段回环地址（`127.0.0.0/8`、`::1`、`::ffff:127.0.0.0/104`、`localhost`）过滤与 `isCommonDns`、`#` 空前缀防护 | `3559d6a` / `15cc30b` / `18e2950` / `8194122` | `3a87173` | `managed.js`（`scripts/generate-mihomo.mjs` 直接复用） |
| 2026-12-24 | 移除 `douyin` 规则集与 `douyinDNS` 专用 DNS 策略 | `b4311ed` | `5770ce5` | `managed.js` |
| 2026-12-24 | `chinaDNS` 改为明文 UDP（`223.5.5.5`、`119.29.29.29`）；CN 直连 DNS（`nameserver-policy` 直连集与 `direct-nameserver`）改为 `system` | AIsouler/MyClash（`chinaDns`）+ 自定义 | 见本项对应提交 | `managed.js` |

## 本地生成 FlClash（v0.9.6+ / Concord）标准 YAML（`proxy-providers` 版）

彻底弃用 Sub-Store，直接在本机用单脚本生成面向 **FlClash（v0.9.6+ / Concord 内核）** 的标准 YAML：支持**独立更新各个机场并查看剩余流量**、自动合并各机场的**私有 DNS（`proxy-server-nameserver-policy`、`fake-ip-filter`）与 `hosts`**，并将吹雪移联优选组转为 Concord 原生 `type: smart` 智能组。

### 1. 准备机场清单（仅保存在本机，绝不入库）

在仓库目录之外创建 `C:\Users\<你的用户名>\.config\mihomo\airports.json`（格式参考 [`airports.example.json`](airports.example.json)）：

```json
[
  {
    "name": "机场A",
    "url": "https://example.com/api/v1/client/subscribe?token=你的token",
    "ua": "clash.meta"
  },
  {
    "name": "机场B",
    "url": "https://example2.com/api/v1/client/subscribe?token=你的token"
  }
]
```

> 可选字段：`interval`（更新间隔秒数，默认 `43200`）、`prefix`（节点名前缀，默认 `"[机场名] - "`）、`excludeFilter`（信息节点过滤正则，默认按 `managed.js` 动态生成）、`proxy`（拉取该订阅使用的策略组，默认 `DIRECT` 以避免配合 `empty-fallback: REJECT` 首次加载死锁）、`enabled`（设为 `false` 临时禁用）。

### 2. 运行生成

```powershell
.\generate.cmd
```

脚本会自动完成：
1. 拉取仓库最新 `managed.js`（加 `--local` 可直接使用本地版本）并复用其配置与私有 DNS 提取逻辑；
2. 并发拉取各机场原订阅，按机场隔离合并私有 DNS 与 `hosts` 写入 `x-node-dns`（不写死节点）；
3. 输出适配 FlClash（Concord）的标准配置到 `C:\Users\<你的用户名>\.config\mihomo\mihomo.yaml`（`智能-*` 转为原生 `type: smart`、保留 `default-selected`、测速地址统一为 HTTPS、注入非国内 QUIC 拦截规则、清理 `MATCH` 后死规则）。

> 提示：在 FlClash 中请保持「追加系统 DNS（`appendSystemDns`）」与「DNS 覆写」关闭，以免破坏脚本内置的分流 DNS 策略。

常用参数：
- `.\generate.cmd --local`：直接使用本地 `managed.js`
- `.\generate.cmd -a <路径> -o <输出路径>`：自定义输入/输出路径
- 如部分机场需走代理拉取，运行前设置环境变量 `HTTPS_PROXY=http://127.0.0.1:7890`（脚本已开启 `NODE_USE_ENV_PROXY=1`）

## 许可

上游项目以 GPL-3.0 发布，本仓库的修改版同样遵循 [GPL-3.0](LICENSE)。
