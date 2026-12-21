-- D1: preserve the existing publish gate and lock. Extended snapshots require exact approved metadata.
create or replace function public.publish_document(p_document_id uuid, p_revision integer, p_meta jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_uid uuid := (select auth.uid());
  d public.content_documents;
  v_item jsonb;
  v_slug text := lower(btrim(coalesce(p_meta ->> 'slug', '')));
  v_summary text := btrim(coalesce(p_meta ->> 'summary', ''));
  v_format text := coalesce(nullif(p_meta ->> 'format', ''), 'article');
  v_cover text := btrim(coalesce(p_meta ->> 'cover_url', ''));
  v_cover_alt text := btrim(coalesce(p_meta ->> 'cover_alt', ''));
  v_media jsonb := coalesce(p_meta -> 'media', '[]'::jsonb);
  v_refs jsonb := coalesce(p_meta -> 'source_refs', '[]'::jsonb);
  v_meta jsonb;
  v_action text;
  v_extended jsonb;
  v_id uuid;
begin
  if v_uid is null or coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) then
    raise exception '需要登录后台账号' using errcode = '42501';
  end if;
  if p_meta is null or jsonb_typeof(p_meta) <> 'object' then
    raise exception '发布参数格式无效' using errcode = '22023';
  end if;
  select * into d from public.content_documents where id = p_document_id for update;
  if not found then raise exception '稿件不存在' using errcode = 'P0002'; end if;
  if not private.has_organization_permission(d.organization_id, 'content.publish') then
    raise exception '需要该组织的发布权限' using errcode = '42501';
  end if;
  if d.status <> 'approved' or d.revision <> p_revision then
    raise exception '仅可发布当前已人工审核通过的版本' using errcode = 'P0001';
  end if;
  if btrim(d.body) = '' then raise exception '已审核版本没有可发布的正文' using errcode = 'P0001'; end if;

  if v_slug !~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' or char_length(v_slug) > 96 then
    raise exception '链接标识仅允许小写字母、数字和连字符（最多 96 字）' using errcode = '22023';
  end if;
  if char_length(v_summary) not between 1 and 500 then
    raise exception '请填写 1–500 字的人工摘要' using errcode = '22023';
  end if;
  if v_format not in ('article', 'tutorial', 'video', 'comic', 'resource') then
    raise exception '无效的内容形式' using errcode = '22023';
  end if;
  if not private.https_url_ok(v_cover) or char_length(v_cover_alt) > 200 or (v_cover <> '' and v_cover_alt = '') then
    raise exception '封面需为 https 地址并填写替代文本' using errcode = '22023';
  end if;
  if jsonb_typeof(v_media) <> 'array' or jsonb_array_length(v_media) > 20 then
    raise exception '媒体引用格式无效' using errcode = '22023';
  end if;
  for v_item in select value from jsonb_array_elements(v_media) loop
    if jsonb_typeof(v_item) <> 'object' or coalesce(v_item ->> 'kind', '') not in ('image', 'video', 'audio')
      or not private.https_url_ok(v_item ->> 'url', false) or not private.https_url_ok(coalesce(v_item ->> 'poster', ''))
      or char_length(coalesce(v_item ->> 'alt', '')) > 200
      or (v_item ->> 'kind' = 'image' and btrim(coalesce(v_item ->> 'alt', '')) = '') then
      raise exception '媒体需为 https 地址，图片需填写替代文本' using errcode = '22023';
    end if;
  end loop;
  if v_format = 'video' and not exists (select 1 from jsonb_array_elements(v_media) m where m.value ->> 'kind' = 'video') then
    raise exception '视频内容需要提供视频地址' using errcode = '22023';
  end if;
  if jsonb_typeof(v_refs) <> 'array' or jsonb_array_length(v_refs) > 50 then
    raise exception '来源引用格式无效' using errcode = '22023';
  end if;
  for v_item in select value from jsonb_array_elements(v_refs) loop
    if jsonb_typeof(v_item) <> 'object' or char_length(btrim(coalesce(v_item ->> 'title', ''))) not between 1 and 200
      or not private.https_url_ok(v_item ->> 'url', false) then
      raise exception '来源引用需包含标题和 https 地址' using errcode = '22023';
    end if;
  end loop;
  if exists (select 1 from public.content_documents o where o.organization_id = d.organization_id and o.slug = v_slug and o.id <> d.id) then
    raise exception '链接标识已被其他稿件使用' using errcode = '23505';
  end if;
  v_meta := jsonb_build_object('summary', v_summary, 'format', v_format, 'cover_url', v_cover, 'cover_alt', v_cover_alt,
    'media', v_media, 'source_refs', v_refs);

  -- Keep previously published optional keys when an older client omits them.
  select coalesce(jsonb_object_agg(key,value),'{}'::jsonb) into v_extended
    from jsonb_each(d.published_meta || p_meta)
    where key in ('channel','tags','related_ids','issue_date');
  if v_extended <> '{}' then
    if coalesce(v_extended->>'channel','') not in ('daily','flash','analysis','weekly','topic','coding','open-source','tutorial','case','tool','prompt','workflow','inspiration','video','podcast','essay') then
      raise exception '无效的读者栏目' using errcode='22023';
    end if;
    if v_extended->>'channel' in ('daily','weekly') and not (v_extended ? 'issue_date') then
      raise exception '期刊需要日期' using errcode='22023';
    elsif v_extended->>'channel' not in ('daily','weekly') then
      v_extended := v_extended - 'issue_date';
    end if;
    if v_extended->>'channel' in ('video','podcast') and not exists(
      select 1 from jsonb_array_elements(v_media) m where m->>'kind' =
        case when v_extended->>'channel'='podcast' then 'audio' else 'video' end
    ) then raise exception '栏目缺少对应媒体' using errcode='22023'; end if;
    if v_extended ? 'issue_date' then
      if coalesce(v_extended->>'issue_date','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
        raise exception '期刊日期无效' using errcode='22023';
      end if;
      perform (v_extended->>'issue_date')::date;
    end if;
    if jsonb_typeof(v_extended->'tags') <> 'array' or jsonb_typeof(v_extended->'related_ids') <> 'array' then
      raise exception '标签及关联内容应为数组' using errcode='22023';
    end if;
    if jsonb_array_length(v_extended->'tags') > 10 or jsonb_array_length(v_extended->'related_ids') > 30
      or exists(select 1 from jsonb_array_elements(v_extended->'tags') t
        where jsonb_typeof(t) <> 'string' or char_length(t #>> '{}') not between 1 and 32 or (t #>> '{}') ~ '[[:space:],，]')
      or exists(select 1 from jsonb_array_elements_text(v_extended->'tags') t group by lower(t) having count(*)>1)
      or exists(select 1 from jsonb_array_elements_text(v_extended->'related_ids') r group by lower(r) having count(*)>1) then
      raise exception '标签或关联内容重复、超限或格式不正确' using errcode='22023';
    end if;
    v_meta := v_meta || v_extended;
  end if;

  -- Idempotent retry: already live with the same revision and metadata needs no fresh approval.
  if d.published_at is not null and d.published_revision = p_revision and d.slug = v_slug and d.published_meta = v_meta then
    return jsonb_build_object('document_id', d.id, 'revision', p_revision, 'slug', v_slug, 'action', 'unchanged', 'unchanged', true);
  end if;

  for v_item in select value from jsonb_array_elements(v_meta->'related_ids') loop
    if coalesce(v_item #>> '{}','') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception '关联稿件标识无效' using errcode='22023';
    end if;
    v_id := (v_item #>> '{}')::uuid;
    if v_id = d.id or not exists(select 1 from public.content_documents x
       where x.id=v_id and x.organization_id=d.organization_id and x.published_at is not null) then
      raise exception '仅可关联同组织已上线的其他稿件' using errcode='22023';
    end if;
  end loop;

  -- Database-level Mandate: a human-approved publish_site request bound to this document and revision.
  if not exists (
    select 1 from public.approval_requests a
    where a.organization_id = d.organization_id and a.kind = 'approval' and a.action = 'publish_site'
      and a.target_type = 'content_document' and a.target_id = d.id::text and a.target_revision = p_revision
      and a.status = 'approved' and a.expires_at > now()
      and ( (not (a.payload ? 'site_meta') and v_extended = '{}'::jsonb)
        or a.payload->'site_meta' = v_meta || jsonb_build_object('slug',v_slug) )
  ) then
    if exists (
      select 1 from public.approval_requests a
      where a.organization_id = d.organization_id and a.kind = 'approval' and a.action = 'publish_site'
        and a.target_type = 'content_document' and a.target_id = d.id::text and a.target_revision = p_revision
        and (a.status = 'expired' or (a.status = 'approved' and a.expires_at <= now()))
    ) then
      raise exception '发布批准已过期，请重新请求批准' using errcode = 'MD002';
    end if;
    raise exception '缺少该版本的有效发布批准，请先请求并获得批准' using errcode = 'MD001';
  end if;

  v_action := case when d.published_at is not null then 'replace' when d.published_revision is not null then 'republish' else 'publish' end;
  perform set_config('app.publishing', 'on', true);
  update public.content_documents set
    published_revision = p_revision, published_title = d.title, published_body = d.body, published_meta = v_meta,
    published_at = now(), slug = v_slug
  where id = d.id;
  perform set_config('app.publishing', 'off', true);

  insert into public.audit_events (organization_id, actor_user_id, action, target_type, target_id, metadata)
  values (d.organization_id, v_uid, 'content.published', 'content_document', d.id::text,
    jsonb_build_object('revision', p_revision, 'slug', v_slug, 'action', v_action));
  return jsonb_build_object('document_id', d.id, 'revision', p_revision, 'slug', v_slug, 'action', v_action, 'unchanged', false);
end; $$;
revoke all on function public.publish_document(uuid, integer, jsonb) from public, anon, service_role;
grant execute on function public.publish_document(uuid, integer, jsonb) to authenticated;
