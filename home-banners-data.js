import {isWonderCourse, page} from './wonder-common.js';

export const configKey = 'home_banners';
const modes = ['tabs', 'peek', 'auto', 'list'];
const text = value => typeof value === 'string' ? value.trim() : '';

// 설정과 포스터는 홈에서 내린 뒤에도 공개 주소로 읽을 수 있다.
const privateLink = /open\.kakao\.com|[?&#](?:access_token|refresh_token|token(?:_hash)?|password|passwd|secret|apikey|api_key|signature|x-amz-signature|code|invite_code|participation_code)=/i;
function publicUrl(value, poster) {
  const raw = text(value);
  if (!raw || /[\s\\\x00-\x1f\x7f]/.test(raw) || raw.startsWith('//')) return false;
  try {
    const url = new URL(raw, 'https://monc.ai.kr/');
    if (url.protocol !== 'https:' || url.username || url.password) return false;
    if (privateLink.test(url.hostname) || privateLink.test(decodeURIComponent(raw))) return false;
    if (/^https:\/\/[^/]/i.test(raw)) return true;
    if (url.origin !== 'https://monc.ai.kr' || /^[a-z][\w+.-]*:/i.test(raw)) return false;
    if (poster) return /^\/images\/.+\.(?:jpe?g|png|webp)$/i.test(url.pathname);
    return /^(?:[/?#]|\.\.?\/|[\w-]+\/|[\w-]+\.html?(?:[?#]|$))/i.test(raw);
  } catch {
    return false;
  }
}

export const isBannerHref = value => publicUrl(value, false);
export const isPosterUrl = value => publicUrl(value, true);

export function validateBanners(value) {
  if (!modes.includes(value?.mode) || !Array.isArray(value.items)) throw Error('배너 표시 방식과 목록을 확인해 주세요.');
  const ids = new Set();
  const items = value.items.map((item, index) => {
    function invalid(field, reason) {
      throw Object.assign(Error((index + 1) + '번째 배너의 ' + reason), {index, field});
    }
    const id = text(item?.id);
    if (!/^[a-z0-9_-]+$/i.test(id) || ids.has(id)) invalid('id', '식별자가 없거나 중복됩니다.');
    ids.add(id);
    const program = text(item.program);
    if (program && !/^[a-z0-9][a-z0-9-]{1,60}$/.test(program)) invalid('program', '기수를 확인해 주세요.');
    const title = text(item.title);
    const description = text(item.description);
    const poster = text(item.poster);
    const href = text(item.href);
    const label = text(item.label) || (program ? '' : '자세히 보기');
    if (!title || title.length > 40) invalid('title', '제목을 1~40자로 입력해 주세요.');
    if (description.length > 80) invalid('description', '설명을 80자 이내로 입력해 주세요.');
    if (label.length > 18) invalid('label', '버튼 문구를 18자 이내로 입력해 주세요.');
    for (const [key, copy] of Object.entries({title,description,label})) {
      if (privateLink.test(copy)) invalid(key, '문구에 비공개 주소를 넣을 수 없습니다.');
    }
    if (!isPosterUrl(poster)) invalid('poster', '포스터 파일이나 공개 HTTPS 이미지 주소를 확인해 주세요.');
    if (!isBannerHref(href)) invalid('href', '연결 링크에 사이트 내 경로나 공개 HTTPS 주소를 입력해 주세요.');
    if (typeof item.visible !== 'boolean') invalid('visible', '홈 표시 여부를 확인해 주세요.');
    return {id, title, description, poster, href, label, visible: item.visible, program};
  });
  return {mode: value.mode, items};
}

function client() {
  if (!window.MONC?.sb) throw Error('배너 설정에 연결하지 못했습니다.');
  return window.MONC.sb;
}

function initialBanners(groups) {
  const pinned = groups.find(g => g.slug === 'wonder-1' && g.phase !== 'draft' && isWonderCourse(g));
  const programs = groups.filter(g => g.open && g !== pinned && g.phase !== 'draft');
  if (pinned) programs.unshift(pinned);
  const items = programs.map(g => ({
    id: 'program-' + g.slug,
    title: (text(g.name).replace(/\s+모집$/, '') || '프로그램').slice(0, 40),
    description: '',
    poster: isWonderCourse(g) || g.name?.includes('원더몬크')
      ? 'images/home-recruit-wonder.webp?v=engine-1' : 'images/home-handwriting.webp',
    href: page(g.slug),
    label: '',
    visible: true,
    program: g.slug
  }));
  return validateBanners({mode: 'tabs', items});
}

async function storedBanners() {
  const {data, error} = await client().from('site_config').select('value,updated_at').eq('key', configKey).maybeSingle();
  if (error) throw Error('배너 목록을 불러오지 못했습니다. 다시 시도해 주세요.');
  return data ? {...validateBanners(data.value), version: data.updated_at} : null;
}

export async function readBanners(catalogPromise) {
  // 저장본이 빈 목록이어도 모집 정보로 덮어쓰지 않는다.
  const saved = await storedBanners();
  if (saved) return saved;
  const {data, error} = await (catalogPromise ?? client().rpc('wonder_catalog', {p_slug: ''}));
  if (error || !Array.isArray(data)) throw Error('기존 프로그램을 불러오지 못했습니다. 다시 시도해 주세요.');
  return {...initialBanners(data), version: null};
}

export async function saveBanners(input, version) {
  const value = validateBanners(input);
  const table = client().from('site_config');
  const write = version === null
    ? table.insert({key: configKey, value})
    : table.update({value}).eq('key', configKey).eq('updated_at', version);
  const {data, error} = await write.select('updated_at').maybeSingle();
  if (data?.updated_at && !error) return {...value, version: data.updated_at};
  // 다른 화면과의 경합, 저장 직후 응답 유실을 구별한다.
  const latest = await storedBanners();
  if (latest && latest.mode === value.mode && JSON.stringify(latest.items) === JSON.stringify(value.items)) return latest;
  if ((latest?.version ?? null) !== version || error?.code === '23505') {
    throw Object.assign(Error('다른 화면에서 먼저 저장했습니다. 저장본을 다시 확인해 주세요.'), {code:'home_banner_conflict'});
  }
  throw Error('배너를 저장하지 못했습니다. 관리자 로그인과 연결 상태를 확인해 주세요.');
}

const imageTypes = {
  'image/jpeg': {ext: 'jpg', signature: /^\xff\xd8\xff/},
  'image/png': {ext: 'png', signature: /^\x89PNG\r\n\x1a\n/},
  'image/webp': {ext: 'webp', signature: /^RIFF[\s\S]{4}WEBP/}
};

export async function uploadPoster(file) {
  const type = imageTypes[file?.type];
  if (!type || !file.size || file.size > 8 * 1024 * 1024) {
    throw Error('8MB 이하의 JPG·PNG·WebP 포스터를 선택해 주세요.');
  }
  const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  if (!type.signature.test(String.fromCharCode(...header))) throw Error('포스터 파일 형식을 확인해 주세요.');
  const source = URL.createObjectURL(file);
  try {
    const preview = new Image();
    preview.src = source;
    await preview.decode();
  } catch {
    throw Error('이미지를 열 수 없습니다. 다른 포스터를 선택해 주세요.');
  } finally {
    URL.revokeObjectURL(source);
  }
  const bucket = client().storage.from('lecture-images');
  const key = 'home-banners/' + crypto.randomUUID() + '.' + type.ext;
  const {error} = await bucket.upload(key, file, {contentType: file.type, upsert: false});
  if (error) throw Error('포스터를 올리지 못했습니다. 관리자 로그인과 연결 상태를 확인해 주세요.');
  const url = bucket.getPublicUrl(key).data.publicUrl;
  if (!isPosterUrl(url)) throw Error('업로드한 포스터의 공개 주소를 확인해 주세요.');
  return url;
}
