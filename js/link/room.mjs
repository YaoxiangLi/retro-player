import {networkOptions} from '../watch/network.js';
// Private two-device qualification room. Games and solo save databases stay local.
// All signaling is encrypted with the invitation key; media and data use WebRTC.
import {randomId,inviteKey,validId,openConnection,makePeer,gather} from '../watch/connection.js';

const saveLimit = 1024 * 1024;
const sha = async bytes => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),
  n=>n.toString(16).padStart(2,'0')).join('');
export const cartridgeHash = sha;
export function newLinkInvite() { return {host:randomId(),key:inviteKey(),endpoint:networkOptions().endpoint}; }

export function connectRoom({invite,hosting,romHash,stream,selectStream,dualView = false,approve,receiveSave,receiveKeys,onStream,onPause,onActive,onStatus,onFinish,onPaused,confirmRestore,consented = false}) {
  if (!validId(invite.host) || !/^[a-f0-9]{64}$/.test(invite.key) || !/^[a-f0-9]{64}$/.test(romHash)) throw Error('Invalid link invitation or game hash.');
  const id = hosting ? invite.host : randomId();
  let other = hosting ? null : invite.host;
  let peer,transport,channel,signal,closed=false,receiving=null,outgoing=null;
  let finishAck,finishTimer,finishPromise,confirmed=false,requested=false,paused=false,finalDigest=null;
  let readyResolve,readyReject,offerRetry,answer,answerReceived=false, pairedVideo=false;
  const declined = new Set();
  const ready = new Promise((ok,fail)=>{readyResolve=ok;readyReject=fail;});
  // Some UI callers wait for user input before awaiting readiness.
  ready.catch(()=>{});
  const timeout = setTimeout(()=>close('Link invitation expired.'),300000);
  function close(reason='Link closed.') {
    if (closed) return;
    closed=true;
    if (hosting) receiveKeys?.(0);
    clearTimeout(timeout);
    clearInterval(offerRetry);
    clearTimeout(finishTimer);
    finishAck?.reject(Error(reason));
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
    if (m.type === 'keys' && hosting && Number.isInteger(m.mask) && m.mask >= 0 && m.mask <= 1023) return receiveKeys(m.mask);
    if (m.type === 'finished' && !hosting && finalDigest && m.digest===finalDigest) {
      if (!confirmed) await confirmRestore(finalDigest);
      if (closed) return;
      confirmed=true;
      send({type:'finished-ack',digest:finalDigest});
      return;
    }
    if (m.type === 'finished-ack' && hosting && finalDigest && m.digest===finalDigest) { finishAck?.resolve(); return; }
    if (m.type === 'finish' && hosting && onFinish) { void onFinish(); return; }
    if (m.type === 'pause-request' && hosting && typeof m.value === 'boolean') return setPaused(m.value);
    if (!hosting && (m.type === 'pause' || m.type === 'resume')) {
      paused = m.type === 'pause';
      onPaused?.(paused);
      return;
    }
    if (m.type === 'begin' && !receiving && Number.isInteger(m.size) && m.size>0 && m.size<=saveLimit &&
        /^[a-f0-9]{64}$/.test(m.digest) && (hosting ? m.kind === 'original' : ['checkpoint','final'].includes(m.kind))) {
      receiving={kind:m.kind,digest:m.digest,bytes:new Uint8Array(m.size),used:0};
      return;
    }
    if (m.type === 'end' && receiving && receiving.used === receiving.bytes.length) {
      const file=receiving;
      receiving=null;
      if (await sha(file.bytes) !== file.digest) throw Error('Save verification failed.');
      await receiveSave(file.kind,file.bytes,file.digest);
      if (file.kind === 'final') finalDigest=file.digest;
      if (!closed) send({type:'received',digest:file.digest});
      return;
    }
    if (m.type === 'received' && outgoing?.digest === m.digest) {
      outgoing.resolve();
      outgoing=null;
      return;
    }
    if (['begin','end','keys','received'].includes(m.type)) throw Error('Invalid link packet.');
    // Unknown extension messages do not invalidate an ordered transfer.
  }
  function setPaused(value) {
    if (channel?.readyState !== 'open' || paused === value) return;
    if (!hosting) { send({type:'pause-request',value}); return; }
    paused=value;
    send({type:value?'pause':'resume'});
    onPaused?.(paused);
  }
  function wire(ch) {
    if (channel || ch.label !== 'retro-link-v1') { ch.close(); return; }
    channel=ch;
    channel.binaryType='arraybuffer';
    // Serialize async persistence with following payloads on the ordered channel.
    let queue=Promise.resolve();
    channel.onmessage=({data})=>{ queue=queue.then(()=>process(data)).catch(e=>close(e.message)); };
    channel.onclose=()=>close(confirmed ? 'Trade finished.' : 'Link disconnected. Your last stored checkpoint is retained.');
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
        const offer = {action:'link',version:3,consented,romHash,sdp,dualView};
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
    if (src===other && m?.action==='cancel') return close('Your friend cancelled the invitation.');
    if (hosting && m?.action==='link' && declined.has(src)) {
      await signal.send(src,'ANSWER',{action:'declined'});
      return;
    }
    if(hosting && m?.action==='link' && other===src) {
      if (answer) await signal.send(src,'ANSWER',answer);
      return;
    }
    if(hosting && m?.action==='link' && !other) {
      other=src;
      const allowed=m.version===3 && m.consented===true && m.romHash===romHash && await approve(src.slice(-6));
      if (closed) return;
      if(!allowed) {
        declined.add(src);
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
      answer={action:'linked',version:3,sdp:await gather(peer,await peer.createAnswer()),dualView:pairedVideo};
      await signal.send(src,'ANSWER',answer);
    } else if(!hosting && src===other) {
      if(m?.action==='declined') return close('Host declined or cartridge revisions differ.');
      if(m?.action==='linked' && !answerReceived) {
        if (m.version !== 3) return close('Both players must refresh to the current trade protocol.');
        answerReceived=true;
        pairedVideo = dualView && m.dualView === true;
        clearInterval(offerRetry);
        await peer.setRemoteDescription(m.sdp);
      }
    }
  }});
  return {ready,close,
    cancel() {
      if (closed) return;
      if (other && !channel && signal) {
        signal.send(other,hosting?'ANSWER':'OFFER',{action:'cancel'}).finally(()=>close()).catch(()=>close());
      } else if (!hosting && channel?.readyState==='connecting') {
        signal.send(other,'OFFER',{action:'cancel'}).finally(()=>close()).catch(()=>close());
      } else close();
    },
    finish() {
      if (finishPromise) return finishPromise;
      if (!hosting || !finalDigest || channel?.readyState !== 'open') throw Error('Final save unavailable for confirmation.');
      finishPromise = new Promise((resolve,reject)=>{
        finishAck={resolve,reject};
        finishTimer=setTimeout(()=>close('Final acknowledgment timed out. Checkpoints retained.'),150000);
        send({type:'finished',digest:finalDigest});
      });
      return finishPromise;
    },
    requestFinish() {
      if (hosting || requested || closed) return;
      send({type:'finish'});
      requested=true;
      finishTimer=setTimeout(()=>close('Host did not confirm completion. Checkpoints retained.'),180000);
    },
    setKeys(mask) {
      if (hosting || closed) return false;
      try {
        if (channel?.readyState!=='open') throw Error('Link disconnected during input.');
        send({type:'keys',mask});
        return true;
      } catch (error) { close(error.message); return false; }
    },
    pause(value = true) { setPaused(value); },
    async sendSave(bytes,kind = hosting?'checkpoint':'original') {
      if (!(bytes instanceof Uint8Array) || !bytes.length || bytes.length>saveLimit || channel?.readyState!=='open' || outgoing) throw Error('Cannot transfer this save.');
      const snapshot = bytes.slice();
      const digest=await sha(snapshot);
      if(outgoing || closed) throw Error('Another transfer or disconnect interrupted the save.');
      let timer;
      try {
        await new Promise((resolve,reject)=>{
          outgoing={digest,resolve,reject};
          timer=setTimeout(()=>close('Partner did not confirm save storage.'),30000);
          send({type:'begin',kind,size:snapshot.length,digest});
          for(let pos=0;pos<snapshot.length;pos+=16384) channel.send(snapshot.slice(pos,pos+16384));
          send({type:'end'});
        });
        if (kind==='final') finalDigest=digest;
      } finally {clearTimeout(timer);outgoing=null;}
    }
  };
}

export {storeLinkSave} from '../storage/guest-copies.js';
