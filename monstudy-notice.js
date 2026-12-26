// 홈과 커뮤니티가 같은 한국 시각과 모집 상태를 사용한다.
(() => {
  const week = 7 * 24 * 60 * 60 * 1000;
  const opening = new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul', month:'numeric', day:'numeric', weekday:'short', hour:'numeric', hourCycle:'h23'
  });
  function openingText(time) {
    const parts=Object.fromEntries(opening.formatToParts(time).map(p=>[p.type,p.value]));
    const h=Number(parts.hour);
    return Number(parts.month)+'월 '+Number(parts.day)+'일('+parts.weekday+') '+(h>=12?'오후 ':'오전 ')+(h%12||12)+'시 신청 시작';
  }
  function schedule(info) {
    const now = Date.parse(info.server_time), start = Date.parse(info.opens_at);
    const current = info.enrolling;
    const isOpen = current && now < Date.parse(current.until);
    const cycle = isOpen ? current.cycle : info.cycle;
    if (!isOpen && !(info.enabled && start - week <= now && now < start)) return null;
    const month = Number(cycle.slice(5,7));
    const voting = !isOpen && info.courses?.some(c => !c.confirmed);
    return {
      title: month + '월 몬스터디 모집' + (isOpen ? ' 중' : ''),
      copy: isOpen ? '오프라인 4주 · 반별 선착순 10명'
        : openingText(start),
      action: isOpen ? '신청 가능한 반 보기' : voting ? '가능 시간 보기' : '일정 보기',
      destination: 'community.html?view=studies&study_category=interview&recruitment='+(isOpen?'open':'all'),
      refresh: isOpen ? Math.min(60000, Date.parse(current.until)-now) : start-now
    };
  }
  class MonstudyNotice extends HTMLElement {
    connectedCallback() {
      document.addEventListener('visibilitychange',this.refresh);
      window.addEventListener('pageshow',this.onReturn);
      this.refresh();
    }
    disconnectedCallback() {
      clearTimeout(this.timer);
      document.removeEventListener('visibilitychange',this.refresh);
      window.removeEventListener('pageshow',this.onReturn);
    }
    onReturn = event => { if(event.persisted)this.refresh(); };
    refresh = async () => {
      clearTimeout(this.timer);
      if(document.hidden || !this.isConnected || this.pending || !window.MONC?.sb)return;
      this.pending=true;
      try {
        const {data,error}=await MONC.sb.rpc('monstudy_monthly',{p_action:'status',p_data:{}});
        if(!this.isConnected)return;
        if(error || !data?.ok){this.replaceChildren();return;}
        const notice=schedule(data);
        if(notice)this.showNotice(notice);
        else this.replaceChildren();
        // 정각 직후 예약 실행을 기다리는 동안 다음 기수의 문구가 나오지 않게 한다.
        let delay=notice?.refresh ?? (Date.parse(data.opens_at)-Date.parse(data.server_time)-week);
        // 페이지를 계속 보고 있어도 후보 변경이나 취소로 발생한 공석을 반영한다.
        if(data.syncing)delay=5000;
        else if(data.enabled)delay=Math.min(delay,300000);
        if(delay>0)this.timer=setTimeout(this.refresh,Math.min(delay,2147483000)+250);
      }catch{
        this.replaceChildren();
      }finally{
        this.pending=false;
      }
    };
    showNotice({title,copy,action,destination}) {
      if(!this.firstElementChild)this.innerHTML=`
        <a class="ms-callout" data-home-action="home_shortcut">
          <svg class="ms-calendar" aria-hidden="true" viewBox="0 0 32 32" width="32" height="32" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <rect x="3.5" y="6" width="25" height="22" rx="4" fill="white"/>
            <path d="M10 3v6m12-6v6M4 13h24M11.5 20l3 3 6-6"/>
          </svg>
          <span class="ms-description">
            <span class="ms-headline"><strong></strong><span>재학생 전용</span></span>
            <span class="ms-date"></span>
          </span>
          <span class="ms-action"></span>
          <svg aria-hidden="true" class="ms-next" width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8"><path d="m6.5 3.5 5.5 5.5-5.5 5.5"/></svg>
        </a>`;
      this.firstElementChild.href=destination;
      this.querySelector('strong').textContent=title;
      this.querySelector('.ms-date').textContent=copy;
      this.querySelector('.ms-action').textContent=action;
    }
  }
  customElements.define('monstudy-notice',MonstudyNotice);
})();
