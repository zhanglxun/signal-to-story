-- Reader accounts, configurable membership plans, orders and redemption codes for sense-site.
--   * One account system: a reader is a profiles row plus an organization_members row with role 'reader'.
--     That role holds only 'site.read' and does not count as back-office membership (see section 1).
--   * Plans are data: any number of plan keys, a free tier or paid tiers, edited by the owner through RPCs.
--   * One pipeline: every channel (alipay / wechat_pay / redemption_code / manual) produces one membership_orders
--     row, and only private.fulfill_membership_order turns it into membership time.
--   * Paid orders are the ledger. organization_members.membership_expires_at is a cache written only by
--     private.refold_membership in the same transaction. Expiry is natural: compare with now(), no cron.
--   * No client role can write these tables; all writes go through the RPCs below.
--   * Lock order everywhere: organization_members row -> membership_orders row -> membership_redemption_codes row.
--   * Back office permission: account.manage (owner, admin). Plans: organization.manage (owner).

-- 1. Accounts: the reader role, membership cache columns, and isolation --------------------------------------
insert into public.organization_roles
  (organization_id, role_key, name, description, permissions, assignment_permission, is_system, is_assignable, sort_order)
select o.id, 'reader', '读者', '读者站注册账号，仅可管理个人资料、订单与会员权益，无任何管理后台访问权限。',
  array['site.read']::text[], 'account.manage', true, false, 50::smallint
from public.organizations o
on conflict (organization_id, role_key) do update
set name = excluded.name, description = excluded.description, permissions = excluded.permissions,
    assignment_permission = excluded.assignment_permission, is_system = excluded.is_system,
    is_assignable = excluded.is_assignable, sort_order = excluded.sort_order, updated_at = now();

alter table public.organization_members
  add column membership_expires_at timestamptz,
  add column last_seen_at timestamptz;
create index organization_members_membership_expiry_idx
  on public.organization_members (organization_id, membership_expires_at) where membership_expires_at is not null;

