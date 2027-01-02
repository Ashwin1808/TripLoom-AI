import {testCheckout,paymentState} from './checkout.mjs';
export function installShop({office,el,node,button,api,cap,login}) {
  const dialog=el('store'), shelf=el('shelf'), error=el('shopError');
  const price=p=>'₹'+(p/100).toFixed(0);
  const run=async work=>{
    error.textContent='';
    try {await work()} catch(e) {error.textContent=e.message;}
  };
  function form(label,type,placeholder,action) {
    const f=node('form',''),input=node('input',''),submit=node('button',label,'primary');
    input.placeholder=placeholder;
    input.setAttribute('aria-label',placeholder);
    input.type=type;
    input.required=true;
    input.maxLength=300;
    f.append(input,submit);
    f.onsubmit=async e=>{
      e.preventDefault();
      submit.disabled=true;
      submit.textContent='Working…';
      await run(()=>action(input.value.trim()));
      submit.disabled=false;
      submit.textContent=label;
    };
    return f;
  }
  function checkout(g,inbox) {
    error.textContent='';
    const back=button('← All guides',()=>run(browse),'back');
    const title=node('h2',cap(g.sku)+' · '+price(g.paise));
    shelf.replaceChildren(back,title,node('p',inbox?'Local OTP practice. Use a fictional address. The code stays in Docker.':'Verify your email to start test checkout.'),
      form('Send code','email','Email address',async email=>{
        const {id,container}=await api('/api/shop/code',{sku:g.sku,email});
        const verify=form('Verify & create order','text','Six-digit code',async code=>{
          await api('/api/shop/verify',{id,code});
          await browse();
        });
        const field=verify.querySelector('input');
        field.inputMode='numeric'; field.maxLength=6;field.autocomplete='one-time-code';
        shelf.replaceChildren(back,title,node('p',inbox?'Read the code from your project terminal.':'Check your inbox. Your code expires in five minutes.'));
        if(inbox) shelf.append(node('code','docker exec '+container+' cat /tmp/otp-'+id));
        shelf.append(verify);
        field.focus();
      }));
    shelf.querySelector('input').focus();
  }
  async function browse() {
    const data=await api('/api/shop');
    const grid=node('div','','guides'), reply=node('div','','recommendation');
    const ask=form('Ask AI','search','Try “gardens in Kyoto”',async question=>{
      const r=await api('/api/shop/ask',{question});
      reply.replaceChildren(node('p',r.answer));
      if (r.source) reply.append(node('small',(r.generated?'AI · ':'Catalog · ')+r.source),node('p',r.note===r.answer?'':r.note));
      for(const card of grid.children) card.classList.toggle('pick',card.dataset.sku===r.sku);
    });
    const mode=!data.enabled?'Checkout disabled':data.provider==='sandbox'?'Local simulation':'Razorpay test mode';
    shelf.replaceChildren(node('h2','A city in your pocket'),node('p','12 stops, local tips and a printable journal in each text download. '+mode+' · No real charges.'),ask,reply,grid);
    for (const g of data.guides) {
      const card=node('section','','guide '+g.sku);
      card.dataset.sku=g.sku;
      const o=data.orders.find(x=>x.sku===g.sku && !['expired','cancelled'].includes(x.status));
      card.append(node('small','FIELD NOTES　/　'+price(g.paise)),node('h3',cap(g.sku)),node('p',g.title));
      if(!o && data.enabled) card.append(button('Get guide →',()=>checkout(g,data.inbox)));
      if(o) {
        const path='/api/shop/orders/'+o.id;
        if(o.status==='paid'){
          const a=node('a','Download guide ↓');
          a.href=path+'/download';a.download=g.sku+'-guide.txt';card.append(a);
        } else if(office){
          const pay=button('Pay with Razorpay · Test',()=>run(async()=>{
            pay.disabled=true;
            try{
              const result=await testCheckout({api,dialog,id:o.id,kind:'guide'});
              await browse();error.textContent=paymentState[result.state];
            }finally{pay.disabled=false}
          }));
          card.append(pay);
        } else {
          const simulate=o.provider==='sandbox';
          if(o.checkout_url) {
            const a=node('a','Pay on Razorpay ↗');
            a.href=o.checkout_url;a.target='_blank';a.rel='noopener noreferrer';card.append(a);
          }
          card.append(button(simulate?'Simulate payment':'Check payment',()=>run(async()=>{
            const r=await api(path,{simulate});
            await browse();
            if(r.status!=='paid') error.textContent='Order status · '+r.status;
          })));
        }
      }
      grid.append(card);
    }
    shelf.append(node('small','Questions use the configured AI provider. Check the source before travelling. Never enter payment details in chat.'));
  }
  el('dismiss').onclick=()=>dialog.close();
  el('shop').onclick=()=>login(()=>{
    shelf.replaceChildren(node('p','Loading guides…'));
    dialog.showModal();run(browse);
  });
}
