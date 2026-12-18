import {test} from 'node:test';
import assert from 'node:assert/strict';
import C from '../src/core.js';
const source=(edit={})=>({...C.DEMO,...edit});
const model=(edit={})=>C.reconcile(source(edit));
const rpc=(name,modify=()=>{})=>{
  const x=C.demoRPC(); modify(x);
  return C.rpcSnapshot(JSON.stringify(x.op),JSON.stringify(x.receipt),JSON.stringify(x.block));
};
test('exact demo breakdown and no formula gap',()=>{
  const r=model();
  assert.deepEqual([r.totalGas,r.prefund,r.observed,r.price,r.remainder,r.unusedAtPrice,r.priceHeadroom,r.shape],[
    195000n,8190000000000000n,4306500000000000n,29000000000n,3883500000000000n,1348500000000000n,2535000000000000n,'matches'
  ]);
  assert.equal(r.unusedAtPrice+r.priceHeadroom,r.remainder);
});
test('one wei discrepancy is visible above and below',()=>{
  assert.equal(model({actualGasCost:'4306500000000001'}).delta,1n);
  assert.equal(model({actualGasCost:'4306499999999999'}).delta,-1n);
  assert.equal(model({actualGasCost:'4306499999999999'}).shape,'mismatch');
});
test('above prefund and cap-shaped outcomes are not ordinary matches',()=>{
  assert.equal(model({actualGasCost:'8190000000000001'}).shape,'above-prefund');
  const data={actualGasUsed:'300000',actualGasCost:'8190000000000000'};
  assert.equal(model({...data,success:false}).shape,'cap-shaped');
  assert.equal(model({...data,success:null}).shape,'cap-shaped');
  assert.equal(model({...data,success:true}).shape,'mismatch');
  assert.equal(model({actualGasCost:'8190000000000000',success:false}).shape,'cap-shaped');
  assert.equal(model({success:false}).shape,'matches');
});
test('fee caps, zero fee, and reported gas above allowances can reconcile',()=>{
  const b=model({baseFeePerGas:'99000000000',actualGasCost:'6237000000000000'});
  assert.equal(b.price,42000000000n);
  assert.equal(b.shape,'matches');
  assert.equal(model({maxFeePerGas:'0',maxPriorityFeePerGas:'0',actualGasCost:'0'}).prefund,0n);
  assert.equal(model({maxFeePerGas:'0',maxPriorityFeePerGas:'0',actualGasCost:'0'}).shape,'matches');
  const r=model({actualGasUsed:'200000',actualGasCost:'5800000000000000'});
  assert.equal(r.shape,'matches');
  assert.equal(r.unusedAtPrice,null);
});
test('inputs reject rounded JSON numbers, negative, decimals, scientific notation and overflow',()=>{
  for(const wrong of [0,9007199254740993,'-1','1.2','1e6','0x','0xg','1,000','NaN',(1n<<120n).toString()]){
    assert.throws(()=>model({maxFeePerGas:wrong}));
  }
  assert.equal(model({maxFeePerGas:'0X9C7652400'}).prefund,8190000000000000n);
  assert.equal(C.uint(C.MAX256.toString(),'x'),C.MAX256);
  assert.throws(()=>C.uint((C.MAX256+1n).toString(),'x'));
  assert.throws(()=>model({baseFeePerGas:C.MAX256.toString()}),/overflow/);
  assert.throws(()=>model({actualGasUsed:C.MAX256.toString()}),/overflow/);
});
test('legacy equal caps and nonnegative fee limits',()=>{
  const r=model({version:'0.7.0',baseFeePerGas:C.MAX256.toString(),maxFeePerGas:'2',maxPriorityFeePerGas:'2',actualGasCost:'297000'});
  assert.equal(r.price,2n);assert.equal(r.shape,'matches');
  for(const version of Object.values(C.VERSIONS)) assert.equal(model({version}).price,29000000000n);
  assert.throws(()=>model({version:'0.6.0'}),/canonical/);
  assert.equal(model({baseFeePerGas:'0',maxFeePerGas:'3',maxPriorityFeePerGas:'7'}).price,3n);
});
test('sender-funded snapshots exclude paymaster gas',()=>{
  assert.throws(()=>model({payer:'sender'}),/must be zero/);
  const r=model({payer:'sender',paymasterVerificationGasLimit:'',paymasterPostOpGasLimit:'0'});
  assert.equal(r.totalGas,155000n);
});
test('typed values larger than 2^53 retained exactly',()=>{
  const prime=9007199254740997n, r=model({
    baseFeePerGas:prime.toString(),maxFeePerGas:(prime+51n).toString(),maxPriorityFeePerGas:'17',
    actualGasCost:((prime+17n)*148500n).toString()
  });
  assert.equal(r.price,prime+17n);
  assert.equal(r.shape,'matches');
  assert.equal(C.units(1n,18),'0.000000000000000001');
  assert.equal(C.units(-1n,18),'−0.000000000000000001');
});
test('ERC-7769 receipt wrapper and bare objects always ignore nested bundle receipt price/usage',()=>{
  assert.deepEqual(rpc('plain'),C.DEMO);
  const x=C.demoRPC();
  x.receipt.receipt.gasUsed='not used';x.receipt.receipt.effectiveGasPrice='not used';
  const wrap=(result)=>JSON.stringify({jsonrpc:'2.0',id:1,result});
  assert.deepEqual(C.rpcSnapshot(wrap(x.op),wrap(x.receipt),wrap(x.block)),C.DEMO);
});
test('RPC mismatches never produce a new snapshot',()=>{
  for(const [modify,err] of [
    [(x)=>x.receipt.sender='0x'+'FF'.repeat(20),/Sender/],
    [(x)=>x.receipt.nonce='0x1',/Nonce/],
    [(x)=>x.receipt.paymaster='0x'+'09'.repeat(20),/Paymaster/],
    [(x)=>x.block.hash='0x'+'22'.repeat(32),/Operation block hash/],
    [(x)=>x.receipt.receipt.blockHash='0x'+'13'.repeat(32),/Bundle block hash/],
    [(x)=>x.receipt.receipt.transactionHash='0x'+'A0'.repeat(32),/Transaction hash/],
    [(x)=>x.block.number='0x101',/Operation block number/],
    [(x)=>x.receipt.receipt.blockNumber='0x102',/Bundle block number/],
    [(x)=>x.op.userOpHash='0x'+'22'.repeat(32),/UserOperation hash/],
    [(x)=>x.receipt.entryPoint='0x'+'22'.repeat(20),/EntryPoint address/],
    [(x)=>x.receipt.entryPoint=x.op.entryPoint='0x'+'22'.repeat(20),/Only the canonical/],
    [(x)=>delete x.block.baseFeePerGas,/baseFeePerGas/],
    [(x)=>delete x.receipt.success,/success/]
  ]) assert.throws(()=>rpc('',modify),err);
});
test('sender-only RPC inputs omit paymaster fields and allow common empty forms',()=>{
  const original=C.demoRPC();
  const expected={...C.DEMO,payer:'sender',paymasterVerificationGasLimit:'0',paymasterPostOpGasLimit:'0'};
  for(const [payA,payB] of [[undefined,null],['0x','0x'+'0'.repeat(40)],[null,'']]){
    assert.deepEqual(rpc('',(x)=>{
      x.op.userOperation.paymaster=payA;x.receipt.paymaster=payB;
      delete x.op.userOperation.paymasterVerificationGasLimit;delete x.op.userOperation.paymasterPostOpGasLimit;
    }),expected);
  }
  for(const ep of Object.keys(C.VERSIONS)) assert.equal(rpc('',(x)=>{x.op.entryPoint=ep;x.receipt.entryPoint=ep}).version,C.VERSIONS[ep]);
  assert.ok(original.receipt.receipt);
});
test('reject null, RPC errors and confusing bundle receipt',()=>{
  const wrap=(result)=>JSON.stringify({jsonrpc:'2.0',id:1,result});
  assert.throws(()=>C.loadJSON(wrap(null),'Pending'),/non-null/);
  assert.throws(()=>C.loadJSON('{"jsonrpc":"2.0","error":{}}','Pending'),/error/);
  assert.throws(()=>rpc('',(x)=>delete x.receipt.receipt),/not a bundle/);
  assert.throws(()=>C.loadJSON('x'.repeat(C.INPUT_CAP+1),'Oversized'),/1 MiB/);
  assert.throws(()=>C.loadJSON('[]','Array'),/object/);
});
test('BigInt accounting checks against a deterministic alternative derivation in 5000 cases',()=>{
  let seed=5382712n;
  const next=(mod)=>{seed=(seed*1664525n+1013904223n)%4294967296n;return seed%BigInt(mod);};
  for(let i=0;i<5000;i++){
    const part=[next(1000),next(1000),next(1000),next(1000),next(1000)];
    const g=part.reduce((x,y)=>x+y);
    const cap=next(900000),tip=next(100000),base=next(900000),used=next(g+1n);
    const input=source(Object.fromEntries(C.GAS.map((k,j)=>[k,String(part[j])])));
    const effective=base+tip>cap?cap:base+tip;
    const refund=(g-used)*effective+g*(cap-effective);
    Object.assign(input,{maxFeePerGas:String(cap),maxPriorityFeePerGas:String(tip),baseFeePerGas:String(base),actualGasUsed:String(used),actualGasCost:String(g*cap-refund)});
    const res=C.reconcile(input);
    assert.equal(res.shape,'matches');assert.equal(res.remainder,refund);assert.equal(res.observed+res.remainder,res.prefund);
  }
});

