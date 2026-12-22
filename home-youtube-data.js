export const watchUrl = id => 'https://www.youtube.com/watch?v=' + id;
export const posterUrl = (id, large = false) => 'https://i.ytimg.com/vi/' + id + (large ? '/maxresdefault.jpg' : '/hqdefault.jpg');

export async function readVideos() {
  const {data, error} = await window.MONC.sb.from('site_config')
    .select('value,updated_at').eq('key', 'home_youtube_videos').maybeSingle();
  if (error) throw error;
  const list = data?.value;
  if (!Array.isArray(list) || list.length !== 4 || list.some(v =>
    typeof v?.id !== 'string' || !/^[\w-]{11}$/.test(v.id) || typeof v.title !== 'string' || !v.title.trim()
  ) || new Set(list.map(v => v.id)).size !== 4) throw Error('유튜브 목록을 확인할 수 없습니다.');
  return {videos: list, checkedAt: data.updated_at};
}
