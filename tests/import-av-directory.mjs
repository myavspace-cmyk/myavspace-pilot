// Imports data/av-master-positions.json through admin_import_positions as the MyAVSpace admin. Run twice to prove it is idempotent.
import { createClient } from '@supabase/supabase-js';
import { readFileSync } from 'fs';
const rows=JSON.parse(readFileSync(process.env.DATA||'av-master-positions.json','utf8'));
const sb=createClient(process.env.SUPABASE_URL,process.env.SUPABASE_KEY,{auth:{persistSession:false}});
const {error:e1}=await sb.auth.signInWithPassword({email:process.env.ADMIN_EMAIL,password:process.env.PILOT_PW});if(e1)throw e1;
const {data,error}=await sb.rpc('admin_import_positions',{p_rows:rows});console.log(JSON.stringify(error??data));
