-- Permissões pelos níveis do portal (15/12/2026): etapa 3 da "Administração unificada".
-- Par desta migração no portal: Gerenciador Transdata/supabase/migrations/20261215170000_portal_niveis_em_vigor.sql
-- (portal.acesso_cs, portal.permissoes_cs e portal.sincronizar_cs).
--
-- Na empresa Transdata, o que cada pessoa pode fazer aqui deixa de vir dos papéis (role_presets) e passa a vir
-- da central do portal: nível (Leitor, Colaborador, Gestor, Administrador) × módulos do departamento × ajustes
-- por pessoa. O formato que o app lê não muda ({scope, modules, sections}); "scope" ganha o valor "team".
-- O papel "admin" acompanha o nível Administrador (portal.sincronizar_cs); "super_admin" e "integration" seguem
-- como estão. As outras empresas do CS Flow continuam com os papéis.
--
-- Alcance: limita o que a pessoa altera; ver projetos não depende mais dele (já era assim na prática: todo papel
-- com "só os dele" tinha a Visão Comercial, que mostra todos). "Da equipe" = a pessoa e quem responde a ela
-- no portal (portal.equipe_de).

create or replace function public.get_effective_permissions(_user_id uuid)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare
  v_role public.app_role;
  v_preset jsonb := '{}'::jsonb;
  v_override jsonb := '{}'::jsonb;
  v_allowed boolean;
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

  -- Transdata (menos as contas só de integração): os níveis do portal
  if portal.cs_transdata(_user_id)
     and not (public.has_role(_user_id, 'integration')
              and not exists (select 1 from public.user_roles r where r.user_id = _user_id and r.role <> 'integration')) then
    return coalesce(portal.permissoes_cs(_user_id), '{}'::jsonb);
  end if;

  -- Outras empresas e contas de integração: o papel, como antes
  v_role := public.get_primary_role(_user_id);
  if v_role is null then return '{}'::jsonb; end if;
  select permissions into v_preset from public.role_presets where role = v_role;
  select permissions into v_override from public.user_permission_overrides where user_id = _user_id;
  return coalesce(v_preset, '{}'::jsonb) || coalesce(v_override, '{}'::jsonb);
end $$;

-- Ver um projeto: quem tem a Gestão de Projetos (ou a Visão Comercial) vê todos os da empresa
create or replace function public.can_view_project(_project_id uuid)
returns boolean language plpgsql stable security definer set search_path to 'public' as $$
declare
  v_project_tenant uuid;
begin
  if auth.uid() is null then return false; end if;
  if public.has_role(auth.uid(), 'super_admin') then return true; end if;

  select tenant_id into v_project_tenant from public.projects where id = _project_id;
  if v_project_tenant is null or v_project_tenant is distinct from public.get_my_tenant_id() then
    return false;
  end if;

  if public.has_role(auth.uid(), 'admin') or public.has_role(auth.uid(), 'integration') then
    return true;
  end if;
  return public.has_permission(auth.uid(), 'visao_comercial', 'view')
      or public.has_permission(auth.uid(), 'projects', 'view');
end $$;

-- Alterar um projeto: pelo alcance (todos; da equipe; só os dele, como gerente do projeto)
create or replace function public.can_write_project(_project_id uuid)
returns boolean language plpgsql stable security definer set search_path to 'public' as $$
declare
  v_scope text;
  v_project_tenant uuid;
begin
  if auth.uid() is null then return false; end if;
  if public.has_role(auth.uid(), 'super_admin') then return true; end if;

  select tenant_id into v_project_tenant from public.projects where id = _project_id;
  if v_project_tenant is null or v_project_tenant is distinct from public.get_my_tenant_id() then
    return false;
  end if;

  if public.has_role(auth.uid(), 'admin') then return true; end if;
  if not public.has_permission(auth.uid(), 'projects', 'edit') then
    return false;
  end if;
  v_scope := public.get_user_scope(auth.uid());
  if v_scope = 'all' then return true; end if;
  if v_scope = 'team' then
    return exists (
      select 1 from public.projects p
      join public.team_members tm on tm.id = p.manager_id
      join auth.users u on lower(u.email) = lower(tm.email)
      where p.id = _project_id and u.id in (select portal.equipe_de(auth.uid()))
    );
  end if;
  return exists (
    select 1 from public.projects p
    join public.team_members tm on tm.id = p.manager_id
    where p.id = _project_id and tm.email = public.current_user_email()
  );
end $$;

drop policy if exists "Users can view permitted projects" on public.projects;
create policy "Users can view permitted projects" on public.projects for select to authenticated
using (public.has_role(auth.uid(), 'admin') or public.has_role(auth.uid(), 'super_admin')
    or public.has_role(auth.uid(), 'integration')
    or public.has_permission(auth.uid(), 'visao_comercial', 'view')
    or public.has_permission(auth.uid(), 'projects', 'view'));

drop policy if exists "Admins or linked manager can update projects" on public.projects;
create policy "Admins or linked manager can update projects" on public.projects for update to authenticated
using (public.has_role(auth.uid(), 'admin') or public.has_role(auth.uid(), 'super_admin')
    or (manager_id is not null and manager_id = public.get_my_manager_id())
    or public.can_write_project(id))
with check (public.has_role(auth.uid(), 'admin') or public.has_role(auth.uid(), 'super_admin')
    or (manager_id is not null and manager_id = public.get_my_manager_id())
    or public.can_write_project(id));

