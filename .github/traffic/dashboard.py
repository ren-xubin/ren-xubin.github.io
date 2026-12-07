"""Project private collection output onto the display fields of a public clone edition."""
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


def public_path(raw, name):
    root = "/HKUDS/" + name
    path = raw.split("?", 1)[0].split("#", 1)[0].rstrip("/")
    if path == root:
        return root
    section = path[len(root)+1:].split("/", 1)[0] if path.startswith(root + "/") else ""
    return root + "/" + section if section in SECTIONS else "其他页面"


def traffic(row, dates):
    if row is None:
        return None
    series = [number(v) for v in row["series"]]
    if len(series) != len(dates):
        raise ValueError("Invalid daily axis")
    return dict(window=number(row["window"]), observedTotal=number(row["observedTotal"]), series=series)


def publish_dashboard(private_file, public_file, clones):
    metrics = json.loads(private_file.read_bytes())
    if (metrics["schema"], metrics["metric"], metrics["org"], metrics["updated"]) != (
            2, "github.repository.metrics", "HKUDS", clones["updated"]):
        raise ValueError("Unexpected dashboard edition")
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
        facts = row["repository"]
        projects.append(dict(id=original["id"], name=name, clones=counts, views=traffic(row["views"], dates),
                             contributors=number(row["contributors"]), packages=packages,
                             repository={k: number(facts.get(k)) for k in FACTS} if facts else None,
                             referrers=ranked(row["referrers"], "referrer", lambda s: s if s in PUBLIC_REFERRERS else "其他来源"),
                             paths=ranked(row["paths"], "path", lambda s: public_path(s, name))))
    if clone_rows:
        raise ValueError("Missing repositories")
    public = dict(schema=1, org="HKUDS", updated=clones["updated"], dates=dates, projects=projects)
    raw = (json.dumps(public, separators=(",", ":"), ensure_ascii=False) + "\n").encode()
    public_file.parent.mkdir(parents=True, exist_ok=True)
    if public_file.exists():
        if public_file.read_bytes() != raw:
            raise ValueError("Dashboard edition changed")
    else:
        public_file.write_bytes(raw)
    return hashlib.sha256(raw).hexdigest()
