"use strict";
const $ = (id) => document.getElementById(id);
async function start() {
  const clones = await TrafficEvidence.load(null);
  if (!clones) throw Error("Clone archive unavailable");
  const data = await TrafficEvidence.loadDashboard();
  $("status").hidden = true;
  TrafficEvidence.bind();
  $("verify-button").disabled = false;
  const nf = new Intl.NumberFormat("en-US"),
    fmt = (n) => (Number.isFinite(n) ? nf.format(n) : "—");
  function esc(s) {
    return String(s).replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
  }
  const projects = data.projects,
    dates = data.dates,
    labels = {
      clones: "克隆",
      views: "访问",
      ...(projects.some((p) => p.stars) ? { stars: "新增 Star" } : {}),
    },
    uniqueLabels = { clones: "独立克隆者", views: "独立访客" };
  const axes = new Map();
  function axisFrom(since, length) {
    const key = since + ":" + length;
    if (!axes.has(key)) {
      const start = Date.parse(since + "T00:00:00Z");
      axes.set(
        key,
        Array.from({ length }, (_, i) =>
          new Date(start + i * 86400000).toISOString().slice(0, 10),
        ),
      );
    }
    return axes.get(key);
  }
  // One shape for every daily metric: clones and views share the edition's dates, stars carry their own.
  function track(p, kind) {
    const m = p[kind];
    if (!m) return { series: [], axis: [] };
    return {
      ...m,
      axis: kind === "stars" ? axisFrom(m.since, m.series.length) : dates,
    };
  }
  let selected,
    metric = "clones",
    period = "14",
    rankMetric = "clones";
  $("updated").dateTime = data.updated;
  $("updated").textContent =
    new Intl.DateTimeFormat("zh-CN", {
      timeZone: "Asia/Hong_Kong",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(new Date(data.updated)) + " 香港时间采集";
  function pick(id) {
    const next = projects.find((p) => p.id === Number(id));
    if (next) location.hash = projectHash(next, metric);
  }
  function projectHash(p, kind) {
    return (
      "#project=" +
      encodeURIComponent(p.name) +
      (kind !== "clones" ? "&metric=" + kind : "")
    );
  }
  function dayBounds(series) {
    return {
      first: series.findIndex(Number.isFinite),
      last: series.findLastIndex(Number.isFinite),
    };
  }
  function sparkline(series, length = 14) {
    const counts = series.slice(-length);
    const peak = Math.max(1, ...counts.filter(Number.isFinite));
    let path = "",
      dots = "";
    counts.forEach((n, i) => {
      if (!Number.isFinite(n)) return;
      const x = (2 + (112 * i) / Math.max(1, counts.length - 1)).toFixed(1);
      const y = (24 - (21 * n) / peak).toFixed(1);
      path += (Number.isFinite(counts[i - 1]) ? "L" : "M") + x + " " + y;
      if (!Number.isFinite(counts[i + 1]))
        dots += '<circle cx="' + x + '" cy="' + y + '" r="1.7"/>';
    });
    return (
      '<svg class="rank-trend" viewBox="0 0 116 28" aria-hidden="true"><path d="' +
      path +
      '"/>' +
      dots +
      "</svg>"
    );
  }
  function rankStat(label, value, date, suffix = "") {
    const when = date
      ? '<time datetime="' + esc(date) + '">' + esc(date) + suffix + "</time>"
      : "";
    return (
      '<span class="rank-stat"><small>' +
      label +
      "</small><b>" +
      fmt(value) +
      "</b>" +
      when +
      "</span>"
    );
  }
  function renderRanks() {
    buttons("rank-metric", Object.entries(labels), rankMetric, (kind) => {
      rankMetric = kind;
      renderRanks();
      TrafficEvidence.showProject(null, rankMetric);
    });
    const ordered = [...projects].sort(
      (a, b) =>
        (b[rankMetric]?.window ?? -1) - (a[rankMetric]?.window ?? -1) ||
        a.name.localeCompare(b.name),
    );
    const query = $("rank-search").value.trim().toLowerCase();
    const rows = [];
    for (const [index, p] of ordered.entries()) {
      if (!p.name.toLowerCase().includes(query)) continue;
      const m = track(p, rankMetric),
        series = m.series,
        axis = m.axis;
      const { first, last } = dayBounds(series);
      const total =
        rankMetric === "stars"
          ? rankStat("Star 总数", m.total)
          : rankStat("归档累计", m.observedTotal, axis[first], " 起");
      rows.push(
        '<li><a class="rank-row" href="' +
          projectHash(p, rankMetric) +
          '">' +
          '<span class="rank-project"><span class="rank-no">' +
          (index + 1) +
          "</span><strong>" +
          esc(p.name) +
          "</strong></span>" +
          sparkline(series) +
          total +
          rankStat("近 14 天", m.window) +
          rankStat("最近单日", series[last], axis[last]) +
          "</a></li>",
      );
    }
    $("rank-scope").textContent =
      (query ? rows.length + " / " : "") +
      projects.length +
      " 个公开仓库 · 按近 14 天" +
      labels[rankMetric] +
      "量排序 · UTC";
    $("rank-col-total").textContent =
      rankMetric === "stars" ? "Star 总数" : "归档累计";
    $("rank-list").innerHTML = rows.join("");
    $("rank-empty").hidden = rows.length !== 0;
  }
  $("rank-search").oninput = renderRanks;
  function list() {
    const key = $("sort").value,
      q = $("search").value.trim().toLowerCase(),
      value = (p) => (key === "stars" ? p.repository?.stars : p[key]?.window);
    const all = [...projects].sort(
      (a, b) =>
        (key === "name" ? 0 : (value(b) ?? -1) - (value(a) ?? -1)) ||
        a.name.localeCompare(b.name),
    );
    const matched = all.filter((p) => p.name.toLowerCase().includes(q));
    $("count").textContent = q
      ? matched.length + " / " + all.length
      : all.length + " 个";
    $("repos").innerHTML =
      matched
        .map(
          (p) =>
            '<button class="repo" data-id="' +
            p.id +
            '" aria-current="' +
            (p.id === selected.id) +
            '">' +
            esc(p.name) +
            "</button>",
        )
        .join("") || '<p class="empty">没有匹配的仓库</p>';
    $("mobile").innerHTML = all
      .map(
        (p) =>
          '<option value="' +
          p.id +
          '" ' +
          (selected.id === p.id ? "selected" : "") +
          ">" +
          esc(p.name) +
          "</option>",
      )
      .join("");
  }
  $("repos").onclick = (e) => {
    const b = e.target.closest("[data-id]");
    if (b) {
      pick(b.dataset.id);
    }
  };
  $("mobile").onchange = (e) => pick(e.target.value);
  $("search").oninput = list;
  $("sort").onchange = list;
  function buttons(id, map, active, fn) {
    const el = $(id);
    if (!el.childElementCount)
      for (const [k, label] of map) {
        const b = document.createElement("button");
        b.textContent = label;
        b.dataset.key = k;
        b.onclick = () => fn(k);
        el.append(b);
      }
    for (const b of el.children)
      b.setAttribute("aria-pressed", String(b.dataset.key === active));
  }
  function chart(vals, axis) {
    const ix = period === "14" ? Math.max(0, axis.length - 14) : 0,
      dx = axis.slice(ix),
      v = vals.slice(ix);
    const w = Math.max(
        280,
        Math.round($("chart").getBoundingClientRect().width),
      ),
      h = w < 500 ? 142 : 178,
      l = w < 500 ? 38 : 50,
      r = 12,
      t = 15,
      b = 27,
      max = Math.max(1, ...v.filter(Number.isFinite)),
      x = (i) => l + ((w - l - r) * i) / Math.max(1, v.length - 1),
      y = (n) => h - b - ((h - b - t) * n) / max;
    let path = "",
      points = "",
      prev = false;
    v.forEach((n, i) => {
      if (Number.isFinite(n)) {
        path +=
          (prev ? "L" : "M") + x(i).toFixed(2) + " " + y(n).toFixed(2) + " ";
        if (v.length <= 120)
          points +=
          '<circle cx="' +
          x(i) +
          '" cy="' +
          y(n) +
          '" r="2.6" fill="#486137"/>';
        prev = true;
      } else prev = false;
    });
    const ax = (n) =>
      n >= 10000 ? (n / 1000).toFixed(n % 1000 ? 1 : 0) + "k" : fmt(n);
    const grid = [0, 0.5, 1]
      .map(
        (f) =>
          '<line class="grid" x1="' +
          l +
          '" x2="' +
          (w - r) +
          '" y1="' +
          y(max * f) +
          '" y2="' +
          y(max * f) +
          '"/><text class="axis" x="' +
          (l - 7) +
          '" y="' +
          (y(max * f) + 4) +
          '" text-anchor="end">' +
          ax(Math.round(max * f)) +
          "</text>",
      )
      .join("");
    const ticks = [
      ...new Set([0, Math.floor((dx.length - 1) / 2), dx.length - 1]),
    ]
      .map(
        (i) =>
          '<text class="axis" x="' +
          x(i) +
          '" y="' +
          (h - 4) +
          '" text-anchor="' +
          (i === 0 ? "start" : i === dx.length - 1 ? "end" : "middle") +
          '">' +
          dx[i].slice(5) +
          "</text>",
      )
      .join("");
    $("chart").innerHTML =
      '<svg tabindex="0" role="img" aria-label="逐日' +
      labels[metric] +
      '量。使用左右方向键查看每日数值。" viewBox="0 0 ' +
      w +
      " " +
      h +
      '">' +
      grid +
      ticks +
      '<path d="' +
      path +
      '" stroke="#486137" fill="none" stroke-width="2.3" vector-effect="non-scaling-stroke"/>' +
      points +
      '<line id="cursor" y1="' +
      t +
      '" y2="' +
      (h - b) +
      '" stroke="#777" stroke-dasharray="3 3" visibility="hidden"/></svg>';
    const svg = $("chart").firstElementChild;
    let pos = dx.length - 1;
    function show(i) {
      pos = Math.max(0, Math.min(dx.length - 1, i));
      $("tip").textContent =
        dx[pos] + " · " + (v[pos] == null ? "暂无记录" : fmt(v[pos]));
      $("cursor").setAttribute("visibility", "visible");
      $("cursor").setAttribute("x1", x(pos));
      $("cursor").setAttribute("x2", x(pos));
    }
    function clear() {
      $("tip").textContent = "";
      $("cursor").setAttribute("visibility", "hidden");
    }
    clear();
    svg.onpointermove = (e) => {
      const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(
        svg.getScreenCTM().inverse(),
      );
      show(Math.round(((p.x - l) / (w - l - r)) * (dx.length - 1)));
    };
    svg.onpointerleave = clear;
    svg.onfocus = () => show(pos);
    svg.onblur = clear;
    svg.onkeydown = (e) => {
      if (["ArrowLeft", "ArrowRight"].includes(e.key)) {
        e.preventDefault();
        show(pos + (e.key === "ArrowLeft" ? -1 : 1));
      }
    };
  }
  const rowHtml = (label, html) =>
      '<div class="row"><span>' + esc(label) + "</span><b>" + html + "</b></div>",
    // Fields an older edition does not carry are left out rather than shown as gaps.
    row = (label, n) => (n === undefined ? "" : rowHtml(label, fmt(n))),
    rowText = (label, s) =>
      s === undefined ? "" : rowHtml(label, s === null || s === "" ? "—" : esc(s)),
    day = (iso) => (iso ? iso.slice(0, 10) : iso),
    box = (title, body, wide = false) =>
      '<section class="box' +
      (wide ? " wide" : "") +
      '"><h2>' +
      esc(title) +
      "</h2>" +
      body +
      "</section>";
  function render() {
    const p = selected,
      f = p.repository || {},
      m = track(p, metric),
      v = m.series;
    TrafficEvidence.showProject(p.name, metric);
    $("title").textContent = p.name;
    $("source").href = "https://github.com/HKUDS/" + encodeURIComponent(p.name);
    buttons("metric", Object.entries(labels), metric, (k) => {
      metric = k;
      history.replaceState(null, "", projectHash(selected, metric));
      render();
    });
    buttons(
      "period",
      [
        ["14", "近 14 天"],
        ["all", "全部日期"],
      ],
      period,
      (k) => {
        period = k;
        render();
      },
    );
    const { first, last: valid } = dayBounds(v);
    const latest = [
      "最近有记录日",
      valid >= 0 ? v[valid] : null,
      valid >= 0 ? m.axis[valid] : "暂无记录",
    ];
    const nums =
      metric === "stars"
        ? [
            ["Star 总数", m.total, "GitHub 当前计数"],
            ["近 14 天新增", m.window, "按加星时间统计"],
            [
              "有时间记录的 Star",
              m.observedTotal,
              first >= 0 ? "自 " + m.axis[first] : "暂无记录",
            ],
            latest,
          ]
        : [
            [
              "归档累计",
              m.observedTotal,
              first >= 0 ? "自 " + m.axis[first] : "暂无记录",
            ],
            ["近 14 天", m.window, "GitHub 滚动窗口"],
            ...(m.uniques === undefined
              ? []
              : [["近 14 天" + uniqueLabels[metric], m.uniques, "GitHub 去重人数"]]),
            latest,
          ];
    $("numbers").innerHTML = nums
      .map(
        ([label, n, sub]) =>
          '<div class="num"><small>' +
          label +
          '</small><div class="number">' +
          fmt(n) +
          "</div><small>" +
          sub +
          "</small></div>",
      )
      .join("");
    $("trend").textContent = "每日" + labels[metric] + "量";
    chart(v, m.axis);
    $("foot").textContent =
      metric !== "stars"
        ? "日期按 UTC 统计。空缺表示当天没有归档数值。"
        : "按每个 Star 的加星时间逐日统计（UTC），取消的 Star 不计入。" +
          (m.complete === null ? " 该项目没有历史回填，只统计采集开始后的最近 14 天。" : "") +
          (m.gap
            ? " " + day(m.gap.after) + " 至 " + day(m.gap.before) +
              " 之间超出 GitHub 分页上限，该段计数缺失。"
            : "") +
          (m.unlisted ? " 另有 " + fmt(m.unlisted) + " 个 Star 来自不公开的账号，无时间记录。" : "");
    const ranking = (items, key) =>
      items == null
        ? "<small>本次未取得数据</small>"
        : items.length
          ? '<div class="row head"><span></span><b>次数' +
            (items[0].uniques === undefined ? "" : "<small>人数</small>") +
            "</b></div>" +
            items
              .slice(0, 10)
              .map((it) =>
                rowHtml(
                  it[key],
                  fmt(it.count) +
                    (it.uniques === undefined
                      ? ""
                      : "<small>" + fmt(it.uniques) + "</small>"),
                ),
              )
              .join("")
          : "<small>窗口内没有记录</small>";
    const packs = Object.entries(p.packages || {})
      .map(([name, pkg]) => {
        const values = [
          ["近 1 天", pkg.lastDay],
          ["近 7 天", pkg.lastWeek],
          ["近 30 天", pkg.lastMonth],
          ["累计拉取", pkg.pulls],
          ["平台下载", pkg.stats?.downloads],
          ["平台安装", pkg.stats?.installs],
          ["平台 Stars", pkg.stats?.stars],
          ["版本数", pkg.stats?.versions],
          ["评论数", pkg.stats?.comments],
          ["Docker Stars", pkg.stars],
          ["已归档下载", pkg.observedTotal],
        ].filter(([, n]) => Number.isFinite(n));
        const trend = pkg.daily
          ? '<div class="pkg-trend">' +
            sparkline(pkg.daily.series.slice(-30), 30) +
            "<small>近 30 天逐日下载 · 记录自 " +
            esc(pkg.daily.since) +
            "</small></div>"
          : "";
        return (
          '<div><div class="pkg">' +
          esc(name) +
          "</div>" +
          trend +
          values.map((a) => row(...a)).join("") +
          "</div>"
        );
      })
      .join("");
    const releases = f.releases
      ? box(
          "Release · " + fmt(f.releases.length) + " 个",
          f.releases.length
            ? '<div class="releases">' +
                f.releases
                  .map(
                    (r, i) =>
                      (i === 10 ? "<details><summary>其余 " + (f.releases.length - 10) + " 个</summary>" : "") +
                      '<div class="release"><div class="row"><span><strong>' +
                      esc(r.tag) +
                      "</strong>" +
                      (r.prerelease ? ' <em>预发布</em>' : "") +
                      "</span><b>" +
                      esc(day(r.publishedAt) || "未发布") +
                      "</b></div>" +
                      (r.assets.length
                        ? r.assets.map((a) => row(a.name, a.downloads)).join("")
                        : "<small>没有附件</small>") +
                      "</div>",
                  )
                  .join("") +
                (f.releases.length > 10 ? "</details>" : "") +
                "</div>"
            : "<small>没有 Release</small>",
          true,
        )
      : "";
    const sizeMb =
      f.diskUsageKb == null ? f.diskUsageKb : (f.diskUsageKb / 1024).toFixed(1) + " MB";
    $("facts").innerHTML =
      box(
        "仓库概况",
        row("Stars", f.stars) +
          row("Forks", f.forks) +
          row("Watchers", f.watchers) +
          row("贡献者", p.contributors) +
          row("可 @ 的用户", f.mentionableUsers) +
          rowText("主要语言", f.language) +
          rowText("License", f.license) +
          rowText("仓库大小", sizeMb) +
          rowText("创建", day(f.createdAt)) +
          rowText("最近推送", day(f.pushedAt)) +
          (f.archived ? rowText("状态", "已归档") : "") +
          (f.homepage
            ? rowHtml(
                "主页",
                '<a href="' + esc(f.homepage) + '" target="_blank" rel="noopener">' +
                  esc(f.homepage.replace(/^https?:\/\//, "").replace(/\/$/, "")) +
                  "</a>",
              )
            : "") +
          (f.topics?.length
            ? '<div class="topics">' +
              f.topics.map((t) => "<span>" + esc(t) + "</span>").join("") +
              "</div>"
            : ""),
      ) +
      box(
        "开发活动",
        row("进行中的 Issue", f.openIssues) +
          row("已关闭 Issue", f.closedIssues) +
          row("进行中的 PR", f.openPullRequests) +
          row("已合并 PR", f.mergedPullRequests) +
          row("未合并关闭 PR", f.closedPullRequests) +
          row("Discussions", f.discussions) +
          row("默认分支提交", f.commits) +
          row("Release 数", f.releaseCount) +
          row("Release 附件下载", f.releaseAssetDownloads),
      ) +
      releases +
      box(
        "包下载",
        packs
          ? '<div class="package-list">' + packs + "</div>"
          : "<small>本次没有可展示的包下载记录</small>",
        true,
      ) +
      box("来源网站 · 近 14 天", ranking(p.referrers, "referrer")) +
      box("热门页面分类 · 近 14 天", ranking(p.paths, "path"));
  }
  let chartWidth = 0;
  new ResizeObserver((entries) => {
    const w = Math.round(entries[0].contentRect.width);
    if (w > 0 && w !== chartWidth) {
      chartWidth = w;
      const m = track(selected, metric);
      chart(m.series, m.axis);
    }
  }).observe($("chart"));
  let returnToRank = null;
  $("rank-list").addEventListener("click", (e) => {
    const link = e.target.closest("a");
    if (link) returnToRank = link.getAttribute("href");
  });
  function route(event) {
    const params = new URLSearchParams(location.hash.slice(1));
    const project = projects.find((p) => p.name === params.get("project"));
    $("leaderboard").hidden = Boolean(project);
    $("layout").hidden = !project;
    $("project-proof-links").hidden = !project;
    if (project) {
      selected = project;
      metric = labels[params.get("metric")] ? params.get("metric") : "clones";
      list();
      render();
      if (event) $("title").focus();
    } else {
      renderRanks();
      TrafficEvidence.showProject(null, rankMetric);
      if (event) {
        const previous =
          returnToRank &&
          $("rank-list").querySelector(
            'a[href="' + CSS.escape(returnToRank) + '"]',
          );
        (previous || $("rank-title")).focus();
      }
    }
  }
  window.addEventListener("hashchange", route);
  route();
}
start().catch(() => {
  const state = $("status");
  state.textContent = "暂时无法核验最新统计。";
  state.hidden = false;
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = "重新加载";
  b.onclick = () => location.reload();
  state.append(" ", b);
});
