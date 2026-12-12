import {language,t} from './language.js';
import {listGuestCopies,deleteGuestCopy,exportGuestCopy,importGuestCopy} from '../storage/guest-copies.js';
import {getROM,listGames} from '../data.js';

export function mountGuestRecovery() {
  const $=id=>document.getElementById(id);
  const status=text=>{$('guestRecoveryStatus').textContent=t(text);};
  const details=$('guestRecovery');
  async function render() {
    const [games,copies]=await Promise.all([listGames(),listGuestCopies()]);
    const gba=games.filter(game=>game.system==='gba');
    const selector=$('guestRecoveryGame');
    const selected=selector.value;
    selector.replaceChildren(...gba.map(game=>new Option(game.title,game.id)));
    if (gba.some(game=>game.id===selected)) selector.value=selected;
    $('guestRecoveryFile').disabled=!gba.length;
    $('guestRecoveryStatus').textContent=gba.length ? '' : t('Matching ROM required');
    const list=$('guestCopies');
    list.replaceChildren();
    if (!copies.length) list.textContent=t('No guest copies on this device.');
    for (const copy of copies) {
      const [,id,,kind]=copy.key;
      const game=gba.find(game=>game.id===id);
      const row=document.createElement('p');
      row.textContent=[game?.title || copy.title || id, Number.isFinite(copy.createdAt)?new Date(copy.createdAt).toLocaleString(language):t('Unknown time'),t(kind),
        t(!copy.token?'Legacy copy without verification metadata':game?'Matching ROM in library':'Matching ROM required')].join(' · ')+' ';
      const download=document.createElement('button');
      download.textContent=t('Export');
      download.disabled=!game || !copy.token;
      download.onclick=async()=>{
        try {
          const blob=await exportGuestCopy(copy,await getROM(id));
          const url=URL.createObjectURL(blob);
          const link=document.createElement('a');
          link.href=url;
          link.download='guest-'+copy.token.slice(0,8)+'.retrotrade';
          document.body.append(link);link.click();link.remove();
          setTimeout(()=>URL.revokeObjectURL(url),60000);
          status('Give this file to your guest privately. They need the matching ROM.');
        } catch(error) {status(error.message);}
      };
      const remove=document.createElement('button');
      remove.textContent=t('Delete');
      remove.onclick=async()=>{
        if (!confirm(t('Delete this guest copy from this device? Confirm your guest has recovered their save first.'))) return;
        try {
          const deleted=await deleteGuestCopy(copy);
          await render();
          status(deleted?'Copy removed.':'Copy changed. Review the latest copy.');
        } catch(error) {status(error.message);}
      };
      row.append(download,remove);list.append(row);
    }
  }
  function refresh() {
    if (details.open) render().catch(error=>status(error.message));
  }
  details.ontoggle=refresh;
  $('guestRecoveryFile').onchange=async event=>{
    const file=event.target.files[0],id=$('guestRecoveryGame').value;
    event.target.value='';
    if (!file || !confirm(t('Restore this guest save for the selected game? Your current solo save will be backed up when you play.'))) return;
    try {
      const queue=async()=>importGuestCopy(file,await getROM(id));
      const queued=navigator.locks ? await navigator.locks.request('retro-player:game:'+id,{ifAvailable:true},lock=>{
        if (!lock) throw Error('Close this game in the other tab before restoring.');
        return queue();
      }) : await queue();
      status(queued?'Ready to restore. Open the matching game from your library.':'This recovery was already queued or restored.');
    } catch(error) {status(error.message);}
  };
  return refresh;
}
