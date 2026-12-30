"""Wikidata(CC0)から、作家の専門・賞と、小説のジャンルを取る。使い方: python -I -X utf8 tools/wikidata.py <保存先フォルダ>"""
import json
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

JA = 'rdfs:label ?{0}. FILTER(LANG(?{0})="ja")'
PERSON = "?p " + JA.format("author")
GENRE = "?g " + JA.format("genre")
WORK = f"wdt:P136 ?g; wdt:P50 ?p; {JA.format('title')} {PERSON} {GENRE}"
QUERIES = {
    "jobs": f"""SELECT ?author ?genre WHERE {{ VALUES (?o ?genre) {{ (wd:Q10297252 "推理") (wd:Q18844224 "SF") (wd:Q4853732 "児童文学") (wd:Q4421425 "児童文学") }}
        ?p wdt:P106 ?o. {PERSON} }}""",
    "author_genres": f"SELECT ?author ?genre WHERE {{ VALUES ?o {{ wd:Q6625963 wd:Q36180 }} ?p wdt:P349 []; wdt:P106 ?o; wdt:P136 ?g. {PERSON} {GENRE} }}",
    "awards": f"SELECT ?author ?genre WHERE {{ ?p wdt:P349 []; wdt:P106 wd:Q6625963; wdt:P166 ?g. {PERSON} {GENRE} }}",
    "novels": f"SELECT DISTINCT ?title ?author ?genre WHERE {{ VALUES ?t {{ wd:Q8261 wd:Q7725634 wd:Q47461344 wd:Q49084 wd:Q1667921 wd:Q277759 wd:Q149537 }} ?w wdt:P31 ?t; {WORK} }}",
    "forms": f"SELECT DISTINCT ?title ?author ?genre WHERE {{ VALUES ?t {{ wd:Q8261 wd:Q49084 wd:Q149537 }} ?w wdt:P7937 ?t; {WORK} }}",
}

out = Path(sys.argv[1])
result = {}
for name, query in QUERIES.items():
    url = "https://query.wikidata.org/sparql?" + urllib.parse.urlencode({"query": query, "format": "json"})
    req = urllib.request.Request(url, headers={"User-Agent": "genre-lookup-script/1.0"})
    with urllib.request.urlopen(req, timeout=65) as r:
        rows = json.load(r)["results"]["bindings"]
    result[name] = [{k: v["value"] for k, v in row.items()} for row in rows]
    print(name, len(rows), flush=True)
    time.sleep(1)
(out / "wikidata.json").write_text(json.dumps(result, ensure_ascii=False), encoding="utf-8")
