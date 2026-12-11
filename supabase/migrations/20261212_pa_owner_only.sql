-- 只讓擁有者讀寫 pa_ 表格
--
-- 原本每張表的 policy 是「user_id = 自己」，所以同一個 Supabase 專案的其他帳號
-- （例如 xuqu-schedule 的同事帳號）登入這個 App 後，雖然看不到宇群的資料，
-- 還是能在 pa_ 表格寫進自己的資料。這裡再加一層「restrictive」policy：
-- 不是 pa_profile 裡的擁有者，任何 pa_ 表格都讀不到、寫不進。
--
-- 不影響：雲端排程（資料庫管理者身分）、Edge Functions（service_role）都不受 RLS 限制。
-- 不影響：pa_profile 本身（第一次登入要靠它判斷是不是擁有者）。
-- 2026-12-12 檢查過：線上所有 pa_ 表格裡沒有不屬於擁有者的資料。

create or replace function public.pa_is_owner()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.pa_profile where user_id = (select auth.uid()));
$$;
revoke execute on function public.pa_is_owner() from public, anon;
grant execute on function public.pa_is_owner() to authenticated;

-- 所有有 user_id 的 pa_ 表格（除了 pa_profile）都加上；之後新增表格時重跑這段即可
do $$
declare t text;
begin
  for t in
    select c.relname
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r'
      and c.relname like 'pa\_%' and c.relname <> 'pa_profile'
      and exists (select 1 from pg_attribute a
                  where a.attrelid = c.oid and a.attname = 'user_id' and not a.attisdropped)
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_owner_only', t);
    execute format(
      'create policy %I on public.%I as restrictive for all to authenticated
         using ((select public.pa_is_owner())) with check ((select public.pa_is_owner()))',
      t || '_owner_only', t);
  end loop;
end;
$$;
