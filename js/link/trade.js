import {createRoomInvitation, decodeRoomInvitation, formatRoomInvitation} from '../watch/room-invite.js';
import {openGbaLink} from './gba.mjs';
import {connectRoom} from './room.mjs';
import {getROM} from '../rom/rom-manager.js';
import {readGbaSave,validGbaSave,storeTradeProgress,tradeProgress} from '../storage/trade-saves.js';

const $ = id => document.getElementById(id);
export function openTrade(game, token, pauseSolo, resume) {
  const hosting = !token;
  const events = new AbortController();
  const options = {signal:events.signal};
  const status = text => { $('linkStatus').textContent = text; };
  let disposed = false, saving, finishing = false, interval, last, candidate;
  $('linkButtons').replaceChildren();
  for (const id of ['linkInvite','linkButtons','tradeStage','display','viewer']) $(id).hidden = true;
  $('linkLeave').disabled = false;
  const hostScreen = $('display');
  const stage = $('tradeStage');
  const guestScreen = document.createElement('canvas');
  guestScreen.width = 240;
  guestScreen.height = 160;
  const buttons = ['A','B','Select','Start','Right','Left','Up','Down','R','L'];
  const keyboard = ['KeyZ','KeyX','Backspace','Enter','ArrowRight','ArrowLeft','ArrowUp','ArrowDown','KeyS','KeyA'];
  const gamepad = [0,1,8,9,15,14,12,13,5,4];
  let party, emulator, context, keyboardMask = 0, touchMask = 0, remoteMask = 0;
  let sentMask = 0, clock = 0, running = false, queues;
  let guestStream;
  function setBit(mask, index, pressed) {
    return pressed ? mask | (1 << index) : mask & ~(1 << index);
  }
  function handleKey(event) {
    const index = keyboard.indexOf(event.code);
    if (!running || index === -1 || event.target.closest('input,textarea') ||
        (event.code === 'Enter' && event.target.closest('button'))) return;
    event.preventDefault();
    keyboardMask = setBit(keyboardMask,index,event.type === 'keydown');
  }
  window.addEventListener('keydown',handleKey,options);
  window.addEventListener('keyup',handleKey,options);
  window.addEventListener('blur',()=>{keyboardMask = touchMask = 0;},options);
  document.addEventListener('visibilitychange',()=>{
    if (document.hidden) keyboardMask = touchMask = 0;
  },options);
  for (const [index,label] of buttons.entries()) {
    const button = document.createElement('button');
    button.textContent = ({Left:'←',Right:'→',Up:'↑',Down:'↓'})[label] || label;
    button.setAttribute('aria-label',label);
    button.style.setProperty('--control',label.toLowerCase());
    button.onpointerdown = event => {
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
    let pad;
    try { pad = Array.from(navigator.getGamepads?.() || []).find(Boolean); } catch {}
    $('linkButtons').hidden = Boolean(pad);
    const padMask = gamepad.reduce((mask,index,i)=>setBit(mask,i,pad?.buttons[index]?.pressed),0);
    const mask = keyboardMask | touchMask | padMask;
    if (hosting && now >= clock) {
      clock = Math.max(clock + 1000/59.73,now-50);
      emulator.setKeys(0,mask);
      emulator.setKeys(1,remoteMask);
      emulator.step();
      drawScreens();
      audio(0);
      audio(1);
    } else if (!hosting && mask !== sentMask) {
      party.setKeys(mask);
      sentMask = mask;
    }
    requestAnimationFrame(tick);
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    running = false;
    events.abort();
    clearInterval(interval);
    party?.close();
    emulator?.close();
    stopCapture();
    $('viewer').srcObject = null;
    context?.close().catch(()=>{});
  }
  function leave(message) {
    if (disposed) return;
    dispose();
    resume(message);
  }
  const same = (a,b) => a?.length === b.length && b.every((value,i)=>value === a[i]);
  async function persist(force = false) {
    if (saving) await saving;
    if (disposed || !emulator) return;
    const pair = [emulator.checkpoint(0),emulator.checkpoint(1)];
    if (pair.every((bytes,i)=>same(last[i],bytes))) { candidate = null; return; }
    if (!force && !pair.every((bytes,i)=>same(candidate?.[i],bytes))) { candidate = pair; return; }
    saving = (async () => {
      if (!same(last[1],pair[1])) await party.sendSave(pair[1]);
      if (!same(last[0],pair[0])) await storeTradeProgress(game.id,pair[0]);
      last = pair;
    })();
    try { await saving; } finally { saving = null; }
  }
  async function finish() {
    if (disposed || finishing) return;
    if (!running && !emulator) { leave(); return; }
    finishing = true;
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
      party.finish();
      leave();
    } catch (error) {
      if (disposed) return;
      finishing = false;
      $('linkLeave').disabled = false;
      status(error.message);
    }
  }
  $('linkLeave').onclick = finish;
  $('linkShare').onclick = async () => {
    const url = $('linkURL').value;
    try {
      if (navigator.share) await navigator.share({title:'Trade with me',url});
      else { await navigator.clipboard.writeText(url); status('Invitation copied. Waiting for your friend.'); }
    } catch (error) {
      if (error.name !== 'AbortError') { $('linkURL').select(); status('Copy this invitation for your friend.'); }
    }
  };
  async function start() {
    status('Opening trade…');
    context = new AudioContext();
    context.resume().catch(()=>{});
    const [blob,invite] = await Promise.all([getROM(game.id),
      hosting ? createRoomInvitation('trade') : decodeRoomInvitation('#'+token,'trade')]);
    async function localSave() {
      await pauseSolo();
      if (disposed) throw Error('Trade closed.');
      const pending = await tradeProgress(game.id);
      const save = pending?.bytes ?? await readGbaSave(game.id);
      if (!validGbaSave(save)) throw Error('Save once inside the game before trading.');
      return save;
    }
    if (hosting && !guestScreen.captureStream) throw Error('This browser can join a trade but cannot host one.');
    const rom = new Uint8Array(await blob.arrayBuffer());
    if (disposed) return;
    party = connectRoom({invite,hosting,romHash:game.hash,dualView:true,onPause:leave,onFinish:finish,
      onStatus(message) {
        status(message);
        if (hosting) {
          const url = new URL('./',location.href);
          url.hash = 't/'+formatRoomInvitation(invite)+'~'+game.hash.slice(0,8);
          $('linkURL').value = url.href;
          $('linkInvite').hidden = false;
        }
      },
      approve() { return true; },
      selectStream(dual) {
        const destination = context.createMediaStreamDestination();
        queues = [{target:context.destination,next:0},{target:destination,next:0}];
        guestScreen.width = dual ? 480 : 240;
        guestStream = guestScreen.captureStream(30);
        guestStream.addTrack(destination.stream.getAudioTracks()[0]);
        return guestStream;
      },
      receiveKeys(mask){remoteMask = mask;},
      onStream(media,dual) {
        $('viewer').srcObject = media;
        $('viewer').hidden = false;
        $('viewer').play().catch(()=>{ $('viewer').controls = true; });
        showScreens(dual);
      },
      onActive(){ $('linkInvite').hidden = true; status('Connecting games…'); },
      async receiveSave(kind,bytes) {
        if (!hosting) { await storeTradeProgress(game.id,bytes); return; }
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
    status('Use the in-game link cable to trade.');
    requestAnimationFrame(tick);
  }
  window.addEventListener('pagehide',dispose,options);
  $('tradePanel').addEventListener('pointerdown',()=>context?.resume().catch(()=>{}),options);
  start().catch(error=>leave(error.message));
  return {dispose};
}
