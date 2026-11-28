import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {readFile,mkdtemp} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createServer} from "node:net";
import {chromium} from "playwright-core";

const listener=createServer();
await new Promise(resolve=>listener.listen(0,"127.0.0.1",resolve));
const port=listener.address().port;
await new Promise(resolve=>listener.close(resolve));
const root="http://127.0.0.1:"+port;
const artifacts=await mkdtemp(join(tmpdir(),"spendguard-viewport-"));
const server=spawn(process.execPath,["node_modules/next/dist/bin/next","start","-H","127.0.0.1","-p",String(port)],{
  env:{...process.env,DATABASE_URL:"",NEXT_TELEMETRY_DISABLED:"1"},windowsHide:true,stdio:"ignore"
});
let browser;
try{
  for(let attempt=0;attempt<100;attempt++){
    if((await fetch(root+"/api/health").catch(()=>null))?.ok)break;
    if(server.exitCode!==null)throw Error("Production server failed to start.");
    await new Promise(resolve=>setTimeout(resolve,150));
  }
  browser=await chromium.launch({channel:process.env.BROWSER_EXECUTABLE?undefined:"chrome",executablePath:process.env.BROWSER_EXECUTABLE,headless:true});
  for(const [width,height] of [[390,844],[768,1024],[1440,1000]]){
    const page=await browser.newPage({viewport:{width,height}});
    const errors=[];
    page.on("pageerror",e=>errors.push(e.message));
    page.on("console",m=>{if(m.type()==="error")errors.push(m.text());});
    page.setDefaultTimeout(6000);
    const click=(name)=>page.getByRole("button",{name,exact:true}).click();
    const fresh=async()=>{await page.goto(root);await page.getByRole("heading",{name:"Treasury workspace"}).waitFor();};
    const has=async(text)=>{await page.getByText(text,{exact:false}).first().waitFor();};
    const noOverflow=async()=>assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await fresh();await noOverflow();
    await page.screenshot({path:join(artifacts,width+".png"),fullPage:true});
    await click("Connect CFO wallet");await has("This workspace uses local test balances");await page.keyboard.press("Escape");
    assert.equal(await page.getByRole("button",{name:"Connect CFO wallet"}).evaluate(el=>el===document.activeElement),true);
    await click("Telegram");await has("Webhook path");await click("Close");
    await click("Faucet");await click("Request 1 SOL");await has("Added 1 sandbox SOL");
    await click("Chart of accounts");const dialog=page.getByRole("dialog");
    await dialog.getByLabel("GL code").fill("6160");await dialog.getByLabel("Account name").fill("Audit services");
    await dialog.getByLabel("Cost center").fill("CC-SEC");await click("Add account");await has("Account 6160 added");
    await click("Delete 6160");await has("Account 6160 deleted");await page.keyboard.press("Escape");
    await click("Infrastructure");await page.getByText("Payment details",{exact:true}).click();
    await page.getByLabel("Payment intent").fill("Verify test invoice");await click("Run payment");await has("SIM-0001");
    await click("Inference");await click("Run payment");await has("amount threshold");await click("Approve voucher");await has("SIM-0002");
    await click("Restricted GL");await click("Run payment");await has("unauthorized gl code");await click("Reject");
    await click("Unknown vendor");await click("Run payment");await click("Approve once (6199)");await has("CC-GEN");
    await page.getByRole("button",{name:"Memo",exact:true}).first().click();await has('"cat": "6199"');await page.keyboard.press("Escape");
    for(const [label,header] of [["Audit CSV","Journal_ID"],["QuickBooks","JournalNo"],["Xero","*Narration"]]){
      const [file]=await Promise.all([page.waitForEvent("download"),click(label)]);
      const csv=await readFile(await file.path(),"utf8");assert(csv.startsWith(header));assert.equal(csv.trim().split("\r\n").length,7);
    }
    await click("Unknown vendor");await click("Run payment");await page.getByLabel("Whitelist account").selectOption("6110");await click("Approve & whitelist");
    await fresh();await click("Hard cap");await click("Run payment");await has("Agent frozen");await click("Inspection log");await has("exceeds hard cap");
    await page.locator(".feedlist summary").first().click();await has("Balance difference");await click("Unfreeze agent");await click("Confirm unfreeze");
    await click("Freeze agent");await click("Confirm freeze");await has("Agent frozen");
    await fresh();await click("Run velocity burst");await click("Inspection log");await has("velocity limit");await has("Agent frozen");
    await fresh();await click("Inference");await click("Run payment");await click("Reject & freeze");await has("Agent frozen");
    await noOverflow();assert.deepEqual(errors,[]);await page.close();console.log(width+"px UI checks passed");
  }
  console.log("Viewport captures: "+artifacts);
}finally{await browser?.close();server.kill();}
