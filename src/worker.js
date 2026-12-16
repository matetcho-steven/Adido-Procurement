const JSON_HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
const STATUSES = ["received","under_review","sourcing","quotation_prepared","awaiting_approval","order_confirmed","payment_received","procurement","ready_for_dispatch","in_transit","delivered","completed","cancelled"];

function json(data, status = 200) { return new Response(JSON.stringify(data), { status, headers: JSON_HEADERS }); }
function now() { return new Date().toISOString(); }
function id() { return crypto.randomUUID(); }
function ref(prefix) { return prefix + "-" + new Date().getFullYear() + "-" + crypto.randomUUID().slice(0,8).toUpperCase(); }
function clean(v, max = 2000) { return String(v ?? "").trim().slice(0,max); }
async function sha(value) {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,"0")).join("");
}
function b64url(bytes) { return btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/=/g,"").replace(/\+/g,"-").replace(/\//g,"_"); }
async function sign(value, secret) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), {name:"HMAC",hash:"SHA-256"}, false, ["sign"]);
  return b64url(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value)));
}
async function adminSession(request, env) {
  if (!env.ADMIN_SESSION_SECRET) return false;
  const token = (request.headers.get("cookie") || "").split(";").map(x=>x.trim()).find(x=>x.startsWith("adido_admin="))?.slice(12);
  if (!token) return false;
  const [payload, signature] = token.split(".");
  if (!payload || !signature || await sign(payload,env.ADMIN_SESSION_SECRET) !== signature) return false;
  try { const data = JSON.parse(atob(payload.replace(/-/g,"+").replace(/_/g,"/"))); return data.exp > Date.now(); } catch { return false; }
}
async function audit(env, action, type, entityId) {
  await env.DB.prepare("INSERT INTO audit_log (id,actor,action,entity_type,entity_id,created_at) VALUES (?,?,?,?,?,?)")
    .bind(id(),"admin",action,type,entityId || null,now()).run();
}
async function body(request) { try { return await request.json(); } catch { return {}; } }
async function adminApi(request, env, url) {
  const path = url.pathname;
  if (path === "/api/admin/login" && request.method === "POST") {
    const input = await body(request);
    if (!env.ADMIN_PASSWORD || !env.ADMIN_SESSION_SECRET) return json({error:"Admin secrets are not configured."},503);
    const supplied = clean(input.password,300);
    if (supplied.length !== env.ADMIN_PASSWORD.length || !(await sha(supplied) === await sha(env.ADMIN_PASSWORD))) return json({error:"Incorrect password."},401);
    const payload = btoa(JSON.stringify({exp:Date.now()+8*60*60*1000})).replace(/=/g,"").replace(/\+/g,"-").replace(/\//g,"_");
    const signature = await sign(payload,env.ADMIN_SESSION_SECRET);
    return new Response(JSON.stringify({ok:true}),{headers:{...JSON_HEADERS,"set-cookie":`adido_admin=${payload}.${signature}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=28800`}});
  }
  if (path === "/api/admin/logout" && request.method === "POST") return new Response(JSON.stringify({ok:true}),{headers:{...JSON_HEADERS,"set-cookie":"adido_admin=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0"}});
  if (!(await adminSession(request,env))) return json({error:"Unauthorised."},401);

  if (path === "/api/admin/overview" && request.method === "GET") {
    const [counts, money] = await Promise.all([
      env.DB.prepare("SELECT status,COUNT(*) count FROM requests GROUP BY status").all(),
      env.DB.prepare("SELECT COALESCE(SUM(total),0) revenue, COALESCE(SUM(amount_paid),0) paid FROM orders").first()
    ]);
    const margin = await env.DB.prepare("SELECT COALESCE(SUM(qi.selling_price*qi.quantity-qi.supplier_cost*qi.quantity),0) margin FROM quotation_items qi JOIN quotations q ON q.id=qi.quotation_id WHERE q.status IN ('sent','approved')").first();
    return json({counts:counts.results, money, margin});
  }
  if (path === "/api/admin/requests" && request.method === "GET") {
    const result = await env.DB.prepare("SELECT id,reference,customer_name,company_name,phone,email,country,product_name,quantity,status,created_at FROM requests ORDER BY created_at DESC LIMIT 200").all();
    return json(result.results);
  }
  if (path.startsWith("/api/admin/requests/") && request.method === "PATCH") {
    const requestId = path.split("/").pop(), input = await body(request);
    if (input.status && !STATUSES.includes(input.status)) return json({error:"Invalid status."},400);
    await env.DB.prepare("UPDATE requests SET status=COALESCE(?,status),internal_notes=COALESCE(?,internal_notes),assigned_to=COALESCE(?,assigned_to),updated_at=? WHERE id=?")
      .bind(input.status || null, input.internal_notes === undefined ? null : clean(input.internal_notes), input.assigned_to === undefined ? null : clean(input.assigned_to,120),now(),requestId).run();
    await audit(env,"updated","request",requestId); return json({ok:true});
  }
  if (path === "/api/admin/suppliers" && request.method === "GET") {
    return json((await env.DB.prepare("SELECT * FROM suppliers ORDER BY created_at DESC").all()).results);
  }
  if (path === "/api/admin/suppliers" && request.method === "POST") {
    const x=await body(request); if(!clean(x.company_name,180)) return json({error:"Supplier company name is required."},400);
    const supplierId=id();
    await env.DB.prepare("INSERT INTO suppliers (id,company_name,country,location,contact_name,phone,email,products,notes,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)")
      .bind(supplierId,clean(x.company_name,180),clean(x.country,100),clean(x.location,180),clean(x.contact_name,120),clean(x.phone,60),clean(x.email,180),clean(x.products,1000),clean(x.notes),now()).run();
    await audit(env,"created","supplier",supplierId); return json({ok:true,id:supplierId},201);
  }
  if (path === "/api/admin/quotations" && request.method === "GET") {
    const rows=await env.DB.prepare("SELECT q.id,q.reference,q.request_id,q.validity_date,q.currency,q.status,q.created_at,r.customer_name,r.product_name FROM quotations q JOIN requests r ON r.id=q.request_id ORDER BY q.created_at DESC").all();
    return json(rows.results);
  }
  if (path === "/api/admin/quotations" && request.method === "POST") {
    const x=await body(request);
    if(!x.request_id || !Array.isArray(x.items) || !x.items.length) return json({error:"Request and at least one item are required."},400);
    const requestRow=await env.DB.prepare("SELECT id FROM requests WHERE id=?").bind(x.request_id).first();
    if(!requestRow) return json({error:"Request not found."},404);
    const qid=id(), qref=ref("QUO"), currency=clean(x.currency,3)||"GHS";
    await env.DB.prepare("INSERT INTO quotations (id,reference,request_id,validity_date,currency,notes,status,created_at) VALUES (?,?,?,?,?,?,?,?)")
      .bind(qid,qref,x.request_id,clean(x.validity_date,20),currency,clean(x.notes),"draft",now()).run();
    for(const item of x.items) {
      const qty=Number(item.quantity), cost=Number(item.supplier_cost), price=Number(item.selling_price);
      if(!clean(item.description,300)||!Number.isFinite(qty)||qty<=0||!Number.isFinite(cost)||cost<0||!Number.isFinite(price)||price<0) return json({error:"Invalid quotation item."},400);
      await env.DB.prepare("INSERT INTO quotation_items (id,quotation_id,description,quantity,supplier_cost,selling_price,supplier_id) VALUES (?,?,?,?,?,?,?)")
        .bind(id(),qid,clean(item.description,300),qty,cost,price,item.supplier_id||null).run();
    }
    await audit(env,"created","quotation",qid); return json({ok:true,id:qid,reference:qref},201);
  }
  if (path.startsWith("/api/admin/quotations/") && request.method === "PATCH") {
    const qid=path.split("/").pop(), x=await body(request);
    const status=["draft","sent","approved","rejected"].includes(x.status)?x.status:null;
    if(!status) return json({error:"Invalid quotation status."},400);
    await env.DB.prepare("UPDATE quotations SET status=? WHERE id=?").bind(status,qid).run();
    if(status==="sent") await env.DB.prepare("UPDATE requests SET status='awaiting_approval',updated_at=? WHERE id=(SELECT request_id FROM quotations WHERE id=?)").bind(now(),qid).run();
    if(status==="approved") await env.DB.prepare("UPDATE requests SET status='order_confirmed',updated_at=? WHERE id=(SELECT request_id FROM quotations WHERE id=?)").bind(now(),qid).run();
    await audit(env,"updated","quotation",qid); return json({ok:true});
  }
  if (path === "/api/admin/orders" && request.method === "GET") {
    return json((await env.DB.prepare("SELECT o.*,r.customer_name,r.phone,r.product_name FROM orders o JOIN requests r ON r.id=o.request_id ORDER BY o.created_at DESC").all()).results);
  }
  if (path === "/api/admin/orders" && request.method === "POST") {
    const x=await body(request);
    const q=await env.DB.prepare("SELECT * FROM quotations WHERE id=? AND status='approved'").bind(x.quotation_id).first();
    if(!q) return json({error:"Only approved quotations can become orders."},400);
    const total=await env.DB.prepare("SELECT COALESCE(SUM(quantity*selling_price),0) total FROM quotation_items WHERE quotation_id=?").bind(q.id).first();
    const oid=id(), oref=ref("ORD");
    await env.DB.prepare("INSERT INTO orders (id,reference,quotation_id,request_id,currency,total,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)")
      .bind(oid,oref,q.id,q.request_id,q.currency,total.total,now(),now()).run();
    await audit(env,"created","order",oid); return json({ok:true,id:oid,reference:oref,total:total.total},201);
  }
  if (path.startsWith("/api/admin/orders/") && request.method === "POST") {
    const oid=path.split("/").pop(), x=await body(request);
    if(path.endsWith("/payment")) {
      const amount=Number(x.amount); if(!Number.isFinite(amount)||amount<=0) return json({error:"Enter a valid payment amount."},400);
      const order=await env.DB.prepare("SELECT * FROM orders WHERE id=?").bind(oid).first();
      if(!order || order.amount_paid+amount>order.total) return json({error:"Payment exceeds outstanding balance or order does not exist."},400);
      await env.DB.prepare("INSERT INTO payments (id,order_id,amount,method,note,received_at) VALUES (?,?,?,?,?,?)").bind(id(),oid,amount,clean(x.method,80),clean(x.note,500),now()).run();
      await env.DB.prepare("UPDATE orders SET amount_paid=amount_paid+?,updated_at=? WHERE id=?").bind(amount,now(),oid).run();
      await audit(env,"payment_recorded","order",oid); return json({ok:true});
    }
    if(path.endsWith("/status")) {
      const procurement=STATUSES.includes(x.procurement_status)?x.procurement_status:null;
      const delivery=["not_dispatched","ready_for_dispatch","in_transit","delivered"].includes(x.delivery_status)?x.delivery_status:null;
      await env.DB.prepare("UPDATE orders SET procurement_status=COALESCE(?,procurement_status),delivery_status=COALESCE(?,delivery_status),updated_at=? WHERE id=?").bind(procurement,delivery,now(),oid).run();
      await audit(env,"status_updated","order",oid); return json({ok:true});
    }
  }
  if (path.startsWith("/api/admin/receipt/") && request.method === "GET") {
    const oid=path.split("/").pop();
    const order=await env.DB.prepare("SELECT o.*,r.customer_name,r.company_name,r.phone,r.email FROM orders o JOIN requests r ON r.id=o.request_id WHERE o.id=?").bind(oid).first();
    if(!order) return json({error:"Order not found."},404);
    const items=await env.DB.prepare("SELECT description,quantity,selling_price,quantity*selling_price line_total FROM quotation_items WHERE quotation_id=?").bind(order.quotation_id).all();
    return json({order,items:items.results});
  }
  return json({error:"Admin endpoint not found."},404);
}
async function handle(request, env) {
  const url=new URL(request.url), path=url.pathname;
  if(path.startsWith("/api/admin/")) return adminApi(request,env,url);
  if(path==="/api/requests" && request.method==="POST") {
    const x=await body(request);
    const required=["customer_name","phone","country","product_name","description","quantity","destination"];
    if(required.some(k=>!clean(x[k]))) return json({error:"Please complete all required fields."},400);
    if(clean(x.email,180) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean(x.email,180))) return json({error:"Enter a valid email address."},400);
    const requestId=id(), reference=ref("REQ"), trackingKey=crypto.randomUUID()+crypto.randomUUID();
    const trackingHash=await sha(trackingKey);
    await env.DB.prepare("INSERT INTO requests (id,reference,tracking_hash,customer_name,company_name,phone,whatsapp,email,country,product_name,description,quantity,budget,destination,instructions,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .bind(requestId,reference,trackingHash,clean(x.customer_name,160),clean(x.company_name,160),clean(x.phone,60),clean(x.whatsapp,60),clean(x.email,180),clean(x.country,100),clean(x.product_name,180),clean(x.description),clean(x.quantity,100),clean(x.budget,100),clean(x.destination,220),clean(x.instructions), "received",now(),now()).run();
    return json({ok:true,reference,tracking_key:trackingKey},201);
  }
  if(path==="/api/track" && request.method==="POST") {
    const x=await body(request), reference=clean(x.reference,40), key=clean(x.tracking_key,100);
    if(!reference||!key) return json({error:"Reference and tracking key are required."},400);
    const row=await env.DB.prepare("SELECT reference,product_name,quantity,status,created_at,updated_at FROM requests WHERE reference=? AND tracking_hash=?").bind(reference,await sha(key)).first();
    if(!row) return json({error:"We could not verify those tracking details."},404);
    const order=await env.DB.prepare("SELECT reference,procurement_status,delivery_status,created_at FROM orders WHERE request_id=(SELECT id FROM requests WHERE reference=?)").bind(reference).first();
    return json({request:row,order:order||null});
  }
  if(path.startsWith("/api/public/quotation/") && request.method==="GET") {
    const qref=path.split("/").pop();
    const q=await env.DB.prepare("SELECT q.reference,q.validity_date,q.currency,q.status,q.notes,r.customer_name FROM quotations q JOIN requests r ON r.id=q.request_id WHERE q.reference=? AND q.status IN ('sent','approved')").bind(qref).first();
    if(!q) return json({error:"Quotation not found."},404);
    const items=await env.DB.prepare("SELECT description,quantity,selling_price,quantity*selling_price line_total FROM quotation_items WHERE quotation_id=(SELECT id FROM quotations WHERE reference=?)").bind(qref).all();
    return json({quotation:q,items:items.results});
  }
  return json({error:"Not found."},404);
}
export default {
  async fetch(request,env,ctx) {
    if(new URL(request.url).pathname.startsWith("/api/")) {
      try { return await handle(request,env); }
      catch(error) { console.error("API error",error); return json({error:"A server error occurred. Please try again."},500); }
    }
    const assetUrl = new URL(request.url);
    if (assetUrl.pathname === "/admin" || assetUrl.pathname === "/admin/") assetUrl.pathname = "/admin.html";
    return env.ASSETS.fetch(new Request(assetUrl.toString(), request));
  }
};
