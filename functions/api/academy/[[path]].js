// Cloudflare Pages Function. All access decisions are server-side.
const fail=(status,message)=>{throw Object.assign(new Error(message),{status})};
const json=(data,status=200,extra={})=>new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Strict-Transport-Security":"max-age=31536000","Referrer-Policy":"no-referrer","Content-Security-Policy":"default-src 'none'; frame-ancestors 'none'",...extra}});
const uuid=x=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const eq=x=>"eq."+x;
const cookie=(token,max=3600)=>"__Host-academy="+token+"; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age="+max;
async function read(req,limit=4096){if(!(req.headers.get("content-type")||"").startsWith("application/json"))fail(415,"JSON required");const reader=req.body?.getReader();if(!reader)fail(400,"Missing body");let size=0,parts=[];while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit){await reader.cancel();fail(413,"Request too large")}parts.push(value)}let bytes=new Uint8Array(size),offset=0;for(const part of parts){bytes.set(part,offset);offset+=part.length}try{const body=JSON.parse(new TextDecoder().decode(bytes));if(!body||typeof body!=="object"||Array.isArray(body))fail(400,"Expected object");return body}catch{fail(400,"Invalid JSON")}}
async function upstream(url,headers,method="GET",body){const r=await fetch(url,{method,redirect:"error",signal:AbortSignal.timeout(12000),headers:{"Content-Type":"application/json",...headers},...(body===undefined?{}:{body:JSON.stringify(body)})});let data;try{data=await r.json()}catch{data=null}if(!r.ok)throw Object.assign(new Error("Provider request failed"),{upstream:r.status});return data}
async function db(e,table,query={},method="GET",body){const key=e.SUPABASE_SERVICE_ROLE_KEY;return upstream(e.SUPABASE_URL+"/rest/v1/"+table+"?"+new URLSearchParams(query),{apikey:key,Authorization:"Bearer "+key,Prefer:"return=representation"},method,body)}
async function auth(e,path,method="GET",body,token){return upstream(e.SUPABASE_URL+"/auth/v1/"+path,{apikey:e.SUPABASE_ANON_KEY,Authorization:"Bearer "+(token||e.SUPABASE_ANON_KEY)},method,body)}
function sessionToken(req){return (req.headers.get("cookie")||"").match(/(?:^|;\s*)__Host-academy=([^;]+)/)?.[1]}
function claims(token){try{const p=token.split(".")[1];return JSON.parse(atob(p.replace(/-/g,"+").replace(/_/g,"/")))}catch{fail(401,"Invalid session")}}
async function user(e,req){const token=sessionToken(req);if(!token)fail(401,"Sign in required");let u;try{u=await auth(e,"user","GET",undefined,token)}catch(err){if(err.upstream===401||err.upstream===403)fail(401,"Session expired");throw err}if(!u.email_confirmed_at||!uuid(u.id))fail(403,"Confirm your email first");const c=claims(token);if(c.sub!==u.id||!uuid(c.session_id)||!Number.isFinite(c.exp)||c.exp<=Date.now()/1000)fail(401,"Invalid session");const revoked=await db(e,"academy_revoked_sessions",{session_id:eq(c.session_id),select:"session_id",limit:"1"});if(revoked.length)fail(401,"Session ended");if(!Number.isFinite(c.iat))fail(401,"Invalid session");const [security]=await db(e,"academy_user_security",{student_id:eq(u.id),select:"revoked_before",limit:"1"});if(security&&c.iat*1000<=Date.parse(security.revoked_before))fail(401,"Session ended");return {...u,session:c}}
async function limit(e,key,count,seconds){const k=await crypto.subtle.importKey("raw",new TextEncoder().encode(e.RATE_LIMIT_SECRET),{name:"HMAC",hash:"SHA-256"},false,["sign"]);const hash=Array.from(new Uint8Array(await crypto.subtle.sign("HMAC",k,new TextEncoder().encode(key))),b=>b.toString(16).padStart(2,"0")).join("");const allowed=await db(e,"rpc/academy_rate_limit",{},"POST",{p_bucket:hash,p_limit:count,p_window:seconds});if(allowed!==true)fail(429,"Too many requests. Try again later")}
async function audit(e,u,action,target){await db(e,"academy_audit",{},"POST",{actor_id:u.id,action,target_id:uuid(target)?target:null})}
async function moy(e,path,method="GET",body){if(!e.MOYASAR_SECRET_KEY)fail(503,"Checkout is not configured");return upstream("https://api.moyasar.com/v1/"+path,{Authorization:"Basic "+btoa(e.MOYASAR_SECRET_KEY+":")},method,body)}
async function reconcile(e,o){if(!o.invoice_id)return o.status;const invoice=await moy(e,"invoices/"+o.invoice_id);if(invoice.id!==o.invoice_id||invoice.amount!==o.amount_minor||invoice.currency!==o.currency||invoice.metadata?.order_id!==o.id)fail(409,"Payment details do not match");let next=invoice.status;
 // A paid invoice alone is insufficient when a payment has been reversed or partially refunded.
 if(next==="paid"){
 const valid=Array.isArray(invoice.payments)&&invoice.payments.some(p=>p.invoice_id===o.invoice_id&&p.currency===o.currency&&p.amount===o.amount_minor&&["paid","captured"].includes(p.status)&&p.refunded===0);
 if(!valid)fail(409,"Payment cannot be verified");
 }
 if(next==="initiated"||next==="on_hold")next="pending";
 if(next==="voided")next="canceled";
 if(!["paid","pending","refunded","canceled","expired","failed"].includes(next))fail(409,"Unrecognized payment state");
 if(next!==o.status){const updated=await db(e,"academy_orders",{id:eq(o.id),status:eq(o.status)},"PATCH",{status:next});if(!updated[0])fail(409,"Order changed, retry");}
 return next}
