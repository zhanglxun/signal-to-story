-- Shorter content flow (docs/tasks/console-to-site-alignment.md):
--   1. source_categories.default_channel: the reader-site channel suggested for a category, maintained in the console.
--   2. work_items.status is the one status: it follows the master document (new value: ready = approved, not yet live).
--   3. publishing requires a channel, enforced here and not only in the console.
--   4. cover_image jobs (AI covers through the node HTTP entry) and a public bucket for the chosen covers.

-- ── 1. Default channel per category ──
alter table public.source_categories add column default_channel text
  constraint source_categories_default_channel_check check (default_channel in ('daily','flash','analysis','weekly','topic','coding','open-source','tutorial','case','tool','prompt','workflow','inspiration','video','podcast','essay'));
comment on column public.source_categories.default_channel is '默认读者站栏目，只作建议；事项的 brief.target_channel 优先。';
grant select (default_channel), insert (default_channel), update (default_channel) on public.source_categories to authenticated;

-- Mapping confirmed on 2026-12-22.
update public.source_categories c set default_channel = m.channel
from (values ('知识沉淀','analysis'), ('github仓库','open-source'), ('教程演练','tutorial'), ('Skills仓库','workflow'),
  ('AI基础','tutorial'), ('外部灵感收集','analysis'), ('图像提示词','prompt'), ('建筑设计','prompt'), ('场景建模','prompt'), ('古风人物','prompt')) m(name, channel)
where c.name = m.name;

-- ── 2. One status ──
alter table public.work_items drop constraint work_items_status_check;
alter table public.work_items add constraint work_items_status_check
  check (status in ('todo', 'doing', 'waiting', 'review', 'ready', 'done', 'dropped'));
comment on table public.work_items is '看板上的一张卡；status 是唯一状态（todo/doing/waiting/review/ready/done/dropped），随母稿的送审、定稿和发布自动变化。';

create function private.sync_work_item_from_document() returns trigger language plpgsql security definer set search_path='' as $$
declare v_status text;
begin
 if new.platform <> 'master' or new.work_item_id is null then return null; end if;
 if tg_op = 'UPDATE' and new.status is not distinct from old.status and new.published_at is not distinct from old.published_at then return null; end if;
 v_status := case
  when tg_op = 'UPDATE' and new.published_at is not null and new.published_at is distinct from old.published_at then 'done'
  when new.status = 'approved' then 'ready'
  when new.status = 'in_review' then 'review'
  when new.status = 'changes_requested' then 'waiting'
  else 'doing' end;
 update public.work_items set status = v_status
 where id = new.work_item_id and organization_id = new.organization_id and status <> 'dropped' and status <> v_status;
 return null;
end; $$;
revoke all on function private.sync_work_item_from_document() from public, anon, authenticated;
create trigger content_document_work_item_sync after insert or update on public.content_documents
 for each row execute function private.sync_work_item_from_document();

-- Existing cards: only the unambiguous cases. Drafts keep the status a person gave them.
update public.work_items w set status = case when d.published_at is not null then 'done' when d.status = 'approved' then 'ready' else 'review' end
from public.content_documents d
where d.work_item_id = w.id and d.organization_id = w.organization_id and d.platform = 'master' and w.status <> 'dropped'
  and (d.published_at is not null or d.status in ('approved', 'in_review'))
  and w.status <> case when d.published_at is not null then 'done' when d.status = 'approved' then 'ready' else 'review' end;

-- ── 3. A channel is required to go live (older live snapshots without one stay online until republished) ──
create function private.require_publish_channel() returns trigger language plpgsql set search_path='' as $$
begin
 if new.published_at is not null and new.published_at is distinct from old.published_at and coalesce(new.published_meta->>'channel', '') = '' then
  raise exception '发布前请选择读者站栏目' using errcode='22023';
 end if;
 return new;
end; $$;
revoke all on function private.require_publish_channel() from public, anon, authenticated;
-- Named to run after document_publish_columns_guard, which refuses direct writes first.
create trigger document_publish_columns_need_channel before update of published_at on public.content_documents
 for each row execute function private.require_publish_channel();

-- ── 4. AI covers ──
-- The job names its document in payload.document_id and carries no work_item_id, so it neither blocks a draft job nor moves the card.
create or replace function public.node_claim_job(p_token text, p_job_id uuid, p_lease_seconds integer default 120) returns jsonb
language plpgsql security definer set search_path='' as $$
declare n public.runner_nodes := private.node_from_token(p_token); j public.agent_jobs;
begin
 if p_lease_seconds is null or p_lease_seconds not between 15 and 3600 then raise exception 'lease_seconds 需在 15–3600 之间'; end if;
 perform private.expire_chat_turns(n.organization_id);
 update public.agent_jobs set status = 'running', lease_epoch = lease_epoch + 1, node_id = n.id,
  locked_until = now() + make_interval(secs => p_lease_seconds), attempts = attempts + 1
 where id = p_job_id and organization_id = n.organization_id and status = 'queued' and kind in ('chat_turn', 'cover_image')
  and (not (payload ? 'target_node_id') or payload->>'target_node_id' = n.id::text)
 returning * into j;
 if not found or j.status <> 'running' then return null; end if;
 return to_jsonb(j);
end; $$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('site-covers', 'site-covers', true, 5242880, array['image/webp', 'image/png', 'image/jpeg'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- Public read comes from the bucket itself. Path: <organization_id>/<file>; CASE keeps the uuid cast off other paths.
create policy site_covers_insert on storage.objects for insert to authenticated
 with check (case when bucket_id = 'site-covers' and (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  then private.has_organization_permission(((storage.foldername(name))[1])::uuid, 'content.manage') else false end);
