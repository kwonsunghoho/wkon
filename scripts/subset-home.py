"""홈 글꼴을 자주 쓰는 글자와 나머지 조각으로 분리한다. python -m pip install fonttools brotli"""
from pathlib import Path
from collections import Counter
import io
import re
import runpy
from fontTools.ttLib import TTFont
from fontTools.subset import Options, Subsetter

ROOT = Path(__file__).resolve().parent.parent
FONTS = ROOT / 'fonts' / 'classroom'
compress = runpy.run_path(str(ROOT / 'scripts' / 'subset-suit.py'))['compress']
raw = (FONTS / 'PretendardVariable.woff2').read_bytes()
source = TTFont(io.BytesIO(raw))
codes = set(source.getBestCmap())
freq = Counter()
# 동적 게시물에도 자주 나오는 한글을 첫 조각에 넣고, 드문 글자는 유니코드 순으로 모은다.
for name in ['*.html', '*.js']:
    for file in sorted(ROOT.glob(name)):
        freq.update(ord(ch) for ch in file.read_text(encoding='utf8') if '가' <= ch <= '힣')
common = {c for c, _ in freq.most_common(1500)} | set(range(256))
for name in ['index.html', 'nav.js', 'wonder-entry.js', 'home-*.js', 'researchers-data.js']:
    for file in sorted(ROOT.glob(name)):
        common.update(map(ord, file.read_text(encoding='utf8')))
common &= codes
rare = sorted(codes - common)
groups = [sorted(common)] + [rare[i:i+850] for i in range(0, len(rare), 850)]
css = []
for i, group in enumerate(groups):
    font = TTFont(io.BytesIO(raw))
    opt = Options()
    opt.layout_features = ['*']
    opt.name_IDs += [0, 8, 9, 13, 14]
    sub = Subsetter(options=opt)
    sub.populate(unicodes=group)
    sub.subset(font)
    # 변경본은 OFL 예약 이름과 별도의 이름을 사용하고 저작권·라이선스를 보존한다.
    names = {1:'MONC Home', 3:'MONCHome-'+str(i), 4:'MONC Home', 6:'MONCHome', 16:'MONC Home', 25:'MONCHome'}
    for rec in font['name'].names:
        if rec.nameID in names:
            rec.string = names[rec.nameID].encode(rec.getEncoding())
    file = FONTS / ('home-%02d.woff2' % i)
    font.save(file)
    check = TTFont(file)
    assert set(check.getBestCmap()) == set(group) and 'fvar' in check
    assert 'Pretendard' not in check['name'].getDebugName(1)
    css.append('@font-face{font-family:"MONC Home";font-weight:45 920;font-style:normal;font-display:swap;'
               'src:url("fonts/classroom/%s") format("woff2");unicode-range:%s;}' % (file.name, compress(group)))
assert sum(map(len,groups)) == len(codes)
path = ROOT / 'home-programs.css'
original = path.read_text(encoding='utf8')
body = original[original.index('.home-programs-page {'):].replace('"Pretendard Variable"', '"MONC Home"')
path.write_text('/* scripts/subset-home.py 생성 · fonts/classroom/Pretendard-LICENSE.txt */\n' +
                '\n'.join(css) + '\n' + body, encoding='utf8')
(ROOT / 'course-font.css').write_text(path.read_text(encoding='utf8').split('.home-programs-page {')[0], encoding='utf8')
print('글자',len(codes),'조각', len(groups), '첫 파일', (FONTS / 'home-00.woff2').stat().st_size)
