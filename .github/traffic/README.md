# 独立核验 HKUDS 克隆统计

从统计页点「验证数据」可以保存同一期的 snapshot.json、snapshot.json.ots 和 nanobot 来源凭证。图表读取通过 SHA-256 校验的快照。索引和所有历史文件在 [traffic-proof-data 分支](https://github.com/ren-xubin/ren-xubin.github.io/tree/traffic-proof-data)。采样时间、UTC 统计日和比特币区块时间分别记录。

## 比特币凭证

把同名的数据和凭证保存到同一个目录。打开 [OpenTimestamps](https://opentimestamps.org/) 选择凭证和数据，或用本地 Bitcoin Core 及 OpenTimestamps 客户端核验。

```sh
ots verify snapshot.json.ots
```

“等待确认”表示日历服务已收件。任务每小时尝试升级凭证。升级后，发布任务向 Blockstream 和 mempool.space 核对主网区块哈希，校验区块头哈希及时间戳计算得到的 Merkle 根，再显示区块高度。完全独立于这两个服务的复核可使用自己的 Bitcoin Core 节点。旧快照第一次提交时的区块时间可能晚于抓取日期。

快照内每个项目的 series 按 dates 排列，null 表示缺数据。累计值为已观测日期的克隆次数之和。近 14 天数值另与 windowDays 中 GitHub 当次返回的日期和计数核对。parentSha256 指向前一期数据文件的 SHA-256，可用于和自己保存的历史副本交叉验证。GitHub 统计对象是克隆次数。[GitHub 接口](https://docs.github.com/en/rest/metrics/traffic#get-repository-clones)

## nanobot 来源凭证

试点使用 Reclaim 独立见证服务。在证据中固定的请求是对 api.github.com 的 HKUDS/nanobot/traffic/clones 接口执行 GET，per=day。证明绑定完整的 14 天计数及每条 UTC 日期与次数。验证码、访问令牌、握手材料以及私钥均无需公开。使用的见证服务是 attestor.reclaimprotocol.org:444，页面固定了从该服务验证的签名地址 0x244897572368eadf65bfbc5aec98d8e5443a9072。信任前提包括 GitHub 和这个见证方。凭证覆盖采样当次的 API 窗口；历史累计的覆盖程度取决于实际保留的来源凭证。[Reclaim 客户端说明](https://github.com/reclaimprotocol/attestor-core/blob/main/docs/getting-started.md)

公众可以在本仓库的 `.github/traffic/js` 目录独立验证下载文件。核验会从签名的请求条件重新计算标识符，恢复签名者，逐项验证仓库路径、日期和计数。

```sh
npm ci --omit=dev --ignore-scripts
node verify-one.mjs /path/to/nanobot-source-proof.json
```

**运行顺序。** 每日采集任务导出仅含公开仓库统计的版本。来源试点单独运行，见证服务只需对 nanobot 的采样。站点每小时检索新版本，为每期的完整数据文件申请时间戳，发布凭证并升级未完成的回执。遇到网络故障会重试；可以用本页数据日期和获取时间判断新鲜度。

