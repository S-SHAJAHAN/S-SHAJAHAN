"""
Fills README.md with live data from the GitHub API.

Each auto section sits between two markers, for example
    <!-- AUTO:ABOUT:START --> ... <!-- AUTO:ABOUT:END -->
and is rewritten on every run. Everything outside the markers is left alone.

Runs inside GitHub Actions with only the Python standard library.
Environment: GITHUB_TOKEN (provided by Actions), GH_USER (defaults to the repo owner).
"""

import json
import os
import re
import sys
import urllib.parse
import urllib.request
from collections import Counter
from datetime import datetime, timezone

USER = os.environ.get("GH_USER") or os.environ.get("GITHUB_REPOSITORY_OWNER") or "S-SHAJAHAN"
TOKEN = os.environ.get("GITHUB_TOKEN", "")
README = os.environ.get("README_PATH", "README.md")
API = "https://api.github.com"

# Theme used by the generated cards (matches the rest of the README)
THEME = "theme=radical&hide_border=true&bg_color=0d1117&title_color=00f7ff&icon_color=ff6e96"

LANG_STYLE = {  # language -> (badge colour, simple-icons logo)
    "Python": ("3776AB", "python"), "Jupyter Notebook": ("F37626", "jupyter"),
    "JavaScript": ("F7DF1E", "javascript"), "TypeScript": ("3178C6", "typescript"),
    "Java": ("ED8B00", "openjdk"), "C": ("A8B9CC", "c"), "C++": ("00599C", "cplusplus"),
    "C#": ("512BD4", "dotnet"), "Go": ("00ADD8", "go"), "Rust": ("000000", "rust"),
    "PHP": ("777BB4", "php"), "Ruby": ("CC342D", "ruby"), "Kotlin": ("7F52FF", "kotlin"),
    "Swift": ("F05138", "swift"), "Dart": ("0175C2", "dart"), "HTML": ("E34F26", "html5"),
    "CSS": ("1572B6", "css3"), "SCSS": ("CC6699", "sass"), "Shell": ("4EAA25", "gnubash"),
    "Dockerfile": ("2496ED", "docker"), "Vue": ("4FC08D", "vuedotjs"),
    "Svelte": ("FF3E00", "svelte"), "R": ("276DC3", "r"), "MATLAB": ("0076A8", "mathworks"),
    "Solidity": ("363636", "solidity"), "Lua": ("2C2D72", "lua"),
}


def api(path):
    req = urllib.request.Request(API + path, headers={
        "Accept": "application/vnd.github+json",
        "User-Agent": "profile-readme-updater",
        **({"Authorization": f"Bearer {TOKEN}"} if TOKEN else {}),
    })
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)


def api_all(path):
    out, page = [], 1
    while True:
        sep = "&" if "?" in path else "?"
        batch = api(f"{path}{sep}per_page=100&page={page}")
        out.extend(batch)
        if len(batch) < 100:
            return out
        page += 1


def esc_badge(text):
    """Escape text for a shields.io static badge path segment."""
    return urllib.parse.quote(str(text).replace("-", "--").replace("_", "__"))


def esc_md(text):
    return str(text or "").replace("|", "\\|").replace("\n", " ").strip()


def badge(label, message, color, logo=None, link=None):
    url = f"https://img.shields.io/badge/{esc_badge(label)}-{esc_badge(message)}-{color}?style=for-the-badge&labelColor=0d1117"
    if logo:
        url += f"&logo={logo}&logoColor=white"
    img = f'<img src="{url}" alt="{label}" />'
    return f'<a href="{link}">{img}</a>' if link else img


# ---------------------------------------------------------------- sections

def section_header(u):
    name = u.get("name") or u["login"]
    desc = u.get("bio") or "Welcome to my GitHub profile"
    desc = re.sub(r"\s+", " ", desc).strip()
    if len(desc) > 70:  # cut at a whole word so the banner never shows half a word
        desc = desc[:70].rsplit(" ", 1)[0].rstrip(" |•,-")
    q = urllib.parse.quote
    return (
        '<p align="center">\n'
        f'  <img src="https://capsule-render.vercel.app/api?type=waving&color=0:0f2027,50:203a43,100:2c5364'
        f'&height=220&section=header&text={q("Hi, I am " + name)}&fontSize=50&fontColor=ffffff'
        f'&animation=fadeIn&fontAlignY=38&desc={q(desc)}&descAlignY=58&descSize=18" alt="header" />\n'
        '</p>'
    )


