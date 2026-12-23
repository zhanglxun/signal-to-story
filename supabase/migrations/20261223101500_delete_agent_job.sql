-- Permanent deletion of finished Agent jobs from the Task Center.
-- Mirrors delete_work_item: requires login + agent.dispatch, refuses active/waiting jobs,
-- expires any stale pending approval/question tied to the job, and records an audit event.

create or replace function public.delete_agent_job(p_id uuid) returns void
language plpgsql security definer set search_path='' as $$
declare
  v_uid uuid := (select auth.uid());
  j public.agent_jobs;
begin
  if v_uid is null or coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) then
    raise exception '需要登录后台账号' using errcode = '42501';
  end if;

  select * into j from public.agent_jobs where id = p_id for update;
  if not found or not private.has_organization_permission(j.organization_id, 'agent.dispatch') then
    raise exception '任务不存在或没有删除权限' using errcode = '42501';
  end if;

  if j.status not in ('succeeded', 'failed', 'cancelled') then
    raise exception '任务尚未结束，请先取消或等待结束后再删除' using errcode = '22023';
  end if;

  update public.approval_requests
  set status = 'expired'
  where organization_id = j.organization_id
    and requested_by_job = j.id
    and status = 'pending';

  delete from public.agent_jobs where id = j.id;

  insert into public.audit_events(organization_id, actor_user_id, action, target_type, target_id, metadata)
  values (
    j.organization_id,
    v_uid,
    'agent_job.deleted',
    'agent_job',
    j.id::text,
    jsonb_build_object(
      'kind', j.kind,
      'status', j.status,
      'work_item_id', j.work_item_id
    )
  );
end;
$$;

revoke all on function public.delete_agent_job(uuid) from public, anon, service_role;
grant execute on function public.delete_agent_job(uuid) to authenticated;
