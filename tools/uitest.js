// Drives the page in headless Edge over CDP and checks the multi-user features.
const { spawn } = require('child_process');
const port = 9361, url = process.argv[2], prof = process.argv[3];
const edge = spawn('C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  ['--headless=new', '--disable-gpu', `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, '--window-size=1500,1000', 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let ws, id = 0; const wait = {};
const send = (method, params = {}) => new Promise(r => { const i = ++id; wait[i] = r; ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async expr => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 400)); return r.result.result.value; };
let bad = 0; const check = (n, ok, v) => { if (!ok) bad++; console.log((ok ? 'ok   ' : 'FAIL ') + n + (ok ? '' : ' -> ' + JSON.stringify(v))); };
(async () => {
  let targets;
  for (let i = 0; i < 40; i++) { try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); break; } catch { await sleep(250); } }
  const page = targets.find(t => t.type === 'page');
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise(r => ws.onopen = r);
  ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && wait[d.id]) { wait[d.id](d); delete wait[d.id]; } };
  await send('Page.enable'); await send('Runtime.enable');
  const errors = []; ws.addEventListener('message', m => { const d = JSON.parse(m.data); if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text); });
  await send('Page.navigate', { url }); await sleep(2500);

  check('welcome shown on first visit', await ev(`document.querySelector('#welcome').open`), false);
  await ev(`document.querySelector('#startName').value='Tester'; document.querySelector('#startFac').value='Asmodian'; document.querySelector('#welcomeKisenal').checked=true; document.querySelector('#startB').click(); 1`);
  check('start: name + faction + prices', await ev(`S.name==='Tester' && S.fac==='Asmodian' && S.prices['Wrathful Ego']===4789000 && !document.querySelector('#welcome').open`), await ev('JSON.stringify({n:S.name,f:S.fac})'));
  check('asmodian target is Ebony line', /Ebony|Star|Dark/.test(await ev(`IT[S.target].n`)), await ev(`IT[S.target].n`));
  check('header shows profile', await ev(`document.querySelector('#who').textContent`) === 'Tester', 0);
  await ev(`S.stock['Wrathful Ego']=7; upd(); 1`);
  // share link round trip
  const packed = await ev(`pack(strip(S))`);
  const back = await ev(`unpack(${JSON.stringify(packed)}).then(p=>p.name+'|'+p.fac+'|'+p.stock['Wrathful Ego'])`);
  check('share pack/unpack', back === 'Tester|Asmodian|7', back);
  console.log('     share link length', packed.length);
  // new profile is separate
  await ev(`addProfile(blank('Alt')); 1`);
  check('new profile empty + selected', await ev(`S.name==='Alt' && !S.stock['Wrathful Ego'] && PROF.list.length===2`), await ev('PROF.list.map(p=>p.name)'));
  await ev(`PROF.cur=0; S=PROF.list[0]; upd(); 1`);
  check('switch back keeps inventory', await ev(`S.stock['Wrathful Ego']===7`), 0);
  // import formats
  check('import our format', await ev(`profilesIn({app:'craft-bench',v:1,profiles:[{name:'X',stock:{a:1}}]}).length===1`), 0);
  check('import old single backup', await ev(`profilesIn({stock:{a:1},prices:{}}).length===1`), 0);
  check('reject junk', await ev(`(()=>{try{profilesIn({foo:1});return false}catch(e){return true}})()`), 0);
  // step boxes + total materials
  await ev(`PROF.cur=0; S=PROF.list[0]; S.fac='Elyos'; S.target=null; S.view='steps'; S.showAll=false; S.stock={'Splendent White Dragon Lord Longsword':1}; upd(); 1`);
  check('every craft box is shown (9)', await ev(`document.querySelectorAll('#view .box:not(.final)').length===9 && document.querySelectorAll('#view .box.done').length===7`), await ev(`document.querySelectorAll('#view .box:not(.final)').length`));
  check('next box is Wise, marked 100%', await ev(`(()=>{const b=document.querySelector('#view .box.next');return !!b && b.textContent.includes('Wise Dragon Lord Longsword') && b.textContent.includes('100%')})()`), 0);
  check('no combo/proc choices left', await ev(`!document.querySelector('[data-did]') && !document.querySelector('#crafted') && !document.querySelector('#view').textContent.includes('skip the next box')`), 0);
  await ev(`(()=>{const i=document.querySelector('#view .box.next input[data-have]'); i.checked=true; i.dispatchEvent(new Event('change',{bubbles:true}))})(); 1`);
  check('"I have it" marks Wise owned, Splendent Wise box stays', await ev(`S.stock['Wise Dragon Lord Longsword']===1 && document.querySelectorAll('#view .box:not(.final)').length===9 && document.querySelector('#view .box.next').textContent.includes('Splendent Wise Dragon Lord Longsword')`), await ev(`document.querySelector('#view .box.next')?.textContent.slice(0,80)`));
  await ev(`(()=>{const i=[...document.querySelectorAll('#view input[data-have]')].find(x=>x.dataset.have==='Wise Dragon Lord Longsword'); i.checked=false; i.dispatchEvent(new Event('change',{bubbles:true}))})(); 1`);
  check('untick removes it again', await ev(`!S.stock['Wise Dragon Lord Longsword']`), 0);
  check('done boxes show ticked', await ev(`[...document.querySelectorAll('#view .box.done input[data-have]')].every(i=>i.checked)`), 0);
  await ev(`document.querySelector('#tabs [data-view=total]').click(); 1`);
  check('total tab lists materials', await ev(`document.querySelectorAll('#view table.tm tr').length>5 && document.querySelector('#view').textContent.includes('Crafted along the way')`), 0);
  const k = await ev(`(()=>{const i=document.querySelector('#view input[data-stock]'); i.value='4'; i.dispatchEvent(new Event('change',{bubbles:true})); return i.dataset.stock})()`);
  check('Have box saves', await ev(`S.stock[${JSON.stringify(k)}]===4`), k);
  const pk = await ev(`(()=>{const i=document.querySelector('#view input[data-price]'); i.value='777'; i.dispatchEvent(new Event('change',{bubbles:true})); return i.dataset.price})()`);
  check('Price box saves', await ev(`S.prices[${JSON.stringify(pk)}]===777`), pk);
  // ✓ "have all of it" boxes
  const gk = await ev(`(()=>{const b=[...document.querySelectorAll('#view input[data-got]')].find(i=>!i.checked); if(!b) return null; S.stock[b.dataset.got]=2; b.checked=true; b.dispatchEvent(new Event('change',{bubbles:true})); return b.dataset.got+'|'+b.dataset.need})()`);
  const [gName, gNeed] = (gk || '|').split('|');
  check('tick sets Have to the amount needed', gk && await ev(`S.stock[${JSON.stringify(gName)}]===${+gNeed}`), gk);
  await ev(`(()=>{const b=document.querySelector('#view input[data-got="'+CSS.escape(${JSON.stringify(gName)})+'"]'); b.checked=false; b.dispatchEvent(new Event('change',{bubbles:true}))})()`);
  check('untick puts the old number back', await ev(`S.stock[${JSON.stringify(gName)}]===2`), await ev(`S.stock[${JSON.stringify(gName)}]`));
  await ev(`document.querySelector('#tabs [data-view=steps]').click(); 1`);
  const sk = await ev(`(()=>{const b=[...document.querySelectorAll('#view .box input[data-got]')].find(i=>!i.checked); if(!b) return null; b.checked=true; b.dispatchEvent(new Event('change',{bubbles:true})); return b.dataset.got+'|'+b.dataset.need})()`);
  check('tick in a step box', sk && await ev(`S.stock[${JSON.stringify(sk.split('|')[0])}]>=${+sk.split('|')[1]}`), sk);
  // stock is shared out over the steps left, and "I have it" spends a step's materials (user's ring case)
  await ev(`S.view='steps'; S.fac='Elyos'; S.stock={'True Dragon Lord Ring':1,"Artisan's Splendent Sapphire Ring":1,'Enhanced Thick Balaur Scale':8,'Wrathful Mind':4,
    'Radiant Sapphire Gemstone':3,'Radiant Odyle':2,"Artisan's Ultimate Refining Stone":2}; S.used={};
    S.target=+Object.keys(IT).find(k=>IT[k].n==='Splendent White Dragon Lord Ring'&&IT[k].f!=='Asmodian'); upd(); 1`);
  const cnt = (box, mat) => `(()=>{const b=[...document.querySelectorAll('#view .box')].find(x=>x.querySelector('.bx-name')?.textContent.trim()===${JSON.stringify(box)}); const l=b&&[...b.querySelectorAll('.ml')].find(x=>x.querySelector('.mn').textContent.includes(${JSON.stringify(mat)})); return l?l.querySelector('.mc').textContent.trim():null})()`;
  check('done step shows materials as used', /used/.test(await ev(cnt('True Dragon Lord Ring', 'Wrathful Mind'))) && await ev(`!document.querySelector('#view .box.done input[data-got]')`), await ev(cnt('True Dragon Lord Ring', 'Wrathful Mind')));
  const s6 = await ev(cnt('White Dragon Lord Ring', 'Radiant Sapphire Gemstone')), s7 = await ev(cnt('Splendent White Dragon Lord Ring', 'Radiant Sapphire Gemstone'));
  check('stock not counted twice (3/5 then 0/1)', s6 === '3/5' && s7 === '0/1', [s6, s7]);
  const npRow = mat => `(()=>{const r=[...document.querySelectorAll('#view .needp .np-row')].find(x=>x.querySelector('.mn')?.textContent.includes(${JSON.stringify(mat)})); return r?[r.querySelector('input').value,r.querySelector('.nd').textContent,r.querySelector('.lf').textContent].join('|'):null})()`;
  check('top panel: Radiant Sapphire have 3, need 6, left 3', await ev(npRow('Radiant Sapphire Gemstone')) === '3|6|3', await ev(npRow('Radiant Sapphire Gemstone')));
  check('top panel: Enhanced Hard need 17 (11 + 6)', await ev(npRow('Enhanced Hard Balaur Scale')) === '0|17|17', await ev(npRow('Enhanced Hard Balaur Scale')));
  await ev(`(()=>{const i=document.querySelector('#view .needp input[data-stock="Radiant Odyle"]'); i.value='9'; i.dispatchEvent(new Event('input',{bubbles:true}))})(); 1`); await sleep(900);
  check('typing in the panel recalculates', await ev(npRow('Radiant Odyle')) === '9|4|✓' && await ev(`document.activeElement?.dataset?.stock==='Radiant Odyle'`), await ev(npRow('Radiant Odyle')));
  await ev(`S.stock['Radiant Odyle']=2; upd(); 1`);
  const tickTrue = on => `(()=>{const i=[...document.querySelectorAll('#view input[data-have]')].find(x=>x.dataset.have==='Splendent True Dragon Lord Ring'); i.checked=${on}; i.dispatchEvent(new Event('change',{bubbles:true}))})(); 1`;
  await ev(tickTrue(true));
  check('crafting step 5 spends its materials', await ev(`S.stock['True Dragon Lord Ring']===0 && S.stock['Enhanced Thick Balaur Scale']===4 && S.stock['Wrathful Mind']===2 && S.stock['Splendent True Dragon Lord Ring']===1`), await ev(`JSON.stringify(S.stock)`));
  check('next step now sees only what is left', await ev(cnt('White Dragon Lord Ring', 'Wrathful Mind')) === '2/2', await ev(cnt('White Dragon Lord Ring', 'Wrathful Mind')));
  await ev(tickTrue(false));
  check('untick gives the materials back', await ev(`S.stock['True Dragon Lord Ring']===1 && S.stock['Enhanced Thick Balaur Scale']===8 && S.stock['Wrathful Mind']===4 && !S.stock['Splendent True Dragon Lord Ring']`), await ev(`JSON.stringify(S.stock)`));
  // persistence after reload
  await send('Page.reload'); await sleep(2000);
  check('saved after reload, no welcome again', await ev(`PROF.list.length===2 && !document.querySelector('#welcome').open`), await ev('PROF.list.map(p=>p.name)'));
  // shared link opens as a new profile (confirm auto-accepted)
  await ev(`window.confirm=()=>true; 1`);
  await send('Page.navigate', { url: url + '#p=' + packed }); await sleep(500);
  await ev(`window.confirm=()=>true; 1`); await sleep(2500);
  const names = await ev(`PROF.list.map(p=>p.name)`);
  check('opening share link adds profile', names.some(n => /shared/.test(n)) || names.length === 3, names);
  check('no JS errors', errors.length === 0, errors);
  edge.kill(); process.exit(bad ? 1 : 0);
})().catch(e => { console.log('ERROR', e.message); edge.kill(); process.exit(2); });