export async function onRequest({request:req,env:e,params}){try{
 const path=(params.path||[]).join("/"),method=req.method,origin=new URL(req.url).origin;
 if(!e.SUPABASE_URL||!e.SUPABASE_SERVICE_ROLE_KEY||!e.SUPABASE_ANON_KEY||e.APP_ORIGIN!==origin||!e.RATE_LIMIT_SECRET||e.RATE_LIMIT_SECRET.length<32)fail(503,"Academy services are not configured");
 if(!["GET","POST"].includes(method))fail(405,"Method not allowed");await limit(e,"api-ip:"+(req.headers.get("CF-Connecting-IP")||"unknown"),180,60);
 // Callback is a notification only. Invoice identity and amount are re-fetched from provider.
 if(path==="payment-callback"&&method==="POST"){await limit(e,"callback:"+(req.headers.get("CF-Connecting-IP")||"unknown"),120,60);const b=await read(req,32768);if(!uuid(b.id))fail(400,"Invalid invoice");const [o]=await db(e,"academy_orders",{invoice_id:eq(b.id),select:"*"});if(o)await reconcile(e,o);return json({received:true})}
 if(method==="POST"&&req.headers.get("origin")!==e.APP_ORIGIN)fail(403,"Cross-origin request rejected");
 if(path==="availability"&&method==="GET"){const now=new Date().toISOString(),end=new Date(Date.now()+90*86400000).toISOString();const [slots,bookings]=await Promise.all([db(e,"academy_slots",{active:"eq.true",and:"(starts_at.gt."+now+",starts_at.lt."+end+")",select:"starts_at",order:"starts_at.asc",limit:"500"}),db(e,"academy_bookings",{status:"eq.confirmed",preferred_start:"gt."+new Date(Date.now()-3600000).toISOString(),select:"preferred_start",limit:"1000"})]);return json(slots.filter(s=>!bookings.some(b=>Math.abs(Date.parse(s.starts_at)-Date.parse(b.preferred_start))<3600000)))}
 if(path==="catalog"&&method==="GET"){const rows=await db(e,"academy_courses",{published:"eq.true",select:"id,slug,title_en,title_ar,description_en,description_ar,price_minor,currency",order:"created_at.asc",limit:"100"});return json(rows.map(c=>({...c,sales_enabled:e.ACADEMY_SALES_ENABLED==="true"&&!!e.TERMS_VERSION,terms_version:e.TERMS_VERSION||null})))}
 if((path==="login"||path==="register"||path==="recover")&&method==="POST"){await limit(e,"auth-ip:"+(req.headers.get("CF-Connecting-IP")||"unknown"),20,900);const b=await read(req);if(typeof b.email!=="string"||b.email.length>254||!/^\S+@\S+\.\S+$/.test(b.email))fail(400,"Enter a valid email");await limit(e,"auth-email:"+b.email.trim().toLowerCase(),8,900);if(path==="recover"){try{await auth(e,"recover","POST",{email:b.email})}catch(err){if(err.upstream===429)fail(429,"Try again later");if(err.upstream!==400&&err.upstream!==422)throw err}return json({message:"If an account exists, check your inbox for a recovery code."})}if(typeof b.email!=="string"||b.email.length>254||typeof b.password!=="string"||b.password.length<12||b.password.length>128)fail(400,"Enter a valid email and password (12–128 characters)");
 if(path==="register"){try{await auth(e,"signup","POST",{email:b.email,password:b.password})}catch(err){if(err.upstream===429)fail(429,"Try again later");if(err.upstream!==400&&err.upstream!==422)throw err}return json({message:"Check your inbox for confirmation. If you already have an account, sign in."})}
 let a;try{a=await auth(e,"token?grant_type=password","POST",{email:b.email,password:b.password})}catch(err){if(err.upstream===429)fail(429,"Try again later");fail(401,"Unable to sign in. Confirm your email and credentials.")}
 if(!a.user?.email_confirmed_at||typeof a.access_token!=="string")fail(403,"Confirm your email first");return json({signedIn:true},200,{"Set-Cookie":cookie(a.access_token,Math.min(a.expires_in||3600,3600))})}
 if(path==="reset-password"&&method==="POST"){await limit(e,"reset-ip:"+(req.headers.get("CF-Connecting-IP")||"unknown"),10,900);const b=await read(req);if(typeof b.email!=="string"||b.email.length>254||!/^\S+@\S+\.\S+$/.test(b.email)||typeof b.code!=="string"||!/^\d{6}$/.test(b.code)||typeof b.password!=="string"||b.password.length<12||b.password.length>128)fail(400,"Invalid recovery details");await limit(e,"reset-email:"+b.email.trim().toLowerCase(),5,900);let a;try{a=await auth(e,"verify","POST",{type:"recovery",email:b.email,token:b.code})}catch{fail(401,"Invalid or expired recovery code")}if(typeof a.access_token!=="string")fail(401,"Recovery failed");const account=await auth(e,"user","GET",undefined,a.access_token);if(account.app_metadata?.academy_admin===true)fail(403,"Administrator recovery requires the owner support process");await db(e,"rpc/academy_revoke_user_sessions",{},"POST",{p_user:account.id});await auth(e,"user","PUT",{password:b.password},a.access_token);await auth(e,"logout?scope=global","POST",undefined,a.access_token);return json({message:"Password updated. Sign in again."},200,{"Set-Cookie":cookie("",0)})}
 if(path==="logout"&&method==="POST"){if(sessionToken(req)){let u;try{u=await user(e,req)}catch(err){if(err.status!==401&&err.status!==403)throw err}if(u){try{await db(e,"academy_revoked_sessions",{},"POST",{session_id:u.session.session_id,expires_at:new Date(u.session.exp*1000).toISOString()})}catch(err){if(err.upstream!==409)throw err}try{await auth(e,"logout?scope=local","POST",undefined,sessionToken(req))}catch{}}}return json({signedIn:false},200,{"Set-Cookie":cookie("",0)})}
 const u=await user(e,req);
 const admin=u.app_metadata?.academy_admin===true;
 if(path==="me"&&method==="GET")return json({signedIn:true,admin:admin&&u.session.aal==="aal2",mfaRequired:admin&&u.session.aal!=="aal2"});
 if(path==="mfa/enroll"&&method==="POST"){if(!admin)fail(403,"Administrator access required");await limit(e,"mfa-enroll:"+u.id,3,86400);const b=await read(req);if((u.factors||[]).some(f=>f.status==="verified")||typeof e.ADMIN_BOOTSTRAP_CODE!=="string"||e.ADMIN_BOOTSTRAP_CODE.length<32||b.bootstrap!==e.ADMIN_BOOTSTRAP_CODE)fail(403,"Contact the owner to configure an authenticator");const result=await auth(e,"factors","POST",{factor_type:"totp",friendly_name:"Madina Academy"},sessionToken(req));return json({id:result.id,secret:result.totp.secret})}
 if(path==="mfa/factors"&&method==="GET"){if(!admin)fail(403,"Administrator access required");return json((u.factors||[]).filter(f=>f.factor_type==="totp"&&f.status==="verified").map(f=>({id:f.id,name:f.friendly_name||"Authenticator"})))}
 if(path==="mfa/verify"&&method==="POST"){if(!admin)fail(403,"Administrator access required");await limit(e,"mfa:"+u.id,8,900);const b=await read(req);if(!uuid(b.factor_id)||typeof b.code!=="string"||!/^\d{6}$/.test(b.code)||!(u.factors||[]).some(f=>f.id===b.factor_id&&f.factor_type==="totp"&&["verified","unverified"].includes(f.status)))fail(400,"Invalid authenticator challenge");const token=sessionToken(req);let result;try{const challenge=await auth(e,"factors/"+b.factor_id+"/challenge","POST",{},token);result=await auth(e,"factors/"+b.factor_id+"/verify","POST",{challenge_id:challenge.id,code:b.code},token)}catch{fail(401,"Invalid or expired authenticator code")}if(typeof result.access_token!=="string"||claims(result.access_token).aal!=="aal2")fail(403,"MFA verification required");return json({verified:true},200,{"Set-Cookie":cookie(result.access_token,Math.min(result.expires_in||3600,3600))})}

 if(path.startsWith("admin/")){
   // Server-managed metadata only; never trust user_metadata or a browser flag.
   if(!admin||u.session.aal!=="aal2")fail(403,"Administrator MFA required");if(method==="POST"){await limit(e,"admin-write:"+u.id,60,60);await audit(e,u,path,null)}
   if(path==="admin/overview"&&method==="GET"){
     const [courses,lessons,orders,bookings,slots,auditLog]=await Promise.all([
       db(e,"academy_courses",{select:"*",order:"created_at.desc",limit:"100"}),
       db(e,"academy_lessons",{select:"*",order:"position.asc",limit:"500"}),
       db(e,"academy_orders",{select:"id,student_id,course_id,amount_minor,currency,status,created_at",order:"created_at.desc",limit:"100"}),
       db(e,"academy_bookings",{select:"*",order:"preferred_start.asc",limit:"100"}),db(e,"academy_slots",{select:"*",order:"starts_at.asc",starts_at:"gt."+new Date().toISOString(),limit:"500"}),db(e,"academy_audit",{select:"id,actor_id,action,created_at",order:"created_at.desc",limit:"100"})]);
     return json({courses,lessons,orders,bookings,slots,auditLog,limited:true});
   }
   if(path==="admin/slot"&&method==="POST"){const b=await read(req);if(typeof b.active!=="boolean")fail(400,"Invalid slot state");let result;if(b.id){if(!uuid(b.id))fail(400,"Invalid slot ID");result=await db(e,"academy_slots",{id:eq(b.id)},"PATCH",{active:b.active})}else{const start=riyadhDate(b.start);if(!b.active)fail(400,"New slots must be active");try{result=await db(e,"academy_slots",{},"POST",{starts_at:start.toISOString(),active:true})}catch(err){if(err.upstream===409)fail(409,"Slot already exists");throw err}}if(!result.length)fail(404,"Slot not found");return json(result[0])}
   if(path==="admin/course"&&method==="POST"){
     const b=await read(req);
     const fields={slug:b.slug,title_en:b.title_en,title_ar:b.title_ar,description_en:b.description_en,description_ar:b.description_ar,price_minor:b.price_minor,published:b.published};
     if(typeof fields.slug!=="string"||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(fields.slug)||fields.slug.length>100||!validText(fields.title_en,120)||!validText(fields.title_ar,120)||!validText(fields.description_en,1000)||!validText(fields.description_ar,1000)||!Number.isSafeInteger(fields.price_minor)||fields.price_minor<100||fields.price_minor>10000000||typeof fields.published!=="boolean")fail(400,"Invalid course details");
     if(b.id&&!uuid(b.id))fail(400,"Invalid course ID");
     const result=b.id?await db(e,"academy_courses",{id:eq(b.id)},"PATCH",fields):await db(e,"academy_courses",{},"POST",fields);
     if(!result[0])fail(404,"Course not found");return json(result[0]);
   }
   if(path==="admin/upload"&&method==="POST"){
     await limit(e,"uploads:"+u.id,10,86400);const b=await read(req);
     if(!Number.isSafeInteger(b.size)||b.size<1||b.size>200000000||!validText(b.name,120))fail(400,"Choose a video smaller than 200 MB");
     if(!e.STREAM_ACCOUNT_ID||!e.STREAM_API_TOKEN)fail(503,"Stream not configured");
     const response=await upstream("https://api.cloudflare.com/client/v4/accounts/"+e.STREAM_ACCOUNT_ID+"/stream/direct_upload",{Authorization:"Bearer "+e.STREAM_API_TOKEN},"POST",{maxDurationSeconds:3600,expiry:new Date(Date.now()+30*60*1000).toISOString(),requireSignedURLs:true,allowedOrigins:[new URL(e.APP_ORIGIN).hostname],meta:{name:b.name},creator:u.id});
     const result=response?.result;let url;try{url=new URL(result.uploadURL)}catch{fail(502,"Invalid upload address")}
     if(url.protocol!=="https:"||url.hostname!=="upload.videodelivery.net"||url.username||url.password||!/^[a-f0-9]{32}$/.test(result.uid))fail(502,"Invalid upload address");
     return json({uid:result.uid,uploadURL:url.href});
   }
   if(path==="admin/lesson"&&method==="POST"){
     const b=await read(req);
     if(!uuid(b.course_id)||!validText(b.title_en,120)||!validText(b.title_ar,120)||!Number.isSafeInteger(b.position)||b.position<1||b.position>500||typeof b.stream_uid!=="string"||!/^[a-f0-9]{32}$/.test(b.stream_uid)||typeof b.published!=="boolean")fail(400,"Invalid lesson details");
     if(!e.STREAM_ACCOUNT_ID||!e.STREAM_API_TOKEN)fail(503,"Stream not configured");
     const video=await streamInfo(e,b.stream_uid);
     if(b.published&&(!video.readyToStream||video.requireSignedURLs!==true||!privateOrigin(e,video)))fail(409,"Video must be ready and require signed URLs");
     const fields={course_id:b.course_id,title_en:b.title_en,title_ar:b.title_ar,position:b.position,stream_uid:b.stream_uid,published:b.published};
     if(b.id&&!uuid(b.id))fail(400,"Invalid lesson ID");
     // Existing lessons cannot be transferred to another course.
     const result=b.id?await db(e,"academy_lessons",{id:eq(b.id),course_id:eq(b.course_id)},"PATCH",fields):await db(e,"academy_lessons",{},"POST",fields);
     if(!result[0])fail(404,"Lesson not found");return json(result[0]);
   }
   if(path==="admin/booking"&&method==="POST"){
     const b=await read(req);if(!uuid(b.id)||!["confirmed","declined","canceled"].includes(b.status))fail(400,"Invalid booking decision");
     const prior=b.status==="canceled"?"confirmed":"requested";
     let result;try{result=await db(e,"academy_bookings",{id:eq(b.id),status:eq(prior),...(b.status==="confirmed"?{preferred_start:"gt."+new Date().toISOString()}:{})},"PATCH",{status:b.status})}catch(err){if(err.upstream===409||err.upstream===400)fail(409,"This slot is unavailable or conflicts with another session");throw err}
     if(!result[0])fail(409,"Booking already changed or unavailable");return json(result[0]);
   }
   fail(404,"Admin endpoint not found");
 }
 if(path==="my-bookings"&&method==="GET")return json(await db(e,"academy_bookings",{student_id:eq(u.id),select:"id,format,preferred_start,status",order:"preferred_start.desc",limit:"100"}));
 if(path==="progress"&&method==="POST"){
   const b=await read(req);if(!uuid(b.lesson_id))fail(400,"Invalid lesson");
   const [l]=await db(e,"academy_lessons",{id:eq(b.lesson_id),published:"eq.true",select:"id,course_id"});if(!l)fail(404,"Lesson unavailable");await entitled(e,u.id,l.course_id);
   try{await db(e,"academy_progress",{},"POST",{student_id:u.id,lesson_id:l.id})}catch(err){if(err.upstream!==409)throw err}
   return json({completed:true});
 }

 if(path==="orders"&&method==="GET"){const rows=await db(e,"academy_orders",{student_id:eq(u.id),select:"id,course_id,amount_minor,currency,status",order:"created_at.desc"});return json(rows)}
 if(path==="sync"&&method==="POST"){await limit(e,"sync:"+u.id,4,60);const rows=await db(e,"academy_orders",{student_id:eq(u.id),status:"in.(pending,paid)",select:"*"});for(const o of rows)await reconcile(e,o);return json({ok:true})}
 if(path==="checkout"&&method==="POST"){if(e.ACADEMY_SALES_ENABLED!=="true"||!e.TERMS_VERSION)fail(503,"Course sales are not enabled");await limit(e,"checkout:"+u.id,6,900);const b=await read(req);if(!uuid(b.course_id))fail(400,"Invalid course");if(b.terms_version!==e.TERMS_VERSION)fail(400,"Review and accept the current purchase terms");const [c]=await db(e,"academy_courses",{id:eq(b.course_id),published:"eq.true",select:"id,title_en,price_minor,currency"});if(!c)fail(404,"Course unavailable");const ready=await db(e,"academy_lessons",{course_id:eq(c.id),published:"eq.true",select:"id,stream_uid",limit:"1"});if(!ready.length||!e.STREAM_ACCOUNT_ID||!e.STREAM_API_TOKEN)fail(409,"Course is not ready for sale");const media=await streamInfo(e,ready[0].stream_uid);if(!media.readyToStream||media.requireSignedURLs!==true||!privateOrigin(e,media))fail(409,"Course is not ready for sale");if(!e.MOYASAR_SECRET_KEY)fail(503,"Checkout is not configured");
 const [existing]=await db(e,"academy_orders",{student_id:eq(u.id),course_id:eq(c.id),status:"in.(pending,paid)",select:"*"});
 if(existing){const s=await reconcile(e,existing);if(s==="paid")fail(409,"Course already purchased");if(s==="pending"&&existing.invoice_id){const inv=await moy(e,"invoices/"+existing.invoice_id);return json({url:checkoutURL(inv.url)})}fail(409,"An earlier order exists. Refresh purchases or contact support.")}
 let order;try{[order]=await db(e,"academy_orders",{},"POST",{student_id:u.id,course_id:c.id,amount_minor:c.price_minor,currency:c.currency,terms_version:e.TERMS_VERSION})}catch(err){if(err.upstream===409)fail(409,"An order already exists");throw err}
 // If the network fails after invoice creation, keep order pending for manual reconciliation; no unsafe retry.
 const invoice=await moy(e,"invoices","POST",{amount:order.amount_minor,currency:order.currency,description:"Madina Academy · "+c.title_en,callback_url:e.APP_ORIGIN+"/api/academy/payment-callback",success_url:e.APP_ORIGIN+"/academy/#account",back_url:e.APP_ORIGIN+"/academy/#courses",expired_at:new Date(Date.now()+30*60*1000).toISOString(),metadata:{order_id:order.id}});
 if(!uuid(invoice.id)||invoice.amount!==order.amount_minor||invoice.currency!==order.currency)fail(502,"Unexpected invoice response");
 await db(e,"academy_orders",{id:eq(order.id),status:"eq.pending"},"PATCH",{invoice_id:invoice.id});return json({url:checkoutURL(invoice.url)})}
 if(path==="lessons"&&method==="GET"){const course=new URL(req.url).searchParams.get("course");if(!uuid(course))fail(400,"Invalid course");await entitled(e,u.id,course);const lessons=await db(e,"academy_lessons",{course_id:eq(course),published:"eq.true",select:"id,position,title_en,title_ar",order:"position.asc"});const progress=lessons.length?await db(e,"academy_progress",{student_id:eq(u.id),lesson_id:"in.("+lessons.map(l=>l.id).join(",")+")",select:"lesson_id"}):[];return json(lessons.map(l=>({...l,completed:progress.some(p=>p.lesson_id===l.id)})))}
 if(path==="video"&&method==="POST"){await limit(e,"video:"+u.id,30,60);const b=await read(req);if(!uuid(b.lesson_id))fail(400,"Invalid lesson");const [l]=await db(e,"academy_lessons",{id:eq(b.lesson_id),published:"eq.true",select:"id,course_id,stream_uid"});if(!l)fail(404,"Lesson unavailable");await entitled(e,u.id,l.course_id);if(!e.STREAM_ACCOUNT_ID||!e.STREAM_API_TOKEN||!/^customer-[a-z0-9]+\.cloudflarestream\.com$/.test(e.STREAM_HOST||""))fail(503,"Video streaming is not configured");
 const info=await streamInfo(e,l.stream_uid);if(info.requireSignedURLs!==true||!info.readyToStream||!privateOrigin(e,info))fail(503,"Private video is not ready");
 const token=await upstream("https://api.cloudflare.com/client/v4/accounts/"+e.STREAM_ACCOUNT_ID+"/stream/"+l.stream_uid+"/token",{Authorization:"Bearer "+e.STREAM_API_TOKEN},"POST",{exp:Math.floor(Date.now()/1000)+900});const t=token?.result?.token;if(typeof t!=="string"||!/^[\w.-]+$/.test(t))fail(502,"Video unavailable");return json({url:"https://"+e.STREAM_HOST+"/"+t+"/iframe"})}
 if(path==="booking"&&method==="POST"){await limit(e,"booking:"+u.id,5,86400);const b=await read(req);if(!["private","group","salon"].includes(b.format)||typeof b.start!=="string"||!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(b.start)||typeof b.notes!=="string"||b.notes.length>1000)fail(400,"Invalid booking details");const date=riyadhDate(b.start);let row;try{[row]=await db(e,"academy_bookings",{},"POST",{student_id:u.id,format:b.format,preferred_start:date.toISOString(),notes:b.notes,contact_email:u.email})}catch(err){if(err.upstream===409)fail(409,"You already have a request for this time");if(err.upstream===400)fail(409,"This appointment is unavailable");throw err}return json({id:row.id,status:"requested"},201)}
 if(path==="booking/cancel"&&method==="POST"){const b=await read(req);if(!uuid(b.id))fail(400,"Invalid booking");const result=await db(e,"academy_bookings",{id:eq(b.id),student_id:eq(u.id),status:"eq.requested"},"PATCH",{status:"canceled"});if(!result.length)fail(409,"Only your pending requests can be canceled online");return json({status:"canceled"})}
 fail(404,"Not found")
 }catch(err){return json({error:err.status?err.message:"Service temporarily unavailable"},err.status||502)}}
