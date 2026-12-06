"""Check static navigation, asset references and SEO metadata."""
from pathlib import Path
from urllib.parse import urlsplit, unquote
import json, tempfile, shutil, os, subprocess, xml.etree.ElementTree as ET
from bs4 import BeautifulSoup
ROOT=Path(__file__).resolve().parents[1]; PUB=ROOT/'public'
files=sorted(PUB.glob('*.html')); docs={p.name:BeautifulSoup(p.read_text(encoding='utf-8'),'html.parser') for p in files}
assert len(files)==6
names=set(); link_count=0; asset_count=0
for filename,doc in docs.items():
    assert doc.html.get('lang')=='ru'; assert len(doc.find_all('h1'))==1; assert len(doc.find_all('main'))==1
    assert doc.title and doc.title.get_text() not in names; names.add(doc.title.get_text())
    assert doc.find('meta',attrs={'name':'description'}).get('content')
    assert doc.find('meta',attrs={'name':'robots'}).get('content')=='noindex,nofollow'
    for tag in doc.select('a[href]'):
        u=urlsplit(tag['href']);
        if u.scheme or u.netloc:continue
        target=unquote(u.path) or filename
        assert (PUB/target).is_file(),(filename,tag['href'])
        if u.fragment and target in docs:assert docs[target].find(id=unquote(u.fragment)),(filename,tag['href'])
        link_count+=1
    for tag in doc.select('img[src],script[src],link[href],button[data-image]'):
        source=tag.get('src') or tag.get('href') or tag.get('data-image');u=urlsplit(source)
        if u.scheme or u.netloc:continue
        assert (PUB/unquote(u.path)).is_file(),(filename,source);asset_count+=1
        if tag.name=='img':assert tag.has_attr('alt'),(filename,source)
    for script in doc.select('script[type="application/ld+json"]'):json.loads(script.get_text())
assert len(docs['catalog.html'].select('.product-card'))==13
assert len(docs['prices.html'].select('.package-card'))==4
assert len(docs['prices.html'].select('.price-table tbody tr'))==13
assert len(docs['index.html'].select('.case-originals img'))==4
assert len(docs['index.html'].select('.case-portraits img'))==5
assert all(x['src'].startswith('assets/images/original-') for x in docs['index.html'].select('.case-originals img'))
assert docs['index.html'].select_one('.case-after>img')['src']==docs['index.html'].select_one('.hero-art>img')['src']
assert len(docs['gallery.html'].select('.gallery-card'))==7
catalog=json.loads((ROOT/'catalog.json').read_text())
base=catalog['packages'][0]['price'];assert base==390
for row,p in zip(docs['prices.html'].select('.price-table tbody tr'),catalog['products']):
    expected=[v['price']+base for v in p['variants']] if 'variants' in p else [p['price']+base]
    actual=[int(''.join(ch for ch in token if ch.isdigit())) for token in row.select('td')[1].get_text().split('/')]
    assert actual==expected,(p['id'],actual,expected)
# Validate production metadata without changing the shipped demo files.
with tempfile.TemporaryDirectory() as d:
    temp=Path(d);(temp/'tools').mkdir();(temp/'public/js').mkdir(parents=True)
    shutil.copy(ROOT/'tools/build.py',temp/'tools/build.py');shutil.copy(ROOT/'catalog.json',temp/'catalog.json')
    subprocess.run(['python3',str(temp/'tools/build.py')],env={**os.environ,'SITE_URL':'https://example.test','PUBLIC_INDEX':'1'},check=True,capture_output=True)
    ns={'s':'http://www.sitemaps.org/schemas/sitemap/0.9'};root=ET.parse(temp/'public/sitemap.xml').getroot();assert len(root.findall('s:url',ns))==6
    doc=BeautifulSoup((temp/'public/index.html').read_text(),'html.parser');assert doc.find('link',rel='canonical')['href']=='https://example.test/';assert 'index,follow' in doc.find('meta',attrs={'name':'robots'})['content'];assert 'https://example.test/sitemap.xml' in (temp/'public/robots.txt').read_text()
print(f'OK: {len(files)} semantic pages; {link_count} internal links; {asset_count} asset references; 13 print formats; 4 packages; production sitemap/canonical/robots generation.')
