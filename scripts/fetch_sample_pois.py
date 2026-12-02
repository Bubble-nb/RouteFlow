"""Fetch real AMap POIs for the Xi'an design sample.

Run while the backend is up. Writes fixtures/xian-sample-pois.json with the
first three real candidates per stop; no coordinates are invented.
"""

import json
from pathlib import Path

import httpx

STOPS = [
    ("zhonglou", "钟楼"),
    ("huimin", "回民街"),
    ("yongningmen", "西安城墙永宁门"),
    ("shuyuanmen", "书院门"),
    ("beilin", "碑林博物馆"),
    ("shaanxi", "陕西历史博物馆"),
    ("dayanta", "大雁塔"),
    ("furongyuan", "大唐芙蓉园"),
    ("buyecheng", "大唐不夜城"),
    ("bingmayong", "秦始皇兵马俑博物馆"),
    ("huaqing", "华清宫"),
]

out = {}
for key, keyword in STOPS:
    response = httpx.post(
        "http://127.0.0.1:8000/api/v1/poi/search",
        json={"keyword": keyword, "city": "西安", "limit": 3},
        timeout=40,
    )
    body = response.json()
    if body.get("success"):
        out[key] = body["data"]["candidates"]
    else:
        out[key] = {"error": body.get("error")}

path = Path("fixtures/xian-sample-pois.json")
path.write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding="utf-8")

for key, value in out.items():
    if isinstance(value, list) and value:
        first = value[0]
        print(key, first.get("name"), first.get("poiId"), first.get("longitude"), first.get("latitude"))
    else:
        print(key, value)
