import { createContext, useContext, useEffect, useRef, useState, ReactNode } from "react";
import { AuthChangeEvent, Session, User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { useNavigate } from "react-router-dom";
import { getMyAccessStatus } from "@/lib/accessRpc";
import { avisarSaida, irParaPortal } from "@/lib/portalAcesso";

interface AuthContextType {
  session: Session | null;
  user: User | null;
  profile: { full_name: string; avatar_url: string | null; tenant_id: string } | null;
  loading: boolean;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  /** Id na Equipe de quem está ativo como Gerente de Projetos (get_my_manager_id); null se não for GP. */
  managerId: string | null;
  /** Autocadastro aguardando liberação de um administrador. */
  accessPending: boolean;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({} as AuthContextType);

export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<{ full_name: string; avatar_url: string | null; tenant_id: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [managerId, setManagerId] = useState<string | null>(null);
  const [accessPending, setAccessPending] = useState(false);
  const requestIdRef = useRef(0);
  // De quem são os dados carregados (perfil, papéis, GP); null antes do primeiro carregamento
  const carregadoParaRef = useRef<string | null | undefined>(undefined);

  const resetUserData = () => {
    setProfile(null);
    setIsAdmin(false);
    setIsSuperAdmin(false);
    setManagerId(null);
    setAccessPending(false);
  };

  const loadUserData = async (userId: string) => {
    const requestId = ++requestIdRef.current;
    resetUserData();

    const [{ data: profileData }, { data: rolesData }, { data: accessStatus }, { data: gpId }] = await Promise.all([
      supabase.from("profiles").select("full_name, avatar_url, tenant_id").eq("user_id", userId).maybeSingle(),
      supabase.from("user_roles").select("role").eq("user_id", userId),
      getMyAccessStatus(),
      supabase.rpc("get_my_manager_id"),
    ]);

    if (requestId !== requestIdRef.current) return;

    const roles = (rolesData ?? []).map(r => r.role);
    setProfile((profileData as unknown as { full_name: string; avatar_url: string | null; tenant_id: string } | null) ?? null);
    setIsAdmin(roles.includes("admin") || roles.includes("super_admin"));
    setIsSuperAdmin(roles.includes("super_admin"));
    setManagerId((gpId as string | null) ?? null);
    setAccessPending(accessStatus === "pendente");
  };

  useEffect(() => {
    let isMounted = true;
    let initialized = false;
    // getSession e onAuthStateChange podem disparar quase juntos; só a chamada mais
    // recente encerra o loading, senão as rotas protegidas veem isAdmin=false e redirecionam.
    let applySeq = 0;

    const applySession = async (session: Session | null, evento?: AuthChangeEvent) => {
      if (!isMounted) return;
      const novoId = session?.user?.id ?? null;

      // Mesma pessoa: o Supabase avisa "SIGNED_IN" toda vez que a aba volta ao foco e "TOKEN_REFRESHED" a
      // cada renovação (também quando outra aba do portal renova, pois o login é o mesmo). Só atualiza a
      // sessão: sem tela de carregamento e com o mesmo `user`. Antes, a página inteira era desmontada e o
      // que a pessoa estava preenchendo (e ainda não tinha salvado) se perdia ao trocar de aba.
      if (carregadoParaRef.current !== undefined && novoId === carregadoParaRef.current) {
        setSession(session);
        if (evento === "USER_UPDATED") setUser(session?.user ?? null);
        return;
      }

      const seq = ++applySeq;
      carregadoParaRef.current = undefined;
      setLoading(true);
      setSession(session);
      setUser(session?.user ?? null);

      if (session?.user) {
        await loadUserData(session.user.id);
      } else {
        requestIdRef.current += 1;
        resetUserData();
      }

      if (isMounted && seq === applySeq) {
        carregadoParaRef.current = novoId;
        setLoading(false);
      }
    };

    supabase.auth.getSession().then(async ({ data: { session } }) => {
      initialized = true;
      await applySession(session);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (!initialized) return;
      void applySession(session, event);
    });

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, []);

  // A sessão é a mesma do portal e dos outros sistemas: sair daqui sai de todos e volta à tela de acesso.
  const signOut = async () => {
    avisarSaida();
    await supabase.auth.signOut();
    irParaPortal();
  };

  return (
    <AuthContext.Provider value={{ session, user, profile, loading, isAdmin, isSuperAdmin, managerId, accessPending, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}
