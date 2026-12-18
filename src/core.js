// Prefund Prism · exact, offline ERC-4337 receipt arithmetic.
((world) => {
  'use strict';
  const VERSIONS = Object.freeze({
    '0x0000000071727de22e5e9d8baf0edac6f37da032': '0.7.0',
    '0x4337084d9e255ff0702461cf8895ce9e3b5ff108': '0.8.0',
    '0x433709009b8330fda32311df1c2afa402ed8d009': '0.9.0'
  });
  const GAS = Object.freeze(['preVerificationGas','verificationGasLimit','callGasLimit','paymasterVerificationGasLimit','paymasterPostOpGasLimit']);
  const FEE = Object.freeze(['maxFeePerGas','maxPriorityFeePerGas','baseFeePerGas']);
  const MAX120 = (1n << 120n) - 1n;
  const MAX256 = (1n << 256n) - 1n;
  const ADDR = /^0x[0-9a-f]{40}$/i;
  const HASH = /^0x[0-9a-f]{64}$/i;
  const ZERO = '0x' + '0'.repeat(40);
  const INPUT_CAP = 1048576;
  function isRecord(x) { return x !== null && typeof x === 'object' && !Array.isArray(x); }
  function get(o, k) { return isRecord(o) && Object.hasOwn(o, k) ? o[k] : undefined; }
  function fault(field, message) { throw Object.assign(new Error(message), {field}); }
  function uint(text, field, max = MAX256) {
    if (typeof text !== 'string') fault(field, field + ' must be a decimal or 0x hex string.');
    const s = text.trim();
    if (!/^(?:[0-9]{1,78}|0x[0-9a-f]{1,64})$/i.test(s)) fault(field, field + ' must be an unsigned decimal or 0x hex integer.');
    const n = BigInt(s);
    if (n > max) fault(field, field + ' exceeds its supported unsigned limit.');
    return n;
  }
  function units(value, scale) {
    const n = typeof value === 'bigint' ? value : BigInt(value);
    const neg = n < 0n;
    const s = (neg ? -n : n).toString().padStart(scale+1, '0');
    return (neg ? '−' : '') + s.slice(0, -scale) + (s.slice(-scale).replace(/0+$/, '') ? '.' + s.slice(-scale).replace(/0+$/, '') : '');
  }
  function ident(s, pattern, field) {
    if (typeof s !== 'string' || !pattern.test(s)) fault(field, field + ' is missing or invalid.');
    return s.toLowerCase();
  }
  function paymaster(s, field) {
    if (s === null || s === undefined || s === '0x' || s === '') return null;
    const parsed = ident(s, ADDR, field);
    return parsed === ZERO ? null : parsed;
  }
  function statusValue(s) {
    if (typeof s === 'boolean') return s;
    if (s === '' || s === undefined || s === null) return null;
    fault('success','Operation success must be true, false, or unknown.');
  }
  function parseSnapshot(raw) {
    if (!isRecord(raw)) fault('snapshot','Expected a receipt snapshot object.');
    const version = get(raw,'version');
    if (!Object.values(VERSIONS).includes(version)) fault('version','Choose canonical EntryPoint 0.7.0, 0.8.0, or 0.9.0.');
    const payer = get(raw,'payer');
    if (payer !== 'sender' && payer !== 'paymaster') fault('payer','Choose the sender or a paymaster as the deposit payer.');
    const parsed = {version,payer};
    for (const key of GAS) {
      if (payer === 'sender' && GAS.indexOf(key) >= 3) {
        const seen = get(raw,key);
        if (seen !== '' && seen !== null && seen !== undefined && uint(seen,key,MAX120) !== 0n)
          fault(key,key + ' must be zero when no paymaster is used.');
        parsed[key] = 0n;
      } else parsed[key] = uint(get(raw,key),key,MAX120);
    }
    for (const k of FEE) parsed[k] = uint(get(raw,k),k,k === 'baseFeePerGas' ? MAX256 : MAX120);
    parsed.actualGasUsed = uint(get(raw,'actualGasUsed'),'actualGasUsed');
    parsed.actualGasCost = uint(get(raw,'actualGasCost'),'actualGasCost');
    parsed.success = statusValue(get(raw,'success'));
    return parsed;
  }
  function min(a,b) { return a < b ? a : b; }
  function costAt(x, base) {
    // Canonical releases use unchecked uint256 addition. Refuse a synthetic
    // input that would wrap instead of silently producing a misleading fee.
    const sum = base + x.maxPriorityFeePerGas;
    if (x.version === '0.7.0' && x.maxPriorityFeePerGas === x.maxFeePerGas)
      return {price:x.maxFeePerGas, modeledCost:x.actualGasUsed*x.maxFeePerGas};
    if (sum > MAX256) fault('baseFeePerGas','Base fee plus priority would overflow uint256; not a supported snapshot.');
    const price = min(x.maxFeePerGas, sum);
    const modeledCost = x.actualGasUsed*price;
    return {price,modeledCost};
  }
  function reconcile(raw) {
    const input = parseSnapshot(raw);
    const totalGas = GAS.reduce((a, k) => a+input[k], 0n);
    const prefund = totalGas*input.maxFeePerGas;
    const {price,modeledCost} = costAt(input,input.baseFeePerGas);
    if (modeledCost > MAX256) fault('actualGasUsed','Gas × price would overflow uint256; not a supported snapshot.');
    const observed = input.actualGasCost;
    const delta = observed - modeledCost;
    const shape = observed > prefund ? 'above-prefund'
      : modeledCost <= prefund && observed === modeledCost ? 'matches'
      : observed === prefund && input.success !== true ? 'cap-shaped'
      : 'mismatch';
    const remainder = prefund - observed;
    const unusedAtPrice = modeledCost <= totalGas*price ? totalGas*price - modeledCost : null;
    const priceHeadroom = totalGas*(input.maxFeePerGas-price);
    return {input,totalGas,prefund,price,modeledCost,observed,delta,shape,remainder,unusedAtPrice,priceHeadroom};
  }
  function loadJSON(text, field) {
    if (typeof text !== 'string' || text.length > INPUT_CAP) fault(field, 'Use a JSON document up to 1 MiB of text for ' + field + '.');
    let v;
    try { v = JSON.parse(text); } catch { fault(field, 'Could not parse ' + field + ' as JSON.'); }
    if (isRecord(v) && get(v,'jsonrpc') === '2.0') {
      if (get(v,'error') !== undefined) fault(field, field + ' is a JSON-RPC error, not a result.');
      v = get(v,'result');
    }
    if (!isRecord(v)) fault(field, field + ' must contain a non-null JSON result object.');
    return v;
  }
  function requireSame(a,b,field) {
    if (a !== b) fault(field, field + ' does not match between the supplied documents.');
  }
  function rpcSnapshot(opText, receiptText, blockText) {
    const wrapper = loadJSON(opText, 'Operation by hash');
    const op = get(wrapper,'userOperation');
    if (!isRecord(op)) fault('Operation by hash','Paste eth_getUserOperationByHash result with userOperation fields.');
    const r = loadJSON(receiptText,'Operation receipt');
    const tx = get(r,'receipt');
    if (!isRecord(tx)) fault('Operation receipt','Expected eth_getUserOperationReceipt, not a bundle transaction receipt.');
    const b = loadJSON(blockText,'Block');
    const ep = ident(get(wrapper,'entryPoint'),ADDR,'Operation EntryPoint');
    requireSame(ep,ident(get(r,'entryPoint'),ADDR,'Receipt EntryPoint'),'EntryPoint address');
    const version = get(VERSIONS,ep);
    if (!version) fault('EntryPoint address','Only the canonical v0.7.0, v0.8.0, and v0.9.0 addresses are recognized. For confirmed compatible variants, enter fields manually.');
    requireSame(ident(get(op,'sender'),ADDR,'Operation sender'),ident(get(r,'sender'),ADDR,'Receipt sender'),'Sender');
    requireSame(uint(get(op,'nonce'),'Operation nonce'),uint(get(r,'nonce'),'Receipt nonce'),'Nonce');
    const payer = paymaster(get(op,'paymaster'),'Operation paymaster');
    requireSame(payer,paymaster(get(r,'paymaster'),'Receipt paymaster'),'Paymaster');
    const userHash = ident(get(r,'userOpHash'),HASH,'Receipt UserOperation hash');
    if (get(wrapper,'userOpHash') !== undefined)
      requireSame(ident(get(wrapper,'userOpHash'),HASH,'Operation UserOperation hash'),userHash,'UserOperation hash');
    requireSame(ident(get(wrapper,'transactionHash'),HASH,'Operation transaction hash'),
      ident(get(tx,'transactionHash'),HASH,'Bundle transaction hash'),'Transaction hash');
    const blockHash = ident(get(b,'hash'),HASH,'Block hash');
    requireSame(ident(get(wrapper,'blockHash'),HASH,'Operation block hash'),blockHash,'Operation block hash');
    requireSame(ident(get(tx,'blockHash'),HASH,'Bundle block hash'),blockHash,'Bundle block hash');
    const bn = uint(get(b,'number'),'Block number');
    requireSame(uint(get(wrapper,'blockNumber'),'Operation block number'),bn,'Operation block number');
    requireSame(uint(get(tx,'blockNumber'),'Bundle block number'),bn,'Bundle block number');
    if (typeof get(r,'success') !== 'boolean') fault('Operation receipt','Operation receipt is missing a boolean success value.');
    const s = {version,payer:payer?'paymaster':'sender',success:get(r,'success')};
    for (const k of GAS) {
      s[k] = GAS.indexOf(k) >= 3 && !payer && (get(op,k) === undefined || get(op,k) === null) ? '0' : get(op,k);
    }
    for (const k of FEE.slice(0,2)) s[k] = get(op,k);
    s.baseFeePerGas = get(b,'baseFeePerGas');
    s.actualGasUsed=get(r,'actualGasUsed');s.actualGasCost=get(r,'actualGasCost');
    return serial(parseSnapshot(s));
  }
  function serial(value) {
    return JSON.parse(JSON.stringify(value, (_, v)=> typeof v === 'bigint' ? v.toString() : v));
  }
  const DEMO = Object.freeze({
    version:'0.8.0', payer:'paymaster', success:true,
    preVerificationGas:'35000',verificationGasLimit:'50000',callGasLimit:'70000',paymasterVerificationGasLimit:'25000',
    paymasterPostOpGasLimit:'15000',maxFeePerGas:'42000000000',maxPriorityFeePerGas:'2000000000',
    baseFeePerGas:'27000000000',actualGasUsed:'148500',actualGasCost:'4306500000000000'
  });
  function demoRPC() {
    const ep = Object.keys(VERSIONS)[1], sender='0x'+'11'.repeat(20), paymas='0x'+'22'.repeat(20), nonce='0x7',
      txh='0x'+'39'.repeat(32), bh='0x'+'9c'.repeat(32), uh='0x'+'74'.repeat(32);
    const hex = (n) => '0x'+BigInt(n).toString(16);
    const userOperation={sender,nonce,paymaster:paymas};
    for (const k of [...GAS,...FEE.slice(0,2)]) userOperation[k]=hex(DEMO[k]);
    const e={entryPoint:ep,blockNumber:'0x100',blockHash:bh,transactionHash:txh};
    const op={...e,userOperation};
    // Distinct, intentionally ignored bundle-level effective gas price and total gas.
    const receipt={entryPoint:ep,sender,paymaster:paymas,nonce,userOpHash:uh,success:true,
      actualGasUsed:hex(DEMO.actualGasUsed),actualGasCost:hex(DEMO.actualGasCost),
      receipt:{transactionHash:txh,blockHash:bh,blockNumber:'0x100',gasUsed:'0x64000',effectiveGasPrice:'0x7f4fdb200'}};
    const block={hash:bh,number:'0x100',baseFeePerGas:hex(DEMO.baseFeePerGas)};
    return {op,receipt,block};
  }
  const api={VERSIONS,GAS,FEE,INPUT_CAP,MAX120,MAX256,uint,units,costAt,reconcile,parseSnapshot,rpcSnapshot,loadJSON,serial,DEMO,demoRPC};
  if (typeof module !== 'undefined' && module.exports) module.exports=api;
  else world.PrefundCore=Object.freeze(api);
})(globalThis);

