import { useEffect } from "react";
import { urlDaCentral } from "@/lib/portalAcesso";

/**
 * Endereço antigo do painel de Permissões (/admin/permissoes): as permissões do CS Flow agora seguem os
 * níveis do portal e são ajustadas na central de permissões do portal.
 */
export function IrParaCentral({ secao }: { secao?: Parameters<typeof urlDaCentral>[0] }) {
  useEffect(() => {
    window.location.replace(urlDaCentral(secao));
  }, [secao]);

  return (
    <div className="flex min-h-[40vh] items-center justify-center">
      <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
    </div>
  );
}
