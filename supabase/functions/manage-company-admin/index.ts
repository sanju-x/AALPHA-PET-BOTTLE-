import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { corsHeaders } from '../_shared/cors.ts';
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...corsHeaders,'Content-Type':'application/json'}});
Deno.serve(async(req)=>{
 if(req.method==='OPTIONS') return new Response('ok',{headers:corsHeaders});
 if(req.method!=='POST') return json({error:'Method not allowed'},405);
 const url=Deno.env.get('SUPABASE_URL')!, service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, auth=req.headers.get('Authorization')||'';
 if(!auth.startsWith('Bearer ')) return json({error:'Sign in required'},401);
 const root=createClient(url,service,{auth:{persistSession:false}});
 const userClient=createClient(url,Deno.env.get('SUPABASE_ANON_KEY')!,{global:{headers:{Authorization:auth}},auth:{persistSession:false}});
 const {data:{user},error:uerr}=await userClient.auth.getUser(); if(uerr||!user) return json({error:'Invalid session'},401);
 const {data:main}=await root.from('main_admins').select('user_id').eq('user_id',user.id).eq('is_active',true).maybeSingle(); if(!main) return json({error:'Main admin permission required'},403);
 let b:any; try{b=await req.json()}catch{return json({error:'Invalid JSON'},400)}
 const id=String(b.company_id||''); if(!id) return json({error:'Company ID is required'},400);
 const {data:company,error:ce}=await root.from('companies').select('id').eq('id',id).maybeSingle(); if(ce||!company) return json({error:'Company not found'},404);
 const updates:any={};
 if(typeof b.name==='string' && b.name.trim()) updates.name=b.name.trim();
 if(typeof b.slug==='string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(b.slug)) updates.slug=b.slug;
 if(typeof b.is_active==='boolean') updates.is_active=b.is_active;
 if(typeof b.valid_from==='string' && b.valid_from) updates.valid_from=b.valid_from;
 if(b.valid_until===null || (typeof b.valid_until==='string' && b.valid_until)) updates.valid_until=b.valid_until||null;
 if(Object.keys(updates).length){const {error}=await root.from('companies').update(updates).eq('id',id);if(error)return json({error:error.message},400)}
 const {data:membership,error:me}=await root.from('company_admins').select('user_id').eq('company_id',id).eq('is_active',true).limit(1).maybeSingle();
 if(me)return json({error:me.message},400);
 if(!membership)return json({error:'No active owner account is assigned to this company.'},404);
 const authUpdates:any={};
 if(typeof b.owner_email==='string' && b.owner_email.trim()) authUpdates.email=b.owner_email.trim().toLowerCase();
 if(typeof b.owner_password==='string' && b.owner_password.length){if(b.owner_password.length<10)return json({error:'New password must contain at least 10 characters.'},400);authUpdates.password=b.owner_password}
 if(Object.keys(authUpdates).length){const {error}=await root.auth.admin.updateUserById(membership.user_id,authUpdates);if(error)return json({error:error.message},400)}
 return json({success:true,message:'Company settings and owner account updated.'});
});
