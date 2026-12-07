// Heartbeats bound stale input even if a suspended browser cannot send its final release.
export function guestInput(send) {
  let sent = 0, heartbeat = 0, suspended = false, waitForNeutral = false;
  return {
    sample(mask, now) {
      if (suspended || (mask === sent && (!mask || now < heartbeat))) return;
      if (send(mask)) {
        sent = mask;
        heartbeat = now + 250;
      }
    },
    interrupt() {
      suspended = true;
      waitForNeutral = true;
      if (sent !== 0 && send(0)) sent = 0;
    },
    resume() { suspended = false; },
    pad(mask) {
      if (!mask) waitForNeutral = false;
      return waitForNeutral ? 0 : mask;
    },
    get suspended() { return suspended; }
  };
}

export function bindInterruptions(view, page, interrupt, resume, options) {
  view.addEventListener('blur',interrupt,options);
  view.addEventListener('focus',()=>{ if (!page.hidden) resume(); },options);
  page.addEventListener('visibilitychange',()=>page.hidden ? interrupt() : resume(),options);
  page.addEventListener('freeze',interrupt,options);
  page.addEventListener('resume',()=>{ if (!page.hidden) resume(); },options);
}

export function remoteInput() {
  let mask=0, until=0;
  return {
    receive(value,now) { mask=value; until=now+1500; },
    current(now) { return now<until ? mask : 0; }
  };
}
