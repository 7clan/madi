// Cloudflare Pages Function. All access decisions are server-side.
const fail=(status,message)=>{throw Object.assign(new Error(message),{status})};
const json=(data,status=200,extra={})=>new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff",...extra}});
const uuid=x=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const eq=x=>"eq."+x;
const cookie=(token,max=3600)=>"__Host-academy="+token+"; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age="+max;
async function read(req,limit=4096){if(!(req.headers.get("content-type")||"").startsWith("application/json"))fail(415,"JSON required");const reader=req.body?.getReader();if(!reader)fail(400,"Missing body");let size=0,parts=[];while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit){await reader.cancel();fail(413,"Request too large")}parts.push(value)}let bytes=new Uint8Array(size),offset=0;for(const part of parts){bytes.set(part,offset);offset+=part.length}try{const body=JSON.parse(new TextDecoder().decode(bytes));if(!body||typeof body!=="object"||Array.isArray(body))fail(400,"Expected object");return body}catch{fail(400,"Invalid JSON")}}
async function upstream(url,headers,method="GET",body){const r=await fetch(url,{method,headers:{"Content-Type":"application/json",...headers},...(body===undefined?{}:{body:JSON.stringify(body)})});let data;try{data=await r.json()}catch{data=null}if(!r.ok)throw Object.assign(new Error("Provider request failed"),{upstream:r.status});return data}
async function db(e,table,query={},method="GET",body){const key=e.SUPABASE_SERVICE_ROLE_KEY;return upstream(e.SUPABASE_URL+"/rest/v1/"+table+"?"+new URLSearchParams(query),{apikey:key,Authorization:"Bearer "+key,Prefer:"return=representation"},method,body)}
async function auth(e,path,method="GET",body,token){return upstream(e.SUPABASE_URL+"/auth/v1/"+path,{apikey:e.SUPABASE_ANON_KEY,Authorization:"Bearer "+(token||e.SUPABASE_ANON_KEY)},method,body)}
async function user(e,req){const token=(req.headers.get("cookie")||"").match(/(?:^|;\s*)__Host-academy=([^;]+)/)?.[1];if(!token)fail(401,"Sign in required");let u;try{u=await auth(e,"user","GET",undefined,token)}catch{fail(401,"Session expired")}if(!u.email_confirmed_at||!uuid(u.id))fail(403,"Confirm your email first");return u}
async function moy(e,path,method="GET",body){if(!e.MOYASAR_SECRET_KEY)fail(503,"Checkout is not configured");return upstream("https://api.moyasar.com/v1/"+path,{Authorization:"Basic "+btoa(e.MOYASAR_SECRET_KEY+":")},method,body)}
async function reconcile(e,o){if(!o.invoice_id)return o.status;const invoice=await moy(e,"invoices/"+o.invoice_id);if(invoice.id!==o.invoice_id||invoice.amount!==o.amount_minor||invoice.currency!==o.currency)fail(409,"Payment details do not match");let next=invoice.status;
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
 if(!e.SUPABASE_URL||!e.SUPABASE_SERVICE_ROLE_KEY||!e.SUPABASE_ANON_KEY||e.APP_ORIGIN!==origin)fail(503,"Academy services are not configured");
 if(!["GET","POST"].includes(method))fail(405,"Method not allowed");
 // Callback is a notification only. Invoice identity and amount are re-fetched from provider.
 if(path==="payment-callback"&&method==="POST"){const b=await read(req,32768);if(!uuid(b.id))fail(400,"Invalid invoice");const [o]=await db(e,"academy_orders",{invoice_id:eq(b.id),select:"*"});if(o)await reconcile(e,o);return json({received:true})}
 if(method==="POST"&&req.headers.get("origin")!==e.APP_ORIGIN)fail(403,"Cross-origin request rejected");
 if(path==="catalog"&&method==="GET")return json(await db(e,"academy_courses",{published:"eq.true",select:"id,slug,title_en,title_ar,description_en,description_ar,price_minor,currency",order:"created_at.asc"}));
 if((path==="login"||path==="register")&&method==="POST"){const b=await read(req);if(typeof b.email!=="string"||b.email.length>254||typeof b.password!=="string"||b.password.length<12||b.password.length>128)fail(400,"Enter a valid email and password (12–128 characters)");
 if(path==="register"){try{await auth(e,"signup","POST",{email:b.email,password:b.password})}catch(err){if(err.upstream===429)fail(429,"Try again later");if(err.upstream!==400&&err.upstream!==422)throw err}return json({message:"Check your inbox for confirmation. If you already have an account, sign in."})}
 let a;try{a=await auth(e,"token?grant_type=password","POST",{email:b.email,password:b.password})}catch(err){if(err.upstream===429)fail(429,"Try again later");fail(401,"Unable to sign in. Confirm your email and credentials.")}
 if(!a.user?.email_confirmed_at||typeof a.access_token!=="string")fail(403,"Confirm your email first");return json({signedIn:true},200,{"Set-Cookie":cookie(a.access_token,Math.min(a.expires_in||3600,3600))})}
 if(path==="logout"&&method==="POST")return json({signedIn:false},200,{"Set-Cookie":cookie("",0)});
 const u=await user(e,req);
 if(path==="me"&&method==="GET")return json({signedIn:true,admin:u.app_metadata?.academy_admin===true});
 if(path.startsWith("admin/")){
   // Server-managed metadata only; never trust user_metadata or a browser flag.
   if(u.app_metadata?.academy_admin!==true)fail(403,"Administrator access required");
   if(path==="admin/overview"&&method==="GET"){
     const [courses,lessons,orders,bookings]=await Promise.all([
       db(e,"academy_courses",{select:"*",order:"created_at.desc",limit:"100"}),
       db(e,"academy_lessons",{select:"*",order:"position.asc",limit:"500"}),
       db(e,"academy_orders",{select:"id,student_id,course_id,amount_minor,currency,status,created_at",order:"created_at.desc",limit:"100"}),
       db(e,"academy_bookings",{select:"*",order:"preferred_start.asc",limit:"100"})]);
     return json({courses,lessons,orders,bookings,limited:true});
   }
   if(path==="admin/course"&&method==="POST"){
     const b=await read(req);
     const fields={slug:b.slug,title_en:b.title_en,title_ar:b.title_ar,description_en:b.description_en,description_ar:b.description_ar,price_minor:b.price_minor,published:b.published};
     if(typeof fields.slug!=="string"||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(fields.slug)||fields.slug.length>100||!validText(fields.title_en,120)||!validText(fields.title_ar,120)||!validText(fields.description_en,1000)||!validText(fields.description_ar,1000)||!Number.isSafeInteger(fields.price_minor)||fields.price_minor<100||fields.price_minor>10000000||typeof fields.published!=="boolean")fail(400,"Invalid course details");
     if(b.id&&!uuid(b.id))fail(400,"Invalid course ID");
     const result=b.id?await db(e,"academy_courses",{id:eq(b.id)},"PATCH",fields):await db(e,"academy_courses",{},"POST",fields);
     if(!result[0])fail(404,"Course not found");return json(result[0]);
   }
   if(path==="admin/upload"&&method==="POST"){
     const b=await read(req);
     if(!Number.isSafeInteger(b.size)||b.size<1||b.size>200000000||!validText(b.name,120))fail(400,"Choose a video smaller than 200 MB");
     if(!e.STREAM_ACCOUNT_ID||!e.STREAM_API_TOKEN)fail(503,"Stream not configured");
     const response=await upstream("https://api.cloudflare.com/client/v4/accounts/"+e.STREAM_ACCOUNT_ID+"/stream/direct_upload",{Authorization:"Bearer "+e.STREAM_API_TOKEN},"POST",{maxDurationSeconds:7200,expiry:new Date(Date.now()+30*60*1000).toISOString(),requireSignedURLs:true,allowedOrigins:[new URL(e.APP_ORIGIN).hostname],meta:{name:b.name},creator:u.id});
     const result=response?.result;let url;try{url=new URL(result.uploadURL)}catch{fail(502,"Invalid upload address")}
     if(url.protocol!=="https:"||url.hostname!=="upload.videodelivery.net"||url.username||url.password||!/^[a-f0-9]{32}$/.test(result.uid))fail(502,"Invalid upload address");
     return json({uid:result.uid,uploadURL:url.href});
   }
   if(path==="admin/lesson"&&method==="POST"){
     const b=await read(req);
     if(!uuid(b.course_id)||!validText(b.title_en,120)||!validText(b.title_ar,120)||!Number.isSafeInteger(b.position)||b.position<1||b.position>500||typeof b.stream_uid!=="string"||!/^[a-f0-9]{32}$/.test(b.stream_uid)||typeof b.published!=="boolean")fail(400,"Invalid lesson details");
     if(!e.STREAM_ACCOUNT_ID||!e.STREAM_API_TOKEN)fail(503,"Stream not configured");
     const video=await streamInfo(e,b.stream_uid);
     if(b.published&&(!video.readyToStream||video.requireSignedURLs!==true))fail(409,"Video must be ready and require signed URLs");
     const fields={course_id:b.course_id,title_en:b.title_en,title_ar:b.title_ar,position:b.position,stream_uid:b.stream_uid,published:b.published};
     if(b.id&&!uuid(b.id))fail(400,"Invalid lesson ID");
     // Existing lessons cannot be transferred to another course.
     const result=b.id?await db(e,"academy_lessons",{id:eq(b.id),course_id:eq(b.course_id)},"PATCH",fields):await db(e,"academy_lessons",{},"POST",fields);
     if(!result[0])fail(404,"Lesson not found");return json(result[0]);
   }
   if(path==="admin/booking"&&method==="POST"){
     const b=await read(req);if(!uuid(b.id)||!["confirmed","declined","canceled"].includes(b.status))fail(400,"Invalid booking decision");
     const prior=b.status==="canceled"?"confirmed":"requested";
     let result;try{result=await db(e,"academy_bookings",{id:eq(b.id),status:eq(prior),...(b.status==="confirmed"?{preferred_start:"gt."+new Date().toISOString()}:{})},"PATCH",{status:b.status})}catch(err){if(err.upstream===409)fail(409,"This time conflicts with another confirmed session");throw err}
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
 if(path==="sync"&&method==="POST"){const rows=await db(e,"academy_orders",{student_id:eq(u.id),status:"in.(pending,paid)",select:"*"});for(const o of rows)await reconcile(e,o);return json({ok:true})}
 if(path==="checkout"&&method==="POST"){const b=await read(req);if(!uuid(b.course_id))fail(400,"Invalid course");const [c]=await db(e,"academy_courses",{id:eq(b.course_id),published:"eq.true",select:"id,title_en,price_minor,currency"});if(!c)fail(404,"Course unavailable");if(!e.MOYASAR_SECRET_KEY)fail(503,"Checkout is not configured");
 const [existing]=await db(e,"academy_orders",{student_id:eq(u.id),course_id:eq(c.id),status:"in.(pending,paid)",select:"*"});
 if(existing){const s=await reconcile(e,existing);if(s==="paid")fail(409,"Course already purchased");if(s==="pending"&&existing.invoice_id){const inv=await moy(e,"invoices/"+existing.invoice_id);return json({url:checkoutURL(inv.url)})}fail(409,"An earlier order exists. Refresh purchases or contact support.")}
 let order;try{[order]=await db(e,"academy_orders",{},"POST",{student_id:u.id,course_id:c.id,amount_minor:c.price_minor,currency:c.currency})}catch(err){if(err.upstream===409)fail(409,"An order already exists");throw err}
 // If the network fails after invoice creation, keep order pending for manual reconciliation; no unsafe retry.
 const invoice=await moy(e,"invoices","POST",{amount:order.amount_minor,currency:order.currency,description:"Madina Academy · "+c.title_en,callback_url:e.APP_ORIGIN+"/api/academy/payment-callback",success_url:e.APP_ORIGIN+"/academy/#account",back_url:e.APP_ORIGIN+"/academy/#courses",expired_at:new Date(Date.now()+30*60*1000).toISOString(),metadata:{order_id:order.id}});
 if(!uuid(invoice.id)||invoice.amount!==order.amount_minor||invoice.currency!==order.currency)fail(502,"Unexpected invoice response");
 await db(e,"academy_orders",{id:eq(order.id),status:"eq.pending"},"PATCH",{invoice_id:invoice.id});return json({url:checkoutURL(invoice.url)})}
 if(path==="lessons"&&method==="GET"){const course=new URL(req.url).searchParams.get("course");if(!uuid(course))fail(400,"Invalid course");await entitled(e,u.id,course);const lessons=await db(e,"academy_lessons",{course_id:eq(course),published:"eq.true",select:"id,position,title_en,title_ar",order:"position.asc"});const progress=lessons.length?await db(e,"academy_progress",{student_id:eq(u.id),lesson_id:"in.("+lessons.map(l=>l.id).join(",")+")",select:"lesson_id"}):[];return json(lessons.map(l=>({...l,completed:progress.some(p=>p.lesson_id===l.id)})))}
 if(path==="video"&&method==="POST"){const b=await read(req);if(!uuid(b.lesson_id))fail(400,"Invalid lesson");const [l]=await db(e,"academy_lessons",{id:eq(b.lesson_id),published:"eq.true",select:"id,course_id,stream_uid"});if(!l)fail(404,"Lesson unavailable");await entitled(e,u.id,l.course_id);if(!e.STREAM_ACCOUNT_ID||!e.STREAM_API_TOKEN||!/^customer-[a-z0-9]+\.cloudflarestream\.com$/.test(e.STREAM_HOST||""))fail(503,"Video streaming is not configured");
 const info=await streamInfo(e,l.stream_uid);if(info.requireSignedURLs!==true||!info.readyToStream)fail(503,"Private video is not ready");
 const token=await upstream("https://api.cloudflare.com/client/v4/accounts/"+e.STREAM_ACCOUNT_ID+"/stream/"+l.stream_uid+"/token",{Authorization:"Bearer "+e.STREAM_API_TOKEN},"POST",{exp:Math.floor(Date.now()/1000)+900});const t=token?.result?.token;if(typeof t!=="string"||!/^[\w.-]+$/.test(t))fail(502,"Video unavailable");return json({url:"https://"+e.STREAM_HOST+"/"+t+"/iframe"})}
 if(path==="booking"&&method==="POST"){const b=await read(req);if(!["private","group","salon"].includes(b.format)||typeof b.start!=="string"||!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(b.start)||typeof b.notes!=="string"||b.notes.length>1000)fail(400,"Invalid booking details");const date=new Date(b.start+":00+03:00");if(!Number.isFinite(+date)||+date<=Date.now()||+date>Date.now()+366*86400000)fail(400,"Choose a future date within a year");const [row]=await db(e,"academy_bookings",{},"POST",{student_id:u.id,format:b.format,preferred_start:date.toISOString(),notes:b.notes});return json({id:row.id,status:"requested"},201)}
 fail(404,"Not found")
 }catch(err){return json({error:err.status?err.message:"Service temporarily unavailable"},err.status||502)}}
function checkoutURL(value){let url;try{url=new URL(value)}catch{fail(502,"Invalid checkout URL")}if(url.protocol!=="https:"||url.hostname!=="checkout.moyasar.com"||url.username||url.password)fail(502,"Invalid checkout URL");return url.href}
async function entitled(e,student,course){const [o]=await db(e,"academy_orders",{student_id:eq(student),course_id:eq(course),status:"eq.paid",select:"*"});if(!o||!o.invoice_id||await reconcile(e,o)!=="paid")fail(403,"Purchase required")}

function validText(value,max){return typeof value==="string"&&value.trim().length>0&&value.length<=max}
async function streamInfo(e,uid){const data=await upstream("https://api.cloudflare.com/client/v4/accounts/"+e.STREAM_ACCOUNT_ID+"/stream/"+uid,{Authorization:"Bearer "+e.STREAM_API_TOKEN});if(data?.result?.uid!==uid)fail(502,"Invalid video metadata");return data.result}
