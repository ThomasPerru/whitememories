"""Offline Chromium rendering/interaction tests. No browser navigation or network.
Real HTTP/API is covered independently by tests/server.test.cjs.
For full navigation on a normal developer machine use tests/browser_test.py.
"""
from pathlib import Path
from playwright.sync_api import sync_playwright
from bs4 import BeautifulSoup
import os, json, re, base64, sys
ROOT=Path(__file__).resolve().parents[1]; PUB=ROOT/'public'
OUT=Path(os.environ.get('PREVIEW_DIR',str(ROOT/'test-results'))); OUT.mkdir(exist_ok=True,parents=True)
PAGES=['index.html','gallery.html','catalog.html','prices.html','order.html','privacy.html']; WIDTHS=[320,375,390,768,1024,1440,1920]
assets={}
for p in (PUB/'assets').rglob('*'):
    if p.is_file():
        mime={'.webp':'image/webp','.svg':'image/svg+xml'}[p.suffix]; assets[str(p.relative_to(PUB))]='data:'+mime+';base64,'+base64.b64encode(p.read_bytes()).decode()
css='\n'.join((PUB/'css'/f).read_text() for f in ['main.css','components.css','responsive.css'])
# Only infrastructure is stubbed: localStorage on the opaque about:blank origin,
# and resolution of local asset URLs. HTML/CSS and interaction code are original.
fixture_script='''window.__store=Object.assign({}, INITIAL_STORE);Object.defineProperty(window,'localStorage',{value:{getItem:k=>window.__store[k]??null,setItem:(k,v)=>{window.__store[k]=String(v)},removeItem:k=>{delete window.__store[k]}}});
const assetMap=ASSET_MAP;const resolveAsset=value=>assetMap[value]||value;
const original=Object.getOwnPropertyDescriptor(HTMLImageElement.prototype,'src');Object.defineProperty(HTMLImageElement.prototype,'src',{get:original.get,set(value){original.set.call(this,resolveAsset(value))},configurable:true});
'''
def fixture(file,storage=None,query=''):
    soup=BeautifulSoup((PUB/file).read_text(),'html.parser'); scripts=[]
    for tag in soup.find_all('script',src=True):
        # Feed URL query as a fixture input because about:blank cannot be navigated in this sandbox.
        source=(PUB/tag['src']).read_text(); scripts.append(source.replace('location.search',json.dumps(query)));tag.decompose()
    for tag in soup.find_all('link'):
        if tag.get('rel') and ('stylesheet' in tag['rel'] or 'icon' in tag['rel']):tag.decompose()
    for tag in soup.find_all(['img','button']):
        for attribute in ['src','data-image']:
            if tag.get(attribute) in assets: tag[attribute]=assets[tag[attribute]]
        if tag.name=='img':tag.attrs.pop('loading',None)
    style=soup.new_tag('style');style.string=css;soup.head.append(style)
    script=soup.new_tag('script');script.string=fixture_script.replace('INITIAL_STORE',json.dumps(storage or {})).replace('ASSET_MAP',json.dumps(assets));soup.body.append(script)
    for source in scripts:
        script=soup.new_tag('script');script.string=source;soup.body.append(script)
    return str(soup)
