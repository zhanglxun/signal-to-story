-- DB-D19 (docs/tasks/portrait-studio.md): Portrait Studio Phase 1 — ZERO new tables (public stays 24 tables).
-- Reuses four existing tables with backward-compatible columns, constraints, and controlled RPCs:
--   1. assets: add system-managed asset_type 'portrait_studio' (same pattern as 'video_studio').
--   2. prompt_examples: add usage_type ('general' | 'portrait_style'), style_key, style_meta + seed_portrait_styles RPC.
--   3. membership_orders: add order_kind ('subscription' | 'portrait'), fulfillment_status, fulfillment_payload;
--      keep subscription invariants 100% intact while supporting one-time portrait delivery orders via RPCs.
--   4. agent_jobs: kind already accepts 'portrait_plan' / 'portrait_generate'; add portrait enqueue & node RPCs.

-- ── 1. assets: add 'portrait_studio' asset type ──────────────────────────────────────────────────────────────
alter table public.assets drop constraint assets_asset_type_check;
alter table public.assets add constraint assets_asset_type_check
  check (asset_type in ('character', 'scene', 'prop', 'sound', 'style', 'video_studio', 'portrait_studio'));
comment on column public.assets.asset_type is
  '业务分类：character/scene/prop/sound/style；video_studio = 视频工坊生成物（category: keyframe/voiceover/shot_clip/final_video）；portrait_studio = 写真工坊客片资产（category: ref_photo/frame_output/contact_sheet）。';

-- ── 2. prompt_examples: add style library discriminator & structured metadata ────────────────────────────────
alter table public.prompt_examples
  add column usage_type text not null default 'general'
    constraint prompt_examples_usage_type_check check (usage_type in ('general', 'portrait_style')),
  add column style_key text
    constraint prompt_examples_style_key_check check (style_key is null or style_key ~ '^[a-z0-9][a-z0-9_-]{1,63}$'),
  add column style_meta jsonb not null default '{}'::jsonb
    constraint prompt_examples_style_meta_check check (jsonb_typeof(style_meta) = 'object' and pg_column_size(style_meta) <= 32768);

comment on column public.prompt_examples.usage_type is '用途分类：general（通用提示词图例）或 portrait_style（人物写真风格库）。';
comment on column public.prompt_examples.style_key is '写真风格稳定标识（如 japanese-film-natural），组织内唯一。';
comment on column public.prompt_examples.style_meta is '结构化风格参数：mood/setting/palette/light/wardrobe/camera_language/avoid/default_aspect_ratio/default_frame_count/shot_recipe。';

create unique index prompt_examples_org_style_key_idx
  on public.prompt_examples (organization_id, style_key) where style_key is not null;
create index prompt_examples_org_usage_idx
  on public.prompt_examples (organization_id, usage_type, updated_at desc);

grant select (usage_type, style_key, style_meta) on public.prompt_examples to authenticated;
grant insert (usage_type, style_key, style_meta) on public.prompt_examples to authenticated;
grant update (usage_type, style_key, style_meta) on public.prompt_examples to authenticated;

-- ── 3. membership_orders: unified orders via order_kind ('subscription' | 'portrait') ────────────────────────
alter table public.membership_orders
  add column order_kind text not null default 'subscription'
    constraint membership_orders_order_kind_check check (order_kind in ('subscription', 'portrait')),
  add column fulfillment_status text,
  add column fulfillment_payload jsonb not null default '{}'::jsonb
    constraint membership_orders_fulfillment_payload_check check (jsonb_typeof(fulfillment_payload) = 'object' and pg_column_size(fulfillment_payload) <= 262144);

comment on column public.membership_orders.order_kind is '订单类别：subscription（周期会员订阅）或 portrait（一次性交付的人物写真客单）。';
comment on column public.membership_orders.fulfillment_status is '一次性交付单履约状态：pending_input/planning/generating/in_review/delivered/cancelled；订阅单为空。';
comment on column public.membership_orders.fulfillment_payload is '一次性交付单结构化数据：客户信息、风格、主体与参考照资产挂载、分镜表、候选成片与九宫格。';

alter table public.membership_orders alter column user_id drop not null;
alter table public.membership_orders alter column plan_key drop not null;
alter table public.membership_orders alter column duration_days drop not null;

alter table public.membership_orders drop constraint membership_orders_order_no_check;
alter table public.membership_orders add constraint membership_orders_order_no_check
  check (order_no ~ '^(S|P)[0-9]{14}[0-9A-F]{8}$');

alter table public.membership_orders drop constraint membership_orders_duration_days_check;
alter table public.membership_orders add constraint membership_orders_duration_days_check
  check (duration_days is null or duration_days between 1 and 3660);

alter table public.membership_orders drop constraint membership_orders_channel_check;
alter table public.membership_orders add constraint membership_orders_channel_check
  check (channel in ('alipay', 'wechat_pay', 'redemption_code', 'manual', 'xianyu', 'taobao', 'wechat'));

alter table public.membership_orders add constraint membership_orders_fulfillment_status_check
  check (
    (order_kind = 'subscription' and fulfillment_status is null)
    or (order_kind = 'portrait' and fulfillment_status in ('pending_input', 'planning', 'generating', 'in_review', 'delivered', 'cancelled'))
  );

