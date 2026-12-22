-- One taxonomy for the console and the reader site: menu group → channel → subcategory.
-- The table was limited to two levels; allow three. Moving a category also counts the levels below it.
create or replace function private.enforce_source_category_depth()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  ancestor bigint := new.parent_id;
  depth integer := 1;
  below integer;
begin
  while ancestor is not null loop
    depth := depth + 1;
    if ancestor = new.id or depth > 3 then
      raise exception 'source_categories 最多支持三层，且上级不能是自己的下级' using errcode = '23514';
    end if;
    select c.parent_id into ancestor from public.source_categories c where c.id = ancestor;
  end loop;

  select case
    when exists (
      select 1 from public.source_categories child
      join public.source_categories grandchild on grandchild.parent_id = child.id
      where child.parent_id = new.id
    ) then 2
    when exists (select 1 from public.source_categories child where child.parent_id = new.id) then 1
    else 0
  end into below;
  if depth + below > 3 then
    raise exception 'source_categories 最多支持三层，% 下面还有子分类', new.id using errcode = '23514';
  end if;
  return new;
end;
$$;

comment on table public.source_categories is
  '内容分类，三层：菜单分组 → 读者站栏目（default_channel 为栏目编码）→ 子类（跟随上级栏目）。';
comment on column public.source_categories.parent_id is
  '上级分类 ID；最多三层，深度校验见 private.enforce_source_category_depth()。';