-- "Member" means back office: a reader must not see the organization or its roles.
create or replace function private.is_organization_member(target_organization_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select (select auth.uid()) is not null
    and exists (
      select 1 from public.organization_members membership
      where membership.organization_id = target_organization_id
        and membership.user_id = (select auth.uid())
        and membership.role <> 'reader'
    );
$$;

-- Colleagues see each other; only account.manage sees readers; a reader sees only their own profile.
create or replace function private.can_view_profile(target_user_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select target_user_id = (select auth.uid())
    or exists (
      select 1
      from public.organization_members viewer
      join public.organization_members target on target.organization_id = viewer.organization_id
      where viewer.user_id = (select auth.uid())
        and target.user_id = target_user_id
        and ((viewer.role <> 'reader' and target.role <> 'reader')
          or private.has_organization_permission(viewer.organization_id, 'account.manage'))
    );
$$;

drop policy if exists organization_members_select_member on public.organization_members;
create policy organization_members_select_member on public.organization_members for select to authenticated
  using (
    user_id = (select auth.uid())
    or (role <> 'reader' and (select private.is_organization_member(organization_id)))
    or (select private.has_organization_permission(organization_id, 'account.manage'))
  );

-- 2. Tables -------------------------------------------------------------------------------------------------
create table public.membership_plans (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  plan_key text not null check (plan_key ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' and char_length(plan_key) between 1 and 40),
  name text not null check (char_length(btrim(name)) between 1 and 40),
  tagline text not null default '' check (char_length(tagline) <= 160),
  badge text not null default '' check (char_length(badge) <= 40),
  amount_cents integer not null check (amount_cents between 0 and 10000000),
  duration_days integer check (duration_days is null or duration_days between 1 and 3660),
  billing_label text not null default '' check (char_length(billing_label) <= 30),
  benefits jsonb not null default '[]'::jsonb check (jsonb_typeof(benefits) = 'array' and pg_column_size(benefits) <= 8192),
  entitlements jsonb not null default '{}'::jsonb check (jsonb_typeof(entitlements) = 'object' and pg_column_size(entitlements) <= 4096),
  sort_order integer not null default 100 check (sort_order between 0 and 9999),
  is_highlighted boolean not null default false,
  is_active boolean not null default true,
  updated_at timestamptz not null default now(),
  primary key (organization_id, plan_key),
  constraint membership_plans_paid_duration check (amount_cents = 0 or duration_days is not null)
);
insert into public.membership_plans
  (organization_id, plan_key, name, tagline, badge, amount_cents, duration_days, billing_label, sort_order, is_highlighted, benefits, entitlements)
select o.id, p.plan_key, p.name, p.tagline, p.badge, p.amount_cents, p.duration_days, p.billing_label, p.sort_order, p.is_highlighted, p.benefits, p.entitlements
from public.organizations o
cross join (values
  ('free', '免费读者', '注册即享读者账号与全站公开内容', '基础方案', 0, null::integer, '/ 永久', 10, false,
   '["阅读全部公开 AI 日报、周报与行业解读","浏览开源项目、基础教程与公开案例","使用基础提示词模板与本地收藏书架","问星火 AI 问答（筹备中：免费每日 3 次）"]'::jsonb,
   '{"renewal_note":"无需付费，注册即可使用","ask_daily_limit":"3 次 / 天（筹备中）","member_articles":"公开摘要","deep_practice":"基础档案","skills_templates":"公开版本","course_access":"免费试看"}'::jsonb),
  ('monthly', '星火月度会员', '按月灵活支持星火工厂，抢先体验规划中的会员权益', '', 2900, 30, '/ 月', 20, false,
   '["包含免费读者全部权益","会员专属深度解读与工程复盘长文（筹备中）","AI 编程 / 开源项目 / 工具深度实测（规划中）","进阶 Skills 与可复用提示词模板（规划中）","问星火 AI 问答（筹备中：会员每日 30 次）"]'::jsonb,
   '{"renewal_note":"手动续费，不自动扣款","ask_daily_limit":"30 次 / 天（筹备中）","member_articles":"全文阅读（筹备中）","deep_practice":"含实测与踩坑（筹备中）","skills_templates":"含进阶模板（筹备中）","course_access":"部分单购折扣（规划）"}'::jsonb),
  ('annual', '星火年度会员', '完整年度陪伴，锁定全年更新与规划中的课程权益', '推荐 · 省 ¥79', 26900, 365, '/ 年', 30, true,
   '["包含月度会员全部权益","一次开通全年有效，免去逐月续费","精选入门教程课程随会员期开放（规划中）","系统实战课程专属折扣（规划中）","年度建设日志与内部工作流复盘合集（规划中）","读者选题投票与优先答疑通道（筹备中）"]'::jsonb,
   '{"renewal_note":"手动续费，不自动扣款","equivalent_monthly":"折合 ¥22.4 / 月","ask_daily_limit":"30 次 / 天（筹备中）","member_articles":"全文阅读（筹备中）","deep_practice":"含实测与踩坑（筹备中）","skills_templates":"含进阶模板与合集（筹备中）","course_access":"精选入门课 + 折扣（规划）"}'::jsonb)
) p(plan_key, name, tagline, badge, amount_cents, duration_days, billing_label, sort_order, is_highlighted, benefits, entitlements);

create table public.membership_redemption_codes (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  code text not null check (code ~ '^[0-9A-HJKMNP-TV-Z]{16}$'),
  batch_id uuid not null,
  batch_name text not null check (char_length(btrim(batch_name)) between 1 and 60),
  plan_key text not null,
  duration_days integer not null check (duration_days between 1 and 3660),
  max_redemptions integer not null default 1 check (max_redemptions between 1 and 10000),
  redeemed_count integer not null default 0,
  starts_at timestamptz not null default now(),
  expires_at timestamptz,
  disabled_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, code),
  foreign key (organization_id, plan_key) references public.membership_plans (organization_id, plan_key) on delete restrict,
  constraint membership_redemption_codes_uses check (redeemed_count between 0 and max_redemptions),
  constraint membership_redemption_codes_window check (expires_at is null or expires_at > starts_at)
);
create index membership_redemption_codes_list_idx on public.membership_redemption_codes (organization_id, created_at desc);
create index membership_redemption_codes_batch_idx on public.membership_redemption_codes (organization_id, batch_id);
create index membership_redemption_codes_plan_idx on public.membership_redemption_codes (organization_id, plan_key);
create index membership_redemption_codes_created_by_idx on public.membership_redemption_codes (created_by) where created_by is not null;

create table public.membership_orders (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  user_id uuid not null,
  order_no text not null unique check (order_no ~ '^S[0-9]{14}[0-9A-F]{8}$'),
  plan_key text not null,
  plan_name text not null,
  amount_cents integer not null check (amount_cents >= 0),
  duration_days integer not null check (duration_days between 1 and 3660),
  channel text not null check (channel in ('alipay', 'wechat_pay', 'redemption_code', 'manual')),
  status text not null check (status in ('pending', 'paid', 'expired', 'cancelled', 'refunded')),
  idempotency_key text not null check (char_length(idempotency_key) between 8 and 200),
  external_trade_no text check (char_length(external_trade_no) between 1 and 128),
  redemption_code_id uuid,
  expires_at timestamptz,
  paid_at timestamptz,
  period_starts_at timestamptz,
  period_ends_at timestamptz,
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, idempotency_key),
  foreign key (organization_id, user_id) references public.organization_members (organization_id, user_id) on delete restrict,
  foreign key (user_id) references public.profiles (user_id) on delete restrict, -- lets PostgREST embed the buyer's profile
  foreign key (organization_id, plan_key) references public.membership_plans (organization_id, plan_key) on delete restrict,
  foreign key (organization_id, redemption_code_id) references public.membership_redemption_codes (organization_id, id) on delete restrict,
  constraint membership_orders_code_channel check ((channel = 'redemption_code') = (redemption_code_id is not null)),
  constraint membership_orders_shape check (case
    when status in ('paid', 'refunded') then paid_at is not null and period_starts_at is not null and period_ends_at > period_starts_at
    else channel in ('alipay', 'wechat_pay') and expires_at is not null and paid_at is null end)
);
create unique index membership_orders_trade_no_key on public.membership_orders (channel, external_trade_no) where external_trade_no is not null;
create unique index membership_orders_one_pending_key on public.membership_orders (organization_id, user_id) where status = 'pending';
create index membership_orders_list_idx on public.membership_orders (organization_id, created_at desc);
create index membership_orders_reader_idx on public.membership_orders (organization_id, user_id, created_at desc);
create index membership_orders_user_idx on public.membership_orders (user_id);
create index membership_orders_code_idx on public.membership_orders (organization_id, redemption_code_id) where redemption_code_id is not null;
create index membership_orders_plan_idx on public.membership_orders (organization_id, plan_key);

-- 3. RLS and grants: read only ------------------------------------------------------------------------------
alter table public.membership_plans enable row level security;
alter table public.membership_redemption_codes enable row level security;
alter table public.membership_orders enable row level security;
revoke all on public.membership_plans, public.membership_redemption_codes, public.membership_orders
  from public, anon, authenticated, service_role;
grant select on public.membership_plans to anon, authenticated;
grant select on public.membership_redemption_codes, public.membership_orders to authenticated;
create policy membership_plans_read_public on public.membership_plans for select to anon using (is_active);
create policy membership_plans_read on public.membership_plans for select to authenticated
  using (is_active or (select private.has_organization_permission(organization_id, 'account.manage')));
create policy membership_orders_read on public.membership_orders for select to authenticated
  using (user_id = (select auth.uid()) or (select private.has_organization_permission(organization_id, 'account.manage')));
create policy membership_redemption_codes_read on public.membership_redemption_codes for select to authenticated
  using ((select private.has_organization_permission(organization_id, 'account.manage')));

-- 4. Internal functions -------------------------------------------------------------------------------------
create function private.membership_order_no() returns text language sql volatile set search_path = '' as $$
  select 'S' || to_char(now() at time zone 'Asia/Shanghai', 'YYYYMMDDHH24MISS') || upper(encode(extensions.gen_random_bytes(4), 'hex'));
$$;

create function private.require_member_admin(p_organization_id uuid, p_permission text default 'account.manage') returns uuid
language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false)
     or p_organization_id is null or not private.has_organization_permission(p_organization_id, p_permission) then
    raise exception '没有会员管理权限' using errcode = '42501';
  end if;
  return (select auth.uid());
