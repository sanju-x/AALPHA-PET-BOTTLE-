(() => {
  const $ = id => document.getElementById(id);
  const cfgUrl = window.AALPHA_SUPABASE_URL || "";
  const cfgKey = window.AALPHA_SUPABASE_ANON_KEY || "";
  let supabase = null, user = null, companies = [], products = [], currentCompany = null, currentImagePath = null;

  function status(id, message, error=false) {
    const el=$(id); el.textContent=message; el.classList.toggle("error",!!error);
  }
  function configured() {
    return cfgUrl.startsWith("https://") && !cfgUrl.includes("YOUR-PROJECT") &&
      cfgKey && !cfgKey.includes("YOUR_SUPABASE");
  }
  function safeText(value) {
    return String(value ?? "").replace(/[&<>"']/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
  }
  function showApp() {
    $("loginPanel").classList.add("hidden"); $("appPanel").classList.remove("hidden");
    $("logoutBtn").classList.remove("hidden");
  }
  function showLogin() {
    $("loginPanel").classList.remove("hidden"); $("appPanel").classList.add("hidden");
    $("logoutBtn").classList.add("hidden");
  }
  async function loadCompanies() {
    const {data,error}=await supabase.from("companies").select("id,name,slug").eq("is_active",true).order("name");
    if(error) throw error;
    const {data:members,error:memberError}=await supabase.from("company_admins").select("company_id,role").eq("user_id",user.id).eq("is_active",true);
    if(memberError) throw memberError;
    const allowed=new Set((members||[]).map(m=>m.company_id));
    companies=(data||[]).filter(c=>allowed.has(c.id));
    if(!companies.length) throw new Error("This account has no active company access. Ask the project owner to add your user to company_admins.");
    $("companySelect").innerHTML=companies.map(c=>`<option value="${c.id}">${safeText(c.name)}</option>`).join("");
    currentCompany=companies[0].id;
  }
  async function loadProducts() {
    status("appStatus","Loading products…");
    const {data,error}=await supabase.from("products").select("*").eq("company_id",currentCompany).order("sort_order").order("name");
    if(error) throw error;
    products=data||[];
    $("productList").innerHTML=products.length ? products.map(p=>`
      <article class="product-row">
        ${p.image_url?`<img src="${safeText(p.image_url)}" alt="">`:'<div class="thumb"></div>'}
        <div class="info"><strong>${safeText(p.name)}</strong><small>${safeText(p.sku||"No product code")} · ${safeText(p.category)} · ${p.is_published?"Published":"Draft"}</small></div>
        <div class="actions"><button class="btn secondary" data-edit="${p.id}">Edit</button><button class="btn danger" data-delete="${p.id}">Delete</button></div>
      </article>`).join("") : '<p class="muted">No products yet. Use “Add product” to create the first one.</p>';
    status("appStatus",`${products.length} product(s) in ${companies.find(c=>c.id===currentCompany)?.name||"this company"}.`);
    $("productList").querySelectorAll("[data-edit]").forEach(b=>b.addEventListener("click",()=>editProduct(b.dataset.edit)));
    $("productList").querySelectorAll("[data-delete]").forEach(b=>b.addEventListener("click",()=>deleteProduct(b.dataset.delete)));
  }
  function resetEditor() {
    $("productForm").reset(); $("productId").value=""; $("sortOrder").value="0";
    $("imagePreview").removeAttribute("src"); currentImagePath=null;
    $("editorTitle").textContent="Add product"; $("editorPanel").classList.remove("hidden");
    status("editorStatus","Product details marked with * are required.");
  }
  function editProduct(id) {
    const p=products.find(x=>x.id===id); if(!p) return;
    resetEditor(); $("editorTitle").textContent="Edit product"; $("productId").value=p.id;
    $("productName").value=p.name||""; $("sku").value=p.sku||""; $("category").value=p.category;
    $("capacity").value=p.capacity_ml??""; $("description").value=p.description||"";
    $("sortOrder").value=p.sort_order??0; $("published").value=String(!!p.is_published);
    $("specifications").value=p.specifications||""; currentImagePath=p.image_path||null;
    if(p.image_url) $("imagePreview").src=p.image_url;
    $("editorPanel").scrollIntoView({behavior:"smooth",block:"start"});
  }
  async function uploadMainImage(file) {
    if(!file) return currentImagePath;
    if(!["image/png","image/jpeg","image/webp"].includes(file.type)) throw new Error("Use a PNG, JPG or WebP image.");
    if(file.size>5*1024*1024) throw new Error("Image must be 5 MB or smaller.");
    const ext=file.type==="image/png"?"png":file.type==="image/webp"?"webp":"jpg";
    const path=`${currentCompany}/${crypto.randomUUID()}.${ext}`;
    const {error}=await supabase.storage.from("product-images").upload(path,file,{upsert:false,contentType:file.type});
    if(error) throw error;
    return path;
  }
  async function saveProduct(e) {
    e.preventDefault(); const btn=$("productForm").querySelector('button[type="submit"]'); btn.disabled=true;
    try {
      const file=$("imageFile").files[0]; const imagePath=await uploadMainImage(file);
      const {data:pub}=supabase.storage.from("product-images").getPublicUrl(imagePath||"");
      const payload={
        company_id:currentCompany,name:$("productName").value.trim(),sku:$("sku").value.trim()||null,
        category:$("category").value,capacity_ml:$("capacity").value?Number($("capacity").value):null,
        description:$("description").value.trim()||null,specifications:$("specifications").value.trim()||null,
        sort_order:Number($("sortOrder").value||0),is_published:$("published").value==="true",
        image_path:imagePath||null,image_url:imagePath?pub.publicUrl:null
      };
      const id=$("productId").value;
      const result=id?await supabase.from("products").update(payload).eq("id",id).eq("company_id",currentCompany)
        :await supabase.from("products").insert(payload);
      if(result.error) throw result.error;
      $("editorPanel").classList.add("hidden"); await loadProducts();
      status("appStatus","Product saved successfully.");
    } catch(err) { status("editorStatus",err.message||"Could not save product.",true); }
    finally { btn.disabled=false; }
  }
  async function deleteProduct(id) {
    const p=products.find(x=>x.id===id); if(!p||!confirm(`Delete “${p.name}”?`)) return;
    const {error}=await supabase.from("products").delete().eq("id",id).eq("company_id",currentCompany);
    if(error){status("appStatus",error.message,true);return;}
    await loadProducts();
  }
  async function loadCompanySettings() {
    const company=companies.find(c=>c.id===currentCompany);
    if(company) $("publicCompanyName").value=company.name||"";
    const {data,error}=await supabase.from("company_profiles").select("*").eq("company_id",currentCompany).maybeSingle();
    if(error) throw error;
    const p=data||{};
    $("publicTagline").value=p.tagline||""; $("publicPhone").value=p.phone||""; $("publicWhatsapp").value=p.whatsapp||"";
    $("publicEmail").value=p.email||""; $("publicAddress").value=p.address||"";
    $("publicHeroTitle").value=p.hero_title||""; $("publicHeroDescription").value=p.hero_description||""; $("publicDescription").value=p.description||"";
    $("companyLogoPreview").src=p.logo_url||""; $("companyCoverPreview").src=p.cover_url||"";
  }
  async function uploadCompanyMedia(file,kind) {
    if(!file) return null;
    if(!["image/png","image/jpeg","image/webp"].includes(file.type)) throw new Error("Use PNG, JPG or WebP images.");
    if(file.size>8*1024*1024) throw new Error("Each image must be 8 MB or smaller.");
    const ext=file.type==="image/png"?"png":file.type==="image/webp"?"webp":"jpg";
    const path=`${currentCompany}/${kind}-${crypto.randomUUID()}.${ext}`;
    const {error}=await supabase.storage.from("company-media").upload(path,file,{upsert:false,contentType:file.type});
    if(error) throw error;
    return supabase.storage.from("company-media").getPublicUrl(path).data.publicUrl;
  }
  async function saveCompanySettings(e) {
    e.preventDefault(); const btn=$("companySettingsForm").querySelector('button[type="submit"]');btn.disabled=true;
    try {
      const company=companies.find(c=>c.id===currentCompany);
      const {error:companyError}=await supabase.from("companies").update({name:$("publicCompanyName").value.trim()}).eq("id",currentCompany);
      if(companyError) throw companyError;
      if(company) company.name=$("publicCompanyName").value.trim();
      const logo=await uploadCompanyMedia($("companyLogoFile").files[0],"logo");
      const cover=await uploadCompanyMedia($("companyCoverFile").files[0],"cover");
      const payload={company_id:currentCompany,tagline:$("publicTagline").value.trim()||null,phone:$("publicPhone").value.trim()||null,
        whatsapp:$("publicWhatsapp").value.trim()||null,email:$("publicEmail").value.trim()||null,address:$("publicAddress").value.trim()||null,
        hero_title:$("publicHeroTitle").value.trim()||null,hero_description:$("publicHeroDescription").value.trim()||null,
        description:$("publicDescription").value.trim()||null,updated_at:new Date().toISOString()};
      if(logo)payload.logo_url=logo;else if($("companyLogoPreview").src)payload.logo_url=$("companyLogoPreview").getAttribute("src");
      if(cover)payload.cover_url=cover;else if($("companyCoverPreview").src)payload.cover_url=$("companyCoverPreview").getAttribute("src");
      const {error}=await supabase.from("company_profiles").upsert(payload,{onConflict:"company_id"});if(error)throw error;
      await loadCompanies();await loadCompanySettings();status("companySettingsStatus","Website settings saved successfully.");
    } catch(err){status("companySettingsStatus",err.message||"Could not save settings.",true)} finally{btn.disabled=false}
  }
  async function startSession(session) {
    user=session.user;
    // One shared sign-in page: the main-admin role determines the destination.
    const {data:mainAdmin,error:roleError}=await supabase.from("main_admins")
      .select("user_id").eq("user_id",user.id).eq("is_active",true).maybeSingle();
    if(roleError) throw new Error("Could not verify your account role. Apply the multi-company database upgrade first.");
    if(mainAdmin) { window.location.replace("../master-admin/"); return; }
    await loadCompanies(); showApp(); await loadProducts(); await loadCompanySettings();
  }
  async function init() {
    if(!configured()) {
      status("loginStatus","Setup required: edit admin/config.js and add your Supabase project URL and anon/publishable key.",true);
      $("loginForm").addEventListener("submit",e=>{e.preventDefault();status("loginStatus","Supabase is not configured yet. Follow README.md → Supabase setup.",true)});
      return;
    }
    supabase=window.supabase.createClient(cfgUrl,cfgKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
    const {data:{session}}=await supabase.auth.getSession();
    if(session){try{await startSession(session)}catch(e){showLogin();status("loginStatus",e.message,true)}}
    $("loginForm").addEventListener("submit",async e=>{
      e.preventDefault(); status("loginStatus","Signing in…");
      const {data,error}=await supabase.auth.signInWithPassword({email:$("email").value,password:$("password").value});
      if(error){status("loginStatus",error.message,true);return}
      try{await startSession(data.session)}catch(err){await supabase.auth.signOut();showLogin();status("loginStatus",err.message,true)}
    });
    $("logoutBtn").addEventListener("click",async()=>{await supabase.auth.signOut();user=null;showLogin()});
    $("newProductBtn").addEventListener("click",resetEditor);
    $("cancelEditBtn").addEventListener("click",()=>$("editorPanel").classList.add("hidden"));
    $("productForm").addEventListener("submit",saveProduct);
    $("companySettingsForm").addEventListener("submit",saveCompanySettings);
    $("companyLogoFile").addEventListener("change",e=>{const f=e.target.files[0];if(f)$("companyLogoPreview").src=URL.createObjectURL(f)});
    $("companyCoverFile").addEventListener("change",e=>{const f=e.target.files[0];if(f)$("companyCoverPreview").src=URL.createObjectURL(f)});
    $("imageFile").addEventListener("change",e=>{const f=e.target.files[0];if(f){const url=URL.createObjectURL(f);$("imagePreview").src=url}});
    $("companySelect").addEventListener("change",async e=>{currentCompany=e.target.value;await loadProducts();await loadCompanySettings();$("editorPanel").classList.add("hidden")});
    supabase.auth.onAuthStateChange((_event,session)=>{if(!session)showLogin()});
  }
  init().catch(e=>status("loginStatus",e.message,true));
})();
