import {networkOptions} from '../watch/network.js';
// Private two-device qualification room. Games and solo save databases stay local.
// All signaling is encrypted with the invitation key; media and data use WebRTC.
import {randomId,inviteKey,validId,openConnection,makePeer,gather} from '../watch/connection.js';

const saveLimit = 1024 * 1024;
const sha = async bytes => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),
  n=>n.toString(16).padStart(2,'0')).join('');
export const cartridgeHash = sha;
export function newLinkInvite() { return {host:randomId(),key:inviteKey(),endpoint:networkOptions().endpoint}; }

export function connectRoom({invite,hosting,romHash,stream,selectStream,dualView = false,approve,receiveSave,receiveKeys,onStream,onPause,onActive,onStatus,onFinish}) {
  if (!validId(invite.host) || !/^[a-f0-9]{64}$/.test(invite.key) || !/^[a-f0-9]{64}$/.test(romHash)) throw Error('Invalid link invitation or game hash.');
  const id = hosting ? invite.host : randomId();
  let other = hosting ? null : invite.host;
  let peer,transport,channel,signal,closed=false,receiving=null,outgoing=null;
  let readyResolve,readyReject,offerRetry,answer,answerReceived=false, pairedVideo=false;
  const ready = new Promise((ok,fail)=>{readyResolve=ok;readyReject=fail;});
  // Some UI callers wait for user input before awaiting readiness.
  ready.catch(()=>{});
  const timeout = setTimeout(()=>close('Link invitation expired.'),300000);
  function close(reason='Link closed.') {
    if (closed) return;
    closed=true;
    clearTimeout(timeout);
    clearInterval(offerRetry);
    signal?.close();
    channel?.close();
    transport?.close();
    readyReject(Error(reason));
    outgoing?.reject(Error(reason));
    receiving=null;
    onPause(reason);
  }
  function send(obj) { channel.send(JSON.stringify(obj)); }
  async function process(data) {
    if (closed) return;
    if (data instanceof ArrayBuffer) {
      if (!receiving || data.byteLength === 0 || data.byteLength > 16384 ||
          receiving.used + data.byteLength > receiving.bytes.length) throw Error('Invalid save packet.');
      receiving.bytes.set(new Uint8Array(data),receiving.used);
      receiving.used += data.byteLength;
      return;
    }
    if (typeof data !== 'string' || data.length > 1024) throw Error('Invalid link message.');
    const m=JSON.parse(data);
    if (m.type === 'keys' && hosting && Number.isInteger(m.mask) && m.mask >= 0 && m.mask <= 4095) return receiveKeys(m.mask);
    if (m.type === 'finished' && !hosting && onFinish) return close('Trade finished.');
    if (m.type === 'finish' && hosting && onFinish) { void onFinish(); return; }
    if (m.type === 'pause') return onPause('Partner paused.');
    if (m.type === 'begin' && !receiving && Number.isInteger(m.size) && m.size>0 && m.size<=saveLimit &&
        /^[a-f0-9]{64}$/.test(m.digest) && m.kind === (hosting?'original':'checkpoint')) {
      receiving={kind:m.kind,digest:m.digest,bytes:new Uint8Array(m.size),used:0};
      return;
    }
    if (m.type === 'end' && receiving && receiving.used === receiving.bytes.length) {
      const file=receiving;
      receiving=null;
      if (await sha(file.bytes) !== file.digest) throw Error('Save verification failed.');
      await receiveSave(file.kind,file.bytes,file.digest);
      if (!closed) send({type:'received',digest:file.digest});
      return;
    }
    if (m.type === 'received' && outgoing?.digest === m.digest) {
      outgoing.resolve();
      outgoing=null;
      return;
    }
    throw Error('Unexpected link packet.');
  }
  function wire(ch) {
    if (channel || ch.label !== 'retro-link-v1') { ch.close(); return; }
    channel=ch;
    channel.binaryType='arraybuffer';
    // Serialize async persistence with following payloads on the ordered channel.
    let queue=Promise.resolve();
    channel.onmessage=({data})=>{ queue=queue.then(()=>process(data)).catch(e=>close(e.message)); };
    channel.onclose=()=>close('Link disconnected. Your last confirmed save remains available.');
    channel.onerror=()=>close('Link data connection failed.');
    let active=false;
    function activate() {
      if (active || closed) return;
      active=true;
      clearTimeout(timeout);
      clearInterval(offerRetry);
      signal.close();
      readyResolve();
      onActive();
    }
    channel.onopen=activate;
    if (channel.readyState === 'open') activate();
  }
  function createPeer() {
    transport=makePeer(close);
    peer=transport.peer;
    if (hosting) peer.ondatachannel=e=>wire(e.channel);
    else {
      wire(peer.createDataChannel('retro-link-v1',{ordered:true}));
      for (const kind of ['audio','video']) peer.addTransceiver(kind,{direction:'recvonly'});
      const media=new MediaStream();
      peer.ontrack=({track})=>{media.addTrack(track);onStream(media,pairedVideo);};
    }
  }
  signal=openConnection(id,invite.key,{onFailure:close,endpoint:invite.endpoint,async onReady(){
    onStatus(hosting?'Waiting for a friend.':'Connecting…');
    if (!hosting) {
      try {
        createPeer();
        const sdp=await gather(peer,await peer.createOffer());
        const offer = {action:'link',romHash,sdp,dualView};
        if (closed) return;
        offerRetry=setInterval(()=>{
          if (!closed && !answerReceived) signal.send(other,'OFFER',offer).catch(error=>{
            if (!answerReceived) close(error.message);
          });
        },3000);
        await signal.send(other,'OFFER',offer);
      } catch(error){close(error.message);}
    }
  }, async onMessage(src,m) {
    if(closed) return;
    if(hosting && m?.action==='link' && other===src) {
      if (answer) await signal.send(src,'ANSWER',answer);
      return;
    }
    if(hosting && m?.action==='link' && !other) {
      other=src;
      if(m.romHash!==romHash || !await approve(src.slice(-6))) {
        await signal.send(src,'ANSWER',{action:'declined'});
        other=null;
        onStatus('Request declined or cartridge revisions differ. Waiting for a friend.');
        return;
      }
      if(closed) return;
      createPeer();
      await peer.setRemoteDescription(m.sdp);
      if (closed) return;
      pairedVideo = m.dualView === true && Boolean(selectStream);
      const media = selectStream ? selectStream(pairedVideo) : stream;
      for(const track of media.getTracks()) {
        const sender=peer.getTransceivers().find(t=>t.receiver.track.kind===track.kind);
        if (!sender) throw Error('Missing guest media channel.');
        sender.direction='sendonly';
        await sender.sender.replaceTrack(track);
        sender.sender.setStreams(media);
      }
      answer={action:'linked',sdp:await gather(peer,await peer.createAnswer()),dualView:pairedVideo};
      await signal.send(src,'ANSWER',answer);
    } else if(!hosting && src===other) {
      if(m?.action==='declined') return close('Host declined or cartridge revisions differ.');
      if(m?.action==='linked' && !answerReceived) {
        answerReceived=true;
        pairedVideo = dualView && m.dualView === true;
        clearInterval(offerRetry);
        await peer.setRemoteDescription(m.sdp);
      }
    }
  }});
  return {ready,close,
    finish() { if (hosting && channel?.readyState === 'open') send({type:'finished'}); },
    requestFinish() { if (!hosting && channel?.readyState === 'open') send({type:'finish'}); },
    setKeys(mask) {if(!hosting && channel?.readyState==='open') send({type:'keys',mask});},
    pause() {if(channel?.readyState==='open') send({type:'pause'});onPause('Paused.');},
    async sendSave(bytes) {
      if (!(bytes instanceof Uint8Array) || !bytes.length || bytes.length>saveLimit || channel?.readyState!=='open' || outgoing) throw Error('Cannot transfer this save.');
      const snapshot = bytes.slice();
      const digest=await sha(snapshot);
      if(outgoing || closed) throw Error('Another transfer or disconnect interrupted the save.');
      let timer;
      try {
        await new Promise((resolve,reject)=>{
          outgoing={digest,resolve,reject};
          timer=setTimeout(()=>close('Partner did not confirm save storage.'),30000);
          send({type:'begin',kind:hosting?'checkpoint':'original',size:snapshot.length,digest});
          for(let pos=0;pos<snapshot.length;pos+=16384) channel.send(snapshot.slice(pos,pos+16384));
          send({type:'end'});
        });
      } finally {clearTimeout(timer);outgoing=null;}
    }
  };
}

export async function storeLinkSave(key,bytes) {
  const db=await new Promise((resolve,reject)=>{
    const open=indexedDB.open('retro-link-recovery',1);
    open.onupgradeneeded=()=>open.result.createObjectStore('saves');
    open.onsuccess=()=>resolve(open.result);
    open.onerror=()=>reject(open.error);
  });
  try {
    await new Promise((resolve,reject)=>{
      const tx=db.transaction('saves','readwrite');
      tx.objectStore('saves').put(bytes,key);
      tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);
    });
  } finally {db.close();}
}
