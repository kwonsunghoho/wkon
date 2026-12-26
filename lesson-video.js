// 강의 원본과 같은 시간축의 웹 재생본을 만든다. 원본 파일을 통째로 메모리에 올리지 않는다.
window.MONCLessonVideo = (() => {
  'use strict';
  const MiB = 1024 * 1024;
  let aacReady = false;

  // 큰 강의는 브라우저의 비공개 임시 파일에 나눠 쓰고 전송 직후 지운다.
  async function outputTarget(lib, expected) {
    if (expected > 32 * MiB && navigator.storage?.getDirectory) {
      try {
        const root = await navigator.storage.getDirectory();
        const dir = await root.getDirectoryHandle('monc-lesson-tmp', {create:true});
        for await (const [name] of dir.entries()) {
          const match = /^(\d+)-[a-f0-9-]+\.mp4$/.exec(name);
          if (match && Date.now()-Number(match[1]) > 86400000) await dir.removeEntry(name).catch(()=>{});
        }
        const name = Date.now()+'-'+crypto.randomUUID()+'.mp4';
        const handle = await dir.getFileHandle(name,{create:true});
        let stream;
        try {
          stream = await handle.createWritable();
          const target = new lib.StreamTarget(stream,{chunked:true,chunkSize:2*MiB});
          return {target, file:()=>handle.getFile(), async dispose(){
            await stream.abort().catch(()=>{});
            await dir.removeEntry(name).catch(()=>{});
          }};
        } catch (error) {
          await stream?.abort().catch(()=>{});
          await dir.removeEntry(name).catch(()=>{});
          throw error;
        }
      } catch { /* 임시 디스크를 지원하지 않는 브라우저는 작은 파일만 메모리에서 처리한다. */ }
    }
    if (expected > 220 * MiB) throw Error('temporary space');
    const target = new lib.BufferTarget();
    return {target, file:()=>new File([target.buffer],'lesson.mp4',{type:'video/mp4'}), async dispose(){}};
  }

  async function fastStart(file) {
    const head = await file.slice(0,4096).arrayBuffer(), view = new DataView(head);
    for (let i=0;i+8<=head.byteLength;) {
      const type=view.getUint32(i+4), length=view.getUint32(i);
      if (type===0x6d6f6f76) return true; // moov
      if (type===0x6d646174 || length<8) break; // mdat
      i+=length;
    }
    return false;
  }

  async function convert(file,signal,report) {
    const lib=await import('./vendor/wonder-video-codecs.mjs?v=1.66.5-stream');
    signal.throwIfAborted();
    const input=new lib.Input({source:new lib.BlobSource(file),formats:[lib.MP4,lib.WEBM]});
    let sink, kept=false;
    try {
      const [v,a,duration]=await Promise.all([input.getPrimaryVideoTrack(),input.getPrimaryAudioTrack(),input.computeDuration()]);
      if (!v || !Number.isFinite(duration) || duration<=0) throw Error('invalid input');
      const [width,height,codec,sound,stats]=await Promise.all([v.getDisplayWidth(),v.getDisplayHeight(),v.getCodec(),a?.getCodec(),v.computePacketStats(90)]);
      const scale=Math.min(1,720/Math.min(width,height),1280/Math.max(width,height));
      const fit=n=>Math.max(2,2*Math.round(n*scale/2));
      const rate=file.size*8/duration;
      const compatible=codec==='avc' && (!a || sound==='aac') && scale===1 && stats.averagePacketRate<=31;
      const small=compatible && rate<=1350000;
      if (small && await fastStart(file)) return null;
      const video=small?{codec:'avc'}:{
        codec:'avc',forceTranscode:true,width:fit(width),height:fit(height),fit:'contain',
        quality:new lib.Quality({bitrate:Math.min(1150000,Math.max(340000,Math.floor(rate*.8)))}),
        keyFrameInterval:2,...(stats.averagePacketRate>30.1?{frameRate:30}:{})
      };
      const audio={codec:'aac'};
      if (a && sound!=='aac') {
        const settings={numberOfChannels:Math.min(2,await a.getNumberOfChannels()),sampleRate:48000,quality:new lib.Quality({bitrate:96000})};
        if (!aacReady && !await lib.canEncodeAudio('aac',settings)) {
          lib.registerAacEncoder();aacReady=true;
        }
        Object.assign(audio,settings);
      }
      signal.throwIfAborted();
      sink=await outputTarget(lib,Math.ceil(duration*1400000/8));
      const output=new lib.Output({target:sink.target,format:new lib.Mp4OutputFormat({fastStart:'reserve'})});
      const job=await lib.Conversion.init({input,output,video,audio,tracks:'primary',tags:{},showWarnings:false});
      if (!job.isValid || !job.utilizedTracks.includes(v) || (a&&!job.utilizedTracks.includes(a))) throw Error('unsupported codec');
      const cancel=()=>job.cancel().catch(()=>{});
      job.onProgress=ratio=>{if(!signal.aborted)report(Math.min(99,Math.floor(100*ratio)));};
      signal.throwIfAborted();
      signal.addEventListener('abort',cancel,{once:true});
      try { await job.execute(); } finally { signal.removeEventListener('abort',cancel); }
      signal.throwIfAborted();
      const playback=await sink.file();
      if (!playback.size || playback.size>2048*MiB || !await fastStart(playback)) throw Error('invalid output');
      const check=new lib.Input({source:new lib.BlobSource(playback),formats:[lib.MP4]});
      try {
        const [picture,track,seconds]=await Promise.all([check.getPrimaryVideoTrack(),check.getPrimaryAudioTrack(),check.computeDuration()]);
        if (!picture || await picture.getCodec()!=='avc' || (a&&(!track||await track.getCodec()!=='aac')) ||
            !Number.isFinite(seconds) || Math.abs(seconds-duration)>.5) throw Error('output mismatch');
      } finally { check.dispose(); }
      if (compatible && playback.size>=file.size && await fastStart(file)) return null;
      kept=true;
      return {file:playback,dispose:sink.dispose};
    } finally {
      input.dispose();
      if (!kept) await sink?.dispose();
    }
  }

  async function prepare(file,signal,report) {
    report(0);
    try { return await convert(file,signal,report); }
    catch (error) {
      signal.throwIfAborted();
      if (!confirm('이 기기에서 강의 압축을 완료하지 못했습니다. 원본만 올리면 재생이 늦어질 수 있습니다. 원본만 저장할까요?')) {
        throw new DOMException('업로드를 취소했습니다. 기존 영상은 유지됩니다.','AbortError');
      }
      return null;
    }
  }
  return {prepare};
})();
