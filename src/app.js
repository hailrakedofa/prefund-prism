(() => {
  'use strict';
  const C=globalThis.PrefundCore, $=(id)=>document.getElementById(id);
  const text=(id,value)=>{$(id).textContent=value};
  const successId='success';
  const numberFields=[
    ['gas-grid','preVerificationGas','Pre-verification'],
    ['gas-grid','verificationGasLimit','Account verification limit'],
    ['gas-grid','callGasLimit','Call gas limit'],
    ['gas-grid','paymasterVerificationGasLimit','Paymaster verification limit',true],
    ['gas-grid','paymasterPostOpGasLimit','Paymaster post-op limit',true],
    ['fee-grid','maxFeePerGas','Max fee'],
    ['fee-grid','maxPriorityFeePerGas','Max priority fee'],
    ['fee-grid','baseFeePerGas','Block base fee'],
    ['receipt-grid','actualGasUsed','Reported gas used'],
    ['receipt-grid','actualGasCost','Reported charge (wei)']
  ];
  function node(tag,props={}) {
    const el=document.createElement(tag);
    Object.assign(el,props);
    return el;
  }
  function field(grid,id,label,el,pay=false) {
    const wrap=node('div',{className:'field'});
    if(pay) wrap.dataset.payOnly='true';
    const styleLabel=node('label',{htmlFor:id,textContent:label});
    el.id=id;
    wrap.append(styleLabel,el); $(grid).append(wrap);
  }
  for(const [grid,id,label,pay] of numberFields) {
    field(grid,id,label,node('input',{type:'text',spellcheck:false,autocomplete:'off',maxLength:78}),pay);
  }
  const success=node('select');
  for(const [value,label] of [['','Unknown'],['true','Succeeded'],['false','Failed / reverted']])
    success.add(node('option',{value,textContent:label}));
  field('receipt-grid',successId,'Operation outcome',success);
  const names=Object.fromEntries(numberFields.map(([,id,label])=>[id,label]));
  const num=(x)=>x.toString().replace(/\B(?=(\d{3})+(?!\d))/g,',');
  const money=(x)=>C.units(x,18)+' ETH';
  const rate=(x)=>C.units(x,9)+' gwei';
  const originNames={
    demo:'SYNTHETIC DEMO',pasted:'RPC IMPORT',edit:'MANUAL INPUT',indemo:'SYNTHETIC RPC',reopened:'REOPENED AUDIT',empty:'NEW SNAPSHOT'
  };
  const statuses={
    matches:['Charge matches','Reported gas × effective UserOp fee equals the receipt charge; charge is within the prefund.'],
    mismatch:['Charge does not match','The receipt does not reconcile with this snapshot. Check the UserOperation, block base fee and EntryPoint version.'],
    'cap-shaped':['Looks like a prefund cap','The receipt used the entire prefund and differs from the gas × fee model. A failed or unknown outcome alone does not verify a prefund-too-low event.'],
    'above-prefund':['Charge exceeds prefund','This is inconsistent with the reference EntryPoint accounting for these inputs. Check that the receipt and allowances refer to the same operation.'],
    empty:['Awaiting snapshot','No current result.']
  };
  let result=null, origin='demo', previousBad=null, exampleRPC=false, fileEpoch=0, whatInitialized=false;
  function payerVisibility() {
    const pay=$('payer').value==='paymaster';
    for(const wrap of document.querySelectorAll('[data-pay-only]')){
      wrap.hidden=!pay; wrap.querySelector('input').disabled=!pay;
    }
  }
  function snapshot() {
    const draft={version:$('version').value,payer:$('payer').value,success:success.value===''?null:success.value==='true'};
    for(const [,id,,pay] of numberFields) draft[id]=pay&&draft.payer==='sender'?'0':$(id).value;
    return draft;
  }
  function clearBad() {
    if(previousBad) {previousBad.removeAttribute('aria-invalid');previousBad.removeAttribute('aria-describedby');previousBad=null}
    $('field-error').hidden=true;
  }
  function explainError(e,raw) {
    const id=e.field, elem=$(id);
    const missing=Object.hasOwn(names,id)&&!String(raw[id]||'').trim();
    let desc=e.message;
    if(Object.hasOwn(names,id)) desc=missing?names[id]+' is required.':desc.replace(id,names[id]);
    text('field-error',desc);
    $('field-error').hidden=false;
    if(elem){elem.setAttribute('aria-invalid','true');elem.setAttribute('aria-describedby','field-error');previousBad=elem}
  }
  function showStatus(shape) {
    const [headline,copy]=statuses[shape];
    if($('report-status').dataset.shape!==shape||$('status-title').textContent!==headline) {
      $('report-status').dataset.shape=shape; text('status-title',headline);
    }
    text('status-copy',copy);
  }
  function defaultScenario() {
    if(!result)return;
    const x=result.input; const rounded=x.maxFeePerGas===0n?0n:(x.baseFeePerGas*100n+x.maxFeePerGas/2n)/x.maxFeePerGas;
    $('base-slider').value=String(rounded>150n?150n:rounded);
    whatInitialized=true;
  }
  function renderScenario() {
    $('scenario').hidden=!result;
    $('scenario-empty').hidden=!!result;
    if(!result)return;
    if(!whatInitialized) defaultScenario();
    const slider=$('base-slider'), x=result.input, tick=BigInt(slider.value);
    slider.disabled=x.maxFeePerGas===0n;
    const base=x.maxFeePerGas*tick/100n;
    slider.setAttribute('aria-valuetext',tick+' percent of max fee, '+rate(base)+' block base fee');
    const point=C.costAt(x,base);
    text('scenario-fee',rate(base)+' base → '+rate(point.price)+' effective');
    text('scenario-charge',point.modeledCost>C.MAX256?'Outside supported range':money(point.modeledCost)+' modeled');
  }
  function render() {
    text('source-mode',originNames[origin]);
    $('report-content').hidden=!result; $('no-report').hidden=!!result;
    $('export').disabled=!result;
    if(!result){
      text('version-badge','NO DATA');
      showStatus('empty'); $('bridge').hidden=true;
      text('explanation','The fee and gas explanation appears after a valid receipt snapshot is loaded.');
      renderScenario(); return;
    }
    const r=result, x=result.input;
    showStatus(r.shape);
    text('version-badge','v'+x.version);
    text('prefund',money(r.prefund));
    text('gas-total',num(r.totalGas)+' reserved gas × '+rate(x.maxFeePerGas)+' max');
    text('observed',money(r.observed));
    text('remainder-label',r.shape==='matches'||r.shape==='cap-shaped'?'DEPOSIT REMAINDER':'PREFUND MINUS RECEIPT');
    text('remainder',money(r.remainder));
    const chargeRatio=r.prefund===0n?(r.observed===0n?0:100):Number((r.observed>r.prefund?r.prefund:r.observed)*10000n/r.prefund)/100;
    const remainingRatio=r.prefund===0n?0:100-chargeRatio;
    $('split-charge').style.width=chargeRatio+'%';
    $('split-remainder').style.width=remainingRatio+'%';
    $('split-remainder').hidden=remainingRatio===0;
    text('actual-gas',num(x.actualGasUsed));
    text('effective-rate',rate(r.price));
    text('modeled-charge',money(r.modeledCost));
    text('delta',money(r.delta));
    const payer=x.payer==='paymaster'?'Paymaster deposit':'Sender deposit';
    text('payer-output',payer+' · operation '+(x.success===null?'outcome unknown':(x.success?'succeeded':'failed')));
    const hasBridge=r.shape==='matches'&&r.unusedAtPrice!==null;
    $('bridge').hidden=!hasBridge;
    if(hasBridge) {
      text('gas-headroom',money(r.unusedAtPrice)); text('price-headroom',money(r.priceHeadroom));
      text('explanation','The deposit remainder splits into unused allowance at the effective rate and the gap between that rate and your fee cap. Neither is a reconstructed execution penalty.');
    } else {
      const why=r.shape==='matches'
        ? 'Reported gas exceeds the sum of gas allowances here. The receipt still matches at this fee, but a “less gas used” breakdown would mislead.'
        : r.shape==='cap-shaped'
          ? 'Low-prefund recovery can report gas from a different path. Check the matching UserOperationPrefundTooLow event in a trusted receipt before attributing the difference.'
          : 'A receipt that does not reconcile cannot explain the deposit difference. Fix the inputs first; do not interpret it as a refund.';
      text('explanation',why);
    }
    renderScenario();
  }
  function calculate(showMissing=true) {
    clearBad();
    result=null;
    const raw=snapshot();
    try { result=C.reconcile(raw); }
    catch(e) { if(showMissing) explainError(e,raw); }
    render();
  }
  function apply(raw,kind) {
    ++fileEpoch; whatInitialized=false;
    origin=kind;
    $('version').value=raw.version||'0.8.0'; $('payer').value=raw.payer||'sender';
    for(const [,id] of numberFields) $(id).value=raw[id]??'';
    success.value=raw.success===true?'true':raw.success===false?'false':'';
    payerVisibility(); calculate(kind!=='empty');
  }
  function clearImports() {
    for(const id of ['op-json','receipt-json','block-json','reopen']) $(id).value='';
    $('rpc-error').hidden=true; exampleRPC=false;
    text('file-feedback',''); text('audit-feedback','');
  }
  $('demo').addEventListener('click',()=>{clearImports();apply(C.DEMO,'demo')});
  $('clear').addEventListener('click',()=>{clearImports();apply({},'empty');$('imports').open=false;$('version').focus()});
  $('snapshot-form').addEventListener('submit',ev=>{ev.preventDefault();calculate()});
  $('snapshot-form').addEventListener('input',()=>{
    ++fileEpoch; origin='edit'; whatInitialized=false; payerVisibility(); calculate();
  });
  $('base-slider').addEventListener('input',renderScenario);
  $('insert-demo-rpc').addEventListener('click',()=>{
    const set=C.demoRPC();
    for(const [id,val] of Object.entries({'op-json':set.op,'receipt-json':set.receipt,'block-json':set.block}))
      $(id).value=JSON.stringify({jsonrpc:'2.0',id:1,result:val},null,2);
    text('file-feedback',''); $('rpc-error').hidden=true; exampleRPC=true;
  });
  $('rpc-form').addEventListener('input',()=>{exampleRPC=false;$('rpc-error').hidden=true});
  $('rpc-form').addEventListener('submit',(event)=>{
    event.preventDefault(); ++fileEpoch; $('rpc-error').hidden=true;
    try {
      const s=C.rpcSnapshot($('op-json').value,$('receipt-json').value,$('block-json').value);
      C.reconcile(s);
      apply(s,exampleRPC?'indemo':'pasted');
      clearImports();
      $('imports').open=false;$('version').focus();
    } catch(err) {text('rpc-error',err.message+' The current snapshot has not changed.');$('rpc-error').hidden=false;}
  });
  $('reopen').addEventListener('change',async()=>{
    const fl=$('reopen').files[0], t=++fileEpoch;
    if(!fl) return;
    text('file-feedback','Reading file…');
    try {
      if(fl.size>C.INPUT_CAP) throw new Error('Choose a Prism audit JSON up to 1 MiB.');
      const str=await fl.text();
      if(t!==fileEpoch)return;
      const audit=C.loadJSON(str,'Prism audit');
      if(audit.schema!=='prefund-prism/audit-v1') throw new Error('Expected a Prism audit JSON.');
      const r=C.reconcile(audit.input);
      apply(C.serial(r.input),'reopened');
      clearImports();$('imports').open=false;$('version').focus();
    } catch(err) {
      if(t===fileEpoch){text('file-feedback',err.message);$('reopen').value=''}
    }
  });
  $('export').addEventListener('click',()=>{
    if(!result)return;
    const r=result;
    const payload=C.serial({schema:'prefund-prism/audit-v1',inputSource:origin,input:r.input,result:{
      status:r.shape,prefundWei:r.prefund,totalReservedGas:r.totalGas,effectiveUserOpWeiPerGas:r.price,modeledChargeWei:r.modeledCost,observedMinusModeledWei:r.delta,prefundMinusReceiptWei:r.remainder,
      gasAllowanceGapWei:r.shape==='matches'?r.unusedAtPrice:null,priceCapGapWei:r.shape==='matches'&&r.unusedAtPrice!==null?r.priceHeadroom:null
    },scope:'Arithmetic on supplied values only. No chain proof, signature, trace or paymaster retail charge.'});
    const href=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)+'\n'],{type:'application/json'}));
    const anchor=node('a',{href,download:'prefund-prism-audit.json'});
    document.body.append(anchor);anchor.click();anchor.remove();
    setTimeout(()=>URL.revokeObjectURL(href),2000);
    text('audit-feedback','Audit JSON download started.');
  });
  apply(C.DEMO,'demo');
})();