alter table public.membership_orders drop constraint membership_orders_shape;
alter table public.membership_orders add constraint membership_orders_shape
  check (
    case
      when order_kind = 'subscription' then
        user_id is not null
        and plan_key is not null
        and duration_days is not null
        and channel in ('alipay', 'wechat_pay', 'redemption_code', 'manual')
        and order_no ~ '^S'
        and case
          when status in ('paid', 'refunded') then paid_at is not null and period_starts_at is not null and period_ends_at > period_starts_at
          else channel in ('alipay', 'wechat_pay') and expires_at is not null and paid_at is null
        end
      else
        plan_key is null
        and duration_days is null
        and redemption_code_id is null
        and period_starts_at is null
        and period_ends_at is null
        and order_no ~ '^P'
        and (status <> 'paid' or paid_at is not null)
    end
  );

drop index public.membership_orders_one_pending_key;
create unique index membership_orders_one_pending_key
  on public.membership_orders (organization_id, user_id)
  where status = 'pending' and order_kind = 'subscription' and user_id is not null;

create index membership_orders_kind_list_idx
  on public.membership_orders (organization_id, order_kind, created_at desc);

-- RLS: subscription orders keep exact original rule; portrait orders are readable by content.view or account.manage.
drop policy membership_orders_read on public.membership_orders;
create policy membership_orders_read on public.membership_orders for select to authenticated
  using (
    (order_kind = 'subscription' and (user_id = (select auth.uid()) or (select private.has_organization_permission(organization_id, 'account.manage'))))
    or (order_kind = 'portrait' and (
      (select private.has_organization_permission(organization_id, 'content.view'))
      or (select private.has_organization_permission(organization_id, 'account.manage'))
    ))
  );

-- ── 4. Guard existing membership functions to subscription orders only ───────────────────────────────────────
create or replace function private.membership_snapshot(p_organization_id uuid, p_user_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'user_id', m.user_id, 'email', p.email, 'display_name', p.display_name, 'role', m.role, 'created_at', m.created_at,
    'is_active', coalesce(m.membership_expires_at > now(), false),
    'plan_key', o.plan_key, 'plan_name', o.plan_name, 'expires_at', m.membership_expires_at, 'server_now', now())
  from public.organization_members m
  join public.profiles p on p.user_id = m.user_id
  left join lateral (
    select x.plan_key, x.plan_name from public.membership_orders x
    where x.organization_id = m.organization_id and x.user_id = m.user_id
      and x.order_kind = 'subscription' and x.status = 'paid'
      and x.period_starts_at <= now() and x.period_ends_at > now()
    order by x.period_starts_at desc limit 1) o on true
  where m.organization_id = p_organization_id and m.user_id = p_user_id;
$$;

create or replace function private.refold_membership(p_organization_id uuid, p_user_id uuid) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare o record; v_end timestamptz; v_start timestamptz;
begin
  for o in select id, paid_at, duration_days, period_starts_at from public.membership_orders
           where organization_id = p_organization_id and user_id = p_user_id
             and order_kind = 'subscription' and status = 'paid'
           order by paid_at, created_at, id loop
    v_start := greatest(o.paid_at, coalesce(v_end, o.paid_at));
    v_end := v_start + make_interval(days => o.duration_days);
    if o.period_starts_at is distinct from v_start then
      update public.membership_orders set period_starts_at = v_start, period_ends_at = v_end, updated_at = now() where id = o.id;
    end if;
  end loop;
  update public.organization_members set membership_expires_at = v_end
  where organization_id = p_organization_id and user_id = p_user_id;
  return v_end;
end; $$;

