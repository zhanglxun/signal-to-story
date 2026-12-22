-- One item, one status that is always true (docs/modules/content.md):
--   1. the status is derived from the draft, the AI job and the live state. People only drop and restore.
--      done = readers can see it now; ready = text and publish details are complete, waiting for a person to publish.
--   2. delete_work_item: permanent deletion, refused while the item is live or an AI job is working on it.

-- ── 1. Status ──
-- An item can arrive with finished text and publish details in its brief; the publish dialog still asks a person to check it.
create function private.work_item_is_prepared(p_item public.work_items) returns boolean
language sql stable security definer set search_path='' as $$
 select coalesce(
  btrim(p_item.brief->>'text') <> '' and btrim(p_item.brief->'site_meta'->>'summary') <> ''
  and (p_item.brief->>'slug') ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'
  and exists (select 1 from public.source_categories c left join public.source_categories up on up.id = c.parent_id
   where c.id = p_item.category_id and c.organization_id = p_item.organization_id and coalesce(c.default_channel, up.default_channel) is not null), false);
$$;

create function private.work_item_current_status(p_item public.work_items) returns text
language plpgsql stable security definer set search_path='' as $$
declare d public.content_documents; v_job text;
begin
 if exists (select 1 from public.content_documents where work_item_id = p_item.id and published_at is not null) then return 'done'; end if;
 select * into d from public.content_documents where work_item_id = p_item.id and platform = 'master';
 if d.status = 'approved' then return 'ready'; end if;
 if d.status = 'in_review' then return 'review'; end if;
 select status into v_job from public.agent_jobs where work_item_id = p_item.id and kind <> 'chat_turn' order by created_at desc, id limit 1;
 if v_job in ('queued','running') then return 'doing'; end if;
 if v_job = 'pending_review' then return 'review'; end if;
 if d.status = 'changes_requested' or v_job in ('blocked_needs_human','failed') then return 'waiting'; end if;
 if d.id is not null then return 'doing'; end if;
 return case when private.work_item_is_prepared(p_item) then 'ready' else 'todo' end;
end; $$;

create or replace function private.guard_work_item() returns trigger language plpgsql set search_path='' as $$
declare v_direct boolean := current_user = 'authenticated';  -- a person's own write, not a trigger or RPC acting for them
begin
 if tg_op = 'INSERT' then
  -- Signed-in humans cannot forge authorship; RPCs keep what they pass.
  if auth.uid() is not null then
   new.created_by := auth.uid(); new.created_at := now(); new.updated_at := now();
  end if;
  if v_direct or new.status = 'todo' then
   new.status := case when private.work_item_is_prepared(new) then 'ready' else 'todo' end;
  end if;
  return new;
 elsif new.organization_id is distinct from old.organization_id
    or new.created_by is distinct from old.created_by
    or new.created_at is distinct from old.created_at then
  raise exception '不能修改所属组织或创建记录';
 end if;
 if v_direct and new.status is distinct from old.status then
  if new.status = 'dropped' then
   if private.work_item_current_status(old) = 'done' then raise exception '已在读者站上线，请先下线再放弃' using errcode='22023'; end if;
  elsif old.status = 'dropped' then
   new.status := private.work_item_current_status(new);  -- restore: back to wherever the draft really is
  else
   raise exception '状态随写稿、审核和发布自动变化，不能手动修改' using errcode='42501';
  end if;
 elsif new.status = old.status and new.status in ('todo','ready')
  and (new.brief, new.category_id) is distinct from (old.brief, old.category_id) then
  new.status := private.work_item_current_status(new);
 end if;
 new.updated_at := now();
 return new;
end; $$;

-- While something is live the item stays done, also when a newer version is being written.
create or replace function private.sync_work_item_from_document() returns trigger language plpgsql security definer set search_path='' as $$
declare v_status text;
begin
 if new.platform <> 'master' or new.work_item_id is null then return null; end if;
 if tg_op = 'UPDATE' and new.status is not distinct from old.status and new.published_at is not distinct from old.published_at then return null; end if;
 v_status := case
  when new.published_at is not null then 'done'
  when new.status = 'approved' then 'ready'
  when new.status = 'in_review' then 'review'
  when new.status = 'changes_requested' then 'waiting'
  else 'doing' end;
 update public.work_items set status = v_status
 where id = new.work_item_id and organization_id = new.organization_id and (status <> 'dropped' or v_status = 'done') and status <> v_status;
 return null;
end; $$;

revoke all on function private.work_item_is_prepared(public.work_items), private.work_item_current_status(public.work_items) from public, anon;
grant execute on function private.work_item_is_prepared(public.work_items), private.work_item_current_status(public.work_items) to authenticated, service_role;

-- Existing cards: finished text waiting for a person, and "done" cards that are not on the site.
update public.work_items w set status = private.work_item_current_status(w)
where (w.status = 'todo' or w.status = 'done') and w.status <> private.work_item_current_status(w);

comment on table public.work_items is '看板上的一张卡；status 由稿件、AI 任务和上线状态推导（done = 读者现在能看到），人只能放弃（dropped）和恢复。';

