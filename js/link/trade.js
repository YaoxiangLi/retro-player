import {t} from '../ui/language.js';
import {createRoomInvitation, decodeRoomInvitation, formatRoomInvitation} from '../watch/room-invite.js';
import {openGbaLink} from './gba.mjs';
import {guestInput,remoteInput,bindInterruptions} from './guest-input.mjs';
import {cleanGuestCopies} from '../storage/guest-copies.js';
import {connectRoom,storeLinkSave} from './room.mjs';
import {getROM} from '../rom/rom-manager.js';
import {readGbaSave,validGbaSave,storeTradeProgress,pendingCheckpoint,preserveOriginal,checkpointRecord,digest} from '../storage/trade-saves.js';

const $ = id => document.getElementById(id);
export function openTrade(game, token, pauseSolo, resume, restoreGuest) {
  const hosting = !token;
  const events = new AbortController();
  const options = {signal:events.signal};
  const status = text => { $('linkStatus').textContent = t(text); };
  let meta, decision, paused=false;
  function ask(message) {
    status(message);
    $('linkConsent').hidden=false;
    return new Promise(resolve=>{
      decision = yes=>{
        clearTimeout(deadline);
        decision=null;
        $('linkConsent').hidden=true;
        resolve(yes);
      };
      const deadline=setTimeout(()=>decision?.(false),300000);
      $('linkAllow').onclick=()=>decision?.(true);
      $('linkDeny').onclick=()=>decision?.(false);
    });
  }
  let disposed = false, saving, finishing = false, interval, last, candidate;
  $('linkButtons').replaceChildren();
  for (const id of ['linkConsent','linkPause','linkInvite','linkButtons','tradeStage','display','viewer']) $(id).hidden = true;
  $('linkLeave').disabled = false;
  const hostScreen = $('display');
  const stage = $('tradeStage');
  const guestScreen = document.createElement('canvas');
  guestScreen.width = 240;
  guestScreen.height = 160;
  const buttons = ['A','B','Select','Start','Right','Left','Up','Down','R','L'];
  const keyboard = ['KeyZ','KeyX','Backspace','Enter','ArrowRight','ArrowLeft','ArrowUp','ArrowDown','KeyS','KeyA'];
  const gamepad = [0,1,8,9,15,14,12,13,5,4];
  let party, emulator, context, keyboardMask = 0, touchMask = 0;
  const remote = remoteInput();
  let clock = 0, running = false, queues;
  let guestStream;
  function setBit(mask, index, pressed) {
    return pressed ? mask | (1 << index) : mask & ~(1 << index);
  }
  const input = guestInput(mask=>party?.setKeys(mask));
  function interrupt() {
    keyboardMask = touchMask = 0;
    input.interrupt();
  }
  function handleKey(event) {
    const index = keyboard.indexOf(event.code);
    if (!running || paused || finishing || input.suspended || event.repeat || index === -1 || event.target.closest('input,textarea') ||
        (event.code === 'Enter' && event.target.closest('button'))) return;
    event.preventDefault();
    keyboardMask = setBit(keyboardMask,index,event.type === 'keydown');
  }
  window.addEventListener('keydown',handleKey,options);
  window.addEventListener('keyup',handleKey,options);
  bindInterruptions(window,document,interrupt,()=>{ if (!paused && !finishing) input.resume(); },options);
  for (const [index,label] of buttons.entries()) {
    const button = document.createElement('button');
    button.textContent = ({Left:'←',Right:'→',Up:'↑',Down:'↓'})[label] || t(label);
    button.setAttribute('aria-label',t(label));
    button.style.setProperty('--control',label.toLowerCase());
    button.onpointerdown = event => {
      if (input.suspended || paused || finishing) return;
      button.setPointerCapture(event.pointerId);
      touchMask = setBit(touchMask,index,true);
    };
    button.onlostpointercapture = () => {touchMask = setBit(touchMask,index,false);};
    $('linkButtons').append(button);
  }
  function drawScreens() {
    const host = new ImageData(emulator.pixels(0),240,160);
    const guest = new ImageData(emulator.pixels(1),240,160);
    const local = hostScreen.getContext('2d');
    const remote = guestScreen.getContext('2d');
    local.putImageData(host,0,0);
    remote.putImageData(guest,0,0);
    if (stage) local.putImageData(guest,240,0);
    if (guestScreen.width === 480) remote.putImageData(host,240,0);
  }
  function showScreens(dual) {
    if (!stage) return;
    stage.hidden = false;
    stage.classList.toggle('single', !dual);
    $('screenLabels').hidden = !dual;
  }
  function stopCapture() {
    guestStream?.getTracks().forEach(track=>track.stop());
    guestStream = null;
  }
  function audio(player) {
    const {samples,rate} = emulator.audio(player);
    if (!samples.length || context.state === 'suspended') return;
    const buffer = context.createBuffer(2,samples.length/2,rate);
    for (const channel of [0,1]) {
      const target = buffer.getChannelData(channel);
      for (let i=0;i<target.length;i++) target[i] = samples[i*2+channel]/32768;
    }
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(queues[player].target);
    const start = Math.max(context.currentTime + 0.02,queues[player].next);
    source.start(start);
    queues[player].next = start + buffer.duration;
  }
  function tick(now) {
    if (!running) return;
    if (paused) { requestAnimationFrame(tick); return; }
    let pad;
    try { pad = Array.from(navigator.getGamepads?.() || []).find(Boolean); } catch {}
    if (pad) touchMask = 0;
    $('linkButtons').hidden = Boolean(pad);
    const padMask = gamepad.reduce((mask,index,i)=>setBit(mask,i,pad?.buttons[index]?.pressed),0);
    const mask = input.suspended ? 0 : keyboardMask | touchMask | input.pad(padMask);
    if (hosting && now >= clock) {
      clock = Math.max(clock + 1000/59.73,now-50);
      emulator.setKeys(0,mask);
      emulator.setKeys(1,remote.current(now));
      emulator.step();
      drawScreens();
      audio(0);
      audio(1);
    } else if (!hosting) {
      input.sample(mask,now);
    }
    requestAnimationFrame(tick);
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    interrupt();
    remote.receive(0,performance.now());
    running = false;
    decision?.(false);
    events.abort();
    clearInterval(interval);
    party?.cancel();
    emulator?.close();
    stopCapture();
    $('viewer').srcObject = null;
    context?.close().catch(error=>console.warn('Trade audio cleanup failed',error.name));
    return saving;
  }
  function leave(message) {
    if (disposed) return;
    dispose();
    if (saving) saving.then(()=>resume(message),error=>resume(error.message));
    else resume(message);
  }
  const same = (a,b) => a?.length === b.length && b.every((value,i)=>value === a[i]);
  async function persist(force = false) {
    if (saving) await saving;
    if (disposed || !emulator) return;
    const pair = [emulator.checkpoint(0),emulator.checkpoint(1)];
    if (!force && pair.every((bytes,i)=>same(last[i],bytes))) { candidate = null; return; }
    if (!force && !pair.every((bytes,i)=>same(candidate?.[i],bytes))) { candidate = pair; return; }
    saving = (async () => {
      const kind = force ? 'final' : 'checkpoint';
      if (force || !same(last[0],pair[0])) await storeTradeProgress(game.id,pair[0],{...meta,kind});
      if (force || !same(last[1],pair[1])) {
        const guestCopy = await checkpointRecord(game.id,pair[1],{...meta,kind,player:'guest'});
        guestCopy.title=game.title;
        await storeLinkSave([meta.sessionId,game.id,'guest',kind],guestCopy);
        await party.sendSave(pair[1],kind);
      }
      last = pair;
    })();
    try { await saving; } finally { saving = null; }
  }
  async function finish() {
    if (disposed || finishing) return;
    if (!running && !emulator) { leave(); return; }
    finishing = true;
    interrupt();
    $('linkLeave').disabled = true;
    try {
      if (!hosting) {
        party.requestFinish();
        status('Waiting for your friend’s game to finish…');
        return;
      }
      running = false;
      clearInterval(interval);
      await persist(true);
      await party.finish();
      try { await cleanGuestCopies(meta.sessionId,game.id); }
      catch (error) {
        leave('Trade complete. Guest recovery cleanup failed: '+error.message+'. Review Guest trade recovery in Settings.');
        return;
      }
      leave();
    } catch (error) {
      if (disposed) return;
      finishing = false;
      $('linkLeave').disabled = false;
      status(error.message);
    }
  }
  $('linkLeave').onclick = finish;
  $('linkPause').onclick = ()=>party?.pause(!paused);
  $('linkShare').onclick = async () => {
    const url = $('linkURL').value;
    try {
      if (navigator.share) await navigator.share({title:t('Trade with me'),url});
      else { await navigator.clipboard.writeText(url); status('Invitation copied. Waiting for your friend.'); }
    } catch (error) {
      if (error.name !== 'AbortError') { $('linkURL').select(); status('Copy this invitation for your friend.'); }
    }
  };
  async function start() {
    if (!hosting && !await ask(t('Join {game} in GBA link mode? Your device will read your battery save and share a temporary copy, inputs and game state with the host. The host keeps a recovery copy in their browser (IndexedDB) and can export it for you. Copies are cleared after your game verifies restoration. Interrupted copies stay until explicitly deleted.',{game:game.title}))) {
      leave('Trade declined.');
      return;
    }
    if (disposed) return;
    status('Opening trade…');
    context = new AudioContext();
    context.resume().catch(()=>status('Tap the trade panel to enable audio.'));
    const [blob,invite] = await Promise.all([getROM(game.id),
      hosting ? createRoomInvitation('trade') : decodeRoomInvitation('#'+token,'trade')]);
    meta = {player:hosting?'host':'guest',sessionId:invite.host};
    async function localSave() {
      await pauseSolo();
      if (disposed) throw Error('Trade closed.');
      const pending = await pendingCheckpoint(game.id);
      const save = pending?.bytes ?? await readGbaSave(game.id);
      if (!validGbaSave(save)) throw Error('Save once inside the game before trading.');
      await preserveOriginal(game.id,save,meta);
      return save;
    }
    if (hosting && !guestScreen.captureStream) throw Error('This browser can join a trade but cannot host one.');
    const rom = new Uint8Array(await blob.arrayBuffer());
    if ('gba-'+await digest(rom) !== game.id) throw Error('The local cartridge failed its identity check.');
    if (disposed) return;
    party = connectRoom({invite,hosting,romHash:game.hash,dualView:true,consented:!hosting,onPause:leave,onFinish:finish,
      onStatus(message) {
        status(message);
        if (hosting) {
          const url = new URL('./',location.href);
          url.hash = 't/'+formatRoomInvitation(invite)+'~'+game.hash.slice(0,8);
          $('linkURL').value = url.href;
          $('linkInvite').hidden = false;
        }
      },
      approve(code) { return ask(t('Player {code} agreed to share their save. The full ROM hash matches {game}. Start two-player GBA link mode?',{code,game:game.title})); },
      async confirmRestore(finalDigest) {
        finishing=true;
        $('linkLeave').disabled=true;
        for (const id of ['tradeStage','linkButtons','linkPause']) $(id).hidden=true;
        status('Restoring your solo game. Tap Start if prompted.');
        interrupt();
        running=false;
        const checkpoint=await pendingCheckpoint(game.id);
        if (disposed || checkpoint?.sessionId!==meta.sessionId || checkpoint.kind!=='final' || checkpoint.player!=='guest' || checkpoint.checksum!==finalDigest)
          throw Error('Final save unavailable. Recovery copies retained.');
        saving=restoreGuest(blob,checkpoint);
        try { await saving; } finally { saving=null; }
      },
      onPaused(value) {
        paused=value;
        interrupt();
        remote.receive(0,performance.now());
        if (!paused && !document.hidden && !finishing) input.resume();
        $('linkPause').textContent=t(paused?'Resume':'Pause');
        status(paused?'Trade paused.':'Trade resumed.');
      },
      selectStream(dual) {
        const destination = context.createMediaStreamDestination();
        queues = [{target:context.destination,next:0},{target:destination,next:0}];
        guestScreen.width = dual ? 480 : 240;
        guestStream = guestScreen.captureStream(30);
        guestStream.addTrack(destination.stream.getAudioTracks()[0]);
        return guestStream;
      },
      receiveKeys(mask){remote.receive(mask,performance.now());},
      onStream(media,dual) {
        $('viewer').srcObject = media;
        $('viewer').hidden = false;
        $('viewer').play().catch(()=>{ $('viewer').controls = true; });
        showScreens(dual);
      },
      onActive(){ $('linkInvite').hidden = true; status('Connecting games…'); },
      async receiveSave(kind,bytes) {
        if (!hosting) {
          saving=storeTradeProgress(game.id,bytes,{...meta,kind});
          try { await saving; } finally { saving=null; }
          return;
        }
        if (emulator) throw Error('Game already linked.');
        const save = await localSave();
        const linked = await openGbaLink({rom,saves:[save,bytes]});
        if (disposed) { linked.close(); return; }
        emulator = linked;
        last = [save,bytes];
        hostScreen.hidden = false;
        showScreens(true);
        interval = setInterval(()=>{ if (!saving && !finishing) persist().catch(error=>status(error.message)); },1200);
        begin();
      }
    });
    await party.ready;
    if (!hosting && !disposed) { const save = await localSave(); await party.sendSave(save); if (!disposed) begin(); }
  }
  function begin() {
    running = true;
    $('linkPause').hidden=false;
    $('linkPause').textContent=t('Pause');
    status('Use the in-game link cable to trade.');
    requestAnimationFrame(tick);
  }
  window.addEventListener('pagehide',event=>{
    const writes=dispose();
    if (event.persisted) window.addEventListener('pageshow',()=>{
      Promise.resolve(writes).then(()=>resume('Trade interrupted. Reopening local progress.'),error=>resume(error.message));
    },{once:true});
  },options);
  $('tradePanel').addEventListener('pointerdown',()=>context?.resume().catch(()=>{}),options);
  start().catch(error=>leave(error.message));
  return {dispose};
}