create or replace function public.fulfill_membership_payment(
  p_order_no text, p_channel text, p_external_trade_no text, p_amount_cents integer, p_metadata jsonb default '{}'::jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare o public.membership_orders;
begin
  if nullif(btrim(p_external_trade_no), '') is null then raise exception '缺少交易单号' using errcode = '22023'; end if;
  select * into o from public.membership_orders where order_no = p_order_no and order_kind = 'subscription';
  if not found or o.channel is distinct from p_channel then raise exception '订单不存在' using errcode = 'P0002'; end if;
  if o.amount_cents is distinct from p_amount_cents then raise exception '实付金额与订单不一致' using errcode = 'MB202'; end if;
  o := private.fulfill_membership_order(o.id, p_external_trade_no, null, coalesce(p_metadata, '{}'::jsonb) || jsonb_build_object('via', 'webhook'));
  return jsonb_build_object('order_no', o.order_no, 'status', o.status);
end; $$;

create or replace function public.admin_confirm_membership_order(
  p_order_id uuid, p_external_trade_no text default null, p_note text default ''
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare o public.membership_orders; v_actor uuid;
begin
  select * into o from public.membership_orders where id = p_order_id and order_kind = 'subscription';
  if not found then raise exception '订单不存在' using errcode = 'P0002'; end if;
  v_actor := private.require_member_admin(o.organization_id);
  o := private.fulfill_membership_order(o.id, p_external_trade_no, v_actor, jsonb_build_object('via', 'manual_confirm', 'note', left(coalesce(p_note, ''), 500)));
  return jsonb_build_object('order', to_jsonb(o), 'membership', private.membership_snapshot(o.organization_id, o.user_id));
end; $$;

create or replace function public.admin_close_membership_order(p_order_id uuid, p_note text default '') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare o public.membership_orders; v_actor uuid;
begin
  select * into o from public.membership_orders where id = p_order_id and order_kind = 'subscription';
  if not found then raise exception '订单不存在' using errcode = 'P0002'; end if;
  v_actor := private.require_member_admin(o.organization_id);
  perform 1 from public.organization_members where organization_id = o.organization_id and user_id = o.user_id for update;
  select * into o from public.membership_orders where id = p_order_id for update;
  if o.status = 'pending' then
    update public.membership_orders set status = 'cancelled', closed_at = now(), updated_at = now() where id = o.id returning * into o;
    insert into public.audit_events (organization_id, actor_user_id, action, target_type, target_id, metadata)
    values (o.organization_id, v_actor, 'membership.order_cancelled', 'membership_order', o.id::text, jsonb_build_object('order_no', o.order_no, 'note', left(coalesce(p_note, ''), 500)));
  else
    o := private.refund_order(o.id, v_actor, p_note);
    perform private.refold_membership(o.organization_id, o.user_id);
  end if;
  return jsonb_build_object('order', to_jsonb(o), 'membership', private.membership_snapshot(o.organization_id, o.user_id));
end; $$;

create or replace function public.admin_revoke_membership(p_organization_id uuid, p_user_id uuid, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := private.require_member_admin(p_organization_id); x record; n integer := 0; v_due integer := 0;
begin
  if btrim(coalesce(p_note, '')) = '' then raise exception '请填写撤销原因' using errcode = '22023'; end if;
  perform 1 from public.organization_members where organization_id = p_organization_id and user_id = p_user_id for update;
  if not found then raise exception '账号不存在' using errcode = 'P0002'; end if;
  for x in select id, amount_cents from public.membership_orders
           where organization_id = p_organization_id and user_id = p_user_id
             and order_kind = 'subscription' and status = 'paid' and period_ends_at > now() for update loop
    perform private.refund_order(x.id, v_actor, p_note);
    n := n + 1; v_due := v_due + x.amount_cents;
  end loop;
  if n = 0 then raise exception '该账号没有生效中的会员' using errcode = 'MB201'; end if;
  perform private.refold_membership(p_organization_id, p_user_id);
  return jsonb_build_object('revoked_orders', n, 'refund_due_cents', v_due, 'membership', private.membership_snapshot(p_organization_id, p_user_id));
end; $$;

create or replace function public.cancel_membership_order(p_order_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := (select auth.uid()); o public.membership_orders;
begin
  select * into o from public.membership_orders where id = p_order_id and user_id = v_uid and order_kind = 'subscription';
  if not found then raise exception '订单不存在' using errcode = 'P0002'; end if;
  perform 1 from public.organization_members where organization_id = o.organization_id and user_id = o.user_id for update;
  update public.membership_orders set status = case when expires_at <= now() then 'expired' else 'cancelled' end, closed_at = now(), updated_at = now()
  where id = o.id and status = 'pending' returning * into o;
  if not found then raise exception '订单当前状态不能取消' using errcode = 'MB201'; end if;
  return jsonb_build_object('order', to_jsonb(o), 'server_now', now());
end; $$;

-- ── 5. Portrait Studio internal helpers & human RPCs ─────────────────────────────────────────────────────────
create function private.portrait_order_no() returns text language sql volatile set search_path = '' as $$
  select 'P' || to_char(now() at time zone 'Asia/Shanghai', 'YYYYMMDDHH24MISS') || upper(encode(extensions.gen_random_bytes(4), 'hex'));
$$;

create function private.require_portrait_manager(p_organization_id uuid) returns uuid
language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false)
     or p_organization_id is null
     or not (
       private.has_organization_permission(p_organization_id, 'content.manage')
       or private.has_organization_permission(p_organization_id, 'account.manage')
     ) then
    raise exception '没有写真订单管理权限' using errcode = '42501';
  end if;
  return (select auth.uid());
end; $$;
revoke all on function private.portrait_order_no() from public, anon, authenticated;
revoke all on function private.require_portrait_manager(uuid) from public, anon, authenticated;

-- Create a one-time portrait delivery order inside membership_orders (order_kind = 'portrait').
create function public.create_portrait_order(
  p_organization_id uuid,
  p_plan_name text,
  p_amount_cents integer default 0,
  p_channel text default 'xianyu',
  p_status text default 'paid',
  p_external_trade_no text default null,
  p_payload jsonb default '{}'::jsonb
) returns public.membership_orders language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := private.require_portrait_manager(p_organization_id);
  v_name text := btrim(coalesce(p_plan_name, ''));
  v_trade text := nullif(btrim(coalesce(p_external_trade_no, '')), '');
  v_payload jsonb := coalesce(p_payload, '{}'::jsonb);
  o public.membership_orders;
begin
  if char_length(v_name) not between 1 and 120 then
    raise exception '订单名称需为 1–120 字' using errcode = '22023';
  end if;
  if p_amount_cents is null or p_amount_cents not between 0 and 10000000 then
    raise exception '订单金额无效' using errcode = '22023';
  end if;
  if p_channel is null or p_channel not in ('xianyu', 'taobao', 'wechat', 'manual', 'alipay', 'wechat_pay') then
    raise exception '不支持的接单渠道' using errcode = '22023';
  end if;
  if p_status is null or p_status not in ('pending', 'paid', 'cancelled', 'refunded') then
    raise exception '支付状态无效' using errcode = '22023';
  end if;
  if jsonb_typeof(v_payload) <> 'object' then
    raise exception '订单数据必须是 JSON 对象' using errcode = '22023';
  end if;

  insert into public.membership_orders (
    organization_id, user_id, order_kind, order_no, plan_key, plan_name,
    amount_cents, duration_days, channel, status, idempotency_key,
    external_trade_no, paid_at, closed_at,
    fulfillment_status, fulfillment_payload
  ) values (
    p_organization_id, null, 'portrait', private.portrait_order_no(), null, v_name,
    p_amount_cents, null, p_channel, p_status, 'portrait:' || gen_random_uuid()::text,
    v_trade,
    case when p_status = 'paid' then now() else null end,
    case when p_status in ('cancelled', 'refunded') then now() else null end,
    case when p_status in ('cancelled', 'refunded') then 'cancelled' else 'pending_input' end,
    jsonb_build_object('created_by', v_actor) || v_payload
  )
  returning * into o;

  return o;
end; $$;

create function public.update_portrait_order(
  p_order_id uuid,
  p_plan_name text default null,
  p_amount_cents integer default null,
  p_channel text default null,
  p_status text default null,
  p_external_trade_no text default null,
  p_fulfillment_status text default null,
  p_payload jsonb default null
) returns public.membership_orders language plpgsql security definer set search_path = '' as $$
declare
  o public.membership_orders;
  v_status text;
  v_fulfillment text;
  v_payload jsonb;
begin
  select * into o from public.membership_orders where id = p_order_id and order_kind = 'portrait' for update;
  if not found then raise exception '写真订单不存在' using errcode = 'P0002'; end if;
  perform private.require_portrait_manager(o.organization_id);

  if p_plan_name is not null and char_length(btrim(p_plan_name)) not between 1 and 120 then
    raise exception '订单名称需为 1–120 字' using errcode = '22023';
  end if;
  if p_amount_cents is not null and p_amount_cents not between 0 and 10000000 then
    raise exception '订单金额无效' using errcode = '22023';
  end if;
  if p_channel is not null and p_channel not in ('xianyu', 'taobao', 'wechat', 'manual', 'alipay', 'wechat_pay') then
    raise exception '不支持的接单渠道' using errcode = '22023';
  end if;
  v_status := coalesce(p_status, o.status);
  if v_status not in ('pending', 'paid', 'cancelled', 'refunded') then
    raise exception '支付状态无效' using errcode = '22023';
  end if;
  v_fulfillment := coalesce(p_fulfillment_status, o.fulfillment_status);
  if v_fulfillment not in ('pending_input', 'planning', 'generating', 'in_review', 'delivered', 'cancelled') then
    raise exception '履约状态无效' using errcode = '22023';
  end if;
  if p_payload is not null and jsonb_typeof(p_payload) <> 'object' then
    raise exception '订单数据必须是 JSON 对象' using errcode = '22023';
  end if;
  v_payload := coalesce(p_payload, o.fulfillment_payload);

  update public.membership_orders set
    plan_name = coalesce(nullif(btrim(p_plan_name), ''), o.plan_name),
    amount_cents = coalesce(p_amount_cents, o.amount_cents),
    channel = coalesce(p_channel, o.channel),
    status = v_status,
    external_trade_no = case when p_external_trade_no is null then o.external_trade_no else nullif(btrim(p_external_trade_no), '') end,
    paid_at = case when v_status = 'paid' then coalesce(o.paid_at, now()) else o.paid_at end,
    closed_at = case when v_status in ('cancelled', 'refunded') then coalesce(o.closed_at, now()) else null end,
    fulfillment_status = v_fulfillment,
    fulfillment_payload = v_payload,
    updated_at = now()
  where id = o.id
  returning * into o;

  return o;
end; $$;

create function public.delete_portrait_order(p_order_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.membership_orders;
begin
  select * into o from public.membership_orders where id = p_order_id and order_kind = 'portrait' for update;
  if not found then raise exception '写真订单不存在' using errcode = 'P0002'; end if;
  perform private.require_portrait_manager(o.organization_id);
  if o.fulfillment_status not in ('pending_input', 'cancelled') then
    raise exception '仅待上传或已取消的写真订单可删除' using errcode = 'check_violation';
  end if;
  delete from public.membership_orders where id = o.id;
end; $$;

-- Register one portrait asset (ref_photo / frame_output / contact_sheet) in public.assets with asset_type = 'portrait_studio'.
create function public.register_portrait_asset(
  p_order_id uuid,
  p_category text,
  p_name text,
  p_cloud_url text,
  p_local_path text default null,
  p_metadata jsonb default '{}'::jsonb
) returns public.assets language plpgsql security definer set search_path = '' as $$
declare
  o public.membership_orders;
  v_actor uuid;
  a public.assets;
begin
  select * into o from public.membership_orders where id = p_order_id and order_kind = 'portrait';
  if not found then raise exception '写真订单不存在' using errcode = 'P0002'; end if;
  v_actor := private.require_portrait_manager(o.organization_id);
  if p_category is null or p_category not in ('ref_photo', 'frame_output', 'contact_sheet') then
    raise exception '写真资产分类无效' using errcode = '22023';
  end if;
  if char_length(btrim(coalesce(p_name, ''))) not between 1 and 200 then
    raise exception '资产名称无效' using errcode = '22023';
  end if;
  if nullif(btrim(coalesce(p_cloud_url, '')), '') is null then
    raise exception '缺少图片 URL' using errcode = '22023';
  end if;
  if jsonb_typeof(coalesce(p_metadata, '{}'::jsonb)) <> 'object' then
    raise exception '资产元数据必须是 JSON 对象' using errcode = '22023';
  end if;

  insert into public.assets (
    organization_id, asset_type, category, media_type, name,
    cloud_url, local_path, thumbnail_url, is_active, description, metadata,
    created_by, updated_by
  ) values (
    o.organization_id, 'portrait_studio', p_category, 'image', btrim(p_name),
    btrim(p_cloud_url), nullif(btrim(coalesce(p_local_path, '')), ''), btrim(p_cloud_url), true,
    '写真订单 ' || o.order_no,
    coalesce(p_metadata, '{}'::jsonb) || jsonb_build_object('order_id', o.id, 'order_no', o.order_no),
    v_actor, v_actor
  )
  returning * into a;

  return a;
end; $$;

-- Enqueue a local CLI portrait job ('portrait_plan' or 'portrait_generate') bound to a portrait order.
create function public.enqueue_portrait_job(
  p_order_id uuid,
  p_job_kind text,
  p_cli_key text default 'gemini',
  p_frame_indexes integer[] default null,
  p_target_node_id uuid default null
) returns public.agent_jobs language plpgsql security definer set search_path = '' as $$
declare
  o public.membership_orders;
  v_payload jsonb;
  v_key text;
  j public.agent_jobs;
begin
  select * into o from public.membership_orders where id = p_order_id and order_kind = 'portrait' for update;
  if not found then raise exception '写真订单不存在' using errcode = 'P0002'; end if;
  perform private.require_portrait_manager(o.organization_id);
  if p_job_kind is null or p_job_kind not in ('portrait_plan', 'portrait_generate') then
    raise exception '写真任务类型无效' using errcode = '22023';
  end if;
  if p_cli_key is null or p_cli_key not in ('gemini', 'codex', 'agy') then
    raise exception '不支持的本地 CLI 运行时' using errcode = '22023';
  end if;

  v_key := p_job_kind || ':' || o.id::text || ':' || gen_random_uuid()::text;
  v_payload := jsonb_strip_nulls(jsonb_build_object(
    'order_id', o.id,
    'order_no', o.order_no,
    'cli_key', p_cli_key,
    'frame_indexes', case when p_frame_indexes is not null then to_jsonb(p_frame_indexes) else null end,
    'target_node_id', p_target_node_id
  ));

  j := public.enqueue_agent_job(
    o.organization_id,
    p_job_kind,
    v_key,
    v_payload,
    'portrait_order',
    o.id::text,
    null,
    300,
    3,
    null,
    null
  );

  update public.membership_orders
  set fulfillment_status = case when p_job_kind = 'portrait_plan' then 'planning' else 'generating' end,
      updated_at = now()
  where id = o.id;

  return j;
end; $$;

-- Idempotently seed the 9 curated styles from ai-wedding-photo-skill into prompt_examples for an organization.
create function public.seed_portrait_styles(p_organization_id uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := private.require_portrait_manager(p_organization_id);
  v_inserted integer := 0;
  v_count integer := 0;
  v_item jsonb;
  v_styles jsonb := '[
    {"key":"japanese-film-natural","title":"日系胶片自然风","prompt":"35mm 日系纪实胶片婚纱照，安静亲密、抓拍感、自然光与木质老宅街巷氛围。保留人物真实五官、肤质、发型与眼镜，不做网红磨皮与过度瘦脸。","avoid":"影楼棚拍光泽、重度磨皮、奢华宫廷礼服、过度虚化、重复站姿","meta":{"mood":"quiet, intimate, unposed, warm everyday nostalgia","setting":"old streets, wooden homes, book rooms, kitchens, window light","palette":"warm cream, faded green, wood brown, restrained black","light":"soft morning or late-afternoon window light, gentle grain","wardrobe":"simple ivory dress; understated dark suit","camera_language":"35mm documentary photography, candid gestures, medium shots and environmental portraits","default_aspect_ratio":"3:4","default_frame_count":9}},
    {"key":"korean-minimal-airy","title":"韩系极简清透风","prompt":"韩系极简清透婚纱照，洁净柔和、高级杂志感，以白色影棚、轻纱窗帘、极简建筑线条与高调漫射日光营造呼吸感。通过坐地、窗边、纱幔层次与动态转身避免单调站拍。","avoid":"杂乱道具、高饱和艳色、硬闪光灯、做旧污渍、对着同一白墙重复站姿","meta":{"mood":"clean, tender, calm, polished","setting":"white studio, sheer curtains, minimal furniture, soft architectural lines","palette":"white, ivory, pale gray, soft black","light":"high-key diffused daylight with delicate shadows","wardrobe":"satin slip or clean A-line dress; black or light-gray tailored suit","camera_language":"editorial portrait, centered composition, close-up intimacy, uncluttered full-length frames","default_aspect_ratio":"3:4","default_frame_count":9}},
    {"key":"seaside-vacation-documentary","title":"海边度假纪实风","prompt":"海边度假纪实婚纱照，轻松俏皮、像一场私密海岛假期。捕捉海浪边奔跑、木屋门廊交谈、单车并肩、海风吹拂发丝与落日逆光剪影。","avoid":"正式礼堂摆拍、厚重深色西装、人工影棚光、刻板热带度假村模板","meta":{"mood":"relaxed, playful, sunlit, like a private holiday","setting":"beach, coastal cottage, bicycles, convertible, seaside road, picnic","palette":"sea blue, sun-bleached white, sand, pale stone","light":"natural coastal daylight and warm sunset backlight","wardrobe":"lightweight white dress; linen shirt and pale trousers","camera_language":"travel documentary, movement, wind in hair and fabric, imperfect candid moments","default_aspect_ratio":"3:4","default_frame_count":9}},
    {"key":"french-vintage-garden","title":"法式复古花园风","prompt":"法式复古庄园花园婚纱照，浪漫松弛且有生命力。石砌庄园、花园廊柱、铁艺茶桌与树影斑驳阳光，搭配蕾丝婚纱、花卉头饰与经典黑色礼服，透过门框与窗格构图。","avoid":"浮夸宫殿堆砌、冷蓝调滤镜、塑料感磨皮、现代霓虹元素","meta":{"mood":"romantic, cultivated, old-world, lively rather than stiff","setting":"stone manor, garden colonnade, ironwork, tea table, dappled foliage","palette":"warm stone, deep green, ivory lace, burnt orange flowers","light":"dappled sunlight, warm film response, dimensional shadows","wardrobe":"lace gown and floral headpiece; classic black tuxedo","camera_language":"French editorial with candid smiles, framed-through-doorways compositions, tactile details","default_aspect_ratio":"3:4","default_frame_count":9}},
    {"key":"sayram-lake-monet","title":"赛里木湖莫奈风","prompt":"赛里木湖莫奈油画诗意婚纱照，辽阔宁静、柔和印象派色彩与自然肌理。高山草甸、远山雪峰、湖蓝与云白交融，微风扬起头纱，保持人物清晰真实面部细节。","avoid":"把油画滤镜糊在脸上、奇幻城堡、过饱和蓝天、丢失人物五官细节","meta":{"mood":"poetic, expansive, painterly, serene","setting":"Sayram Lake, alpine meadow, distant snow mountains, open sky","palette":"lake blue, cloud white, meadow green, muted brown","light":"soft luminous daylight with a subtle painted atmosphere","wardrobe":"long lace gown and flowing veil; textured brown three-piece suit","camera_language":"fine-art wedding portrait with gentle impressionist color and visible natural texture","default_aspect_ratio":"3:4","default_frame_count":9}},
    {"key":"school-to-marriage","title":"从校服到婚姻","prompt":"从校服到婚姻时间线叙事婚纱照，真诚怀旧、故事驱动。串联校园走廊、教室自习、毕业合影、求婚瞬间到如今婚纱呼应同款姿势的时空对照。","avoid":"把成年人画成未成年幼态、低俗化校服、年龄感割裂、毫无关联的场景拼凑","meta":{"mood":"youthful, sincere, nostalgic, story-driven","setting":"school corridor, classroom, playground, campus gate, then wedding-day echo shots","palette":"clean school colors transitioning to ivory and warm gold","light":"bright natural campus light; warmer ceremonial light in later frames","wardrobe":"age-appropriate school-inspired uniforms for memory scenes; wedding attire for present-day scenes","camera_language":"paired visual motifs, timeline transitions, repeated poses and locations, documentary storytelling","default_aspect_ratio":"3:4","default_frame_count":9}},
    {"key":"road-trip-wedding","title":"公路旅行主题婚纱照","prompt":"公路旅行电影感婚纱照，自由浪漫、冒险随性。敞篷车内互动、加油站停靠、公路小店、引擎盖摊开地图、海岸线俯拍与夕阳公路剪影。","avoid":"车流中危险动作、僵硬豪车广告摆拍、无关城市地标","meta":{"mood":"free, cinematic, adventurous, affectionate","setting":"open road, vintage or modern car, gas station, motel, desert, grassland, roadside sunset","palette":"dusty blue, asphalt gray, cream, sunset amber","light":"clear daylight, dashboard light, golden-hour flare, occasional direct flash","wardrobe":"practical dress with movement; relaxed suit or shirt-and-trousers look","camera_language":"cinematic travel stills, wide landscapes, car interiors, movement and spontaneous roadside stops","default_aspect_ratio":"4:3","default_frame_count":9}},
    {"key":"pet-family-wedding","title":"有宠物家庭的婚纱照","prompt":"有宠物家庭的温馨婚纱照，松弛幽默、以家人陪伴为核心。居家沙发合影、花园遛狗、猫咪特写、互动玩耍与爪子和婚戒细节，严格保留宠物品种与毛色花纹。","avoid":"改变宠物品种或花色斑纹、不安全道具、强行束缚宠物、巨型奇幻动物","meta":{"mood":"warm, humorous, domestic, genuinely family-centered","setting":"home, garden, neighborhood walk, picnic, simple ceremony","palette":"soft neutrals adapted to the pet coat and home environment","light":"comfortable daylight with pet-safe, low-stress setups","wardrobe":"simple wedding attire that permits sitting, kneeling, walking, and play","camera_language":"eye-level pet interaction, group portraits, candid play, detail shots of paws and accessories","default_aspect_ratio":"3:4","default_frame_count":9}},
    {"key":"golden-cinematic-garden","title":"暖金电影花园风","prompt":"暖金黄金时刻电影花园婚纱照，强烈逆光轮廓光、光斑与通透发光头纱。湖畔大树剪影、花丛奔跑、草坪野餐大笑、俯拍躺卧与石阶拥抱。","avoid":"肤色发橘、暗部死黑、假 HDR、过度光晕、千篇一律摆拍","meta":{"mood":"glowing, romantic, cinematic, emotionally rich","setting":"lakeside tree, flower garden, picnic lawn, old stone terrace","palette":"amber gold, deep foliage green, ivory, soft shadow brown","light":"strong golden-hour backlight, rim light, sun flare, luminous veil","wardrobe":"airy off-shoulder or layered ivory gown; classic dark suit plus relaxed white-shirt variation","camera_language":"cinematic close-ups, silhouette wides, dreamy movement, shallow depth of field, natural laughter","default_aspect_ratio":"3:4","default_frame_count":9}}
  ]'::jsonb;
begin
  for v_item in select value from jsonb_array_elements(v_styles) loop
    insert into public.prompt_examples (
      organization_id, title, prompt_text, negative_prompt, origin_type, tags,
      status, visibility, notes, usage_type, style_key, style_meta,
      created_by, updated_by
    ) values (
      p_organization_id,
      v_item->>'title',
      v_item->>'prompt',
      v_item->>'avoid',
      'self_created',
      array['portrait-style', 'wedding', v_item->>'key'],
      'curated',
      'shared',
      '来源：ai-wedding-photo-skill（MIT）。正式展示样图建议替换为自生成九宫格。',
      'portrait_style',
      v_item->>'key',
      v_item->'meta',
      v_actor,
      v_actor
    )
    on conflict (organization_id, style_key) where style_key is not null do nothing;
    get diagnostics v_count = row_count;
    v_inserted := v_inserted + v_count;
  end loop;
  return v_inserted;
end; $$;

-- ── 6. Node RPCs for local CLI portrait worker & node Qiniu upload scope check ───────────────────────────────
create function public.node_verify_upload_scope(p_token text, p_organization_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare n public.runner_nodes := private.node_from_token(p_token);
begin
  if n.organization_id is distinct from p_organization_id then
    raise exception '节点不属于目标组织' using errcode = '42501';
  end if;
  return jsonb_build_object('ok', true, 'node_id', n.id, 'organization_id', n.organization_id);
end; $$;

create function public.node_portrait_order_context(p_token text, p_job_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  j public.agent_jobs := private.node_job(p_token, p_job_id);
  v_order_id uuid;
  o public.membership_orders;
  v_style public.prompt_examples;
  v_assets jsonb;
begin
  if j.kind not in ('portrait_plan', 'portrait_generate') then
    raise exception '任务类型不是写真任务' using errcode = 'check_violation';
  end if;
  begin
    v_order_id := (j.payload->>'order_id')::uuid;
  exception when invalid_text_representation then
    raise exception '任务缺少有效 order_id' using errcode = 'check_violation';
  end;
  select * into o from public.membership_orders
  where id = v_order_id and organization_id = j.organization_id and order_kind = 'portrait';
  if not found then raise exception '写真订单不存在' using errcode = 'P0002'; end if;

  if (o.fulfillment_payload->>'style_example_id') ~ '^[0-9]+$' then
    select * into v_style from public.prompt_examples
    where id = (o.fulfillment_payload->>'style_example_id')::bigint and organization_id = j.organization_id;
  elsif nullif(btrim(coalesce(o.fulfillment_payload->>'style_key', '')), '') is not null then
    select * into v_style from public.prompt_examples
    where style_key = o.fulfillment_payload->>'style_key' and organization_id = j.organization_id;
  end if;

  select coalesce(jsonb_agg(to_jsonb(a) order by a.id asc), '[]'::jsonb) into v_assets
  from public.assets a
  where a.organization_id = j.organization_id
    and a.asset_type = 'portrait_studio'
    and a.metadata->>'order_id' = o.id::text;

  return jsonb_build_object(
    'job', to_jsonb(j),
    'order', to_jsonb(o),
    'style', case when v_style.id is not null then to_jsonb(v_style) else null end,
    'assets', v_assets
  );
end; $$;

create function public.node_save_portrait_plan(
  p_token text,
  p_job_id uuid,
  p_lease_epoch bigint,
  p_creative_brief text,
  p_diversity_check jsonb,
  p_frames jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  j public.agent_jobs := private.node_job(p_token, p_job_id);
  v_order_id uuid := (j.payload->>'order_id')::uuid;
  o public.membership_orders;
  v_payload jsonb;
begin
  if j.lease_epoch is distinct from p_lease_epoch then
    raise exception '任务租约已失效，请重新认领' using errcode = '42501';
  end if;
  if jsonb_typeof(coalesce(p_frames, '[]'::jsonb)) <> 'array' then
    raise exception 'frames 必须是 JSON 数组' using errcode = '22023';
  end if;
  select * into o from public.membership_orders
  where id = v_order_id and organization_id = j.organization_id and order_kind = 'portrait' for update;
  if not found then raise exception '写真订单不存在' using errcode = 'P0002'; end if;

  v_payload := o.fulfillment_payload
    || jsonb_build_object(
      'creative_brief', left(coalesce(p_creative_brief, ''), 4000),
      'diversity_check', coalesce(p_diversity_check, '{}'::jsonb),
      'frames', p_frames,
      'planned_at', now()
    );

  update public.membership_orders
  set fulfillment_payload = v_payload,
      fulfillment_status = 'in_review',
      updated_at = now()
  where id = o.id
  returning * into o;

  return to_jsonb(o);
end; $$;

create function public.node_save_portrait_output(
  p_token text,
  p_job_id uuid,
  p_lease_epoch bigint,
  p_category text,
  p_frame_index integer,
  p_name text,
  p_cloud_url text,
  p_local_path text default null,
  p_metadata jsonb default '{}'::jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  j public.agent_jobs := private.node_job(p_token, p_job_id);
  v_order_id uuid := (j.payload->>'order_id')::uuid;
  v_actor uuid;
  o public.membership_orders;
  a public.assets;
  v_frames jsonb;
  v_new_frames jsonb := '[]'::jsonb;
  v_frame jsonb;
  v_entry jsonb;
  v_matched boolean := false;
begin
  if j.lease_epoch is distinct from p_lease_epoch then
    raise exception '任务租约已失效，请重新认领' using errcode = '42501';
  end if;
  if p_category is null or p_category not in ('frame_output', 'contact_sheet') then
    raise exception '节点只能写入成片或九宫格资产' using errcode = '22023';
  end if;
  select * into o from public.membership_orders
  where id = v_order_id and organization_id = j.organization_id and order_kind = 'portrait' for update;
  if not found then raise exception '写真订单不存在' using errcode = 'P0002'; end if;

  v_actor := j.created_by;
  if v_actor is null then
    select user_id into v_actor from public.organization_members
    where organization_id = j.organization_id and role in ('owner', 'admin')
    order by created_at asc limit 1;
  end if;

  insert into public.assets (
    organization_id, asset_type, category, media_type, name,
    cloud_url, local_path, thumbnail_url, is_active, description, metadata,
    created_by, updated_by
  ) values (
    o.organization_id, 'portrait_studio', p_category, 'image', left(btrim(coalesce(p_name, o.order_no)), 200),
    btrim(p_cloud_url), nullif(btrim(coalesce(p_local_path, '')), ''), btrim(p_cloud_url), true,
    '写真订单 ' || o.order_no,
    coalesce(p_metadata, '{}'::jsonb) || jsonb_build_object(
      'order_id', o.id, 'order_no', o.order_no, 'frame_index', p_frame_index, 'job_id', j.id
    ),
    v_actor, v_actor
  )
  returning * into a;

  v_entry := jsonb_build_object(
    'asset_id', a.id,
    'url', a.cloud_url,
    'local_path', a.local_path,
    'qiniu_key', coalesce(p_metadata->>'qiniu_key', ''),
    'source', coalesce(p_metadata->>'source', 'cli'),
    'cli_key', coalesce(p_metadata->>'cli_key', j.payload->>'cli_key'),
    'created_at', a.created_at
  );

  if p_category = 'contact_sheet' then
    update public.membership_orders
    set fulfillment_payload = o.fulfillment_payload || jsonb_build_object('contact_sheet', v_entry),
        fulfillment_status = case when o.fulfillment_status = 'delivered' then 'delivered' else 'in_review' end,
        updated_at = now()
    where id = o.id
    returning * into o;
  else
    v_frames := coalesce(o.fulfillment_payload->'frames', '[]'::jsonb);
    for v_frame in select value from jsonb_array_elements(v_frames) loop
      if (v_frame->>'index')::integer = p_frame_index then
        v_matched := true;
        v_frame := v_frame || jsonb_build_object(
          'status', 'succeeded',
          'outputs', coalesce(v_frame->'outputs', '[]'::jsonb) || jsonb_build_array(v_entry),
          'selected_asset_id', coalesce((v_frame->>'selected_asset_id')::bigint, a.id)
        );
      end if;
      v_new_frames := v_new_frames || jsonb_build_array(v_frame);
    end loop;
    if not v_matched then
      v_new_frames := v_new_frames || jsonb_build_array(jsonb_build_object(
        'index', coalesce(p_frame_index, jsonb_array_length(v_new_frames) + 1),
        'status', 'succeeded',
        'outputs', jsonb_build_array(v_entry),
        'selected_asset_id', a.id
      ));
    end if;

    update public.membership_orders
    set fulfillment_payload = o.fulfillment_payload || jsonb_build_object('frames', v_new_frames),
        fulfillment_status = case when o.fulfillment_status = 'delivered' then 'delivered' else 'in_review' end,
        updated_at = now()
    where id = o.id
    returning * into o;
  end if;

  return jsonb_build_object('asset', to_jsonb(a), 'order', to_jsonb(o));
end; $$;

-- Grants for new RPCs
revoke all on function public.create_portrait_order(uuid, text, integer, text, text, text, jsonb) from public, anon;
revoke all on function public.update_portrait_order(uuid, text, integer, text, text, text, text, jsonb) from public, anon;
revoke all on function public.delete_portrait_order(uuid) from public, anon;
revoke all on function public.register_portrait_asset(uuid, text, text, text, text, jsonb) from public, anon;
revoke all on function public.enqueue_portrait_job(uuid, text, text, integer[], uuid) from public, anon;
revoke all on function public.seed_portrait_styles(uuid) from public, anon;
grant execute on function public.create_portrait_order(uuid, text, integer, text, text, text, jsonb) to authenticated;
grant execute on function public.update_portrait_order(uuid, text, integer, text, text, text, text, jsonb) to authenticated;
grant execute on function public.delete_portrait_order(uuid) to authenticated;
grant execute on function public.register_portrait_asset(uuid, text, text, text, text, jsonb) to authenticated;
grant execute on function public.enqueue_portrait_job(uuid, text, text, integer[], uuid) to authenticated;
grant execute on function public.seed_portrait_styles(uuid) to authenticated;

-- Node RPCs follow DB-D16: anon + authenticated may call, token verified inside each RPC.
revoke all on function public.node_verify_upload_scope(text, uuid) from public;
revoke all on function public.node_portrait_order_context(text, uuid) from public;
revoke all on function public.node_save_portrait_plan(text, uuid, bigint, text, jsonb, jsonb) from public;
revoke all on function public.node_save_portrait_output(text, uuid, bigint, text, integer, text, text, text, jsonb) from public;
grant execute on function public.node_verify_upload_scope(text, uuid) to anon, authenticated;
grant execute on function public.node_portrait_order_context(text, uuid) to anon, authenticated;
grant execute on function public.node_save_portrait_plan(text, uuid, bigint, text, jsonb, jsonb) to anon, authenticated;
grant execute on function public.node_save_portrait_output(text, uuid, bigint, text, integer, text, text, text, jsonb) to anon, authenticated;
