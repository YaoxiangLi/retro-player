import {localizeMarkup,t} from '../ui/language.js';
const messageLimit = 500;

export function createConversation(container, notify = () => {}) {
  const panel = document.createElement('details');
  panel.className = 'watch-conversation';
  panel.hidden = true;
  panel.innerHTML = `<summary>Chat and voice</summary>
    <div class="watch-messages" role="log" aria-label="Chat messages"></div>
    <form>
      <input aria-label="Chat message" placeholder="Write a message" maxlength="${messageLimit}" required>
      <button type="submit" disabled>Send</button>
    </form>
    <button type="button" class="watch-mic" aria-pressed="false" hidden>Turn on mic</button>
    <button type="button" class="watch-voice-play" hidden>Play voice audio</button>
    <p class="watch-conversation-status" role="status"></p>
    <audio autoplay playsinline></audio>`;
  localizeMarkup(panel);
  container.append(panel);
  const messages = panel.querySelector('.watch-messages');
  const status = panel.querySelector('.watch-conversation-status');
  const form = panel.querySelector('form');
  const input = form.querySelector('input');
  const send = form.querySelector('button');
  const mic = panel.querySelector('.watch-mic');
  const play = panel.querySelector('.watch-voice-play');
  const audio = panel.querySelector('audio');
  let channel, sender, localTrack, closed = false;

  function addMessage(author, text) {
    const entry = document.createElement('p');
    entry.textContent = t(author) + ': ' + text;
    messages.append(entry);
    if (messages.childElementCount > 100) messages.firstElementChild.remove();
    messages.scrollTop = messages.scrollHeight;
  }
  function updateMic() {
    mic.textContent = t(localTrack ? 'Turn off mic' : 'Turn on mic');
    mic.setAttribute('aria-pressed', String(Boolean(localTrack)));
  }
  function stopMic() {
    const track = localTrack;
    localTrack = null;
    track?.stop();
    updateMic();
  }
  async function playVoice() {
    try {
      await audio.play();
      play.hidden = true;
    } catch { if (!closed) play.hidden = false; }
  }
  play.onclick = playVoice;
  mic.onclick = async () => {
    mic.disabled = true;
    status.textContent = '';
    try {
      if (localTrack) {
        stopMic();
        await sender.replaceTrack(null);
      } else {
        const stream = await navigator.mediaDevices.getUserMedia({audio:{
          echoCancellation:true, noiseSuppression:true
        }});
        const [track] = stream.getAudioTracks();
        if (closed) { track?.stop(); return; }
        if (!track) throw Error('No microphone is available.');
        localTrack = track;
        track.addEventListener('ended', updateEndedMic, {once:true});
        await sender.replaceTrack(track);
        if (!closed) updateMic();
      }
    } catch (error) {
      stopMic();
      if (!closed) status.textContent = t(error.name === 'NotAllowedError'
        ? 'Allow microphone access in your browser to use voice.'
        : 'The microphone could not start. You can still use text chat.');
    } finally { mic.disabled = false; }
  };
  function updateEndedMic() {
    if (localTrack?.readyState !== 'ended') return;
    stopMic();
    sender.replaceTrack(null).catch(() => {});
  }
  form.onsubmit = event => {
    event.preventDefault();
    const text = input.value.trim();
    if (channel?.readyState !== 'open' || !text || text.length > messageLimit) return;
    try {
      channel.send(text);
      addMessage('You', text);
      input.value = '';
    } catch { status.textContent = t('The message could not be sent.'); }
  };

  return {
    connect(next) {
      if (closed || channel || next.label !== 'retro-watch-chat') { next.close(); return; }
      channel = next;
      function opened() {
        if (closed) return;
        panel.hidden = false;
        send.disabled = false;
      }
      channel.onopen = opened;
      channel.onclose = () => { send.disabled = true; };
      channel.onmessage = ({data}) => {
        if (closed || typeof data !== 'string' || !data.trim() || data.length > messageLimit) return;
        addMessage('Friend', data);
        if (!panel.open || panel.closest('dialog:not([open])')) notify('New watch chat message.');
      };
      if (channel.readyState === 'open') opened();
    },
    enableVoice(transceiver) {
      if (!transceiver || closed || !['sendrecv','recvonly','sendonly'].includes(transceiver.currentDirection)) return;
      sender = transceiver.sender;
      panel.hidden = false;
      mic.hidden = transceiver.currentDirection === 'recvonly' || !navigator.mediaDevices?.getUserMedia;
    },
    receiveVoice(track) {
      if (closed) return;
      audio.srcObject = new MediaStream([track]);
      // A negotiated track can exist before the friend enables their microphone.
      track.addEventListener('unmute', playVoice);
      if (!track.muted) playVoice();
    },
    close() {
      closed = true;
      stopMic();
      audio.srcObject = null;
      send.disabled = true;
      channel?.close();
      panel.hidden = true;
    }
  };
}