issues=[];errors=[];count=0
with sync_playwright() as pw:
    browser=pw.chromium.launch(headless=True,executable_path=os.environ.get('CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox']); context=browser.new_context(viewport={'width':1440,'height':1000},locale='ru-RU',accept_downloads=True)
    def load(file,width=1440,store=None,query=''):
        page=context.new_page(); page.set_viewport_size({'width':width,'height':900 if width>700 else 844}); page.on('pageerror',lambda e: errors.append(str(e))); page.on('console',lambda msg:errors.append(msg.text) if msg.type=='error' else None); page.set_content(fixture(file,store,query),wait_until='load');page.wait_for_function("Array.from(document.images).filter(i=>i.hasAttribute('src')).every(i=>i.complete)");page.evaluate("Promise.all(Array.from(document.images).filter(i=>i.hasAttribute('src')).map(i=>i.decode().catch(()=>{})))");return page
    for width in WIDTHS:
        for file in PAGES:
            page=load(file,width);count+=1
            broken=page.evaluate("Array.from(document.images).filter(i=>i.hasAttribute('src')&&i.naturalWidth===0).length")
            assert broken==0,(file,width,broken);assert page.locator('h1').count()==1;assert page.locator('main').count()==1
            dims=page.evaluate('({width:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth})')
            if dims['scroll']>dims['width']+1:
                overflow=page.evaluate("Array.from(document.querySelectorAll('body *')).filter(e=>{const r=e.getBoundingClientRect();return r.right>innerWidth+2&&r.width>0&&getComputedStyle(e).position!=='absolute'&&!e.closest('.price-table-wrap')}).map(e=>[e.tagName,e.className,Math.round(e.getBoundingClientRect().right)]).slice(0,12)")
                issues.append({'file':file,'width':width,'dims':dims,'elements':overflow})
            ids=page.locator('[id]').evaluate_all('(nodes)=>nodes.map(n=>n.id)');assert len(ids)==len(set(ids))
            if width==1440 and file in PAGES[:5]:page.screenshot(path=str(OUT/file.replace('.html','-desktop.png')),animations='disabled')
            if width==390 and file in ['index.html','gallery.html','catalog.html','order.html']:page.screenshot(path=str(OUT/file.replace('.html','-mobile.png')),animations='disabled')
            page.close()
    # The following use identical production scripts, with fixture storage between documents.
    page=load('index.html',390);page.locator('.menu-toggle').click();assert page.locator('.site-nav').is_visible();page.keyboard.press('Escape');assert not page.locator('.site-nav').is_visible();assert page.locator('.case-originals img:visible').count()==4;assert page.locator('.case-portraits img:visible').count()==5;assert page.locator('.case-after>img').get_attribute('src')==page.locator('.hero-art>img').get_attribute('src');page.close()
    page=load('gallery.html',390,query='?theme=kids');assert page.locator('.gallery-card:visible').count()==3;page.locator('.gallery-open:visible').first.click();assert page.locator('#gallery-dialog').is_visible();old=page.locator('#lightbox-title').inner_text();page.keyboard.press('ArrowRight');assert page.locator('#lightbox-title').inner_text()!=old;assert 'theme=kids' in page.locator('[data-lightbox-order]').get_attribute('href');page.keyboard.press('Escape');assert not page.locator('#gallery-dialog').is_visible();page.get_by_role('button',name='Питомцы',exact=True).click();assert page.locator('.gallery-card:visible').count()==1;page.close()
    page=load('prices.html');page.locator('[data-add=digital-3]').click();assert page.locator('[data-cart-count]').inner_text()=='1';storage=page.evaluate('window.__store');page.close()
    page=load('catalog.html',390,storage,query='?type=card');assert page.locator('.product-card:visible').count()==2;card=page.locator('.product-card:visible').first;card.locator('select').select_option('card-a5-double');assert '790' in card.locator('[data-product-price]').inner_text();card.locator('[data-add]').click();assert page.locator('[data-cart-count]').inner_text()=='2';storage=page.evaluate('window.__store');page.close()
    page=load('order.html',390,storage,query='?theme=family&idea=test');assert page.locator('#order-theme').input_value()=='family';assert page.locator('.cart-item').count()==2;assert re.sub(r'\D','',page.locator('[data-total-all]').inner_text())=='1390';page.locator('.qty-controls button').nth(1).click();assert re.sub(r'\D','',page.locator('[data-total-all]').inner_text())=='2380';storage=page.evaluate('window.__store');page.close()
    page=load('order.html',390,storage);assert re.sub(r'\D','',page.locator('[data-total-all]').inner_text())=='2380';page.locator('#photos').set_input_files(str(PUB/'assets/images/explorer.webp'));assert page.locator('.photo-tile').count()==1;page.locator('.photo-tile button').click();assert page.locator('.photo-tile').count()==0
    page.locator('input[name=name]').fill('Тестовый клиент');page.locator('input[name=contact]').fill('bad');page.locator('textarea[name=message]').fill('Тестовая семейная композиция');page.locator('input[name=consent]').check();page.locator('input[name=rights]').check();page.locator('input[name=localPrint]').check();page.locator('[data-submit-order]').click();assert not page.locator('#draft-dialog').is_visible();assert not page.locator('input[name=contact]').evaluate('(e)=>e.validity.valid');page.locator('input[name=contact]').fill('@test_user');page.locator('[data-submit-order]').click();assert page.locator('#draft-dialog').is_visible();assert 'Заявка ещё не отправлена' in page.locator('#draft-text').input_value()
    with page.expect_download() as info:page.locator('[data-draft-download]').click()
    assert info.value.suggested_filename=='white-memories-order.txt';page.locator('[data-draft-close]').click();page.locator('.remove-button').last.click();assert page.locator('.cart-item').count()==1;page.locator('[data-clear-cart]').click();assert page.locator('.cart-empty').is_visible();page.close()
    gift_store={'white-memories-cart-v1':json.dumps([{'id':'card-a6','qty':2},{'id':'poster-a3','qty':1}])}
    page=load('order.html',390,gift_store);assert re.sub(r'\D','',page.locator('[data-total-all]').inner_text())=='1290';assert page.locator('[data-auto-photo]').is_visible();page.evaluate("WhiteMemories.add('digital-3')");assert re.sub(r'\D','',page.locator('[data-total-all]').inner_text())=='1890';assert not page.locator('[data-auto-photo]').is_visible();page.close()
    page=load('order.html',1440,storage);page.screenshot(path=str(OUT/'order-filled-desktop.png'),animations='disabled');page.close()
    browser.close()
print(json.dumps({'page_viewports_checked':count,'overflow_issues':issues,'browser_errors':errors,'functional_checks':'navigation toggle, filters/query inputs, lightbox keyboard, comparison, cart/variant/quantity/storage, local upload/remove, validation, draft/download','method':'offline Chromium fixture; actual HTTP and API tested separately'},ensure_ascii=False,indent=2))
if issues or errors:sys.exit(1)
