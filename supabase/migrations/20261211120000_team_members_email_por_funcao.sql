-- Equipe: a mesma pessoa pode ter mais de uma função (ex.: Coordenador de Implantação que também
-- é Gerente de Projetos). Cada função é uma linha da Equipe com o mesmo e-mail; o que não pode
-- repetir na empresa é o e-mail na mesma função. As buscas por e-mail (get_my_manager_id,
-- can_write_project) já filtram pela função ou partem do id do projeto, então não se confundem.
DROP INDEX IF EXISTS public.team_members_tenant_email_lower_uniq;
CREATE UNIQUE INDEX IF NOT EXISTS team_members_tenant_email_role_uniq
  ON public.team_members (tenant_id, lower(email), role)
  WHERE email IS NOT NULL;
