import {chromium} from 'playwright';
import {spawn} from 'node:child_process';
import {mkdir} from 'node:fs/promises';
import assert from 'node:assert/strict';
const dir='proof';await mkdir(dir,{recursive:true});
const server=spawn('python3',['-m','http.server','8765','--bind','127.0.0.1','--directory','dist'],{stdio:'ignore'});
let browser;
try{
 for(let i=0;i<30;i++){try{if((await fetch('http://127.0.0.1:8765')).ok)break}catch{}await new Promise(r=>setTimeout(r,200))}
 browser=await chromium.launch({headless:true});
 const context=await browser.newContext({viewport:{width:1366,height:900},recordVideo:{dir,size:{width:1366,height:900}}});
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 const course={id:'00000000-0000-4000-8000-000000000001',slug:'demo-foundations',title_en:'Demo · Nail foundations',title_ar:'عرض تجريبي · أساسيات الأظافر',description_en:'Illustrative course only. No real purchase.',description_ar:'دورة توضيحية فقط.',price_minor:25000,currency:'SAR',published:true};
 const lesson={id:'00000000-0000-4000-8000-000000000002',course_id:course.id,position:1,title_en:'Demo lesson',title_ar:'درس تجريبي',stream_uid:'a'.repeat(32),published:true,completed:false};
 const booking={id:'00000000-0000-4000-8000-000000000003',student_id:'00000000-0000-4000-8000-000000000004',format:'private',preferred_start:'2027-06-01T09:00:00Z',notes:'Demo request',status:'requested'};
 let signed=false,admin=false,paid=false,completed=false;
 await context.route('**/api/academy/**',async route=>{
 const path=new URL(route.request().url()).pathname.split('/api/academy/')[1];let body={},status=200;
 if(path==='catalog')body=[course];
 else if(path==='login'){signed=true;admin=route.request().postDataJSON().email.startsWith('admin');body={signedIn:true}}
 else if(path==='me'){body={signedIn:signed,admin};if(!signed)status=401}
 else if(path==='logout'){signed=false;admin=false;body={signedIn:false}}
 else if(path==='orders')body=paid?[{id:course.id,course_id:course.id,amount_minor:25000,status:'paid',currency:'SAR'}]:[];
 else if(path==='sync'){paid=true;body={ok:true}}
 else if(path==='lessons')body=[{...lesson,completed}];
 else if(path==='progress'){completed=true;body={completed:true}}
 else if(path==='availability')body=[{starts_at:'2027-06-01T09:00:00Z'}];
 else if(path==='my-bookings')body=[];
 else if(path==='booking')body={status:'requested',id:booking.id};
 else if(path==='admin/overview'){if(!admin)status=403;body={courses:[course],lessons:[lesson],orders:[],bookings:[booking]}}
 else if(path==='admin/booking'){booking.status=route.request().postDataJSON().status;body=booking}
 else {status=404;body={error:'Mock route not implemented'}}
 await route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
 });
 const pause=()=>page.waitForTimeout(1200);
 await page.goto('http://127.0.0.1:8765/academy/');await page.getByText('Demo · Nail foundations').waitFor();await pause();
 await page.locator('#lang').click();assert.equal(await page.locator('html').getAttribute('dir'),'rtl');await pause();await page.screenshot({path:dir+'/arabic.png',fullPage:true});await page.locator('#lang').click();
 await page.locator('#auth input[name=email]').fill('student@example.test');await page.locator('#auth input[name=password]').fill('example-password-123');await page.locator('#auth button[type=submit]').click();await page.locator('#library').waitFor();await pause();
 // Explicit mock event: not a real checkout or payment.
 await page.locator('#refresh').click();await page.getByRole('button',{name:'Open lessons'}).click();await page.getByRole('button',{name:'Mark complete'}).click();await page.getByRole('button',{name:'Completed',exact:true}).waitFor();await pause();await page.screenshot({path:dir+'/student.png',fullPage:true});
 await page.locator('#booking-form select[name=start]').selectOption('2027-06-01T12:00');await page.locator('#booking-form button[type=submit]').click();await page.getByText('Request received. Awaiting confirmation.').waitFor();await pause();
 await page.locator('#logout').click();await page.locator('#auth').waitFor();await page.locator('#auth input[name=email]').fill('admin@example.test');await page.locator('#auth input[name=password]').fill('example-password-123');await page.locator('#auth button[type=submit]').click();await page.locator('#admin-link').waitFor();await page.locator('#admin-link').click();await page.locator('#admin').waitFor();await pause();await page.screenshot({path:dir+'/admin.png',fullPage:true});
 await page.getByRole('button',{name:'confirmed',exact:true}).click();await page.getByRole('button',{name:'canceled',exact:true}).waitFor();await pause();assert.equal(errors.length,0,errors.join('\n'));
 await context.close();await browser.close();browser=null;console.log('Browser walkthrough passed using explicitly mocked API responses.');
}finally{if(browser)await browser.close();server.kill()}
