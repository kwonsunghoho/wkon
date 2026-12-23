import { channel, latest, handler, fromVideosTab } from './index.ts';

function entry(n: number, day: number, owner = channel) {
  const id = 'video_' + String(n).padStart(5, '0');
  return `<entry><yt:videoId>${id}</yt:videoId>
    <link rel="alternate" href="https://www.youtube.com/watch?v=${id}"/>
    <yt:channelId>${owner}</yt:channelId><title>Q&amp;A &#39;영상&#x27; ${n}</title>
    <published>2026-12-${String(day).padStart(2, '0')}T01:00:00Z</published></entry>`;
}
const now = Date.parse('2026-12-21T00:00:00Z');
Deno.test('새 영상이 첫 칸으로 들어오고 중복·타 채널·미래 시각은 제외된다', () => {
  const old = [1,3,4,2].map(n => entry(n,n)).join('');
  const base = latest('<feed>' + old + '</feed>', now);
  const result = latest('<feed>' + old + entry(5,5) + entry(5,5) + entry(6,22) + entry(7,7,'other') + '</feed>', now);
  if (result[0].title !== "Q&A '영상' 5" || JSON.stringify(result.slice(1)) !== JSON.stringify(base.slice(0,3))) throw Error('순서 오류');
});
Deno.test('쇼츠·출처 불명 링크를 건너뛰고 일반 영상만 네 편을 채운다', () => {
  const old = [1,2,3,4,5].map(n => entry(n,n)).join('');
  const shorts = entry(6,6).replace('watch?v=', 'shorts/');
  const missing = entry(7,7).replace(/<link[^>]+>/, '');
  const mixed = latest('<feed>' + shorts + missing + old + '</feed>', now);
  if (mixed.map(v=>v.id).join() !== 'video_00005,video_00004,video_00003,video_00002') throw Error('쇼츠 필터 오류');
  try { latest('<feed>' + shorts + [1,2,3].map(n => entry(n,n)).join('') + '</feed>', now); }
  catch { return; }
  throw Error('일반 영상이 부족한 목록을 허용함');
});
Deno.test('동영상 탭도 공식 채널의 최신순 일반 영상만 허용한다', () => {
  const contents = [6,5,4,3,2,1].map(n => {
    const id = 'video_0000' + n;
    const url = (n === 6 ? '/shorts/' : '/watch?v=') + id;
    return {richItemRenderer:{content:{lockupViewModel:{
      contentId:id, contentType:'LOCKUP_CONTENT_TYPE_VIDEO',
      metadata:{lockupMetadataViewModel:{title:{content:'영상 ' + n}}},
      rendererContext:{commandContext:{onTap:{innertubeCommand:{commandMetadata:{webCommandMetadata:{url}}}}}},
      contentImage:{thumbnailViewModel:{overlays:[{thumbnailBottomOverlayViewModel:{
        badges:[{thumbnailBadgeViewModel:{text:n === 5 ? '예정' : '1:02'}}]
      }}]}}
    }}}};
  });
  const grid = {contents, header:{chipBarViewModel:{chips:[{chipViewModel:{selected:true, text:'최신순'}}]}}};
  const tabRenderer = {selected:true, endpoint:{commandMetadata:{webCommandMetadata:{url:'/@monc_lab/videos'}}}, content:{richGridRenderer:grid}};
  const page = {metadata:{channelMetadataRenderer:{externalId:channel}},contents:{twoColumnBrowseResultsRenderer:{tabs:[{tabRenderer}]}}};
  const html = 'var ytInitialData = ' + JSON.stringify(page) + ';</script>';
  if (fromVideosTab(html).map(v=>v.title).join() !== '영상 4,영상 3,영상 2,영상 1') throw Error('동영상 탭 순서 오류');
  for (const invalid of [html.replace('최신순','인기순'),html.replace(channel,'other'),html.replace('/videos','/shorts')]) {
    try { fromVideosTab(invalid); } catch { continue; }
    throw Error('다른 탭 또는 정렬을 허용함');
  }
});
Deno.test('잘린 응답과 네 편 미만의 응답은 저장 전에 중단한다', () => {
  for (const xml of ['<feed>' + [1,2,3,4].map(n=>entry(n,n)).join(''), '<feed>' + entry(1,1) + '</feed>']) {
    let failed = false;
    try { latest(xml, now); } catch { failed = true; }
    if (!failed) throw Error('비정상 응답 허용');
  }
});
Deno.test('예약 작업 토큰이 없는 요청은 거부한다', async () => {
  const res = await handler(new Request('https://example.org', {method:'POST'}));
  if (res.status !== 403) throw Error('권한 오류');
});
