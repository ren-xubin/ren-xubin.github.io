"""Project private collection output onto the display fields of a public clone edition.

Metrics schema 2 produce dashboard schema 1 byte for byte. Metrics schema 3 produce dashboard schema 2,
which adds unique counts, daily star history, package daily series, release details and the remaining
repository fields. Referrers outside the known public list and pages outside the repository sections
stay merged in both.
"""
import hashlib
import json
import re
from collections import Counter

PUBLIC_REFERRERS = set("""
Baidu Bing DuckDuckGo Google Yahoo aclanthology.org arxiv.org chatgpt.com claude.ai github.com
gist.github.com hkuds.github.io huggingface.co linkedin.com lnkd.in news.ycombinator.com
reddit.com t.co youtube.com perplexity.ai neurips.cc dl.acm.org overleaf.com search.brave.com
instagram.com doubao.com deeptutor.info lightrag.github.io nanobot.wiki vibetrading.wiki
""".split())
SECTIONS = {"blob", "tree", "issues", "pull", "pulls", "discussions", "releases", "wiki", "actions",
            "commits", "compare", "graphs", "tags", "branches", "forks", "stargazers", "projects"}
FACTS = ("stars", "forks", "watchers", "openIssues", "openPullRequests", "mergedPullRequests",
         "commits", "releaseAssetDownloads")
COUNTS = FACTS + ("closedIssues", "closedPullRequests", "discussions", "mentionableUsers", "releaseCount",
                  "diskUsageKb")