end; $$;

-- Create or touch the caller's account in this organization and lock the membership row.
-- An existing back-office membership keeps its role; only a newcomer becomes a 'reader'.
create function private.lock_own_reader(p_organization_id uuid, p_display_name text default null) returns public.organization_members
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := (select auth.uid()); v_email text; v_name text := nullif(btrim(p_display_name), '');
  v_profile public.profiles; m public.organization_members;
begin
  if v_uid is null or coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) then
    raise exception '请先登录读者账号' using errcode = '42501';
  end if;
  if char_length(v_name) > 40 then raise exception '昵称长度需在 1 到 40 个字符之间' using errcode = '22023'; end if;
  select lower(btrim(u.email)) into v_email from auth.users u where u.id = v_uid and u.email_confirmed_at is not null;
  if v_email is null then raise exception '请先完成邮箱验证' using errcode = '42501'; end if;
  if not exists (select 1 from public.organizations o where o.id = p_organization_id) then
    raise exception '站点不存在' using errcode = 'P0002';
  end if;
  insert into public.profiles (user_id, email, display_name)
  values (v_uid, v_email, coalesce(v_name, left(split_part(v_email, '@', 1), 40)))
  on conflict (user_id) do nothing;
  select * into v_profile from public.profiles where user_id = v_uid;
  if v_profile.status <> 'active' then raise exception '账号已被停用' using errcode = '42501'; end if;
  if v_profile.email <> v_email or (v_name is not null and v_name <> v_profile.display_name) then
    update public.profiles set email = v_email, display_name = coalesce(v_name, display_name) where user_id = v_uid;
  end if;
  insert into public.organization_members (organization_id, user_id, role, last_seen_at)
  values (p_organization_id, v_uid, 'reader', now())
  on conflict (organization_id, user_id) do nothing;
  select * into m from public.organization_members where organization_id = p_organization_id and user_id = v_uid for update;
  if m.last_seen_at is null or m.last_seen_at < now() - interval '10 minutes' then
    update public.organization_members set last_seen_at = now()
    where organization_id = m.organization_id and user_id = m.user_id returning * into m;
  end if;
  return m;
end; $$;

create function private.membership_snapshot(p_organization_id uuid, p_user_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'user_id', m.user_id, 'email', p.email, 'display_name', p.display_name, 'role', m.role, 'created_at', m.created_at,
    'is_active', coalesce(m.membership_expires_at > now(), false),
    'plan_key', o.plan_key, 'plan_name', o.plan_name, 'expires_at', m.membership_expires_at, 'server_now', now())
  from public.organization_members m
  join public.profiles p on p.user_id = m.user_id
  left join lateral (
    select x.plan_key, x.plan_name from public.membership_orders x
    where x.organization_id = m.organization_id and x.user_id = m.user_id and x.status = 'paid'
      and x.period_starts_at <= now() and x.period_ends_at > now()
    order by x.period_starts_at desc limit 1) o on true
  where m.organization_id = p_organization_id and m.user_id = p_user_id;
$$;

-- Replay paid orders in payment order: start = greatest(paid_at, previous end). The caller holds the member row lock.
create function private.refold_membership(p_organization_id uuid, p_user_id uuid) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare o record; v_end timestamptz; v_start timestamptz;
begin
  for o in select id, paid_at, duration_days, period_starts_at from public.membership_orders
           where organization_id = p_organization_id and user_id = p_user_id and status = 'paid' order by paid_at, created_at, id loop
    v_start := greatest(o.paid_at, coalesce(v_end, o.paid_at));
    v_end := v_start + make_interval(days => o.duration_days);
    if o.period_starts_at is distinct from v_start then
      update public.membership_orders set period_starts_at = v_start, period_ends_at = v_end, updated_at = now() where id = o.id;
    end if;
  end loop;
  update public.organization_members set membership_expires_at = v_end where organization_id = p_organization_id and user_id = p_user_id;
  return v_end;
