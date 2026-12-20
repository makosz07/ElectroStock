// Run on a clean emulator with two APKs signed with the same debug key.
const {execFileSync} = require('node:child_process');
const assert = require('node:assert/strict');
const {setTimeout: wait} = require('node:timers/promises');
async function connect(url) {
  const socket = new WebSocket(url);
  await new Promise((ok, fail) => { socket.onopen = ok; socket.onerror = fail; });
  let id = 0;
  const evaluate = expression => new Promise((resolve, reject) => {
    const current = ++id;
    const timeout = setTimeout(()=>reject(Error('WebView script timeout')),30000);
    socket.onmessage = ({data}) => {
      const msg = JSON.parse(data);
      if (msg.id !== current) return;
      clearTimeout(timeout);
      if (msg.error || msg.result.exceptionDetails) reject(Error(JSON.stringify(msg)));
      else resolve(msg.result.result.value);
    };
    socket.send(JSON.stringify({id:current, method:'Runtime.evaluate', params:{
      expression:typeof expression==='string'?expression:'('+expression.toString()+')()',
      awaitPromise:true, returnByValue:true
    }}));
  });
  return {
    evaluate,
    textContent:selector=>evaluate('document.querySelector('+JSON.stringify(selector)+').textContent'),
    async waitForSelector(selector) {
      for (let i=0;i<60;i++) {
        if (await evaluate('!!document.querySelector('+JSON.stringify(selector)+')')) return;
        await wait(500);
      }
      throw Error('Missing '+selector);
    }
  };
}
const adb = (...args) => execFileSync('adb', args, {encoding:'utf8',timeout:60000}).trim();
const pkg = 'electrostock.com.debug';
async function launch(apk) {
  let pid;
  for (let attempt=0;attempt<6;attempt++) {
    try {
      console.log(adb('install','--no-streaming','-r','--user','0',apk));
      await wait(2500);
      console.log(adb('shell','pm','path',pkg));
      const activity = adb('shell','cmd','package','resolve-activity','--brief','--user','0',pkg).split('\n').pop();
      console.log('Launcher', activity);
      if (!activity.startsWith(pkg+'/')) throw Error('Package manager is not ready');
      console.log(adb('shell','am','start','-W','--user','0','-n',activity));
      await wait(3000);
      pid = adb('shell','pidof',pkg);
      if (pid) break;
    } catch (error) {
      console.log(error.message);
      if (attempt===5) throw error;
      await wait(8000);
    }
  }
  console.log('Launched app process', pid);
  adb('forward','tcp:9222','localabstract:webview_devtools_remote_'+pid);
  for (let i=0;i<60;i++) {
    await wait(1000);
    try {
      const tabs = await (await fetch('http://127.0.0.1:9222/json/list', {signal:AbortSignal.timeout(3000)})).json();
      if (i===2) console.log('WebView URLs',tabs.map(t=>t.url.split('?')[0]));
      const page = tabs.find(t=>t.url==='file:///android_asset/index.html');
      if (page) return await connect(page.webSocketDebuggerUrl.replace('localhost', '127.0.0.1'));
    } catch (error) { if (i===59) throw error; }
  }
  throw Error('App WebView unavailable');
}
(async()=>{
  const old = await launch('previous.apk');
  await old.waitForSelector('#loginView:not(.hidden)');
  await old.evaluate(async()=>{
    setAuthMode('register');
    document.querySelector('#loginUser').value='upgrade';
    document.querySelector('#loginPass').value='sample';
    await doAuth();
    await selectProfile('blank');
    await addPart('upgrade',{name:'R 100Ω',quantity:7});
  });
  adb('shell','am','force-stop',pkg);
  const page = await launch('app/build/outputs/apk/debug/app-debug.apk');
  await page.waitForSelector('#loginView:not(.hidden)');
  await page.evaluate(async()=>{
    document.querySelector('#loginUser').value='upgrade';
    document.querySelector('#loginPass').value='sample';
    await doAuth();
  });
  await page.waitForSelector('.part-card');
  assert.equal(await page.textContent('.part-card-name'),'R 100Ω');
  assert.equal(await page.textContent('.part-card-stock'),'7');
  await page.evaluate(()=>document.querySelector('.part-card').click());
  await page.waitForSelector('#qtyInput');
  adb('shell','input','keyevent','4');
  await page.waitForSelector('#modalOverlay.hidden');
  console.log('Upgrade preserved account, part and quantity. Android Back closed details.');
})().then(()=>process.exit(0)).catch(e=>{ console.error(e); process.exit(1); });