-- ===== A conta guardada no portal acompanha o que muda aqui =====
-- (cadastro e situação, papéis, técnicos da agenda: a função "Implantador")
create or replace function public.tg_cs_sincronizar_nivel()
returns trigger language plpgsql security definer set search_path to '' as $$
begin
  -- a própria sincronização mexe em user_roles: não volta aqui
  if pg_trigger_depth() > 1 then return null; end if;
  if tg_table_name = 'implantation_technicians' then
    perform portal.sincronizar_cs(u.id) from auth.users u
      where lower(u.email) in (lower(case when tg_op <> 'DELETE' then new.email end),
                               lower(case when tg_op <> 'INSERT' then old.email end));
  else
    if tg_op <> 'DELETE' then perform portal.sincronizar_cs(new.user_id); end if;
    if tg_op = 'DELETE' or (tg_op = 'UPDATE' and old.user_id is distinct from new.user_id) then
      perform portal.sincronizar_cs(old.user_id);
    end if;
  end if;
  return null;
end $$;
revoke all on function public.tg_cs_sincronizar_nivel() from public, anon, authenticated;

drop trigger if exists cs_sincronizar_nivel on public.profiles;
create trigger cs_sincronizar_nivel after insert or delete or update of access_status, tenant_id, user_id on public.profiles
  for each row execute function public.tg_cs_sincronizar_nivel();
drop trigger if exists cs_sincronizar_nivel on public.user_roles;
create trigger cs_sincronizar_nivel after insert or update or delete on public.user_roles
  for each row execute function public.tg_cs_sincronizar_nivel();
drop trigger if exists cs_sincronizar_nivel on public.implantation_technicians;
create trigger cs_sincronizar_nivel after insert or delete or update of email, active, removed_at on public.implantation_technicians
  for each row execute function public.tg_cs_sincronizar_nivel();

-- ===== Usuários (Administração): liberar autocadastro pelo departamento =====

-- Departamentos do portal, para liberar um autocadastro (só Admin da Transdata; nas outras empresas, vazio)
create or replace function public.listar_departamentos_portal()
returns table (id uuid, nome text) language sql stable security definer set search_path to '' as $$
  select d.id, d.nome from portal.departamentos d
  where d.ativo and portal.cs_transdata(auth.uid())
    and (public.has_role(auth.uid(), 'admin') or public.has_role(auth.uid(), 'super_admin'))
  order by d.ordem, d.nome
$$;

-- Libera um autocadastro da Transdata no departamento: o nível e os módulos vêm dele
create or replace function public.approve_signup_departamento(_user_id uuid, _departamento_id uuid)
returns void language plpgsql security definer set search_path to '' as $$
declare
  v_dep text;
begin
  if not (public.has_role(auth.uid(), 'super_admin') or public.has_role(auth.uid(), 'admin'))
     or not portal.cs_transdata(auth.uid()) then
    raise exception 'Sem permissão' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles p where p.user_id = _user_id and p.access_status = 'pendente'
                   and p.tenant_id = 'a2f1c8e0-0000-4000-8000-000000000001'::uuid) then
    raise exception 'Cadastro pendente não encontrado' using errcode = 'P0002';
  end if;
  select d.nome into v_dep from portal.departamentos d where d.id = _departamento_id and d.ativo;
  if v_dep is null then
    raise exception 'Escolha um departamento.' using errcode = '22023';
  end if;

  insert into portal.pessoas (user_id) values (_user_id) on conflict (user_id) do nothing;
  delete from portal.pessoa_departamentos where user_id = _user_id;
  insert into portal.pessoa_departamentos (user_id, departamento_id) values (_user_id, _departamento_id);
  update portal.pessoas set departamento_id = _departamento_id, atualizado_em = now() where user_id = _user_id;

  perform set_config('portal.liberar_conta', _user_id::text, true);
  delete from public.user_roles where user_id = _user_id;
  insert into public.user_roles (user_id, role) values (_user_id, 'leitor');
  update public.profiles set access_status = 'ativo' where user_id = _user_id;

  perform portal.registrar(_user_id, 'Portal', 'Departamentos', null, v_dep);
  perform portal.registrar(_user_id, 'Projetos Transdata', 'Acesso', 'sem acesso', 'com acesso');
end $$;

-- Nível de cada pessoa da Transdata (para a lista de Usuários)
create or replace function public.niveis_dos_usuarios()
returns table (user_id uuid, nivel smallint, nivel_nome text, departamentos text)
language sql stable security definer set search_path to '' as $$
  select p.user_id, c.nivel, n.nome,
    (select string_agg(d.nome, ', ' order by d.ordem, d.nome)
       from portal.pessoa_departamentos pd join portal.departamentos d on d.id = pd.departamento_id
      where pd.user_id = p.user_id)
  from public.profiles p
  left join portal.acesso_cs c on c.user_id = p.user_id
  left join portal.niveis n on n.nivel = c.nivel
  where p.tenant_id = 'a2f1c8e0-0000-4000-8000-000000000001'::uuid
    and portal.cs_transdata(auth.uid())
    and (public.has_role(auth.uid(), 'admin') or public.has_role(auth.uid(), 'super_admin'))
$$;

revoke all on function public.listar_departamentos_portal() from public, anon;
revoke all on function public.approve_signup_departamento(uuid, uuid) from public, anon;
revoke all on function public.niveis_dos_usuarios() from public, anon;
grant execute on function public.listar_departamentos_portal() to authenticated;
grant execute on function public.approve_signup_departamento(uuid, uuid) to authenticated;
grant execute on function public.niveis_dos_usuarios() to authenticated;