def section_about(u, repos, total_stars, top_langs):
    joined = datetime.strptime(u["created_at"], "%Y-%m-%dT%H:%M:%SZ")
    years = max(1, (datetime.utcnow() - joined).days // 365)
    rows = [
        ("👤 Name", u.get("name") or u["login"]),
        ("📝 Bio", u.get("bio")),
        ("📍 Location", u.get("location")),
        ("🏢 Company", u.get("company")),
        ("🌐 Website", f"[{u['blog']}]({u['blog'] if u['blog'].startswith('http') else 'https://' + u['blog']})" if u.get("blog") else None),
        ("🐦 X / Twitter", f"[@{u['twitter_username']}](https://x.com/{u['twitter_username']})" if u.get("twitter_username") else None),
        ("📫 Email", u.get("email")),
        ("💼 Open to work", "Yes ✅" if u.get("hireable") else None),
        ("🗓️ On GitHub since", f"{joined:%B %Y} ({years}+ yr)"),
        ("📦 Public repos", u.get("public_repos")),
        ("⭐ Stars earned", total_stars),
        ("👥 Followers / Following", f"{u.get('followers', 0)} / {u.get('following', 0)}"),
        ("💻 Top languages", ", ".join(top_langs[:5]) if top_langs else None),
    ]
    lines = ["| | |", "|---|---|"]
    lines += [f"| **{k}** | {esc_md(v) if not str(v).startswith('[') else v} |"
              for k, v in rows if v not in (None, "")]
    return "\n".join(lines)


def section_languages(lang_bytes):
    if not lang_bytes:
        return "_No language data yet — push some code!_"
    total = sum(lang_bytes.values())
    badges = []
    for lang, b in lang_bytes.most_common(12):
        color, logo = LANG_STYLE.get(lang, ("555555", None))
        badges.append(badge(lang, f"{b / total * 100:.1f}%", color, logo))
    return '<p align="center">\n  ' + "\n  ".join(badges) + "\n</p>"


def section_numbers(u, own, total_stars, total_forks, lang_bytes):
    top = lang_bytes.most_common(1)[0][0] if lang_bytes else "—"
    items = [
        badge("Repositories", u.get("public_repos", 0), "00f7ff", "github"),
        badge("Stars", total_stars, "ff6e96", "github"),
        badge("Forks", total_forks, "a277ff", "git"),
        badge("Followers", u.get("followers", 0), "00f7ff", "github"),
        badge("Top language", top, "ff6e96"),
        badge("Languages used", len(lang_bytes), "a277ff"),
    ]
    return '<p align="center">\n  ' + "\n  ".join(items) + "\n</p>"


def section_projects(own):
    ranked = sorted(own, key=lambda r: (r["stargazers_count"], r["forks_count"], r["pushed_at"] or ""), reverse=True)[:6]
    if not ranked:
        return "_No public repositories yet._"
    cards = [
        f'<a href="{r["html_url"]}"><img width="49%" src="https://github-readme-stats.vercel.app/api/pin/'
        f'?username={USER}&repo={urllib.parse.quote(r["name"])}&{THEME}&show_owner=false" alt="{r["name"]}" /></a>'
        for r in ranked
    ]
    return '<p align="center">\n  ' + "\n  ".join(cards) + "\n</p>"


def section_all_repos(own):
    if not own:
        return "_No public repositories yet._"
    lines = ["| Project | Description | Language | ⭐ | 🍴 | Updated | Live |",
             "|---|---|---|:-:|:-:|---|:-:|"]
    for r in sorted(own, key=lambda r: r["pushed_at"] or "", reverse=True):
        upd = (r["pushed_at"] or r["updated_at"] or "")[:10]
        live = f"[🔗]({r['homepage']})" if r.get("homepage") else ""
        topics = " ".join(f"`{t}`" for t in (r.get("topics") or [])[:4])
        desc = esc_md(r.get("description")) or "—"
        if topics:
            desc += f"<br>{topics}"
        lines.append(f"| [**{r['name']}**]({r['html_url']}) | {desc} | {r.get('language') or '—'} | "
                     f"{r['stargazers_count']} | {r['forks_count']} | {upd} | {live} |")
    return "\n".join(lines)


def section_activity(events, hidden):
    # Merge back-to-back pushes to the same repo into one line
    merged = []
    for e in events:
        if e["repo"]["name"].split("/")[-1].lower() in hidden:
            continue
        if (e["type"] == "PushEvent" and merged and merged[-1]["type"] == "PushEvent"
                and merged[-1]["repo"]["name"] == e["repo"]["name"]):
            p = e.get("payload", {})
            merged[-1]["_n"] += p.get("size") or len(p.get("commits", [])) or 1
            continue
        e = dict(e)
        if e["type"] == "PushEvent":
            p = e.get("payload", {})
            e["_n"] = p.get("size") or len(p.get("commits", [])) or 1
        merged.append(e)

    out = []
    for e in merged:
        repo = e["repo"]["name"]
        link = f"[{repo}](https://github.com/{repo})"
        p, t = e.get("payload", {}), e["type"]
        if t == "PushEvent":
            n = e["_n"]
            msg = f"⬆️ Pushed {n} commit{'s' if n != 1 else ''} to {link}"
        elif t == "CreateEvent" and p.get("ref_type") == "repository":
            msg = f"🆕 Created repository {link}"
        elif t == "CreateEvent":
            msg = f"🌿 Created {p.get('ref_type')} `{p.get('ref')}` in {link}"
        elif t == "WatchEvent":
            msg = f"⭐ Starred {link}"
        elif t == "ForkEvent":
            msg = f"🍴 Forked {link}"
        elif t == "PullRequestEvent":
            pr = p.get("pullrequest") or p.get("pull_request") or {}
            msg = f"🔀 {p.get('action', '').capitalize()} PR [#{pr.get('number')}]({pr.get('html_url')}) in {link}"
        elif t == "IssuesEvent":
            iss = p.get("issue", {})
            msg = f"🐞 {p.get('action', '').capitalize()} issue [#{iss.get('number')}]({iss.get('html_url')}) in {link}"
        elif t == "ReleaseEvent":
            msg = f"🚀 Released `{p.get('release', {}).get('tag_name')}` in {link}"
        else:
            continue
        out.append(f"{len(out) + 1}. {msg} — _{e['created_at'][:10]}_")
        if len(out) == 8:
            break
    return "\n".join(out) or "_No recent public activity._"


def section_connect(u, socials):
    icons = {
        "linkedin": ("LinkedIn", "0A66C2", "linkedin"), "twitter": ("X", "000000", "x"),
        "instagram": ("Instagram", "E4405F", "instagram"), "facebook": ("Facebook", "1877F2", "facebook"),
        "youtube": ("YouTube", "FF0000", "youtube"), "mastodon": ("Mastodon", "6364FF", "mastodon"),
        "reddit": ("Reddit", "FF4500", "reddit"), "twitch": ("Twitch", "9146FF", "twitch"),
        "bluesky": ("Bluesky", "0285FF", "bluesky"), "npm": ("npm", "CB3837", "npm"),
        "hometown": ("Website", "00f7ff", "googlechrome"), "generic": ("Link", "555555", "linktree"),
    }
    items, seen = [], set()
    for s in socials:
        url = s["url"]
        if url in seen:
            continue
        seen.add(url)
        prov = s.get("provider", "generic")
        if "leetcode.com" in url:
            label, color, logo = "LeetCode", "FFA116", "leetcode"
        elif "kaggle.com" in url:
            label, color, logo = "Kaggle", "20BEFF", "kaggle"
        elif "medium.com" in url:
            label, color, logo = "Medium", "000000", "medium"
        else:
            label, color, logo = icons.get(prov, icons["generic"])
        items.append(f'<a href="{url}"><img src="https://img.shields.io/badge/{esc_badge(label)}-{color}'
                     f'?style=for-the-badge&logo={logo}&logoColor=white" alt="{label}" /></a>')
    if u.get("blog") and not any(u["blog"].rstrip("/") in x for x in seen):
        url = u["blog"] if u["blog"].startswith("http") else "https://" + u["blog"]
        items.append(f'<a href="{url}"><img src="https://img.shields.io/badge/Website-00f7ff?style=for-the-badge'
                     f'&logo=googlechrome&logoColor=black" alt="Website" /></a>')
    if u.get("twitter_username") and not any("x.com" in x or "twitter.com" in x for x in seen):
        items.append(f'<a href="https://x.com/{u["twitter_username"]}"><img src="https://img.shields.io/badge/X-000000'
                     f'?style=for-the-badge&logo=x&logoColor=white" alt="X" /></a>')
    if u.get("email"):
        items.append(f'<a href="mailto:{u["email"]}"><img src="https://img.shields.io/badge/Email-EA4335'
                     f'?style=for-the-badge&logo=gmail&logoColor=white" alt="Email" /></a>')
    items.append(f'<a href="{u["html_url"]}"><img src="https://img.shields.io/badge/GitHub-181717'
                 f'?style=for-the-badge&logo=github&logoColor=white" alt="GitHub" /></a>')
    return '<p align="center">\n  ' + "\n  ".join(items) + "\n</p>"


def section_updated():
    now = datetime.now(timezone.utc).strftime("%d %b %Y, %H:%M UTC")
    return f'<p align="center"><sub>🤖 This profile updates itself from the GitHub API · last refreshed {now}</sub></p>'


# ---------------------------------------------------------------- main

def replace(text, key, body):
    pattern = re.compile(rf"(<!-- AUTO:{key}:START -->)(.*?)(<!-- AUTO:{key}:END -->)", re.S)
    if not pattern.search(text):
        print(f"  (marker AUTO:{key} not found, skipped)")
        return text
    return pattern.sub(lambda m: f"{m.group(1)}\n\n{body}\n\n{m.group(3)}", text)


def main():
    u = api(f"/users/{USER}")
    repos = api_all(f"/users/{USER}/repos?type=owner&sort=pushed")
    # Repos to keep off the profile (test repos etc.), comma-separated in EXCLUDE_REPOS
    excluded = {n.strip().lower() for n in os.environ.get("EXCLUDE_REPOS", "").split(",") if n.strip()}
    own = [r for r in repos if not r["fork"] and not r.get("archived")
           and r["name"].lower() != USER.lower() and r["name"].lower() not in excluded]
    hidden = excluded | {r["name"].lower() for r in repos if r["fork"] or r.get("archived")}

    lang_bytes = Counter()
    for r in own:
        try:
            lang_bytes.update(api(f"/repos/{USER}/{r['name']}/languages"))
        except Exception as ex:  # one bad repo shouldn't stop the run
            print(f"  languages for {r['name']} failed: {ex}")

    try:
        socials = api(f"/users/{USER}/social_accounts")
    except Exception:
        socials = []
    try:
        events = api(f"/users/{USER}/events/public?per_page=50")
    except Exception:
        events = []

    total_stars = sum(r["stargazers_count"] for r in own)
    total_forks = sum(r["forks_count"] for r in own)
    top_langs = [l for l, _ in lang_bytes.most_common()]

    with open(README, encoding="utf-8") as f:
        text = f.read()

    sections = {
        "HEADER": section_header(u),
        "ABOUT": section_about(u, own, total_stars, top_langs),
        "NUMBERS": section_numbers(u, own, total_stars, total_forks, lang_bytes),
        "LANGUAGES": section_languages(lang_bytes),
        "PROJECTS": section_projects(own),
        "REPOS": section_all_repos(own),
        "ACTIVITY": section_activity(events, hidden),
        "CONNECT": section_connect(u, socials),
        "UPDATED": section_updated(),
    }
    for key, body in sections.items():
        text = replace(text, key, body)

    with open(README, "w", encoding="utf-8") as f:
        f.write(text)
    print(f"README updated for {USER}: {len(own)} repos, {len(lang_bytes)} languages, {total_stars} stars.")


if __name__ == "__main__":
    try:
        main()
    except Exception as ex:
        print(f"Update failed: {ex}", file=sys.stderr)
        sys.exit(1)
