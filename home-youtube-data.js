import { ytId } from './wonder-common.js';

export const limit = 4;
export const configKey = 'home_youtube_videos';
export const initialVideos = [
  { id: '0YoZztMCVA0', title: '에어로케이 승무원 면접에서 위스키를 팔아보라고요?' },
  { id: 'yShsxZOB2j0', title: '질문의 의도를 읽어야 좋은 답변이 나온다 I 대한항공 임원면접 핵심기출문제 분석' },
  { id: '2OznUzY6bcg', title: '면접 준비 할 때 꼭 따라해 보세요 I 스피치&보이스 연습법 공개' }
];

const validId = /^[A-Za-z0-9_-]{11}$/;
export const watchUrl = id => 'https://www.youtube.com/watch?v=' + id;
export const posterUrl = (id, large = false) => 'https://i.ytimg.com/vi/' + id + (large ? '/maxresdefault.jpg' : '/hqdefault.jpg');

export function videoId(input) {
  const text = String(input || '').trim();
  if (validId.test(text)) return text;
  try {
    const url = new URL(text);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return '';
    url.pathname = url.pathname.replace(/\/$/, '');
    if (['youtube.com','www.youtube.com','m.youtube.com'].includes(url.hostname)) {
      url.pathname = url.pathname.replace(/^\/live\//, '/embed/');
    }
    return ytId(url.href);
  } catch {
    return '';
  }
}

export function validateVideos(list) {
  if (!Array.isArray(list) || list.length > limit) throw Error('영상은 네 편까지 저장할 수 있습니다.');
  const seen = new Set();
  return list.map((video, index) => {
    const position = (index + 1) + '번째 영상';
    if (!validId.test(video?.id || '')) throw Error(position + '의 유튜브 링크를 확인해 주세요.');
    if (seen.has(video.id)) throw Error('같은 영상이 두 번 들어갔습니다. ' + position + '을 확인해 주세요.');
    const title = typeof video.title === 'string' ? video.title.trim() : '';
    if (!title || title.length > 120) throw Error(position + '의 제목을 1~120자로 입력해 주세요.');
    seen.add(video.id);
    return {id: video.id, title};
  });
}

function table() {
  if (!window.MONC?.sb) throw Error('영상 설정에 연결하지 못했습니다.');
  return window.MONC.sb.from('site_config');
}

export async function readVideos() {
  const {data, error} = await table().select('value,updated_at').eq('key', configKey).maybeSingle();
  if (error) throw error;
  return data ? {videos: validateVideos(data.value), version: data.updated_at}
              : {videos: validateVideos(initialVideos), version: null};
}

export async function saveVideos(list, version) {
  const videos = validateVideos(list);
  const write = version === null
    ? table().insert({key: configKey, value: videos})
    : table().update({value: videos}).eq('key', configKey).eq('updated_at', version);
  const {data, error} = await write.select('updated_at').maybeSingle();
  if (data?.updated_at && !error) return {videos, version: data.updated_at};
  // 최초 등록 경합이나 응답 유실 뒤 같은 내용을 다시 저장해도 결과를 보존한다.
  const latest = await readVideos();
  if (latest.version !== null && JSON.stringify(latest.videos) === JSON.stringify(videos)) return latest;
  if (latest.version !== version || error?.code === '23505') {
    const conflict = Error('다른 화면에서 먼저 저장했습니다. 저장된 목록을 다시 확인해 주세요.');
    conflict.code = 'home_video_conflict';
    throw conflict;
  }
  throw Error('저장하지 못했습니다. 관리자 로그인과 연결 상태를 확인해 주세요.');
}

export async function titleFor(id, signal) {
  const known = initialVideos.find(v => v.id === id);
  if (known) return known.title;
  const url = new URL('https://www.youtube.com/oembed');
  url.searchParams.set('url', watchUrl(id));
  url.searchParams.set('format', 'json');
  const response = await fetch(url, {credentials: 'omit', referrerPolicy: 'no-referrer', signal});
  if (!response.ok) throw Error('제목을 불러오지 못했습니다.');
  const data = await response.json();
  if (typeof data.title !== 'string' || !data.title.trim()) throw Error('제목이 없습니다.');
  return data.title.trim().slice(0, 120);
}
