# 独立核验 HKUDS 克隆统计

从统计页点「验证数据」可以保存同一期的 snapshot.json、snapshot.json.ots 和各项目的 Reclaim 来源签名（JSON）。图表读取通过 SHA-256 校验的快照。索引和所有历史文件在 [traffic-proof-data 分支](https://github.com/ren-xubin/ren-xubin.github.io/tree/traffic-proof-data)。采样时间、UTC 统计日和比特币区块时间分别记录。

## 比特币凭证

把同名的数据和凭证保存到同一个目录。打开 [OpenTimestamps](https://opentimestamps.org/) 选择凭证和数据，或用本地 Bitcoin Core 及 OpenTimestamps 客户端核验。

```sh
ots verify snapshot.json.ots
```

“等待确认”表示日历服务已收件。任务每小时尝试升级凭证。升级后，发布任务向 Blockstream 和 mempool.space 核对主网区块哈希，校验区块头哈希及时间戳计算得到的 Merkle 根，再显示区块高度。完全独立于这两个服务的复核可使用自己的 Bitcoin Core 节点。旧快照第一次提交时的区块时间可能晚于抓取日期。

快照内每个项目的 series 按 dates 排列，null 表示缺数据。累计值为已观测日期的克隆次数之和。近 14 天数值另与 windowDays 中 GitHub 当次返回的日期和计数核对。parentSha256 指向前一期数据文件的 SHA-256，可用于和自己保存的历史副本交叉验证。GitHub 统计对象是克隆次数。[GitHub 接口](https://docs.github.com/en/rest/metrics/traffic#get-repository-clones)

## 各公开项目的来源凭证

每份凭证固定了项目名及其 GitHub API 路径。见证方 Reclaim 核验对 api.github.com 的 /repos/HKUDS/{repository}/traffic/clones?per=day 请求。证明绑定完整的 14 天计数及每条 UTC 日期与次数。验证码、访问令牌、握手材料以及私钥均无需公开。使用的见证服务是 attestor.reclaimprotocol.org:444，页面固定了从该服务验证的签名地址 0x244897572368eadf65bfbc5aec98d8e5443a9072。信任前提包括 GitHub 和这个见证方。凭证覆盖采样当次的 API 窗口；历史累计的覆盖程度取决于实际保留的来源凭证。[Reclaim 客户端说明](https://github.com/reclaimprotocol/attestor-core/blob/main/docs/getting-started.md)

公众可以在本仓库的 `.github/traffic/js` 目录独立验证下载文件。核验会从签名的请求条件重新计算标识符，恢复签名者，逐项验证仓库路径、日期和计数。

```sh
npm ci --omit=dev --ignore-scripts
node verify-one.mjs /path/to/HKUDS-source-proofs.json
```

**运行顺序。** 每日采集任务导出仅含公开仓库统计的版本。随后，独立工作流逐个处理已授权的公开项目，每个采样客户端仅收到限本仓库的短期只读令牌。新增项目须获 GitHub App 安装授权。过往只有 nanobot 参与试点。展开项目可单独保存凭证。站点每小时检索新版本，为每期的完整数据文件申请时间戳，发布凭证并升级未完成的回执。遇到网络故障会重试；可以用本页数据日期和获取时间判断新鲜度。


## 项目统计页面

页面按同一次采集展示克隆、访问、仓库活动与包下载。公开版指标文件在 `dashboards/<date>/<run>/snapshot.json`，其 SHA-256 记录于同版克隆归档的索引项 `dashboardSha256`。网页读取后校验文件摘要。比特币时间戳对应克隆归档。来源网站仅展示已知公开来源，其余合并计数；热门页面按仓库路径类别汇总。

指标文件 schema 2 起另含：克隆与访问的 14 天去重人数、逐日新增 Star（`stars.since` 起逐日，近期来自 GitHub 的每日汇总，日界可能与 UTC 不同；历史回填按公开加星时间归入 UTC 日期；`gap` 标出超出 GitHub 分页上限的缺口，`unlisted` 是不公开账号的 Star 数）、各包的逐日下载 `daily`、每个 Release 的附件下载以及仓库其余公开字段。来源网站和热门页面给出前 10 名，单一条目带去重人数，合并后的条目人数为空。未覆盖的日期保留为空，项目缺少当期指标时图表显示「暂无记录」。不符合展示规则的仓库主页链接单独省略。schema 1 的旧指标文件保持原样。

切换到「克隆」或「访问」再点「验证数据」，即可下载该指标的全部签名或所选项目的单独凭证。访问量的签名绑定 GitHub 的 `traffic/views?per=day`，文件保存在 `witness-views/`。两类签名都能用同一个 `verify-one.mjs` 复核。
