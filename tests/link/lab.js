import {inviteFragment, readInvitation} from '../../js/watch/network.js';
import {openGbaLink} from '../../js/link/gba.mjs';
import {cartridgeHash,connectRoom,newLinkInvite,storeLinkSave} from '../../js/link/room.mjs';

const $ = id => document.getElementById(id);
const hosting = !location.hash;
const invite = hosting ? newLinkInvite() : readInvitation(location.hash);
const status = message => { $('status').textContent = message; };
const hostScreen = $('display');
const guestScreen = document.createElement('canvas');
guestScreen.width = 240;
guestScreen.height = 160;
const buttons = ['A','B','Select','Start','Right','Left','Up','Down','R','L'];
const keyboard = ['KeyZ','KeyX','Backspace','Enter','ArrowRight','ArrowLeft','ArrowUp','ArrowDown','KeyS','KeyA'];
const gamepad = [0,1,8,9,15,14,12,13,5,4];
let party, emulator, context, keyboardMask = 0, touchMask = 0, remoteMask = 0;
let sentMask = 0, clock = 0, running = false, hash, checkpointURL, queues;

if (!hosting) {
  $('join').textContent = 'Join link';
  $('consentRow').hidden = false;
  $('consent').required = true;
}
function setBit(mask, index, pressed) {
  return pressed ? mask | (1 << index) : mask & ~(1 << index);
}
function handleKey(event) {
  const index = keyboard.indexOf(event.code);
  if (!running || index === -1 || event.target.closest('button,input,video')) return;
  event.preventDefault();
  keyboardMask = setBit(keyboardMask,index,event.type === 'keydown');
}
window.addEventListener('keydown',handleKey);
window.addEventListener('keyup',handleKey);
window.addEventListener('blur',()=>{keyboardMask = touchMask = 0;});
for (const [index,label] of buttons.entries()) {
  const button = document.createElement('button');
  button.textContent = label;
  button.onpointerdown = event => {
    button.setPointerCapture(event.pointerId);
    touchMask = setBit(touchMask,index,true);
  };
  button.onlostpointercapture = () => {touchMask = setBit(touchMask,index,false);};
  $('buttons').append(button);
}
function draw(screen,i) {
  const pixels = emulator.pixels(i);
  screen.getContext('2d').putImageData(new ImageData(pixels,240,160),0,0);
}
function audio(player) {
  const {samples,rate} = emulator.audio(player);
  if (!samples.length) return;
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
  const pad = Array.from(navigator.getGamepads?.() || []).find(Boolean);
  const padMask = gamepad.reduce((mask,index,i)=>setBit(mask,i,pad?.buttons[index]?.pressed),0);
  const mask = keyboardMask | touchMask | padMask;
  if (hosting && now >= clock) {
    clock = Math.max(clock + 1000/59.73,now-50);
    emulator.setKeys(0,mask);
    emulator.setKeys(1,remoteMask);
    emulator.step();
    draw(hostScreen,0);
    draw(guestScreen,1);
    audio(0);
    audio(1);
  } else if (!hosting && mask !== sentMask) {
    party.setKeys(mask);
    sentMask = mask;
  }
  requestAnimationFrame(tick);
}
async function keep(player,bytes) {
  const digest = await cartridgeHash(bytes);
  await storeLinkSave([invite.host,hash,player,digest],bytes);
  return digest;
}
function download(bytes) {
  if (checkpointURL) URL.revokeObjectURL(checkpointURL);
  checkpointURL = URL.createObjectURL(new Blob([bytes]));
  $('download').href = checkpointURL;
  $('download').hidden = false;
}
function pause(reason) {
  running = false;
  keyboardMask = touchMask = remoteMask = 0;
  $('checkpoint').hidden = true;
  status(reason);
}
$('setup').onsubmit = async event => {
  event.preventDefault();
  $('join').disabled = true;
  try {
    context = new AudioContext();
    await context.resume();
    const [rom,save] = await Promise.all([$('rom').files[0],$('save').files[0]]
      .map(async file=>new Uint8Array(await file.arrayBuffer())));
    hash = await cartridgeHash(rom);
    await keep(hosting?'host-original':'guest-original',save);
    $('setup').hidden = true;
    $('close').hidden = false;
    let stream;
    if (hosting) {
      const destination=context.createMediaStreamDestination();
      queues=[{target:context.destination,next:0},{target:destination,next:0}];
      stream=guestScreen.captureStream(30);
      stream.addTrack(destination.stream.getAudioTracks()[0]);
    }
    party=connectRoom({invite,hosting,romHash:hash,stream,onPause:pause,onStatus(message) {
      status(message);
      if (hosting) {
        const url=new URL(location.href);
        url.hash=inviteFragment(invite.host, invite.key, invite.endpoint);
        $('invite').value=url.href;
        $('invite').hidden=false;
        $('invite').onclick=()=> $('invite').select();
      }
    },approve(code) {
      status('Approve player '+code+' to start the link.');
      $('decision').hidden=false;
      return new Promise(resolve=>{
        for(const [id,answer] of [['allow',true],['deny',false]]) $(id).onclick=()=>{
          $('decision').hidden=true;
          resolve(answer);
        };
      });
    },receiveKeys(mask){remoteMask=mask & 1023;},onStream(media){
      $('viewer').srcObject=media;
      $('viewer').hidden=false;
    },onActive(){
      $('invite').hidden=true;
      status('Connected. Loading both battery saves…');
    },async receiveSave(kind,bytes){
      if(hosting){
        if(emulator) throw Error('The original save has already been loaded.');
        emulator=await openGbaLink({rom,saves:[save,bytes]});
        hostScreen.hidden=$('checkpoint').hidden=$('buttons').hidden=false;
        running=true;
        status('Linked at normal speed.');
        requestAnimationFrame(tick);
      } else {
        await keep(kind,bytes);
        download(bytes);
      }
    }});
    await party.ready;
    if(!hosting) {
      await party.sendSave(save);
      $('buttons').hidden=false;
      $('viewer').play().catch(()=>{});
      status('Linked at normal speed.');
      running=true;
      requestAnimationFrame(tick);
    }
  } catch (error) { pause(error.message); }
};
$('checkpoint').onclick = async () => {
  $('checkpoint').disabled=true;
  try {
    const local=emulator.checkpoint(0);
    const guest=emulator.checkpoint(1);
    await keep('host-checkpoint',local);
    download(local);
    await party.sendSave(guest);
    status('Your friend’s checkpoint was confirmed.');
  } catch (error) {status(error.message);}
  finally {$('checkpoint').disabled=false;}
};
function close() {
  party?.close();
  emulator?.close();
  emulator = null;
  context?.close().catch(()=>{});
  pause('Link closed. Download your last checkpoint before leaving.');
  $('close').hidden=true;
}
$('close').onclick=close;
window.addEventListener('pagehide',close,{once:true});
