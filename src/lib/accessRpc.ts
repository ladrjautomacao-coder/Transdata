import { supabase } from "@/integrations/supabase/client";

// RPCs do autocadastro (migração 20261015180000_self_signup_domains) — ainda fora dos tipos gerados.
type RpcResult<T> = Promise<{ data: T | null; error: { message: string } | null }>;
const rpc = supabase.rpc.bind(supabase) as unknown as <T>(fn: string, args?: Record<string, unknown>) => RpcResult<T>;

export interface PendingSignup {
  user_id: string;
  email: string;
  full_name: string;
  created_at: string;
  email_confirmed: boolean;
  /** Técnico da agenda com o mesmo e-mail (o vínculo com as visitas é automático). */
  technician_name: string | null;
}

export const getMyAccessStatus = () => rpc<string>("get_my_access_status");
export const listPendingSignups = () => rpc<PendingSignup[]>("list_pending_signups");
export const approveSignup = (userId: string, role: string) =>
  rpc<null>("approve_signup", { _user_id: userId, _role: role });

// Níveis do portal (migração 20261215170100_permissoes_pelos_niveis_do_portal): na empresa Transdata, o acesso
// ao CS Flow vem do departamento, do nível e dos ajustes escolhidos na central de permissões do portal.

export interface DepartamentoPortal {
  id: string;
  nome: string;
}

export interface NivelDoUsuario {
  user_id: string;
  /** 1 Leitura, 2 Editor, 4 Administrador, 5 Super admin (o 3 saiu em 17/12/2026); null sem conta calculada. */
  nivel: number | null;
  nivel_nome: string | null;
  /** Nomes dos departamentos, separados por vírgula. */
  departamentos: string | null;
}

/** Departamentos ativos do portal. Vazio fora da Transdata (lá o autocadastro segue com o perfil). */
export const listarDepartamentosPortal = () => rpc<DepartamentoPortal[]>("listar_departamentos_portal");
/** Libera um autocadastro da Transdata num departamento: o nível e os módulos vêm dele. */
export const approveSignupDepartamento = (userId: string, departamentoId: string) =>
  rpc<null>("approve_signup_departamento", { _user_id: userId, _departamento_id: departamentoId });
/** Nível e departamentos de cada pessoa da Transdata. */
export const niveisDosUsuarios = () => rpc<NivelDoUsuario[]>("niveis_dos_usuarios");