end; $$;

-- The only way membership time is granted. Idempotent for an already paid order with the same trade number.
-- Late payments are honoured: expired / cancelled orders can still become paid.
create function private.fulfill_membership_order(p_order_id uuid, p_external_trade_no text, p_actor uuid, p_metadata jsonb default '{}'::jsonb)
returns public.membership_orders language plpgsql security definer set search_path = '' as $$
declare o public.membership_orders; v_trade text := nullif(btrim(p_external_trade_no), ''); v_expires timestamptz;
begin
  select * into o from public.membership_orders where id = p_order_id;
  if not found then raise exception '订单不存在' using errcode = 'P0002'; end if;
  perform 1 from public.organization_members where organization_id = o.organization_id and user_id = o.user_id for update;
  select * into o from public.membership_orders where id = p_order_id for update;
  -- Repeated notice or double click. A refunded order still acknowledges its own notice, but grants nothing.
  if o.status in ('paid', 'refunded') and v_trade is not null and o.external_trade_no = v_trade then return o; end if;
  if o.status = 'paid' and v_trade is null then return o; end if;
  if v_trade is not null and exists (select 1 from public.membership_orders x
      where x.channel = o.channel and x.external_trade_no = v_trade and x.id <> o.id) then
    raise exception '该交易单号已用于其他订单' using errcode = 'MB203';
  end if;
  if o.status = 'paid' and o.external_trade_no is null then -- confirmed by hand first, the provider's notice arrives later
    update public.membership_orders set external_trade_no = v_trade, updated_at = now() where id = o.id returning * into o;
    return o;
  end if;
  if o.status not in ('pending', 'expired', 'cancelled') then
    raise exception '订单当前状态不能确认收款' using errcode = 'MB201';
  end if;
  select m.membership_expires_at into v_expires from public.organization_members m where m.organization_id = o.organization_id and m.user_id = o.user_id;
  update public.membership_orders set status = 'paid', paid_at = now(), external_trade_no = v_trade, closed_at = null, updated_at = now(),
    period_starts_at = greatest(now(), coalesce(v_expires, now())),
    period_ends_at = greatest(now(), coalesce(v_expires, now())) + make_interval(days => duration_days)
  where id = o.id;
  perform private.refold_membership(o.organization_id, o.user_id);
  select * into o from public.membership_orders where id = p_order_id;
  insert into public.audit_events (organization_id, actor_user_id, action, target_type, target_id, metadata)
  values (o.organization_id, p_actor, 'membership.order_paid', 'membership_order', o.id::text,
    p_metadata || jsonb_build_object('order_no', o.order_no, 'channel', o.channel, 'amount_cents', o.amount_cents, 'user_id', o.user_id));
  return o;
end; $$;

-- Redemption codes and manual grants: insert an order that is paid at birth, then refold.
create function private.insert_paid_order(p_reader public.organization_members, p_plan public.membership_plans, p_days integer, p_amount_cents integer,
  p_channel text, p_key text, p_code_id uuid, p_actor uuid, p_metadata jsonb)
returns public.membership_orders language plpgsql security definer set search_path = '' as $$
declare o public.membership_orders; v_start timestamptz := greatest(now(), coalesce(p_reader.membership_expires_at, now()));
begin
  insert into public.membership_orders (organization_id, user_id, order_no, plan_key, plan_name, amount_cents, duration_days, channel, status,
    idempotency_key, redemption_code_id, paid_at, period_starts_at, period_ends_at)
  values (p_reader.organization_id, p_reader.user_id, private.membership_order_no(), p_plan.plan_key, p_plan.name, p_amount_cents, p_days, p_channel, 'paid',
    p_key, p_code_id, now(), v_start, v_start + make_interval(days => p_days))
  returning * into o;
  perform private.refold_membership(o.organization_id, o.user_id);
  insert into public.audit_events (organization_id, actor_user_id, action, target_type, target_id, metadata)
  values (o.organization_id, p_actor, 'membership.order_paid', 'membership_order', o.id::text,
    p_metadata || jsonb_build_object('order_no', o.order_no, 'channel', o.channel, 'amount_cents', o.amount_cents, 'user_id', o.user_id));
  select * into o from public.membership_orders where id = o.id;
  return o;
end; $$;

create function private.refund_order(p_order_id uuid, p_actor uuid, p_note text) returns public.membership_orders
language plpgsql security definer set search_path = '' as $$
declare o public.membership_orders;
begin
  update public.membership_orders set status = 'refunded', closed_at = now(), updated_at = now() where id = p_order_id and status = 'paid' returning * into o;
  if not found then raise exception '只有已生效的订单可以撤销' using errcode = 'MB201'; end if;
  insert into public.audit_events (organization_id, actor_user_id, action, target_type, target_id, metadata)
  values (o.organization_id, p_actor, 'membership.order_refunded', 'membership_order', o.id::text,
    jsonb_build_object('order_no', o.order_no, 'channel', o.channel, 'amount_cents', o.amount_cents, 'user_id', o.user_id, 'note', left(coalesce(p_note, ''), 500)));
  return o;
