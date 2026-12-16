const $=(s)=>document.querySelector(s);
$("#year").textContent=new Date().getFullYear();
$(".menu-toggle").addEventListener("click",()=>document.body.classList.toggle("menu-open"));
document.querySelectorAll(".site-header nav a").forEach(a=>a.addEventListener("click",()=>document.body.classList.remove("menu-open")));
$("#request-form").addEventListener("submit",async e=>{
 e.preventDefault(); const form=e.currentTarget, button=form.querySelector("button"), msg=$("#form-message");
 button.disabled=true;button.textContent="Submitting…";msg.textContent="";
 const data=Object.fromEntries(new FormData(form).entries());
 try{
  const res=await fetch("/api/requests",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(data)});
  const result=await res.json();if(!res.ok)throw new Error(result.error||"Could not submit request.");
  msg.className="form-message success";
  msg.innerHTML=`<strong>Your request has been received.</strong><br>Reference: <b>${escapeHtml(result.reference)}</b><br>Private tracking key (save this carefully):<br><code>${escapeHtml(result.tracking_key)}</code><br>You will need both details to check progress. This key will not be shown again.`;
  form.reset();
 }catch(err){msg.className="form-message error";msg.textContent=err.message}
 finally{button.disabled=false;button.innerHTML='Submit sourcing request <span>→</span>'}
});
$("#track-form").addEventListener("submit",async e=>{
 e.preventDefault();const form=e.currentTarget,box=$("#track-result"),data=Object.fromEntries(new FormData(form).entries());box.textContent="Checking…";
 try{const res=await fetch("/api/track",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(data)});const out=await res.json();if(!res.ok)throw new Error(out.error||"Unable to track request.");
 box.className="track-result";box.innerHTML=`<strong>${escapeHtml(out.request.reference)}</strong><br>Product: ${escapeHtml(out.request.product_name)}<br>Quantity: ${escapeHtml(out.request.quantity)}<br>Current status: <b>${escapeHtml(out.request.status.replaceAll("_"," "))}</b>${out.order?'<br>Order: '+escapeHtml(out.order.reference)+' · '+escapeHtml(out.order.delivery_status.replaceAll("_"," ")):''}<br><small>Last updated: ${new Date(out.request.updated_at).toLocaleString()}</small>`;
 }catch(err){box.className="track-result error";box.textContent=err.message}
});
function escapeHtml(v){return String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
