"""Local visual and end-to-end checks; requires Python Playwright and Chromium."""
from pathlib import Path
import subprocess, time, sys, os, re, json, socket
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
# Choose an unused local port, not a public interface.
with socket.socket() as sock:
    sock.bind(('127.0.0.1',0)); port=sock.getsockname()[1]
base=f'http://127.0.0.1:{port}'
server=subprocess.Popen(['node','server.cjs'],cwd=ROOT,env={**os.environ,'HOST':'127.0.0.1','PORT':str(port),'PUBLIC_ORDER_ENABLED':'false'},stdout=subprocess.PIPE,stderr=subprocess.PIPE)
for i in range(60):
    try:
        with socket.create_connection(('127.0.0.1',port),timeout=.1): break
    except OSError: time.sleep(.05)
else: raise RuntimeError('Local server did not start')
PAGES=['index.html','gallery.html','catalog.html','prices.html','order.html','privacy.html']
WIDTHS=[320,375,390,768,1024,1440,1920]
preview=Path(os.environ.get('PREVIEW_DIR',str(ROOT/'test-results')));preview.mkdir(exist_ok=True,parents=True)
issues=[]; checks=0
try:
    with sync_playwright() as pw:
        browser=pw.chromium.launch(headless=True,executable_path=os.environ.get('CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox'])
        context=browser.new_context(viewport={'width':1440,'height':1000},locale='ru-RU',accept_downloads=True)
        page=context.new_page(); page_errors=[]; page.on('pageerror',lambda error:page_errors.append(str(error)))
        page.on('console',lambda msg: page_errors.append(msg.text) if msg.type=='error' else None)
        for width in WIDTHS:
            page.set_viewport_size({'width':width,'height':900 if width>700 else 844})
            for file in PAGES:
                response=page.goto(base+'/'+file,wait_until='networkidle'); assert response and response.ok,(file,response.status if response else None)
                page.evaluate("document.querySelectorAll('img[loading=lazy]').forEach(x=>x.loading='eager')")
                page.wait_for_function("Array.from(document.images).filter(i=>i.hasAttribute('src')).every(i=>i.complete)")
                broken=page.evaluate("Array.from(document.images).filter(i=>i.hasAttribute('src')&&i.naturalWidth===0).map(i=>i.src)")
                assert not broken,(file,broken)
                assert page.locator('h1').count()==1,file
                assert page.locator('main').count()==1,file
                overflow=page.evaluate("({width:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth})")
                if overflow['scroll']>overflow['width']+1:
                    offending=page.evaluate("Array.from(document.querySelectorAll('body *')).filter(e=>{const r=e.getBoundingClientRect();return r.right>innerWidth+2&&r.width>0&&getComputedStyle(e).position!=='absolute'&&!e.closest('.price-table-wrap')}).map(e=>[e.tagName,e.className,Math.round(e.getBoundingClientRect().right)]).slice(0,12)")
                    issues.append({'width':width,'file':file,'overflow':overflow,'elements':offending})
                ids=page.locator('[id]').evaluate_all('(nodes)=>nodes.map(n=>n.id)');assert len(ids)==len(set(ids)),file
                checks+=1
                if width==1440 and file in ('index.html','gallery.html','catalog.html','prices.html','order.html'):
                    page.screenshot(path=str(preview/(file.replace('.html','-desktop.png'))),animations='disabled')
                if width==390 and file in ('index.html','gallery.html','catalog.html','order.html'):
                    page.screenshot(path=str(preview/(file.replace('.html','-mobile.png'))),animations='disabled')
        # Mobile navigation: open, follow a link, verify menu closes.
        page.set_viewport_size({'width':390,'height':844}); page.goto(base+'/index.html'); page.locator('.menu-toggle').click(); assert page.locator('.site-nav').is_visible(); page.locator('.site-nav').get_by_text('Галерея',exact=True).click(); assert page.url.endswith('gallery.html'); assert not page.locator('.site-nav').is_visible()
        # Theme filter and accessible dialog with keyboard controls.
        page.get_by_role('button',name='Дети',exact=True).click(); assert page.locator('.gallery-card:visible').count()==3
        page.locator('.gallery-card:visible .gallery-open').first.click(); assert page.locator('#gallery-dialog').is_visible(); old=page.locator('#lightbox-title').inner_text(); page.keyboard.press('ArrowRight'); assert page.locator('#lightbox-title').inner_text()!=old; page.keyboard.press('Escape'); assert not page.locator('#gallery-dialog').is_visible()
        # Theme deep link and order prefill from gallery.
        page.goto(base+'/gallery.html?theme=pet'); assert page.locator('.gallery-card:visible').count()==1;page.locator('.gallery-open:visible').click();page.locator('[data-lightbox-order]').click();assert page.locator('#order-theme').input_value()=='pet';assert len(page.locator('textarea[name=message]').input_value())>5
        # Comparison slider moves the split.
        page.goto(base+'/index.html'); assert page.locator('.case-originals img:visible').count()==4;assert page.locator('.case-portraits img:visible').count()==5; assert page.locator('.case-after>img').get_attribute('src')==page.locator('.hero-art>img').get_attribute('src')
        # Cart across pages, product variant, quantity and deletion.
        page.goto(base+'/prices.html');page.locator('[data-add=digital-3]').click();assert page.locator('[data-cart-count]').inner_text()=='1'
        page.goto(base+'/catalog.html?type=card');assert page.locator('.product-card:visible').count()==2;card=page.locator('.product-card:visible').first;card.locator('select').select_option('card-a5-double');assert '790' in card.locator('[data-product-price]').inner_text();card.locator('[data-add]').click();assert page.locator('[data-cart-count]').inner_text()=='2'
        page.goto(base+'/order.html?theme=family');assert page.locator('.cart-item').count()==2;assert re.sub(r'\D','',page.locator('[data-total-all]').inner_text())=='1390'; page.locator('.qty-controls button').nth(1).click();assert re.sub(r'\D','',page.locator('[data-total-all]').inner_text())=='2380';page.reload();assert re.sub(r'\D','',page.locator('[data-total-all]').inner_text())=='2380'
        # Local image preview, delete, input validation, draft, download.
        page.locator('#photos').set_input_files(str(ROOT/'public/assets/images/explorer.webp'));assert page.locator('.photo-tile').count()==1;page.locator('.photo-tile button').click();assert page.locator('.photo-tile').count()==0
        page.locator('input[name=name]').fill('Тестовый клиент');page.locator('input[name=contact]').fill('bad');page.locator('textarea[name=message]').fill('Тестовая семейная композиция');page.locator('input[name=consent]').check();page.locator('input[name=rights]').check();page.locator('input[name=localPrint]').check();page.locator('[data-submit-order]').click();assert not page.locator('#draft-dialog').is_visible(); assert not page.locator('input[name=contact]').evaluate('(e)=>e.validity.valid')
        page.locator('input[name=contact]').fill('@test_user');page.locator('[data-submit-order]').click();assert page.locator('#draft-dialog').is_visible(); assert 'Заявка ещё не отправлена' in page.locator('#draft-text').input_value()
        with page.expect_download() as info:page.locator('[data-draft-download]').click()
        assert info.value.suggested_filename=='white-memories-order.txt';page.locator('[data-draft-close]').click();page.locator('.remove-button').last.click();assert page.locator('.cart-item').count()==1;page.locator('[data-clear-cart]').click();assert page.locator('.cart-empty').is_visible();assert re.sub(r'\D','',page.locator('[data-total-all]').inner_text())=='0'
        # Filled order visual preview at desktop size, without PII and using demo data only.
        page.set_viewport_size({'width':1440,'height':1000});page.goto(base+'/prices.html');page.locator('[data-add=digital-3]').click();page.goto(base+'/catalog.html?type=calendar');page.locator('[data-add=calendar-a4]').click();page.goto(base+'/order.html');page.screenshot(path=str(preview/'order-filled-desktop.png'),animations='disabled');
        assert not page_errors, page_errors
        browser.close()
    print(json.dumps({'page_viewports_checked':checks,'overflow_issues':issues,'browser_errors':page_errors,'functional_checks':'navigation, filter/deep links, lightbox keyboard, comparison, cart/variant/quantity/persistence, local upload/remove, validation, draft/download'},ensure_ascii=False,indent=2))
    if issues: sys.exit(1)
finally:
    server.terminate();server.wait(timeout=5)