end; $$;

-- 5. Reader RPCs --------------------------------------------------------------------------------------------
create function public.ensure_reader_account(p_organization_id uuid, p_display_name text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.organization_members := private.lock_own_reader(p_organization_id, p_display_name);
begin
  return private.membership_snapshot(r.organization_id, r.user_id);
end; $$;

create function public.create_membership_order(p_organization_id uuid, p_plan_key text, p_channel text, p_idempotency_key text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.organization_members := private.lock_own_reader(p_organization_id); p public.membership_plans; o public.membership_orders; v_key text;
begin
  if p_channel is null or p_channel not in ('alipay', 'wechat_pay') then raise exception '不支持的支付方式' using errcode = '22023'; end if;
  if p_idempotency_key is null or char_length(p_idempotency_key) not between 8 and 100 then raise exception '幂等键无效' using errcode = '22023'; end if;
  v_key := 'web:' || r.user_id || ':' || p_idempotency_key;
  select * into o from public.membership_orders where organization_id = r.organization_id and idempotency_key = v_key;
  if found then return jsonb_build_object('order', to_jsonb(o), 'server_now', now()); end if;
  select * into p from public.membership_plans where organization_id = r.organization_id and plan_key = p_plan_key
    and is_active and amount_cents > 0 and duration_days is not null;
  if not found then raise exception '该套餐暂不可购买' using errcode = 'MB002'; end if;
  -- Same plan, channel and price still payable: reuse it. Otherwise close the previous pending order first.
  select * into o from public.membership_orders where organization_id = r.organization_id and user_id = r.user_id and status = 'pending' for update;
  if found then
    if o.expires_at > now() and o.plan_key = p.plan_key and o.channel = p_channel and o.amount_cents = p.amount_cents and o.duration_days = p.duration_days then
      return jsonb_build_object('order', to_jsonb(o), 'server_now', now());
    end if;
    update public.membership_orders set status = case when expires_at <= now() then 'expired' else 'cancelled' end, closed_at = now(), updated_at = now() where id = o.id;
  end if;
  if (select count(*) from public.membership_orders where organization_id = r.organization_id and user_id = r.user_id
      and channel in ('alipay', 'wechat_pay') and status <> 'paid' and created_at > now() - interval '24 hours') >= 20 then
    raise exception '今天创建的订单过多，请明天再试或联系主理人' using errcode = 'MB204';
  end if;
  insert into public.membership_orders (organization_id, user_id, order_no, plan_key, plan_name, amount_cents, duration_days, channel, status, idempotency_key, expires_at)
  values (r.organization_id, r.user_id, private.membership_order_no(), p.plan_key, p.name, p.amount_cents, p.duration_days, p_channel, 'pending', v_key, now() + interval '15 minutes')
  returning * into o;
  return jsonb_build_object('order', to_jsonb(o), 'server_now', now());
end; $$;

create function public.cancel_membership_order(p_order_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := (select auth.uid()); o public.membership_orders;
begin
  select * into o from public.membership_orders where id = p_order_id and user_id = v_uid;
  if not found then raise exception '订单不存在' using errcode = 'P0002'; end if;
  perform 1 from public.organization_members where organization_id = o.organization_id and user_id = o.user_id for update;
  update public.membership_orders set status = case when expires_at <= now() then 'expired' else 'cancelled' end, closed_at = now(), updated_at = now()
  where id = o.id and status = 'pending' returning * into o;
  if not found then raise exception '订单当前状态不能取消' using errcode = 'MB201'; end if;
  return jsonb_build_object('order', to_jsonb(o), 'server_now', now());
end; $$;

create function public.redeem_membership_code(p_organization_id uuid, p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r public.organization_members := private.lock_own_reader(p_organization_id);
  v_code text := translate(upper(regexp_replace(coalesce(p_code, ''), '[^0-9A-Za-z]', '', 'g')), 'OIL', '011');
  c public.membership_redemption_codes; p public.membership_plans; o public.membership_orders; v_key text;
begin
  select * into c from public.membership_redemption_codes where organization_id = r.organization_id and code = v_code for update;
  if not found then raise exception '激活码无效，请核对后重试' using errcode = 'MB101'; end if;
  v_key := 'code:' || c.id || ':' || r.user_id;
  if exists (select 1 from public.membership_orders where organization_id = r.organization_id and idempotency_key = v_key) then
    raise exception '你已使用过这个激活码' using errcode = 'MB105';
  end if;
  if c.disabled_at is not null then raise exception '该激活码已停用' using errcode = 'MB102'; end if;
  if c.starts_at > now() then raise exception '该激活码尚未生效' using errcode = 'MB103'; end if;
  if c.expires_at <= now() then raise exception '该激活码已过期' using errcode = 'MB103'; end if;
  if c.redeemed_count >= c.max_redemptions then raise exception '该激活码已被使用' using errcode = 'MB104'; end if;
  update public.membership_redemption_codes set redeemed_count = redeemed_count + 1 where id = c.id;
  select * into p from public.membership_plans where organization_id = c.organization_id and plan_key = c.plan_key;
  o := private.insert_paid_order(r, p, c.duration_days, 0, 'redemption_code', v_key, c.id, r.user_id, jsonb_build_object('batch_id', c.batch_id));
  return jsonb_build_object('order', to_jsonb(o), 'membership', private.membership_snapshot(r.organization_id, r.user_id));
end; $$;

-- 6. Payment callback entry (Edge Function payment-webhook, service_role only) ------------------------------
create function public.fulfill_membership_payment(p_order_no text, p_channel text, p_external_trade_no text, p_amount_cents integer, p_metadata jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare o public.membership_orders;
begin
  if nullif(btrim(p_external_trade_no), '') is null then raise exception '缺少交易单号' using errcode = '22023'; end if;
  select * into o from public.membership_orders where order_no = p_order_no;
  if not found or o.channel is distinct from p_channel then raise exception '订单不存在' using errcode = 'P0002'; end if;
  if o.amount_cents is distinct from p_amount_cents then raise exception '实付金额与订单不一致' using errcode = 'MB202'; end if;
  o := private.fulfill_membership_order(o.id, p_external_trade_no, null, coalesce(p_metadata, '{}'::jsonb) || jsonb_build_object('via', 'webhook'));
  return jsonb_build_object('order_no', o.order_no, 'status', o.status);
end; $$;

-- 7. Back office RPCs ---------------------------------------------------------------------------------------
create function public.admin_grant_membership(p_organization_id uuid, p_user_id uuid, p_plan_key text, p_days integer, p_idempotency_key text,
  p_amount_cents integer default 0, p_note text default '') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := private.require_member_admin(p_organization_id); r public.organization_members; p public.membership_plans; o public.membership_orders; v_key text;
begin
  if p_days is null or p_days not between 1 and 3660 then raise exception '天数需在 1 到 3660 之间' using errcode = '22023'; end if;
  if p_amount_cents is null or p_amount_cents not between 0 and 10000000 then raise exception '实收金额无效' using errcode = '22023'; end if;
  if p_idempotency_key is null or char_length(p_idempotency_key) not between 8 and 100 then raise exception '幂等键无效' using errcode = '22023'; end if;
  v_key := 'manual:' || p_idempotency_key;
  select * into r from public.organization_members where organization_id = p_organization_id and user_id = p_user_id for update;
  if not found then raise exception '账号不存在' using errcode = 'P0002'; end if;
  select * into p from public.membership_plans where organization_id = p_organization_id and plan_key = p_plan_key;
  if not found then raise exception '套餐不存在' using errcode = 'MB002'; end if;
  if p.amount_cents = 0 and p.duration_days is null then
    raise exception '免费基础档无需手动开通，请选择付费会员档位' using errcode = 'MB002';
  end if;
  select * into o from public.membership_orders where organization_id = p_organization_id and idempotency_key = v_key;
  if not found then
    o := private.insert_paid_order(r, p, p_days, p_amount_cents, 'manual', v_key, null, v_actor, jsonb_build_object('note', left(coalesce(p_note, ''), 500)));
  end if;
  return jsonb_build_object('order', to_jsonb(o), 'membership', private.membership_snapshot(p_organization_id, p_user_id));
end; $$;

create function public.admin_confirm_membership_order(p_order_id uuid, p_external_trade_no text default null, p_note text default '') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare o public.membership_orders; v_actor uuid;
begin
  select * into o from public.membership_orders where id = p_order_id;
  v_actor := private.require_member_admin(o.organization_id);
  o := private.fulfill_membership_order(o.id, p_external_trade_no, v_actor, jsonb_build_object('via', 'manual_confirm', 'note', left(coalesce(p_note, ''), 500)));
  return jsonb_build_object('order', to_jsonb(o), 'membership', private.membership_snapshot(o.organization_id, o.user_id));
end; $$;

create function public.admin_close_membership_order(p_order_id uuid, p_note text default '') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare o public.membership_orders; v_actor uuid;
begin
  select * into o from public.membership_orders where id = p_order_id;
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

create function public.admin_revoke_membership(p_organization_id uuid, p_user_id uuid, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := private.require_member_admin(p_organization_id); x record; n integer := 0; v_due integer := 0;
begin
  if btrim(coalesce(p_note, '')) = '' then raise exception '请填写撤销原因' using errcode = '22023'; end if;
  perform 1 from public.organization_members where organization_id = p_organization_id and user_id = p_user_id for update;
  if not found then raise exception '账号不存在' using errcode = 'P0002'; end if;
  for x in select id, amount_cents from public.membership_orders where organization_id = p_organization_id and user_id = p_user_id
           and status = 'paid' and period_ends_at > now() for update loop
    perform private.refund_order(x.id, v_actor, p_note);
    n := n + 1; v_due := v_due + x.amount_cents;
  end loop;
  if n = 0 then raise exception '该账号没有生效中的会员' using errcode = 'MB201'; end if;
  perform private.refold_membership(p_organization_id, p_user_id);
  return jsonb_build_object('revoked_orders', n, 'refund_due_cents', v_due, 'membership', private.membership_snapshot(p_organization_id, p_user_id));
end; $$;

create function public.admin_create_redemption_codes(p_organization_id uuid, p_batch_name text, p_plan_key text, p_quantity integer,
  p_max_redemptions integer default 1, p_starts_at timestamptz default null, p_expires_at timestamptz default null, p_duration_days integer default null)
returns setof public.membership_redemption_codes language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := private.require_member_admin(p_organization_id); p public.membership_plans; v_batch uuid := gen_random_uuid(); v_start timestamptz := coalesce(p_starts_at, now()); v_days integer;
begin
  if p_quantity is null or p_quantity not between 1 and 500 then raise exception '每批数量需在 1 到 500 之间' using errcode = '22023'; end if;
  if p_max_redemptions is null or p_max_redemptions not between 1 and 10000 then raise exception '可用次数需在 1 到 10000 之间' using errcode = '22023'; end if;
  if char_length(btrim(coalesce(p_batch_name, ''))) not between 1 and 60 then raise exception '请填写 1 到 60 字的批次名称' using errcode = '22023'; end if;
  if p_expires_at <= greatest(now(), v_start) then raise exception '过期时间需晚于生效时间和当前时间' using errcode = '22023'; end if;
  if p_duration_days is not null and p_duration_days not between 1 and 3660 then raise exception '天数需在 1 到 3660 之间' using errcode = '22023'; end if;
  select * into p from public.membership_plans where organization_id = p_organization_id and plan_key = p_plan_key;
  if not found then raise exception '套餐不存在' using errcode = 'MB002'; end if;
  v_days := coalesce(p_duration_days, p.duration_days);
  if v_days is null or v_days not between 1 and 3660 then
    raise exception '请为激活码指定有效天数或选择有时长的套餐' using errcode = '22023';
  end if;
  insert into public.audit_events (organization_id, actor_user_id, action, target_type, target_id, metadata)
  values (p_organization_id, v_actor, 'membership.codes_created', 'membership_code_batch', v_batch::text,
    jsonb_build_object('batch_name', btrim(p_batch_name), 'plan_key', p.plan_key, 'quantity', p_quantity, 'max_redemptions', p_max_redemptions));
  -- 16 symbols x 5 bits = 80 random bits. A collision hits the unique key and rolls the batch back.
  return query insert into public.membership_redemption_codes
    (organization_id, code, batch_id, batch_name, plan_key, duration_days, max_redemptions, starts_at, expires_at, created_by)
  select p_organization_id,
    (select string_agg(substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', (get_byte(b.raw, i) & 31) + 1, 1), '' order by i) from generate_series(0, 15) i),
    v_batch, btrim(p_batch_name), p.plan_key, v_days, p_max_redemptions, v_start, p_expires_at, v_actor
  from (select extensions.gen_random_bytes(16) as raw from generate_series(1, p_quantity)) b
  returning *;
end; $$;

create function public.admin_disable_redemption_codes(p_organization_id uuid, p_code_ids uuid[]) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := private.require_member_admin(p_organization_id); n integer;
begin
  if coalesce(cardinality(p_code_ids), 0) not between 1 and 500 then raise exception '请选择 1 到 500 个激活码' using errcode = '22023'; end if;
  update public.membership_redemption_codes set disabled_at = now()
  where organization_id = p_organization_id and id = any(p_code_ids) and disabled_at is null;
  get diagnostics n = row_count;
  if n > 0 then
    insert into public.audit_events (organization_id, actor_user_id, action, target_type, target_id, metadata)
    values (p_organization_id, v_actor, 'membership.codes_disabled', 'membership_code', null, jsonb_build_object('code_ids', to_jsonb(p_code_ids), 'count', n));
  end if;
  return n;
end; $$;

-- Creates or fully replaces one plan: omitted optional arguments are reset to their defaults.
create function public.admin_upsert_membership_plan(p_organization_id uuid, p_plan_key text, p_name text, p_amount_cents integer,
  p_duration_days integer default null, p_billing_label text default '', p_tagline text default '', p_badge text default '',
  p_benefits jsonb default '[]'::jsonb, p_entitlements jsonb default '{}'::jsonb, p_sort_order integer default 100,
  p_is_highlighted boolean default false, p_is_active boolean default true)
returns public.membership_plans language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := private.require_member_admin(p_organization_id, 'organization.manage');
  v_key text := btrim(coalesce(p_plan_key, '')); v_name text := btrim(coalesce(p_name, ''));
  v_label text := btrim(coalesce(p_billing_label, '')); v_tagline text := btrim(coalesce(p_tagline, '')); v_badge text := btrim(coalesce(p_badge, ''));
  v_old public.membership_plans; p public.membership_plans;
begin
  if char_length(v_key) not between 1 and 40 or v_key !~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' then
    raise exception '套餐标识需为 1 到 40 位小写字母、数字或连字符' using errcode = '22023';
  end if;
  if char_length(v_name) not between 1 and 40 then raise exception '套餐名称需为 1 到 40 个字符' using errcode = '22023'; end if;
  if p_amount_cents is null or p_amount_cents not between 0 and 10000000 then raise exception '套餐价格需在 0 到 10000000 分之间' using errcode = '22023'; end if;
  if p_duration_days is not null and p_duration_days not between 1 and 3660 then raise exception '套餐天数需在 1 到 3660 之间' using errcode = '22023'; end if;
  if p_amount_cents > 0 and p_duration_days is null then raise exception '付费套餐必须设置有效天数' using errcode = '22023'; end if;
  if char_length(v_label) > 30 then raise exception '计费文案不能超过 30 个字符' using errcode = '22023'; end if;
  if char_length(v_tagline) > 160 then raise exception '套餐定位不能超过 160 个字符' using errcode = '22023'; end if;
  if char_length(v_badge) > 40 then raise exception '角标不能超过 40 个字符' using errcode = '22023'; end if;
  if p_benefits is null or jsonb_typeof(p_benefits) <> 'array' then raise exception '权益列表必须是文字数组' using errcode = '22023'; end if;
  if jsonb_array_length(p_benefits) > 20 or pg_column_size(p_benefits) > 8192 then
    raise exception '权益列表最多 20 项，且总长度不能超过 8KB' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_benefits) e
             where jsonb_typeof(e) <> 'string' or char_length(btrim(e #>> '{}')) not between 1 and 160) then
    raise exception '每项权益需为 1 到 160 个字符的文字' using errcode = '22023';
  end if;
  if p_entitlements is null or jsonb_typeof(p_entitlements) <> 'object' or pg_column_size(p_entitlements) > 4096 then
    raise exception '权益参数必须是不超过 4KB 的对象' using errcode = '22023';
  end if;
  if p_sort_order is null or p_sort_order not between 0 and 9999 then raise exception '排序号需在 0 到 9999 之间' using errcode = '22023'; end if;
  if p_is_highlighted is null or p_is_active is null then raise exception '请指定套餐是否推荐、是否上架' using errcode = '22023'; end if;
  select * into v_old from public.membership_plans where organization_id = p_organization_id and plan_key = v_key for update;
  insert into public.membership_plans as t (organization_id, plan_key, name, tagline, badge, amount_cents, duration_days, billing_label,
    benefits, entitlements, sort_order, is_highlighted, is_active)
  values (p_organization_id, v_key, v_name, v_tagline, v_badge, p_amount_cents, p_duration_days, v_label,
    p_benefits, p_entitlements, p_sort_order, p_is_highlighted, p_is_active)
  on conflict (organization_id, plan_key) do update
  set name = excluded.name, tagline = excluded.tagline, badge = excluded.badge, amount_cents = excluded.amount_cents,
      duration_days = excluded.duration_days, billing_label = excluded.billing_label, benefits = excluded.benefits,
      entitlements = excluded.entitlements, sort_order = excluded.sort_order, is_highlighted = excluded.is_highlighted,
      is_active = excluded.is_active, updated_at = now()
  returning t.* into p;
  insert into public.audit_events (organization_id, actor_user_id, action, target_type, target_id, metadata)
  values (p_organization_id, v_actor, 'membership.plan_saved', 'membership_plan', v_key,
    jsonb_build_object('before', case when v_old.plan_key is not null then to_jsonb(v_old) end, 'after', to_jsonb(p)));
  return p;
end; $$;

create function public.admin_delete_membership_plan(p_organization_id uuid, p_plan_key text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := private.require_member_admin(p_organization_id, 'organization.manage'); p public.membership_plans;
begin
  select * into p from public.membership_plans where organization_id = p_organization_id and plan_key = p_plan_key for update;
  if not found then raise exception '套餐不存在' using errcode = 'MB002'; end if;
  if exists (select 1 from public.membership_orders where organization_id = p_organization_id and plan_key = p.plan_key)
     or exists (select 1 from public.membership_redemption_codes where organization_id = p_organization_id and plan_key = p.plan_key) then
    raise exception '该套餐已有订单或激活码记录，无法删除，请改为停用' using errcode = 'MB201';
  end if;
  delete from public.membership_plans where organization_id = p_organization_id and plan_key = p.plan_key;
  insert into public.audit_events (organization_id, actor_user_id, action, target_type, target_id, metadata)
  values (p_organization_id, v_actor, 'membership.plan_deleted', 'membership_plan', p.plan_key, jsonb_build_object('before', to_jsonb(p)));
end; $$;

-- 8. Function grants ----------------------------------------------------------------------------------------
do $grants$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where (n.nspname = 'private' and p.proname in ('membership_order_no', 'require_member_admin', 'lock_own_reader', 'membership_snapshot',
             'refold_membership', 'fulfill_membership_order', 'insert_paid_order', 'refund_order'))
       or (n.nspname = 'public' and p.proname in ('ensure_reader_account', 'create_membership_order', 'cancel_membership_order', 'redeem_membership_code',
             'fulfill_membership_payment', 'admin_grant_membership', 'admin_confirm_membership_order', 'admin_close_membership_order',
             'admin_revoke_membership', 'admin_create_redemption_codes', 'admin_disable_redemption_codes', 'admin_upsert_membership_plan', 'admin_delete_membership_plan'))
  loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
  end loop;
end $grants$;
grant execute on function
  public.ensure_reader_account(uuid, text), public.create_membership_order(uuid, text, text, text), public.cancel_membership_order(uuid),
  public.redeem_membership_code(uuid, text),
  public.admin_grant_membership(uuid, uuid, text, integer, text, integer, text), public.admin_confirm_membership_order(uuid, text, text),
  public.admin_close_membership_order(uuid, text), public.admin_revoke_membership(uuid, uuid, text),
  public.admin_create_redemption_codes(uuid, text, text, integer, integer, timestamptz, timestamptz, integer),
  public.admin_disable_redemption_codes(uuid, uuid[]),
  public.admin_upsert_membership_plan(uuid, text, text, integer, integer, text, text, text, jsonb, jsonb, integer, boolean, boolean),
  public.admin_delete_membership_plan(uuid, text)
  to authenticated;
grant execute on function public.fulfill_membership_payment(text, text, text, integer, jsonb) to service_role;