-- ── 2. Delete ──
-- Job identity stays immutable; the only exception is losing its item while that item is being deleted.
create or replace function private.guard_agent_job() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op = 'INSERT' then
  if new.status <> 'queued' then raise exception '新任务必须为 queued' using errcode='check_violation'; end if;
  if jsonb_typeof(new.payload) = 'object' and (new.payload->'limits' is null or jsonb_typeof(new.payload->'limits') = 'object') then
   new.payload := new.payload || jsonb_build_object('limits',
    '{"max_rounds":3,"max_hops":8,"budget_cents":100}'::jsonb || coalesce(new.payload->'limits', '{}'::jsonb));
  end if;
  new.attempts := 0; new.lease_epoch := 0; new.node_id := null; new.locked_until := null;
  new.result := null; new.error := null; new.notified_at := null;
  new.created_at := now(); new.updated_at := now();
  return new;
 end if;
 if new.work_item_id is null and old.work_item_id is not null and coalesce(current_setting('app.deleting_work_item', true), '') = old.work_item_id::text
  and (to_jsonb(new) - 'work_item_id') = (to_jsonb(old) - 'work_item_id') then return new; end if;
 if new.organization_id is distinct from old.organization_id or new.kind is distinct from old.kind
  or new.idempotency_key is distinct from old.idempotency_key or new.created_by is distinct from old.created_by
  or new.created_at is distinct from old.created_at or new.work_item_id is distinct from old.work_item_id
  or (new.payload - 'limits') is distinct from (old.payload - 'limits') then
  raise exception '任务身份、输入与目标不可修改' using errcode='check_violation';
 end if;
 if new.lease_epoch < old.lease_epoch then raise exception '租约代数不能回退' using errcode='check_violation'; end if;
 -- Notice bookkeeping only: allowed in every state and does not move the task in lists.
 if (to_jsonb(new) - 'notified_at') = (to_jsonb(old) - 'notified_at') then return new; end if;
 if not private.agent_job_transition_allowed(old.status, new.status) then
  raise exception '非法任务状态迁移: % -> %', old.status, new.status using errcode='check_violation';
 end if;
 -- A new state needs a new notice, unless the same statement records one (ask_question).
 if new.status <> old.status and new.notified_at is not distinct from old.notified_at then new.notified_at := null; end if;
 if new.status <> 'running' then new.node_id := null; new.locked_until := null; end if;
 new.updated_at := now();
 return new;
end; $$;

create function public.delete_work_item(p_id uuid) returns void language plpgsql security definer set search_path='' as $$
declare v_uid uuid := (select auth.uid()); w public.work_items; v_docs text[]; v_jobs uuid[];
begin
 if v_uid is null or coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) then
  raise exception '需要登录后台账号' using errcode='42501';
 end if;
 select * into w from public.work_items where id = p_id for update;
 if not found or not private.has_organization_permission(w.organization_id, 'content.manage') then
  raise exception '事项不存在或没有删除权限' using errcode='42501';
 end if;
 perform 1 from public.content_documents where work_item_id = w.id for update;
 if exists (select 1 from public.content_documents where work_item_id = w.id and published_at is not null) then
  raise exception '已在读者站上线，请先下线再删除' using errcode='22023';
 end if;
 select coalesce(array_agg(id::text), '{}') into v_docs from public.content_documents where work_item_id = w.id;
 select coalesce(array_agg(id), '{}') into v_jobs from public.agent_jobs
 where organization_id = w.organization_id and kind <> 'chat_turn'
  and (work_item_id = w.id or payload->'target'->>'id' = any(v_docs) or payload->>'document_id' = any(v_docs));
 perform 1 from public.agent_jobs where id = any(v_jobs) for update;
 if exists (select 1 from public.agent_jobs where id = any(v_jobs) and status in ('queued','running')) then
  raise exception 'AI 正在处理这个事项，请等它结束或先取消任务' using errcode='22023';
 end if;

 -- Drafts still waiting for a decision have nothing left to decide on.
 update public.agent_jobs set status = 'cancelled' where id = any(v_jobs) and status in ('pending_review','blocked_needs_human');
 update public.approval_requests set status = 'expired' where organization_id = w.organization_id and status in ('pending','approved')
  and (requested_by_job = any(v_jobs) or (target_type = 'content_document' and target_id = any(v_docs))) and (kind = 'approval' or status = 'pending');
 -- Usage and audit records stay, without their item. The original input stays too, and does not come back to the inbox.
 perform set_config('app.deleting_work_item', w.id::text, true);
 update public.agent_jobs set work_item_id = null where work_item_id = w.id;
 perform set_config('app.deleting_work_item', '', true);
 update public.intake_events set work_item_id = null, ignored_at = coalesce(ignored_at, now()) where work_item_id = w.id;
 delete from public.content_documents where work_item_id = w.id;
 delete from public.work_items where id = w.id;
 insert into public.audit_events(organization_id, actor_user_id, action, target_type, target_id, metadata)
 values (w.organization_id, v_uid, 'work_item.deleted', 'work_item', w.id::text, jsonb_build_object('title', w.title, 'status', w.status, 'documents', cardinality(v_docs)));
end; $$;
revoke all on function public.delete_work_item(uuid) from public, anon, service_role;
grant execute on function public.delete_work_item(uuid) to authenticated;