function checkoutURL(value){let url;try{url=new URL(value)}catch{fail(502,"Invalid checkout URL")}if(url.protocol!=="https:"||url.hostname!=="checkout.moyasar.com"||url.username||url.password)fail(502,"Invalid checkout URL");return url.href}
async function entitled(e,student,course){const [o]=await db(e,"academy_orders",{student_id:eq(student),course_id:eq(course),status:"eq.paid",select:"*"});if(!o||!o.invoice_id||await reconcile(e,o)!=="paid")fail(403,"Purchase required")}

function validText(value,max){return typeof value==="string"&&value.trim().length>0&&value.length<=max}
async function streamInfo(e,uid){const data=await upstream("https://api.cloudflare.com/client/v4/accounts/"+e.STREAM_ACCOUNT_ID+"/stream/"+uid,{Authorization:"Bearer "+e.STREAM_API_TOKEN});if(data?.result?.uid!==uid)fail(502,"Invalid video metadata");return data.result}

function privateOrigin(e,info){return Array.isArray(info.allowedOrigins)&&info.allowedOrigins.length===1&&info.allowedOrigins[0]===new URL(e.APP_ORIGIN).hostname}

function riyadhDate(value){if(typeof value!=="string"||!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(value))fail(400,"Invalid Riyadh time");const date=new Date(value+":00+03:00");if(!Number.isFinite(+date)||+date<=Date.now()||+date>Date.now()+90*86400000||new Date(+date+3*3600000).toISOString().slice(0,16)!==value)fail(400,"Choose a valid time within 90 days");return date}
