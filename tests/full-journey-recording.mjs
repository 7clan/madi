import {chromium} from 'playwright';
import {spawn,execFileSync} from 'node:child_process';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const dir='full-proof';await mkdir(dir,{recursive:true});
execFileSync('ffmpeg',['-y','-loop','1','-i','dist/assets/nails.webp','-t','8','-vf','scale=640:360:force_original_aspect_ratio=decrease,pad=640:360:(ow-iw)/2:(oh-ih)/2,format=yuv420p','-c:v','libvpx-vp9','-b:v','0','-crf','32',dir+'/sample.webm'],{stdio:'ignore'});
const media=await readFile(dir+'/sample.webm');
const server=spawn('python3',['-m','http.server','8765','--bind','127.0.0.1','--directory','dist'],{stdio:'ignore'});
const base='http://127.0.0.1:8765', checkout='https://checkout.moyasar.com/demo-academy', player='https://customer-demo.cloudflarestream.com/demo/iframe';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const course={id:id(1),slug:'nail-foundations',title_en:'Nail foundations · Demo course',title_ar:'أساسيات الأظافر · دورة تجريبية',description_en:'Safe preparation, hygiene and professional manicure techniques. Demonstration only.',description_ar:'التحضير الآمن والنظافة وتقنيات المانيكير.',price_minor:25000,currency:'SAR',published:true,sales_enabled:true,terms_version:'demo-only'};
const courses=[course],lessons=[{id:id(2),course_id:course.id,position:1,title_en:'Professional preparation',title_ar:'التحضير الاحترافي',stream_uid:'a'.repeat(32),published:true,completed:false}],slots=[{id:id(3),starts_at:'2027-01-15T09:00:00Z',active:true}],bookings=[],orders=[],auditLog=[];
let signed=false,admin=false,mfa=false,registered=false,paid=false,confirmed=false,sequence=20,browser,context,page;
const chapters=[],errors=[];let started=Date.now();
const html=(title,body)=>'<!doctype html><html><head><meta charset="utf-8"><title>'+title+'</title><style>body{font:20px Arial;background:#f8f4f1;color:#29232a;display:grid;place-items:center;min-height:90vh;margin:0}main{background:white;border:1px solid #ddd;padding:44px;width:min(640px,85vw);border-radius:12px}h1{font-family:Georgia;font-weight:400}button,a{display:inline-block;background:#694957;color:white;padding:14px 22px;border:0;border-radius:5px;text-decoration:none;font:inherit}p{line-height:1.5}</style></head><body><main>'+body+'</main></body></html>';
try{
 for(let i=0;i<40;i++){try{if((await fetch(base)).ok)break}catch{}await new Promise(r=>setTimeout(r,200))}
 browser=await chromium.launch({headless:true});
 context=await browser.newContext({viewport:{width:1366,height:900},recordVideo:{dir,size:{width:1366,height:900}}});
 page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));started=Date.now();
 await context.route('**/api/academy/**',async route=>{
 const p=new URL(route.request().url()).pathname.split('/api/academy/')[1];let b={},status=200;const input=route.request().method()==='POST'?route.request().postDataJSON():{};
 const deny=()=>{status=403;b={error:'Access denied: administrator MFA or verified purchase required'}};
 if(p==='catalog')b=courses.filter(c=>c.published);
 else if(p==='register'){registered=true;b={message:'Demo: confirmation email requested (no real email sent).'}}
 else if(p==='login'){signed=true;admin=input.email.startsWith('admin');mfa=false;b={signedIn:true}}
 else if(p==='me'){b={signedIn:signed,admin:admin&&mfa,mfaRequired:admin&&!mfa};if(!signed)status=401}
 else if(p==='logout'){signed=false;admin=false;mfa=false;b={signedIn:false}}
 else if(p==='mfa/factors')b=[{id:id(8),name:'Demo authenticator'}];
 else if(p==='mfa/verify'){if(admin&&input.code==='123456'){mfa=true;b={verified:true}}else deny()}
 else if(p==='orders')b=admin?[]:orders;
 else if(p==='checkout'){if(!signed||admin||!registered||input.terms_version!=='demo-only')deny();else{orders.splice(0,orders.length,{id:id(4),course_id:course.id,amount_minor:course.price_minor,currency:'SAR',status:'pending'});b={url:checkout}}}
 else if(p==='sync'){if(paid&&orders.length)orders[0].status='paid';b={ok:true}}
 else if(p==='lessons'){if(!paid)deny();else b=lessons.filter(l=>l.course_id===course.id)}
 else if(p==='video'){if(!paid)deny();else b={url:player}}
 else if(p==='progress'){if(!paid)deny();else{lessons.find(l=>l.id===input.lesson_id).completed=true;b={completed:true}}}
 else if(p==='availability')b=slots.filter(s=>s.active&&!bookings.some(x=>Date.parse(x.preferred_start)===Date.parse(s.starts_at)&&x.status==='confirmed'));
 else if(p==='my-bookings')b=admin?[]:bookings;
 else if(p==='booking'){const slot=slots.find(s=>Date.parse(s.starts_at)===Date.parse(input.start+':00+03:00'));if(!slot)deny();else{const record={id:id(++sequence),student_id:id(5),contact_email:'student@example.test',format:input.format,preferred_start:slot.starts_at,notes:input.notes,status:'requested'};bookings.push(record);b=record}}
 else if(p==='booking/cancel'){const r=bookings.find(x=>x.id===input.id&&x.status==='requested');if(r){r.status='canceled';b=r}else deny()}
 else if(p==='recover')b={message:'Demo: recovery email requested (no real email sent).'};
 else if(p==='reset-password')b={message:'Demo: password reset confirmed.'};
 else if(p.startsWith('admin/')){
 if(!admin||!mfa)deny();
 else if(p==='admin/overview')b={courses,lessons,orders,bookings,slots,auditLog};
 else{auditLog.unshift({id:++sequence,actor_id:id(6),action:p,created_at:new Date().toISOString()});
 if(p==='admin/course'){const c={...input,id:input.id||id(++sequence),currency:'SAR',sales_enabled:true,terms_version:'demo-only'};const ix=courses.findIndex(x=>x.id===c.id);if(ix<0)courses.push(c);else courses[ix]=c;b=c}
 else if(p==='admin/upload')b={uid:'b'.repeat(32),uploadURL:'https://upload.videodelivery.net/demo-upload'};
 else if(p==='admin/lesson'){const l={...input,id:input.id||id(++sequence),completed:false};const ix=lessons.findIndex(x=>x.id===l.id);if(ix<0)lessons.push(l);else lessons[ix]=l;b=l}
 else if(p==='admin/slot'){const s=input.id?slots.find(x=>x.id===input.id):{id:id(++sequence),starts_at:new Date(input.start+':00+03:00').toISOString()};s.active=input.active;if(!input.id)slots.push(s);b=s}
 else if(p==='admin/booking'){const r=bookings.find(x=>x.id===input.id);r.status=input.status;confirmed=input.status==='confirmed';b=r}else{status=404;b={error:'Unimplemented demo endpoint'}}}}
 else{status=404;b={error:'Unimplemented demo endpoint'}};
 await route.fulfill({status,contentType:'application/json',body:JSON.stringify(b)});
 });
 await context.route('https://checkout.moyasar.com/**',async r=>{
 if(r.request().url().endsWith('/demo-paid')){paid=true;await r.fulfill({status:200,contentType:'text/html',body:html('Mock payment approved','<h1>Demo payment approved</h1><p>No money was charged. Return to the academy and refresh purchases to demonstrate verification.</p><a href="'+base+'/academy/#account">Return to academy</a>')})}
 else await r.fulfill({status:200,contentType:'text/html',body:html('Simulated hosted checkout','<p>SIMULATION · NOT A REAL MOYASAR PAGE</p><h1>Secure checkout demonstration</h1><p>Nail foundations · SAR 250.00</p><p>No card details are collected. This screen simulates a provider-hosted checkout.</p><a href="https://checkout.moyasar.com/demo-paid">Simulate successful payment</a>')});
 });
 await context.route('https://customer-demo.cloudflarestream.com/**',async r=>{
 if(r.request().url().endsWith('.webm')){await r.fulfill({status:200,contentType:'video/webm',body:media});return}
 await r.fulfill({status:200,contentType:'text/html',body:'<!doctype html><html><body style="margin:0;background:#171217;color:white;font:16px Arial"><p style="padding:8px;margin:0">SIMULATED PRIVATE PLAYER · Portfolio image sample, not a real lesson</p><video autoplay muted controls playsinline style="width:100%;max-height:85vh" src="https://customer-demo.cloudflarestream.com/sample.webm"></video></body></html>'});
 });
 await context.route('https://upload.videodelivery.net/**',r=>r.fulfill({status:200,headers:{'Access-Control-Allow-Origin':'*'},body:'Mock upload received'}));
 const banner=async label=>{await page.evaluate(t=>{let el=document.getElementById('demo-proof-banner');if(!el){el=document.createElement('div');el.id='demo-proof-banner';Object.assign(el.style,{position:'fixed',bottom:'14px',left:'16px',right:'16px',zIndex:'2147483647',background:'#29232a',color:'#fff',font:'16px Arial',padding:'14px 20px',borderRadius:'9px',pointerEvents:'none',boxShadow:'0 3px 16px #0005'});document.body.append(el)}el.textContent='DEMO • Simulated services | '+t},label);chapters.push({seconds:Math.round((Date.now()-started)/1000),label});console.log('Chapter '+label);await page.waitForTimeout(1800)};
 const click=async loc=>{await loc.scrollIntoViewIfNeeded();await page.waitForTimeout(350);await loc.click();await page.waitForTimeout(450)};
 const fill=async(loc,val)=>{await loc.scrollIntoViewIfNeeded();await loc.fill(val);await page.waitForTimeout(200)};
 const login=async email=>{await fill(page.locator('#auth input[name=email]'),email);await fill(page.locator('#auth input[name=password]'),'example-password-123');await click(page.locator('#auth button[type=submit]'));await page.locator('#library').waitFor()};
 await page.goto(base);await banner('01 · Main website');await click(page.locator('a[href="academy/"]').first());await page.getByText(course.title_en).waitFor();await banner('02 · Online academy and course catalog');
 await click(page.locator('#lang'));assert.equal(await page.locator('html').getAttribute('dir'),'rtl');await banner('03 · Arabic right-to-left layout');await click(page.locator('#lang'));
 await click(page.locator('#catalog button').first());await banner('04 · Student must sign in before purchasing');
 await fill(page.locator('#auth input[name=email]'),'student@example.test');await fill(page.locator('#auth input[name=password]'),'example-password-123');await click(page.locator('#register'));await page.getByText('Demo: confirmation email requested').waitFor();await banner('05 · Student registration (email simulated)');
 await login('student@example.test');await banner('06 · Signed in, no purchased courses yet');
 await page.goto(base+'/academy/admin.html');await page.getByText('Administrator sign-in required.',{exact:false}).waitFor();await banner('07 · Student cannot access administrator records');
 await page.goto(base+'/academy/#account');await page.locator('#library').waitFor();await page.locator('#catalog button').first().waitFor();await click(page.locator('#accept-terms'));await banner('08 · Accept purchase terms');await click(page.locator('#catalog button').first());await page.waitForURL(checkout);await banner('09 · Hosted checkout simulation — no card details or money');
 await click(page.getByText('Simulate successful payment'));await banner('10 · Simulated payment approved');await click(page.getByText('Return to academy'));await page.locator('#library').waitFor();await page.getByText('pending',{exact:false}).first().waitFor();await banner('11 · Pending order before verification');await click(page.locator('#refresh'));await page.getByRole('button',{name:'Open lessons'}).waitFor();await banner('12 · Verified mock payment unlocks course');
 await click(page.getByRole('button',{name:'Open lessons'}));await click(page.getByRole('button',{name:'1 · Professional preparation'}));await page.locator('#player iframe').waitFor();await page.locator('#player iframe').scrollIntoViewIfNeeded();await page.frameLocator('#player iframe').locator('video').evaluate(v=>v.play());await page.waitForTimeout(1000);assert.ok(await page.frameLocator('#player iframe').locator('video').evaluate(v=>v.currentTime>0&&!v.paused),'Sample video must visibly play');await banner('13 · Private player simulation with sample media');await page.waitForTimeout(3500);await click(page.getByRole('button',{name:'Mark complete'}));await page.getByRole('button',{name:'Completed',exact:true}).waitFor();await banner('14 · Lesson completion saved');
 await page.locator('#booking-form select[name=start]').selectOption('2027-01-15T12:00');await fill(page.locator('#booking-form textarea'),'Private coaching on nail preparation.');await click(page.locator('#booking-form button[type=submit]'));await page.getByText('Request received. Awaiting confirmation.').waitFor();await banner('15 · Student submits appointment request');
 await click(page.locator('#logout'));await page.locator('#auth').waitFor();await click(page.locator('#recover-toggle'));await fill(page.locator('#recover-form input[name=email]'),'student@example.test');await click(page.locator('#recover-form button'));await banner('16 · Password recovery request (email simulated)');await click(page.locator('#recover-toggle'));
 await login('admin@example.test');await page.locator('#mfa').waitFor();assert.equal(await page.locator('#admin-link').isVisible(),false);await banner('17 · Administrator must enter second factor');await fill(page.locator('#mfa-form input[name=code]'),'123456');await click(page.locator('#mfa-form button'));await page.locator('#admin-link').waitFor();await banner('18 · Simulated authenticator verification');await click(page.locator('#admin-link'));await page.locator('#admin').waitFor();await banner('19 · Academy Studio dashboard');
 const cf=page.locator('#course-form');await fill(cf.locator('[name=slug]'),'advanced-gel');await fill(cf.locator('[name=price]'),'350');await fill(cf.locator('[name=title_en]'),'Advanced gel techniques');await fill(cf.locator('[name=title_ar]'),'تقنيات الجل المتقدمة');await fill(cf.locator('[name=description_en]'),'Demo course created in administrator studio.');await fill(cf.locator('[name=description_ar]'),'دورة تجريبية.');await cf.locator('[name=published]').check();await click(cf.locator('button[type=submit]'));await page.locator('#course-list').getByText('Advanced gel techniques').waitFor();await banner('20 · Create and publish a new course');
 await page.locator('#upload-form input').setInputFiles(dir+'/sample.webm');await click(page.locator('#upload-form button'));await page.getByText('Upload received.',{exact:false}).waitFor();await banner('21 · Upload sample video via mock private upload URL');
 const lf=page.locator('#lesson-form');await lf.locator('[name=course_id]').selectOption({label:'Advanced gel techniques'});await fill(lf.locator('[name=position]'),'1');await fill(lf.locator('[name=title_en]'),'Gel structure lesson');await fill(lf.locator('[name=title_ar]'),'درس بنية الجل');await lf.locator('[name=published]').check();await click(lf.locator('button[type=submit]'));await page.locator('#lesson-list').getByText('Gel structure lesson').waitFor();await banner('22 · Attach private video and publish lesson');
 await fill(page.locator('#slot-form input'),'2027-01-16T14:00');await click(page.locator('#slot-form button'));await page.locator('#slot-list article').nth(1).waitFor();await banner('23 · Publish a new available appointment');await click(page.locator('#booking-list').getByRole('button',{name:'confirmed',exact:true}));await page.locator('#booking-list').getByRole('button',{name:'canceled',exact:true}).waitFor();await banner('24 · Madina confirms the student booking');
 await page.locator('#order-list').scrollIntoViewIfNeeded();await banner('25 · Order history and paid amount');await page.locator('#audit-list').scrollIntoViewIfNeeded();await banner('26 · Administrative audit trail');
 await click(page.locator('#signout'));await page.locator('#auth').waitFor();await login('student@example.test');await page.locator('#my-bookings').getByText('confirmed',{exact:false}).waitFor();await banner('27 · Student sees confirmed appointment');await page.locator('#catalog').scrollIntoViewIfNeeded();await page.getByText('Advanced gel techniques').waitFor();await banner('28 · Newly published course is visible to students');
 assert.ok(registered&&paid&&confirmed&&lessons[0].completed&&courses.length===2&&lessons.length===2);assert.deepEqual(errors,[]);
 await page.waitForTimeout(2000);await context.close();context=null;await browser.close();browser=null;
 await writeFile(dir+'/chapters.json',JSON.stringify(chapters,null,2));console.log('FULL JOURNEY PASSED: '+chapters.length+' chapters, all provider interactions simulated.');
}finally{if(context)await context.close();if(browser)await browser.close();server.kill()}
