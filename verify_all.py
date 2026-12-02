from playwright.sync_api import sync_playwright
import json
BASE="https://39.106.110.253/"
out={}
with sync_playwright() as p:
    b=p.chromium.launch(channel="chrome",headless=True)
    c=b.new_context(viewport={"width":390,"height":844},device_scale_factor=2,is_mobile=True,has_touch=True,locale="zh-CN",ignore_https_errors=True,permissions=["geolocation"],geolocation={"latitude":43.8196,"longitude":125.2711})
    pg=c.new_page(); pg.goto(BASE,wait_until="domcontentloaded",timeout=30000)
    pg.get_by_role("button",name="评委体验").click(timeout=15000)
    pg.get_by_role("button",name="旅程").click(timeout=30000); pg.wait_for_timeout(1200)
    # Brand wordmark + empty glass card
    out["home_wordmark"]=pg.locator(".rf-brand--mark .rf-wordmark").count()
    out["empty_bg"]=pg.locator(".rf-home-app .rf-empty").evaluate("el=>({bg:getComputedStyle(el).backgroundImage,blur:getComputedStyle(el).backdropFilter,radius:getComputedStyle(el).borderRadius})")
    out["empty_action"]=pg.locator(".rf-home-app .rf-empty__action").evaluate("el=>({bg:getComputedStyle(el).backgroundImage,border:getComputedStyle(el).border,shadow:getComputedStyle(el).boxShadow})")
    pg.screenshot(path="final-home.png")
    # Search focus ring
    pg.locator(".rf-search__icon").click(); pg.wait_for_timeout(600)
    out["search_outline"]=pg.locator(".rf-search__input").evaluate("el=>({style:getComputedStyle(el).outlineStyle,width:getComputedStyle(el).outlineWidth})")
    pg.screenshot(path="final-search.png")
    pg.locator(".rf-search__icon").click(); pg.wait_for_timeout(400)
    # FAB sheet above tab bar
    pg.locator(".rf-fab").click(); pg.wait_for_timeout(800)
    out["fab_open"]=pg.locator(".rf-import").is_visible()
    out["fab_hit"]=pg.evaluate("""() => {
      const bar=document.querySelector('.rf-tabbar'); const r=bar.getBoundingClientRect();
      const el=document.elementFromPoint(r.left+r.width/2, r.top+10); return el?el.className:null;
    }""")
    out["fab_box"]=pg.locator(".rf-import").evaluate("el=>{const r=el.getBoundingClientRect();return [r.top,r.bottom,innerHeight]}")
    pg.screenshot(path="final-fab.png")
    # FAB drag: press handle then flick down
    h=pg.locator(".rf-import [data-sheet-handle]").bounding_box()
    cx,cy=h["x"]+h["width"]/2,h["y"]+h["height"]/2
    pg.mouse.move(cx,cy); pg.mouse.down(); pg.wait_for_timeout(80)
    out["handle_pressed"]=pg.locator(".rf-import [data-sheet-handle]").evaluate("el=>({cls:el.className,transform:getComputedStyle(el).transform})")
    pg.mouse.move(cx,cy+40,steps=4); pg.mouse.move(cx,cy+170,steps=8); pg.mouse.up(); pg.wait_for_timeout(700)
    out["fab_after_drag"]=pg.locator(".rf-import").is_visible()
    # Close FAB if still open
    if pg.locator(".rf-import").is_visible():
        pg.keyboard.press("Escape"); pg.wait_for_timeout(500)
    # Explore wordmark + locate button icon layout
    pg.get_by_role("button",name="探索").click(); pg.wait_for_timeout(900)
    out["explore_wordmark"]=pg.locator(".rf-explore__wordmark .rf-wordmark").count()
    pg.screenshot(path="final-explore.png")
    pg.locator(".rf-explore__locate").click(); pg.wait_for_timeout(1400)
    out["locate"]=pg.evaluate("""() => {
      const b=document.querySelector('.rf-explore__locate'); const s=b.querySelector('svg'); const br=b.getBoundingClientRect(); const sr=s.getBoundingClientRect();
      return {btn:[br.x,br.y,br.width,br.height],svg:[sr.x,sr.y,sr.width,sr.height],centerDiff:Math.abs((sr.y+sr.height/2)-(br.y+br.height/2)),grid:getComputedStyle(b).gridTemplateRows};
    }""")
    pg.screenshot(path="final-locate.png")
    # Profile edit sheet drag / press
    pg.get_by_role("button",name="我的").click(); pg.wait_for_timeout(700)
    pg.locator(".rf-profile-links button").filter(has_text="设置").click(); pg.wait_for_timeout(600)
    pg.get_by_role("button",name="编辑个人资料").click(); pg.locator(".rf-profile-edit__sheet").wait_for(timeout=10000); pg.wait_for_timeout(500)
    h=pg.locator(".rf-profile-edit [data-sheet-handle]").bounding_box(); cx,cy=h["x"]+h["width"]/2,h["y"]+h["height"]/2
    pg.mouse.move(cx,cy); pg.mouse.down(); pg.wait_for_timeout(80)
    out["profile_handle_pressed"]=pg.locator(".rf-profile-edit [data-sheet-handle]").evaluate("el=>({cls:el.className,transform:getComputedStyle(el).transform})")
    pg.mouse.move(cx,cy+70,steps=6); pg.wait_for_timeout(50)
    out["profile_drag_transform"]=pg.locator(".rf-profile-edit__sheet").evaluate("el=>el.style.transform")
    pg.mouse.up(); pg.wait_for_timeout(650)
    out["profile_after_small_drag"]=pg.locator(".rf-profile-edit").count()
    out["profile_handle_after"]=pg.locator(".rf-profile-edit [data-sheet-handle]").evaluate("el=>el.className") if pg.locator(".rf-profile-edit").count() else "closed"
    # Big drag dismisses
    h=pg.locator(".rf-profile-edit [data-sheet-handle]").bounding_box(); cx,cy=h["x"]+h["width"]/2,h["y"]+h["height"]/2
    pg.mouse.move(cx,cy); pg.mouse.down(); pg.mouse.move(cx,cy+230,steps=10); pg.mouse.up(); pg.wait_for_timeout(800)
    out["profile_after_big_drag"]=pg.locator(".rf-profile-edit").count()
    # Moment composer handle
    pg.get_by_role("button",name="返回").first.click(); pg.wait_for_timeout(600)
    pg.get_by_role("button",name="旅程").click(); pg.wait_for_timeout(700)
    pg.get_by_role("button",name="记录 Moment").click(); pg.wait_for_timeout(900)
    out["moment_sheet"]=pg.locator(".rf-moment-composer").count()
    out["moment_handle"]=pg.locator(".rf-moment-composer [data-sheet-handle]").count()
    pg.screenshot(path="final-moment.png")
    if pg.locator(".rf-moment-composer [data-sheet-handle]").count():
        h=pg.locator(".rf-moment-composer [data-sheet-handle]").bounding_box(); cx,cy=h["x"]+h["width"]/2,h["y"]+h["height"]/2
        pg.mouse.move(cx,cy); pg.mouse.down(); pg.mouse.move(cx,cy+260,steps=10); pg.mouse.up(); pg.wait_for_timeout(1000)
        out["moment_after_drag"]=pg.locator(".rf-moment-composer").count()
    print(json.dumps(out,ensure_ascii=False,indent=2))
    b.close()
