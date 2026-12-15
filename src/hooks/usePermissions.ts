import { useEffect, useState, useCallback, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { checkPerm, PermissionsShape, PermModule, PermAction, PermSection, PermScope } from "@/lib/permissions";

export function usePermissions() {
  const { user, isAdmin, loading: authLoading } = useAuth();
  // Só a troca de pessoa recarrega (a renovação do login não muda o id)
  const userId = user?.id ?? null;
  const [perms, setPerms] = useState<PermissionsShape | null>(null);
  const [loading, setLoading] = useState(true);
  // Já carregou para esta pessoa: recargas não voltam para "carregando". Senão o PermissionRoute
  // troca a página pelo spinner e o que estava sendo preenchido se perde.
  const carregadoPara = useRef<string | null | undefined>(undefined);

  const load = useCallback(async () => {
    if (!userId) { setPerms(null); setLoading(false); carregadoPara.current = null; return; }
    if (carregadoPara.current !== userId) setLoading(true);
    const { data, error } = await supabase.rpc("get_effective_permissions", { _user_id: userId });
    if (!error) setPerms((data as PermissionsShape) || {});
    carregadoPara.current = userId;
    setLoading(false);
  }, [userId]);

  useEffect(() => {
    if (!authLoading) load();
  }, [authLoading, load]);

  const can = useCallback(
    (module: PermModule, action: PermAction, section?: PermSection) =>
      checkPerm(perms, module, action, section, isAdmin),
    [perms, isAdmin]
  );

  const scope: PermScope = perms?.scope === "own" || perms?.scope === "team" ? perms.scope : "all";

  return { can, perms, scope, loading, reload: load };
}
