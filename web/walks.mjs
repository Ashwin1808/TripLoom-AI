export function walks({api,el,node,cap,button,signedIn,login,city}){
  const dialog=el('walks'), panel=el('walkBody'), notice=el('walkNotice');
  let chosen=null, timer, generation=0, pending=false;
  const dateLabel=iso=>new Date(iso).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',weekday:'short',day:'numeric',month:'short',hour:'numeric',minute:'2-digit'})+' IST';
  const available=walk=>walk.capacity-walk.taken.length;

  async function refresh(){
    const request=++generation;
    clearInterval(timer);
    try {
      const {walks,now,training}=await api('/api/walks');
      if(request!==generation||!dialog.open) return;
      const delta=Date.parse(now)-Date.now();
      const walk=walks.find(w=>w.id===chosen)||walks.find(w=>w.mine)||walks.find(w=>w.city===city())||walks[0];
      panel.replaceChildren();
      if(!walk){panel.append(node('p','No upcoming walks.'));return}
      chosen=walk.id;
      const select=node('select','');
      select.setAttribute('aria-label','Departure');
      for(const w of walks){
        const option=node('option',cap(w.city)+' · '+dateLabel(w.starts)+(w.mine?' · '+w.mine.state:''));
        option.value=w.id;
        select.append(option);
      }
      select.value=walk.id;
      select.onchange=()=>{chosen=select.value;notice.textContent='';refresh()};
      panel.append(select,node('h2',walk.title),node('p',cap(walk.city)+' · '+available(walk)+' of '+walk.capacity+' free places left'));
      const grid=node('div','','seats');
      const status=node('p','','walkStatus');
      const b=walk.mine;
      for(let i=1;i<=walk.capacity;i++){
        const seat=button(String(i).padStart(2,'0'),()=>hold(i));
        const taken=walk.taken.includes(i);
        seat.disabled=!!b||taken;
        seat.className=b?.seat===i?'mine':taken?'taken':'';
        seat.setAttribute('aria-label','Seat '+i+(taken?' reserved':' available'));
        grid.append(seat);
      }
      panel.append(grid,status);
      async function change(path,payload){
        if(pending) return;
        pending=true;notice.textContent='';
        panel.inert=true;
        try{await api(path,payload)}
        catch(error){notice.textContent=error.message}
        finally{pending=false;panel.inert=false;await refresh()}
      }
      function hold(seat){
        if(!signedIn()){dialog.close();login(open);return}
        change('/api/walks/'+walk.id+'/hold',{key:crypto.randomUUID(),seat});
      }
      if(b){
        const path='/api/bookings/'+b.id;
        if(b.state==='held'){
          const tick=()=>{
            const seconds=Math.max(0,Math.ceil((Date.parse(b.expires)-Date.now()-delta)/1000));
            status.textContent='Place '+b.seat+' held for '+Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
            if(seconds===0&&!pending) refresh();
          };
          timer=setInterval(tick,1000);
          tick();
          panel.append(button('Confirm free reservation',()=>change(path+'/confirm',{}),'primary'));
        } else {
          status.textContent='Confirmed · Place '+b.seat+' · Reference '+b.id.slice(0,8).toUpperCase();
        }
        panel.append(button(b.state==='held'?'Release place':'Cancel reservation',()=>{
          if(b.state==='held'||confirm('Give this place back?')) change(path+'/cancel',{});
        },'danger'));
      } else {
        status.textContent=available(walk)?'Choose a number to hold it for two minutes. One place per account.':'Sold out. Check back for released places.';
        if(available(walk)) panel.append(button(signedIn()?'Hold first available':'Sign in to reserve',()=>hold(null),'primary'));
      }
      panel.append(button('Refresh availability',refresh,'back'),node('small',training?'Practice departure · No real tour or payment.':'Free reservation · No payment required.'));
    } catch(e){notice.textContent=e.message}
  }
  dialog.onclose=()=>{clearInterval(timer);generation++};
  el('closeWalks').onclick=()=>dialog.close();
  function open(){
    chosen=null;
    notice.textContent='';
    panel.textContent='Checking availability…';
    dialog.showModal();
    refresh();
  }
  el('events').onclick=open;
  el('tour').onclick=open;
}
