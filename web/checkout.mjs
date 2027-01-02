// Only load the provider script on an explicit payment action. Never collect
// card data, gateway secrets, bank PINs or payment OTPs in Triploom forms.
let loading;
function sdk(){
  if(window.Razorpay)return Promise.resolve();
  if(!loading)loading=new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    script.src='https://checkout.razorpay.com/v1/checkout.js';
    const refused=()=>{script.remove();loading=null;reject(Error('Checkout unavailable. Check your internet connection and retry.'))};
    script.onload=()=>window.Razorpay?resolve():refused;
    script.onerror=refused;
    document.head.append(script);
  });
  return loading;
}
export const paymentState={
  creating:'Order creation unconfirmed. Retry to look up the same order.',
  pending:'Awaiting capture. Check payment status before retrying.',
  review:'Payment needs review. Your seat was unavailable at confirmation. No ticket issued.',
  refunded:'Refund recorded. This purchase is no longer valid.',
  paid:'Test payment verified.'
};
export async function testCheckout({api,dialog,id,kind,whatsapp=false}){
  const path='/api/checkout/'+id;
  const order=await api(path+'/start',{kind,whatsapp});
  if(order.state!=='pending')return order;
  await sdk();
  return new Promise((resolve,reject)=>{
    let finished=false;
    function done(action){
      if(finished)return;
      finished=true;
      // The provider overlay cannot appear over a modal dialog in the browser top layer.
      if(!dialog.open&&!document.querySelector('dialog[open]'))dialog.showModal();
      action().then(resolve,reject);
    }
    const checkout=new window.Razorpay({
      key:order.key,amount:order.amount,currency:order.currency,order_id:order.order_id,
      name:'Triploom',description:order.description,redirect:false,theme:{color:'#bd8100'},
      handler:result=>done(async()=>{
        let purchase=await api(path+'/verify',result);
        // Authorization may precede capture. Only recheck the existing payment.
        for(let i=0;kind==='cinema'&&purchase.state==='pending'&&i<3;i++){
          await new Promise(resolve=>setTimeout(resolve,2000));
          purchase=await api(path+'/check',{});
        }
        return purchase;
      }),
      modal:{ondismiss:()=>done(()=>api(path+'/check',{}))}
    });
    dialog.close();
    try{checkout.open()}catch(err){dialog.showModal();reject(err)}
  });
}
