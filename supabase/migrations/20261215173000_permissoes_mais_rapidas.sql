-- Permissões mais rápidas (15/12/2026)
-- Depois da troca para os níveis do portal (20261215170100), cada consulta de permissão passou de ~0,05 ms
-- para ~0,15 ms, e a lista de projetos de quem não é admin levava ~55 ms (a regra roda para cada projeto).
-- Aqui: a permissão da Transdata é lida direto da cópia em portal.acesso_cs, has_permission consulta os papéis
-- de uma vez, e a regra de leitura de projetos é calculada uma vez por consulta, não por projeto.
-- O resultado é o mesmo; só a conta fica mais curta.

create or replace function public.get_effective_permissions(_user_id uuid)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare
  v_role public.app_role;
  v_preset jsonb := '{}'::jsonb;
  v_override jsonb := '{}'::jsonb;
  v_allowed boolean;
  v_perm jsonb;
  v_vence date;
begin
  if auth.uid() is not null and _user_id <> auth.uid() then
    if public.has_role(auth.uid(), 'super_admin') then
      v_allowed := true;
    elsif public.has_role(auth.uid(), 'admin') then
      select exists (
        select 1 from public.profiles me, public.profiles target
        where me.user_id = auth.uid() and target.user_id = _user_id and me.tenant_id = target.tenant_id
      ) into v_allowed;
    else
      v_allowed := false;
    end if;
    if not v_allowed then return '{}'::jsonb; end if;
  end if;

  -- Contas só de integração seguem o papel, como antes
  if not (exists (select 1 from public.user_roles r where r.user_id = _user_id and r.role = 'integration')
          and not exists (select 1 from public.user_roles r where r.user_id = _user_id and r.role <> 'integration')) then
    -- Transdata: a cópia guardada (portal.acesso_cs só tem gente da Transdata); vencida, a conta na hora
    select c.permissoes, c.vence_em into v_perm, v_vence from portal.acesso_cs c where c.user_id = _user_id;
    if found then
      if v_vence is null or v_vence > portal.hoje() then
        return coalesce(v_perm, '{}'::jsonb);
      end if;
      return coalesce(portal.permissoes_cs_flow(_user_id), '{}'::jsonb);
    end if;
    -- Sem cópia ainda (conta acabou de ser criada): confere a empresa
    if portal.cs_transdata(_user_id) then
      return coalesce(portal.permissoes_cs(_user_id), '{}'::jsonb);
    end if;
  end if;

  -- Outras empresas e contas de integração: o papel, como antes
  v_role := public.get_primary_role(_user_id);
  if v_role is null then return '{}'::jsonb; end if;
  select permissions into v_preset from public.role_presets where role = v_role;
  select permissions into v_override from public.user_permission_overrides where user_id = _user_id;
  return coalesce(v_preset, '{}'::jsonb) || coalesce(v_override, '{}'::jsonb);
end $$;

-- Mesma regra de antes; os dois papéis de administrador numa consulta só
create or replace function public.has_permission(_user_id uuid, _module text, _action text, _section text default null)
returns boolean language plpgsql stable security definer set search_path to 'public' as $$
declare
  v_perms jsonb;
  v_mod jsonb;
  v_action_val jsonb;
  v_sections jsonb;
begin
  if exists (select 1 from public.user_roles r where r.user_id = _user_id and r.role in ('super_admin', 'admin')) then
    return true;
  end if;
  v_perms := public.get_effective_permissions(_user_id);
  v_mod := v_perms->'modules'->_module;
  if v_mod is null then return false; end if;
  v_action_val := v_mod->_action;
  if v_action_val is null or v_action_val = 'false'::jsonb then return false; end if;
  if _section is not null and _action = 'edit' and _module = 'projects' then
    v_sections := v_perms->'sections';
    if v_sections is null then return true; end if;
    if (v_sections->_section) is null then return true; end if;
    return (v_sections->_section)::boolean;
  end if;
  return v_action_val::boolean;
end $$;

-- Ler projetos: a mesma regra, calculada uma vez por consulta
drop policy if exists "Users can view permitted projects" on public.projects;
create policy "Users can view permitted projects" on public.projects
  for select to authenticated
  using (
    (select public.has_role((select auth.uid()), 'admin'::public.app_role))
    or (select public.has_role((select auth.uid()), 'super_admin'::public.app_role))
    or (select public.has_role((select auth.uid()), 'integration'::public.app_role))
    or (select public.has_permission((select auth.uid()), 'visao_comercial', 'view'))
    or (select public.has_permission((select auth.uid()), 'projects', 'view'))
  );
