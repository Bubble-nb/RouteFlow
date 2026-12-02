from playwright.sync_api import sync_playwright
import json, re
out={}
with sync_playwright() as p:
    b=p.chromium.launch(channel="chrome",headless=True)
    c=b.new_context(viewport={"width":390,"height":844},device_scale_factor=2,is_mobile=True,has_touch=True,locale="zh-CN",ignore_https_errors=True,permissions=["geolocation"],geolocation={"latitude":43.8196,"longitude":125.2711})
    pg=c.new_page(); pg.goto("https://39.106.110.253/",wait_until="domcontentloaded",timeout=30000)
    pg.get_by_role("button",name="评委体验").click(timeout=15000); pg.wait_for_timeout(1000)
    # Profile UID / bio / level
    pg.get_by_role("button",name="我的",exact=True).click(); pg.wait_for_timeout(700)
    out["uid"]=pg.locator(".rf-profile__uid").inner_text() if pg.locator(".rf-profile__uid").count() else None
    out["level_line"]=pg.locator(".rf-profile__identity p").first.inner_text()
    pg.locator(".rf-profile-links button").filter(has_text="设置").click(); pg.wait_for_timeout(500)
    pg.get_by_role("button",name="编辑个人资料").click(); pg.locator(".rf-profile-edit__sheet").wait_for(timeout=10000); pg.wait_for_timeout(400)
    out["edit_uid"]=pg.locator(".rf-profile-edit__uid").inner_text() if pg.locator(".rf-profile-edit__uid").count() else None
    ta=pg.locator(".rf-profile-edit__field textarea")
    out["bio_max"]=ta.get_attribute("maxlength") if ta.count() else None
    ta.fill("在山海之间记录普通的一天。")
    pg.get_by_role("button",name="保存资料").click(); pg.wait_for_timeout(1200)
    pg.get_by_role("button",name="返回").first.click(); pg.wait_for_timeout(700)
    out["bio_shown"]=pg.locator(".rf-profile__bio").inner_text() if pg.locator(".rf-profile__bio").count() else None
    # Restore empty bio immediately
    pg.locator(".rf-profile-links button").filter(has_text="设置").click(); pg.wait_for_timeout(400)
    pg.get_by_role("button",name="编辑个人资料").click(); pg.locator(".rf-profile-edit__sheet").wait_for(timeout=10000)
    pg.locator(".rf-profile-edit__field textarea").fill("")
    pg.get_by_role("button",name="保存资料").click(); pg.wait_for_timeout(1000)
    pg.get_by_role("button",name="返回").first.click(); pg.wait_for_timeout(500)
    # Tab lens
    nav=pg.locator(".rf-tabbar__item").nth(0).bounding_box(); cx,cy=nav["x"]+nav["width"]/2,nav["y"]+nav["height"]/2
    pg.mouse.move(cx,cy); pg.mouse.down(); pg.wait_for_timeout(100)
    out["lens"]=pg.locator(".rf-tabbar__tap-lens").count()
    pg.screenshot(path="jc-lens.png")
    pg.mouse.up(); pg.wait_for_timeout(500)
    # Start journey
    pg.get_by_role("button",name="旅程",exact=True).click(); pg.wait_for_timeout(600)
    pg.get_by_role("button",name="开始循游").click(); pg.wait_for_timeout(1800)
    out["journey_started"]=pg.get_by_text("有效轨迹距离").count()
    # Capture
    pg.get_by_role("button",name=re.compile("记录此刻")).click(); pg.wait_for_timeout(600)
    out["capture_open"]=pg.locator(".rf-capture__sheet").count()
    out["capture_time"]=pg.locator(".rf-capture__head h2").inner_text() if pg.locator(".rf-capture__head h2").count() else None
    out["photo_input"]=pg.locator('input[type=file][accept="image/*"][capture]').count()
    out["video_input"]=pg.locator('input[type=file][accept="video/*"][capture]').count()
    out["gallery_input"]=pg.locator('input[type=file][accept="image/*,video/*"]').count()
    # wait for location/save readiness
    for _ in range(25):
        if pg.get_by_role("button",name="保存记录").is_enabled(): break
        pg.wait_for_timeout(400)
    out["save_enabled"]=pg.get_by_role("button",name="保存记录").is_enabled()
    out["capture_location"]=pg.locator(".rf-capture__location strong").inner_text() if pg.locator(".rf-capture__location strong").count() else None
    pg.locator(".rf-capture__text").fill("测试记录此刻：湖边的风很轻。")
    pg.screenshot(path="jc-capture.png")
    pg.get_by_role("button",name="保存记录").click(); pg.wait_for_timeout(1800)
    out["capture_closed"]=pg.locator(".rf-capture__sheet").count()
    out["swords"]=pg.locator(".rf-journey-sword").count()
    pg.screenshot(path="jc-sword.png")
    if out["swords"]:
        pg.locator(".rf-journey-sword").first.click(force=True); pg.wait_for_timeout(900)
        out["detail"]=pg.locator(".rf-moment-detail").count()
        out["detail_text"]=pg.locator(".rf-moment-detail__text").inner_text() if pg.locator(".rf-moment-detail__text").count() else None
        out["detail_meta"]=pg.locator(".rf-moment-detail__meta").inner_text() if pg.locator(".rf-moment-detail__meta").count() else None
        out["second_precision"]=bool(re.search(r"\d{2}:\d{2}:\d{2}", out["detail_meta"] or ""))
    print(json.dumps(out,ensure_ascii=False,indent=2))
    b.close()