STAT_KEYS = ("downloads", "installs", "stars", "versions", "comments")
DAY = re.compile(r"\d{4}-\d\d-\d\d")
TIME = re.compile(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ")


def number(n):
    if n is not None and (type(n) is not int or n < 0):
        raise ValueError("Invalid metric count")
    return n


def ranked(items, field, label):
    if items is None:
        return None
    groups = Counter()
    for item in items:
        groups[label(item[field])] += number(item["count"])
    return [{field: key, "count": n} for key, n in groups.most_common()]


def text(s, pattern=None, limit=200):
    if s is None:
        return None
    if type(s) is not str or len(s) > limit or (pattern and not pattern.fullmatch(s)):
        raise ValueError("Invalid metric text")
    return s


def ranked_detail(items, field, label):
    """Top lists with unique counts; a merged group has no single unique count."""
    if items is None:
        return None
    groups = {}
    for item in items:
        key = label(item[field])
        count, uniques = number(item["count"]), number(item.get("uniques"))
        if key in groups:
            groups[key] = (groups[key][0] + count, None)
        else:
            groups[key] = (count, uniques)
    ordered = sorted(groups.items(), key=lambda kv: -kv[1][0])
    return [{field: key, "count": n, "uniques": u} for key, (n, u) in ordered]


def history(row):
    if row is None or row.get("since") is None:
        return None
    text(row["since"], DAY)
    return dict(since=row["since"], series=[number(v) for v in row["series"]])


def repository(facts):
    if not facts:
        return None
    homepage = text(facts.get("homepage"), limit=300)
    if homepage and not re.match(r"https?://", homepage):
        homepage = None
    releases = [dict(tag=text(r["tag"]), publishedAt=text(r["publishedAt"], TIME), prerelease=r["prerelease"] is True,
                     assets=[dict(name=text(a["name"]), downloads=number(a["downloads"])) for a in r["assets"]])
                for r in facts["releases"]]
    return dict({k: number(facts.get(k)) for k in COUNTS},
                language=text(facts.get("language"), limit=60), license=text(facts.get("license"), limit=60),
                topics=[text(t, limit=60) for t in facts.get("topics") or []], homepage=homepage,
                archived=facts.get("archived") is True, createdAt=text(facts.get("createdAt"), TIME),
                pushedAt=text(facts.get("pushedAt"), TIME), releases=releases)


def stars(row):
    if row is None:
        return None
    gap = row.get("gap")
    return dict(total=number(row["total"]), window=number(row["window"]), observedTotal=number(row["observedTotal"]),
                complete=row["complete"] if type(row["complete"]) is bool else None,
                unlisted=number(row.get("unlisted")),
                gap=dict(after=text(gap["after"], TIME), before=text(gap["before"], TIME)) if gap else None,
                **(history(row) or dict(since=None, series=[])))


def public_path(raw, name):
    root = "/HKUDS/" + name
    path = raw.split("?", 1)[0].split("#", 1)[0].rstrip("/")
    if path == root:
        return root
    section = path[len(root)+1:].split("/", 1)[0] if path.startswith(root + "/") else ""
    return root + "/" + section if section in SECTIONS else "其他页面"


def traffic(row, dates, uniques=False):
    if row is None:
        return None
    series = [number(v) for v in row["series"]]
    if len(series) != len(dates):
        raise ValueError("Invalid daily axis")
    if uniques:
        return dict(window=number(row["window"]), uniques=number(row.get("uniques")),
                    observedTotal=number(row["observedTotal"]), series=series)
    return dict(window=number(row["window"]), observedTotal=number(row["observedTotal"]), series=series)


def publish_dashboard(private_file, public_file, clones):
    metrics = json.loads(private_file.read_bytes())
    if metrics["schema"] not in (2, 3) or (metrics["metric"], metrics["org"], metrics["updated"]) != (
            "github.repository.metrics", "HKUDS", clones["updated"]):
        raise ValueError("Unexpected dashboard edition")
    full = metrics["schema"] == 3
    dates = metrics["dates"]
    if not dates or dates != sorted(set(dates)) or not all(re.fullmatch(r"\d{4}-\d\d-\d\d", d) for d in dates):
        raise ValueError("Invalid dashboard dates")
    clone_rows = {r["id"]: r for r in clones["projects"]}
    projects = []
    for row in metrics["projects"]:
        name = row["name"]
        original = clone_rows.pop(row["id"])
        if name != original["name"] or not re.fullmatch(r"[a-zA-Z0-9_.-]{1,100}", name):
            raise ValueError("Invalid repository identity")
        counts = traffic(row["clones"], dates)
        if (counts or {}).get("observedTotal") != original["total"] or (counts or {}).get("window") != original["window"]:
            raise ValueError("Clone counters disagree")
        if counts:
            recorded = {d: n for d, n in zip(dates, counts["series"]) if n is not None}
            original_days = {d: n for d, n in zip(clones["dates"], original["series"]) if n is not None}
            if recorded != original_days:
                raise ValueError("Clone series disagree")
        packages = {}
        for key, pack in row["packages"].items():
            if not re.fullmatch(r"(?:pypi|npm|dockerhub|clawhub):[@A-Za-z0-9_./-]{1,215}", key):
                raise ValueError("Invalid package identifier")
            packages[key] = {k: number(pack.get(k)) for k in ("lastDay", "lastWeek", "lastMonth", "pulls", "observedTotal")}
            packages[key]["stats"] = {"downloads": number((pack.get("stats") or {}).get("downloads"))}
            if full:
                packages[key]["stats"] = {k: number((pack.get("stats") or {}).get(k)) for k in STAT_KEYS}
                packages[key].update(stars=number(pack.get("stars")), observedSince=text(pack.get("observedSince"), DAY),
                                     daily=history(pack.get("daily")))
        facts = row["repository"]
        referrer = lambda s: s if s in PUBLIC_REFERRERS else "其他来源"
        path = lambda s: public_path(s, name)
        if not full:
            projects.append(dict(id=original["id"], name=name, clones=counts, views=traffic(row["views"], dates),
                                 contributors=number(row["contributors"]), packages=packages,
                                 repository={k: number(facts.get(k)) for k in FACTS} if facts else None,
                                 referrers=ranked(row["referrers"], "referrer", referrer),
                                 paths=ranked(row["paths"], "path", path)))
            continue
        if counts:
            counts["uniques"] = number(row["clones"].get("uniques"))
        projects.append(dict(id=original["id"], name=name, clones=counts, views=traffic(row["views"], dates, True),
                             stars=stars(row.get("stars")), contributors=number(row["contributors"]),
                             packages=packages, repository=repository(facts),
                             referrers=ranked_detail(row["referrers"], "referrer", referrer),
                             paths=ranked_detail(row["paths"], "path", path)))
    if clone_rows:
        raise ValueError("Missing repositories")
    public = dict(schema=2 if full else 1, org="HKUDS", updated=clones["updated"], dates=dates, projects=projects)
    raw = (json.dumps(public, separators=(",", ":"), ensure_ascii=False) + "\n").encode()
    public_file.parent.mkdir(parents=True, exist_ok=True)
    if public_file.exists():
        if public_file.read_bytes() != raw:
            raise ValueError("Dashboard edition changed")
    else:
        public_file.write_bytes(raw)
    return hashlib.sha256(raw).hexdigest()
