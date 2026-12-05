-- 1.0.0 read → publish main line (docs/tasks/read-to-publish.md §3):
-- * work_items.brief holds the reading notes (full translation) and insights of one card, so its cap grows
--   from 64KB to 512KB. No new table.
-- * Quick capture gains a category: quick_capture(…, p_title, p_category_id). The category is stored the same
--   way the inbox's manual input stores it (payload.category_id, carried to work_items.category_id on
--   promotion); auto_draft sets work_items.category_id directly.
-- * Inbox edit: edit_intake_event overlays title / summary (payload.edit) and the category on a pending row;
--   the raw input stays immutable. promote_intake_event carries both onto the new card.

alter table public.work_items drop constraint work_items_brief_check;
alter table public.work_items add constraint work_items_brief_check
  check (jsonb_typeof(brief) = 'object' and pg_column_size(brief) <= 524288);
comment on column public.work_items.brief is 'Brief：来源、摘要、研读（reading）、洞见（insights）、角度、平台等；上限 512KB。看板列表不要查这一列。';

-- Same as 20261117100000 except: auto_draft cards take p_input.category_id.
create or replace function private.capture_core(
 p_organization_id uuid, p_source text, p_connection_id uuid, p_external_id text, p_input jsonb, p_extra jsonb default '{}'::jsonb
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 existing public.intake_events;
 ev public.intake_events;
 item uuid; doc uuid; job public.agent_jobs;
 url text := p_input->>'url'; note text := p_input->>'note'; title text := p_input->>'title';
 intent text := p_input->>'intent';
 category bigint := (p_input->>'category_id')::bigint;
 platform text; instruction text;
begin
 if auth.uid() is not null and not private.has_organization_permission(p_organization_id,'content.manage') then
  raise exception '没有内容管理权限' using errcode='42501';
 end if;
 if intent = 'auto_draft' and not private.has_organization_permission(p_organization_id,'agent.dispatch') then
  raise exception '没有调度 Agent 任务的权限' using errcode='42501';
 end if;

 -- Serialize retries of the same key, then dedupe.
 perform pg_advisory_xact_lock(hashtextextended(concat_ws(':', p_organization_id, p_source, p_connection_id, p_external_id), 0));
 select * into existing from public.intake_events e
 where e.organization_id = p_organization_id and e.source = p_source
   and e.connection_id is not distinct from p_connection_id and e.external_id = p_external_id;
 if found then
  if existing.payload->'input' is distinct from p_input then raise exception 'idempotency_conflict' using errcode='23505'; end if;
  return private.capture_result(existing, true);
 end if;

 if p_connection_id is not null then
  if (select count(*) from public.intake_events where connection_id = p_connection_id and created_at > now() - interval '1 hour') >= 100 then
   raise exception 'rate_limited' using errcode='P0001';
  end if;
 elsif (select count(*) from public.intake_events where created_by = auth.uid() and created_at > now() - interval '1 hour') >= 120 then
  raise exception 'rate_limited' using errcode='P0001';
 end if;

 ev := public.record_intake_event(p_organization_id, p_source, p_external_id,
  concat_ws(E'\n\n', title, note), url,
  jsonb_build_object('input', p_input, 'intent', intent) || coalesce(p_extra, '{}'::jsonb), p_connection_id);

 if intent = 'auto_draft' then
  insert into public.work_items(organization_id, kind, title, brief, status, created_by, category_id)
  values (p_organization_id, 'article', title,
   jsonb_strip_nulls(jsonb_build_object('text', note, 'url', url, 'platforms', p_input->'platforms', 'intake_event_id', ev.id)),
   'doing', auth.uid(), category)
  returning id into item;
  update public.intake_events set work_item_id = item where id = ev.id returning * into ev;

  foreach platform in array array['master'] || array(select jsonb_array_elements_text(p_input->'platforms')) loop
   insert into public.content_documents(organization_id, work_item_id, platform, title, body)
   values (p_organization_id, item, platform, title, '') returning id into doc;
   instruction := format('根据速记信源撰写%s初稿。%s', private.capture_platform_label(platform),
    coalesce('用户角度/备注：' || note, '用户只提供了链接，请围绕信源核心信息展开，无法确认的事实标注 [待核实]。'));
   job := public.enqueue_agent_job(p_organization_id, 'content_draft', 'capture:' || ev.id || ':' || platform,
    jsonb_build_object('document_id', doc, 'instruction', instruction, 'source', 'capture',
     'intake_event_id', ev.id, 'fetch_source', url is not null),
    'content_document', doc::text, 1);
  end loop;
 end if;

 insert into public.audit_events(organization_id, actor_user_id, action, target_type, target_id, metadata)
 values (p_organization_id, auth.uid(), 'intake.captured', 'intake_event', ev.id::text,
  jsonb_build_object('intent', intent, 'source', p_source, 'work_item_id', item));
 return private.capture_result(ev, false);
end; $$;
revoke all on function private.capture_core(uuid,text,uuid,text,jsonb,jsonb) from public, anon, authenticated;

drop function public.quick_capture(uuid,text,text,text,text[],text,text);
create function public.quick_capture(
 p_organization_id uuid, p_url text, p_note text, p_intent text, p_platforms text[], p_idempotency_key text,
 p_title text default null, p_category_id bigint default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare input jsonb;
begin
 if auth.uid() is null or auth.role() is distinct from 'authenticated' then
  raise exception '需要登录' using errcode='42501';
 end if;
 if p_idempotency_key is null or char_length(p_idempotency_key) not between 8 and 200 then
  raise exception 'invalid_input: 幂等键无效' using errcode='22023';
 end if;
 input := private.capture_normalize(p_url, p_note, p_title, p_intent, p_platforms);
 if p_category_id is not null then
  if not exists (select 1 from public.source_categories c where c.organization_id = p_organization_id and c.id = p_category_id) then
   raise exception 'invalid_input: 分类不存在' using errcode='22023';
  end if;
  input := input || jsonb_build_object('category_id', p_category_id);
 end if;
 return private.capture_core(p_organization_id, 'web', null, p_idempotency_key, input,
  case when p_category_id is null then '{}'::jsonb else jsonb_build_object('category_id', p_category_id) end);
end; $$;
revoke all on function public.quick_capture(uuid,text,text,text,text[],text,text,bigint) from public, anon;
grant execute on function public.quick_capture(uuid,text,text,text,text[],text,text,bigint) to authenticated;

-- ── Inbox edit (1.0.0) ─────────────────────────────────────────────────────
-- The raw input stays immutable. A person may correct how a pending row is shown: payload.edit
-- {title, summary} overlays the display, payload.category_id is the triage category. Only
-- edit_intake_event writes them; the trigger rejects any other change.
create or replace function private.guard_intake_event() returns trigger language plpgsql set search_path = '' as $$
begin
  if jsonb_set(to_jsonb(new) - 'work_item_id' - 'ignored_at', '{payload}', (new.payload - 'edit' - 'category_id'))
     is distinct from jsonb_set(to_jsonb(old) - 'work_item_id' - 'ignored_at', '{payload}', (old.payload - 'edit' - 'category_id')) then
    raise exception '原始输入不可修改，只能归入事项或忽略' using errcode = '42501';
  end if;
  return new;
end; $$;
revoke all on function private.guard_intake_event() from public, anon, authenticated;

create function public.edit_intake_event(p_event_id uuid, p_title text, p_summary text, p_category_id bigint default null)
returns public.intake_events language plpgsql security definer set search_path = '' as $$
declare
  e public.intake_events;
  title text := nullif(btrim(regexp_replace(coalesce(p_title, ''), '\s+', ' ', 'g')), '');
  summary text := nullif(btrim(coalesce(p_summary, '')), '');
begin
  if auth.uid() is null then raise exception '需要登录' using errcode = '42501'; end if;
  select * into e from public.intake_events where id = p_event_id for update;
  if not found or not private.has_organization_permission(e.organization_id, 'content.manage') then
    raise exception '输入不存在或无权修改' using errcode = '42501';
  end if;
  if e.work_item_id is not null or e.ignored_at is not null then
    raise exception '这条输入已被处理，请刷新后查看' using errcode = 'P0001';
  end if;
  if title is not null and char_length(title) > 200 then raise exception 'invalid_input: 标题最多 200 字' using errcode = '22023'; end if;
  if summary is not null and char_length(summary) > 4000 then raise exception 'invalid_input: 摘要最多 4000 字' using errcode = '22023'; end if;
  if p_category_id is not null and not exists (
    select 1 from public.source_categories c where c.organization_id = e.organization_id and c.id = p_category_id
  ) then
    raise exception 'invalid_input: 分类不存在' using errcode = '22023';
  end if;
  update public.intake_events
  set payload = (payload - 'edit' - 'category_id')
    || jsonb_strip_nulls(jsonb_build_object('category_id', p_category_id,
         'edit', nullif(jsonb_strip_nulls(jsonb_build_object('title', title, 'summary', summary)), '{}'::jsonb)))
  where id = e.id
  returning * into e;
  insert into public.audit_events(organization_id, actor_user_id, action, target_type, target_id, metadata)
  values (e.organization_id, auth.uid(), 'intake.edited', 'intake_event', e.id::text, jsonb_build_object('category_id', p_category_id));
  return e;
end; $$;
revoke all on function public.edit_intake_event(uuid, text, text, bigint) from public, anon;
grant execute on function public.edit_intake_event(uuid, text, text, bigint) to authenticated;

-- Promotion carries the edited summary and the triage category onto the new card.
create or replace function public.promote_intake_event(p_event_id uuid, p_title text) returns public.work_items
language plpgsql security invoker set search_path = '' as $$
declare e public.intake_events; w public.work_items; category bigint;
begin
  select * into e from public.intake_events where id = p_event_id for update;
  if not found then raise exception '输入不存在或无权访问' using errcode = '42501'; end if;
  if e.work_item_id is not null or e.ignored_at is not null then
    raise exception '这条输入已被处理，请刷新后查看' using errcode = 'P0001';
  end if;
  select c.id into category from public.source_categories c
  where c.organization_id = e.organization_id
    and c.id = case when e.payload->>'category_id' ~ '^\d{1,18}$' then (e.payload->>'category_id')::bigint end;
  insert into public.work_items (organization_id, kind, title, brief, category_id)
  values (e.organization_id, 'article', p_title,
          jsonb_strip_nulls(jsonb_build_object(
            'text', coalesce(e.payload->'edit'->>'summary', nullif(btrim(e.text), '')),
            'url', e.url, 'intake_event_id', e.id)),
          category)
  returning * into w;
  update public.intake_events set work_item_id = w.id where id = e.id;
  return w;
end; $$;
