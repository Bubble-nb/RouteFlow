import io
import json
import zipfile

import pytest

from app.services.parsers.mindmap import parse_mindmap_file
from app.utils.errors import AppError

XmindJson = [
    {
        "title": "西安",
        "rootTopic": {
            "title": "西安两日",
            "children": {
                "attached": [
                    {
                        "title": "Day 1",
                        "children": {
                            "attached": [
                                {"title": "09:00 钟楼"},
                                {
                                    "title": "上午",
                                    "children": {
                                        "attached": [
                                            {
                                                "title": "回民街",
                                                "notes": {"plain": {"content": "吃泡馍"}},
                                            }
                                        ]
                                    },
                                },
                                {"title": "城墙以内", "children": {"attached": [{"title": "永宁门"}]}},
                            ]
                        },
                    },
                    {
                        "title": "Day 2",
                        "children": {"attached": [{"title": "09:30 大雁塔"}]},
                    },
                ]
            },
        },
    }
]


def test_xmind_json_preserves_days_order_and_notes() -> None:
    data = json.dumps(XmindJson, ensure_ascii=False).encode("utf-8")
    plans = parse_mindmap_file(".xmind", data, file_name="西安.xmind", city="西安")

    assert len(plans) == 1
    plan = plans[0]
    assert plan.title == "西安两日"
    assert [day.day_number for day in plan.days] == [1, 2]
    assert [stop.name for stop in plan.days[0].stops] == ["钟楼", "回民街", "永宁门"]
    assert plan.days[0].stops[0].arrival_time == "09:00"
    assert plan.days[0].stops[1].notes == "吃泡馍"
    assert "城墙以内" in (plan.days[0].stops[2].notes or "")
    assert plan.days[1].stops[0].arrival_time == "09:30"


def test_xmind_zip_with_content_json() -> None:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("content.json", json.dumps(XmindJson, ensure_ascii=False))
    plans = parse_mindmap_file(".xmind", buffer.getvalue(), file_name="西安.xmind", city="西安")

    assert plans[0].days[0].stops[0].name == "钟楼"


def test_xmind_xml_topic_tree() -> None:
    data = """<?xml version="1.0" encoding="UTF-8"?>
<xmap-content>
  <sheet>
    <title>西安</title>
    <topic>
      <title>西安两日</title>
      <children><topics type="attached">
        <topic><title>Day 1</title><children><topics type="attached">
          <topic><title>钟楼</title></topic>
          <topic><title>回民街</title></topic>
        </topics></children></topic>
        <topic><title>Day 2</title><children><topics type="attached">
          <topic><title>大雁塔</title></topic>
        </topics></children></topic>
      </topics></children>
    </topic>
  </sheet>
</xmap-content>""".encode("utf-8")

    plan = parse_mindmap_file(".xmind", data, file_name="西安.xmind", city="西安")[0]
    assert [stop.name for stop in plan.days[0].stops] == ["钟楼", "回民街"]
    assert plan.days[1].stops[0].name == "大雁塔"


def test_freemind_and_opml() -> None:
    freemind = """<map><node TEXT="西安两日">
      <node TEXT="Day 1"><node TEXT="钟楼"/><node TEXT="回民街"/></node>
      <node TEXT="Day 2"><node TEXT="大雁塔"/></node>
    </node></map>""".encode("utf-8")
    opml = """<opml version="2.0"><body>
      <outline text="西安两日">
        <outline text="Day 1"><outline text="钟楼"/></outline>
        <outline text="Day 2"><outline text="大雁塔"/></outline>
      </outline>
    </body></opml>""".encode("utf-8")

    mm_plan = parse_mindmap_file(".mm", freemind, file_name="西安.mm", city="西安")[0]
    opml_plan = parse_mindmap_file(".opml", opml, file_name="西安.opml", city="西安")[0]

    assert [stop.name for stop in mm_plan.days[0].stops] == ["钟楼", "回民街"]
    assert [stop.name for stop in opml_plan.days[0].stops] == ["钟楼"]


def test_unsafe_xml_is_rejected() -> None:
    unsafe = b'<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><map><node TEXT="x"/></map>'

    with pytest.raises(AppError) as exc:
        parse_mindmap_file(".mm", unsafe, file_name="unsafe.mm", city="西安")

    assert exc.value.code == "UNSAFE_XML"


def test_merge_reports_duplicate_place_and_time_conflict() -> None:
    from app.services.parsers.markdown import parse_markdown
    from app.services.parsers.merge import merge_plans

    first = parse_markdown("Day 1\n09:00 钟楼", city="西安")
    second = parse_markdown("Day 1\n10:00 钟楼", city="西安")
    merged = merge_plans([first, second], [])

    assert len(merged.days[0].stops) == 2
    assert [stop.name for stop in merged.days[0].stops] == ["钟楼", "钟楼"]
    assert any("重复地点" in conflict for conflict in merged.conflicts)
